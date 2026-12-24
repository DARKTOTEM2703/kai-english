import { useId, useRef, useState } from "react";
import type { AppState } from "@/lib/tutor";
import { primeVoice, speak } from "@/lib/voice";

const field = "min-h-11 w-full rounded-xl border border-muted bg-card px-3 font-semibold";
const rules = { maxLength: 24, pattern: "[\\p{L}\\p{M}\\p{N} ._'’\\-]*", title: "Usa solo letras, números, espacios, puntos o guiones" };

export default function Profile({ app, onState }: { app: AppState; onState: (s: AppState) => void }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const values = () => {
    const data = new FormData(form.current!);
    return { nick: String(data.get("nick")).trim(), nickSay: String(data.get("nickSay")).trim() };
  };

  function listen() {
    const { nick, nickSay } = values();
    primeVoice();
    if (nick || nickSay) speak([{ lang: "es", text: `¡Hola, ${nickSay || nick}!` }], app.level, app.cloudVoice, () => {});
  }

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/state", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values()) });
      if (!res.ok) throw new Error();
      onState((await res.json()) as AppState);
      setNote("Guardado.");
    } catch {
      setNote("No se pudo guardar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} className="flex flex-col gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}n`} className="font-bold">¿Cómo te llamas o cómo te digo?</label>
        <input id={`${id}n`} name="nick" required defaultValue={app.nick ?? ""} autoComplete="nickname" placeholder="Tu nombre o apodo" className={field} {...rules} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}s`} className="font-bold">¿Cómo se pronuncia? <span className="font-normal text-muted">(opcional)</span></label>
        <input id={`${id}s`} name="nickSay" defaultValue={app.nickSay ?? ""} autoComplete="off" aria-describedby={`${id}h`} className={field} {...rules} />
        <span id={`${id}h`} className="text-muted">Escríbelo como suena en español. Así lo dirá Kai.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} className="min-h-11 rounded-full bg-kai px-5 font-bold text-white disabled:opacity-60">Guardar</button>
        <button type="button" onClick={listen} className="min-h-11 rounded-full border-2 border-line px-5 font-bold">Escuchar</button>
        <span role="status" className="font-semibold">{note}</span>
      </div>
    </form>
  );
}
