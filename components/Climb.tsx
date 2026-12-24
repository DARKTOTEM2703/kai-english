import type { Road, Session } from "@/lib/tutor";

export default function Climb({ road, onStart }: { road: Road; onStart: (s: Session) => void }) {
  const waiting = Boolean(road.retry);
  return (
    <section className="rounded-3xl bg-card p-5" aria-labelledby="camino-nivel">
      <h2 id="camino-nivel" className="text-xl font-black">Camino a {road.to}</h2>
      <p className="text-sm text-muted">
        {waiting ? "Ya hiciste el examen hoy. Practica un poco y mañana lo repites."
          : road.ready ? "¡Lo lograste! Solo falta tu examen."
          : road.easy ? `Este nivel ya te queda fácil. Puedes adelantar el examen de ${road.to}.`
          : "Completa los tres y Kai te hace el examen."}
      </p>
      <ul className="my-4 flex flex-col gap-3">
        {road.steps.map((s) => (
          <li key={s.label}>
            <p className="flex justify-between gap-3 text-sm font-bold">
              <span>{s.label}</span>
              <span className="shrink-0">{s.have >= s.need ? "¡Listo!" : `${s.have} de ${s.need}`}</span>
            </p>
            <div aria-hidden className="mt-1 h-3 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-[#ffb020]" style={{ width: `${(s.have / s.need) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {!waiting && (
        <button type="button" onClick={() => onStart({ kind: "exam" })}
          className={`min-h-11 rounded-full px-5 font-bold transition active:scale-95 ${road.ready ? "bg-kai text-white" : "border-2 border-kai"}`}>
          {road.ready ? "Hacer el examen" : "Adelantar el examen"}
        </button>
      )}
      <p className="mt-3 text-sm text-muted">El nivel ajusta tu práctica; no es un certificado oficial.</p>
    </section>
  );
}
