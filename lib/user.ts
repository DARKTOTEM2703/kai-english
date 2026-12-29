import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { exclusive, readDoc, writeDoc } from "./db";
import { isAllowed } from "./store";

/** key identifica los archivos de cada persona. owner tiene cuota propia, aparte de los invitados. */
export type User = { key: string; name: string | null; email: string | null; owner: boolean };

const LOCAL: User = { key: "local", name: null, email: null, owner: true };
const COOKIE = "kai_session";
const DAYS = 7;

export const clientId = () => process.env.GOOGLE_CLIENT_ID || null;
/** En la PC no hay login; en Cloud Run (K_SERVICE) siempre es obligatorio. */
const needsLogin = () => Boolean(clientId() || process.env.K_SERVICE);

// La llave que firma las sesiones se crea una sola vez y vive junto a la memoria.
let secret: Promise<string> | undefined;
const getSecret = () =>
  (secret ??= exclusive("session", async () => {
    const saved = await readDoc<{ secret?: string }>("shared", "session", {});
    if (saved.secret) return saved.secret;
    const fresh = randomBytes(32).toString("hex");
    await writeDoc("shared", "session", { secret: fresh });
    return fresh;
  }).catch((err) => {
    secret = undefined;
    throw err;
  }));

const sign = async (data: string) => createHmac("sha256", await getSecret()).update(data).digest("base64url");

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.K_SERVICE ? "; Secure" : ""}`;
export const clearedCookie = () => cookie("", 0);

const oauth = new OAuth2Client();

/** Cambia la credencial de Google por una sesión propia; null si no es válida. */
export async function login(credential: string): Promise<string | "blocked" | null> {
  const audience = clientId();
  if (!audience) return null;
  let payload;
  try {
    payload = (await oauth.verifyIdToken({ idToken: credential, audience })).getPayload();
  } catch (err) {
    console.error("[login]", err instanceof Error ? err.message.slice(0, 120) : "credencial inválida");
    return null;
  }
  if (!payload?.sub || !payload.email || !payload.email_verified) return null;
  if (!isAllowed(payload.email)) return "blocked";
  const data = Buffer.from(
    JSON.stringify({ sub: payload.sub, email: payload.email, name: payload.given_name ?? null, exp: Date.now() + DAYS * 86_400_000 }),
  ).toString("base64url");
  return cookie(`${data}.${await sign(data)}`, DAYS * 86_400);
}

export async function currentUser(req: Request): Promise<User | null> {
  if (!needsLogin()) return LOCAL;
  const value = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [data, mac] = value?.split(".") ?? [];
  if (!data || !mac) return null;
  const want = Buffer.from(await sign(data));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const { sub, email, name, exp } = JSON.parse(Buffer.from(data, "base64url").toString()) as { sub: string; email: string; name?: string; exp: number };
  // La lista se revisa siempre: quitar a alguien lo saca aunque tenga sesión abierta.
  // Una sesión con más vigencia que la actual es de cuando duraban 30 días: se pide entrar otra vez.
  if (exp < Date.now() || exp > Date.now() + DAYS * 86_400_000 || !isAllowed(email)) return null;
  return {
    key: createHash("sha256").update(sub).digest("hex").slice(0, 24),
    name: name ?? null,
    email,
    owner: email.toLowerCase() === process.env.OWNER_EMAIL?.toLowerCase(),
  };
}

export const unauthorized = () =>
  Response.json({ error: "Tu sesión terminó. Recarga la página para entrar.", clientId: clientId() }, { status: 401 });

/** Verifica que la llamada venga de Cloud Scheduler con su cuenta de servicio. */
export async function isScheduler(req: Request): Promise<boolean> {
  const account = process.env.SCHEDULER_ACCOUNT;
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!account || !token) return false;
  try {
    const payload = (await oauth.verifyIdToken({ idToken: token, audience: "kai-remind" })).getPayload();
    return Boolean(payload?.email_verified && payload.email === account);
  } catch {
    return false;
  }
}
