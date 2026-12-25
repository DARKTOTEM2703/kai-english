import { createHash } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import { parseJson, readLimited, SMALL, tooLarge } from "@/lib/body";
import { tooFast } from "@/lib/rate";
import { reserveVoice } from "@/lib/store";
import { VOICES } from "@/lib/tutor";
import { readClip, saveClip } from "@/lib/voice-cache";
import { currentUser, unauthorized } from "@/lib/user";

const auth = new GoogleAuth({ scopes: "https://www.googleapis.com/auth/cloud-platform" });
const LOCALE = { en: "en-US", es: "es-US" } as const;

const mp3 = (data: Buffer) =>
  new Response(new Uint8Array(data), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
// El cliente usa la voz del navegador ante cualquier error.
const unavailable = () => new Response(null, { status: 503 });

/** POST a propósito: en la URL, lo que dice Kai quedaría escrito en los registros de Cloud Run. */
export async function POST(req: Request) {
  // Exigir JSON y mismo origen impide que otra web gaste la cuota.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return new Response(null, { status: 403 });

  const user = await currentUser(req);
  if (!user) return unauthorized();
  // Cada turno pide dos o tres audios; al rebasar, el cliente usa la voz del navegador.
  if (tooFast(`voice:${user.key}`, 60)) return new Response(null, { status: 429 });

  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const q = (parseJson(raw) ?? {}) as Record<string, unknown>;
  const lang = q.lang === "es" ? "es" : "en";
  const text = typeof q.text === "string" ? q.text.trim() : "";
  const voice = typeof q.voice === "string" ? q.voice : "";
  const rate = Math.min(1.2, Math.max(0.6, Number(q.rate) || 1));
  if (!text || text.length > 600 || !Object.hasOwn(VOICES, voice)) return new Response(null, { status: 400 });

  const clip = `${createHash("sha256").update([lang, voice, rate, text].join("|")).digest("hex").slice(0, 32)}.mp3`;
  const cached = await readClip(user.key, clip);
  if (cached) return mp3(cached);

  // Se aparta la cuota antes de llamar, para no rebasarla con peticiones simultáneas.
  const allowed = await reserveVoice(user, text.length);
  if (!allowed) return unavailable();

  try {
    const token = await auth.getAccessToken();
    const res = await fetch(`${process.env.TTS_BASE_URL || "https://texttospeech.googleapis.com"}/v1/text:synthesize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-goog-user-project": process.env.GOOGLE_CLOUD_PROJECT ?? "",
      },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: LOCALE[lang], name: `${LOCALE[lang]}-Chirp3-HD-${voice}` },
        audioConfig: { audioEncoding: "MP3", speakingRate: rate },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
    const audio = Buffer.from(((await res.json()) as { audioContent: string }).audioContent, "base64");
    // Si no se pudo guardar, el audio ya pagado se entrega igual.
    await saveClip(user.key, clip, audio).catch((err) => console.error("[voz: caché]", err));
    return mp3(audio);
  } catch (err) {
    console.error("[/api/voice]", err);
    return unavailable();
  }
}
