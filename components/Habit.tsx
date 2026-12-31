import { useEffect, useState } from "react";
import type { AppState, Teammate } from "@/lib/tutor";
import Icon from "./Icon";

/** Anillo de avance; el texto accesible lo pone quien lo usa. */
function Ring({ value, max, size = 84, children }: { value: number; max: number; size?: number; children: React.ReactNode }) {
  const r = 42;
  const length = 2 * Math.PI * r;
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="12" className="stroke-line" />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="12" strokeLinecap="round" stroke="#ffb020"
          strokeDasharray={length} strokeDashoffset={length * (1 - Math.min(1, value / max))} opacity={value ? 1 : 0} />
      </svg>
      {children}
    </div>
  );
}

const letter = (day: string) => "DLMMJVS"[new Date(`${day}T12:00`).getDay()];

export default function Habit({ app }: { app: AppState }) {
  const [team, setTeam] = useState<Teammate[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/team")
      .then((r) => (r.ok ? r.json() : []))
      .then((t) => live && setTeam(t))
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const met = app.xp >= app.goal;
  return (
    <section className="rounded-3xl bg-card p-4 sm:p-5">
      <div className="flex items-center gap-4 sm:gap-5">
        <Ring value={app.xp} max={app.goal}>
          {met ? <span className="text-[#c77700] dark:text-[#ffb020]"><Icon name="done" size={34} fill /></span> : <span className="text-xl font-black">{app.xp}</span>}
        </Ring>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-black">{met ? "¡Meta de hoy cumplida!" : "Meta de hoy"}</h2>
          <p className="text-sm text-muted">{met ? `${app.xp} puntos. Lo demás ya es ganancia.` : `${app.xp} de ${app.goal} puntos`}</p>
          <ol className="mt-3 flex justify-between gap-0.5" aria-label="Últimos siete días">
            {app.week.map(({ day, active }) => (
              <li key={day} className="flex flex-col items-center gap-1 text-xs font-bold text-muted">
                <span aria-hidden>{letter(day)}</span>
                <span aria-hidden className={`grid size-5 place-items-center sm:size-6 rounded-full ${active ? "bg-[#ffd84d] text-[#17263c]" : "border-2 border-line"}`}>
                  {active && <Icon name="done" size={12} fill />}
                </span>
                <span className="sr-only">{day}: {active ? "practicaste" : "sin práctica"}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {team.length > 1 && (
        <ul className="mt-5 flex flex-col gap-2 border-t-2 border-line pt-4" aria-label="Su equipo hoy">
          {/* Lo propio sale del estado vigente, igual que el anillo: la lista del equipo se pide solo al entrar. */}
          {team.map((t) => (t.me ? { ...t, xp: app.xp, goal: app.goal } : t)).map((t, i) => (
            <li key={i} className="flex items-center gap-3 font-bold">
              <span className="flex-1 truncate">{t.me ? "Tú" : t.name}</span>
              <span className="flex items-center gap-1 text-sm text-muted"><Icon name="streak" size={16} fill /> {t.streak} {t.streak === 1 ? "día" : "días"}</span>
              <span className="w-20 text-right text-sm">{t.xp >= t.goal ? "¡Cumplió!" : `${t.xp} de ${t.goal}`}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
