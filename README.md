# Live Stage Assistant

**App en vivo:** https://autotune-nu.vercel.app — se publica sola en Vercel con cada cambio en `main`.

Software para ministerios de alabanza: tono y acordes en vivo, letras, himnario, Biblia, proyección
tipo OpenLP, pistas separadas con letra tipo karaoke, banda conectada (JAM) y práctica con puntaje.

## Qué hace (por secciones)

- **Preparar**: 🎵 Repertorio · 📖 Himnario (Gloria y Triunfo) · 📜 Biblia (RV1909 + XML OSIS/Zefania/OpenSong/USFX) · ⛪ Servicios · 🎚 Pistas (separar instrumentos, acordes, letra y karaoke, exportar multitrack).
- **En vivo**: 🎤 Escenario (nota, tonalidad, acordes transportados, letra que sigue al cantante, REC) · 📽 Proyección (diapositivas, pantalla del proyector, PowerPoint/PDF/OpenLyrics) · 👥 Banda y JAM.
- **Ensayar**: 🎮 Práctica · ⏺ Grabaciones.
- Cada sección tiene su «Cómo se usa» (textos en `src/help/guides.ts`).

## Núcleo de audio

Micrófono → AudioWorklet (YIN) → nota → tonalidad → acordes, más reconocimiento de canción (voz → letra, huella de audio) y letra que sigue al cantante.

- `src/audio/yin.ts` — algoritmo YIN (autocorrelación con interpolación parabólica).
- `src/audio/pitchWorklet.ts` — fuente del AudioWorklet `pitch-detector` (blob module).
- `src/audio/engine.ts` — ciclo de vida: AudioContext, getUserMedia, AudioWorkletNode.
- `src/audio/music.ts` — notas ↔ MIDI, inferencia de tonalidad, acordes.

## Plan y progreso

**Para retomar el trabajo, empieza por [`docs/PROGRESO.md`](docs/PROGRESO.md)**: qué se pidió, qué fases
están hechas (secciones, Biblia, Proyección), cómo está armado el código y qué sigue. El detalle de
cada cambio está en [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

## Cuentas y publicación

Ver [`docs/CUENTAS_Y_PUBLICACION.md`](docs/CUENTAS_Y_PUBLICACION.md) (Supabase, PayPal, PWA, tiendas).

## Stack

- React 18 + TypeScript + Vite
- PWA (`vite-plugin-pwa`/Workbox) — shell offline + assets estáticos.
- Capacitor — próxima iteración para wrappers nativos iOS/Android.

## Desarrollo

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```
