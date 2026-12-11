/**
 * Puente con la app de escritorio (Tauri, carpeta `src-tauri`).
 *
 * La misma interfaz corre en la web y dentro de la app. Aquí van las funciones
 * que en la app las hace Rust; en la web `IS_DESKTOP` es `false` y nadie las llama.
 * `@tauri-apps/api` se carga solo cuando hace falta (no pesa en la web).
 */

export const IS_DESKTOP = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Estado del motor de pistas que maneja la app (`src-tauri/src/motor.rs`). */
export interface MotorStatus {
  /** Ya está instalado (Python y librerías en su carpeta). */
  installed: boolean;
  /** Contesta en su puerto. */
  listening: boolean;
  /** Lo abrió la app (se cierra al salir). */
  ours: boolean;
  starting: boolean;
  installing: boolean;
  /** Carpeta donde vive el motor. */
  dir: string;
  /** Por qué no arrancó, con las últimas líneas de su registro. */
  error: string | null;
}

export const motorStatus = () => call<MotorStatus>('motor_status');
/** Abre el motor en segundo plano, sin ventana. */
export const motorStart = () => call<void>('motor_start');
/** Abre el instalador del motor en una ventana aparte. */
export const motorInstall = () => call<void>('motor_install');

/** Abre la pantalla del proyector; si hay segunda pantalla, va allá completa. */
export const openProjector = () => call<void>('open_projector');
export const closeProjector = () => call<void>('close_projector');

/**
 * PowerPoint idéntico (solo Windows, con PowerPoint instalado): el propio
 * PowerPoint exporta cada diapositiva como PNG (`src-tauri/src/pptx.rs`).
 */
export async function pptxToImages(file: File): Promise<Blob[]> {
  const { invoke } = await import('@tauri-apps/api/core');
  const raw = await invoke<ArrayBuffer>('pptx_to_images', new Uint8Array(await file.arrayBuffer()));
  const dv = new DataView(raw);
  const out: Blob[] = [];
  let p = 4;
  for (let i = 0, n = dv.getUint32(0, true); i < n; i++) {
    const len = dv.getUint32(p, true);
    out.push(new Blob([raw.slice(p + 4, p + 4 + len)], { type: 'image/png' }));
    p += 4 + len;
  }
  return out;
}

/** Abre un enlace externo en el navegador de la compu (`open_url` en Rust). */
export const openExternal = (url: string) => call<void>('open_url', { url });

/**
 * En la app de escritorio los enlaces a otros sitios (Ko-fi, Spotify, correo…)
 * se abren en el navegador de la compu en lugar de dentro de la ventana.
 */
export function installExternalLinks() {
  if (!IS_DESKTOP) return;
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented) return;
      const href = a.href;
      const external = /^mailto:/i.test(href) || (/^https?:/i.test(href) && new URL(href).origin !== location.origin);
      if (!external) return;
      e.preventDefault();
      void openExternal(href).catch(() => undefined);
    },
    true,
  );
}

/** Una dirección de la compu en la red local («Wi-Fi», 192.168.1.20). */
export interface LanIp {
  ip: string;
  name: string;
}

/** Servidor del 📱 control remoto sin internet (`src-tauri/src/lan.rs`). */
export interface LanInfo {
  port: number;
  /** La más probable primero. */
  ips: LanIp[];
}

/** Prende el servidor en el Wi-Fi de la compu con este código (o le cambia el código). */
export const lanStart = (code: string) => call<LanInfo>('lan_start', { code });
export const lanStop = () => call<void>('lan_stop');
/** Las direcciones de la compu ahora (por si cambió de red). */
export const lanIps = () => call<LanIp[]>('lan_ips');

/** 🛡 Firewall de Windows para el control por Wi-Fi (`src-tauri/src/firewall.rs`). */
export interface FirewallStatus {
  /** Solo Windows. */
  supported: boolean;
  /** Ya está la regla que deja pasar al celular. */
  allowed: boolean;
  /** Windows tiene una regla que bloquea la app (gana sobre «allowed»). */
  blocked: boolean;
}
export const firewallStatus = () => call<FirewallStatus>('firewall_status');
/** Pide el «Sí» de administrador de Windows; quita los bloqueos y deja pasar al celular. */
export const firewallAllow = () => call<FirewallStatus>('firewall_allow');
