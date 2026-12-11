# App de escritorio en Rust (Tauri 2)

> Estado: **Etapa 1 en construcción** (2026-12-02): el proyecto está en `src-tauri/` y arma el
> programa de Windows. El análisis original (2026-12-01) sigue abajo.
> La web sigue siendo la versión principal y se publica igual que hoy en Vercel.

## Etapa 1 — cómo está hecha

| Qué | Dónde | Cómo |
|---|---|---|
| Ventana con la misma interfaz | `src-tauri/tauri.conf.json` | Compila la página con `npm run build:desktop` (`vite --mode desktop` → `dist-desktop/`, **sin** service worker) |
| Motor de pistas automático | `src-tauri/src/motor.rs` | Al entrar a 🎚 Pistas la app abre `python server.py` **sin ventana**; lo cierra al salir. Usa la misma carpeta que la web (`%LOCALAPPDATA%LiveStageAssistantmotor`) |
| Motor siempre al día | `motor.rs` → `sync_scripts` | La app trae `server.py`, `analyze.py` y `requirements.txt`; si los instalados son distintos los reemplaza (y si cambió `requirements.txt`, instala antes con `uv`) |
| Instalar el motor desde la app | botón en 🎚 Pistas → `motor_install` | Abre el mismo `instalador-web.bat` con `LSA_MOTOR_DESKTOP=1` y `LSA_MOTOR_LOCAL`: copia los archivos de la app, no crea acceso directo y al terminar la app abre el motor |
| Proyector en la 2.ª pantalla | `src-tauri/src/lib.rs` → `open_projector` | Ventana nativa `salida` con `#/salida`; si hay otra pantalla, se pone allá en **pantalla completa**. F alterna, Esc la quita. Al cerrar la ventana principal se cierra todo |
| 📱 Control remoto sin internet | `src-tauri/src/lan.rs` | Al activar el control remoto, un servidor (axum) en el Wi-Fi de la compu (puerto 47800–47809) le da al celular la página (los archivos del .exe) y pasa los mensajes por WebSocket (`/ws`). Solo con el código; la ventana de la app entra como `pc` solo desde la propia compu. Al desactivarlo se apaga |
| 🛡 Firewall para el control por Wi-Fi | `src-tauri/src/firewall.rs` | Revisa si Windows bloquea la app; el botón «Permitir en el Firewall» (UAC) quita los bloqueos y deja entrar solo TCP 47800–47809 desde la red local |
| Puente con la interfaz | `src/platform/desktop.ts` | `IS_DESKTOP` y funciones que llaman a Rust; en la web no se usan |

- El motor acepta el origen de la app (`tauri.localhost` / `tauri://localhost`): `stem-server/server.py`.
- Ya **no** hace falta el permiso «Acceso a la red local» ni la ventana negra.
- Instalador: **NSIS**, por usuario (sin permisos de administrador), en español.

### Cómo se compila

Requisitos (una vez): Rust (`winget install Rustlang.Rustup`), las *Build Tools* de Visual Studio con
«Desarrollo de escritorio con C++» y WebView2 (ya viene en Windows 11).

```
npm install
npm run desktop          # abre la app en modo desarrollo (vite en el puerto 5180)
npm run desktop:build    # arma el instalador en src-tauri/target/release/bundle/nsis/
```

### Verificado (2026-12-02, en esta PC: Windows 11, dos pantallas, RTX 3050)
- `cargo build` y `npm run desktop:build` pasan; el instalador NSIS pesa **2.9 MB**.
- Al entrar a 🎚 Pistas la app abrió el motor sin ventana, lo **actualizó de 1.0.0 a 1.1.0** (copió `server.py`/`analyze.py`; `requirements.txt` solo cambiaba en saltos de línea y no reinstaló) y la página se conectó desde `tauri.localhost` («● Motor de pistas conectado · GPU»).
- «🖥 Abrir pantalla del proyector» abrió la ventana en la **otra pantalla** (DISPLAY1; la app estaba en DISPLAY5), completa; F la quita y la pone, Esc la quita. Recibió las diapositivas por `BroadcastChannel` («● Pantalla conectada»).
- Cerrar el proyector deja la app abierta; cerrar la ventana principal cierra la app **y el motor** (no queda ningún `python server.py`).
- La web sigue igual (en Pistas muestra el instalador `.bat` como antes).
- `webkitSpeechRecognition` **sí existe** dentro de WebView2; falta probar si de verdad reconoce (Escenario).

### Cosas que hay que saber
- **Los datos de la app van aparte de los del navegador** (WebView2 tiene su propio almacenamiento). Para pasar las canciones: Cuenta y ajustes → Exportar respaldo / Importar, o entrar con la cuenta. Las pistas no van en el respaldo.
- Si la app se cierra a la fuerza (Administrador de tareas), el motor se queda abierto; la próxima vez la app lo encuentra en el puerto y lo usa.
- En Windows las ventanas se crean desde comandos `async` (si no, la ventana se queda en blanco).

### Instaladores para Windows, Mac y Linux
`.github/workflows/desktop.yml` los arma en GitHub Actions al subir una etiqueta `v*` (o a mano desde Actions) y los
sube a la versión con nombres fijos (`LiveStageAssistant-Windows-x64.exe`, `-macOS.dmg`, `-Linux-x86_64.AppImage`,
`-Linux-amd64.deb`): los botones del README siempre bajan la última. Para que traigan cuentas y control remoto, el repo
necesita los secretos `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.

### Qué falta de la Etapa 1
- Actualizaciones automáticas (plugin `updater`: necesita llaves de firma).
- Probar los instaladores de Mac y Linux en equipos reales; firma de código (Windows y Apple).
- Instalar el motor con un botón en Mac (hoy la app da el comando de la Terminal); en Linux no hay motor.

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

1. **Envoltura** (en construcción, ver arriba): proyecto Tauri con la misma interfaz, instaladores de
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
