import { exclusive, listDocs } from "@/lib/db";
import { notify } from "@/lib/push";
import { empty, isAllowed, isListed, loadKey, reminder, saveKey, today, type Memory } from "@/lib/store";
import { isScheduler } from "@/lib/user";

/** Cloud Scheduler llama cada hora; a cada quien le llega a la hora que eligió. */
export async function POST(req: Request) {
  if (!(await isScheduler(req))) return new Response(null, { status: 401 });
  const hour = new Date().getHours();
  const users = (await listDocs<Partial<Memory>>("users"))
    .map((u) => ({ id: u.id, m: { ...empty(), ...u.data } }))
    .filter((u) => isAllowed(u.m.email));

  let sent = 0;
  for (const { id, m } of users) {
    if (!m.push.length || m.remindHour !== hour || m.lastReminded === today()) continue;
    // Solo el equipo se menciona entre sí: nadie recibe el nombre de un desconocido.
    const mates = isListed(m.email) ? users.filter((u) => u.id !== id && isListed(u.m.email)).map((u) => u.m) : [];
    const text = reminder(m, mates);
    if (!text) continue;
    const result = await notify(m.push, text);
    sent += result.sent;
    await exclusive(id, async () => {
      const now = await loadKey(id);
      const alive = new Set(result.alive.map((s) => s.endpoint));
      const tried = new Set(m.push.map((s) => s.endpoint));
      now.push = now.push.filter((s) => alive.has(s.endpoint) || !tried.has(s.endpoint));
      if (result.sent) now.lastReminded = today();
      await saveKey(id, now);
    });
  }
  return Response.json({ sent });
}
