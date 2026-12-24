import "server-only";
import { generateVAPIDKeys, sendNotification, type PushSubscription } from "web-push";
import { exclusive, readDoc, writeDoc } from "./db";

type Keys = { publicKey: string; privateKey: string };
let keys: Promise<Keys> | undefined;

/** Las llaves se crean una sola vez: si cambiaran, las suscripciones existentes dejarían de servir. */
export const vapid = () =>
  (keys ??= exclusive("vapid", async () => {
    const saved = await readDoc<Partial<Keys>>("shared", "vapid", {});
    if (saved.publicKey && saved.privateKey) return saved as Keys;
    const fresh = generateVAPIDKeys();
    await writeDoc("shared", "vapid", fresh);
    return fresh;
  }).catch((err) => {
    keys = undefined;
    throw err;
  }));

// El servidor hace peticiones a esta dirección: solo se aceptan servicios de notificaciones conocidos.
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function readSubscription(x: unknown): PushSubscription | null {
  const s = x as PushSubscription | undefined;
  if (typeof s?.endpoint !== "string" || s.endpoint.length > 1000) return null;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys.auth !== "string") return null;
  if (s.keys.p256dh.length > 200 || s.keys.auth.length > 100 || !URL.canParse(s.endpoint)) return null;
  const url = new URL(s.endpoint);
  if (url.protocol !== "https:" || url.port || !HOSTS.some((h) => h.test(url.hostname))) return null;
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

/** Envía a todos los dispositivos y devuelve los que siguen vigentes. */
export async function notify(subs: PushSubscription[], message: { title: string; body: string }) {
  const { publicKey, privateKey } = await vapid();
  const subject = process.env.APP_URL || "https://github.com";
  const results = await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(sub, JSON.stringify(message), {
          vapidDetails: { subject, publicKey, privateKey },
          TTL: 4 * 3600,
          timeout: 10_000,
        });
        return { sub, sent: true, gone: false };
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status !== 404 && status !== 410) console.error("[push]", status ?? err);
        return { sub, sent: false, gone: status === 404 || status === 410 };
      }
    }),
  );
  return { alive: results.filter((r) => !r.gone).map((r) => r.sub), sent: results.filter((r) => r.sent).length };
}
