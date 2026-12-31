/** Lo que solo se ve en un navegador: entrar, salir y dar permiso al micrófono. Usa la app compilada; no sale a internet ni gasta. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright-core";

const ROOT = path.join(import.meta.dirname, "../..");
const APP = path.join(ROOT, ".next/standalone");
const SECRET = "clave-de-prueba";
const EMAIL = "ana@example.com";
const DATA = await mkdtemp(path.join(tmpdir(), "kai-web-"));

let server: ChildProcess;
let browser: Browser;
let control: CDPSession; // Una sola y siempre abierta: al cerrarla, Chrome olvida los permisos simulados.
let context: BrowserContext;
let url = "";
let log = "";
let errors: string[] = [];

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

before(async () => {
  await cp(path.join(ROOT, "public"), path.join(APP, "public"), { recursive: true });
  await cp(path.join(ROOT, ".next/static"), path.join(APP, ".next/static"), { recursive: true });
  await writeFile(path.join(DATA, "session.json"), JSON.stringify({ secret: SECRET }));
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["server.js"], {
    cwd: APP,
    env: {
      ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1", DATA_DIR: DATA, STORE: "", K_SERVICE: "",
      GOOGLE_CLIENT_ID: "prueba", GOOGLE_CLOUD_PROJECT: "prueba", OWNER_EMAIL: "duena@example.com", ALLOWED_EMAILS: "*", CLOUD_VOICE: "0",
    },
  });
  for (const out of [server.stdout, server.stderr]) out?.on("data", (d) => (log += d));
  for (let i = 0; ; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`La app no arrancó:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream", "--mute-audio"] });
  control = await browser.newBrowserCDPSession();
});
after(async () => {
  await browser?.close();
  server?.kill();
  await rm(DATA, { recursive: true, force: true });
});
afterEach(async () => {
  await context?.close();
  assert.deepEqual(errors, [], "La página tuvo errores");
});

function session() {
  const data = Buffer.from(JSON.stringify({ sub: "3", email: EMAIL, name: "Ana", exp: Date.now() + 3_600_000 })).toString("base64url");
  return `${data}.${createHmac("sha256", SECRET).update(data).digest("base64url")}`;
}

type Permission = "granted" | "denied" | "prompt";
async function setMic(page: Page, setting: Permission) {
  const tab = await context.newCDPSession(page);
  const { targetInfo } = await tab.send("Target.getTargetInfo");
  await control.send("Browser.setPermission", { permission: { name: "microphone" }, setting, origin: url, browserContextId: targetInfo.browserContextId });
}

/** native: false imita un navegador sin el botón <microphone>. */
async function open({ signedIn = true, mic = "granted" as Permission, native = true } = {}): Promise<Page> {
  errors = [];
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX", serviceWorkers: "block" });
  context.setDefaultTimeout(8000);
  if (signedIn) await context.addCookies([{ name: "kai_session", value: session(), url, httpOnly: true, sameSite: "Lax" }]);
  // Nada sale a internet, y la IA no se llama: aquí solo importa la pantalla.
  await context.route((u) => u.origin !== url && u.protocol.startsWith("http"), (r) => r.abort());
  await context.route("**/api/chat", (r) => r.fulfill({ status: 503, json: { error: "IA apagada en la prueba" } }));
  if (!native) await context.addInitScript(() => { delete (window as unknown as Record<string, unknown>).HTMLMicrophoneElement; });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await setMic(page, mic);
  await page.goto(url);
  if (signedIn) await page.getByRole("button", { name: "Platicar con Kai" }).waitFor();
  return page;
}

/** Imita cambiar de pestaña o de app: sin pantalla, Chromium nunca oculta la página. */
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
/** Guarda cada micrófono que abre la página, para saber si de verdad se apagó. */
const watchMic = (page: Page) =>
  page.evaluate(() => {
    const mics: MediaStreamTrack[] = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await real(c);
      mics.push(...stream.getTracks());
      return stream;
    };
    Object.assign(window, { mics });
  });
const micsOn = (page: Page) =>
  page.evaluate(() => (window as unknown as { mics: MediaStreamTrack[] }).mics.filter((t) => t.readyState === "live").length);
/** "Te escucho" aparece un instante antes de que el micrófono termine de abrir. */
const micOpens = (page: Page) =>
  page.waitForFunction(() => (window as unknown as { mics: MediaStreamTrack[] }).mics.filter((t) => t.readyState === "live").length === 1);
const wav = (seconds: number) => {
  const size = 16000 * seconds;
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + size, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24); head.writeUInt32LE(16000, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(size, 40);
  return Buffer.concat([head, Buffer.alloc(size)]);
};
const orbIs = (page: Page, status: string) => page.locator(`button.orb[data-status="${status}"]`).waitFor();

/** Plática que sí arranca, sin voz de Kai ni escucha automática: la prueba decide cuándo tocarlo. */
async function started(page: Page) {
  await context.unroute("**/api/chat");
  await context.route("**/api/chat", async (r) => {
    const state = await (await context.request.get(`${url}/api/state`)).json();
    await r.fulfill({ json: { state, score: null, issues: [], passed: false, lessonDone: true, xp: 0, goalMet: false, exam: null, ready: null } });
  });
  const reply = page.waitForResponse("**/api/chat");
  await page.getByRole("button", { name: "Platicar con Kai" }).click();
  await reply;
  await orbIs(page, "idle");
}
const micTitle = (page: Page) => page.getByRole("heading", { name: "Kai necesita tu micrófono" });
const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Cuenta de Ana" }).click();
  await page.getByRole("button", { name: "Perfil y ajustes" }).click();
  return page.getByRole("dialog").getByRole("button", { name: "Cerrar sesión" });
};
const hasSession = async () => (await context.cookies()).some((c) => c.name === "kai_session");

test("sin sesión solo se ve la entrada", async () => {
  const page = await open({ signedIn: false });
  await page.getByRole("heading", { name: "¡Hola! Soy Kai" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Platicar con Kai" }).count(), 0);
});

test("cerrar sesión desde los ajustes saca de la cuenta, también al recargar", async () => {
  const page = await open();
  const exit = await openSettings(page);
  await page.getByText(`Entraste como ${EMAIL}`).waitFor();
  assert.ok(await hasSession());
  await exit.click();
  await page.getByRole("heading", { name: "¡Hola! Soy Kai" }).waitFor();
  assert.equal(await hasSession(), false);
  await page.reload();
  await page.getByRole("heading", { name: "¡Hola! Soy Kai" }).waitFor();
});

test("si no hay red al cerrar sesión, lo dice y no finge que salió", async () => {
  const page = await open();
  const exit = await openSettings(page);
  await page.route("**/api/session", (r) => r.abort());
  const dialog = page.waitForEvent("dialog");
  const click = exit.click();
  const shown = await dialog;
  assert.match(shown.message(), /No se pudo cerrar la sesión/);
  await shown.accept();
  await click;
  assert.ok(await hasSession());
});

test("con permiso no se pide el micrófono, y al tocar a Kai escucha", async () => {
  const page = await open();
  await started(page);
  assert.equal(await micTitle(page).count(), 0);
  await page.locator("button.orb").click();
  await page.locator('button.orb[data-status="listening"]').waitFor();
});

test("sin permiso todavía, el inicio lo pide; al darlo, el aviso se quita", async () => {
  const page = await open({ mic: "prompt" });
  await micTitle(page).waitFor();
  await page.locator("microphone").waitFor();
  await setMic(page, "granted");
  await micTitle(page).waitFor({ state: "detached" });
});

test("bloqueado a media plática: sale el botón del navegador, solo de micrófono, y al permitirlo se sigue", async () => {
  const page = await open({ mic: "denied" });
  await started(page);
  await page.locator("button.orb").click();
  await micTitle(page).waitFor();
  await page.locator("microphone").waitFor();
  assert.equal(await page.locator("usermedia, camera").count(), 0, "Kai no debe pedir la cámara");
  await setMic(page, "granted");
  await page.getByText("Listo, ya puedo escucharte").waitFor();
  await page.locator("button.orb").click();
  await page.locator('button.orb[data-status="listening"]').waitFor();
});

test("bloqueado en un navegador sin ese botón: explica cómo permitirlo y deja reintentar", async () => {
  const page = await open({ mic: "denied", native: false });
  await page.getByText("Toca el ícono junto a la dirección de la página").waitFor();
  assert.equal(await page.locator("microphone").count(), 0);
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await micTitle(page).waitFor(); // Sigue bloqueado: la ayuda no desaparece.
  await setMic(page, "granted");
  await micTitle(page).waitFor({ state: "detached" });
});

test("al salir de Kai mientras escucha, apaga el micrófono y no manda lo grabado", async () => {
  const page = await open();
  let sent = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/chat")) sent++; });
  await watchMic(page);
  await started(page);
  await page.locator("button.orb").click();
  await orbIs(page, "listening");
  await page.waitForTimeout(1200); // El micrófono simulado suena: sí hay algo que se podría mandar.
  await micOpens(page);
  await setHidden(page, true);
  await page.getByText("Apagué el micrófono porque saliste de Kai").waitFor();
  assert.equal(await micsOn(page), 0);
  await page.waitForTimeout(2500); // Más que la pausa que da por terminado un turno.
  assert.equal(sent, 1, "solo la petición con que empezó la plática");
  await setHidden(page, false);
  await orbIs(page, "idle");
  await page.locator("button.orb").click();
  await orbIs(page, "listening");
  await micOpens(page);
});

test("si sales mientras Kai habla, no se pone a escuchar solo; si te quedas, sí", async () => {
  const page = await open();
  await context.unroute("**/api/chat");
  await context.route("**/api/voice", (r) => r.fulfill({ contentType: "audio/wav", body: wav(1) }));
  await context.route("**/api/chat", async (r) => {
    const state = await (await context.request.get(`${url}/api/state`)).json();
    state.cloudVoice = true;
    state.turns = [{ role: "assistant", text: "Hi! How are you?" }];
    await r.fulfill({ json: { state, score: null, issues: [], passed: false, lessonDone: false, xp: 0, goalMet: false, exam: null, ready: null } });
  });
  await watchMic(page);
  await page.getByRole("button", { name: "Platicar con Kai" }).click();
  await orbIs(page, "speaking");
  await setHidden(page, true);
  await page.getByText("Apagué el micrófono porque saliste de Kai").waitFor();
  await orbIs(page, "idle");
  assert.equal(await micsOn(page), 0);
  await setHidden(page, false);
  await page.getByRole("button", { name: "Repetir", exact: true }).click();
  await orbIs(page, "speaking");
  await orbIs(page, "listening");
  await micOpens(page);
});

test("si la plática no arranca, no se manda nada a la anterior y tocar a Kai la reintenta", async () => {
  const page = await open();
  const sent: { type: string }[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/chat")) sent.push(r.postDataJSON()); });
  await page.getByRole("button", { name: "Programación" }).click();
  await page.getByText("IA apagada en la prueba").waitFor();
  assert.equal(await page.getByRole("heading", { level: 1 }).innerText(), "Programación");
  await page.locator("summary").click();
  assert.equal(await page.getByLabel("Escríbele a Kai").isVisible(), false);
  await page.locator("button.orb").click();
  await page.getByText("IA apagada en la prueba").waitFor();
  assert.deepEqual(sent.map((b) => b.type), ["start", "start"]);
});

test("lo escrito no se pierde si no llega", async () => {
  const page = await open();
  await context.unroute("**/api/chat");
  await context.route("**/api/chat", async (r) => {
    if (r.request().postDataJSON().type !== "start") return r.abort();
    const state = await (await context.request.get(`${url}/api/state`)).json();
    await r.fulfill({ json: { state, score: null, issues: [], passed: false, lessonDone: false, xp: 0, goalMet: false, exam: null, ready: null } });
  });
  await page.getByRole("button", { name: "Platicar con Kai" }).click();
  await page.locator("summary").click();
  const box = page.getByLabel("Escríbele a Kai");
  await box.fill("I fixed a bug today");
  await page.getByRole("button", { name: "Enviar" }).click();
  await page.getByText("Se perdió la conexión").waitFor();
  assert.equal(await box.inputValue(), "I fixed a bug today");
});

test("sin red, el nivel no se queda cambiado y borrar la memoria avisa que no se pudo", async () => {
  const page = await open();
  const seen: string[] = [];
  page.on("dialog", (d) => { seen.push(d.message()); void d.accept(); });
  await page.route("**/api/state", (r) => r.abort());
  const level = page.getByLabel("Tu nivel de inglés");
  await level.selectOption("C1");
  await page.waitForFunction(() => document.querySelector<HTMLSelectElement>("header select")?.value === "B1");
  await openSettings(page);
  await page.getByRole("button", { name: "Borrar memoria" }).click();
  await page.waitForTimeout(500);
  assert.match(seen[0], /No se pudo guardar/);
  assert.match(seen.at(-1)!, /No se pudo borrar la memoria/);
});

test("en la lista del equipo, lo propio coincide con la meta recién cambiada", async () => {
  const page = await open();
  await context.route("**/api/team", (r) => r.fulfill({ json: [
    { name: "Ana", me: true, xp: 0, goal: 30, streak: 0 },
    { name: "Beto", me: false, xp: 0, goal: 30, streak: 0 },
  ] }));
  await page.reload();
  const list = page.getByRole("list", { name: "Su equipo hoy" });
  await list.getByText("0 de 30").first().waitFor();
  await openSettings(page);
  await page.getByLabel("Meta diaria").selectOption("15");
  await list.getByText("0 de 15").waitFor({ state: "attached" });
});
