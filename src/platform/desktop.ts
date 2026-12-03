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
