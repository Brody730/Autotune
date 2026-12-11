//! 📱 Control remoto **sin internet**: un servidor pequeño en el Wi-Fi de la compu.
//!
//! - `GET /…` le da al celular la página de la app (la misma que va dentro del
//!   .exe), así el celular no necesita bajar nada de internet:
//!   `http://192.168.1.20:47800/#/control/CÓDIGO`.
//! - `GET /ws?role=phone&code=CÓDIGO&id=…` es un WebSocket. La ventana de la app
//!   se conecta igual, desde la misma compu (`role=pc`), y el servidor solo pasa
//!   los mensajes: lo de la compu a todos los celulares y lo de cada celular a
//!   la compu. Los mensajes son los mismos que van por Supabase
//!   (`{"event": "state" | "cmd" | "ask" | …, "payload": …}`), ver `src/remote/remote.ts`.
//!
//! Solo entra quien tenga el código, y el código cambia cada vez que se activa el
//! control remoto. La compu (`role=pc`) solo se acepta desde la propia compu.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Query, State as AxState};
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tokio::sync::{mpsc, oneshot};

/// Puertos que se prueban (el primero libre).
const PORTS: std::ops::RangeInclusive<u16> = 47800..=47809;

type Tx = mpsc::UnboundedSender<Message>;

#[derive(Default)]
struct Hub {
    code: String,
    /// La ventana de la app (id de conexión, canal).
    pc: Option<(u64, Tx)>,
    /// Celulares: id de conexión → (id del celular, canal).
    phones: HashMap<u64, (String, Tx)>,
    next: u64,
}

impl Hub {
    /// Le avisa a la compu qué celulares hay (para «● 1 celular»).
    fn presence(&self) {
        if let Some((_, tx)) = &self.pc {
            let ids: Vec<&str> = self.phones.values().map(|(id, _)| id.as_str()).collect();
            let msg = serde_json::json!({ "event": "presence", "payload": { "phones": ids } });
            let _ = tx.send(Message::Text(msg.to_string().into()));
        }
    }
}

struct Running {
    port: u16,
    hub: Arc<Mutex<Hub>>,
    stop: oneshot::Sender<()>,
}

/// Estado del servidor (lo maneja Tauri).
#[derive(Default)]
pub struct Lan(Mutex<Option<Running>>);

#[derive(Serialize, Clone)]
pub struct LanIp {
    ip: String,
    /// Nombre del adaptador («Wi-Fi», «Ethernet»…).
    name: String,
}

#[derive(Serialize, Clone)]
pub struct LanInfo {
    port: u16,
    /// Direcciones de la compu en la red local, la más probable primero.
    ips: Vec<LanIp>,
}

/// La IP con la que la compu sale hacia su router (la de la ruta por defecto).
/// No manda nada: «conectar» un socket UDP solo elige la ruta. Funciona aunque el
/// router no tenga internet; sin router (solo la zona de cobertura de la compu) no hay.
fn route_ip() -> Option<Ipv4Addr> {
    let s = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    s.connect((Ipv4Addr::new(8, 8, 8, 8), 80)).ok()?;
    match s.local_addr().ok()?.ip() {
        IpAddr::V4(v4) if !v4.is_unspecified() && !v4.is_loopback() => Some(v4),
        _ => None,
    }
}

/// IPv4 de la compu en la red local (sin la de la propia compu ni las de máquinas virtuales).
fn local_ips() -> Vec<LanIp> {
    let route = route_ip();
    let mut out: Vec<(u8, LanIp)> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() => Some((i.name.clone(), v4)),
            _ => None,
        })
        .map(|(name, v4)| {
            let o = v4.octets();
            let lower = name.to_lowercase();
            let virtual_nic = ["vethernet", "virtualbox", "vmware", "wsl", "hyper-v", "docker", "loopback", "tailscale", "zerotier", "bluetooth"]
                .iter()
                .any(|k| lower.contains(k))
                // VirtualBox «solo anfitrión» (se llama «Ethernet 2») y Tailscale/CGNAT (100.64/10)
                || (o[0] == 192 && o[1] == 168 && o[2] == 56)
                || (o[0] == 100 && (64..=127).contains(&o[1]));
            let wifi = lower.contains("wi-fi") || lower.contains("wifi") || lower.contains("wlan") || lower.contains("inalámbrica");
            // 1.º la red con la que sale al router; 2.º la zona de cobertura de la propia compu (192.168.137.1);
            // luego Wi-Fi, luego otras redes de casa/iglesia; las virtuales al final
            let rank = if route == Some(v4) && !virtual_nic {
                0
            } else if virtual_nic {
                9
            } else if o[0] == 192 && o[1] == 168 && o[2] == 137 {
                1
            } else if wifi {
                2
            } else if (o[0] == 192 && o[1] == 168) || o[0] == 10 || (o[0] == 172 && (16..=31).contains(&o[1])) {
                3
            } else {
                5
            };
            (rank, LanIp { ip: v4.to_string(), name })
        })
        .collect();
    out.sort_by_key(|(r, _)| *r);
    out.into_iter().map(|(_, ip)| ip).collect()
}

#[derive(Clone)]
struct Ctx {
    app: AppHandle,
    hub: Arc<Mutex<Hub>>,
}

/// Prende el servidor (o, si ya está, cambia el código y saca a los que tenían el anterior).
#[tauri::command]
pub async fn lan_start(app: AppHandle, lan: State<'_, Lan>, code: String) -> Result<LanInfo, String> {
    if code.len() != 6 || !code.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Código inválido".into());
    }
    {
        let guard = lan.0.lock().unwrap();
        if let Some(r) = guard.as_ref() {
            let mut hub = r.hub.lock().unwrap();
            if hub.code != code {
                hub.code = code;
                hub.phones.clear(); // al soltar sus canales se cierran sus conexiones
                hub.pc = None;
            }
            return Ok(LanInfo { port: r.port, ips: local_ips() });
        }
    }

    let mut listener = None;
    for port in PORTS {
        if let Ok(l) = tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))).await {
            listener = Some((l, port));
            break;
        }
    }
    let (listener, port) = listener.ok_or("No hay un puerto libre (47800–47809) para el control remoto sin internet.")?;

    let hub = Arc::new(Mutex::new(Hub { code, ..Default::default() }));
    let ctx = Ctx { app: app.clone(), hub: hub.clone() };
    let router = Router::new().route("/ws", get(ws_handler)).fallback(get(asset)).with_state(ctx);
    let (stop, stopped) = oneshot::channel::<()>();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router.into_make_service_with_connect_info::<SocketAddr>())
            .with_graceful_shutdown(async {
                let _ = stopped.await;
            })
            .await;
    });

    let mut guard = lan.0.lock().unwrap();
    if let Some(old) = guard.take() {
        // Otra llamada ganó la carrera: se queda la nuestra
        let _ = old.stop.send(());
    }
    *guard = Some(Running { port, hub, stop });
    Ok(LanInfo { port, ips: local_ips() })
}

/// Apaga el servidor y saca a todos.
#[tauri::command]
pub fn lan_stop(lan: State<'_, Lan>) {
    if let Some(r) = lan.0.lock().unwrap().take() {
        let mut hub = r.hub.lock().unwrap();
        hub.code.clear();
        hub.phones.clear();
        hub.pc = None;
        let _ = r.stop.send(());
    }
}

/// Las direcciones de la compu ahora (por si se cambió de red).
#[tauri::command]
pub fn lan_ips() -> Vec<LanIp> {
    local_ips()
}

/// Los archivos de la página (los mismos que usa la ventana de la app).
async fn asset(AxState(ctx): AxState<Ctx>, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    if path.split('/').any(|p| p == "..") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    match ctx.app.asset_resolver().get(path.to_string()) {
        Some(a) => {
            // index.html siempre fresco (cambia con cada versión); lo demás trae su huella en el nombre
            let cache = if path == "index.html" { "no-cache" } else { "public, max-age=86400" };
            ([(header::CONTENT_TYPE, a.mime_type.clone()), (header::CACHE_CONTROL, cache.to_string())], a.bytes).into_response()
        }
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Deserialize)]
struct WsQuery {
    role: String,
    code: String,
    #[serde(default)]
    id: String,
}

async fn ws_handler(ws: WebSocketUpgrade, ConnectInfo(addr): ConnectInfo<SocketAddr>, Query(q): Query<WsQuery>, AxState(ctx): AxState<Ctx>) -> Response {
    let is_pc = q.role == "pc";
    if is_pc && !addr.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    {
        let hub = ctx.hub.lock().unwrap();
        if hub.code.is_empty() || hub.code != q.code {
            return StatusCode::UNAUTHORIZED.into_response();
        }
    }
    let id: String = q.id.chars().filter(|c| c.is_ascii_alphanumeric()).take(32).collect();
    ws.max_message_size(8 << 20).on_upgrade(move |sock| client(sock, ctx.hub, is_pc, id))
}

async fn client(sock: WebSocket, hub: Arc<Mutex<Hub>>, is_pc: bool, id: String) {
    let (mut sink, mut stream) = sock.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
    let me = {
        let mut h = hub.lock().unwrap();
        h.next += 1;
        let me = h.next;
        if is_pc {
            h.pc = Some((me, tx));
        } else {
            h.phones.insert(me, (id, tx));
        }
        h.presence();
        me
    };

    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(m).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    while let Some(Ok(msg)) = stream.next().await {
        match msg {
            Message::Text(text) => {
                let h = hub.lock().unwrap();
                // Si a esta conexión ya la sacaron (cambió el código), no se le hace caso
                let still_here = if is_pc { h.pc.as_ref().is_some_and(|(i, _)| *i == me) } else { h.phones.contains_key(&me) };
                if !still_here {
                    break;
                }
                if is_pc {
                    for (_, tx) in h.phones.values() {
                        let _ = tx.send(Message::Text(text.clone()));
                    }
                } else if let Some((_, tx)) = &h.pc {
                    let _ = tx.send(Message::Text(text));
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    {
        let mut h = hub.lock().unwrap();
        if is_pc {
            if h.pc.as_ref().is_some_and(|(i, _)| *i == me) {
                h.pc = None;
            }
        } else {
            h.phones.remove(&me);
        }
        h.presence();
    }
    writer.abort();
}

#[cfg(test)]
mod tests {
    /// En una compu con varias redes, la primera que se ofrece no es virtual (VirtualBox, Tailscale…).
    #[test]
    fn primero_la_red_real() {
        let ips = super::local_ips();
        println!("{:?}", ips.iter().map(|i| format!("{} {}", i.name, i.ip)).collect::<Vec<_>>());
        if let Some(first) = ips.first() {
            assert!(!first.ip.starts_with("192.168.56.") && !first.ip.starts_with("100."), "primera: {}", first.ip);
        }
    }
}
