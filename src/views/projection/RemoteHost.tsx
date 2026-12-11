import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { lanUrl, refreshLanIps, remoteAvailable, remoteUrl, startRemote, stopRemote, useRemoteHost } from '../../remote/remote';
import { firewallAllow, firewallStatus, type FirewallStatus } from '../../platform/desktop';
import { Dialog } from './Dialog';

/**
 * «📱 Control remoto» en la barra de la Proyección: muestra el QR y el código
 * para manejar la proyección desde el celular. Sigue activo aunque se cambie
 * de sección, hasta que se desactive.
 *
 * En la app de escritorio hay dos caminos: por el Wi-Fi de la compu (sin
 * internet; la página la da la propia compu) y por internet (la web publicada).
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

function useQr(url: string | null) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return setQr(null);
    let alive = true;
    void QRCode.toDataURL(url, { margin: 1, width: 400, errorCorrectionLevel: 'M' }).then((d) => alive && setQr(d));
    return () => {
      alive = false;
    };
  }, [url]);
  return qr;
}

/**
 * 🛡 En Windows, la primera vez que la app abre el puerto suele quedar bloqueada
 * (sobre todo en redes «públicas», como las de muchas iglesias). Si es así, un
 * botón lo arregla con el «Sí» de administrador.
 */
function FirewallCheck() {
  const [st, setSt] = useState<FirewallStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    firewallStatus()
      .then((s) => alive && setSt(s))
      .catch(() => alive && setSt(null));
    return () => {
      alive = false;
    };
  }, []);
  if (!st || !st.supported) return null;
  if (st.allowed && !st.blocked) {
    return (
      <p className="remote-status">
        <span>
          🛡 Firewall de Windows: <b>● permitido</b>
        </span>
      </p>
    );
  }
  const allow = async () => {
    setBusy(true);
    setErr(null);
    try {
      setSt(await firewallAllow());
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="remote-fw">
      <p>
        <b>🛡 {st.blocked ? 'El Firewall de Windows tiene bloqueada la app' : 'Puede que el Firewall de Windows no deje entrar al celular'}.</b> Toca el botón y acepta la ventana de Windows
        («¿Quieres permitir…?» → <b>Sí</b>). Solo deja entrar a esta app, por sus puertos y desde la misma red.
      </p>
      <button className="ctl small amber" disabled={busy} onClick={() => void allow()}>
        {busy ? 'Esperando el «Sí» de Windows…' : '🛡 Permitir en el Firewall'}
      </button>
      {err ? <p className="err-text">{err}</p> : null}
    </div>
  );
}

function RemoteDialog({ onClose }: { onClose(): void }) {
  const host = useRemoteHost();
  const [way, setWay] = useState<'lan' | 'cloud'>('lan');
  const [ipIdx, setIpIdx] = useState(0);

  useEffect(() => {
    if (!host.code && remoteAvailable()) startRemote();
  }, [host.code]);

  // Al abrir, volver a ver en qué red está la compu
  useEffect(() => {
    void refreshLanIps();
  }, []);

  const lan = host.lan;
  const ip = lan?.ips[Math.min(ipIdx, lan.ips.length - 1)];
  const showLan = way === 'lan' && !!lan;
  const url = !host.code ? null : showLan ? (ip ? lanUrl(ip.ip, lan!.port, host.code) : null) : remoteUrl(host.code);
  const qr = useQr(url);

  const status = (
    <p className="remote-status">
      {lan ? <span>📶 Wi-Fi: {lan.ok ? <b>● listo</b> : '○ preparando…'}</span> : null}
      <span>
        🌐 Internet:{' '}
        {host.cloud === 'ok' ? <b>● conectado</b> : host.cloud === 'connecting' ? '○ conectando…' : host.cloud === 'error' ? '○ sin internet (se reconecta solo)' : '— no disponible'}
      </span>
      <span>{host.phones ? <b>📱 {host.phones === 1 ? '1 celular conectado' : `${host.phones} celulares conectados`}</b> : '📱 Esperando al celular…'}</span>
    </p>
  );

  return (
    <Dialog title="📱 Control remoto desde el celular" onClose={onClose}>
      {!remoteAvailable() || host.error ? (
        <p className="err-text">{host.error ?? 'El control remoto necesita internet y la nube de la app, que no está configurada en esta versión.'}</p>
      ) : null}
      {lan || host.lanError ? (
        <div className="remote-ways" role="tablist">
          <button role="tab" aria-selected={way === 'lan'} className={`ctl small ${way === 'lan' ? 'active' : ''}`} onClick={() => setWay('lan')}>
            📶 Mismo Wi-Fi (sin internet)
          </button>
          <button role="tab" aria-selected={way === 'cloud'} className={`ctl small ${way === 'cloud' ? 'active' : ''}`} onClick={() => setWay('cloud')}>
            🌐 Por internet
          </button>
        </div>
      ) : null}
      {way === 'lan' && host.lanError ? <p className="err-text">No se pudo preparar el control por Wi-Fi: {host.lanError}</p> : null}

      {host.code ? (
        <>
          {showLan && !lan!.ips.length ? (
            <div className="remote-share">
              <div>
                <p>
                  <b>La compu no está conectada a ninguna red.</b> Conéctala a un Wi-Fi (no necesita tener internet) o prende su zona de cobertura: Windows → Configuración → Red e
                  Internet → <b>Zona con cobertura inalámbrica móvil</b>, y conecta el celular a esa red.
                </p>
                <button className="ctl small" onClick={() => void refreshLanIps()}>
                  ↻ Buscar de nuevo
                </button>
              </div>
            </div>
          ) : (
            <div className="remote-share">
              {qr ? <img src={qr} alt={url ? `Código QR para abrir ${url}` : ''} /> : <div style={{ width: 200, height: 200 }} />}
              <div>
                {showLan ? (
                  <>
                    <p>
                      <b>1.</b> Conecta el celular al <b>mismo Wi-Fi</b> que la compu{ip ? ` (${ip.name})` : ''}. No hace falta que tenga internet.
                    </p>
                    <p>
                      <b>2.</b> Escanea el QR con la cámara del celular, o escribe en su navegador:
                    </p>
                    <div className="remote-code small">{url?.replace('http://', '').replace(/\/#.*/, '')}</div>
                    <p className="muted-text">y luego el código <b>{host.code}</b>.</p>
                    {lan!.ips.length > 1 ? (
                      <label className="remote-ip">
                        Red:{' '}
                        <select value={Math.min(ipIdx, lan!.ips.length - 1)} onChange={(e) => setIpIdx(Number(e.target.value))}>
                          {lan!.ips.map((x, i) => (
                            <option key={x.ip} value={i}>
                              {x.name} · {x.ip}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p>
                      <b>1.</b> Escanea el QR con la cámara del celular.
                    </p>
                    <p>
                      <b>2.</b> O abre <b>autotune-nu.vercel.app</b> en el celular → <b>Control remoto</b> y escribe el código:
                    </p>
                    <div className="remote-code">{host.code}</div>
                    <p className="remote-link muted-text">{url}</p>
                  </>
                )}
                {status}
              </div>
            </div>
          )}
          {showLan ? <FirewallCheck /> : null}
          {showLan ? (
            <p className="muted-text">
              Por el Wi-Fi funciona <b>aunque se caiga el internet</b>: la página del control la da la propia compu. Si el celular no la abre: revisa que estén en la misma red (las redes de
              «invitados» a veces no dejan que los aparatos se vean entre sí) y que el Firewall de Windows deje pasar a la app.
              {lan!.ips.length ? (
                <>
                  {' '}
                  <button className="ctl small" onClick={() => void refreshLanIps()}>
                    ↻ Buscar la red de nuevo
                  </button>
                </>
              ) : null}
            </p>
          ) : (
            <p className="muted-text">
              Desde el celular puedes pasar diapositivas, verlas en miniatura, agregar un pasaje, una canción o un aviso, pedir <b>repetir el coro o el puente</b>, tocar y pausar la pista y
              poner negro o el logo. Necesita internet en la compu y en el celular (pueden estar en redes distintas).
            </p>
          )}
          <p className="muted-text">Quien tenga el código puede controlar la proyección: al desactivarlo, el código deja de servir.</p>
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
