import { useEffect, useEffectEvent, useRef, useState } from "react";
import { micHelp } from "@/lib/device";

type MicButton = HTMLElement & { track: MediaStreamTrack | null; error: DOMException | null };

/**
 * Pide el permiso del micrófono. Si se bloqueó, getUserMedia ya no muestra la ventana:
 * solo puede hacerlo el botón del propio navegador (<microphone>, en Chrome reciente; <usermedia> pediría
 * también la cámara). En los demás se explica cómo permitirlo.
 * failed: se muestra desde el principio porque abrir el micrófono acaba de fallar.
 */
export default function MicAccess({ failed = false, onReady }: { failed?: boolean; onReady?: () => void }) {
  const [need, setNeed] = useState<"ask" | "help" | null>(failed ? "help" : null);
  const [help, setHelp] = useState(() => (failed ? micHelp("NotAllowedError") : ""));
  const [native, setNative] = useState(false);
  const [busy, setBusy] = useState(false);
  const slot = useRef<HTMLDivElement>(null);

  const ready = useEffectEvent(() => {
    setNeed(null);
    onReady?.();
  });
  const fail = (error: string) => {
    setHelp(micHelp(error));
    setNeed("help");
  };

  useEffect(() => {
    let live = true;
    let permission: PermissionStatus | undefined;
    const update = () => {
      if (!live || !permission) return;
      if (permission.state === "granted") return ready();
      if (permission.state === "denied") setHelp(micHelp("NotAllowedError"));
      setNeed(permission.state === "denied" ? "help" : "ask");
    };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setHelp(micHelp("NotSupportedError"));
        return setNeed("help");
      }
      setNative("HTMLMicrophoneElement" in window);
      try {
        permission = await navigator.permissions.query({ name: "microphone" as PermissionName });
        permission.addEventListener("change", update);
        // Recién fallado y con permiso, el bloqueo es del equipo: la ayuda se queda.
        if (!(failed && permission.state === "granted")) update();
      } catch {
        // Sin forma de consultarlo, el permiso se pide al empezar a platicar.
      }
    })();
    return () => {
      live = false;
      permission?.removeEventListener("change", update);
    };
  }, [failed]);

  // El botón del navegador se crea a mano: React no conoce sus eventos.
  const show = native && need !== null;
  useEffect(() => {
    const box = slot.current;
    if (!show || !box) return;
    const el = document.createElement("microphone") as MicButton;
    el.className = "mic-native";
    el.lang = "es";
    el.addEventListener("track", () => {
      if (!el.track) return;
      el.track.stop();
      ready();
    });
    el.addEventListener("error", () => fail(el.error?.name ?? ""));
    box.append(el);
    return () => el.remove();
  }, [show]);

  async function allow() {
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setNeed(null);
      onReady?.();
    } catch (err) {
      fail(err instanceof DOMException ? err.name : "");
    } finally {
      setBusy(false);
    }
  }

  if (!need) return null;
  return (
    <section aria-labelledby="mic-titulo" className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-3xl bg-sun p-5 text-center">
      <h2 id="mic-titulo" className="text-lg font-black">Kai necesita tu micrófono</h2>
      <p role={need === "help" ? "alert" : undefined}>
        {need === "ask" ? "Es para escucharte. Toca el botón y elige Permitir." : native ? `Toca el botón para permitirlo. Si no funciona: ${help}` : help}
      </p>
      {native ? <div ref={slot} /> : (
        <button type="button" disabled={busy} onClick={() => void allow()}
          className="min-h-11 rounded-full bg-kai px-5 font-bold text-white transition active:scale-95 disabled:opacity-60">
          {need === "help" ? "Intentar de nuevo" : "Permitir micrófono"}
        </button>
      )}
    </section>
  );
}
