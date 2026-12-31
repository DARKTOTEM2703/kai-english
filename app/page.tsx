"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Account from "@/components/Account";
import Face from "@/components/Face";
import Home from "@/components/Home";
import Icon from "@/components/Icon";
import Login from "@/components/Login";
import MicAccess from "@/components/MicAccess";
import Settings from "@/components/Settings";
import { micHelp } from "@/lib/device";
import { Mic } from "@/lib/recorder";
import { LESSONS, LEVEL_NAME, LEVELS, TOPICS, type AppState, type Level, type Reply, type Session } from "@/lib/tutor";
import { primeVoice, setNameSound, speak, stopVoice, type Line } from "@/lib/voice";

type Status = "idle" | "listening" | "thinking" | "speaking";

const LABEL: Record<Status, string> = {
  idle: "Toca o mantén presionado para hablar",
  listening: "Te escucho…",
  thinking: "Pensando…",
  speaking: "Toca para interrumpir",
};
const TAP_MS = 350;
const PAUSED = "Apagué el micrófono porque saliste de Kai. Toca a Kai para seguir.";
const pill = "min-h-10 rounded-full border-2 border-line bg-card px-4 text-sm font-bold transition hover:border-kai active:scale-95";

export default function Page() {
  const [app, setApp] = useState<AppState | null>(null);
  const [signIn, setSignIn] = useState<{ clientId: string | null } | null>(null);
  const [active, setActive] = useState(false);
  const [status, setStatusState] = useState<Status>("idle");
  const [last, setLast] = useState<Omit<Reply, "state"> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [flow, setFlow] = useState(true);
  const [clip, setClip] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // Plática que aún no arranca: mientras tanto nada debe caer en la anterior.
  const [pending, setPending] = useState<Session | null>(null);

  // Los eventos de audio llegan fuera del render: el estado vigente vive en refs.
  const statusRef = useRef<Status>("idle");
  const flowRef = useRef(true);
  const cloudRef = useRef(false);
  const build = useRef<string | null>(null);
  const mic = useRef<Mic>(null);
  const orb = useRef<HTMLButtonElement>(null);
  const auto = useRef(false);
  const downAt = useRef(0);
  const run = useRef(0); // Cambia al salir o cancelar: invalida lo que siga en vuelo.

  const setStatus = (s: Status) => {
    statusRef.current = s;
    setStatusState(s);
    if (s !== "listening") orb.current?.style.setProperty("--lvl", "0");
  };

  function take(state: AppState) {
    build.current ??= state.build;
    setStale(state.build !== build.current);
    cloudRef.current = state.cloudVoice;
    setNameSound(state.nick, state.nickSay);
    setApp(state);
  }

  /** false si no se pudo leer o guardar. */
  async function refresh(init?: RequestInit) {
    try {
      const res = await fetch("/api/state", init);
      if (res.status === 401) return setSignIn(await res.json());
      if (!res.ok) throw new Error();
      setSignIn(null);
      const state = (await res.json()) as AppState;
      take(state);
    } catch {
      if (!init) setNotice("No pude abrir la memoria de Kai. Revisa tu conexión y recarga la página.");
      return false;
    }
  }

  function say(lines: Line[], level: Level, thenListen: boolean) {
    const id = run.current;
    setStatus("speaking");
    speak(lines, level, cloudRef.current, (failed) => {
      if (id !== run.current) return;
      setStatus("idle");
      if (failed) setNotice("Este navegador no pudo reproducir la voz. Prueba con Edge o elige otra voz en el inicio.");
      else if (thenListen && flowRef.current) {
        if (document.hidden) setNotice(PAUSED); // Nadie está viendo a Kai: no se vuelve a escuchar solo.
        else void listen(true);
      }
    });
  }

  const linesOf = (state: AppState): Line[] => {
    const turn = state.turns.findLast((t) => t.role === "assistant");
    const lines: Line[] = turn?.say ?? (turn ? [{ lang: "en", text: turn.text }] : []);
    return state.practice ? [...lines, { lang: "en", text: state.practice.phrase, slow: true }] : lines;
  };

  async function send(body: Blob | object) {
    const id = run.current;
    setStatus("thinking");
    setNotice(null);
    try {
      const wav = body instanceof Blob;
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": wav ? "audio/wav" : "application/json" },
        body: wav ? body : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (id !== run.current) return;
      if (!res.ok) throw new Error(data.error);
      const { state, ...rest } = data as Reply;
      take(state);
      setPending(null);
      setLast(rest);
      say(linesOf(state), state.level, !rest.lessonDone);
    } catch (err) {
      if (id !== run.current) return;
      setStatus("idle");
      // TypeError: se cayó la red o la sesión de Google expiró y el login no puede abrirse aquí.
      setNotice(err instanceof TypeError ? "Se perdió la conexión. Intenta de nuevo." : (err instanceof Error && err.message) || "Algo falló. Intenta de nuevo.");
      return false;
    }
  }

  async function listen(autoStop: boolean) {
    const id = run.current;
    stopVoice();
    auto.current = autoStop;
    setNotice(null);
    setStatus("listening");
    const m = (mic.current ??= new Mic());
    // Si el permiso sigue pendiente, "Te escucho" confunde: se explica qué falta.
    const asking = setTimeout(() => {
      if (id === run.current && statusRef.current === "listening") setNotice("Falta tu permiso: elige Permitir cuando te pregunten por el micrófono.");
    }, 1200);
    try {
      if (!(await m.open())) {
        if (id === run.current && statusRef.current === "listening") {
          setStatus("idle");
          setNotice(PAUSED);
        }
        return;
      }
      clearTimeout(asking);
      if (id !== run.current || statusRef.current !== "listening") return;
      setNotice(null);
      setBlocked(false);
      m.start(
        (level) => orb.current?.style.setProperty("--lvl", level.toFixed(2)),
        () => auto.current,
        () => void finish(),
      );
    } catch (err) {
      if (id !== run.current || statusRef.current !== "listening") return;
      setStatus("idle");
      const name = err instanceof DOMException ? err.name : "";
      // Sin permiso, un texto no basta: se muestra el botón para darlo.
      setBlocked(name === "NotAllowedError");
      setNotice(name === "NotAllowedError" ? null : micHelp(name));
    } finally {
      clearTimeout(asking);
    }
  }

  async function finish() {
    if (statusRef.current !== "listening") return;
    const id = run.current;
    if (!mic.current?.recording) return setStatus("idle"); // Aún se estaba pidiendo permiso.
    setStatus("thinking");
    const wav = await mic.current.stop().catch(() => null);
    if (id !== run.current) return;
    if (!wav) {
      setStatus("idle");
      setNotice("No te escuché. Toca a Kai cuando quieras seguir.");
      return;
    }
    setClip(URL.createObjectURL(wav));
    void send(wav);
  }

  // Mantener = grabar hasta soltar. Toque corto = grabar hasta que termines de hablar.
  function down() {
    if (statusRef.current === "listening") return void finish();
    if (statusRef.current === "thinking") return;
    if (pending) return start(pending); // No arrancó: tocar a Kai lo vuelve a intentar.
    primeVoice();
    downAt.current = Date.now();
    void listen(false);
  }
  function up() {
    if (!downAt.current) return;
    const held = Date.now() - downAt.current;
    downAt.current = 0;
    if (statusRef.current !== "listening") return;
    // El aviso de permiso interrumpe el toque: al aceptarlo se graba hasta que termine de hablar.
    if (held < TAP_MS || !mic.current?.recording) auto.current = true;
    else void finish();
  }

  function start(session: Session) {
    primeVoice();
    run.current++;
    setLast(null);
    setClip(null);
    setActive(true);
    setPending(session);
    // El permiso se pide aquí, dentro del toque; si falla, listen() explica qué hacer.
    void (mic.current ??= new Mic()).open().catch(() => {});
    void send({ type: "start", session });
  }

  async function patch(change: { level?: Level; goal?: number }) {
    const before = app && { level: change.level && app.level, goal: change.goal && app.goal };
    setApp((a) => a && { ...a, ...change });
    if (await refresh({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }) !== false) return;
    // Sin guardar no se deja en pantalla como si hubiera quedado. alert: se ve también sobre los ajustes.
    setApp((a) => a && { ...a, level: before?.level ?? a.level, goal: before?.goal ?? a.goal });
    alert("No se pudo guardar el cambio. Revisa tu conexión e intenta de nuevo.");
  }
  async function forget() {
    if (await refresh({ method: "DELETE" }) === false) alert("No se pudo borrar la memoria. Revisa tu conexión e intenta de nuevo.");
  }
  const changeLevel = (level: Level) => void patch({ level });

  function leave() {
    run.current++;
    downAt.current = 0;
    stopVoice();
    mic.current?.close();
    setStatus("idle");
    setNotice(null);
    setBlocked(false);
    setPending(null);
    setActive(false);
    void refresh();
  }

  const isControl = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    return el !== orb.current && Boolean(el.closest?.("button, input, select, summary, a"));
  };
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (!active || e.code !== "Space" || isControl(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) down();
  });
  const onKeyUp = useEffectEvent((e: KeyboardEvent) => {
    if (!active || e.code !== "Space") return;
    if (!isControl(e)) e.preventDefault(); // Evita el click nativo del botón.
    up();
  });
  const onBlur = useEffectEvent(up);
  const onMount = useEffectEvent(() => void refresh());

  useEffect(() => {
    onMount();
    navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
    const kd = (e: KeyboardEvent) => onKeyDown(e);
    const ku = (e: KeyboardEvent) => onKeyUp(e);
    const blur = () => onBlur();
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      window.removeEventListener("blur", blur);
      run.current++;
      stopVoice();
      mic.current?.close();
    };
  }, []);
  useEffect(() => { if (active) orb.current?.focus(); }, [active]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip); }, [clip]);

  // La app instalada puede quedar abierta días: al volver a ella se pone al día, nunca a media plática.
  // Al salir a media plática se apaga el micrófono y se descarta lo grabado: podría ser otra conversación.
  const onVisibility = useEffectEvent(() => {
    if (document.hidden && active) {
      const recording = statusRef.current === "listening" && mic.current?.recording;
      mic.current?.pause();
      if (recording) {
        run.current++;
        downAt.current = 0;
        setStatus("idle");
        setNotice(PAUSED);
      }
      return;
    }
    if (document.visibilityState === "visible" && !active && app) void refresh();
  });
  useEffect(() => {
    const update = () => onVisibility();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (stale && !active) location.reload();
  }, [stale, active]);

  if (signIn) return <Login clientId={signIn.clientId} onDone={() => void refresh()} />;
  if (!app) {
    return <main className="grid min-h-dvh place-items-center p-6 text-center text-muted">{notice ?? "Despertando a Kai…"}</main>;
  }

  const { practice } = app;
  const session = pending ?? app.session;
  const kai = last ? app.turns.findLast((t) => t.role === "assistant") : undefined;
  const beforeKai = app.turns.at(-2);
  const heard = last && beforeKai?.role === "user" ? beforeKai.text : null;
  const title =
    session?.kind === "topic" ? TOPICS[session.id]
    : session?.kind === "lesson" ? LESSONS[session.id]
    : { label: session?.kind === "exam" ? "Examen" : "Repaso" };

  return (
    <div className={`mx-auto flex min-h-dvh flex-col gap-6 px-5 py-6 ${active ? "max-w-xl" : "max-w-5xl xl:max-w-[100rem] xl:px-10"}`}>
      <header className="flex min-h-10 items-center justify-between gap-3">
        {active ? (
          <>
            <button type="button" className={pill} onClick={leave}>← Terminar</button>
            <h1 className="flex items-center gap-2 font-extrabold">{session && <Icon name={session.kind === "review" || session.kind === "exam" ? session.kind : session.id} />}{title.label}</h1>
            <span className="text-sm font-bold text-muted">{app.level}</span>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-black">Kai</h1>
            <div className="flex min-w-0 items-center gap-2">
              {app.streak > 0 && <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-sun px-3 py-2 text-sm font-bold"><Icon name="streak" size={18} fill /> {app.streak} <span className="max-sm:sr-only">{app.streak === 1 ? "día" : "días"}</span></span>}
              <select aria-label="Tu nivel de inglés" value={app.level} onChange={(e) => changeLevel(e.target.value as Level)}
                className="min-h-10 min-w-0 rounded-full border-2 border-line bg-card px-3 text-sm font-bold">
                {LEVELS.map((l) => <option key={l} value={l}>{l} · {LEVEL_NAME[l]}</option>)}
              </select>
              <Account app={app} />
            </div>
          </>
        )}
      </header>

      <main className="flex flex-1 flex-col gap-6">
        {!active && (
          <>
            <MicAccess />
            <Home app={app} onStart={start} onLevel={changeLevel} onState={take} />
            <Settings app={app} onGoal={(goal) => void patch({ goal })} onState={take} onForget={() => void forget()} />
          </>
        )}

        {active && (
          <>
            <div className="flex flex-col items-center gap-6 pt-5">
              <button
                ref={orb}
                type="button"
                className="orb"
                data-status={status}
                aria-label={LABEL[status]}
                aria-disabled={status === "thinking"}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  down();
                }}
                onPointerUp={up}
                onPointerCancel={up}
                onContextMenu={(e) => e.preventDefault()}
                onKeyDown={(e) => { if (e.key === "Enter" && e.repeat) e.preventDefault(); }}
                onClick={(e) => { if (e.detail === 0) { down(); downAt.current = 0; auto.current = true; } }}
              >
                <Face />
              </button>
              <p className="font-bold text-muted" aria-hidden>{LABEL[status]}</p>
            </div>

            {blocked && <MicAccess failed onReady={() => { setBlocked(false); setNotice("Listo, ya puedo escucharte. Toca a Kai para hablar."); }} />}
            {notice && <p role="alert" className="rounded-2xl bg-sun px-4 py-3 text-center font-semibold">{notice}</p>}

            {kai && (
              <section key={app.turns.length} className="rise flex flex-col gap-4">
                <p data-testid="reply" className="bubble text-center text-xl leading-relaxed font-bold text-pretty">
                  {(kai.say ?? [{ lang: "en" as const, text: kai.text }]).map((s, i) => (
                    <span key={i} lang={s.lang} className={s.lang === "es" ? "text-muted" : undefined}>{s.text} </span>
                  ))}
                </p>

                {heard && (
                  <p className="text-center text-sm text-muted"><span className="font-bold">Te escuché:</span> <span lang="en">“{heard}”</span></p>
                )}
                {last?.passed && (
                  <p className="text-center text-lg font-black text-kai dark:text-emerald-300">¡Te salió! {last.score}/100</p>
                )}
                {last && last.xp > 0 && (
                  <p className="text-center text-sm font-bold text-muted">+{last.xp} puntos · {app.xp} de {app.goal} hoy</p>
                )}
                {last?.goalMet && (
                  <p className="flex items-center justify-center gap-2 rounded-2xl bg-[#ffd84d] px-4 py-3 font-extrabold text-[#17263c]"><Icon name="party" /> ¡Cumpliste tu meta de hoy!</p>
                )}
                {last?.ready && (
                  <p className="flex items-center justify-center gap-2 rounded-2xl bg-[#ffd84d] px-4 py-3 text-center font-extrabold text-[#17263c]"><Icon name="exam" /> ¡Ya puedes hacer tu examen para subir a {last.ready}! Está en el inicio.</p>
                )}
                {last?.exam && (
                  <p className="flex items-center justify-center gap-2 rounded-2xl bg-kai-soft px-4 py-3 text-center text-lg font-black">
                    <Icon name={last.exam.passed ? "party" : "exam"} /> {last.exam.passed ? `¡Subiste a ${last.exam.level}!` : "Casi. Mañana puedes repetirlo."} {last.exam.right} de {last.exam.total}
                  </p>
                )}
                {last?.lessonDone && !last.exam && (
                  <p className="flex items-center justify-center gap-2 rounded-2xl bg-kai-soft px-4 py-3 font-extrabold"><Icon name="party" /> {session?.kind === "review" ? "Repaso terminado" : "Lección terminada"}</p>
                )}

                {session?.kind === "exam" && app.exam && (
                  <div data-testid="exam" className="flex flex-col items-center gap-3 rounded-3xl bg-kai-soft p-5 text-center">
                    <p className="text-sm font-bold">Reto {app.exam.number} de {app.exam.total}</p>
                    <p className="text-xl font-black text-balance">{app.exam.ask}</p>
                    <button type="button" className={pill} disabled={status === "thinking"}
                      onClick={() => { mic.current?.cancel(); stopVoice(); void send({ type: "skip" }); }}>
                      No sé, siguiente
                    </button>
                  </div>
                )}

                {practice && (
                  <div data-testid="practice" className="flex flex-col items-center gap-3 rounded-3xl bg-kai-soft p-5 text-center">
                    <p className="text-sm font-bold">
                      {practice.attempts === 0 ? "Repite conmigo" : `Intento ${practice.attempts + 1}`}
                      {last?.score != null && !last.passed && ` · el anterior: ${last.score}/100`}
                    </p>
                    <p lang="en" className="text-2xl font-black text-balance">{practice.phrase}</p>
                    <p className="text-sm">{practice.hint}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" className={pill} disabled={status === "thinking"}
                        onClick={() => { mic.current?.cancel(); say([{ lang: "en", text: practice.phrase, slow: true }], app.level, true); }}>
                        Oír a Kai
                      </button>
                      {clip && (
                        <button type="button" className={pill}
                          onClick={() => {
                            if (statusRef.current === "thinking") return;
                            mic.current?.cancel();
                            stopVoice();
                            setStatus("idle");
                            new Audio(clip).play().catch(() => setNotice("No pude reproducir tu grabación."));
                          }}>
                          Oírme
                        </button>
                      )}
                      <button type="button" className={pill} disabled={status === "thinking"}
                        onClick={() => { mic.current?.cancel(); stopVoice(); void send({ type: "skip" }); }}>
                        Saltar
                      </button>
                    </div>
                  </div>
                )}

                {(last?.issues.length || kai.tip) && (
                  <div data-testid="tip" className="flex flex-col gap-1 rounded-2xl bg-sun px-4 py-3 text-sm">
                    {last?.issues.map((i, n) => <p key={n}><strong lang="en">{i.word}</strong>: {i.tip}</p>)}
                    {kai.tip && <p><strong>Tip:</strong> {kai.tip}</p>}
                  </div>
                )}
              </section>
            )}

            <div className="mt-auto flex flex-col gap-3">
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" aria-pressed={flow} className={`${pill} aria-pressed:bg-kai-soft`}
                  onClick={() => { flowRef.current = !flow; setFlow(!flow); }}>
                  Conversación continua: {flow ? "sí" : "no"}
                </button>
                {kai && (
                  <button type="button" className={pill} disabled={status === "thinking"}
                    onClick={() => { mic.current?.cancel(); say(linesOf(app), app.level, true); }}>
                    Repetir
                  </button>
                )}
              </div>
              <details className="text-center text-sm">
                <summary className="py-2 font-bold text-muted">{session?.kind === "exam" ? "Ver la plática" : "Escribir o ver la plática"}</summary>
                <form hidden={session?.kind === "exam" || pending !== null} className="flex gap-2 py-2" onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.currentTarget.elements.namedItem("text") as HTMLInputElement;
                  const text = input.value.trim();
                  if (!text || statusRef.current === "thinking") return;
                  mic.current?.cancel();
                  stopVoice();
                  input.value = "";
                  // Si no llegó, lo escrito regresa a la caja para no tener que teclearlo otra vez.
                  void send({ type: "text", text }).then((ok) => { if (ok === false && !input.value) input.value = text; });
                }}>
                  <input name="text" aria-label="Escríbele a Kai" placeholder="Escríbele a Kai" autoComplete="off" maxLength={500}
                    className="min-h-11 min-w-0 flex-1 rounded-full border border-muted bg-card px-4 text-base" />
                  <button type="submit" className={pill}>Enviar</button>
                </form>
                <ol className="flex flex-col gap-2 py-2 text-left">
                  {app.turns.slice(-20).map((t, i) => (
                    <li key={i}><strong>{t.role === "user" ? "Tú" : "Kai"}:</strong> {t.text}</li>
                  ))}
                </ol>
              </details>
            </div>
          </>
        )}
        {!active && notice && <p role="alert" className="rounded-2xl bg-sun px-4 py-3 text-center font-semibold">{notice}</p>}
      </main>

    </div>
  );
}
