/** Pronunciación: qué errores señala, cuáles perdona y cómo decide si la frase pasa. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { COST, quiet, sameUsd, sounds, student, talk, VOICE } from "./kai";

const { compare, unsure } = await import("../lib/phonetics");
const { inDays, today } = await import("../lib/store");
quiet();

const issues = (phrase: string, want: string, got: string) => compare(phrase, want, got).issues.map((i) => `${i.word}:${i.sound}`);

/* ---------- El revisor ---------- */

const MISTAKES: [name: string, phrase: string, want: string, got: string, issue: string][] = [
  ["TH como T", "I think so", "aɪ θɪŋk soʊ", "aɪ tɪŋk soʊ", "think:th"],
  ["TH como D, aun en palabra corta", "in the house", "ɪn ðə haʊs", "ɪn də haʊs", "the:th"],
  ["V como B", "very good", "ˈvɛri ɡʊd", "ˈbɛri ɡʊd", "very:v"],
  ["W con G", "I want water", "aɪ wɑnt ˈwɔtər", "aɪ ɡwɑnt ˈwɔtər", "want:w"],
  ["SH como CH", "my new shoes", "maɪ nu ʃuz", "maɪ nu tʃuz", "shoes:sh"],
  ["J como Y", "a good job", "ə ɡʊd dʒɑb", "ə ɡʊd jɑb", "job:z"],
  ["E antes de S", "stop right here", "stɑp raɪt hɪr", "ɛstɑp raɪt hɪr", "stop:es"],
  ["sheep como ship", "one big sheep", "wʌn bɪɡ ʃiːp", "wʌn bɪɡ ʃɪp", "sheep:i"],
  ["final que se pierde", "she worked late", "ʃi wɜrkt leɪt", "ʃi wɜrk leɪt", "worked:end"],
];
for (const [name, phrase, want, got, issue] of MISTAKES)
  test(`señala la palabra y el sonido: ${name}`, () => {
    const v = compare(phrase, want, got);
    assert.deepEqual(issues(phrase, want, got), [issue]);
    assert.equal(v.score, 78);
    assert.equal(v.matches, true);
    assert.ok(v.issues[0].tip.length > 10);
  });

test("una frase bien dicha saca 100", () => {
  assert.deepEqual(compare("I went to the cinema", "aɪ wɛnt tu ðə ˈsɪnəmə", "aɪ wɛnt tu ðə ˈsɪnəmə"), { score: 100, issues: [], matches: true });
});

test("perdona lo que varía al hablar normal", () => {
  const cases: [string, string, string][] = [
    ["very happy", "ˈvɛri ˈhæpi", "vɛri hæpɪ"], // i final sin acento
    ["water and bread", "ˈwɔtər ænd brɛd", "ˈwɔɾɚ ən brɛd"], // t suave y "and" reducido
    ["I got up", "aɪ ɡɑt ʌp", "aɪ gɒt əp"], // otra forma de escribir los mismos sonidos
    ["I am twenty three", "aɪ æm ˈtwɛnti θri", "aɪ æm twɛntiθri"], // dos palabras de corrido
  ];
  for (const [phrase, want, got] of cases) assert.deepEqual(issues(phrase, want, got), [], phrase);
});

test("cada error baja la calificación y nunca queda en negativo", () => {
  const two = compare("I think very fast", "aɪ θɪŋk ˈvɛri fæst", "aɪ tɪŋk ˈbɛri fæst");
  assert.equal(two.issues.length, 2);
  assert.equal(two.score, 56);
  const want = "θɪŋk θɪŋk θɪŋk θɪŋk θɪŋk θɪŋk";
  assert.equal(compare("think think think think think think", want, want.replaceAll("θ", "t")).score, 0);
});

test("avisa qué palabra faltó", () => {
  const v = compare("I really like coffee", "aɪ ˈrɪli laɪk ˈkɔfi", "aɪ laɪk ˈkɔfi");
  assert.deepEqual(v.issues.map((i) => [i.word, i.tip]), [["really", "te faltó esta palabra"]]);
  assert.equal(v.matches, true);
});

test("otra frase, o nada, no se califica como intento", () => {
  assert.equal(compare("I went to the cinema", "aɪ wɛnt tu ðə ˈsɪnəmə", "haʊ du ju seɪ pɛrro").matches, false);
  assert.equal(compare("I went to the cinema", "aɪ wɛnt tu ðə ˈsɪnəmə", "").matches, false);
});

test("solo duda cuando no hay un sonido claramente mal", () => {
  assert.equal(unsure(compare("I think so", "aɪ θɪŋk soʊ", "aɪ tɪŋk soʊ")), false);
  assert.equal(unsure(compare("she worked late", "ʃi wɜrkt leɪt", "ʃi wɜrk leɪt")), true);
});

/* ---------- La ruta ---------- */

const PRACTICE = { phrase: "I think so", ipa: "aɪ θɪŋk soʊ", hint: "Asoma la lengua.", attempts: 0 };
const GOOD = "aɪ θɪŋk soʊ";
const BAD = "aɪ tɪŋk soʊ";
const topic = { kind: "topic", id: "casual", exchanges: 1 } as const;

test("la IA transcribe a ciegas: no recibe la frase esperada", async () => {
  const s = await student({ session: topic, practice: PRACTICE });
  const r = await s.send(VOICE, sounds(BAD));
  assert.equal(r.calls.length, 1);
  const { model, audio, prompt, system, history } = r.calls[0];
  assert.equal(model, "gemini-3.5-flash-lite");
  assert.equal(audio, true);
  assert.equal(history, 0);
  assert.doesNotMatch(prompt + system, /I think so|θɪŋk/);
});

test("un sonido mal: explica cuál, no avanza y vuelve a pedir la frase", async () => {
  const s = await student({ session: topic, practice: PRACTICE });
  const r = await s.send(VOICE, sounds(BAD));
  assert.equal(r.score, 78);
  assert.equal(r.passed, false);
  assert.equal(r.xp, 0);
  assert.deepEqual(r.issues.map((i) => i.word), ["think"]);
  assert.equal(r.state.practice?.attempts, 1);
  const m = await s.memory();
  assert.equal(m.sounds.th, 1);
  assert.equal(m.cards.length, 0);
  sameUsd(await s.spent(), COST.sounds);
});

test("bien dicha: suma puntos, se agenda para mañana y sigue la plática", async () => {
  const s = await student({ session: topic, practice: PRACTICE });
  const r = await s.send(VOICE, sounds(GOOD), talk());
  assert.equal(r.score, 100);
  assert.equal(r.passed, true);
  assert.equal(r.xp, 10);
  assert.equal(r.state.practice, null);
  const [card] = (await s.memory()).cards;
  assert.deepEqual([card.phrase, card.box, card.due, card.recalled], ["I think so", 0, inDays(1), false]);
  sameUsd(await s.spent(), COST.sounds + COST.chat);
});

test("ante la duda analiza el audio otra vez antes de reprobar", async () => {
  const practice = { ...PRACTICE, phrase: "she worked late", ipa: "ʃi wɜrkt leɪt" };
  const s = await student({ session: topic, practice });
  const saved = await s.send(VOICE, sounds("ʃi wɜrk leɪt"), sounds("ʃi wɜrkt leɪt"), talk());
  assert.equal(saved.passed, true);
  sameUsd(await s.spent(), COST.sounds * 2 + COST.chat); // La segunda revisión también cuenta en el gasto.
  const again = await student({ session: topic, practice });
  const r = await again.send(VOICE, sounds("ʃi wɜrk leɪt"), sounds("ʃi wɜrk leɪt"));
  assert.equal(r.passed, false);
});

test("desde el cuarto intento basta con 70", async () => {
  const third = await student({ session: topic, practice: { ...PRACTICE, attempts: 2 } });
  assert.equal((await third.send(VOICE, sounds(BAD))).passed, false);
  const fourth = await student({ session: topic, practice: { ...PRACTICE, attempts: 3 } });
  const r = await fourth.send(VOICE, sounds(BAD), talk());
  assert.deepEqual([r.score, r.passed], [78, true]);
});

test("si dice otra cosa no se califica: se le contesta", async () => {
  const s = await student({ session: topic, practice: PRACTICE });
  const r = await s.send(VOICE, sounds("wʌt dʌz ðæt min ɪn spænɪʃ"), talk({ heard: "what does that mean in Spanish" }));
  assert.equal(r.score, null);
  assert.equal(r.calls[1].audio, true);
  assert.equal((await s.memory()).cards.length, 0);
});

test("saltar una frase no llama a la IA en el repaso y la deja para mañana", async () => {
  const s = await student({ session: { kind: "review", exchanges: 0 }, practice: PRACTICE });
  const r = await s.send({ type: "skip" });
  assert.equal(r.status, 200);
  assert.equal(r.xp, 0);
  const [card] = (await s.memory()).cards;
  assert.deepEqual([card.box, card.due], [0, inDays(1)]);
});

test("en el repaso, recordarla otro día la aleja y cuenta para subir de nivel", async () => {
  const card = { phrase: PRACTICE.phrase, ipa: PRACTICE.ipa, hint: "", box: 1, due: today() };
  const s = await student({ cards: [card] });
  const start = await s.send({ type: "start", session: { kind: "review" } });
  assert.equal(start.state.practice?.phrase, "I think so");
  const r = await s.send(VOICE, sounds(GOOD));
  assert.equal(r.lessonDone, true);
  const [next] = (await s.memory()).cards;
  assert.deepEqual([next.box, next.due, next.recalled], [2, inDays(7), true]);
});

test("si la IA falla no se pierde la frase ni el intento", async () => {
  const s = await student({ session: topic, practice: PRACTICE });
  for (const failure of [{ down: true } as const, { status: 500 }]) {
    const r = await s.send(VOICE, failure);
    assert.equal(r.status, 502);
    assert.deepEqual((await s.memory()).practice, PRACTICE);
  }
  sameUsd(await s.spent(), 0); // Ninguna de las dos la cobra Google.
});
