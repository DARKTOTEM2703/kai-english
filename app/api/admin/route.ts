import { adminReport } from "@/lib/store";
import { currentUser, unauthorized } from "@/lib/user";

export async function GET(req: Request) {
  const user = await currentUser(req);
  if (!user) return unauthorized();
  if (!user.owner) return Response.json({ error: "Solo la cuenta dueña puede ver este panel." }, { status: 403 });
  return Response.json(await adminReport(user));
}
