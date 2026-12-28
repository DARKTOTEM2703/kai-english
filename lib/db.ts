import "server-only";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { GoogleAuth } from "google-auth-library";

/**
 * Documentos JSON. En la PC son archivos en .data/; en la nube, Firestore.
 * Cada documento viaja como un solo texto: una lectura o escritura por operación, para no salir de lo gratuito.
 */
export type Kind = "users" | "shared";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), ".data");
const cloud = () => {
  if (process.env.STORE === "firestore") return true;
  // El disco de Cloud Run se borra en cada reinicio.
  if (process.env.K_SERVICE) throw new Error("Falta STORE=firestore");
  return false;
};

/* ---------- Firestore (REST) ---------- */

const auth = new GoogleAuth({ scopes: "https://www.googleapis.com/auth/datastore" });
const docs = () => `projects/${process.env.GOOGLE_CLOUD_PROJECT}/databases/(default)/documents`;
const collection = (kind: Kind) => `${process.env.STORE_PREFIX ?? ""}${kind}`;

type Doc = { name: string; fields?: { json?: { stringValue?: string } } };

async function firestore(pathname: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`https://firestore.googleapis.com/v1/${docs()}/${pathname}`, {
    ...init,
    headers: { Authorization: `Bearer ${await auth.getAccessToken()}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok && res.status !== 404) throw new Error(`Firestore ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}
const parse = (d: Doc) => JSON.parse(d.fields?.json?.stringValue ?? "{}");

/* ---------- Archivos ---------- */

const fileOf = (kind: Kind, id: string) =>
  kind === "shared" ? path.join(DATA_DIR, `${id}.json`)
  : id === "local" ? path.join(DATA_DIR, "memory.json")
  : path.join(DATA_DIR, "users", `${id}.json`);

/* ---------- API ---------- */

export async function readDoc<T extends object>(kind: Kind, id: string, initial: T): Promise<T> {
  if (cloud()) {
    const res = await firestore(`${collection(kind)}/${id}`);
    return res.status === 404 ? initial : { ...initial, ...parse((await res.json()) as Doc) };
  }
  try {
    return { ...initial, ...JSON.parse(await readFile(fileOf(kind, id), "utf8")) };
  } catch (err) {
    // Solo un archivo inexistente es "memoria nueva"; si está dañado, no se pisa ni se ignora el gasto.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return initial;
    throw err;
  }
}

export async function writeDoc(kind: Kind, id: string, data: object) {
  if (cloud()) {
    const res = await firestore(`${collection(kind)}/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(data) } } }),
    });
    if (!res.ok) throw new Error(`Firestore no guardó ${kind}/${id}`);
    return;
  }
  const file = fileOf(kind, id);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

export async function listDocs<T>(kind: "users"): Promise<{ id: string; data: T }[]> {
  if (cloud()) {
    // Firestore entrega la lista por páginas: sin seguirlas, faltarían cuentas sin ningún aviso.
    const all: { id: string; data: T }[] = [];
    let token = "";
    do {
      const res = await firestore(`${collection(kind)}?pageSize=100${token && `&pageToken=${encodeURIComponent(token)}`}`);
      if (res.status === 404) break;
      const page = (await res.json()) as { documents?: Doc[]; nextPageToken?: string };
      for (const d of page.documents ?? []) all.push({ id: d.name.split("/").pop()!, data: parse(d) as T });
      token = page.nextPageToken ?? "";
    } while (token);
    return all;
  }
  const names = await readdir(path.join(DATA_DIR, "users")).catch(() => [] as string[]);
  const ids = names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
  return Promise.all(ids.map(async (id) => ({ id, data: (await readDoc(kind, id, {})) as T })));
}

// Una operación a la vez por persona (y por documento compartido): evita perder escrituras o rebasar límites.
const chains = new Map<string, Promise<unknown>>();
export function exclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {}).finally(() => chains.get(key) === tail && chains.delete(key));
  chains.set(key, tail);
  return run;
}
