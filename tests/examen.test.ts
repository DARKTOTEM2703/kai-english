/** Examen de nivel: cinco retos hablados, se pasa con cuatro, y no se reprueba a nadie por algo que no dijo. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { COST, grade, quiet, sameUsd, SILENCE, student, VOICE } from "./kai";

const { EXAM, newExam, road, setLevel, taskOf } = await import("../lib/levels");
const { empty, inDays, today } = await import("../lib/store");
const { LEVELS } = await import("../lib/tutor");
quiet();

const TASKS = ["yesterday", "weekend", "compare", "invite", "now"];
/** Examen de A2 a B1 con los resultados que ya lleva. */
const during = (...results: boolean[]) => ({
  level: "A2" as const,
  session: { kind: "exam" as const, exchanges: 0 },
  exam: { to: "B1" as const, tasks: TASKS, results },
});
const right = grade();
const wrong = grade({ heard: "Yesterday I go to the park", quote: "I go", ok: false, better: "Yesterday I went to the park.", why: "Usa el pasado." });

test("cada nivel tiene un examen de cinco retos distintos", () => {
  assert.deepEqual(EXAM, { tasks: 5, pass: 4 });
  for (const to of LEVELS.slice(1)) {
    const exam = newExam(to);
    assert.equal(new Set(exam.tasks).size, 5, to);
    for (let i = 0; i < 5; i++) {
      const { ask, need } = taskOf({ ...exam, results: Array(i).fill(true) });
      assert.ok(ask && need, `${to}, reto ${i + 1}`);
    }
  }
});

test("empieza en el reto 1 sin llamar a la IA", async () => {
  const s = await student({ level: "A2" });
  const r = await s.send({ type: "start", session: { kind: "exam" } });
  assert.deepEqual([r.state.exam?.number, r.state.exam?.total], [1, 5]);
  assert.equal((await s.memory()).exam?.to, "B1");
});

test("si se deja a medias, se retoma donde iba", async () => {
  const s = await student(during(true, false));
  const r = await s.send({ type: "start", session: { kind: "exam" } });
  assert.equal(r.state.exam?.number, 3);
  assert.deepEqual((await s.memory()).exam, during(true, false).exam);
});

test("cinco respuestas correctas: sube de nivel", async () => {
  const s = await student(during());
  for (let i = 1; i < 5; i++) {
    const r = await s.send(VOICE, right);
    assert.equal(r.state.exam?.number, i + 1);
    assert.equal(r.exam, null);
    assert.equal(r.state.level, "A2");
  }
  const r = await s.send(VOICE, right);
  assert.deepEqual(r.exam, { passed: true, right: 5, total: 5, level: "B1" });
  assert.equal(r.state.level, "B1");
  assert.equal(r.xp, 30);
  assert.equal(r.lessonDone, true);
  assert.equal((await s.memory()).exam, null);
  sameUsd(await s.spent(), COST.chat * 5);
});

test("con cuatro pasa y con tres no", async () => {
  const four = await (await student(during(true, false, true, true))).send(VOICE, right);
  assert.deepEqual([four.exam?.passed, four.exam?.right, four.state.level], [true, 4, "B1"]);

  const s = await student(during(true, false, true, false));
  const three = await s.send(VOICE, right);
  assert.deepEqual([three.exam?.passed, three.exam?.right, three.state.level, three.xp], [false, 3, "A2", 0]);
  assert.equal((await s.memory()).examRetry, inDays(1));
});

test("quien no pasó espera a mañana, y mañana sí puede", async () => {
  const start = { type: "start", session: { kind: "exam" } };
  assert.equal((await (await student({ level: "A2", examRetry: inDays(1) })).send(start)).status, 409);
  assert.equal((await (await student({ level: "A2", examRetry: today() })).send(start)).status, 200);
});

test("una respuesta incorrecta cuenta, explica por qué y da la forma correcta", async () => {
  const s = await student(during());
  const r = await s.send(VOICE, wrong);
  assert.deepEqual((await s.memory()).exam?.results, [false]);
  const kai = r.state.turns.at(-1)!.text;
  assert.match(kai, /Usa el pasado\./);
  assert.match(kai, /Yesterday I went to the park\./);
});

test("no se reprueba por palabras que no dijo", async () => {
  const s = await student(during(true));
  const invented = grade({ heard: "Yesterday I went to the park", quote: "I goed", ok: false });
  const r = await s.send(VOICE, invented);
  assert.equal(r.state.exam?.number, 2);
  assert.deepEqual((await s.memory()).exam?.results, [true]);
  sameUsd(await s.spent(), COST.chat); // El reto no cuenta; el gasto sí.
});

test("el silencio no cuenta y no gasta", async () => {
  const s = await student(during(true));
  await s.send(SILENCE);
  assert.deepEqual((await s.memory()).exam?.results, [true]);
  sameUsd(await s.spent(), 0);
  // Hay sonido, pero la IA no distinguió palabras.
  await s.send(VOICE, grade({ heard: " ", ok: false }));
  assert.deepEqual((await s.memory()).exam?.results, [true]);
});

test("saltar un reto cuenta como error; contestar por escrito no se acepta", async () => {
  const s = await student(during());
  assert.equal((await s.send({ type: "text", text: "I went to the park" })).status, 409);
  assert.deepEqual((await s.memory()).exam?.results, []);
  assert.equal((await s.send({ type: "skip" })).status, 200);
  assert.deepEqual((await s.memory()).exam?.results, [false]);
});

test("una falla de la IA no avanza ni reprueba", async () => {
  const s = await student(during(true));
  assert.equal((await s.send(VOICE, { down: true })).status, 502);
  assert.equal((await s.send(VOICE, { status: 503 })).status, 502);
  sameUsd(await s.spent(), 0);
  assert.equal((await s.send(VOICE, { text: '{"heard":"I we' })).status, 502);
  sameUsd(await s.spent(), COST.chat); // Una respuesta cortada sí se cobra.
  assert.deepEqual((await s.memory()).exam?.results, [true]);
});

test("el criterio va a la IA y nunca a la pantalla", async () => {
  const s = await student(during());
  const needs = TASKS.map((_, i) => taskOf(during(...Array(i).fill(true)).exam).need);
  const r = await s.send(VOICE, right);
  assert.ok(r.calls[0].system.includes(needs[0]));
  assert.equal(r.calls[0].audio, true);
  for (const need of needs) assert.ok(!r.raw.includes(need), need);
});

test("en el último nivel ya no hay examen", async () => {
  const r = await (await student({ level: "C1" })).send({ type: "start", session: { kind: "exam" } });
  assert.equal(r.status, 409);
});

test("el camino al examen pide 20 frases, 8 recordadas y 2 lecciones del nivel actual", () => {
  const card = (i: number, level: "A2" | "B1") => ({ phrase: `f${i}`, ipa: "", hint: "", box: 1, due: "2030-01-01", level, recalled: i < 8 });
  const cards = (level: "A2" | "B1", n = 20) => Array.from({ length: n }, (_, i) => card(i, level));
  const base = { ...empty(), level: "B1" as const, lessonsDone: ["intro", "past"] as ("intro" | "past")[] };
  assert.equal(road({ ...base, cards: cards("B1") }, today())?.ready, true);
  assert.equal(road({ ...base, cards: cards("B1", 19) }, today())?.ready, false);
  assert.equal(road({ ...base, cards: cards("A2") }, today())?.ready, false); // Son de otro nivel.
  assert.equal(road({ ...base, cards: cards("B1"), lessonsDone: ["intro"] }, today())?.ready, false);
});

test("cambiar de nivel a mano cancela el examen y no regala avance", () => {
  const m = { ...empty(), ...during(true, true), lessonsDone: ["intro" as const], pace: 3 };
  setLevel(m, "B2");
  assert.deepEqual([m.level, m.exam, m.pace], ["B2", null, 0]);
  assert.equal(m.lessonLevels.intro, "A2");
  assert.equal(road(m, today())?.steps[2].have, 0);
});
