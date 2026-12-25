import "server-only";

const WINDOW = 60_000;
/** Solicitudes recientes por cuenta. Vive en memoria: alcanza porque el servicio corre en una sola instancia. */
const recent = new Map<string, number[]>();

/** true si la cuenta ya hizo `max` solicitudes en el último minuto; las rechazadas no cuentan. */
export function tooFast(key: string, max: number): boolean {
  const now = Date.now();
  const times = (recent.get(key) ?? []).filter((t) => now - t < WINDOW);
  const over = times.length >= max;
  if (!over) times.push(now);
  recent.set(key, times);
  return over;
}
