/**
 * Compara dos transcripciones IPA y marca solo los errores que importan a hispanohablantes.
 * Las demás diferencias (vocales débiles, acento) se ignoran: son ruido o variación normal.
 */
type Sound = { id: string; name: string; tips: string[] };

const SOUNDS = {
  th: { id: "th", name: "TH (think, the)", tips: [
    "asoma la punta de la lengua entre los dientes y deja salir el aire",
    "no la hagas como T ni como S: la lengua toca los dientes y soplas suavecito",
  ] },
  i: { id: "i", name: "I corta y larga (ship, sheep)", tips: [
    "cuida la I: en ship es corta y relajada, en sheep es larga y con sonrisa",
    "fíjate en la vocal: si es corta, relaja la boca; si es larga, estírala como sonriendo",
  ] },
  v: { id: "v", name: "V y B", tips: [
    "para la V, toca el labio de abajo con los dientes de arriba y haz que vibre",
    "distingue V de B: la V vibra entre dientes y labio, la B junta los dos labios",
  ] },
  w: { id: "w", name: "W (was, work)", tips: ["redondea los labios como en 'uuu', sin meter una G antes"] },
  sh: { id: "sh", name: "SH y CH", tips: ["SH es suave, como pidiendo silencio; CH es un golpe, como en 'chico'"] },
  z: { id: "z", name: "J y Y", tips: ["la J de job empieza con un golpecito, como 'dch'; la Y de yes es suave, como una 'i'"] },
  es: { id: "es", name: "S inicial (stop, school)", tips: ["empieza directo con la S, sin poner una E antes"] },
  end: { id: "end", name: "Consonantes finales", tips: [
    "no te comas el final de la palabra: que se oiga la última consonante",
    "marca bien el último sonido, ahí se nota si es pasado o plural",
  ] },
  word: { id: "word", name: "Palabra completa", tips: ["escucha otra vez esa palabra y dila despacio"] },
} satisfies Record<string, Sound>;
export type SoundId = keyof typeof SOUNDS;
export const soundName = (id: string) => (SOUNDS as Record<string, Sound>)[id]?.name ?? id;

const VOWELS = "aeiouɪʊəɛɔæɑ";
const isVowel = (c: string) => VOWELS.includes(c);

/** Un carácter por sonido y sin marcas que varían entre transcripciones. */
export function normalize(ipa: string): string[] {
  return ipa
    .replace(/[/[\]ˈˌ.ˑ'’?!,\u0361\u035c\u0329\u032f\u0303\u02b0]/g, "")
    .replace(/t͡ʃ|tʃ/g, "ʧ")
    .replace(/d͡ʒ|dʒ/g, "ʤ")
    .replace(/iː/g, "i")
    .replace(/ː/g, "")
    .replace(/[ɹɾ]/g, (c) => (c === "ɾ" ? "t" : "r"))
    .replace(/[ɝɚ]|ɜr?/g, "ər")
    .replace(/ʌ/g, "ə")
    .replace(/ɒ/g, "ɑ")
    .replace(/ɡ/g, "g")
    .replace(/β/g, "b")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

type Step = [want: string | null, got: string | null];

/** Alineación de costo mínimo. */
function align<T>(a: T[], b: T[], cost: (x: T, y: T) => number, gap: number): [T | null, T | null][] {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j * gap : j === 0 ? i * gap : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j - 1] + cost(a[i - 1], b[j - 1]), d[i - 1][j] + gap, d[i][j - 1] + gap);
  const out: [T | null, T | null][] = [];
  let i = a.length;
  let j = b.length;
  while (i || j) {
    if (i && j && Math.abs(d[i][j] - d[i - 1][j - 1] - cost(a[i - 1], b[j - 1])) < 1e-9) out.unshift([a[--i], b[--j]]);
    else if (i && Math.abs(d[i][j] - d[i - 1][j] - gap) < 1e-9) out.unshift([a[--i], null]);
    else out.unshift([null, b[--j]]);
  }
  return out;
}

const phoneCost = (x: string, y: string) => (x === y ? 0 : isVowel(x) === isVowel(y) ? 0.8 : 1.5);
const phones = (a: string, b: string): Step[] => align([...a], [...b], phoneCost, 1);
const distance = (a: string, b: string) =>
  phones(a, b).reduce((n, [x, y]) => n + (x && y ? phoneCost(x, y) : 1), 0) / Math.max(a.length, b.length);

// Sin acento en la frase, su vocal y su consonante final cambian con naturalidad.
const WEAK = new Set("a an and the to of for or at as is it in on was were i you he she we they my your his her their that than them been be are am do does can have has had will would".split(" "));

function diagnose(want: string, got: string, weak: boolean): SoundId | null {
  const steps = phones(want, got);
  for (let k = 0; k < steps.length; k++) {
    const [w, g] = steps[k];
    if (w === g) continue;
    if ((w === "θ" || w === "ð") && g && "tdszf".includes(g)) return "th";
    if ((w === "v" && g === "b") || (w === "b" && g === "v")) return "v";
    if ((w === "ʃ" && g && "ʧs".includes(g)) || (w === "ʧ" && g === "ʃ")) return "sh";
    if ((w === "ʤ" && g === "j") || (w === "j" && g === "ʤ")) return "z";
    if (w === null && g === "g" && steps[k + 1]?.[0] === "w") return "w";
    if (w === "w" && g && "gbv".includes(g)) return "w";
    if (k === 0 && w === null && g && "eɛ".includes(g) && want[0] === "s") return "es";
    if (weak) continue;
    // La "i" átona final (happy, very) varía: solo cuenta dentro de la palabra.
    if (((w === "i" && g === "ɪ") || (w === "ɪ" && g === "i")) && k < steps.length - 1 && steps[k + 1]?.[0] !== "ŋ") return "i";
    if (g === null && w && !isVowel(w) && k === steps.length - 1 && steps.length > 2) return "end";
  }
  return !weak && distance(want, got) > 0.5 ? "word" : null;
}

/** "twɛntiθri" son dos palabras dichas de corrido: se separan para no dar por faltante la segunda. */
function unglue(want: string[], got: string[]): string[] {
  if (got.length >= want.length) return got;
  return got.flatMap((g) => {
    for (let i = 0; i + 1 < want.length; i++) {
      const [a, b] = [want[i], want[i + 1]];
      if (g.length <= Math.max(a.length, b.length) || distance(a + b, g) > 0.35) continue;
      let seen = 0;
      let cut = 0;
      for (const [w, h] of phones(a + b, g)) {
        if (w !== null && seen++ === a.length) break;
        if (h !== null) cut++;
      }
      // La segunda palabra tiene que estar ahí de verdad, no solo parecerse el conjunto.
      if (cut > 0 && cut < g.length && distance(b, g.slice(cut)) <= 0.5) return [g.slice(0, cut), g.slice(cut)];
    }
    return [g];
  });
}

export type WordIssue = { word: string; sound: SoundId; tip: string };
export type Verdict = { score: number; issues: WordIssue[]; matches: boolean };

const CLEAR = new Set<SoundId>(["th", "v", "w", "sh", "z", "es"]);
/** Sin un sonido concreto mal, el fallo puede ser de la transcripción y no de la persona: conviene oír otra vez. */
export const unsure = (v: Verdict) => v.matches && !v.issues.some((i) => CLEAR.has(i.sound));

/** matches=false: dijo otra cosa, no un intento de la frase. */
export function compare(phrase: string, wantIpa: string, gotIpa: string): Verdict {
  const words = phrase.replace(/[^\p{L}\p{N}'’\s-]/gu, "").split(/[\s-]+/).filter(Boolean);
  const want = normalize(wantIpa);
  const got = unglue(want, normalize(gotIpa));
  if (!got.length || !want.length) return { score: 0, issues: [], matches: false };

  const issues: WordIssue[] = [];
  let off = 0;
  let i = 0;
  for (const [w, g] of align(want, got, (x, y) => distance(x, y) * 1.4, 0.75)) {
    if (w === null) { off += 0.5; continue; }
    const word = words.length === want.length ? words[i] : w;
    i++;
    const weak = WEAK.has(word.toLowerCase());
    if (g === null) {
      off++;
      if (!weak) issues.push({ word, sound: "word", tip: "te faltó esta palabra" });
      continue;
    }
    if (distance(w, g) > 0.6) off++;
    const sound = diagnose(w, g, weak);
    if (sound) {
      const { tips } = SOUNDS[sound];
      issues.push({ word, sound, tip: tips[Math.floor(Math.random() * tips.length)] });
    }
  }
  const matches = off / want.length <= 0.5;
  // Un sonido clave mal ya no alcanza el 80 aprobatorio.
  return { score: Math.max(0, 100 - issues.length * 22), issues, matches };
}
