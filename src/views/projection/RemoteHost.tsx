import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { remoteAvailable, remoteUrl, startRemote, stopRemote, useRemoteHost } from '../../remote/remote';
import { Dialog } from './Dialog';

/**
 * «📱 Control remoto» en la barra de la Proyección: muestra el QR y el código
 * para manejar la proyección desde el celular. Sigue activo aunque se cambie
 * de sección, hasta que se desactive.
 */
export function RemoteButton() {
  const host = useRemoteHost();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`ctl small ${host.code ? 'active' : ''}`} onClick={() => setOpen(true)} title="Manejar la proyección desde tu celular">
        📱 Control remoto
      </button>
      {host.code ? (
        <span className="proj-remote-on">
          {host.phones ? <b>● {host.phones === 1 ? '1 celular' : `${host.phones} celulares`}</b> : 'esperando al celular'} · código <b>{host.code}</b>
        </span>
      ) : null}
      {open ? <RemoteDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function RemoteDialog({ onClose }: { onClose(): void }) {
  const host = useRemoteHost();
  const [qr, setQr] = useState<string | null>(null);
  const url = host.code ? remoteUrl(host.code) : null;

  useEffect(() => {
    if (!host.code && remoteAvailable()) startRemote();
  }, [host.code]);

  useEffect(() => {
    if (!url) return setQr(null);
    void QRCode.toDataURL(url, { margin: 1, width: 400, errorCorrectionLevel: 'M' }).then(setQr);
  }, [url]);

  return (
    <Dialog title="📱 Control remoto desde el celular" onClose={onClose}>
      {!remoteAvailable() || host.error ? (
        <p className="err-text">{host.error ?? 'El control remoto necesita internet y la nube de la app, que no está configurada en esta versión.'}</p>
      ) : null}
      {host.code && url ? (
        <>
          <div className="remote-share">
            {qr ? <img src={qr} alt={`Código QR para abrir ${url}`} /> : <div style={{ width: 200, height: 200 }} />}
            <div>
              <p>
                <b>1.</b> Escanea el QR con la cámara del celular.
              </p>
              <p>
                <b>2.</b> O abre <b>autotune-nu.vercel.app</b> en el celular → <b>Control remoto</b> y escribe el código:
              </p>
              <div className="remote-code">{host.code}</div>
              <p className="remote-link muted-text">{url}</p>
              <p>{host.connected ? host.phones ? <b>● {host.phones === 1 ? 'Un celular conectado' : `${host.phones} celulares conectados`}</b> : '○ Esperando al celular…' : 'Conectando…'}</p>
            </div>
          </div>
          <p className="muted-text">
            Desde el celular puedes pasar diapositivas, pedir <b>repetir el coro o el puente</b>, tocar y pausar la pista y poner negro o el logo. Necesita internet en la compu y en el celular
            (pueden estar en redes distintas). Quien tenga el código puede controlar la proyección: al desactivarlo, el código deja de servir.
          </p>
          <div className="proj-row">
            <button className="ctl" onClick={onClose}>
              Listo
            </button>
            <button
              className="ctl danger"
              onClick={() => {
                stopRemote();
                onClose();
              }}
            >
              Desactivar el control remoto
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
