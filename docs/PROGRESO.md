# Plan y progreso — para retomar el trabajo

> **Léelo primero** si se retoma el proyecto en otra sesión (o si se acabó la conversación).
> Resume qué se pidió, qué ya está hecho, cómo está armado el código y qué sigue.
> El detalle de cada cambio está en [`CHANGELOG.md`](CHANGELOG.md).
> Última actualización: **2026-12-11**.

## Qué se quiere construir

Empezó como una landing/app de «autotune» (tono en vivo) y se está volviendo un **software
completo para el ministerio de alabanza de la iglesia**. Lo que pidió el dueño del proyecto:

1. **Reorganizar** la app por secciones (ya no una sola pantalla con muchos botones arriba), con
   instrucciones de cómo usar cada parte.
2. **Biblia** con versiones en XML (como OpenLP) para hacer diapositivas.
3. **Diapositivas / proyección** tipo OpenLP, hechas y editadas ahí mismo, exportables.
4. **Multitrack con la letra marcada** (sincronizada tipo karaoke) para las diapositivas.
5. **Exportar** el multitrack (pistas) y las diapositivas.
6. **Spotify**: se quería «bajar las pistas» para usuarios Premium → **no es posible** (ver abajo);
   solo se puede importar la lista de canciones.
7. **App de escritorio en Rust** además de la web → **Etapa 1 hecha** en `src-tauri/`
   ([`APP_ESCRITORIO.md`](APP_ESCRITORIO.md)).

Reglas del proyecto: todo cambio se documenta en `docs/` (CHANGELOG con descripción, archivos,
decisiones y diagrama Mermaid). La interfaz está en español (México).

## Estado por fase

| Fase | Qué | Estado | Dónde |
|---|---|---|---|
| 1 | Reorganización por secciones, Inicio, «Cómo se usa», Ayuda, micrófono solo cuando hace falta | ✅ Hecha | PR #3 · en `main` |
| 2 | 📜 Biblia: RV1909 incluida, importar OSIS/Zefania/OpenSong/USFX, citas, búsqueda, comparar | ✅ Hecha | PR #4 · en `main` · [`BIBLIA.md`](BIBLIA.md) |
| 3 | 📽 Proyección tipo OpenLP: orden, diapositivas, pantalla del proyector, tema, PowerPoint/PDF/OpenLyrics | ✅ Hecha | PR #5 · en `main` |
| 4 | Letra sincronizada (karaoke) en 🎚 Pistas + diapositivas que avanzan con la pista | ✅ Hecha | PR #6 · en `main` |
| 5 | Exportar multitrack completo + importar multitrack propio + alineación automática | ✅ Hecha | PR #7 · en `main` |
| 6 | Spotify (opcional): importar playlists como lista de canciones | ✅ Hecha | PR #8 · en `main` |
| E1 | App de escritorio (Tauri 2, Rust): ventana, motor automático, proyector en 2.ª pantalla, instaladores Windows/Mac/Linux | ✅ Hecha | PR #10 · [`APP_ESCRITORIO.md`](APP_ESCRITORIO.md) |
| — | 🔁 Repetir coro/puente (con la pista) y 📱 control remoto desde el celular | ✅ Hecha | PR #10 |

Las fases 1–6 se subieron a `main` (2026-12-01/02) (Vercel publica `main` sola en
https://autotune-nu.vercel.app).

## Qué sigue (detalle de lo pendiente)

### Fase 4 — Letra sincronizada en Pistas ✅ (hecha)
Pestaña «🎤 Letra y karaoke» en cada pista (`src/views/stems/LyricsSync.tsx`, modelo en
`src/stems/lyricSync.ts`):
- La letra sale de LRCLIB, del cifrado o se pega a mano.
- Se marcan los tiempos al ritmo con Enter.
- El karaoke ilumina palabra por palabra.
- Se exporta a `.lrc`.
- «⏱ Seguir la pista en el proyector» cambia las diapositivas solas mientras suena.

Los tiempos se guardan por renglón, en el tiempo original (`StoredTrack.sync`), y también como
`lrc`. Lo que quedó para después:
- Tiempos por **palabra** (hoy se aproximan) y alineación automática: Fase 5.
- Ajustar arrastrando sobre la forma de onda.
- Marcas de sección para las partes instrumentales (hoy la sección sale de la letra).

### Fase 5 — Multitrack ✅ (hecha)
- «📦 Paquete multitrack» (`src/stems/exportPack.ts`), armado en el navegador sin el motor. Trae:
  - Pistas en MP3 o WAV y click.
  - Letra en `.lrc` (por renglón y por palabra), `.srt` y `.txt`.
  - MIDI con tempo, marcas, letra y notas.
  - Proyecto de REAPER, diapositivas y LEEME.
- «📂 Importar un multitrack propio» (`src/views/stems/ImportMultitrack.tsx`): adivina qué es cada archivo por su nombre y funciona sin el motor.
- Motor 1.1.0: `POST /align` (torchaudio MMS_FA) da el inicio de cada palabra; botón «🤖 Alinear con el motor».
- Partes instrumentales (Intro/Interludio/Solo/Final) en la letra: en el proyector se ve solo el fondo.

Lo que quedó para después:
- **Probar la alineación con el modelo real** (la primera vez descarga ~1.2 GB). La lógica se probó con un modelo falso.
- Proyecto de **Ableton** (.als, es XML comprimido) y pista **guía** con voz («Coro», «Puente»…).
- Cambiar tono/velocidad de un multitrack importado (habría que mandar las pistas al motor).
- Ajustar los tiempos arrastrando sobre la forma de onda.

### Fase 6 — Spotify ✅ (hecha)
Pestaña «🎧 Spotify» en Repertorio (`src/views/spotify/SpotifyTab.tsx`, `src/spotify/spotify.ts`).
- Cada ministerio registra su app en developer.spotify.com (Premium, máximo 5 correos) y pega el *Client ID*.
- Inicio de sesión PKCE en el navegador, sin servidor.
- Importa listas propias o colaborativas y «Tus me gusta» al Repertorio, con letra de LRCLIB, y a la Proyección.
- **No hay audio**: no se puede (cifrado y prohibido).
- **Falta probarla con una cuenta real** (se probó con Spotify simulado).
- Para usarla en desarrollo hay que abrir la app con `http://127.0.0.1:5174/`, porque Spotify no acepta `localhost`.

### Extra (2026-12-02) — Pista en Proyección ✅
Pedido: proyectar la letra y tocar la pista al mismo tiempo. En 📽 Proyección cada canción se vincula con una pista de
🎚 Pistas; «▶ Tocar con su pista» (tecla P) suena la mezcla y las diapositivas avanzan solas con sus tiempos;
«Al terminar, tocar la siguiente» encadena el servicio. Código: `src/projection/trackPlayer.ts`,
`src/views/projection/TrackControls.tsx`. PR #9 · en `main`.

### Extra (2026-12-02) — 🔁 Repetir y 📱 control remoto ✅
- **Repetir** (`src/projection/sections.ts`, `proj.queueRepeat`, salto en `trackPlayer.checkRepeat`, botones en
  `src/views/projection/RepeatControls.tsx`): al terminar la parte en vivo regresa a la parte pedida; con pista, la música también.
- **Control remoto** (`src/remote/remote.ts`, `src/views/projection/RemoteHost.tsx`, celular en `src/views/remote/`, ruta `#/control/CÓDIGO`):
  Supabase Realtime, canal `lsa-remote:CÓDIGO`. Falta probar con un celular real.
- Control remoto **sin internet** (servidor en la red local desde Rust, solo en la app de escritorio): ✅ hecho el 2026-12-11, ver abajo.

### Extra (2026-12-03) — ✨ letra automática, login con código y descarga desde la web ✅
- **✨ Generar letra** (`src/projection/autoLyrics.ts`, `src/views/projection/AutoLyrics.tsx`): una canción de la Proyección
  sin diapositivas busca su letra sola (la de su pista, o LRCLIB por título limpio y artista), nombra Estrofas/Coro/Final por
  las estrofas que se repiten y, con pista y motor abierto, la alinea con la voz para que avance sola. Lo encontrado se
  guarda también en la pista. `slidesWithTimes` ya no parte una estrofa a la mitad y reparte parejo (6 → 3 + 3).
- **Login con código** (`src/lib/auth.ts` `verifyEmailCode`, `src/views/AccountPanel.tsx`): en la app de escritorio el
  enlace del correo abría la web; ahora se escribe el código de 6 dígitos. Google se oculta en escritorio. **Falta que el
  dueño cambie las plantillas de correo en Supabase** (ver `CUENTAS_Y_PUBLICACION.md`).
- **Inicio**: «En camino / App para la compu» se cambió por botones de descarga (`src/views/DesktopDownload.tsx`); el botón
  📱 Control remoto ya se ve como los demás. En Cuenta, «Instalar la app» ofrece la app de escritorio en computadoras.

### Extra (2026-12-03) — 📊 PowerPoint de la prédica, ❤ apoyar y 💬 comentarios ✅
- **📊 PowerPoint** en Proyección (`src/projection/pptxImport.ts`, lector ZIP `src/lib/unzip.ts`, imágenes en IndexedDB
  `src/projection/media.ts`): botón o arrastrar el .pptx al orden. Web: texto + foto/fondo de cada diapositiva con el tema.
  App de escritorio en Windows con PowerPoint: `src-tauri/src/pptx.rs` le pide a PowerPoint (COM, PowerShell sin ventana)
  un PNG por diapositiva → idéntica (`Slide.full`). Diapositivas ocultas fuera. Las imágenes no viajan en «Guardar orden».
- **❤ Apoyar**: tarjeta en Inicio debajo de la bienvenida y «Apoyar el proyecto» en el menú. La app de escritorio ahora sí
  trae el enlace (`VITE_DONATE_URL` en el workflow) y abre los enlaces externos en el navegador (`open_url`).
- **💬 Enviar comentarios** (`src/views/Feedback.tsx`, `src/lib/feedback.ts`): menú, Inicio y Ayuda. Tabla `feedback`
  en Supabase (`supabase/feedback.sql`, **falta que el dueño la cree**); sin ella, se manda por correo.

### Extra (2026-12-03) — 🕒 Línea del tiempo del culto ✅
`src/projection/timeline.ts` (cálculo) y `src/views/projection/Timeline.tsx` (editor + barra). Cada elemento del orden
tiene `minutes` y `note`; hay un tipo nuevo `moment` (Ofrenda, Oración, Prédica…, sin diapositivas: `next()` los salta) y
los momentos con `block` (Alabanza y adoración, 30 min) contienen los cantos que siguen. La hora de inicio
(`startTime`) se guarda con el orden. Plantilla de culto, arrastrar para reordenar (`proj.moveTo`), barra con la hora
actual y «vamos N min atrasados» (compara lo que está en vivo con su hora planeada).

### Extra (2026-12-03) — ▶ Iniciar culto y 🎚 mezcla en vivo ✅
- **Culto en curso** (`src/projection/service.ts`, `proj.startRun/endRun/setCursor`, `run` y `cursor` en el store): ▶ Iniciar
  (la línea arranca a esa hora; se recuerda la planeada), ⏭ Siguiente parte / tecla N (diapositivas, pista o solo fondo
  en un momento), ⏱ tiempo transcurrido, ⏹ Terminar (logo y hora planeada).
- **Mezcla** (`trackPlayer.ts`: `mix`, `master`, `toggleMute/toggleSolo/setStemVolume/toggleVoice/saveMix`;
  `StemPlayer.setMaster`; `MixPanel` en `TrackControls.tsx`): volumen general, 🎤 Sin voz, M/S/volumen por instrumento,
  💾 Guardar mezcla en la pista (el solo no se guarda).

### Extra (2026-12-08) — 📜 Biblias de Beblia y 🔎 autocompletar ✅
- **Holy-Bible-XML (Beblia)** (`parseBeblia` en `src/bible/formats.ts`, PR #13 en `main`): la RVR1960 que se baja de
  github.com/Beblia ya se importa (antes «No reconozco el formato»).
- **Autocompletar** en Proyección → ＋ Biblia (`src/bible/suggest.ts`, `src/views/bible/BibleRefInput.tsx`): libros,
  capítulos, versículos, rangos y frases mientras se escribe; Enter agrega, Tab completa, Esc cierra la lista.
  `BibleRefInput` se puede reutilizar (p. ej. en la búsqueda de la sección Biblia).

### Extra (2026-12-09) — 🎨 Estilo Jóvenes, Biblia en 3 renglones y logo propio ✅
- **Estilos** en «🎨 Tema» (`STYLES` en `src/projection/model.ts`): Clásico, Jóvenes y Jóvenes claro, del brief de
  identidad de Jóvenes Emmanuel (carpeta `TEMPLO/Jovenes2027/IDENTIDAD` del dueño): retícula «campo» de fondo
  (`public/estilos/`), letra Galería (Instrument Serif itálica + IBM Plex Mono, paquetes `@fontsource`).
- **Biblia ≤ 3 renglones** (`bibleSlides` + `Slide.rows` + medición en `SlideView`); se cambia en «＋ Biblia» y re-reparte
  los pasajes del orden (`ProjItem.bible`).
- **Logo propio** (`logoImage`, `localStorage` `lsa.proj.logo`): solo en ese dispositivo, en «✨ Logo» y en la esquina.
  Si se quiere que siga a la cuenta en varias compus, faltaría guardarlo en Supabase (perfil o Storage).

### Extra (2026-12-09) — 🎬 Videos del PowerPoint ✅
- `pptxImport.ts` saca el video de cada diapositiva (`Slide.video`: id en IndexedDB, `loop`, `muted`, `rect`) y
  `SlideView` lo reproduce con `playVideo` (En vivo y proyector; las miniaturas no). Sonido solo en el proyector.

### Extra (2026-12-09) — 📖 Seguir leyendo ✅
- `src/projection/bibleMore.ts` + `KeepReading` en `ProjectionPanel.tsx`: agrega el versículo anterior o el siguiente a
  un pasaje (`proj.setPassage`), cruzando capítulos. El pasaje guarda `bibleId` y `n` (los viejos se resuelven por la
  abreviatura).

### Extra (2026-12-09) — 🖥 En vivo más grande ✅
- Proyección usa hasta 1640 px (`.section.sec-proyeccion`) y la columna «En vivo» es tan ancha como la de diapositivas.

### Extra (2026-12-10) — App de escritorio v0.1.3 ✅
- Versión 0.1.3 con todo lo de Proyección y Biblia del 8 al 9 de diciembre. Recordatorio: el .exe **no** se actualiza
  con cada merge (la web sí); hay que subir la versión en los 5 archivos y crear la etiqueta `vX.Y.Z`.

### Extra (2026-12-11) — 📱 Control remoto con miniaturas y ＋ Agregar ✅
- El celular ve la pantalla en vivo, la siguiente y todas las diapositivas en miniatura (también las de PowerPoint:
  la compu manda las imágenes achicadas). En «Orden», tocar un elemento muestra sus diapositivas sin proyectarlas.
- Pestaña **＋ Agregar**: 📜 Biblia (autocompletar con la Biblia de la compu), 🎵 Canción (Repertorio, Himnario,
  bóveda) y 📢 Aviso; queda después de lo que está en vivo, o «▶ Proyectar ya».
- Con un pasaje en vivo: «◀ Leer anterior» y «Seguir leyendo ▶» también en el celular (preguntas `more` y
  `keepReading`, la compu los busca en su Biblia).
- Código: protocolo 2 en `src/remote/remote.ts` (`ask`/`answer`, `media`), `src/projection/adders.ts` (compartido con
  los diálogos de Proyección), `src/views/remote/RemoteControl.tsx`. Estilos de diapositiva en `src/projection/slide.css`.
- **La app de escritorio 0.1.3 no lo tiene**: el celular sigue funcionando con ella (sin miniaturas ni ＋ Agregar)
  hasta sacar la 0.1.4. Falta probar con un celular real.

### Extra (2026-12-11) — 📶 Control remoto sin internet (app de escritorio) ✅
- Rama `claude/remoto-sin-internet` (sale de la del PR #19). `src-tauri/src/lan.rs`: servidor en el Wi-Fi de la compu
  (puerto 47800) que le da al celular la página del control (los archivos del .exe) y pasa los mismos mensajes por
  WebSocket. La compu manda por los dos caminos (`Link` en `src/remote/remote.ts`); el celular abierto desde el Wi-Fi
  usa ese y la nube de respaldo, y manda cada orden por uno solo.
- En el .exe, «📱 Control remoto» tiene dos pestañas: **📶 Mismo Wi-Fi (sin internet)** (QR con `http://IP:47800`) y
  **🌐 Por internet** (como antes). Elige sola la red real (la que va al router; luego la zona de cobertura de la compu
  192.168.137.x; VirtualBox y Tailscale al final).
- Falta: probarlo con un celular real y el internet apagado; regla del Firewall en el instalador (hoy Windows pregunta la
  primera vez); sacar la versión 0.1.4.

### Extra (2026-12-11) — App de escritorio v0.1.4 ✅
- Versión 0.1.4 con el control remoto nuevo (PR #19) y el modo sin internet. Etiqueta `v0.1.4`.

### Extra (2026-12-11) — 🛡 Botón «Permitir en el Firewall» ✅
- `src-tauri/src/firewall.rs`: el control por Wi-Fi revisa si Windows bloquea la app y lo arregla con un botón (pide
  el «Sí» de administrador). Hace falta una versión nueva del .exe (0.1.5) para que llegue a la app instalada.
- Pendiente aparte: el correo de la cuenta falla («Error sending magic link email»): revisar Supabase → Logs → Auth y
  la contraseña de aplicación de Gmail en Authentication → SMTP Settings.

### Qué sigue después de las 6 fases
1. **Probar con equipo real**: lo de «Cosas no verificadas» (micrófono, proyector, motor 1.1 con el modelo de voz, Spotify con cuenta real).
2. **Pendientes de la Fase 5**: proyecto de Ableton, pista guía con voz, tono/velocidad para multitracks importados y ajustar tiempos sobre la forma de onda.
3. **App de escritorio en Rust (Tauri)**: Etapa 1 hecha (2026-12-02). Sigue: actualizaciones automáticas, instaladores en GitHub Actions (Windows/Mac) y la Etapa 2. Ver abajo y `docs/APP_ESCRITORIO.md`.
4. **Servicios de la banda con lecturas y avisos**: hoy viven solo en el orden de proyección local. Implica cambiar el esquema de `band_events` en Supabase.

### App de escritorio
**Etapa 1 ✅** (`src-tauri/`, `src/platform/desktop.ts`): misma interfaz con **Tauri 2**; el motor de pistas lo abre la app
sola (sin ventana, sin permiso de red local) y lo pone al día; el proyector abre en la 2.ª pantalla, completo; instalador NSIS
de 2.9 MB. Compilar: `npm run desktop` (desarrollo) y `npm run desktop:build` (instalador en
`src-tauri/target/release/bundle/nsis/`). En esta PC ya están Rust 1.100 y las Build Tools de Visual Studio.
Instaladores de Windows/Mac/Linux: GitHub Actions (`.github/workflows/desktop.yml`) al crear una etiqueta `v*`; los botones
del README bajan la última versión. Falta de la Etapa 1: actualizaciones automáticas y probar Mac/Linux en equipos reales.
Etapa 2: proyección nativa en 2.ª pantalla, archivos/SQLite, audio nativo (cpal).
Etapa 3: sin Python (Demucs en ONNX) + Whisper local. Riesgo: la Web Speech API no existe dentro de
la ventana de Tauri. Detalle en [`APP_ESCRITORIO.md`](APP_ESCRITORIO.md).

## Cómo está armado el código (después de las fases 1–3)

```
src/
  App.tsx                 → LiveProvider + Shell; #/salida = pantalla del proyector
  app/sections.ts         → secciones y navegación por #/ (agregar aquí una sección nueva)
  app/Shell.tsx           → menú, encabezado de sección, qué componente va en cada sección
  app/HelpButton.tsx, shell.css
  help/guides.ts          → TODAS las instrucciones («Cómo se usa», Inicio, Ayuda, FAQ)
  live/LiveProvider.tsx   → micrófono, tono, canción, REC, JAM (useLive / useLiveStatus)
  views/stage/StageView   → 🎤 Escenario
  views/home, views/help  → Inicio y Ayuda
  views/LibraryPanel.tsx  → Repertorio y Grabaciones (Panel incrustable con PanelEmbed)
  hymnal/                 → 📖 Himnario
  bible/                  → 📜 Biblia (books, xml, formats, reference, search, store)
  views/bible/            → sección Biblia
  projection/             → 📽 modelo de diapositivas, store + BroadcastChannel, SlideView, export
  views/projection/       → sección Proyección y ventana del proyector
  views/band/             → Banda y JAM, Servicios (BandPanel mode="services")
  views/practice/, practice/ → 🎮 Práctica
  views/stems/, stems/    → 🎚 Pistas (cliente del motor local); letra y karaoke en
                            stems/lyricSync.ts + views/stems/LyricsSync.tsx
  projection/output.ts    → abrir la pantalla del proyector (se usa en Proyección y en Pistas)
  stems/exportPack.ts, zip.ts, stems.ts → 📦 paquete multitrack (WAV, click, MIDI, REAPER, ZIP)
  views/stems/ImportMultitrack.tsx, ExportPack.tsx → 📂 importar multitrack · diálogo del paquete
  spotify/spotify.ts, views/spotify/ → 🎧 Spotify (PKCE, listas → Repertorio/Proyección)
  projection/sections.ts  → partes de una canción (repetir coro/puente)
  remote/remote.ts, views/remote/ → 📱 control remoto (#/control/CÓDIGO, Supabase Realtime y, en el .exe, el Wi-Fi: src-tauri/src/lan.rs)
src-tauri/                → app de escritorio (Rust): lib.rs (ventanas, proyector), motor.rs (abrir/cerrar/actualizar el motor)
src/platform/desktop.ts   → puente con Rust (IS_DESKTOP, motor, proyector); en la web no se usa
stem-server/              → motor de pistas (Python, FastAPI, Demucs) para Windows/Mac;
                            1.1.0 agrega POST /align (letra por palabra con torchaudio MMS_FA)
scripts/build-bible-pack.mjs → convierte una Biblia XML al paquete .json de la app
public/biblias/rv1909.json   → Reina-Valera 1909 (dominio público)
```

Para agregar una sección: `src/app/sections.ts` (id, icono, grupo) → `src/help/guides.ts` (guía) →
`src/app/Shell.tsx` (`case` con el componente, cargado con `lazy`).

### Dónde se guardan los datos (en el navegador)
| Qué | Dónde |
|---|---|
| Canciones, medleys, perfil | `localStorage` (`src/lib/store.ts`, se sincroniza con Supabase si hay sesión) |
| Himnario | `localStorage` (`src/hymnal/hymnStore.ts`) |
| Grabaciones | IndexedDB `lsa-recordings` (`src/lib/recordings.ts`) |
| Pistas separadas | IndexedDB `lsa-tracks` (`src/stems/db.ts`) |
| Biblias | IndexedDB `lsa-biblias` (`src/bible/store.ts`) |
| Orden de proyección y tema | `localStorage` `lsa.proj` y `lsa.proj.bg` (`src/projection/store.ts`) |
| Spotify (Client ID y permiso) | `localStorage` `lsa.spotify.client`, `lsa.spotify.token` (`src/spotify/spotify.ts`) |
| Banda, bóveda, servicios | Supabase (`supabase/bands.sql`) + copia local |

## Cómo probar

- `npm install` y `npm run dev` (puerto **5174**; está en `.claude/launch.json`). `npm run build` compila y revisa tipos.
- **Micrófono simulado** (para probar el Escenario sin micrófono): en la consola, reemplazar
  `navigator.mediaDevices.getUserMedia` por un `MediaStreamDestination` con un oscilador y pulsar Reintentar.
- **Módulos sueltos** en el servidor de desarrollo: `await import('/src/bible/reference.ts')` desde la consola.
- **Pantalla del proyector**: abrir `http://localhost:5174/#/salida` en otra pestaña y la Proyección en la primera.
- **Motor de pistas desde el código**: `stem-server/.venv` existe en la carpeta principal; correr
  `C:/Users/Jozet/Desktop/AutoTune/stem-server/.venv/Scripts/python.exe server.py` dentro de `stem-server/`
  (con `LSA_STEMS_PORT=8799` para no chocar con el motor instalado). `/align` real descarga el modelo.
- **Pista de prueba sin motor**: generar audio con `OfflineAudioContext`, pasarlo a WAV y guardarlo con
  `saveTrack()` de `src/stems/db.ts` (así se probó la Fase 4). Para «tocar al ritmo» usar clics y teclas
  reales (el navegador no deja sonar el audio con clics simulados).
- **Archivos generados (pptx, Biblia)** en Node: usar `vite.ssrLoadModule` (ver `scripts/build-bible-pack.mjs`).

## Cómo se trabaja con git

- `main` se publica sola en Vercel. Cada fase se hizo en su rama (`claude/…`) con su PR y una vista
  previa de Vercel; las ramas van una encima de la otra (fase 1 → 2 → 3).
- PRs: #3 (Fase 1), #4 (Fase 2), #5 (Fase 3), #6 (Fase 4), #7 (Fase 5), #8 (Fase 6), #9 (pista en Proyección) y #10 (app de escritorio, repetir, control remoto) en `Brody730/Autotune`; todas ya en `main`.
  Cada fase nueva sale de `main` en su propia rama `claude/…`.
- La carpeta principal `C:\Users\Jozet\Desktop\AutoTune` se actualizó con `git pull` + `npm install`
  el 2026-12-01 (estaba en una versión vieja de `main`). Para traer lo nuevo: `git -C <carpeta> pull`.
- Commits con la línea `Co-Authored-By: Claude …` al final.

## Cosas no verificadas todavía (probar con equipo real)

- Micrófono real en el Escenario y la JAM con cuentas reales (Servicios, Banda).
- Biblias reales en OSIS/Zefania/OpenSong de otras fuentes (solo archivos de prueba + RV1909). El formato Holy-Bible-XML (Beblia) sí se probó con una RVR1960 real (2026-12-08).
- Proyección con proyector/2.ª pantalla real; abrir el .pptx en PowerPoint y el .xml en OpenLP; el PDF.
- Letra y karaoke con una canción real separada por el motor (se probó con una pista sintética).
- Alineación automática con el modelo real (descarga ~1.2 GB la primera vez); abrir el .rpp en REAPER y el MIDI en Ableton.
- Los motores ya instalados no se actualizan solos: hay que volver a correr el instalador para tener `/align`.
- Spotify con una cuenta y una app reales (Premium; se probó con respuestas simuladas).
- Motor de pistas: instalación completa en una PC limpia (también desde el botón de la app de escritorio).
- App de escritorio: instalar con el `setup.exe` y usarla un servicio completo; reconocimiento por voz dentro de la app.
- ✨ Generar letra con una pista real y el motor abierto (la alineación; sin motor se probó la búsqueda en el navegador).
- Entrar con el código en la app de escritorio (requiere las plantillas con `{{ .Token }}` en Supabase).
- 📊 PowerPoint con prédicas reales (fuentes raras, videos, animaciones: solo se ve el estado final de cada diapositiva)
  y la copia idéntica dentro de la app instalada (se probó el script de PowerPoint aparte y el resultado en el navegador).
- 💬 Comentarios guardados en Supabase (falta crear la tabla); abrir enlaces externos desde la app instalada.
