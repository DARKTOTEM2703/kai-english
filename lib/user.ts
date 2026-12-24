import "server-only";
import { createHash } from "node:crypto";
import { OAuth2Client } from "google-auth-library";

/** key identifica los archivos de cada persona; email solo se muestra en pantalla. */
export type User = { key: string; email: string | null };

const LOCAL: User = { key: "local", email: null };
const oauth = new OAuth2Client();
let keys: { value: Record<string, string>; at: number } | undefined;

async function iapKeys(fresh: boolean) {
  if (fresh || !keys || Date.now() - keys.at > 3_600_000) {
    keys = { value: (await oauth.getIapPublicKeysAsync()).pubkeys, at: Date.now() };
  }
  return keys.value;
}

/**
 * En la nube, IAP hace el login con Google y firma quién es cada quien. Se verifica la firma:
 * confiar solo en el encabezado con el correo permitiría falsificarlo si IAP se desactivara.
 */
export async function currentUser(req: Request): Promise<User | null> {
  const audience = process.env.IAP_AUDIENCE;
  // En Cloud Run (K_SERVICE) sin IAP configurado no entra nadie.
  if (!audience) return process.env.K_SERVICE ? null : LOCAL;

  const token = req.headers.get("x-goog-iap-jwt-assertion");
  if (!token) return null;
  for (const fresh of [false, true]) {
    try {
      const ticket = await oauth.verifySignedJwtWithCertsAsync(token, await iapKeys(fresh), audience, ["https://cloud.google.com/iap"]);
      const { sub, email } = ticket.getPayload() ?? {};
      if (!sub) return null;
      return { key: createHash("sha256").update(sub).digest("hex").slice(0, 24), email: email ?? null };
    } catch (err) {
      // Google rota las llaves: se reintenta una vez con las más recientes.
      if (fresh) console.error("[iap]", err instanceof Error ? err.message.slice(0, 200) : "token inválido");
    }
  }
  return null;
}

export const unauthorized = () => Response.json({ error: "Inicia sesión con Google: recarga la página." }, { status: 401 });
