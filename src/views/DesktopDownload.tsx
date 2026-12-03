/**
 * Botones para bajar la app de escritorio (Windows, Mac, Linux). Apuntan a la
 * última versión publicada en GitHub (mismos nombres fijos que el README).
 */
const BASE = 'https://github.com/Brody730/Autotune/releases/latest/download/';

export const DOWNLOADS = [
  { os: 'win', icon: '🪟', label: 'Windows', file: 'LiveStageAssistant-Windows-x64.exe' },
  { os: 'mac', icon: '🍎', label: 'Mac', file: 'LiveStageAssistant-macOS.dmg' },
  { os: 'linux', icon: '🐧', label: 'Linux', file: 'LiveStageAssistant-Linux-x86_64.AppImage' },
] as const;

/** Sistema de esta computadora (null en celulares y tablets: ahí no hay app de escritorio). */
export function thisOs(): 'win' | 'mac' | 'linux' | null {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return null;
  if (/Windows/i.test(ua)) return 'win';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'mac';
  if (/Linux|X11/i.test(ua)) return 'linux';
  return null;
}

export function DesktopDownload({ compact = false }: { compact?: boolean }) {
  const mine = thisOs();
  const sorted = [...DOWNLOADS].sort((a, b) => Number(b.os === mine) - Number(a.os === mine));
  return (
    <div className={`dl-desktop ${compact ? 'compact' : ''}`}>
      {sorted.map((d) => (
        <a key={d.os} className={d.os === mine ? 'cta' : 'ctl'} href={BASE + d.file} rel="noreferrer">
          {d.os === mine ? `⬇ Descargar para ${d.label}` : `${d.icon} ${d.label}`}
        </a>
      ))}
    </div>
  );
}
