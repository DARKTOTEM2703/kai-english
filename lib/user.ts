import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OAuth2Client } from "google-auth-library";

/** key identifica los archivos de cada persona. owner tiene cuota propia, aparte de los invitados. */
export type User = { key: string; email: string | null; owner: boolean };

const LOCAL: User = { key: "local", email: null, owner: true };
const COOKIE = "kai_session";
const DAYS = 30;

export const clientId = () => process.env.GOOGLE_CLIENT_ID || null;
/** En la PC no hay login; en Cloud Run (K_SERVICE) siempre es obligatorio. */
const needsLogin = () => Boolean(clientId() || process.env.K_SERVICE);

// La llave que firma las sesiones se crea una vez y vive junto a la memoria, en el bucket privado.
let secret: Promise<string> | undefined;
async function readSecret() {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), ".data");
  const file = path.join(dir, "session-secret");
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const value = randomBytes(32).toString("hex");
  await mkdir(dir, { recursive: true });
  await writeFile(file, value, { mode: 0o600 });
  return value;
}
const getSecret = () =>
  (secret ??= readSecret().catch((err) => {
    secret = undefined;
    throw err;
  }));

const sign = async (data: string) => createHmac("sha256", await getSecret()).update(data).digest("base64url");

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.K_SERVICE ? "; Secure" : ""}`;
export const clearedCookie = () => cookie("", 0);

const oauth = new OAuth2Client();

/** Cambia la credencial de Google por una sesión propia; null si no es válida. */
export async function login(credential: string): Promise<string | null> {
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
  const data = Buffer.from(
    JSON.stringify({ sub: payload.sub, email: payload.email, exp: Date.now() + DAYS * 86_400_000 }),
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
  const { sub, email, exp } = JSON.parse(Buffer.from(data, "base64url").toString()) as { sub: string; email: string; exp: number };
  if (exp < Date.now()) return null;
  return {
    key: createHash("sha256").update(sub).digest("hex").slice(0, 24),
    email,
    owner: email.toLowerCase() === process.env.OWNER_EMAIL?.toLowerCase(),
  };
}

export const unauthorized = () =>
  Response.json({ error: "Tu sesión terminó. Recarga la página para entrar.", clientId: clientId() }, { status: 401 });
