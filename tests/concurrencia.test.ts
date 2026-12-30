/** Varias peticiones a la vez: no se pierden escrituras ni se rebasan topes. No llama a Google. */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { GoogleAuth } from "google-auth-library";

const DATA = await mkdtemp(path.join(tmpdir(), "kai-test-"));
const SECRET = "clave-de-prueba";
Object.assign(process.env, {
  DATA_DIR: DATA,
  STORE: "",
  GOOGLE_CLIENT_ID: "prueba",
  GOOGLE_CLOUD_PROJECT: "prueba",
  GOOGLE_CLOUD_LOCATION: "global",
  GEMINI_MODEL: "gemini-3.1-flash-lite",
  OWNER_EMAIL: "duena@example.com",
  ALLOWED_EMAILS: "*",
  GUESTS_MONTHLY_LIMIT_USD: "1",
  LOG_USAGE: "",
});
await writeFile(path.join(DATA, "session.json"), JSON.stringify({ secret: SECRET }));
after(() => rm(DATA, { recursive: true, force: true }));

let calls = 0;
globalThis.fetch = async () => {
  calls++;
  await new Promise((r) => setTimeout(r, 20));
  const text = JSON.stringify({
    heard: "", quote: "", say: [{ lang: "en", text: "Hi!" }], practice: null, tip: null,
    remember: [], weak: null, fit: "right", lessonDone: false,
  });
  return Response.json({
    candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 },
  });
};
const sdk = createRequire(import.meta.resolve("@google/genai"))("google-auth-library") as { GoogleAuth: typeof GoogleAuth };
sdk.GoogleAuth.prototype.getRequestHeaders = async () => new Headers({ authorization: "Bearer prueba" });

const chat = await import("../app/api/chat/route");
const store = await import("../lib/store");

const send = (sub: string) => {
  const data = Buffer.from(JSON.stringify({ sub, email: `${sub}@example.com`, name: null, exp: Date.now() + 600_000 })).toString("base64url");
  const cookie = `kai_session=${data}.${createHmac("sha256", SECRET).update(data).digest("base64url")}`;
  return chat.POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "start", session: { kind: "topic", id: "free" } }),
  }));
};

test("turnos simultáneos de una cuenta no pierden gasto ni mensajes", async () => {
  const res = await Promise.all(Array.from({ length: 8 }, () => send("misma")));
  assert.deepEqual(res.map((r) => r.status), Array(8).fill(200));
  const m = await store.loadKey(createHash("sha256").update("misma").digest("hex").slice(0, 24));
  assert.equal(m.usage[store.today()].calls, 8);
  assert.equal(m.turns.length, 8);
});

test("cuentas distintas a la vez no rebasan el tope de invitados", async () => {
  const month = store.today().slice(0, 7);
  // Queda margen para un solo turno antes de los dos tercios del acceso abierto.
  await writeFile(path.join(DATA, "guests-spend.json"), JSON.stringify({ [month]: 2 / 3 - 0.0001 }));
  calls = 0;
  const res = await Promise.all(Array.from({ length: 10 }, (_, i) => send(`otra-${i}`)));
  assert.equal(res.filter((r) => r.status === 200).length, 1);
  assert.equal(res.filter((r) => r.status === 429).length, 9);
  assert.equal(calls, 1);
});

test("en Cloud Run no se guarda en el disco, que se borra al reiniciar", async () => {
  process.env.K_SERVICE = "kai";
  try {
    await assert.rejects(store.saveKey("x", store.empty()), /STORE=firestore/);
  } finally {
    delete process.env.K_SERVICE;
  }
});
