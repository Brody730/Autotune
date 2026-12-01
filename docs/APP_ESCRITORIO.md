# App de escritorio en Rust — análisis

> Estado: **solo análisis** (2026-12-01). No hay código de escritorio todavía.
> La web sigue siendo la versión principal y se publica igual que hoy en Vercel.

## Recomendación en una línea

Usar **Tauri 2**: el «motor» de la app es Rust y la interfaz es la misma de React que ya existe.
Con una sola base de código salen las dos versiones: **la web** (como hoy) y **la app para la
compu** (instalador para Windows y para Mac).

## Las opciones que se compararon

| Opción | Qué es | A favor | En contra | Veredicto |
|---|---|---|---|---|
| **Tauri 2** | Rust por dentro + la interfaz web actual dentro de la ventana del sistema (WebView2 en Windows, WebKit en Mac) | Se reutilizan las ~13,000 líneas de hoy; instalador chico (unos MB, no cientos); Rust para audio, archivos, ventanas y el motor | Dos motores de navegador distintos (Windows ≠ Mac) a probar; algunas funciones del navegador no existen dentro de la ventana (ver riesgos) | **Recomendado** |
| Rust puro (egui, iced, Slint) | Toda la interfaz se dibuja desde Rust | Lo más ligero posible | Reescribir **toda** la interfaz; se pierde la web y el celular; meses de trabajo; las pantallas de texto y letras (lo principal de la app) son más difíciles de hacer bonitas | No |
| Electron | Chrome completo empaquetado (JavaScript, no Rust) | Todo funciona igual que en Chrome | Pesado (más de 100 MB, mucha memoria); no es Rust | No |

## ¿Dónde se gana velocidad de verdad?

Ser honestos aquí importa: **la interfaz no se vuelve más rápida por estar en Rust**, porque se
sigue dibujando con el mismo motor web. La detección de nota (YIN) ya tarda ~1 ms por análisis.
Lo que sí mejora:

| Parte | Hoy (web) | En la app de escritorio | ¿Se nota? |
|---|---|---|---|
| Arranque y memoria | Una pestaña de Chrome | Ventana propia, arranca al instante | Algo |
| Audio de entrada | El navegador elige; no deja escoger canal 1/2 de una interfaz | Audio nativo (crate `cpal`: WASAPI / ASIO en Windows, CoreAudio en Mac): menos latencia y elegir el **canal** de la interfaz | **Sí**, sobre todo en Práctica (bajo) |
| Motor de pistas | Python + PyTorch (~3 GB), se instala aparte, ventana negra abierta, el navegador bloquea la conexión con la página («Acceso a la red local») | Etapa 1: el mismo motor lo abre la app sola, sin permisos de red. Etapa 3: separación en Rust con ONNX Runtime (proyectos `demucs-rs`, `stem-splitter-core`), sin Python | **Sí** |
| Proyección | Ventana aparte que hay que arrastrar al proyector | Ventanas nativas: abre directo en la segunda pantalla, en pantalla completa, y recuerda cuál es | **Sí** |
| Archivos (Biblias, multitracks, exportar) | Almacenamiento del navegador (puede borrarse, tiene límite) | Carpetas reales + SQLite; exportar directo a una carpeta | **Sí** |
| Reconocer la canción por voz | Web Speech API (solo Chrome/Edge y manda el audio a Google) | Whisper local (`whisper-rs`): sin internet y privado | Sí, pero **hay que construirlo** (ver riesgos) |

## Cómo quedaría el código

```mermaid
flowchart TB
    subgraph UI["Interfaz React (la misma para web y escritorio)"]
      SEC[Secciones: Escenario, Repertorio, Pistas…]
      PLAT["src/platform/ — ¿navegador o app?"]
      SEC --> PLAT
    end
    PLAT -->|en la web| WEB[APIs del navegador<br/>getUserMedia · IndexedDB · window.open]
    PLAT -->|en la app| RUST
    subgraph RUST["desktop/src-tauri (Rust)"]
      AUD[Audio nativo cpal + YIN]
      WIN[Ventanas: proyección en 2ª pantalla]
      FS[Archivos + SQLite]
      MOT[Motor de pistas<br/>sidecar → luego ONNX]
      UPD[Actualizaciones automáticas]
    end
```

- `src/platform/` sería una capa pequeña con funciones como `abrirProyeccion()`, `guardarArchivo()`,
  `microfono()`, `motorDePistas()`. En la web usan el navegador; en la app llaman a Rust.
- La Fase 1 (reorganización por secciones) ya deja el audio en vivo en su propio módulo
  (`src/live/`) y cada sección por separado, que es justo lo que necesita Tauri.

## Etapas propuestas (cuando se decida empezar)

1. **Envoltura** (después de la Fase 1): proyecto Tauri con la misma interfaz, instaladores de
   Windows y Mac, actualizaciones automáticas y el motor de pistas actual (Python) abierto por la
   app como *sidecar*. Ya no se necesita el permiso de «red local» ni la ventana negra.
2. **Nativo donde importa**: proyección en la segunda pantalla (junto con la Fase 3), Biblias y
   multitracks en archivos/SQLite (Fases 2 y 5) y audio nativo con elección de canal (Práctica).
3. **Sin Python**: separación con Demucs en ONNX desde Rust, análisis (tempo, acordes) en Rust y
   Whisper local para reconocer canciones y sincronizar letras (Fase 5).

## Riesgos y costos

- **Reconocimiento por voz**: dentro de la ventana de Tauri la Web Speech API probablemente **no
  está disponible** (en Mac está documentado que WebKit no la habilita para otras apps; en
  Windows no hay confirmación). Mientras no exista el reemplazo con Whisper, la app de escritorio
  reconocería canciones solo con búsqueda manual o huella de audio.
- **Firma de los instaladores**: sin certificado, Windows muestra «Windows protegió su PC» y Mac
  bloquea la app. Para Mac se necesita la cuenta de Apple Developer (pago anual) para «notarizar».
  Para Windows, un certificado de firma de código (también de pago).
- **Empaquetar Python** (etapa 1): PyTorch con PyInstaller suele necesitar ajustes para incluir
  sus DLL, y hay reportes de instaladores de Tauri que no reemplazan el *sidecar* al actualizar.
  Por eso la etapa 3 (sin Python) es la meta.
- **Dos publicaciones**: la web se publica sola; los instaladores habría que generarlos (con
  GitHub Actions se pueden armar los de Windows y Mac en cada versión).
- **Herramientas**: para compilar hace falta Rust y, en Windows, las *Build Tools* de Visual
  Studio. En este equipo todavía no está instalado Rust.

## Fuentes

- Tauri 2 — ejecutar binarios externos (*sidecar*): https://v2.tauri.app/develop/sidecar/
- Instalador NSIS que no reemplaza el *sidecar*: https://github.com/tauri-apps/tauri/issues/15134
- Tauri + FastAPI + PyInstaller: https://aiechoes.substack.com/p/building-production-ready-desktop
- Web Speech API no habilitada para otras apps con WebKit: https://bugs.webkit.org/show_bug.cgi?id=239816
- Soporte de reconocimiento de voz por navegador: https://caniuse.com/speech-recognition
- Demucs en Rust: https://github.com/nikhilunni/demucs-rs · https://docs.rs/crate/stem-splitter-core/1.2.0
- Demucs en ONNX (Mixxx, GSoC 2025): https://mixxx.org/news/2025-10-27-gsoc2025-demucs-to-onnx-dhunstack/
