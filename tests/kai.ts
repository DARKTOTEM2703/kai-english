/**
 * Banco de pruebas de la plática: corre la ruta real /api/chat con una IA de guion.
 * Intercepta la red, así que también revisa lo que se le manda a Gemini. Nada sale a internet ni gasta.
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { GoogleAuth } from "google-auth-library";
import type { Memory } from "../lib/store";
import type { Reply } from "../lib/tutor";

const DATA = await mkdtemp(path.join(tmpdir(), "kai-test-"));
const SECRET = "clave-de-prueba";
Object.assign(process.env, {
  DATA_DIR: DATA,
  STORE: "",
  GOOGLE_CLIENT_ID: "prueba",
  GOOGLE_CLOUD_PROJECT: "prueba",
  GOOGLE_CLOUD_LOCATION: "global",
  GEMINI_MODEL: "gemini-3.1-flash-lite",
  OWNER_EMAIL: "duena@example.com",
  ALLOWED_EMAILS: "*",
  DAILY_LIMIT_USD: "0.10",
  OPEN_MONTHLY_LIMIT_USD: "0.20",
  GUESTS_MONTHLY_LIMIT_USD: "1",
  LOG_USAGE: "",
});
await mkdir(DATA, { recursive: true });
await writeFile(path.join(DATA, "session.json"), JSON.stringify({ secret: SECRET }));
after(() => rm(DATA, { recursive: true, force: true }));

/* ---------- IA de guion ---------- */

/** json: respuesta normal. text: respuesta tal cual, para probar una cortada. status: error de Google. down: sin red. */
type Answer = { json: object } | { text: string } | { status: number } | { down: true };
type Call = { model: string; system: string; prompt: string; audio: boolean; history: number };

let script: Answer[] = [];
let calls: Call[] = [];
/** Llamadas fuera del guion. La app atrapa los errores de red, así que se anotan para reclamarlas al final del turno. */
let surprises: string[] = [];
const surprise = (what: string) => {
  surprises.push(what);
  return new Error(what);
};
/** Lo que cuesta cada llamada simulada: 1000 tokens de entrada y 100 de salida. */
const USAGE = { promptTokenCount: 1000, candidatesTokenCount: 100, promptTokensDetails: [{ modality: "TEXT", tokenCount: 1000 }] };
export const COST = { chat: (1000 * 0.25 + 100 * 1.5) / 1e6, sounds: (1000 * 0.3 + 100 * 2.5) / 1e6 };

type Part = { text?: string; inlineData?: unknown };
type Body = { contents: { parts: Part[] }[]; systemInstruction?: { parts: Part[] } };
const textOf = (parts: Part[] = []) => parts.map((p) => p.text ?? "").join("\n");

globalThis.fetch = async (input, init) => {
  const url = String(input);
  const name = /aiplatform\.googleapis\.com\/.*\/models\/([^/:]+):generateContent/.exec(url)?.[1];
  if (!name) throw surprise(`Salida a internet no prevista: ${url}`);
  const body = JSON.parse(String(init?.body)) as Body;
  const last = body.contents.at(-1)!.parts;
  calls.push({
    model: name,
    system: textOf(body.systemInstruction?.parts),
    prompt: textOf(last),
    audio: last.some((p) => p.inlineData),
    history: body.contents.length - 1,
  });
  const next = script.shift();
  if (!next) throw surprise("La app llamó a la IA más veces de lo previsto");
  if ("down" in next) throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("sin red"), { code: "ENOTFOUND" }) });
  if ("status" in next) return Response.json({ error: { code: next.status, message: "falla simulada", status: "INTERNAL" } }, { status: next.status });
  const text = "text" in next ? next.text : JSON.stringify(next.json);
  return Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: USAGE });
};
// El SDK de Gemini trae su propia copia de google-auth-library: se toma esa, no la de la app.
const sdk = createRequire(import.meta.resolve("@google/genai"))("google-auth-library") as { GoogleAuth: typeof GoogleAuth };
sdk.GoogleAuth.prototype.getRequestHeaders = async () => new Headers({ authorization: "Bearer prueba" });

/* ---------- Respuestas de Gemini ---------- */

/** Turno de plática sin nada que corregir; cada prueba cambia lo que le importa. */
export const talk = (change: object = {}): Answer => ({
  json: {
    heard: "", quote: "", say: [{ lang: "en", text: "Nice! What else?" }], practice: null, tip: null,
    remember: [], weak: null, fit: "right", lessonDone: false, ...change,
  },
});
/** Sonidos que "oyó" la transcripción. */
export const sounds = (ipa: string): Answer => ({ text: ipa });
export const grade = (change: object = {}): Answer => ({
  json: { heard: "I went to the park", quote: "", ok: true, better: "I went to the park.", why: "Bien.", ...change },
});

/* ---------- Alumno ---------- */

function wav(samples: number, amplitude: number) {
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM, mono, 16 kHz, 16 bits: lo mismo que la grabadora
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(amplitude * Math.sin(i / 8)), 44 + i * 2);
  return buf;
}
export const VOICE = wav(16_000, 8000);
export const SILENCE = wav(16_000, 100);

const chat = await import("../app/api/chat/route");
const store = await import("../lib/store");

const sign = (data: string) => createHmac("sha256", SECRET).update(data).digest("base64url");
let people = 0;

type Turn = { status: number; error?: string; raw: string; calls: Call[] } & Reply;

/** Una persona nueva en cada prueba: así no comparten memoria ni el límite de solicitudes por minuto. */
export async function student(memory: Partial<Memory> = {}) {
  const sub = `alumno-${++people}`;
  const email = `${sub}@example.com`;
  const user = { key: createHash("sha256").update(sub).digest("hex").slice(0, 24), name: null, email, owner: false };
  const data = Buffer.from(JSON.stringify({ sub, email, name: null, exp: Date.now() + 600_000 })).toString("base64url");
  const cookie = `kai_session=${data}.${sign(data)}`;
  await store.save(user, { ...store.empty(), ...memory });

  return {
    memory: () => store.load(user),
    /** Manda audio o un mensaje; answers es el guion de la IA y debe usarse completo. */
    async send(input: Buffer | object, ...answers: Answer[]): Promise<Turn> {
      script = [...answers];
      calls = [];
      surprises = [];
      const audio = Buffer.isBuffer(input);
      const res = await chat.POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { cookie, "Content-Type": audio ? "audio/wav" : "application/json" },
          body: audio ? new Uint8Array(input) : JSON.stringify(input),
        }),
      );
      const raw = await res.text();
      assert.deepEqual(surprises, []);
      assert.equal(script.length, 0, "La app llamó a la IA menos veces de lo previsto");
      return { ...JSON.parse(raw), raw, status: res.status, calls };
    },
    async spent() {
      return (await store.load(user)).usage[store.today()]?.usd ?? 0;
    },
  };
}
/** Compara dinero sin tropezar con los decimales de la máquina. */
export const sameUsd = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} USD en vez de ${b} USD`);
/** Calla los avisos que la app escribe a propósito cuando algo falla. */
export const quiet = () => {
  console.warn = console.error = () => {};
};
