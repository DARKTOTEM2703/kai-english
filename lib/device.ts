export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches;

/** Navegador incrustado en otra app (Instagram, Facebook…): suele bloquear el micrófono y el login de Google. */
export const isInApp = () => {
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|TikTok|musical_ly|LinkedInApp|; wv\)/i.test(ua)) return true;
  // En iPhone solo a los navegadores completos les aparece "Safari/"; la app instalada tampoco lo trae.
  return /iphone|ipad|ipod/i.test(ua) && !/Safari\//.test(ua) && !isInstalled();
};
export const openOutside = () =>
  `Estás en el navegador de otra app y puede bloquear a Kai. Abre esta página en ${isIOS() ? "Safari" : "Chrome"}.`;

/** Qué hacer cuando el micrófono no abre, según el error y el equipo. */
export function micHelp(error: string): string {
  if (error === "NotFoundError") return "No encontré un micrófono conectado.";
  if (error === "NotReadableError") return "Otra app está usando el micrófono. Ciérrala o termina la llamada e intenta de nuevo.";
  if (isInApp()) return openOutside();
  if (error === "NotSupportedError") return `Este navegador no da acceso al micrófono. Abre Kai en ${isIOS() ? "Safari" : "Chrome"}.`;
  if (error !== "NotAllowedError") return "No pude abrir el micrófono. Toca a Kai para intentar de nuevo.";
  if (isInstalled()) {
    return isIOS()
      ? "El micrófono está bloqueado. Cierra Kai por completo, ábrelo otra vez y elige Permitir."
      : "El micrófono está bloqueado. Abre los ajustes de la app Kai, entra a Permisos y permite el micrófono. Si no aparece ahí, permítelo en los ajustes de tu navegador.";
  }
  return "El micrófono está bloqueado. Toca el ícono junto a la dirección de la página, permite el micrófono y recarga. Si sigue igual, permítelo para tu navegador en los ajustes del equipo.";
}
