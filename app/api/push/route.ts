import { parseJson, readLimited, SMALL, tooLarge } from "@/lib/body";
import { exclusive } from "@/lib/db";
import { notify, readSubscription, vapid } from "@/lib/push";
import { tooFast } from "@/lib/rate";
import { load, publicState, save } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";

export async function GET(req: Request) {
  if (!(await currentUser(req))) return unauthorized();
  return Response.json({ publicKey: (await vapid()).publicKey });
}

export async function POST(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  // Cada alta manda una notificación real: se limita para que no se use como megáfono.
  if (tooFast(`push:${user.key}`, 5)) return Response.json({ error: "Vas muy rápido. Espera un minuto." }, { status: 429 });
  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const sub = readSubscription(parseJson(raw));
  if (!sub) return Response.json({ error: "Este navegador no es compatible con las notificaciones." }, { status: 400 });
  return exclusive(user.key, async () => {
    const m = await load(user);
    m.push = [...m.push.filter((s) => s.endpoint !== sub.endpoint), sub].slice(-5);
    const { sent } = await notify([sub], { title: "¡Listo!", body: "Así te voy a avisar cuando toque practicar. — Kai" });
    if (!sent) return Response.json({ error: "No pude enviar la notificación de prueba. Intenta de nuevo." }, { status: 502 });
    await save(user, m);
    return Response.json(await publicState(user, m));
  });
}

/** Quita los avisos solo del equipo que lo pide. */
export async function DELETE(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const endpoint = parseJson(raw)?.endpoint;
  if (typeof endpoint !== "string") return Response.json({ error: "Falta indicar el equipo." }, { status: 400 });
  return exclusive(user.key, async () => {
    const m = await load(user);
    m.push = m.push.filter((s) => s.endpoint !== endpoint);
    await save(user, m);
    return Response.json(await publicState(user, m));
  });
}
