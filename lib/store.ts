import "server-only";
import { createHash } from "node:crypto";
import type { PushSubscription } from "web-push";
import { exclusive, listDocs, readDoc, writeDoc } from "./db";
import { EXAM, road, taskOf, type Exam } from "./levels";
import { soundName } from "./phonetics";
import { LEVELS, type AdminReport, type AppState, type Lesson, type Level, type Practice, type Session, type Teammate, type Turn } from "./tutor";
import type { User } from "./user";

/** Repaso espaciado (Leitner): cada acierto aleja la siguiente fecha. */
export type Card = { phrase: string; ipa: string; hint: string; box: number; due: string; level?: Level; recalled?: boolean };

export type Memory = {
  level: Level;
  session: (Session & { exchanges: number }) | null;
  practice: Practice | null;
  turns: Turn[];
  facts: string[];
  weak: string[];
  cards: Card[];
  /** Fallas por sonido; baja al pronunciarlo bien. */
  sounds: Record<string, number>;
  /** De -4 (le cuesta) a 4 (le queda fácil). */
  pace: number;
  lessonsDone: Lesson[];
  lessonLevels: Partial<Record<Lesson, Level>>;
  exam: Exam | null;
  examRetry: string | null;
  name: string | null;
  /** Cómo quiere que le digan; manda sobre el nombre de Google. */
  nick: string | null;
  /** Cómo suena ese nombre leído en español; solo lo usa la voz. */
  nickSay: string | null;
  email: string | null;
  /** Puntos por día local y meta diaria. */
  xp: Record<string, number>;
  goal: number;
  push: PushSubscription[];
  remindHour: number;
  lastReminded: string | null;
  /** Gasto por día local (AAAA-MM-DD). */
  usage: Record<string, { usd: number; calls: number }>;
};

export const empty = (): Memory => ({
  level: "B1",
  session: null,
  practice: null,
  turns: [],
  facts: [],
  weak: [],
  cards: [],
  sounds: {},
  pace: 0,
  lessonsDone: [],
  lessonLevels: {},
  exam: null,
  examRetry: null,
  name: null,
  nick: null,
  nickSay: null,
  email: null,
  xp: {},
  goal: 30,
  push: [],
  remindHour: 19,
  lastReminded: null,
  usage: {},
});

export const loadKey = (key: string): Promise<Memory> => readDoc("users", key, empty());
export const saveKey = (key: string, m: Memory) => writeDoc("users", key, m);
export const load = async (u: User): Promise<Memory> => ({ ...(await loadKey(u.key)), name: u.name, email: u.email });
export const save = (u: User, m: Memory) => saveKey(u.key, m);

/** Borra lo personal, conserva el gasto para que los límites sigan valiendo. */
export const forget = (m: Memory): Memory => ({
  ...empty(),
  level: m.level,
  usage: m.usage,
  goal: m.goal,
  nick: m.nick,
  nickSay: m.nickSay,
  push: m.push,
  remindHour: m.remindHour,
});

export const callName = (m: Memory) => m.nick ?? m.name;

/** Apodo limpio (vacío = quitarlo); undefined si no es válido. Solo letras, números y separadores: también va en el prompt. */
export function readNick(x: unknown): string | null | undefined {
  if (typeof x !== "string") return undefined;
  const nick = x.trim().replace(/\s+/g, " ");
  if (!nick) return null;
  return /^[\p{L}\p{M}\p{N} ._'’-]{1,24}$/u.test(nick) ? nick : undefined;
}

/* ---------- Límites de gasto ---------- */

export const today = (d = new Date()) => d.toLocaleDateString("en-CA");

const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Estimación inicial por turno, mientras no hay historial propio. */
const TURN_GUESS = 0.001;

export function spending(m: Memory) {
  const day = today();
  const dayUsd = m.usage[day]?.usd ?? 0;
  let monthUsd = 0;
  let calls = 0;
  let usd = 0;
  for (const [d, u] of Object.entries(m.usage)) {
    if (d.startsWith(day.slice(0, 7))) monthUsd += u.usd;
    calls += u.calls;
    usd += u.usd;
  }
  const dayLimit = limit("DAILY_LIMIT_USD", 0.1);
  const monthLimit = isOpen(m.email) ? limit("OPEN_MONTHLY_LIMIT_USD", 0.2) : limit("MONTHLY_LIMIT_USD", 1);
  const left = Math.max(0, Math.min(dayLimit - dayUsd, monthLimit - monthUsd));
  const perTurn = calls >= 5 ? usd / calls : TURN_GUESS;
  return { dayUsd, dayLimit, monthUsd, monthLimit, turnsLeft: Math.floor(left / perTurn) };
}

/** Gasto mensual de todos los invitados juntos. La cuenta dueña no cuenta aquí: su cuota queda reservada. */
const guestSpend = () => readDoc<Record<string, number>>("shared", "guests-spend", {});

// Quien entra por acceso abierto llega hasta dos tercios del total; el resto queda para los invitados de la lista.
export const guestsOver = async (u: User, held = 0) =>
  !u.owner && ((await guestSpend())[month()] ?? 0) + held >= limit("GUESTS_MONTHLY_LIMIT_USD", 1) * (isOpen(u.email) ? 2 / 3 : 1);

/** Estimado apartado por los turnos de invitados que siguen en curso. */
let inFlight = 0;

/**
 * Revisa el tope y aparta un turno en un solo paso: sin esto, varias cuentas a la vez pasarían todas antes del primer cobro.
 * null si ya no alcanza; si alcanza, la función que libera lo apartado al terminar el turno.
 */
export const holdGuest = (u: User): Promise<(() => void) | null> =>
  exclusive("guests", async () => {
    if (await guestsOver(u, inFlight)) return null;
    if (u.owner) return () => {};
    inFlight += TURN_GUESS;
    return () => void (inFlight -= TURN_GUESS);
  });

/**
 * Registra un cobro en la cuenta y, si es de invitado, en el total de invitados.
 * Se guarda en el momento, sobre la memoria previa al turno: si el turno falla después, el gasto ya cuenta.
 * Debe llamarse dentro de exclusive(user.key).
 */
export async function charge(user: User, m: Memory, before: Memory, usd: number) {
  const u = (m.usage[today()] ??= { usd: 0, calls: 0 });
  u.usd += usd;
  u.calls += 1;
  before.usage = m.usage;
  const guests = async () => {
    const total = await guestSpend();
    await writeDoc("shared", "guests-spend", { ...total, [month()]: (total[month()] ?? 0) + usd });
  };
  // Si no se pudo guardar, el turno sigue: el gasto va también en el guardado final.
  const saved = await Promise.allSettled([save(user, before), user.owner ? null : exclusive("guests", guests)]);
  for (const s of saved) if (s.status === "rejected") console.error("[gasto sin guardar]", s.reason);
}

/* ---------- Adaptación ---------- */

const DAYS = [1, 3, 7, 16, 35];
export const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return today(d);
};

/** Guarda o reprograma una frase. ok=false la regresa al inicio. */
export function schedule(m: Memory, p: Practice, ok: boolean) {
  const same = (c: Card) => c.phrase.toLowerCase() === p.phrase.toLowerCase();
  const old = m.cards.find(same);
  // Si costó varios intentos no avanza de caja: conviene verla pronto.
  const box = !ok ? 0 : old ? Math.min(old.box + (p.attempts < 2 ? 1 : 0), DAYS.length - 1) : 0;
  // Solo cuenta como recordada si ya le tocaba repaso, es decir, otro día.
  const recalled = ok && Boolean(old?.recalled || (old && old.due <= today() && p.attempts < 2));
  const card: Card = { phrase: p.phrase, ipa: p.ipa, hint: p.hint, box, due: inDays(DAYS[box]), level: m.level, recalled };
  m.cards = [...m.cards.filter((c) => !same(c)), card].slice(-120);
}

export const dueCards = (m: Memory) =>
  m.cards.filter((c) => c.due <= today()).sort((a, b) => a.due.localeCompare(b.due) || a.box - b.box);

export const topSounds = (m: Memory) =>
  Object.entries(m.sounds).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => soundName(id));

function suggest(m: Memory): Level | null {
  return m.pace <= -4 ? (LEVELS[LEVELS.indexOf(m.level) - 1] ?? null) : null;
}

/* ---------- Voz HD ---------- */

const month = () => today().slice(0, 7);
/** Chirp 3 HD regala 1,000,000 de caracteres al mes; el tope deja margen para no pagar nunca. */
const voiceLimit = () => limit("VOICE_MONTHLY_CHARS", 900_000);
/** Caracteres por mes de todas las cuentas juntas: la cuota gratuita también es una sola. */
const voiceUsage = () => readDoc<Record<string, number>>("shared", "voice-usage", {});
const voiceOn = () => process.env.CLOUD_VOICE === "1";

// Los invitados llegan hasta dos tercios; el resto queda para la cuenta dueña.
const voiceCap = (u: User) => (u.owner ? voiceLimit() : Math.floor((voiceLimit() * 2) / 3));
/** Cuenta de una persona en el mes; solo se lleva la de quien entra por acceso abierto. */
const voiceKey = (u: User) => `${month()}/${u.key}`;

/** Lo que le queda a esta persona: del total y, si entró por acceso abierto, de su propio tope, para que nadie deje sin voz a los demás. */
const voiceLeft = (u: User, used: Record<string, number>) =>
  Math.min(
    voiceCap(u) - (used[month()] ?? 0),
    isOpen(u.email) ? limit("OPEN_VOICE_MONTHLY_CHARS", 60_000) - (used[voiceKey(u)] ?? 0) : Infinity,
  );

/** Aparta cuota de voz; false si no alcanza. */
export const reserveVoice = (u: User, chars: number): Promise<boolean> =>
  exclusive("voice", async () => {
    if (!voiceOn()) return false;
    const used = await voiceUsage();
    if (chars > voiceLeft(u, used)) return false;
    // Las cuentas por persona de meses pasados ya no sirven: se quitan para que el documento no crezca.
    const next = Object.fromEntries(Object.entries(used).filter(([k]) => !k.includes("/") || k.startsWith(month())));
    next[month()] = (used[month()] ?? 0) + chars;
    if (isOpen(u.email)) next[voiceKey(u)] = (used[voiceKey(u)] ?? 0) + chars;
    await writeDoc("shared", "voice-usage", next);
    return true;
  });

/* ---------- Hábito ---------- */

export const addXp = (m: Memory, n: number) => {
  m.xp[today()] = (m.xp[today()] ?? 0) + n;
};
const xpToday = (m: Memory) => m.xp[today()] ?? 0;

const shift = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return today(d);
};
const active = (m: Memory, daysAgo: number) => Boolean(m.xp[shift(daysAgo)] || m.usage[shift(daysAgo)]);

/** Días seguidos. Perdona un día suelto por semana: faltar una vez no debe tirar el hábito. */
function streak(m: Memory) {
  let n = 0;
  let sinceGap = 7;
  for (let i = active(m, 0) ? 0 : 1; ; i++) {
    if (active(m, i)) {
      n++;
      sinceGap++;
    } else if (sinceGap >= 6 && active(m, i + 1)) sinceGap = 0;
    else return n;
  }
}

const allowed = () => (process.env.ALLOWED_EMAILS ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
/** Está en la lista por su correo, no por acceso abierto. */
export const isListed = (email: string | null) => email !== null && allowed().includes(email.toLowerCase());
/** Un "*" en la lista abre la app a cualquier cuenta de Google. En la nube, sin lista no entra nadie; en la PC entra cualquiera. */
export const isAllowed = (email: string | null) =>
  (!allowed().length && !process.env.K_SERVICE) || (email !== null && allowed().includes("*")) || isListed(email);

/** Entró solo porque el acceso está abierto a todos. */
const isOpen = (email: string | null) => email !== null && allowed().includes("*") && !isListed(email);

/** El equipo son solo los correos de la lista: así nadie ve el progreso de desconocidos. */
export async function team(u: User): Promise<Teammate[]> {
  if (!isListed(u.email)) return [];
  const users = await listDocs<Partial<Memory>>("users");
  return users
    .map(({ id, data }) => ({ id, m: { ...empty(), ...data } }))
    .filter(({ m }) => isListed(m.email))
    .map(({ id, m }) => ({ name: callName(m) ?? "Sin nombre", me: id === u.key, xp: xpToday(m), goal: m.goal, streak: streak(m) }))
    .sort((a, b) => Number(b.me) - Number(a.me));
}

/** Texto del recordatorio, o null si hoy ya cumplió. */
export function reminder(m: Memory, others: Memory[]): { title: string; body: string } | null {
  const xp = xpToday(m);
  if (xp >= m.goal) return null;
  const hi = callName(m) ? `${callName(m)}, ` : "";
  const days = streak(m);
  const due = dueCards(m).length;
  const mate = others.find((o) => callName(o) && xpToday(o) >= o.goal);
  const next = road(m, today());
  if (next?.ready && !next.retry) return { title: `Ya puedes subir a ${next.to}`, body: `${hi}te falta el examen: son cinco retos hablados.` };
  if (xp > 0) return { title: "Ya casi llegas a tu meta", body: `${hi}te faltan ${m.goal - xp} puntos. Un ratito y listo.` };
  if (days >= 2) return { title: `Llevas ${days} días seguidos`, body: `${hi}con una plática corta la mantienes. ¿Cómo te fue hoy?` };
  if (mate) return { title: `${callName(mate)} ya practicó hoy`, body: `${hi}te toca. Te espero cuando quieras.` };
  if (due > 0) return { title: "Repaso rápido", body: `${hi}tengo ${due === 1 ? "una frase tuya" : `${due} frases tuyas`} para hoy. Son dos minutos.` };
  return { title: "¿Platicamos un ratito?", body: `${hi}cuéntame algo de tu día en inglés, aunque sea poquito.` };
}

/** Resumen de gasto para la cuenta dueña. No incluye pláticas ni recuerdos. */
export async function adminReport(u: User): Promise<AdminReport> {
  const users = (await listDocs<Partial<Memory>>("users")).map(({ data }) => ({ ...empty(), ...data }));
  if (u.key === "local") users.push(await load(u));
  const [guests, voice] = await Promise.all([guestSpend(), voiceUsage()]);
  return {
    people: users
      .map((m) => ({ name: callName(m) ?? "Sin nombre", email: m.email, ...spending(m), last: Object.keys(m.usage).sort().at(-1) ?? null }))
      .sort((a, b) => b.monthUsd - a.monthUsd),
    guestsUsd: guests[month()] ?? 0,
    guestsLimit: limit("GUESTS_MONTHLY_LIMIT_USD", 1),
    voiceChars: voice[month()] ?? 0,
    voiceLimit: voiceLimit(),
  };
}

/** Huella para que cada equipo se reconozca, sin mandar la dirección de los demás. */
const deviceId = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex").slice(0, 16);

export async function publicState(u: User, m: Memory): Promise<AppState> {
  const { level, practice, turns, facts, weak, lessonsDone } = m;
  let session: Session | null = null;
  if (m.session) {
    const { exchanges: _, ...rest } = m.session;
    session = rest;
  }
  return {
    level, session, practice, turns, facts, weak, lessonsDone,
    phrases: m.cards.length,
    due: dueCards(m).length,
    sounds: topSounds(m),
    suggest: suggest(m),
    road: road(m, today()),
    exam: m.exam && { number: m.exam.results.length + 1, total: EXAM.tasks, ask: taskOf(m.exam).ask },
    streak: streak(m),
    xp: xpToday(m),
    goal: m.goal,
    week: [6, 5, 4, 3, 2, 1, 0].map((i) => ({ day: shift(i), active: active(m, i) })),
    push: m.push.map((s) => deviceId(s.endpoint)),
    remindHour: m.remindHour,
    name: callName(m),
    nick: m.nick,
    nickSay: m.nickSay,
    admin: u.owner,
    build: process.env.K_REVISION ?? null,
    cloudVoice: voiceOn() && voiceLeft(u, await voiceUsage()) > 0,
    email: u.email,
  };
}
