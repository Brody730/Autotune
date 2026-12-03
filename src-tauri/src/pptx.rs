//! PowerPoint idéntico: la app le pide al propio PowerPoint (si está instalado,
//! solo Windows) que exporte cada diapositiva como imagen. Así la prédica del
//! pastor se proyecta tal cual: fuentes, colores, fotos y acomodo.
//!
//! Entrada: los bytes del .pptx (cuerpo crudo de la llamada). Salida: un bloque
//! de bytes con [cantidad: u32] y, por cada imagen, [largo: u32][PNG…] (little
//! endian). Las diapositivas ocultas no se exportan.

use tauri::ipc::{InvokeBody, Request, Response};

#[cfg(windows)]
const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$p = $app.Presentations.Open($env:LSA_PPTX_IN, -1, 0, 0)
try {
  $w = 1920
  $h = [int](1920 * $p.PageSetup.SlideHeight / $p.PageSetup.SlideWidth)
  $n = 0
  foreach ($s in $p.Slides) {
    if ($s.SlideShowTransition.Hidden -ne -1) {
      $n++
      $s.Export((Join-Path $env:LSA_PPTX_OUT ('{0:D4}.png' -f $n)), 'PNG', $w, $h)
    }
  }
} finally {
  $p.Close()
  if ($app.Presentations.Count -eq 0) { $app.Quit() }
}
"#;

#[tauri::command]
pub async fn pptx_to_images(request: Request<'_>) -> Result<Response, String> {
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.clone(),
        _ => return Err("No llegó el archivo".into()),
    };
    tauri::async_runtime::spawn_blocking(move || convert(bytes))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
}

#[cfg(not(windows))]
fn convert(_bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    Err("La copia idéntica con PowerPoint solo está en Windows.".into())
}

#[cfg(windows)]
fn convert(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("lsa-pptx-{stamp}"));
    let out = dir.join("png");
    std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let input = dir.join("predica.pptx");
    std::fs::write(&input, &bytes).map_err(|e| e.to_string())?;

    let result = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT])
        .env("LSA_PPTX_IN", &input)
        .env("LSA_PPTX_OUT", &out)
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let packed = (|| {
        let o = result.map_err(|e| e.to_string())?;
        if !o.status.success() {
            let err = String::from_utf8_lossy(&o.stderr);
            if err.contains("80040154") || err.contains("PowerPoint.Application") {
                return Err("No está instalado PowerPoint.".to_string());
            }
            return Err(format!("PowerPoint no pudo abrir el archivo: {}", err.lines().next().unwrap_or("").trim()));
        }
        let mut files: Vec<_> = std::fs::read_dir(&out)
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("png")))
            .collect();
        files.sort();
        if files.is_empty() {
            return Err("PowerPoint no exportó ninguna diapositiva.".to_string());
        }
        let mut buf = Vec::new();
        buf.extend_from_slice(&(files.len() as u32).to_le_bytes());
        for f in files {
            let png = std::fs::read(&f).map_err(|e| e.to_string())?;
            buf.extend_from_slice(&(png.len() as u32).to_le_bytes());
            buf.extend_from_slice(&png);
        }
        Ok(buf)
    })();
    let _ = std::fs::remove_dir_all(&dir);
    packed
}
