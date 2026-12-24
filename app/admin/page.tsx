"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AdminReport } from "@/lib/tutor";

const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;
const int = (n: number) => n.toLocaleString("es-MX");

function Bar({ label, text, value, max }: { label: string; text: string; value: number; max: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex flex-wrap justify-between gap-x-3"><strong>{label}</strong><span className="text-muted">{text}</span></span>
      <meter className="h-4 w-full" min={0} max={max || 1} high={(max || 1) * 0.8} value={value} />
    </label>
  );
}

export default function Admin() {
  const [data, setData] = useState<AdminReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/admin")
      .then(async (r) => (r.ok ? setData(await r.json()) : setError((await r.json().catch(() => null))?.error ?? "No se pudo cargar.")))
      .catch(() => setError("No hay conexión. Intenta de nuevo."));
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-5 py-6">
      <Link href="/" className="self-start rounded-full border-2 border-line bg-card px-4 py-2 text-sm font-bold">← Volver a Kai</Link>
      <h1 className="text-2xl font-black">Panel de administración</h1>
      {error && <p role="alert" className="rounded-2xl bg-sun px-4 py-3 font-semibold">{error}</p>}
      {!data && !error && <p role="status">Cargando…</p>}
      {data && (
        <>
          {data.people.map((p, i) => (
            <section key={i} className="flex flex-col gap-4 rounded-3xl bg-card p-5">
              <div>
                <h2 className="text-lg font-black">{p.name}</h2>
                <p className="text-sm break-all text-muted">{[p.email, p.last && `último uso: ${p.last}`].filter(Boolean).join(" · ")}</p>
              </div>
              <Bar label="Hoy" text={`${usd(p.dayUsd)} de ${usd(p.dayLimit)} USD · quedan ~${int(p.turnsLeft)} turnos`} value={p.dayUsd} max={p.dayLimit} />
              <Bar label="Este mes" text={`${usd(p.monthUsd)} de ${usd(p.monthLimit)} USD`} value={p.monthUsd} max={p.monthLimit} />
            </section>
          ))}
          <section className="flex flex-col gap-4 rounded-3xl bg-card p-5">
            <h2 className="text-lg font-black">Todas las cuentas, este mes</h2>
            <Bar label="Voz HD" text={`${int(data.voiceChars)} de ${int(data.voiceLimit)} caracteres gratis`} value={data.voiceChars} max={data.voiceLimit} />
            <Bar label="Cuentas invitadas" text={`${usd(data.guestsUsd)} de ${usd(data.guestsLimit)} USD`} value={data.guestsUsd} max={data.guestsLimit} />
          </section>
          <p className="text-sm text-muted">Gasto de IA estimado con los precios de Google. La factura real está en Google Cloud.</p>
        </>
      )}
    </main>
  );
}
