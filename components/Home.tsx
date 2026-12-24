import { LESSONS, TOPICS, type AppState, type Lesson, type Level, type Session, type Topic } from "@/lib/tutor";
import Climb from "./Climb";
import Face from "./Face";
import Habit from "./Habit";
import Icon from "./Icon";
import Phone from "./Phone";
import Profile from "./Profile";

// Colores fijos con texto oscuro: se ven igual de alegres en modo claro y oscuro.
const TILE: Record<Topic, string> = {
  casual: "bg-[#ffd6a5]",
  hobbies: "bg-[#ffc4d6]",
  code: "bg-[#b9e0ff]",
  standup: "bg-[#d9ccff]",
  games: "bg-[#bff0c8]",
  free: "bg-[#fff09e]",
};
const ZIGZAG = ["ml-0", "ml-10", "ml-20", "ml-10"];

function greeting(app: AppState) {
  const h = new Date().getHours();
  const name = app.name ? `, ${app.name}` : "";
  const hello = `¡${h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches"}${name}!`;
  if (app.road?.ready && !app.road.retry) return `${hello} Ya puedes subir a ${app.road.to}. ¿Hacemos tu examen?`;
  if (app.due > 0) return `${hello} Tengo ${app.due === 1 ? "una frase tuya" : `${app.due} frases tuyas`} para repasar. ¿Le damos?`;
  if (app.turns.length) return `${hello} Qué gusto verte otra vez. ¿Seguimos platicando?`;
  return `${hello} Soy Kai. Platicamos en inglés y yo te ayudo en español, sin prisa.`;
}

export default function Home({
  app,
  onStart,
  onLevel,
  onState,
}: {
  app: AppState;
  onStart: (s: Session) => void;
  onLevel: (l: Level) => void;
  onState: (s: AppState) => void;
}) {
  const lessons = Object.keys(LESSONS) as Lesson[];
  const next = lessons.find((id) => !app.lessonsDone.includes(id));

  // Dos columnas en tableta; en pantallas anchas sus bloques se reparten en tres para que todo quepa sin bajar.
  return (
    <div className="grid items-start gap-10 md:grid-cols-[1.5fr_1fr] lg:gap-16 xl:grid-cols-[1.25fr_1fr_0.8fr] xl:grid-rows-[auto_1fr] xl:gap-x-12 xl:gap-y-6">
      <div className="flex min-w-0 flex-col gap-8 md:sticky md:top-6 xl:contents">
      <div className="flex min-w-0 flex-col gap-8 xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <section className="flex flex-col items-center gap-6 pt-3 text-center">
          <div className="orb hello text-[0.8rem]"><Face /></div>
          <p className="bubble max-w-md text-xl font-bold text-balance">{greeting(app)}</p>
          <div className="flex w-full max-w-md flex-col gap-3">
            {app.road?.ready && !app.road.retry && (
              <button type="button" onClick={() => onStart({ kind: "exam" })}
                className="min-h-14 rounded-full bg-[#ffd84d] px-6 text-lg font-extrabold text-[#17263c] transition hover:shadow-lg active:scale-95">
                Hacer mi examen de {app.road.to}
              </button>
            )}
            {app.due > 0 && (
              <button type="button" onClick={() => onStart({ kind: "review" })}
                className="min-h-14 rounded-full bg-[#ffd84d] px-6 text-lg font-extrabold text-[#17263c] transition hover:shadow-lg active:scale-95">
                Repasar {app.due} {app.due === 1 ? "frase" : "frases"}
              </button>
            )}
            <button type="button" onClick={() => onStart({ kind: "topic", id: "free" })}
              className="min-h-16 rounded-full bg-kai px-6 text-xl font-black text-white transition hover:shadow-lg active:scale-95">
              Platicar con Kai
            </button>
          </div>
          {!app.nick && (
            <div className="w-full max-w-md rounded-3xl bg-card p-5 text-left">
              <h2 className="mb-3 text-lg font-black">Crea tu perfil</h2>
              <Profile app={app} onState={onState} />
            </div>
          )}
          {app.suggest && (
            <p className="flex flex-wrap items-center justify-center gap-3 font-semibold">
              ¿Bajamos a {app.suggest} para agarrar confianza?
              <button type="button" onClick={() => onLevel(app.suggest!)} className="min-h-10 rounded-full border-2 border-kai px-4 font-bold">Cambiar</button>
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-xl font-black">¿De qué tienes ganas?</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {(Object.keys(TOPICS) as Topic[]).map((id) => (
              <button key={id} type="button" onClick={() => onStart({ kind: "topic", id })}
                className={`flex min-h-24 flex-col items-start justify-center gap-1 rounded-3xl px-4 text-left font-extrabold text-[#17263c] transition hover:-translate-y-1 hover:shadow-lg active:scale-95 ${TILE[id]}`}>
                <Icon name={id} size={34} />
                {TOPICS[id].label}
              </button>
            ))}
          </div>
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-8 xl:col-start-2 xl:row-start-2 xl:gap-6">
        {app.road && <Climb road={app.road} onStart={onStart} />}
        <Phone app={app} onState={onState} hideWhenOn />
      </div>
      </div>

      <div className="flex min-w-0 flex-col gap-8 xl:contents">
        <div className="min-w-0 xl:col-start-2 xl:row-start-1"><Habit app={app} /></div>
        <section className="min-w-0 xl:col-start-3 xl:row-span-2 xl:row-start-1">
          <h2 className="text-xl font-black">Tu camino</h2>
          <p className="mb-5 text-sm text-muted">
            {app.lessonsDone.length} de {lessons.length} lecciones. Duran unos 8 turnos y puedes ir en el orden que quieras.
          </p>
          <ol className="flex flex-col gap-2">
            {lessons.map((id, i) => {
              const done = app.lessonsDone.includes(id);
              const current = id === next;
              return (
                <li key={id} className={ZIGZAG[i % ZIGZAG.length]}>
                  <button type="button" onClick={() => onStart({ kind: "lesson", id })}
                    className="group flex items-center gap-3 rounded-full pr-4 text-left font-extrabold transition active:scale-95">
                    <span aria-hidden
                      className={`grid size-14 shrink-0 place-items-center rounded-full text-2xl transition group-hover:scale-105 ${
                        done ? "bg-kai text-white" : current ? "bg-[#ffd84d] text-[#17263c] ring-4 ring-kai" : "border-2 border-line bg-card"
                      }`}>
                      <Icon name={done ? "done" : id} size={26} fill={done} />
                    </span>
                    <span>
                      {LESSONS[id].label}
                      {(done || current) && <span className="block text-sm font-bold text-muted">{done ? "Hecha, repítela si quieres" : "Sigue esta"}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}
