import { useEffect, useState } from "react";
import { isInstalled, isIOS } from "@/lib/device";
import type { AppState } from "@/lib/tutor";

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

const button = "min-h-11 rounded-full px-5 font-bold transition active:scale-95 disabled:opacity-60";
const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "a. m." : "p. m."}`;

// El evento puede llegar antes de que se monte el componente.
let installEvent: InstallEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    window.dispatchEvent(new Event("kai-install"));
  });
}

async function thisDevice(): Promise<string | null> {
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/** Los avisos se activan por equipo: tenerlos en la PC no impide activarlos en el celular. */
export default function Phone({ app, onState, hideWhenOn }: { app: AppState; onState: (s: AppState) => void; hideWhenOn?: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const devices = app.push.join();
  useEffect(() => {
    let live = true;
    thisDevice().catch(() => null).then((id) => live && setOn(id !== null && devices.split(",").includes(id)));
    return () => { live = false; };
  }, [devices]);
  const [env, setEnv] = useState<{ push: boolean; ios: boolean; installed: boolean; canInstall: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const update = () =>
      setEnv({
        push: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
        ios: isIOS(),
        installed: isInstalled(),
        canInstall: Boolean(installEvent),
      });
    update();
    window.addEventListener("kai-install", update);
    window.addEventListener("appinstalled", update);
    return () => {
      window.removeEventListener("kai-install", update);
      window.removeEventListener("appinstalled", update);
    };
  }, []);
  if (!env || on === null || (on && hideWhenOn)) return null;

  async function call(init: RequestInit, url = "/api/push") {
    const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "No se pudo guardar. Intenta de nuevo.");
    return data;
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await task();
    } catch (err) {
      setNote(err instanceof Error && !(err instanceof TypeError) && !(err instanceof DOMException) ? err.message : "No se pudo activar en este navegador.");
    } finally {
      setBusy(false);
    }
  }

  const turnOn = () => run(async () => {
    if ((await Notification.requestPermission()) !== "granted") {
      throw new Error("Las notificaciones están bloqueadas. Permítelas en los ajustes de este sitio.");
    }
    const { publicKey } = await call({ method: "GET" });
    const reg = await navigator.serviceWorker.ready;
    const raw = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    onState(await call({ method: "POST", body: JSON.stringify(sub) }));
  });

  const turnOff = () => run(async () => {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!sub) return setOn(false);
    const state = await call({ method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
    onState(state);
  });

  const install = async () => {
    await installEvent?.prompt();
    installEvent = null;
    window.dispatchEvent(new Event("kai-install"));
  };

  const needsInstall = env.ios && !env.installed;
  if (!env.push && !needsInstall) return null;

  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-kai-soft p-5">
      <h2 className="text-lg font-black">{on ? "Kai te avisa cada día" : "Que Kai te recuerde practicar"}</h2>
      {needsInstall ? (
        <p>En iPhone, toca <strong>Compartir</strong> y luego <strong>Agregar a inicio</strong>. Abre Kai desde ese ícono para activar los avisos.</p>
      ) : (
        <>
          {!on && <p>Un solo aviso al día, y solo si no has llegado a tu meta.</p>}
          <div className="flex flex-wrap items-center gap-3">
            {on && (
              <label className="flex items-center gap-2 font-bold">
                A las
                <select value={app.remindHour} disabled={busy} className="min-h-11 rounded-full border-2 border-line bg-card px-3"
                  onChange={(e) => { const remindHour = Number(e.target.value); void run(async () => onState(await call({ method: "PATCH", body: JSON.stringify({ remindHour }) }, "/api/state"))); }}>
                  {Array.from({ length: 15 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
              </label>
            )}
            <button type="button" disabled={busy} onClick={() => void (on ? turnOff() : turnOn())}
              className={`${button} ${on ? "border-2 border-line bg-card" : "bg-kai text-white"}`}>
              {on ? "Quitar de este equipo" : "Activar avisos"}
            </button>
            {env.canInstall && !env.installed && (
              <button type="button" onClick={() => void install()} className={`${button} border-2 border-kai`}>Instalar la app</button>
            )}
          </div>
        </>
      )}
      {note && <p role="alert" className="font-semibold">{note}</p>}
    </section>
  );
}
