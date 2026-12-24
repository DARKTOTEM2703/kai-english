import { exclusive } from "@/lib/db";
import { notify, readSubscription, vapid } from "@/lib/push";
import { load, publicState, save } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";

export async function GET(req: Request) {
  if (!(await currentUser(req))) return unauthorized();
  return Response.json({ publicKey: (await vapid()).publicKey });
}

export async function POST(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  const sub = readSubscription(await req.json().catch(() => null));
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

export async function DELETE(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  return exclusive(user.key, async () => {
    const m = await load(user);
    m.push = [];
    await save(user, m);
    return Response.json(await publicState(user, m));
  });
}
