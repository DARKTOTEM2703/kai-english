/** En Cloud Run, una variable faltante perdería datos o abriría la app: mejor no arrancar, y así sigue la versión anterior. */
export function checkConfig() {
  if (!process.env.K_SERVICE) return;
  const missing = ["GOOGLE_CLOUD_PROJECT", "GOOGLE_CLIENT_ID", "OWNER_EMAIL", "ALLOWED_EMAILS"].filter((n) => !process.env[n]?.trim());
  if (process.env.STORE !== "firestore") missing.push("STORE=firestore");
  if (!missing.length) return;
  console.error(`Configuración incompleta para Cloud Run: ${missing.join(", ")}`);
  process.exit(1);
}
