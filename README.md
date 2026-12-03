<div align="center">

# 🎤 Live Stage Assistant

**Software para ministerios de alabanza**: tono y acordes en vivo, letras, himnario, Biblia, proyección
tipo OpenLP, pistas separadas con letra tipo karaoke, control remoto desde el celular y banda conectada.

## ⬇ Descargar la app

[![Descargar para Windows](https://img.shields.io/badge/Descargar-Windows-0078D6?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/Brody730/Autotune/releases/latest/download/LiveStageAssistant-Windows-x64.exe)
[![Descargar para macOS](https://img.shields.io/badge/Descargar-macOS-000000?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/Brody730/Autotune/releases/latest/download/LiveStageAssistant-macOS.dmg)
[![Descargar para Linux](https://img.shields.io/badge/Descargar-Linux-FCC624?style=for-the-badge&logo=linux&logoColor=black)](https://github.com/Brody730/Autotune/releases/latest/download/LiveStageAssistant-Linux-x86_64.AppImage)

[![Abrir en el navegador](https://img.shields.io/badge/O%20%C3%BAsala%20en%20el%20navegador-autotune--nu.vercel.app-FFB02E?style=for-the-badge&logo=googlechrome&logoColor=black)](https://autotune-nu.vercel.app)

<sub>Linux también en <a href="https://github.com/Brody730/Autotune/releases/latest/download/LiveStageAssistant-Linux-amd64.deb">.deb</a> (Ubuntu, Debian, Mint) ·
<a href="https://github.com/Brody730/Autotune/releases/latest">todas las versiones</a></sub>

</div>

### Instalar

| Sistema | Pasos |
|---|---|
| **Windows 10 / 11** | Abre `LiveStageAssistant-Windows-x64.exe`. Si aparece «Windows protegió su PC», elige **Más información → Ejecutar de todas formas** (el instalador todavía no está firmado). No pide permisos de administrador. |
| **macOS 11 o más nuevo** (Apple Silicon e Intel) | Abre el `.dmg` y arrastra la app a **Aplicaciones**. La primera vez: clic derecho sobre la app → **Abrir** → **Abrir**. Si dice que «está dañada», en la Terminal: `xattr -cr "/Applications/Live Stage Assistant.app"`. |
| **Linux** (x86_64) | AppImage: dale permiso de ejecución (`chmod +x LiveStageAssistant-Linux-x86_64.AppImage`) y ábrelo. O instala el `.deb`: `sudo apt install ./LiveStageAssistant-Linux-amd64.deb`. |

**¿Y el Motor de pistas?** (el que separa voz, batería, bajo…). En la app de escritorio **ya no hace falta
el programa que se descarga desde la página**: en 🎚 Pistas hay un botón para instalarlo (Windows) y
después la app lo abre y lo cierra sola, sin ventana negra, y lo mantiene al día. En Mac se instala con un
comando que la misma app te da. En Linux, por ahora, no hay motor (sí se pueden importar multitracks).

### ¿App o navegador?

Las dos son la misma app. La de escritorio suma:
- el **motor de pistas** automático;
- la **pantalla del proyector** directo en la segunda pantalla, en pantalla completa.

La del navegador sirve en cualquier equipo, también en el celular.

## Qué hace (por secciones)

- **Preparar**: 🎵 Repertorio · 📖 Himnario (Gloria y Triunfo) · 📜 Biblia (RV1909 + XML OSIS/Zefania/OpenSong/USFX) · ⛪ Servicios · 🎚 Pistas (separar instrumentos, acordes, letra y karaoke, exportar multitrack).
- **En vivo**: 🎤 Escenario (nota, tonalidad, acordes transportados, letra que sigue al cantante, REC) · 📽 Proyección (diapositivas, pantalla del proyector, PowerPoint/PDF/OpenLyrics, pista + letra con una acción, **🔁 repetir coro o puente**) · 👥 Banda y JAM.
- **📱 Control remoto**: en Proyección, «📱 Control remoto» muestra un QR. Desde el celular pasas diapositivas, pides repetir el coro, tocas la pista o pones negro (como el control remoto de Canva).
- **Ensayar**: 🎮 Práctica · ⏺ Grabaciones.
- Cada sección tiene su «Cómo se usa» (textos en `src/help/guides.ts`).

## Para desarrolladores

**Para retomar el trabajo, empieza por [`docs/PROGRESO.md`](docs/PROGRESO.md)**: qué se pidió, qué está hecho,
cómo está armado el código y qué sigue. El detalle de cada cambio está en [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

### Web

```bash
npm install
npm run dev      # http://localhost:5174
npm run build    # compila y revisa tipos
```

La web se publica sola en Vercel con cada cambio en `main`.

### App de escritorio (Tauri 2 + Rust)

Necesita [Rust](https://rustup.rs). En Windows también hacen falta las *Build Tools* de Visual Studio (C++).
En Linux, además, las librerías de WebKitGTK (ver `.github/workflows/desktop.yml`).

```bash
npm run desktop          # abre la app en modo desarrollo
npm run desktop:build    # arma el instalador (src-tauri/target/release/bundle/)
```

Los instaladores de los botones los arma **GitHub Actions** ([`desktop.yml`](.github/workflows/desktop.yml)) al crear
una etiqueta `v*` (por ejemplo `git tag v0.2.0 && git push origin v0.2.0`). Detalle en
[`docs/APP_ESCRITORIO.md`](docs/APP_ESCRITORIO.md).

### Núcleo de audio

Micrófono → AudioWorklet (YIN) → nota → tonalidad → acordes, más reconocimiento de canción y letra que sigue al cantante
(`src/audio/`: `yin.ts`, `pitchWorklet.ts`, `engine.ts`, `music.ts`).

### Stack

- React 18 + TypeScript + Vite · PWA (`vite-plugin-pwa`).
- App de escritorio: Tauri 2 (Rust) en `src-tauri/`.
- Supabase: cuentas, banda, JAM y control remoto (opcional: sin él la app funciona local).
- Motor de pistas: Python + Demucs (`stem-server/`).

### Cuentas y publicación

Ver [`docs/CUENTAS_Y_PUBLICACION.md`](docs/CUENTAS_Y_PUBLICACION.md) (Supabase, PayPal, PWA, tiendas).
