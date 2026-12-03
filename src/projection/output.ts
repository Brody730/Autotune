import { IS_DESKTOP, openProjector } from '../platform/desktop';

/**
 * Abre la pantalla del proyector (`#/salida`) en otra ventana y, si hay otra
 * pantalla conectada y el navegador lo permite (Chrome/Edge), la manda allá.
 * Devuelve un mensaje si el navegador bloqueó la ventana.
 */
export async function openOutput(): Promise<string | null> {
  if (IS_DESKTOP) {
    // En la app: ventana nativa, directo a la segunda pantalla y completa
    try {
      await openProjector();
      return null;
    } catch (e) {
      return `No se pudo abrir la pantalla del proyector: ${String(e)}`;
    }
  }
  const url = `${location.pathname}${location.search}#/salida`;
  const w = window.open(url, 'lsa-salida', 'popup,width=1280,height=720');
  if (!w) return 'El navegador bloqueó la ventana. Permite las ventanas emergentes para esta página y vuelve a intentarlo.';
  try {
    const wm = window as Window & { getScreenDetails?: () => Promise<{ screens: ScreenLike[]; currentScreen: ScreenLike }> };
    if (wm.getScreenDetails) {
      const d = await wm.getScreenDetails();
      const other = d.screens.find((s) => s !== d.currentScreen && !s.isPrimary) ?? d.screens.find((s) => s !== d.currentScreen);
      if (other) {
        w.moveTo(other.availLeft, other.availTop);
        w.resizeTo(other.availWidth, other.availHeight);
      }
    }
  } catch {
    /* sin permiso para ver las pantallas: se queda donde abrió */
  }
  w.focus();
  return null;
}

interface ScreenLike {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary?: boolean;
}
