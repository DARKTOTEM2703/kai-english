import { useEffect, useState } from "react";
import { GOALS, VOICES, type AppState } from "@/lib/tutor";
import { saveKai, savedKai, savedSpeed, savedVoice, saveSpeed, saveVoice, speak, SPEEDS, voicesFor } from "@/lib/voice";

const field = "min-h-11 w-full rounded-xl border border-muted bg-card px-3 font-semibold";

const SAMPLE = {
  en: "Hey, I'm Kai. What are you building today?",
  es: "Hola, soy Kai. ¿Qué cuentas hoy?",
};

export default function Settings({ app, onGoal, onNick, onForget }: { app: AppState; onGoal: (goal: number) => void; onNick: (nick: string) => void; onForget: () => void }) {
  const [, refresh] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Las voces cargan de forma asíncrona.
    const update = () => { setReady(true); refresh((n) => n + 1); };
    update();
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", update);
  }, []);

  return (
    <details className="rounded-3xl border-2 border-line bg-card px-5 py-3">
      <summary className="py-1 font-bold">Ajustes, voz y memoria</summary>
      <div className="flex flex-col gap-5 py-3">
        {app.email && (
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Entraste como <strong>{app.email}</strong></span>
            <button type="button" className="min-h-10 rounded-full border-2 border-line px-4 font-bold"
              onClick={() => void fetch("/api/session", { method: "DELETE" }).then(() => location.reload())}>
              Cerrar sesión
            </button>
          </p>
        )}
        <form className="flex flex-col gap-1 text-sm font-bold"
          onSubmit={(e) => { e.preventDefault(); onNick(String(new FormData(e.currentTarget).get("nick") ?? "")); }}>
          <label htmlFor="nick">¿Cómo quieres que te diga?</label>
          <div className="flex gap-2">
            <input key={app.name} id="nick" name="nick" defaultValue={app.name ?? ""} maxLength={24} autoComplete="nickname"
              pattern="[\p{L}\p{M}\p{N} ._'’\-]*" title="Usa solo letras, números, espacios, puntos o guiones" className={field} />
            <button className="min-h-11 shrink-0 rounded-full bg-kai px-5 text-white">Guardar</button>
          </div>
        </form>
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
                refresh((n) => n + 1);
                speak([{ lang: "es", text: SAMPLE.es }, { lang: "en", text: SAMPLE.en }], app.level, true, () => {});
              }}>
              {Object.entries(VOICES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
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
        </div>
      </div>
    </details>
  );
}
