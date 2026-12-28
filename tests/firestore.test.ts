/** Con más de una página de cuentas nadie debe quedar fuera del equipo, del panel ni de los recordatorios. Firestore es simulado. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GoogleAuth, OAuth2Client } from "google-auth-library";

Object.assign(process.env, {
  STORE: "firestore",
  GOOGLE_CLOUD_PROJECT: "prueba",
  OWNER_EMAIL: "duena@example.com",
  ALLOWED_EMAILS: "duena@example.com,equipo@example.com,*",
  SCHEDULER_ACCOUNT: "cron@example.com",
});

const db = await import("../lib/db");
const store = await import("../lib/store");
const remind = await import("../app/api/remind/route");

const TOTAL = 250;
const LAST = `u${TOTAL - 1}`;
const docs = new Map<string, object>();
let pages: string[] = [];

/** Responde como Firestore: el token trae símbolos que deben ir codificados y solo aparece si quedan cuentas. */
async function firestore(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(String(input));
  const [kind, id] = url.pathname.split("/documents/")[1].split("/");
  const doc = ([name, data]: [string, object]) => ({ name: `x/${name}`, fields: { json: { stringValue: JSON.stringify(data) } } });
  if (init?.method === "PATCH") {
    docs.set(`${kind}/${id}`, JSON.parse(JSON.parse(String(init.body)).fields.json.stringValue));
    return Response.json({});
  }
  if (id) {
    const data = docs.get(`${kind}/${id}`);
    return data ? Response.json(doc([`${kind}/${id}`, data])) : new Response("{}", { status: 404 });
  }
  const token = url.searchParams.get("pageToken") ?? "";
  pages.push(token);
  const from = token ? Number(token.replace("a+b/=&", "")) : 0;
  const size = Number(url.searchParams.get("pageSize"));
  const list = [...docs].filter(([name]) => name.startsWith(`${kind}/`));
  const more = from + size < list.length;
  return Response.json({ documents: list.slice(from, from + size).map(doc), ...(more && { nextPageToken: `a+b/=&${from + size}` }) });
}

beforeEach(() => {
  pages = [];
  docs.clear();
  for (let i = 0; i < TOTAL; i++) docs.set(`users/u${i}`, { email: `persona${i}@example.com`, nick: `P${i}` });
  mock.method(globalThis, "fetch", firestore);
  mock.method(GoogleAuth.prototype, "getAccessToken", async () => "prueba");
});
afterEach(() => mock.restoreAll());

test("la lista trae todas las cuentas, una vez cada una", async () => {
  const ids = (await db.listDocs("users")).map((d) => d.id);
  assert.equal(ids.length, TOTAL);
  assert.equal(new Set(ids).size, TOTAL);
  assert.equal(pages.length, 3);
});

test("sin cuentas, o con una página exacta, no pide de más", async () => {
  docs.clear();
  assert.deepEqual(await db.listDocs("users"), []);
  for (let i = 0; i < 100; i++) docs.set(`users/u${i}`, {});
  assert.equal((await db.listDocs("users")).length, 100);
  assert.equal(pages.length, 2);
});

test("el equipo y el panel incluyen a quien está en la última página", async () => {
  docs.set(`users/${LAST}`, { email: "equipo@example.com", nick: "Equipo" });
  const owner = { key: "u0", name: null, email: "duena@example.com", owner: true };
  assert.deepEqual((await store.team(owner)).map((t) => t.name), ["Equipo"]);
  assert.equal((await store.adminReport(owner)).people.length, TOTAL);
});

test("el recordatorio también revisa la última página", async () => {
  // Llaves inválidas: el envío falla antes de salir a internet.
  const dead = { endpoint: "https://localhost:1/x", keys: { p256dh: "x", auth: "x" } };
  docs.set(`users/${LAST}`, { email: "equipo@example.com", push: [dead], remindHour: new Date().getHours() });
  mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({ getPayload: () => ({ email: "cron@example.com", email_verified: true }) }));
  const errors = mock.method(console, "error", () => {});
  const res = await remind.POST(new Request("http://localhost/api/remind", { method: "POST", headers: { authorization: "Bearer x" } }));
  assert.equal(res.status, 200);
  // Intentó avisarle: el fallo queda anotado.
  assert.equal(errors.mock.calls.filter((c) => c.arguments[0] === "[push]").length, 1);
});
