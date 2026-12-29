/** Cierra la sesión en este navegador. Si falla se avisa: nadie debe irse creyendo que salió. */
export async function logout() {
  const res = await fetch("/api/session", { method: "DELETE" }).catch(() => null);
  if (res?.ok) location.reload();
  else alert("No se pudo cerrar la sesión. Revisa tu conexión e intenta de nuevo.");
}
