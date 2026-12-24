import type { Part } from "@google/genai";
import { askKai, hasPrice, model, transcribeSounds } from "@/lib/gemini";
import { compare, type Verdict } from "@/lib/phonetics";
import { exclusive } from "@/lib/db";
import { addXp, charge, dueCards, load, guestsOver, publicState, save, schedule, spending, today, type Memory } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";
import { LESSONS, MAX_SECONDS, PASS_SCORE, TOPICS, XP, type Practice, type Reply, type Segment, type Session } from "@/lib/tutor";

const MAX_AUDIO = 44 + (MAX_SECONDS + 1) * 16000 * 2; // WAV mono de 16 bits a 16 kHz

type Input =
  | { type: "start"; session: Session }
  | { type: "skip" }
  | { type: "text"; text: string }
  | { type: "audio"; data: string };

const fail = (error: string, status: number) => Response.json({ error }, { status });

// Ambos tipos de contenido obligan a preflight CORS: otra web no puede gastar tu cuota.
async function readInput(req: Request): Promise<Input | null> {
  const type = req.headers.get("content-type") ?? "";
  if (type.startsWith("audio/wav")) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_AUDIO) return null;
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length <= 44 || buf.length > MAX_AUDIO || buf.toString("latin1", 0, 4) !== "RIFF") return null;
    return { type: "audio", data: buf.toString("base64") };
  }
  if (!type.startsWith("application/json")) return null;
  const body = await req.json().catch(() => null);
  if (body?.type === "skip") return { type: "skip" };
  if (body?.type === "text" && typeof body.text === "string") {
    const text = body.text.trim();
    return text && text.length <= 500 ? { type: "text", text } : null;
  }
  if (body?.type === "start") {
    const { kind, id } = body.session ?? {};
    if (kind === "review") return { type: "start", session: { kind } };
    const catalog = kind === "topic" ? TOPICS : kind === "lesson" ? LESSONS : null;
    if (catalog && typeof id === "string" && Object.hasOwn(catalog, id)) {
      return { type: "start", session: { kind, id } as Session };
    }
  }
  return null;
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
  const input = await readInput(req);
  if (!input) return fail("Solicitud inválida.", 400);
  if (!process.env.GOOGLE_CLOUD_PROJECT) return fail("Falta GOOGLE_CLOUD_PROJECT en .env.local.", 500);
  if (!hasPrice()) return fail(`No tengo el precio de ${model()}; agrégalo en lib/gemini.ts.`, 500);

  return exclusive(user.key, async () => {
    const m = await load(user);
    const s = spending(m);
    if (s.dayUsd >= s.dayLimit) return fail("Llegaste al límite de hoy. Mañana seguimos; descansa la voz.", 429);
    if (s.monthUsd >= s.monthLimit) return fail("Llegaste al límite de gasto de este mes.", 429);
    if (await guestsOver(user)) return fail("Este mes ya se usó todo el tiempo disponible para invitados. Kai vuelve el día 1.", 429);

    let verdict: Verdict | null = null;
    let passed = false;
    let xp = 0;
    const respond = async (lessonDone = false) => {
      const before = m.xp[today()] ?? 0;
      if (xp) addXp(m, xp);
      await save(user, m);
      return Response.json({
        xp,
        goalMet: before < m.goal && before + xp >= m.goal,
        state: await publicState(user, m),
        score: verdict?.score ?? null,
        issues: verdict?.issues.slice(0, 3).map(({ word, tip }) => ({ word, tip })) ?? [],
        passed,
        lessonDone,
      } satisfies Reply);
    };
    /** Guarda solo el gasto: la plática queda como estaba. */
    const abort = async (message: string) => {
      const before = await load(user);
      before.usage = m.usage;
      await save(user, before);
      return fail(message, 502);
    };
    const offline = (err: unknown) => {
      console.error("[/api/chat]", err);
      return abort("No pude contactar a Vertex AI. Revisa la terminal del servidor.");
    };

    if (input.type === "start") {
      m.session = { ...input.session, exchanges: 0 };
      m.practice = null;
      if (input.session.kind === "review") {
        const more = nextReview(m, "Vamos con tu repaso.");
        return respond(!more);
      }
    }
    if (!m.session) return fail("Primero elige un tema o una lección.", 409);

    const target = m.practice;
    let parts: Part[] = [];
    let heard = "";

    if (target && input.type === "skip") {
      schedule(m, target, false);
      m.practice = null;
      if (m.session.kind === "review") return respond(!nextReview(m, "Sin problema, mañana la vemos."));
    }

    if (target && input.type === "audio") {
      let sounds;
      try {
        sounds = await transcribeSounds(input.data);
      } catch (err) {
        return offline(err);
      }
      await charge(user, m, sounds.usd);
      const v = compare(target.phrase, target.ipa, sounds.ipa);
      if (process.env.LOG_USAGE) console.log("[sounds]", target.ipa, "|", sounds.ipa, "|", JSON.stringify(v));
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

    let result;
    try {
      result = await askKai(m, parts);
    } catch (err) {
      return offline(err);
    }
    await charge(user, m, result.usd);
    const r = result.reply;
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
    if (lessonDone && !m.lessonsDone.includes(lesson)) m.lessonsDone.push(lesson);
    return respond(lessonDone);
  });
}
