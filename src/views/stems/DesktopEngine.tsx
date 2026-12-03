import { useEffect, useState } from 'react';
import { MotorStatus, motorInstall, motorStart, motorStatus } from '../../platform/desktop';

const MAC = /Macintosh|Mac OS X/i.test(navigator.userAgent);
const LINUX = !MAC && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
/** En Mac el motor se instala desde la Terminal con el instalador de la página. */
const MAC_CMD = 'curl -fsSL https://autotune-nu.vercel.app/motor/instalar-mac.sh | bash';

/**
 * En la app de escritorio el motor de pistas lo abre la propia app (sin ventana
 * negra ni permisos del navegador). Esta tarjeta solo aparece mientras el motor
 * no contesta: para instalarlo, mientras abre o si algo falló.
 */
export function DesktopEngine() {
  const [st, setSt] = useState<MotorStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const check = () =>
      void motorStatus()
        .then((s) => alive && setSt(s))
        .catch((e) => alive && setMsg(String(e)));
    check();
    const id = window.setInterval(check, 2000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  if (!st) return msg ? <p className="muted-text">⚠ {msg}</p> : null;

  if (st.installing) {
    return (
      <div className="acard engine-off">
        <h3>⏳ Instalando el Motor de pistas…</h3>
        <p className="muted-text">
          Sigue el avance en la ventana que se abrió. Descarga unos 3 GB y tarda entre 10 y 20 minutos. Al terminar, la app abre el motor sola y esta pantalla se conecta.
        </p>
      </div>
    );
  }

  if (!st.installed && LINUX) {
    return (
      <div className="acard engine-off">
        <h3>El Motor de pistas todavía no está para Linux</h3>
        <p className="muted-text">
          Separar canciones funciona por ahora en Windows y Mac. Aquí sí puedes importar un multitrack propio (abajo) y usar las pistas ya guardadas, la letra con karaoke y la proyección con su pista.
        </p>
      </div>
    );
  }

  if (!st.installed && MAC) {
    return (
      <div className="acard engine-off">
        <h3>Para separar canciones necesitas el Motor de pistas</h3>
        <ol className="engine-steps">
          <li>
            Abre la app <b>Terminal</b> (⌘ + Espacio, escribe «Terminal» y pulsa Enter).
          </li>
          <li>
            Pega este comando y pulsa Enter (descarga unos 2 GB, tarda 10–20 minutos):
            <div className="mac-cmd">
              <code>{MAC_CMD}</code>
              <button className="ctl" onClick={() => void navigator.clipboard.writeText(MAC_CMD)}>
                📋 Copiar
              </button>
            </div>
          </li>
          <li>Cuando diga LISTO, cierra la ventana del motor que se abre: esta app abre el suyo sola, sin ventana.</li>
        </ol>
      </div>
    );
  }

  if (!st.installed) {
    return (
      <div className="acard engine-off">
        <h3>Para separar canciones necesitas el Motor de pistas</h3>
        <p className="muted-text">
          Separar los instrumentos de una canción es un trabajo pesado que se hace en tu computadora. Se instala una sola vez; después la app lo abre y lo cierra sola. Tu música no sale de tu PC.
        </p>
        <button
          className="cta"
          onClick={() => {
            setMsg(null);
            void motorInstall().catch((e) => setMsg(String(e)));
          }}
        >
          ⬇ Instalar el Motor de pistas
        </button>
        <p className="muted-text">
          Descarga unos 3 GB y ocupa unos 6 GB. Con tarjeta de video NVIDIA cada canción tarda 1–2 minutos; sin ella, varios minutos. Se instala en <code>{st.dir}</code>.
        </p>
        {msg ? <p className="muted-text">⚠ {msg}</p> : null}
        <p className="muted-text">Las pistas que ya guardaste en esta computadora se pueden practicar sin el motor.</p>
      </div>
    );
  }

  const retry = () => {
    setMsg(null);
    void motorStart().catch((e) => setMsg(String(e)));
  };

  if (st.error) {
    return (
      <div className="acard engine-off">
        <h3>⚠ El Motor de pistas no pudo abrir</h3>
        <button className="cta" onClick={retry}>
          ↻ Intentar de nuevo
        </button>
        <details>
          <summary>Ver el detalle</summary>
          <pre className="muted-text" style={{ whiteSpace: 'pre-wrap' }}>
            {st.error}
          </pre>
        </details>
        {msg ? <p className="muted-text">⚠ {msg}</p> : null}
      </div>
    );
  }

  if (st.listening && !st.ours) {
    // Algo contesta en el puerto pero la página no se pudo conectar: casi siempre es el
    // motor abierto desde el acceso directo del escritorio con una versión vieja.
    return (
      <div className="acard engine-off">
        <h3>Cierra la ventana negra del Motor de pistas</h3>
        <p className="muted-text">
          Hay un motor abierto desde el acceso directo del escritorio. En la app no hace falta: ciérralo y la app abre el suyo sola.
        </p>
        <button className="cta" onClick={retry}>
          ↻ Ya lo cerré
        </button>
      </div>
    );
  }

  return (
    <div className="suggest">
      <span>⏳ Abriendo el Motor de pistas… la primera vez puede tardar un minuto.</span>
    </div>
  );
}
