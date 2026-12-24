import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { User } from "./user";
import { soundName } from "./phonetics";
import { LEVELS, type AppState, type Lesson, type Level, type Practice, type Session, type Turn } from "./tutor";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), ".data");

/** Repaso espaciado (Leitner): cada acierto aleja la siguiente fecha. */
export type Card = { phrase: string; ipa: string; hint: string; box: number; due: string };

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
  /** Gasto por día local (AAAA-MM-DD). */
  usage: Record<string, { usd: number; calls: number }>;
};

const empty = (): Memory => ({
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
  usage: {},
});

// En la PC se conserva memory.json; en la nube hay un archivo por persona.
const fileOf = (u: User) => (u.key === "local" ? path.join(DATA_DIR, "memory.json") : path.join(DATA_DIR, "users", `${u.key}.json`));

async function readJson<T extends object>(file: string, initial: T): Promise<T> {
  try {
    return { ...initial, ...JSON.parse(await readFile(file, "utf8")) };
  } catch (err) {
    // Solo un archivo inexistente es "memoria nueva"; si está dañado, no se pisa ni se ignora el gasto.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return initial;
    throw err;
  }
}

async function writeJson(file: string, data: object) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

export const load = (u: User): Promise<Memory> => readJson(fileOf(u), empty());
export const save = (u: User, m: Memory) => writeJson(fileOf(u), m);

/** Borra lo personal, conserva el gasto para que los límites sigan valiendo. */
export const forget = (m: Memory): Memory => ({
  ...empty(),
  level: m.level,
  usage: m.usage,
});

// Una operación a la vez por persona (y por archivo compartido): evita perder escrituras o rebasar límites.
const chains = new Map<string, Promise<unknown>>();
export function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {}).finally(() => chains.get(key) === tail && chains.delete(key));
  chains.set(key, tail);
  return run;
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
  const monthLimit = limit("MONTHLY_LIMIT_USD", 1);
  const left = Math.max(0, Math.min(dayLimit - dayUsd, monthLimit - monthUsd));
  const perTurn = calls >= 5 ? usd / calls : TURN_GUESS;
  return { dayUsd, dayLimit, monthUsd, monthLimit, turnsLeft: Math.floor(left / perTurn) };
}

/** Gasto mensual de todos los invitados juntos. La cuenta dueña no cuenta aquí: su cuota queda reservada. */
const GUESTS_FILE = path.join(DATA_DIR, "guests-spend.json");
const guestSpend = () => readJson<Record<string, number>>(GUESTS_FILE, {});

export const guestsOver = async (u: User) =>
  !u.owner && ((await guestSpend())[month()] ?? 0) >= limit("GUESTS_MONTHLY_LIMIT_USD", 1);

/** Registra un cobro en la cuenta y, si es de invitado, en el total de invitados. */
export async function charge(user: User, m: Memory, usd: number) {
  const u = (m.usage[today()] ??= { usd: 0, calls: 0 });
  u.usd += usd;
  u.calls += 1;
  if (user.owner) return;
  await exclusive("guests", async () => {
    const total = await guestSpend();
    await writeJson(GUESTS_FILE, { ...total, [month()]: (total[month()] ?? 0) + usd });
  });
}

/* ---------- Adaptación ---------- */

const DAYS = [1, 3, 7, 16, 35];
const inDays = (n: number) => {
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
  const card = { phrase: p.phrase, ipa: p.ipa, hint: p.hint, box, due: inDays(DAYS[box]) };
  m.cards = [...m.cards.filter((c) => !same(c)), card].slice(-120);
}

export const dueCards = (m: Memory) =>
  m.cards.filter((c) => c.due <= today()).sort((a, b) => a.due.localeCompare(b.due) || a.box - b.box);

export const topSounds = (m: Memory) =>
  Object.entries(m.sounds).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => soundName(id));

function suggest(m: Memory): Level | null {
  if (Math.abs(m.pace) < 4) return null;
  return LEVELS[LEVELS.indexOf(m.level) + Math.sign(m.pace)] ?? null;
}

/* ---------- Voz HD ---------- */

const month = () => today().slice(0, 7);
/** Chirp 3 HD regala 1,000,000 de caracteres al mes; el tope deja margen para no pagar nunca. */
const voiceLimit = () => limit("VOICE_MONTHLY_CHARS", 900_000);
/** Caracteres por mes de todas las cuentas juntas: la cuota gratuita también es una sola. */
const VOICE_FILE = path.join(DATA_DIR, "voice-usage.json");
const voiceUsage = () => readJson<Record<string, number>>(VOICE_FILE, {});
const voiceOn = () => process.env.CLOUD_VOICE === "1";

// Los invitados llegan hasta dos tercios; el resto queda para la cuenta dueña.
const voiceCap = (u: User) => (u.owner ? voiceLimit() : Math.floor((voiceLimit() * 2) / 3));

/** Aparta cuota de voz; false si no alcanza. */
export const reserveVoice = (u: User, chars: number): Promise<boolean> =>
  exclusive("voice", async () => {
    if (!voiceOn()) return false;
    const used = await voiceUsage();
    const total = (used[month()] ?? 0) + chars;
    if (total > voiceCap(u)) return false;
    await writeJson(VOICE_FILE, { ...used, [month()]: total });
    return true;
  });

function streak(m: Memory) {
  const d = new Date();
  if (!m.usage[today(d)]) d.setDate(d.getDate() - 1);
  let n = 0;
  while (m.usage[today(d)]) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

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
    streak: streak(m),
    cloudVoice: voiceOn() && ((await voiceUsage())[month()] ?? 0) < voiceCap(u),
    email: u.email,
    usage: spending(m),
  };
}
