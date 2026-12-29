import { useEffect, useRef, useState } from "react";
import { GOALS, MALE_VOICES, VOICES, type AppState } from "@/lib/tutor";
import { logout } from "@/lib/logout";
import Phone from "./Phone";
import Profile from "./Profile";
import { primeVoice, saveKai, savedKai, savedSpeed, savedVoice, saveSpeed, saveVoice, speak, SPEEDS, voicesFor } from "@/lib/voice";

const field = "min-h-11 w-full rounded-xl border border-muted bg-card px-3 font-semibold";

const SAMPLE = {
  en: "Hey, I'm Kai. What are you building today?",
  es: "Hola, soy Kai. ¿Qué cuentas hoy?",
};

export default function Settings({ app, onGoal, onState, onForget }: { app: AppState; onGoal: (goal: number) => void; onState: (s: AppState) => void; onForget: () => void }) {
  const [, refresh] = useState(0);
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDialogElement>(null);

  // Safari aún no entiende closedby: ahí se cierra a mano al tocar fuera.
  function closeOutside(e: React.MouseEvent<HTMLDialogElement>) {
    if ("closedBy" in HTMLDialogElement.prototype || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right;
    if (!inside) e.currentTarget.close();
  }

  useEffect(() => {
    // Las voces cargan de forma asíncrona.
    const update = () => { setReady(true); refresh((n) => n + 1); };
    update();
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", update);
  }, []);

  return (
    <dialog ref={box} id="ajustes" closedby="any" aria-labelledby="ajustes-titulo" onClick={closeOutside}
      className="settings w-full max-w-lg overflow-y-auto border-line bg-card text-inherit sm:rounded-3xl sm:border-2">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b-2 border-line bg-card px-5 py-3">
        <h2 id="ajustes-titulo" className="text-xl font-black">Perfil y ajustes</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 rounded-full border-2 border-line px-4 font-bold">Cerrar</button>
      </div>
      <div className="flex flex-col gap-6 p-5">
        <Profile app={app} onState={onState} />
        <Phone app={app} onState={onState} />
        <label className="flex flex-col gap-1 text-sm font-bold">
          Meta diaria
          <select value={app.goal} className={field} onChange={(e) => onGoal(Number(e.target.value))}>
            {Object.entries(GOALS).map(([n, label]) => <option key={n} value={n}>{label} · {n} puntos</option>)}
          </select>
        </label>
        {ready && app.cloudVoice && (
          <label className="flex flex-col gap-1 text-sm font-bold">
            Voz de Kai
            <select value={savedKai()} className={field}
              onChange={(e) => {
                saveKai(e.target.value);
                primeVoice();
                refresh((n) => n + 1);
                speak([{ lang: "es", text: SAMPLE.es }, { lang: "en", text: SAMPLE.en }], app.level, true, () => {});
              }}>
              {[true, false].map((male) => (
                <optgroup key={String(male)} label={male ? "Voces masculinas" : "Voces femeninas"}>
                  {Object.entries(VOICES).filter(([id]) => MALE_VOICES.includes(id) === male).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {ready && (
          <label className="flex flex-col gap-1 text-sm font-bold">
            Velocidad
            <select value={savedSpeed()} className={field}
              onChange={(e) => { saveSpeed(e.target.value); refresh((n) => n + 1); }}>
              {Object.entries(SPEEDS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </label>
        )}
        {ready && !app.cloudVoice && (["en", "es"] as const).map((lang) => {
          const voices = voicesFor(lang);
          return (
            <label key={lang} className="flex flex-col gap-1 text-sm font-bold">
              {lang === "en" ? "Voz en inglés" : "Voz en español"}
              {voices.length ? (
                <select value={savedVoice(lang)} className={field}
                  onChange={(e) => {
                    saveVoice(lang, e.target.value);
                    refresh((n) => n + 1);
                    speak([{ lang, text: SAMPLE[lang] }], app.level, false, () => {});
                  }}>
                  <option value="">Automática ({voices[0].name})</option>
                  {voices.map((v) => <option key={v.voiceURI} value={v.name}>{v.name}</option>)}
                </select>
              ) : (
                <span className="font-semibold text-muted">Este navegador no tiene voces en este idioma. Prueba con Edge.</span>
              )}
            </label>
          );
        })}
        <div className="text-sm">
          <h3 className="font-bold">Lo que Kai recuerda de ti</h3>
          {app.facts.length ? (
            <ul className="mt-1 list-disc pl-5">{app.facts.map((f) => <li key={f}>{f}</li>)}</ul>
          ) : (
            <p className="text-muted">Todavía nada. Cuéntale de ti al platicar.</p>
          )}
          <p className="mt-3">Frases en repaso: <strong>{app.phrases}</strong></p>
          {app.sounds.length + app.weak.length > 0 && (
            <>
              <h3 className="mt-3 font-bold">Para seguir practicando</h3>
              <ul className="mt-1 list-disc pl-5">{[...app.sounds, ...app.weak].map((f) => <li key={f}>{f}</li>)}</ul>
            </>
          )}
          <button type="button" className="mt-4 min-h-10 rounded-full border border-muted px-4 font-bold hover:bg-sun"
            onClick={() => { if (confirm("¿Borrar todo lo que Kai recuerda, tus pláticas y tu progreso?")) onForget(); }}>
            Borrar memoria
          </button>
          <p className="mt-4"><a href="/privacidad" className="font-bold underline">Aviso de privacidad</a></p>
        </div>
        {app.email && (
          <div className="flex flex-col gap-2 border-t-2 border-line pt-5">
            <button type="button" className="min-h-11 rounded-full border-2 border-line px-4 font-bold hover:bg-sun" onClick={() => void logout()}>
              Cerrar sesión
            </button>
            <p className="text-center text-sm break-words text-muted">Entraste como {app.email}. Si el equipo no es tuyo, cierra tu sesión al terminar.</p>
          </div>
        )}
      </div>
    </dialog>
  );
}
