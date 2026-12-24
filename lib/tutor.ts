export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAME: Record<Level, string> = { A1: "Empezando", A2: "Básico", B1: "Intermedio", B2: "Fluido", C1: "Avanzado" };

type Item = { label: string; goal: string };

export const TOPICS = {
  casual: { label: "Mi día", goal: "Everyday life: food, plans, rest, small things that happened today." },
  hobbies: { label: "Hobbies", goal: "The user's hobbies and free time. Use what you remember about them." },
  code: { label: "Programación", goal: "Programming: projects, languages, bugs, tools, what they are building and why." },
  standup: { label: "Stand-up Dev", goal: "A relaxed dev stand-up: yesterday, today, blockers. You play a friendly teammate." },
  games: { label: "Videojuegos", goal: "Video games: what they play, genres, characters, what to play next." },
  free: { label: "Sorpréndeme", goal: "Pick a fun, concrete, unexpected subject connected to something you know about the user." },
} satisfies Record<string, Item>;
export type Topic = keyof typeof TOPICS;

export const LESSONS = {
  intro: { label: "Preséntate", goal: "Introduce yourself: name, job, where you live, what you like. Include 'I am 30 years old' style ages (not 'I have')." },
  past: { label: "Lo que hice ayer", goal: "Simple past in speech: regular -ed sounds (/t/, /d/, /ɪd/) and common irregulars (went, did, fixed, made)." },
  future: { label: "Planes", goal: "Talking about plans: going to, will, present continuous for plans." },
  th: { label: "El sonido TH", goal: "Pronunciation of voiceless and voiced TH: think, three, things, this, that, the." },
  vowels: { label: "Ship o sheep", goal: "Pronunciation of short /ɪ/ vs long /iː/: ship/sheep, live/leave, sit/seat, bit/beat." },
  bug: { label: "Explica un bug", goal: "Explain a bug to a teammate: what happened, what you expected, how you fixed it." },
  food: { label: "Pide comida", goal: "Role-play ordering at a restaurant: I'd like, could I get, the check please. You play the waiter." },
  interview: { label: "Entrevista", goal: "Role-play a friendly job interview: experience, strengths, a project they are proud of." },
} satisfies Record<string, Item>;
export type Lesson = keyof typeof LESSONS;

export type Session = { kind: "topic"; id: Topic } | { kind: "lesson"; id: Lesson } | { kind: "review" } | { kind: "exam" };

/** Avance hacia el siguiente nivel. */
export type Road = {
  to: Level;
  steps: { label: string; have: number; need: number }[];
  ready: boolean;
  /** Las respuestas le están quedando fáciles. */
  easy: boolean;
  /** Fecha desde la que se puede repetir el examen. */
  retry: string | null;
};

export type Segment = { lang: "en" | "es"; text: string };
export type Issue = { word: string; tip: string };
export type Practice = { phrase: string; ipa: string; hint: string; attempts: number };
export type Turn = {
  role: "user" | "assistant";
  text: string;
  say?: Segment[];
  tip?: string | null;
};

/** Lo que ve el navegador. */
export type AppState = {
  level: Level;
  session: Session | null;
  practice: Practice | null;
  turns: Turn[];
  facts: string[];
  weak: string[];
  /** Frases guardadas para repaso espaciado y cuántas tocan hoy. */
  phrases: number;
  due: number;
  /** Sonidos que más fallas, del más al menos frecuente. */
  sounds: string[];
  /** Nivel más cómodo cuando el actual cuesta demasiado. */
  suggest: Level | null;
  /** null en el último nivel. */
  road: Road | null;
  exam: { number: number; total: number; ask: string } | null;
  lessonsDone: Lesson[];
  streak: number;
  xp: number;
  goal: number;
  /** Últimos siete días, del más viejo a hoy. */
  week: { day: string; active: boolean }[];
  /** Huellas de los equipos con avisos activos. */
  push: string[];
  remindHour: number;
  name: string | null;
  /** Nombre elegido en el perfil y cómo suena; null si aún no lo crea. */
  nick: string | null;
  nickSay: string | null;
  /** Cuenta dueña: puede ver el panel de administración. */
  admin: boolean;
  /** Versión desplegada: si cambia, la app abierta se actualiza sola. */
  build: string | null;
  cloudVoice: boolean;
  /** Cuenta con la que se entró; null en la PC. */
  email: string | null;
};

export type AdminReport = {
  people: { name: string; email: string | null; dayUsd: number; dayLimit: number; monthUsd: number; monthLimit: number; turnsLeft: number; last: string | null }[];
  guestsUsd: number;
  guestsLimit: number;
  voiceChars: number;
  voiceLimit: number;
};

export type Reply = { state: AppState; score: number | null; issues: Issue[]; passed: boolean; lessonDone: boolean; xp: number; goalMet: boolean; exam: { passed: boolean; right: number; total: number; level: Level } | null; ready: Level | null };

export type Teammate = { name: string; me: boolean; xp: number; goal: number; streak: number };

export const GOALS = { 15: "Tranqui", 30: "Normal", 60: "Con todo" } as const;
export const XP = { turn: 2, phrase: 10, lesson: 20, exam: 30 };

/** Voces Chirp 3 HD: el mismo nombre existe en inglés y en español, así Kai suena como una sola persona. */
export const VOICES = {
  Charon: "Charon · grave y sereno",
  Puck: "Puck · alegre",
  Orus: "Orus · firme",
  Achird: "Achird · amigable",
  Algieba: "Algieba · suave",
  Umbriel: "Umbriel · relajado",
  Iapetus: "Iapetus · claro",
  Zubenelgenubi: "Zuben · casual",
  Fenrir: "Fenrir · enérgico",
  Aoede: "Aoede · cálida",
  Kore: "Kore · clara",
  Leda: "Leda · juvenil",
  Zephyr: "Zephyr · brillante",
  Sulafat: "Sulafat · acogedora",
  Vindemiatrix: "Vinde · dulce",
  Despina: "Despina · suave",
  Laomedeia: "Lao · animada",
  Callirrhoe: "Calli · relajada",
} as const;
/** Las demás son femeninas. */
export const MALE_VOICES: string[] = ["Charon", "Puck", "Orus", "Achird", "Algieba", "Umbriel", "Iapetus", "Zubenelgenubi", "Fenrir"];
export type VoiceName = keyof typeof VOICES;

export const PASS_SCORE = 80;
export const MAX_SECONDS = 25;
