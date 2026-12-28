import { useEffect, useState } from "react";
import { micHelp } from "@/lib/device";

/** Avisa en el inicio si falta el permiso del micrófono. Si ya se bloqueó, el navegador no vuelve a preguntar: se explica cómo permitirlo. */
export default function MicAccess() {
  const [need, setNeed] = useState<"ask" | "help" | null>(null);
  const [help, setHelp] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    let permission: PermissionStatus | undefined;
    const update = () => {
      if (!live || !permission) return;
      if (permission.state === "denied") setHelp(micHelp("NotAllowedError"));
      setNeed(permission.state === "granted" ? null : permission.state === "denied" ? "help" : "ask");
    };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setHelp(micHelp("NotSupportedError"));
        return setNeed("help");
      }
      try {
        permission = await navigator.permissions.query({ name: "microphone" as PermissionName });
        permission.addEventListener("change", update);
        update();
      } catch {
        // Sin forma de consultarlo, el permiso se pide al empezar a platicar.
      }
    })();
    return () => {
      live = false;
      permission?.removeEventListener("change", update);
    };
  }, []);

  async function allow() {
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setNeed(null);
    } catch (err) {
      setHelp(micHelp(err instanceof DOMException ? err.name : ""));
      setNeed("help");
    } finally {
      setBusy(false);
    }
  }

  if (!need) return null;
  return (
    <section aria-labelledby="mic-titulo" className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-3xl bg-sun p-5 text-center">
      <h2 id="mic-titulo" className="text-lg font-black">Kai necesita tu micrófono</h2>
      <p role={need === "help" ? "alert" : undefined}>{need === "help" ? help : "Es para escucharte. Toca el botón y elige Permitir."}</p>
      <button type="button" disabled={busy} onClick={() => void allow()}
        className="min-h-11 rounded-full bg-kai px-5 font-bold text-white transition active:scale-95 disabled:opacity-60">
        {need === "help" ? "Intentar de nuevo" : "Permitir micrófono"}
      </button>
    </section>
  );
}
