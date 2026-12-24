import "server-only";
import type { Memory } from "./store";
import { LEVELS, type Lesson, type Level, type Road } from "./tutor";

/** Criterio propio de la app para ajustar la práctica; no equivale a una certificación. */
const NEED = { phrases: 20, recalled: 8, lessons: 2 };
export const EXAM = { tasks: 5, pass: 4 };

type Task = { ask: string; need: string };
/** Retos para llegar a cada nivel. need va al evaluador, nunca a la pantalla. */
const TASKS: Partial<Record<Level, Record<string, Task>>> = {
  A2: {
    age: { ask: "Dime cuántos años tienes.", need: "States their age with I am / I'm. 'I have 23 years' fails." },
    job: { ask: "Dime a qué te dedicas.", need: "Says what they do for work or study in one understandable sentence." },
    home: { ask: "Dime en qué ciudad vives.", need: "Says where they live, e.g. I live in..." },
    likes: { ask: "Dime algo que te gusta hacer y algo que no te gusta.", need: "One thing they like and one they don't like, using don't correctly. 'I no like' fails." },
    morning: { ask: "Dime qué haces normalmente en las mañanas.", need: "At least one daily routine action in simple present." },
    order: { ask: "Estás en una cafetería. Pide algo de tomar.", need: "Orders a drink in an understandable way (I want, I'd like, can I have...)." },
    origin: { ask: "Conoces a alguien. Pregúntale de dónde es.", need: "Asks Where are you from? or an equivalent correct question." },
    friend: { ask: "Describe a un amigo con una oración.", need: "Describes a person with he/she is or has, subject present." },
  },
  B1: {
    yesterday: { ask: "Cuéntame dos cosas que hiciste ayer.", need: "Two past actions with past tense verbs. Present tense for both fails." },
    weekend: { ask: "¿Qué vas a hacer el fin de semana? Dame un plan.", need: "A future plan with going to, will or present continuous." },
    compare: { ask: "Compara dos comidas o dos ciudades.", need: "A correct comparison: better, bigger, more ... than." },
    invite: { ask: "Invita a un amigo a salir y propón una hora.", need: "An invitation plus a time." },
    now: { ask: "Dime en qué estás trabajando o qué estás aprendiendo estos días.", need: "Uses present continuous (I'm working on, I'm learning)." },
    leave: { ask: "Pídele permiso a tu jefe para salir temprano y dile por qué.", need: "A polite request (can, could, may) plus a reason." },
    ever: { ask: "Dime algo que nunca has hecho.", need: "Uses I have never / I've never + participle, or an equally clear correct form." },
    lost: { ask: "Estás en otra ciudad. Pregunta cómo llegar a la estación.", need: "A clear question asking for directions." },
  },
  B2: {
    opinion: { ask: "¿Es mejor trabajar desde casa o en oficina? Dime por qué.", need: "An opinion with at least one developed reason, linked sentences." },
    solved: { ask: "Cuéntame un problema que tuviste y cómo lo resolviste.", need: "A short story in the past: problem and solution, mostly correct past tenses." },
    lottery: { ask: "¿Qué harías si ganaras la lotería?", need: "Second conditional idea with would. 'I will' throughout fails." },
    movie: { ask: "Recomiéndame una película o un juego y convénceme.", need: "Recommendation with what it is about and a reason." },
    advice: { ask: "Un amigo quiere aprender a programar. Dale dos consejos.", need: "Two pieces of advice with should, could, try or imperatives." },
    used: { ask: "Dime algo que hacías de niño y ya no haces.", need: "Past habit with used to or would, contrasted with now." },
    late: { ask: "Vas tarde a una junta. Llama, explica y propón una solución.", need: "Explains the delay and proposes a solution politely." },
    pros: { ask: "Dime una ventaja y una desventaja de las redes sociales.", need: "One pro and one con with a connector such as but, however, on the other hand." },
  },
  C1: {
    regret: { ask: "Cuenta una decisión que hubieras tomado diferente y qué habría pasado.", need: "Third or mixed conditional used understandably and mostly correctly." },
    explain: { ask: "Explícale a alguien que no sabe de tecnología qué es la nube.", need: "Clear, structured explanation with an analogy or example, natural phrasing." },
    disagree: { ask: "Tu equipo quiere lanzar sin pruebas. Dales tu desacuerdo con tacto.", need: "Diplomatic disagreement with reasons and an alternative." },
    negotiate: { ask: "Negocia un aumento de sueldo. Da tus argumentos.", need: "Persuasive request with at least two arguments, professional register." },
    ai: { ask: "¿Cómo crees que la inteligencia artificial va a cambiar el trabajo?", need: "Nuanced speculation (might, is likely to) covering more than one side." },
    lesson: { ask: "Cuéntame un error que te enseñó algo importante.", need: "Coherent narrative with varied past tenses and a reflection." },
    summary: { ask: "Resume un libro, serie o video que te haya gustado y critícalo.", need: "Concise summary plus a critical opinion with varied vocabulary." },
    rule: { ask: "Si pudieras cambiar una regla en tu trabajo o escuela, ¿cuál sería y por qué?", need: "Hypothetical structure and a well-developed justification." },
  },
};

export type Exam = { to: Level; tasks: string[]; results: boolean[] };

export const nextLevel = (m: Memory): Level | null => LEVELS[LEVELS.indexOf(m.level) + 1] ?? null;
export const taskOf = (e: Exam): Task => TASKS[e.to]![e.tasks[e.results.length]];

export function newExam(to: Level): Exam {
  const ids = Object.keys(TASKS[to]!);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return { to, tasks: ids.slice(0, EXAM.tasks), results: [] };
}

/** Lo que se practicó antes de anotar niveles cuenta para el nivel que se tenía. */
export function setLevel(m: Memory, level: Level) {
  if (level === m.level) return;
  m.cards = m.cards.map((c) => ({ ...c, level: c.level ?? m.level }));
  for (const l of m.lessonsDone) m.lessonLevels[l] ??= m.level;
  m.level = level;
  m.pace = 0;
  m.exam = null;
}

export function road(m: Memory, today: string): Road | null {
  const to = nextLevel(m);
  if (!to) return null;
  const cards = m.cards.filter((c) => (c.level ?? m.level) === m.level);
  const lessons = m.lessonsDone.filter((l: Lesson) => (m.lessonLevels[l] ?? m.level) === m.level);
  const step = (label: string, have: number, need: number) => ({ label, have: Math.min(have, need), need });
  const steps = [
    step("Frases practicadas", cards.length, NEED.phrases),
    step("Frases que recordaste otro día", cards.filter((c) => c.recalled).length, NEED.recalled),
    step("Lecciones terminadas", lessons.length, NEED.lessons),
  ];
  return {
    to,
    steps,
    ready: steps.every((s) => s.have >= s.need),
    easy: m.pace >= 4,
    retry: m.examRetry && m.examRetry > today ? m.examRetry : null,
  };
}
