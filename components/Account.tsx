import { useRef } from "react";
import type { AppState } from "@/lib/tutor";

const item = "flex min-h-11 w-full items-center rounded-xl px-3 text-left font-bold hover:bg-kai-soft";

export default function Account({ app }: { app: AppState }) {
  const panel = useRef<HTMLDivElement>(null);
  const name = app.name ?? "Mi cuenta";

  function openSettings() {
    panel.current?.hidePopover();
    (document.getElementById("ajustes") as HTMLDialogElement | null)?.showModal();
  }

  return (
    <>
      <button type="button" popoverTarget="cuenta" aria-label={`Cuenta de ${name}`}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-kai text-lg font-black text-white transition active:scale-95">
        {[...name][0].toUpperCase()}
      </button>
      <div ref={panel} id="cuenta" popover="auto" className="account w-64 rounded-3xl border-2 border-line bg-card p-3 shadow-xl">
        <div className="px-3 pt-1 pb-3">
          <p className="truncate text-lg font-black">{name}</p>
          {app.email && <p className="text-sm break-all text-muted">{app.email}</p>}
        </div>
        <button type="button" className={item} onClick={openSettings}>Perfil y ajustes</button>
        {app.admin && <a href="/admin" className={item}>Panel de administración</a>}
        {app.email && (
          <button type="button" className={item} onClick={() => void fetch("/api/session", { method: "DELETE" }).then(() => location.reload())}>
            Cerrar sesión
          </button>
        )}
      </div>
    </>
  );
}
