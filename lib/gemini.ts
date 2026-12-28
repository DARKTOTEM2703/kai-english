import "server-only";
import { ApiError, GoogleGenAI, type GenerateContentParameters, type GenerateContentResponseUsageMetadata, type Part, type ThinkingLevel } from "@google/genai";
import { buildSystemPrompt, EXAM_SCHEMA, examPrompt, REPLY_SCHEMA } from "./prompt";
import type { Memory } from "./store";
import type { Segment } from "./tutor";

/** USD por millón de tokens, endpoint global. Fuente: cloud.google.com/vertex-ai/generative-ai/pricing (24-dic-2026). */
const PRICES: Record<string, { text: number; audio: number; output: number }> = {
  "gemini-3.1-flash-lite": { text: 0.25, audio: 0.5, output: 1.5 },
  "gemini-3.5-flash-lite": { text: 0.3, audio: 0.3, output: 2.5 },
};

export const model = () => process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
/** Sin precio conocido no se puede respetar el límite de gasto, así que no se llama. */
export const hasPrice = () => Object.hasOwn(PRICES, model());

/** El único de los baratos que transcribió bien los sonidos en las pruebas. */
const PHONETIC_MODEL = "gemini-3.5-flash-lite";

/** El turno más largo medido usó menos de la mitad; un JSON cortado no sirve, por eso el margen. */
const MAX_OUTPUT = 600;
const HISTORY = 10;
/** Plática y corrección salen de la misma llamada, así que comparten temperatura. */
const chatTemperature = () => Number(process.env.CHAT_TEMPERATURE) || 0.7;

function cost(name: string, u: GenerateContentResponseUsageMetadata | undefined) {
  const p = PRICES[name];
  // Sin datos de uso se cobra un turno caro: mejor contar de más que de menos.
  if (!u) return (4000 * p.audio + MAX_OUTPUT * p.output) / 1e6;
  const audio = u.promptTokensDetails?.find((d) => d.modality === "AUDIO")?.tokenCount ?? 0;
  const text = (u.promptTokenCount ?? 0) - audio;
  const output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  return (text * p.text + audio * p.audio + output * p.output) / 1e6;
}

let client: GoogleGenAI | undefined;
const getClient = () =>
  (client ??= new GoogleGenAI({
    enterprise: true, // Vertex AI; autentica con Application Default Credentials
    project: process.env.GOOGLE_CLOUD_PROJECT,
    location: process.env.GOOGLE_CLOUD_LOCATION || "global",
    httpOptions: { timeout: 30_000 },
  }));

/** Falla de la IA con lo que pudo haber costado. */
export class AiError extends Error {
  readonly usd: number;
  constructor(usd: number, cause: unknown) {
    super("Falló la llamada a la IA", { cause });
    this.usd = usd;
  }
}

// Fallas en las que la solicitud ni siquiera llegó a Google.
const UNSENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);

function reachedGoogle(err: unknown) {
  for (let e = err; e instanceof Error; e = e.cause) if (UNSENT.has((e as NodeJS.ErrnoException).code ?? "")) return false;
  return true;
}

async function generate(params: GenerateContentParameters) {
  try {
    return await getClient().models.generateContent(params);
  } catch (err) {
    // Google solo cobra respuestas 200. Si se cortó la espera no se sabe, así que se cuenta un turno caro.
    const free = err instanceof ApiError || !reachedGoogle(err);
    throw new AiError(free ? 0 : cost(params.model, undefined), err);
  }
}

// A ciegas: si supiera qué frase esperar, "oiría" la versión correcta.
const PHONETIC_PROMPT =
  "Transcribe this clip phonetically. The speaker is an English learner who may mispronounce words, so the result may contain non-words. Do NOT autocorrect to the words that would make sense: write what the sounds really are. Output one line: every word in IPA. Include every single word, even short, fast or repeated-sounding ones and each part of a number (two spoken words are two IPA words). Never skip a word and never add one that was not spoken.";

export async function transcribeSounds(wav: string): Promise<{ ipa: string; usd: number }> {
  const res = await generate({
    model: PHONETIC_MODEL,
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: wav } }, { text: PHONETIC_PROMPT }] }],
    config: { temperature: 0, maxOutputTokens: 300, thinkingConfig: { thinkingLevel: "MINIMAL" as ThinkingLevel } },
  });
  return { ipa: (res.text ?? "").trim(), usd: cost(PHONETIC_MODEL, res.usageMetadata) };
}

export type RawReply = {
  heard: string;
  /** Palabras exactas que está corrigiendo; el servidor comprueba que sí se dijeron. */
  quote: string;
  say: Segment[];
  practice: { phrase: string; ipa: string; hint: string } | null;
  tip: string | null;
  remember: string[];
  weak: string | null;
  fit: "easy" | "right" | "hard";
  lessonDone: boolean;
};

export async function askKai(m: Memory, input: Part[]): Promise<{ reply: RawReply | null; usd: number }> {
  // Del pasado solo viaja texto: reenviar audios multiplicaría el costo.
  const history = m.turns.slice(-HISTORY).map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [{ text: t.text }],
  }));
  if (history[0]?.role === "model") history.unshift({ role: "user", parts: [{ text: "(conversation so far)" }] });

  const res = await generate({
    model: model(),
    contents: [...history, { role: "user", parts: input }],
    config: {
      systemInstruction: buildSystemPrompt(m),
      temperature: chatTemperature(),
      maxOutputTokens: MAX_OUTPUT,
      responseMimeType: "application/json",
      responseJsonSchema: REPLY_SCHEMA,
      thinkingConfig: { thinkingLevel: (process.env.GEMINI_THINKING_LEVEL || "MINIMAL") as ThinkingLevel },
    },
  });
  if (process.env.LOG_USAGE) console.log("[usage]", JSON.stringify(res.usageMetadata));

  let reply: RawReply | null = null;
  try {
    const parsed = JSON.parse(res.text ?? "") as RawReply;
    parsed.say = parsed.say.filter((s) => s.text?.trim());
    if (parsed.say.length) reply = parsed;
  } catch {
    // Respuesta cortada o vacía: se cobra igual y se reporta arriba.
  }
  return { reply, usd: cost(model(), res.usageMetadata) };
}

export type Grade = { heard: string; quote: string; ok: boolean; better: string; why: string };

export async function gradeAnswer(level: string, task: { ask: string; need: string }, wav: string): Promise<{ grade: Grade | null; usd: number }> {
  const res = await generate({
    model: model(),
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: wav } }] }],
    config: {
      systemInstruction: examPrompt(level, task.ask, task.need),
      temperature: 0.1,
      maxOutputTokens: 400,
      responseMimeType: "application/json",
      responseJsonSchema: EXAM_SCHEMA,
      thinkingConfig: { thinkingLevel: "MINIMAL" as ThinkingLevel },
    },
  });
  if (process.env.LOG_USAGE) console.log("[grade]", JSON.stringify(res.usageMetadata));
  let grade: Grade | null = null;
  try {
    grade = JSON.parse(res.text ?? "") as Grade;
  } catch {
    // Se cobra igual y se pide repetir.
  }
  return { grade, usd: cost(model(), res.usageMetadata) };
}
