const SHORT: [RegExp, string][] = [
  [/\bcan't\b/g, "cannot"],
  [/\bwon't\b/g, "will not"],
  [/n't\b/g, " not"],
  [/\bi'm\b/g, "i am"],
  [/'re\b/g, " are"],
  [/'ve\b/g, " have"],
  [/'ll\b/g, " will"],
];

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** 23 → twenty three: la transcripción a veces trae cifras y la frase corregida, letras. */
const spell = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10) - 2]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);

/** Minúsculas, sin acentos ni puntuación y sin contracciones, para comparar palabras y no ortografía. */
const words = (text: string) => {
  let t = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`]/g, "'");
  for (const [from, to] of SHORT) t = t.replace(from, to);
  t = t.replace(/\b\d{1,2}\b/g, (n) => spell(Number(n)));
  return ` ${t.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
};

/** ¿Dijo exactamente esas palabras? Una cita vacía no prueba nada. */
export const said = (heard: string, quote: string) => words(quote).trim() !== "" && words(heard).includes(words(quote));
