import "server-only";

/** Para login, ajustes, avisos y voz: todo cabe de sobra. */
export const SMALL = 16_384;

/** Lee el cuerpo y corta en cuanto rebasa el máximo, sin acumularlo; null = demasiado grande. */
export async function readLimited(req: Request, max: number): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    if ((size += value.length) > max) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

export const tooLarge = () => Response.json({ error: "La solicitud es demasiado grande." }, { status: 413 });

export const parseJson = (raw: Buffer) => {
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    return null;
  }
};
