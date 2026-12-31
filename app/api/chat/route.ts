import type { Part } from "@google/genai";
import { AiError, askKai, gradeAnswer, hasPrice, model, transcribeSounds, type RawReply } from "@/lib/gemini";
import { compare, unsure, type Verdict } from "@/lib/phonetics";
import { parseJson, readLimited, SMALL, tooLarge } from "@/lib/body";
import { exclusive } from "@/lib/db";
import { tooFast } from "@/lib/rate";
import { addXp, charge, dueCards, load, holdGuest, inDays, publicState, save, schedule, spending, today, type Memory } from "@/lib/store";
import { said } from "@/lib/quote";
import { EXAM, newExam, road, setLevel, taskOf } from "@/lib/levels";
import { currentUser, unauthorized } from "@/lib/user";
import { LESSONS, MAX_SECONDS, PASS_SCORE, TOPICS, XP, type Practice, type Reply, type Segment, type Session } from "@/lib/tutor";

const MAX_AUDIO = 44 + (MAX_SECONDS + 1) * 16000 * 2; // WAV mono de 16 bits a 16 kHz

type Input =
  | { type: "start"; session: Session }
  | { type: "skip" }
  | { type: "text"; text: string }
  | { type: "audio"; data: string };

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Solo el formato que genera la grabadora: con otra frecuencia, el mismo tamaño duraría mucho más y costaría más. */
function ownWav(buf: Buffer) {
  const text = (from: number, to: number) => buf.toString("latin1", from, to);
  return (
    buf.length > 44 &&
    text(0, 4) === "RIFF" &&
    text(8, 16) === "WAVEfmt " &&
    text(36, 40) === "data" &&
    buf.readUInt32LE(16) === 16 && // tamaño del bloque fmt
    buf.readUInt16LE(20) === 1 && // PCM
    buf.readUInt16LE(22) === 1 && // mono
    buf.readUInt32LE(24) === 16000 &&
    buf.readUInt32LE(28) === 32000 && // bytes por segundo
    buf.readUInt16LE(32) === 2 &&
    buf.readUInt16LE(34) === 16
  );
}

// Ambos tipos de contenido obligan a preflight CORS: otra web no puede gastar tu cuota.
async function readInput(req: Request): Promise<Input | "big" | null> {
  const type = req.headers.get("content-type") ?? "";
  if (type.startsWith("audio/wav")) {
    const buf = await readLimited(req, MAX_AUDIO);
    if (!buf) return "big";
    if (!ownWav(buf)) return null;
    return { type: "audio", data: buf.toString("base64") };
  }
  if (!type.startsWith("application/json")) return null;
  const raw = await readLimited(req, SMALL);
  if (!raw) return "big";
  const body = parseJson(raw);
  if (body?.type === "skip") return { type: "skip" };
  if (body?.type === "text" && typeof body.text === "string") {
    const text = body.text.trim();
    return text && text.length <= 500 ? { type: "text", text } : null;
  }
  if (body?.type === "start") {
    const { kind, id } = body.session ?? {};
    if (kind === "review" || kind === "exam") return { type: "start", session: { kind } };
    const catalog = kind === "topic" ? TOPICS : kind === "lesson" ? LESSONS : null;
    if (catalog && typeof id === "string" && Object.hasOwn(catalog, id)) {
      return { type: "start", session: { kind, id } as Session };
    }
  }
  return null;
}

/** Casi sin volumen: ante el silencio la IA puede inventar una respuesta, así que no se le pregunta. */
function silent(wav: string) {
  const buf = Buffer.from(wav, "base64");
  for (let i = 44; i + 1 < buf.length; i += 2) if (Math.abs(buf.readInt16LE(i)) > 330) return false;
  return true;
}

/** Agrega sin duplicar y conserva lo más reciente. */
const merge = (list: string[], items: string[], max: number) => {
  const same = (x: string) => x.toLowerCase().replace(/[.\s]+$/, "");
  const seen = new Set(list.map(same));
  const fresh = items.map((x) => x.trim().slice(0, 120)).filter((x) => x && !seen.has(same(x)));
  return [...list, ...fresh].slice(-max);
};

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const es = (text: string): Segment => ({ lang: "es", text });
const en = (text: string): Segment => ({ lang: "en", text });

/** Turno de Kai escrito por el código, sin llamar a la IA. */
const localTurn = (m: Memory, say: Segment[]) => {
  m.turns.push({ role: "assistant", text: say.map((x) => x.text).join(" "), say });
  m.turns = m.turns.slice(-60);
};

/** Más paciente conforme suben los intentos: la meta es que se entienda, no la perfección. */
const passMark = (p: Practice) => (p.attempts < 3 ? PASS_SCORE : 70);

function coach(p: Practice, v: Verdict): Segment[] {
  const first = v.issues[0];
  const open = v.score >= 70
    ? pick(["Casi, casi.", "Ya mero, te falta un detalle.", "Muy cerca."])
    : pick(["Vamos bien, otra vez.", "Tranqui, va de nuevo.", "Buen intento, ajustemos algo."]);
  if (!first) return [es(`${open} Dilo completo, despacio.`)];
  return [
    es(first.tip === "te faltó esta palabra" ? `${open} Te faltó decir` : `${open} En la palabra`),
    en(first.word),
    es(first.tip === "te faltó esta palabra" ? "Escucha y repite." : `${first.tip}. ${p.attempts >= 2 ? "Sin prisa, escúchame primero." : "Escucha y repite."}`),
  ];
}

function nextReview(m: Memory, lead: string): boolean {
  const [card] = dueCards(m);
  if (!card) {
    localTurn(m, [es(`${lead} Con esa terminamos el repaso de hoy. Bien ahí.`)]);
    return false;
  }
  m.practice = { phrase: card.phrase, ipa: card.ipa, hint: card.hint, attempts: 0 };
  localTurn(m, [es(`${lead} ${pick(["Va esta:", "Ahora esta:", "A ver, repite conmigo:"])}`)]);
  return true;
}

export async function POST(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  if (tooFast(`chat:${user.key}`, 20)) return fail("Vas muy rápido. Espera un minuto y seguimos.", 429);
  const input = await readInput(req);
  if (input === "big") return tooLarge();
  if (!input) return fail("Solicitud inválida.", 400);
  if (!process.env.GOOGLE_CLOUD_PROJECT) return fail("Falta GOOGLE_CLOUD_PROJECT en .env.local.", 500);
  if (!hasPrice()) return fail(`No tengo el precio de ${model()}; agrégalo en lib/gemini.ts.`, 500);

  let release: (() => void) | null = null;
  return exclusive(user.key, async () => {
    const m = await load(user);
    const before = structuredClone(m);
    const s = spending(m);
    if (s.dayUsd >= s.dayLimit) return fail("Llegaste al límite de hoy. Mañana seguimos; descansa la voz.", 429);
    if (s.monthUsd >= s.monthLimit) return fail("Llegaste al límite de gasto de este mes.", 429);
    release = await holdGuest(user);
    if (!release) return fail("Este mes ya se usó todo el tiempo disponible para invitados. Kai vuelve el día 1.", 429);

    let verdict: Verdict | null = null;
    let passed = false;
    let xp = 0;
    let exam: Reply["exam"] = null;
    const wasReady = road(m, today())?.ready;
    const respond = async (lessonDone = false) => {
      const had = m.xp[today()] ?? 0;
      if (xp) addXp(m, xp);
      await save(user, m);
      const next = road(m, today());
      return Response.json({
        xp,
        exam,
        ready: next?.ready && !next.retry && !wasReady ? next.to : null,
        goalMet: had < m.goal && had + xp >= m.goal,
        state: await publicState(user, m),
        score: verdict?.score ?? null,
        issues: verdict?.issues.slice(0, 3).map(({ word, tip }) => ({ word, tip })) ?? [],
        passed,
        lessonDone,
      } satisfies Reply);
    };
    /** La plática queda como estaba; el gasto ya lo guardó charge. */
    const abort = (message: string) => fail(message, 502);
    const offline = async (err: unknown) => {
      console.error("[/api/chat]", err);
      if (err instanceof AiError && err.usd) await charge(user, m, before, err.usd);
      return abort("No pude pensar la respuesta. Intenta de nuevo en un momento.");
    };

    if (input.type === "start" && input.session.kind === "exam") {
      const next = road(m, today());
      if (!next) return fail("Ya estás en el último nivel.", 409);
      if (next.retry) return fail("Mañana puedes volver a intentar el examen. Hoy practica un poco más.", 409);
      const resumed = m.exam?.to === next.to;
      if (!resumed) m.exam = newExam(next.to);
      m.session = { kind: "exam", exchanges: 0 };
      m.practice = null;
      localTurn(m, [es(`${resumed ? "Seguimos con tu examen." : `Examen para subir a ${next.to}. Son ${EXAM.tasks} retos; con ${EXAM.pass} pasas. Contesta en inglés, con tus palabras.`} Reto ${m.exam!.results.length + 1}: ${taskOf(m.exam!).ask}`)]);
      return respond();
    }
    if (input.type === "start") {
      m.session = { ...input.session, exchanges: 0 };
      m.practice = null;
      if (input.session.kind === "review") {
        const more = nextReview(m, "Vamos con tu repaso.");
        return respond(!more);
      }
    }
    if (!m.session) return fail("Primero elige un tema o una lección.", 409);

    if (m.session.kind === "exam") {
      const e = m.exam;
      if (!e) return fail("Este examen ya terminó.", 409);
      if (input.type === "text") return fail("En el examen contesta con tu voz.", 409);
      const task = taskOf(e);
      let lead: Segment[] = [es("Sin problema, vamos con otro.")];
      let ok = false;
      if (input.type === "audio") {
        const repeat = () => {
          localTurn(m, [es(`No te escuché bien, este no cuenta. Va de nuevo: ${task.ask}`)]);
          return respond();
        };
        if (silent(input.data)) return repeat();
        let result;
        try {
          result = await gradeAnswer(e.to, task, input.data);
        } catch (err) {
          return offline(err);
        }
        await charge(user, m, before, result.usd);
        const g = result.grade;
        if (!g) return abort("Se me fue la onda. ¿Me lo repites?");
        if (!g.heard.trim()) return repeat();
        // No se reprueba por algo que no dijo.
        if (!g.ok && !said(g.heard, g.quote)) {
          console.warn("[cita] examen sin prueba");
          return repeat();
        }
        ok = g.ok;
        m.turns.push({ role: "user", text: g.heard.trim() });
        lead = ok ? [es(pick(["¡Bien!", "Eso es.", "Muy bien."]))] : [es(`${g.why} Podrías decir:`), en(g.better)];
      }
      e.results.push(ok);
      if (e.results.length < e.tasks.length) {
        localTurn(m, [...lead, es(`Reto ${e.results.length + 1}: ${taskOf(e).ask}`)]);
        return respond();
      }
      const right = e.results.filter(Boolean).length;
      exam = { passed: right >= EXAM.pass, right, total: EXAM.tasks, level: e.to };
      m.exam = null;
      if (exam.passed) {
        setLevel(m, e.to);
        xp += XP.exam;
        localTurn(m, [...lead, es(`¡Pasaste con ${right} de ${EXAM.tasks}! Ya estás en ${e.to}. Desde ahora te voy a hablar un poco más en inglés.`)]);
      } else {
        m.examRetry = inDays(1);
        localTurn(m, [...lead, es(`Sacaste ${right} de ${EXAM.tasks} y se necesitan ${EXAM.pass}. Vas bien: practicamos lo que faltó y mañana lo intentas otra vez.`)]);
      }
      return respond(true);
    }

    const target = m.practice;
    let parts: Part[] = [];
    let heard = "";

    if (target && input.type === "skip") {
      schedule(m, target, false);
      m.practice = null;
      if (m.session.kind === "review") return respond(!nextReview(m, "Sin problema, mañana la vemos."));
    }

    if (target && input.type === "audio") {
      const listen = async () => {
        const sounds = await transcribeSounds(input.data);
        await charge(user, m, before, sounds.usd);
        const heard = compare(target.phrase, target.ipa, sounds.ipa);
        if (process.env.LOG_USAGE) console.log("[sounds]", target.ipa, "|", sounds.ipa, "|", JSON.stringify(heard));
        return heard;
      };
      let v: Verdict;
      try {
        v = await listen();
        // La transcripción se equivoca al azar; un error real se repite.
        if (v.score < passMark(target) && unsure(v)) v = await listen();
      } catch (err) {
        return offline(err);
      }
      if (v.matches) {
        verdict = v;
        passed = v.score >= passMark(target);
        for (const i of v.issues) m.sounds[i.sound] = Math.min(20, (m.sounds[i.sound] ?? 0) + 1);
        if (!passed) {
          m.practice = { ...target, attempts: target.attempts + 1 };
          localTurn(m, coach(m.practice, v));
          return respond();
        }
        for (const k of Object.keys(m.sounds)) if (!v.issues.length) m.sounds[k] = Math.max(0, m.sounds[k] - 0.25);
        schedule(m, target, true);
        xp += XP.phrase;
        m.practice = null;
        if (m.session.kind === "review") {
          return respond(!nextReview(m, pick(["¡Eso!", "Perfecto.", "Te salió muy bien."])));
        }
        heard = target.phrase;
        parts = [{ text: `(They repeated "${target.phrase}" correctly. Celebrate in two or three words and continue the conversation with a question; practice null.)` }];
      } else if (m.session.kind === "review") {
        localTurn(m, [es("Eso sonó a otra frase. Escucha y repite conmigo.")]);
        return respond();
      }
    }

    if (!parts.length) {
      if (input.type === "start" && m.session.kind !== "review") {
        const now = new Date().toLocaleString("en-US", { weekday: "long", hour: "numeric" });
        parts = [{ text: `(New session starts now, local time ${now}. No user audio yet: heard is empty, practice null. Greet them briefly, picking up something you remember if it fits, and open the ${m.session.kind} with an easy question; do not ask them to repeat anything yet.)` }];
      } else if (input.type === "skip") {
        parts = [{ text: "(They skipped the repetition. No audio. Move on lightly with a question; practice null.)" }];
      } else if (input.type === "text") {
        parts = [{ text: input.text }];
        heard = input.text;
      } else if (input.type === "audio") {
        parts = [{ inlineData: { mimeType: "audio/wav", data: input.data } }];
      }
    }
    m.session.exchanges++;

    /** Una corrección vale solo si cita lo que de verdad dijo; en una lección también puede enseñar algo nuevo. */
    const grounded = (r: RawReply) => {
      if (!r.practice && !r.tip) return true;
      const words = heard || r.heard;
      if (r.practice && target && said(r.practice.phrase, target.phrase)) return true;
      // Si ya dijo bien la frase no hay nada que repetir; con una o dos palabras puede estar pidiendo cómo se pronuncia.
      if (r.practice && r.practice.phrase.split(/\s+/).length > 3 && said(words, r.practice.phrase)) return false;
      return said(words, r.quote) || (m.session?.kind === "lesson" && !r.quote.trim());
    };

    let r: RawReply | null;
    try {
      const first = await askKai(m, parts);
      await charge(user, m, before, first.usd);
      r = first.reply;
      if (r && input.type !== "start" && !passed && !grounded(r)) {
        console.warn("[cita] corrección sin prueba");
        const again = await askKai(m, [...parts, { text: "(Nothing to correct in this turn. Just answer what they said and keep the conversation going; quote empty, practice and tip null.)" }]);
        await charge(user, m, before, again.usd);
        r = again.reply && { ...again.reply, practice: null, tip: null, weak: null };
      }
    } catch (err) {
      return offline(err);
    }
    if (!r) return abort("Se me fue la onda. ¿Me lo repites?");

    const spoke = !passed && (input.type === "audio" || input.type === "text");
    m.practice = spoke && r.practice?.phrase && r.practice.ipa ? { ...r.practice, attempts: 0 } : null;

    heard ||= input.type === "audio" ? r.heard.trim() : "";
    if (heard) m.turns.push({ role: "user", text: heard });
    m.turns.push({ role: "assistant", text: r.say.map((x) => x.text).join(" "), say: r.say, tip: r.tip });
    m.turns = m.turns.slice(-60);
    m.facts = merge(m.facts, r.remember, 30);
    if (spoke && heard) xp += XP.turn;
    if (r.weak) m.weak = merge(m.weak, [r.weak], 8);
    if (spoke) m.pace = Math.max(-4, Math.min(4, m.pace + (r.fit === "easy" ? 1 : r.fit === "hard" ? -1 : -Math.sign(m.pace) * 0.25)));

    const lesson = m.session.kind === "lesson" ? m.session.id : null;
    const lessonDone = lesson !== null && m.session.exchanges >= 4 && r.lessonDone;
    if (lessonDone) xp += XP.lesson;
    if (lessonDone) m.lessonLevels[lesson] = m.level;
    if (lessonDone && !m.lessonsDone.includes(lesson)) m.lessonsDone.push(lesson);
    return respond(lessonDone);
  }).finally(() => release?.());
}
