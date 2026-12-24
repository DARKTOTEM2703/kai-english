import { VOICES, type Level, type Segment, type VoiceName } from "./tutor";

const RATE: Record<Level, number> = { A1: 0.82, A2: 0.88, B1: 0.95, B2: 1, C1: 1.02 };
export const SLOW = 0.72;

export type Line = Segment & { slow?: boolean };
type Lang = Segment["lang"];

const supported = () => typeof window !== "undefined" && "speechSynthesis" in window;

let turn = 0;
let queue: SpeechSynthesisUtterance[] = []; // Mantiene la referencia: Chrome pierde "end" si se libera.
let primed = false;
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
let player: HTMLAudioElement | undefined;

/** iOS solo permite audio posterior si la primera voz sale de un gesto del usuario. */
export function primeVoice() {
  if (primed || !supported()) return;
  primed = true;
  // El mismo reproductor debe sonar una vez dentro del toque; si no, iOS bloquea la voz HD.
  player ??= new Audio();
  player.src = SILENCE;
  player.play().catch(() => {});
  speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

export function stopVoice() {
  turn++;
  queue = [];
  player?.pause();
  if (supported()) speechSynthesis.cancel();
}

const quality = (v: SpeechSynthesisVoice, lang: Lang) =>
  // Una voz multilingüe habla ambos idiomas: Kai suena como una sola persona.
  (/multilingual/i.test(v.name) ? 8 : 0) +
  (/natural|neural|premium|enhanced/i.test(v.name) ? 4 : 0) +
  (/google|samantha|paulina/i.test(v.name) ? 2 : 0) +
  (new RegExp(lang === "en" ? "^en[-_]US" : "^es[-_](MX|US|419)", "i").test(v.lang) ? 3 : 0) +
  (/andrew|brian/i.test(v.name) ? 1 : 0);

/** Voces útiles para un idioma, de la más natural a la menos. */
export function voicesFor(lang: Lang): SpeechSynthesisVoice[] {
  if (!supported()) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith(lang) || /multilingual/i.test(v.name))
    .sort((a, b) => quality(b, lang) - quality(a, lang));
}

const key = (lang: Lang) => `voice-${lang}`;
export const savedVoice = (lang: Lang) => localStorage.getItem(key(lang)) ?? "";
export const saveVoice = (lang: Lang, name: string) => localStorage.setItem(key(lang), name);

export const savedKai = (): VoiceName => {
  const v = localStorage.getItem("voice-kai") ?? "";
  return Object.hasOwn(VOICES, v) ? (v as VoiceName) : "Charon";
};
export const saveKai = (v: string) => localStorage.setItem("voice-kai", v);

export const SPEEDS = { "0.85": "Más lento", "1": "Normal", "1.12": "Más rápido" };
export const savedSpeed = () => localStorage.getItem("voice-speed") ?? "1";
export const saveSpeed = (v: string) => localStorage.setItem("voice-speed", v);

const rateOf = ({ lang, slow }: Line, level: Level) =>
  Math.round((slow ? SLOW : (lang === "es" ? 1 : RATE[level]) * Number(savedSpeed())) * 100) / 100;

function pick(lang: Lang) {
  const list = voicesFor(lang);
  return list.find((v) => v.name === savedVoice(lang)) ?? list[0];
}

let respell: ((text: string) => string) | null = null;
/** La voz lee el nombre como suena ("Yafet") aunque en pantalla se escriba bien ("Jafeth"). */
export function setNameSound(name: string | null, say: string | null) {
  if (!name || !say) return void (respell = null);
  const word = new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
  respell = (text) => text.replace(word, () => say);
}

/** Habla con la voz HD y, si no está disponible, con la del navegador. */
export function speak(lines: Line[], level: Level, cloud: boolean, onEnd: (failed: boolean) => void) {
  stopVoice();
  if (respell) lines = lines.map((l) => ({ ...l, text: respell!(l.text) }));
  if (cloud) void speakCloud(lines, level, onEnd);
  else speakLocal(lines, level, onEnd);
}

/** Repetir una frase no vuelve a pedirla; se vacía al cerrar la página. */
const clipCache = new Map<string, Blob>();

async function speakCloud(lines: Line[], level: Level, onEnd: (failed: boolean) => void) {
  const mine = turn;
  const audio = (player ??= new Audio());
  // Se piden todas a la vez para que no haya huecos entre idiomas.
  const clips = lines.map(async (line) => {
    const body = JSON.stringify({ lang: line.lang, text: line.text, voice: savedKai(), rate: rateOf(line, level) });
    const heard = clipCache.get(body);
    if (heard) return heard;
    const res = await fetch("/api/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (!res.ok) throw new Error("voz no disponible");
    const blob = await res.blob();
    clipCache.set(body, blob);
    if (clipCache.size > 40) clipCache.delete(clipCache.keys().next().value!);
    return blob;
  });
  clips.forEach((c) => c.catch(() => {}));

  for (let i = 0; i < lines.length; i++) {
    let url = "";
    try {
      const blob = await clips[i];
      if (mine !== turn) return;
      url = URL.createObjectURL(blob);
      audio.src = url;
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onpause = () => mine !== turn && resolve();
        audio.onerror = () => reject(new Error("audio"));
        audio.play().catch(reject);
      });
      if (mine !== turn) return;
    } catch {
      if (mine === turn) speakLocal(lines.slice(i), level, onEnd);
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  turn++;
  onEnd(false);
}

function speakLocal(lines: Line[], level: Level, onEnd: (failed: boolean) => void) {
  stopVoice();
  const mine = turn;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const end = (failed: boolean) => {
    clearTimeout(watchdog);
    if (mine !== turn) return;
    turn++;
    onEnd(failed);
  };
  if (!supported() || !lines.length) return end(!supported());

  queue = lines.flatMap((line) =>
    // Una frase por utterance: Chrome corta las que duran más de ~15 s.
    (line.text.match(/[^.!?]+[.!?]*\s*/g) ?? [line.text])
      .filter((s) => s.trim())
      .map((sentence) => {
        const u = new SpeechSynthesisUtterance(sentence.trim());
        const voice = pick(line.lang);
        if (voice) u.voice = voice;
        u.lang = line.lang === "en" ? "en-US" : "es-MX";
        u.rate = rateOf(line, level);
        u.onerror = () => end(true);
        return u;
      }),
  );
  if (!queue.length) return end(false);
  queue[queue.length - 1].onend = () => end(false);
  // Sin voces instaladas algunos navegadores nunca avisan que terminaron.
  const chars = lines.reduce((n, l) => n + l.text.length, 0);
  watchdog = setTimeout(() => {
    if (mine === turn) speechSynthesis.cancel();
    end(true);
  }, 6000 + chars * 160);
  queue.forEach((u) => speechSynthesis.speak(u));
}
