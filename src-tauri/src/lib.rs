//! Live Stage Assistant — app de escritorio (Tauri 2).
//!
//! La interfaz es la misma de la web (React, carpeta `src/`). Rust agrega lo que
//! el navegador no puede hacer bien:
//! - abrir y cerrar solo el motor de pistas (`motor.rs`), sin ventana negra ni
//!   permiso de «red local»;
//! - abrir la pantalla del proyector directo en la segunda pantalla, completa;
//! - importar un PowerPoint idéntico, exportado por el propio PowerPoint (`pptx.rs`);
//! - abrir los enlaces externos en el navegador de la compu (`open_url`);
//! - el 📱 control remoto sin internet, por el Wi-Fi de la compu (`lan.rs`; permiso del Firewall: `firewall.rs`).

mod firewall;
mod lan;
mod motor;
mod pptx;

use motor::{Motor, MotorStatus};
use tauri::{AppHandle, Manager, PhysicalPosition, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const PROJECTOR: &str = "salida";

#[tauri::command]
fn motor_status(motor: State<Motor>) -> MotorStatus {
    motor.status()
}

/// Abre el motor en segundo plano (puede tardar si tiene que ponerse al día).
#[tauri::command]
fn motor_start(app: AppHandle) {
    std::thread::spawn(move || {
        let _ = app.state::<Motor>().start(&app);
    });
}

#[tauri::command]
fn motor_install(app: AppHandle, motor: State<Motor>) -> Result<(), String> {
    motor.install(&app)
}

/// Abre la pantalla del proyector (`#/salida`). Si hay otra pantalla conectada
/// la pone allá en pantalla completa; si no, en una ventana normal.
/// `async`: en Windows crear una ventana desde un comando síncrono la deja trabada.
#[tauri::command]
async fn open_projector(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(PROJECTOR) {
        let _ = w.unminimize();
        let _ = w.show();
        return w.set_focus().map_err(|e| e.to_string());
    }
    let main = app.get_webview_window("main").ok_or("No está la ventana principal")?;

    let current = main.current_monitor().ok().flatten();
    let other = app.available_monitors().unwrap_or_default().into_iter().find(|m| match &current {
        Some(c) => m.position() != c.position(),
        None => false,
    });

    let w = WebviewWindowBuilder::new(&app, PROJECTOR, WebviewUrl::App("index.html#/salida".into()))
        .title("Proyección — Live Stage Assistant")
        .inner_size(1280.0, 720.0)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    if let Some(m) = other {
        let p = m.position();
        let _ = w.set_position(PhysicalPosition::new(p.x + 40, p.y + 40));
        let _ = w.set_fullscreen(true);
    } else {
        let _ = w.center();
    }
    w.show().map_err(|e| e.to_string())
}

/// Abre un enlace (Ko-fi, Spotify, correo…) en el navegador de la compu: la
/// ventana de la app no tiene pestañas. Solo http(s) y mailto.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
        return Err("Enlace no permitido".into());
    }
    #[cfg(windows)]
    let r = {
        use std::os::windows::process::CommandExt;
        // Sin «cmd /c start»: así los & y ? del enlace no se interpretan
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .creation_flags(0x0800_0000)
            .spawn()
    };
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn close_projector(app: AppHandle) {
    if let Some(w) = app.get_webview_window(PROJECTOR) {
        let _ = w.close();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(Motor::default())
        .manage(lan::Lan::default())
        .invoke_handler(tauri::generate_handler![
            motor_status,
            motor_start,
            motor_install,
            open_projector,
            close_projector,
            open_url,
            pptx::pptx_to_images,
            lan::lan_start,
            lan::lan_stop,
            lan::lan_ips,
            firewall::firewall_status,
            firewall::firewall_allow
        ])
        .on_window_event(|window, event| {
            // Al cerrar la ventana principal se cierra todo (también el proyector)
            if window.label() == "main" {
                if let WindowEvent::Destroyed = event {
                    window.app_handle().exit(0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar la app");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Motor>().stop();
        }
    });
}
