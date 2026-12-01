import { Notation } from '../audio/music';
import { useLiveStatus } from './LiveProvider';

/** Selector del micrófono o la interfaz de audio (Escenario y Práctica). */
export function MicSelect() {
  const { devices, deviceId, setDeviceId, deviceLabel } = useLiveStatus();
  return (
    <select className="ctl device" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} title={deviceLabel || 'Micrófono'} aria-label="Micrófono o interfaz de audio">
      <option value="">🎤 Predeterminado</option>
      {devices
        .filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `Micrófono ${i + 1}`}
          </option>
        ))}
    </select>
  );
}

/** Do‑Re‑Mi / C‑D‑E para toda la app. */
export function NotationToggle() {
  const { notation, setNotation } = useLiveStatus();
  return (
    <div className="seg" role="group" aria-label="Notación">
      {(['latin', 'english'] as Notation[]).map((n) => (
        <button key={n} className={notation === n ? 'on' : ''} onClick={() => setNotation(n)} title={n === 'latin' ? 'Do Re Mi' : 'C D E'}>
          {n === 'latin' ? 'Do' : 'C'}
        </button>
      ))}
    </div>
  );
}
