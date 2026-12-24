import { readLimited, SMALL, tooLarge } from "@/lib/body";
import { login } from "@/lib/user";

const go = (to: string, cookie?: string) =>
  new Response(null, { status: 303, headers: { Location: to, ...(cookie && { "Set-Cookie": cookie }) } });

/** Regreso del login de Google por redirección: lo usa la app instalada en iPhone, donde la ventana emergente falla. */
export async function POST(req: Request) {
  const raw = await readLimited(req, SMALL);
  if (!raw) return tooLarge();
  const form = new URLSearchParams(raw.toString("utf8"));
  const credential = form.get("credential");
  const token = form.get("g_csrf_token");
  // Google manda el mismo valor en cookie y formulario: así otra web no puede iniciar sesión por ti.
  const saved = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith("g_csrf_token="))?.slice(13);
  if (!credential || credential.length > 5000 || !token || token !== saved) return go("/?login=error");
  const cookie = await login(credential);
  if (cookie === "blocked") return go("/?login=blocked");
  return cookie ? go("/", cookie) : go("/?login=error");
}
