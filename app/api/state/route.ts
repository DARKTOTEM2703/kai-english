import { rm } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR, exclusive, forget, load, publicState, save } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";
import { LEVELS, type Level } from "@/lib/tutor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  return Response.json(await publicState(user, await load(user)));
}

export async function PATCH(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  const body = await req.json().catch(() => null);
  if (!LEVELS.includes(body?.level)) return Response.json({ error: "Nivel inválido." }, { status: 400 });
  return exclusive(user.key, async () => {
    const m = await load(user);
    m.level = body.level as Level;
    m.pace = 0;
    await save(user, m);
    return Response.json(await publicState(user, m));
  });
}

/** Borra la memoria personal; el gasto acumulado se conserva. */
export async function DELETE(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  return exclusive(user.key, async () => {
    const m = forget(await load(user));
    await rm(path.join(DATA_DIR, "voice", user.key), { recursive: true, force: true });
    await save(user, m);
    return Response.json(await publicState(user, m));
  });
}
