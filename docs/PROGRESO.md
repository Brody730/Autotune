# Plan y progreso — para retomar el trabajo

> **Léelo primero** si se retoma el proyecto en otra sesión (o si se acabó la conversación).
> Resume qué se pidió, qué ya está hecho, cómo está armado el código y qué sigue.
> El detalle de cada cambio está en [`CHANGELOG.md`](CHANGELOG.md).
> Última actualización: **2026-12-01**.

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
7. **App de escritorio en Rust** además de la web → por ahora **solo análisis**
   ([`APP_ESCRITORIO.md`](APP_ESCRITORIO.md)).

Reglas del proyecto: todo cambio se documenta en `docs/` (CHANGELOG con descripción, archivos,
decisiones y diagrama Mermaid). La interfaz está en español (México).

## Estado por fase

| Fase | Qué | Estado | Dónde |
|---|---|---|---|
| 1 | Reorganización por secciones, Inicio, «Cómo se usa», Ayuda, micrófono solo cuando hace falta | ✅ Hecha | PR #3 · en `main` |
| 2 | 📜 Biblia: RV1909 incluida, importar OSIS/Zefania/OpenSong/USFX, citas, búsqueda, comparar | ✅ Hecha | PR #4 · en `main` · [`BIBLIA.md`](BIBLIA.md) |
| 3 | 📽 Proyección tipo OpenLP: orden, diapositivas, pantalla del proyector, tema, PowerPoint/PDF/OpenLyrics | ✅ Hecha | PR #5 · en `main` |
| 4 | Letra sincronizada (karaoke) en 🎚 Pistas + diapositivas que avanzan con la pista | ✅ Hecha | rama `claude/fase-4-letra-sincronizada` |
| 5 | Exportar multitrack completo + importar multitrack propio + alineación automática | ⏳ Siguiente | — |
| 6 | Spotify (opcional): importar playlists como lista de canciones | ⏳ Pendiente | — |
| — | App de escritorio (Tauri 2, Rust) | 📝 Solo análisis | [`APP_ESCRITORIO.md`](APP_ESCRITORIO.md) |

Las fases 1–3 se subieron a `main` el 2026-12-01; la Fase 4 está lista en su rama (Vercel publica `main` sola en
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

### Fase 5 — Exportar multitrack (siguiente)
El ZIP actual del motor (`stem-server/server.py` → `/tracks/{id}/download`) trae mezcla, MP3 por
pista, `notas.txt`, `cifrado.txt` y `notas.mid`. Agregar:
- WAV por pista, **click** (metrónomo del tempo detectado), letra en `.lrc` (por línea y por palabra)
  y `.srt`, **MIDI con marcadores** de sección y letra, **proyecto de Reaper (.rpp)** con pistas y
  marcadores, y las diapositivas (.pptx).
- **Importar multitrack propio** (WAVs comprados, p. ej. MultiTracks.com / Loop Community) sin separar.
- **Alineación automática** de la letra sobre la pista de voz separada (torchaudio MMS_FA o WhisperX)
  en el motor; ojo: torchaudio está cambiando de API (fijar versión).

### Fase 6 — Spotify (opcional)
- **No se puede descargar audio de Spotify** (va cifrado y sus términos lo prohíben, aun con Premium).
- Sí se puede: iniciar sesión (OAuth PKCE) e **importar playlists** (título, artista, duración) al
  Repertorio o a un servicio.
- Límite 2026: en modo desarrollo cada app de Spotify permite **5 usuarios** y exige Premium; abrirla a
  todos requiere aprobación de Spotify (empresas grandes). Opción: cada ministerio registra su propia
  app de Spotify y pega su Client ID.

### App de escritorio (cuando se decida)
Etapa 1: envolver la misma interfaz con **Tauri 2** + abrir el motor de pistas como *sidecar*.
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
stem-server/              → motor de pistas (Python, FastAPI, Demucs) para Windows/Mac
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
| Banda, bóveda, servicios | Supabase (`supabase/bands.sql`) + copia local |

## Cómo probar

- `npm install` y `npm run dev` (puerto **5174**; está en `.claude/launch.json`). `npm run build` compila y revisa tipos.
- **Micrófono simulado** (para probar el Escenario sin micrófono): en la consola, reemplazar
  `navigator.mediaDevices.getUserMedia` por un `MediaStreamDestination` con un oscilador y pulsar Reintentar.
- **Módulos sueltos** en el servidor de desarrollo: `await import('/src/bible/reference.ts')` desde la consola.
- **Pantalla del proyector**: abrir `http://localhost:5174/#/salida` en otra pestaña y la Proyección en la primera.
- **Pista de prueba sin motor**: generar audio con `OfflineAudioContext`, pasarlo a WAV y guardarlo con
  `saveTrack()` de `src/stems/db.ts` (así se probó la Fase 4). Para «tocar al ritmo» usar clics y teclas
  reales (el navegador no deja sonar el audio con clics simulados).
- **Archivos generados (pptx, Biblia)** en Node: usar `vite.ssrLoadModule` (ver `scripts/build-bible-pack.mjs`).

## Cómo se trabaja con git

- `main` se publica sola en Vercel. Cada fase se hizo en su rama (`claude/…`) con su PR y una vista
  previa de Vercel; las ramas van una encima de la otra (fase 1 → 2 → 3).
- PRs: #3 (Fase 1), #4 (Fase 2), #5 (Fase 3) en `Brody730/Autotune` (las 3 ya en `main`).
  La Fase 4 está en la rama `claude/fase-4-letra-sincronizada` (sale de `main`).
- La carpeta principal `C:\Users\Jozet\Desktop\AutoTune` se actualizó con `git pull` + `npm install`
  el 2026-12-01 (estaba en una versión vieja de `main`). Para traer lo nuevo: `git -C <carpeta> pull`.
- Commits con la línea `Co-Authored-By: Claude …` al final.

## Cosas no verificadas todavía (probar con equipo real)

- Micrófono real en el Escenario y la JAM con cuentas reales (Servicios, Banda).
- Biblias reales en OSIS/Zefania/OpenSong de otras fuentes (solo archivos de prueba + RV1909).
- Proyección con proyector/2.ª pantalla real; abrir el .pptx en PowerPoint y el .xml en OpenLP; el PDF.
- Letra y karaoke con una canción real separada por el motor (se probó con una pista sintética).
- Motor de pistas: instalación completa en una PC limpia.
