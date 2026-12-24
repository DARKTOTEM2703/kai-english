import { team } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";

export async function GET(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  return Response.json(await team(user));
}
