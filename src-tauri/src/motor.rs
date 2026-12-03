//! Motor de pistas (Python + Demucs) manejado por la app.
//!
//! Es el mismo motor que usa la página web, instalado en la misma carpeta
//! (`%LOCALAPPDATA%\LiveStageAssistant\motor` en Windows). La diferencia es que
//! aquí la app lo abre sola, sin ventana negra, y lo cierra al salir. Además
//! copia encima los archivos del motor que vienen con la app, así un motor
//! viejo se pone al día solo al actualizar la app.

use std::fs::{self, File};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// Puerto donde la interfaz busca el motor (`src/stems/api.ts`).
pub const PORT: u16 = 8765;

/// Orígenes de la ventana de la app: el motor solo contesta a estos y a la página web.
const ORIGINS: &str = "http://tauri.localhost,https://tauri.localhost,tauri://localhost,http://localhost:5180";

/// Archivos del motor que vienen dentro de la app.
const SCRIPTS: [&str; 3] = ["server.py", "analyze.py", "requirements.txt"];

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

#[derive(Default)]
pub struct Motor {
    child: Mutex<Option<Child>>,
    error: Mutex<Option<String>>,
    starting: AtomicBool,
    installing: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MotorStatus {
    /// Hay un Python con las librerías del motor en su carpeta.
    installed: bool,
    /// Algo contesta en el puerto del motor (lo abrió la app u otra ventana).
    listening: bool,
    /// Lo abrió esta app (y lo cerrará al salir).
    ours: bool,
    starting: bool,
    installing: bool,
    dir: String,
    /// Por qué no arrancó o se cerró, con las últimas líneas de su registro.
    error: Option<String>,
}

pub fn motor_dir() -> PathBuf {
    #[cfg(windows)]
    {
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
        base.join("LiveStageAssistant").join("motor")
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
        home.join("Library/Application Support/LiveStageAssistant/motor")
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
        home.join(".local/share/LiveStageAssistant/motor")
    }
}

fn python(dir: &Path) -> PathBuf {
    if cfg!(windows) {
        dir.join(".venv").join("Scripts").join("python.exe")
    } else {
        dir.join(".venv").join("bin").join("python")
    }
}

fn listening() -> bool {
    TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], PORT)), Duration::from_millis(250)).is_ok()
}

fn bundled_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().resource_dir().map(|d| d.join("motor")).map_err(|e| e.to_string())
}

fn log_tail(dir: &Path) -> String {
    let text = fs::read_to_string(dir.join("motor-app.log")).unwrap_or_default();
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(12)..].join("\n")
}

impl Motor {
    pub fn status(&self) -> MotorStatus {
        let dir = motor_dir();
        let mut ours = false;
        if let Some(child) = self.child.lock().unwrap().as_mut() {
            match child.try_wait() {
                Ok(None) => ours = true,
                Ok(Some(code)) => {
                    *self.error.lock().unwrap() = Some(format!("El motor se cerró ({code}).\n{}", log_tail(&dir)));
                }
                Err(e) => *self.error.lock().unwrap() = Some(e.to_string()),
            }
        }
        if !ours {
            *self.child.lock().unwrap() = None;
        }
        let listening = listening();
        MotorStatus {
            installed: python(&dir).exists(),
            listening,
            ours,
            starting: self.starting.load(Ordering::SeqCst) || (ours && !listening),
            installing: self.installing.load(Ordering::SeqCst),
            dir: dir.display().to_string(),
            error: if listening { None } else { self.error.lock().unwrap().clone() },
        }
    }

    /// Abre el motor si está instalado y no hay otro contestando ya.
    pub fn start(&self, app: &AppHandle) -> Result<(), String> {
        let dir = motor_dir();
        if !python(&dir).exists() {
            return Err("El motor de pistas no está instalado.".into());
        }
        if listening() || self.status().ours {
            return Ok(());
        }
        if self.starting.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let result = self.spawn(app, &dir);
        self.starting.store(false, Ordering::SeqCst);
        *self.error.lock().unwrap() = result.as_ref().err().cloned();
        result
    }

    fn spawn(&self, app: &AppHandle, dir: &Path) -> Result<(), String> {
        sync_scripts(app, dir)?;
        let log = File::create(dir.join("motor-app.log")).map_err(|e| e.to_string())?;
        let mut cmd = Command::new(python(dir));
        cmd.arg("server.py")
            .current_dir(dir)
            .env("LSA_STEMS_ORIGINS", ORIGINS)
            .env("LSA_STEMS_PORT", PORT.to_string())
            .env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::null())
            .stdout(log.try_clone().map_err(|e| e.to_string())?)
            .stderr(log);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let child = cmd.spawn().map_err(|e| format!("No se pudo abrir el motor: {e}"))?;
        *self.child.lock().unwrap() = Some(child);
        Ok(())
    }

    /// Cierra el motor si lo abrió la app.
    pub fn stop(&self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// Abre el instalador del motor en una ventana de consola (descarga ~3 GB).
    /// Al terminar, la app abre el motor sola.
    pub fn install(&self, app: &AppHandle) -> Result<(), String> {
        if !cfg!(windows) {
            return Err("Por ahora el instalador desde la app es solo para Windows.".into());
        }
        if self.installing.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let bundled = bundled_dir(app)?;
        let mut cmd = Command::new(bundled.join("instalar.bat"));
        cmd.env("LSA_MOTOR_DESKTOP", "1").env("LSA_MOTOR_LOCAL", &bundled);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NEW_CONSOLE);
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.installing.store(false, Ordering::SeqCst);
                return Err(format!("No se pudo abrir el instalador: {e}"));
            }
        };
        let app = app.clone();
        std::thread::spawn(move || {
            let _ = child.wait();
            let motor = app.state::<Motor>();
            motor.installing.store(false, Ordering::SeqCst);
            let _ = motor.start(&app);
        });
        Ok(())
    }
}

/// Copia los archivos del motor que trae la app sobre los instalados si son
/// distintos. Si cambiaron las librerías (`requirements.txt`), las instala antes.
fn sync_scripts(app: &AppHandle, dir: &Path) -> Result<(), String> {
    let bundled = match bundled_dir(app) {
        Ok(b) if b.join("server.py").exists() => b,
        _ => return Ok(()),
    };
    // Sin contar los saltos de línea (git puede dejarlos como CRLF o LF)
    let read = |p: PathBuf| fs::read(p).ok().map(|b| b.into_iter().filter(|&c| c != b'\r').collect::<Vec<u8>>());
    let same = |name: &str| read(bundled.join(name)) == read(dir.join(name));
    if !same("requirements.txt") {
        let uv = dir.join("bin").join(if cfg!(windows) { "uv.exe" } else { "uv" });
        if uv.exists() {
            let mut cmd = Command::new(uv);
            cmd.args(["pip", "install", "--python", ".venv", "-r"])
                .arg(bundled.join("requirements.txt"))
                .current_dir(dir)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            let ok = cmd.status().map(|s| s.success()).unwrap_or(false);
            if !ok {
                // Se queda con los archivos viejos: siguen funcionando con sus librerías
                return Ok(());
            }
        }
    }
    for name in SCRIPTS {
        if !same(name) {
            fs::copy(bundled.join(name), dir.join(name)).map_err(|e| format!("No se pudo actualizar {name}: {e}"))?;
        }
    }
    Ok(())
}
