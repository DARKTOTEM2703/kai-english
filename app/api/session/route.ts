import { parseJson, readLimited, SMALL, tooLarge } from "@/lib/body";
import { clearedCookie, login } from "@/lib/user";

const json = (req: Request) => req.headers.get("content-type")?.startsWith("application/json");

export async function POST(req: Request) {
  // Exigir JSON evita que otra web inicie sesión por ti con un formulario.
  if (!json(req)) return new Response(null, { status: 415 });
  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const body = parseJson(raw);
  const cookie = typeof body?.credential === "string" && body.credential.length < 5000 ? await login(body.credential) : null;
  if (cookie === "blocked") return Response.json({ error: "Esta cuenta no está en la lista. Pide que te agreguen." }, { status: 403 });
  if (!cookie) return Response.json({ error: "Google no pudo confirmar tu cuenta. Intenta de nuevo." }, { status: 401 });
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } });
}

export async function DELETE() {
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedCookie() } });
}
