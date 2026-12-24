import { rm } from "node:fs/promises";
import path from "node:path";
import { parseJson, readLimited, SMALL, tooLarge } from "@/lib/body";
import { DATA_DIR, exclusive } from "@/lib/db";
import { forget, load, publicState, readNick, save } from "@/lib/store";
import { setLevel } from "@/lib/levels";
import { currentUser, unauthorized } from "@/lib/user";
import { GOALS, LEVELS, type Level } from "@/lib/tutor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  return Response.json(await publicState(user, await load(user)));
}

export async function PATCH(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const body = parseJson(raw);
  const { level, goal, remindHour, nick, nickSay } = (body ?? {}) as Record<string, unknown>;
  const ok =
    (level === undefined || LEVELS.includes(level as Level)) &&
    (nick === undefined || readNick(nick) !== undefined) &&
    (nickSay === undefined || readNick(nickSay) !== undefined) &&
    (goal === undefined || Object.keys(GOALS).includes(String(goal))) &&
    (remindHour === undefined || (Number.isInteger(remindHour) && Number(remindHour) >= 8 && Number(remindHour) <= 22));
  if (!ok) return Response.json({ error: "Valor inválido." }, { status: 400 });
  return exclusive(user.key, async () => {
    const m = await load(user);
    if (level !== undefined) {
      setLevel(m, level as Level);
    }
    if (nick !== undefined) m.nick = readNick(nick) ?? null;
    if (nickSay !== undefined) m.nickSay = readNick(nickSay) ?? null;
    if (goal !== undefined) m.goal = Number(goal);
    if (remindHour !== undefined) m.remindHour = Number(remindHour);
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
