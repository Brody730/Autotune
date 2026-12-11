//! 🛡 Firewall de Windows para el 📱 control remoto por Wi-Fi (`lan.rs`).
//!
//! La primera vez que la app abre el puerto, Windows pregunta si la deja usar la red. En redes «públicas»
//! (casi todas las de iglesias) esa ventana suele quedar como **Bloquear** y el celular ya no abre la página.
//! - `firewall_status`: ¿hay una regla que deje pasar al celular? ¿hay alguna que lo bloquee?
//! - `firewall_allow`: con el «Sí» de administrador (UAC) quita los bloqueos de **esta** app y agrega una regla
//!   que deja entrar solo a esta app, solo por TCP 47800–47809 y solo desde la red local.
//!
//! En Mac y Linux no hace nada (`supported: false`).

use serde::Serialize;

/// Nombre de la regla que agrega la app (el mismo que usa la guía si se hace a mano).
#[cfg(windows)]
const RULE: &str = "Live Stage Assistant - control remoto (Wi-Fi)";

#[derive(Serialize, Clone)]
pub struct FirewallStatus {
    /// Solo Windows.
    pub supported: bool,
    /// Ya existe nuestra regla para este .exe.
    pub allowed: bool,
    /// Hay una regla de Windows que bloquea a este .exe.
    pub blocked: bool,
}

/// Para `-EncodedCommand` (UTF-16LE en base64): así las comillas y espacios de la ruta no se rompen.
#[cfg(windows)]
fn encode(script: &str) -> String {
    use base64::Engine as _;
    let utf16: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(utf16)
}

#[cfg(windows)]
fn powershell(script: &str) -> std::io::Result<std::process::Output> {
    use std::os::windows::process::CommandExt;
    let b64 = encode(script);
    std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &b64])
        .creation_flags(0x0800_0000) // sin ventana
        .output()
}

/// Ruta del .exe entre comillas simples de PowerShell.
#[cfg(windows)]
fn exe_literal() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(format!("'{}'", exe.to_string_lossy().replace('\'', "''")))
}

#[cfg(windows)]
fn status_now() -> Result<FirewallStatus, String> {
    let exe = exe_literal()?;
    // Por nombre (rápido): nuestra regla, y las que crea la ventana de Windows («live-stage-assistant.exe»)
    let script = format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
$exe = {exe}
function Test-Exe($r) {{ @($r | Get-NetFirewallApplicationFilter | Where-Object {{ $_.Program -eq $exe }}).Count -gt 0 }}
$ok = @(Get-NetFirewallRule -DisplayName '{RULE}' | Where-Object {{ $_.Enabled -eq 'True' -and (Test-Exe $_) }}).Count -gt 0
$bad = @(Get-NetFirewallRule -DisplayName ([IO.Path]::GetFileName($exe)) | Where-Object {{ $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and (Test-Exe $_) }}).Count -gt 0
"$([int]$ok)$([int]$bad)""#
    );
    let out = powershell(&script).map_err(|e| e.to_string())?;
    let s = String::from_utf8_lossy(&out.stdout);
    let s = s.trim();
    let b = s.as_bytes();
    if b.len() != 2 {
        return Err(format!("No se pudo revisar el Firewall ({s})"));
    }
    Ok(FirewallStatus { supported: true, allowed: b[0] == b'1', blocked: b[1] == b'1' })
}

#[cfg(windows)]
fn allow_now() -> Result<(), String> {
    let exe = exe_literal()?;
    // Lo que corre como administrador (sale con 0 si todo salió bien)
    let inner = format!(
        r#"$ErrorActionPreference = 'Stop'
try {{
  $exe = {exe}
  Get-NetFirewallRule -DisplayName ([IO.Path]::GetFileName($exe)) -ErrorAction SilentlyContinue |
    Where-Object {{ $_.Action -eq 'Block' -and @($_ | Get-NetFirewallApplicationFilter | Where-Object {{ $_.Program -eq $exe }}).Count -gt 0 }} |
    Remove-NetFirewallRule
  # Solo la regla de ESTE .exe (la app instalada y la de prueba se llaman igual)
  Get-NetFirewallRule -DisplayName '{RULE}' -ErrorAction SilentlyContinue |
    Where-Object {{ @($_ | Get-NetFirewallApplicationFilter | Where-Object {{ $_.Program -eq $exe }}).Count -gt 0 }} |
    Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName '{RULE}' -Description 'Deja que el celular abra el control remoto en la misma red (puertos 47800-47809).' `
    -Direction Inbound -Action Allow -Program $exe -Protocol TCP -LocalPort '47800-47809' `
    -RemoteAddress LocalSubnet -Profile Any | Out-Null
  exit 0
}} catch {{ exit 1 }}"#
    );
    let b64 = encode(&inner);
    // Esta parte (sin permisos) pide el «Sí» de Windows y espera; 2 = no lo aceptaron
    let outer = format!(
        r#"try {{
  $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand {b64}' -ErrorAction Stop
  exit $p.ExitCode
}} catch {{ exit 2 }}"#
    );
    let out = powershell(&outer).map_err(|e| e.to_string())?;
    match out.status.code() {
        Some(0) => Ok(()),
        Some(2) => Err("No se aceptó la ventana de administrador de Windows.".into()),
        _ => Err("Windows no dejó cambiar el Firewall.".into()),
    }
}

#[tauri::command]
pub async fn firewall_status() -> Result<FirewallStatus, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(status_now).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Ok(FirewallStatus { supported: false, allowed: true, blocked: false })
    }
}

#[tauri::command]
pub async fn firewall_allow() -> Result<FirewallStatus, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| allow_now().and_then(|_| status_now()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Ok(FirewallStatus { supported: false, allowed: true, blocked: false })
    }
}

#[cfg(all(test, windows))]
mod tests {
    /// El script de PowerShell corre y contesta (con el .exe de la prueba no hay reglas: 0 y 0).
    #[test]
    fn revisa_el_firewall() {
        let s = super::status_now().expect("status");
        assert!(s.supported && !s.allowed && !s.blocked);
    }
}
