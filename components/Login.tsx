"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isInApp, isIOS, isInstalled, openOutside } from "@/lib/device";
import Face from "./Face";

type Gsi = {
  initialize(o: { client_id: string; callback?: (r: { credential: string }) => void; ux_mode?: "redirect"; login_uri?: string }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
};

export default function Login({ clientId, onDone }: { clientId: string | null; onDone: () => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(clientId ? null : "El login todavía no está configurado.");

  const enter = useEffectEvent(async (credential: string) => {
    setError(null);
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential }),
    }).catch(() => null);
    if (res?.ok) onDone();
    else setError((await res?.json().catch(() => null))?.error ?? "No hay conexión. Intenta de nuevo.");
  });

  useEffect(() => {
    const result = new URLSearchParams(location.search).get("login");
    if (!result) return;
    history.replaceState(null, "", "/");
    setError(result === "blocked" ? "Esta cuenta no está en la lista. Pide que te agreguen." : "Google no pudo confirmar tu cuenta. Intenta de nuevo.");
  }, []);

  useEffect(() => {
    if (!clientId) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const gsi = (window as unknown as { google: { accounts: { id: Gsi } } }).google.accounts.id;
      gsi.initialize(
        isIOS() && isInstalled()
          ? { client_id: clientId, ux_mode: "redirect", login_uri: `${location.origin}/api/session/google` }
          : { client_id: clientId, callback: (r) => void enter(r.credential) },
      );
      if (slot.current) gsi.renderButton(slot.current, { theme: "filled_blue", size: "large", shape: "pill", text: "continue_with", locale: "es-419", width: 280 });
    };
    script.onerror = () => setError("No se pudo cargar el login de Google. Revisa tu conexión o tu bloqueador de anuncios.");
    document.head.append(script);
    return () => script.remove();
  }, [clientId]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-7 px-5 py-10 text-center">
      <div className="orb hello"><Face /></div>
      <div className="bubble">
        <h1 className="text-2xl font-black">¡Hola! Soy Kai</h1>
        <p className="mt-1 text-lg font-semibold">Platicamos en inglés y yo te ayudo en español, sin prisa.</p>
      </div>
      {isInApp() && <p className="rounded-2xl bg-sun px-4 py-3 font-semibold">{openOutside()}</p>}
      <div ref={slot} className="grid min-h-11 place-items-center [color-scheme:light]" />
      {error && <p role="alert" className="rounded-2xl bg-sun px-4 py-3 font-semibold">{error}</p>}
      <p className="text-sm text-muted">
        Uso tu cuenta de Google para guardar tu progreso. Tu voz se procesa con Google Cloud y no se guarda; puedes borrar tu memoria cuando quieras.{" "}
        <a href="/privacidad" className="font-bold underline">Aviso de privacidad</a>
      </p>
    </main>
  );
}
