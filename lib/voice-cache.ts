import "server-only";
import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "./db";

const ROOT = path.join(DATA_DIR, "voice");
/** En Cloud Run /tmp ocupa la memoria de la instancia (512 MB), así que el caché tiene tope. */
const maxBytes = () => (Number(process.env.VOICE_CACHE_MB) || 32) * 1024 * 1024;

export async function readClip(user: string, name: string): Promise<Buffer | null> {
  const file = path.join(ROOT, user, name);
  const data = await readFile(file).catch(() => null);
  // Marca el uso: al llenarse se borra lo que lleva más tiempo sin oírse.
  if (data) await utimes(file, new Date(), new Date()).catch(() => {});
  return data;
}

export async function saveClip(user: string, name: string, data: Buffer) {
  await mkdir(path.join(ROOT, user), { recursive: true });
  await writeFile(path.join(ROOT, user, name), data);
  await trim();
}

async function trim() {
  const names = (await readdir(ROOT, { recursive: true })).filter((n) => n.endsWith(".mp3"));
  const found = await Promise.all(
    names.map(async (n) => {
      const file = path.join(ROOT, n);
      const s = await stat(file).catch(() => null);
      return s && { file, size: s.size, used: s.mtimeMs };
    }),
  );
  const clips = found.filter((c) => c !== null).sort((a, b) => a.used - b.used);
  let total = clips.reduce((sum, c) => sum + c.size, 0);
  for (const c of clips) {
    if (total <= maxBytes()) break;
    await rm(c.file, { force: true });
    total -= c.size;
  }
}
