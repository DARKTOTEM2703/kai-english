/** Dos promesas de la plataforma: nadie ve la memoria de otra persona y nadie rebasa su tope. No llama a Google. */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

const DATA = await mkdtemp(path.join(tmpdir(), "kai-test-"));
const SECRET = "clave-de-prueba";
Object.assign(process.env, {
  DATA_DIR: DATA,
  STORE: "",
  GOOGLE_CLIENT_ID: "prueba",
  GOOGLE_CLOUD_PROJECT: "prueba",
  GEMINI_MODEL: "gemini-3.1-flash-lite",
  OWNER_EMAIL: "duena@example.com",
  ALLOWED_EMAILS: "duena@example.com,equipo@example.com,*",
  DAILY_LIMIT_USD: "0.10",
  MONTHLY_LIMIT_USD: "1",
  GUESTS_MONTHLY_LIMIT_USD: "1",
  OPEN_MONTHLY_LIMIT_USD: "0.20",
  CLOUD_VOICE: "1",
  VOICE_MONTHLY_CHARS: "900",
  OPEN_VOICE_MONTHLY_CHARS: "100",
});

const state = await import("../app/api/state/route");
const chat = await import("../app/api/chat/route");
const team = await import("../app/api/team/route");
const admin = await import("../app/api/admin/route");
const push = await import("../app/api/push/route");
const store = await import("../lib/store");
const clips = await import("../lib/voice-cache");

type Person = { sub: string; email: string };
const owner: Person = { sub: "1", email: "duena@example.com" };
const mate: Person = { sub: "2", email: "equipo@example.com" };
const ana: Person = { sub: "3", email: "ana@example.com" };
const beto: Person = { sub: "4", email: "beto@example.com" };

const keyOf = (p: Person) => createHash("sha256").update(p.sub).digest("hex").slice(0, 24);
const user = (p: Person) => ({ key: keyOf(p), name: null, email: p.email, owner: p === owner });
const sign = (data: string, secret = SECRET) => createHmac("sha256", secret).update(data).digest("base64url");
const EXP = Date.now() + 600_000; // Fija: la firma debe corresponder a los mismos datos.
const payload = (p: Person) => Buffer.from(JSON.stringify({ ...p, name: null, exp: EXP })).toString("base64url");
const session = (p: Person) => `${payload(p)}.${sign(payload(p))}`;

const call = (cookie: string | null, method = "GET", body?: object) =>
  new Request("http://localhost/api", {
    method,
    headers: { ...(cookie && { cookie: `kai_session=${cookie}` }), "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
const read = async (p: Person) => (await state.GET(call(session(p)))).json();
const seed = async (p: Person, change: object) => store.save(user(p), { ...(await store.load(user(p))), ...change });
const start = (p: Person) => chat.POST(call(session(p), "POST", { type: "start", session: { kind: "topic", id: "free" } }));
const month = store.today().slice(0, 7);

beforeEach(async () => {
  await rm(DATA, { recursive: true, force: true });
  await store.save(user(ana), store.empty());
  await writeFile(path.join(DATA, "session.json"), JSON.stringify({ secret: SECRET }));
});
after(() => rm(DATA, { recursive: true, force: true }));

test("cada sesión lee solo su memoria", async () => {
  await seed(ana, { facts: ["Tiene una gata"], turns: [{ role: "user", text: "My cat is Luna" }] });
  await seed(beto, { facts: ["Toca la batería"] });
  assert.deepEqual((await read(ana)).facts, ["Tiene una gata"]);
  const other = await read(beto);
  assert.deepEqual(other.facts, ["Toca la batería"]);
  assert.deepEqual(other.turns, []);
});

test("sin sesión, con firma ajena o con datos cambiados no se entra", async () => {
  const forged = `${payload(ana)}.${sign(payload(ana), "otra-clave")}`;
  const swapped = `${payload(ana)}.${sign(payload(beto))}`;
  for (const cookie of [null, forged, swapped]) assert.equal((await state.GET(call(cookie))).status, 401);
});

test("cambiar o borrar lo propio no toca lo de otra persona", async () => {
  await seed(ana, { facts: ["Tiene una gata"], level: "B1" });
  await seed(beto, { facts: ["Toca la batería"] });
  await clips.saveClip(keyOf(ana), "a.mp3", Buffer.from("ana"));
  await clips.saveClip(keyOf(beto), "a.mp3", Buffer.from("beto"));
  await state.PATCH(call(session(beto), "PATCH", { level: "A1", key: keyOf(ana), email: ana.email }));
  await state.DELETE(call(session(beto), "DELETE"));
  const kept = await read(ana);
  assert.equal(kept.level, "B1");
  assert.deepEqual(kept.facts, ["Tiene una gata"]);
  assert.deepEqual((await read(beto)).facts, []);
  assert.equal(String(await clips.readClip(keyOf(ana), "a.mp3")), "ana");
  assert.equal(await clips.readClip(keyOf(beto), "a.mp3"), null);
});

test("borrar la memoria no reinicia el gasto", async () => {
  await seed(ana, { usage: { [store.today()]: { usd: 0.1, calls: 50 } } });
  await state.DELETE(call(session(ana), "DELETE"));
  assert.equal((await start(ana)).status, 429);
});

test("el equipo no incluye a desconocidos y el panel es solo de la cuenta dueña", async () => {
  await seed(mate, { xp: { [store.today()]: 10 } });
  await seed(ana, { xp: { [store.today()]: 10 } });
  assert.equal((await store.team(user(mate))).length, 1);
  assert.deepEqual(await store.team(user(ana)), []);
  assert.equal((await team.GET(call(null))).status, 401);
  assert.notEqual((await admin.GET(call(session(ana)))).status, 200);
  assert.equal((await admin.GET(call(session(owner)))).status, 200);
});

test("al llegar al tope del día o del mes no se llama a la IA", async () => {
  await seed(ana, { usage: { [store.today()]: { usd: 0.1, calls: 50 } } });
  assert.equal((await start(ana)).status, 429);
  // Mismo gasto del mes: a quien entró por acceso abierto ya no le alcanza; a la lista sí.
  const spent = { ...store.empty(), usage: { [`${month}-00`]: { usd: 0.2, calls: 100 } } };
  assert.equal(store.spending({ ...spent, email: ana.email }).turnsLeft, 0);
  assert.ok(store.spending({ ...spent, email: mate.email }).turnsLeft > 0);
});

test("el tope de invitados frena a todos menos a la cuenta dueña", async () => {
  await Promise.all([ana, beto].map(async (p) => {
    const m = await store.load(user(p));
    await store.charge(user(p), m, structuredClone(m), 0.35);
  }));
  const total = JSON.parse(await readFile(path.join(DATA, "guests-spend.json"), "utf8"))[month];
  assert.ok(Math.abs(total - 0.7) < 1e-9);
  assert.equal(await store.guestsOver(user(ana)), true); // Pasó de dos tercios.
  assert.equal(await store.guestsOver(user(mate)), false);
  assert.equal(await store.guestsOver(user(owner)), false);
  assert.equal((await start({ sub: "5", email: "nuevo@example.com" })).status, 429);
});

test("una cuenta desconocida no puede acabarse la voz de los demás", async () => {
  // Diez a la vez: la cuota se aparta en orden y solo pasan las que caben.
  const tries = await Promise.all(Array.from({ length: 10 }, () => store.reserveVoice(user(ana), 30)));
  assert.equal(tries.filter(Boolean).length, 3);
  assert.equal(await store.reserveVoice(user(beto), 30), true);
  assert.equal(await store.reserveVoice(user(mate), 101), false); // La lista tiene el mismo tope por persona.
  assert.equal(await store.reserveVoice(user(mate), 100), true);
  assert.equal(await store.reserveVoice(user(mate), 1), false);
  // Se llena el cupo de invitados (600): van 220.
  for (const sub of ["10", "11", "12", "13"]) await store.reserveVoice(user({ sub, email: `${sub}@example.com` }), sub === "13" ? 80 : 100);
  assert.equal(await store.reserveVoice(user({ sub: "14", email: "14@example.com" }), 1), false);
  assert.equal(await store.reserveVoice(user(owner), 300), true); // Su reserva sigue intacta.
  assert.equal(await store.reserveVoice(user(owner), 100), false);
});

test("las cuentas de voz de meses pasados se limpian y los totales se quedan", async () => {
  const file = path.join(DATA, "voice-usage.json");
  await writeFile(file, JSON.stringify({ "2020-01": 500, "2020-01/abc": 80 }));
  await store.reserveVoice(user(ana), 40);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { "2020-01": 500, [month]: 40, [`${month}/${keyOf(ana)}`]: 40 });
});

test("la sesión dura 7 días: no valen las vencidas ni las de cuando duraban 30", async () => {
  const day = 86_400_000;
  const status = async (exp: number) => {
    const data = Buffer.from(JSON.stringify({ ...ana, name: null, exp })).toString("base64url");
    return (await state.GET(call(`${data}.${sign(data)}`))).status;
  };
  assert.equal(await status(Date.now() + 6 * day), 200);
  assert.equal(await status(Date.now() - 1000), 401);
  assert.equal(await status(Date.now() + 20 * day), 401);
});

test("el alta de avisos tiene límite por minuto", async () => {
  const tries = [];
  for (let i = 0; i < 6; i++) tries.push((await push.POST(call(session(beto), "POST", {}))).status);
  assert.deepEqual(tries, [400, 400, 400, 400, 400, 429]);
});
