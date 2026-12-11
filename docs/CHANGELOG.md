# Documentación de cambios — Live Stage Assistant

> Regla aplicada desde el 2026-10-27: cada cambio del proyecto debe documentarse aquí y guardarse en la subcarpeta `/docs`.

## 2026-10-27 — Inicio del MVP

### Cambio
- Se creó la base del MVP: React 18 + TypeScript + Vite con soporte PWA (`vite-plugin-pwa`).

### Archivos afectados
- Raíz: `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `index.html`, `public/manifest.webmanifest`, `public/icon.svg`, `README.md`, `.gitignore`.
- `src/`: `main.tsx`, `App.tsx`, `index.css`, `vite-env.d.ts`.
- `src/audio/`: `yin.ts`, `pitchWorklet.ts`, `engine.ts`, `music.ts`.

### Decisiones técnicas
- AudioWorklet (blob module) en lugar de ScriptProcessor: requiere menos latencia y está más alineado al futuro.
- Algoritmo YIN con frame de 1024 muestras y umbral de confianza de aceptación de 0.5.
- Cadena de audio: `MediaStreamSource → Gain → AudioWorkletNode → Gain(0) → Destination`.
- Inferencia de tonalidad v1: mejor ajuste de escala (mayor/menor) sobre las últimas notas detectadas.
- Sin high-pass / compresor dinámico todavía (pendiente de integrar).

### Diagrama Mermaid — Flujo del MVP

```mermaid
flowchart TD
    A[🎤 Micrófono / Audio en Vivo] --> B[MediaStreamSource + Gain]
    B --> C[AudioWorklet pitch-detector]
    C --> D[Frecuencia F0 → Nota MIDI]
    D --> E[Nota Activa]
    E --> F[Inferencia de Tonalidad]
    F --> G[Acorde / Teleprompter]

    classDef input fill:#1f2937,stroke:#60a5fa,stroke-width:2px,color:#fff;
    classDef dsp fill:#1e1b4b,stroke:#818cf8,stroke-width:2px,color:#fff;
    classDef ui fill:#4c1d95,stroke:#c084fc,stroke-width:2px,color:#fff;

    class A input;
    class B,C,D,E dsp;
    class F,G ui;
```

---

## [DOCS & WORKFLOW REQUIREMENT] — prompt master

- Todo cambio realizado en el proyecto debe ser documentado.
- La documentación se guarda en la subcarpeta `/docs` del proyecto.
- Cada cambio debe incluir, cuando corresponda:
  - Descripción del cambio.
  - Archivos afectados.
  - Decisiones técnicas tomadas.
  - Diagramas Mermaid (flujo / arquitectura / secuencia) cuando aplique.

---

## 2026-10-27 — Debug micrófono + logs en vivo

### Cambio
- Logs en vivo en `App.tsx` y `engine.ts`.
- Error de `getUserMedia` ahora incluye `name` y `message`.
- Estado de permiso consultado antes de solicitar (`[LSA] mic permission state`).
- Frame recibido loguea `[LSA] frame received`.
- Botón "Reintentar micrófono" agregado (`retryCount`).

### Diagnóstico
- Estado de permiso del micrófono: `denied`.
- Error capturado: `NotAllowedError: Permission denied`.

### Archivos afectados
- `src/App.tsx`, `src/index.css`, `docs/CHANGELOG.md`.


---

## 2026-11-06 — Fix del detector de pitch + vista de escenario

### Diagnóstico
El micrófono sí se abría (`MIC ACTIVO`), pero nunca llegaban notas a la UI:
1. **`buildFrame()` del worklet roto**: usaba el mismo `offset` para el frame y para el bloque de 128 muestras; tras el primer bloque leía `buffer[0] === undefined` y el procesador lanzaba una excepción.
2. **`sampleRate` fijo en 44100**: se sobreescribía el global del AudioWorklet; en equipos a 48 kHz todas las notas salían ~1.5 semitonos desplazadas.
3. **YIN mal implementado y O(n³)**: ~10⁸ operaciones por frame (imposible en tiempo real) y sin umbral absoluto.
4. `echoCancellation`/`noiseSuppression` activados: deforman la voz cantada.

### Cambio
- `yin.ts`: YIN correcto (diferencia → CMNDF → umbral 0.15 → interpolación parabólica). ~1 ms por análisis. Una sola implementación: su código se inyecta en el worklet con `toString()`.
- `pitchWorklet.ts`: ring buffer de 2048 muestras, salto de 1024 (~47 análisis/s a 48 kHz), usa el `sampleRate` real, `process()` devuelve `true`.
- `engine.ts`: abre el micrófono él mismo (selector de dispositivo), procesado del navegador desactivado, pasa-altos 60 Hz, nivel de entrada, gating por claridad ≥ 0.8 y RMS.
- `music.ts`: tonalidad por Krumhansl-Schmuckler sobre histograma ponderado por duración con olvido exponencial (vida media 25 s); campo armónico diatónico (V mayor en menor); sugerencia de acorde por nota; notación Do-Re-Mi / C-D-E con bemoles según tonalidad.
- `App.tsx` + `index.css`: vista de escenario — nota gigante con octava, afinador en cents, medidor LED, tarjeta de tonalidad (con bloqueo), acorde sugerido, campo armónico I–vii°, histograma y rastro de notas, pantalla completa, Wake Lock, overlay de errores con mensajes claros, responsive tablet/móvil.
- `main.tsx`: eliminado import de `React` sin usar (rompía `tsc -b`).

### Decisiones técnicas
- Histéresis de tonalidad: un nuevo tono debe ganar ~1.5 s seguidos para reemplazar al actual.
- Mediana de 5 lecturas para eliminar saltos de octava espurios; la nota se mantiene 450 ms tras el silencio.

```mermaid
flowchart LR
    A[🎤 getUserMedia<br/>sin AEC/NS/AGC] --> B[Highpass 60 Hz]
    B --> C[AudioWorklet<br/>ring 2048 / hop 1024]
    C -->|YIN f0, claridad, RMS| D[Engine: gating]
    D --> E[Mediana 5 → nota + cents]
    E --> F[Histograma PC<br/>decay 25 s]
    F --> G[Krumhansl → Tonalidad<br/>+ histéresis]
    G --> H[Campo armónico]
    E --> I[Acorde sugerido]
    H --> I
```

---

## 2026-11-06 — Reconocimiento de canción + letra que sigue al cantante

### Cambio
La app ahora intenta saber **qué canción se está cantando**, encuentra **en qué parte va** y muestra la letra (pequeña) debajo de la nota (grande).

Tres formas de reconocer:
1. **Por la letra (en vivo)** — Web Speech API transcribe lo que se canta; el fragmento se busca en **AudD `findLyrics`** (búsqueda por texto de letra). Los candidatos se verifican descargando su letra de **LRCLIB** y comparando con lo escuchado (`songScore` ≥ 0.3); si ninguno pasa, se muestran como "¿Es alguna de estas?".
2. **Huella de audio (tipo Shazam)** — botón «Identificar audio»: graba 9 s del micrófono (MediaRecorder) y los envía a **AudD recognize**. Devuelve canción + `timecode`, con lo que la letra sincronizada arranca en el punto exacto. Solo funciona con **grabaciones** (pista, radio, YouTube); una interpretación en vivo no tiene huella.
3. **Búsqueda manual** por título/artista (LRCLIB).

Seguimiento de la posición:
- Con letra sincronizada (LRC) hay un **reloj de canción** que avanza solo.
- Cada frase reconocida por voz se **alinea** con la letra (`alignLine`: bigramas + sesgo hacia la línea actual/siguientes para no saltar al primer coro) y **re-ancla** el reloj, corrigiendo diferencias de tempo en vivo.
- Si 3 frases seguidas no coinciden con la canción, se asume cambio de canción y se vuelve a buscar.
- Flechas ↑/↓ o PageUp/PageDown (pedal Bluetooth) mueven la letra manualmente; clic en la línea anterior/siguiente también.

### Archivos afectados
- Nuevos: `src/song/text.ts`, `lyrics.ts`, `matcher.ts`, `api.ts`, `speech.ts`, `useSongFollower.ts`, `SongBar.tsx`.
- `src/App.tsx` (barra de canción, letra bajo la nota, atajos de teclado, ajustes persistidos), `src/audio/engine.ts` (`mediaStream` getter), `src/index.css`.

### Decisiones técnicas
- Sin backend: AudD y LRCLIB aceptan CORS. AudD funciona **sin token con un límite diario**; el token opcional se guarda en `localStorage` (⚙ Ajustes).
- El reconocimiento de voz depende del navegador: **Chrome y Edge sí; Brave no** (bloquea el servicio de Google → error `network`). En Brave quedan la huella y la búsqueda manual. Nota: en Chrome el audio de voz se procesa en servidores de Google.
- La huella usa el mismo `MediaStream` del afinador (sin abrir otro micrófono). El reconocimiento de voz usa el micrófono predeterminado del sistema (la API no permite elegir dispositivo).
- LRCLIB no busca por texto de letra, solo por título/artista: por eso AudD hace el "texto → canción" y LRCLIB el "canción → letra con tiempos".
- Pendiente: acordes por línea (LRCLIB solo trae letra) y transposición automática del cifrado.

```mermaid
sequenceDiagram
    participant Mic as 🎤 Micrófono
    participant SR as Web Speech API
    participant App as useSongFollower
    participant AudD
    participant LRC as LRCLIB
    Mic->>SR: voz cantada
    SR->>App: "me llama a las aguas…"
    App->>AudD: findLyrics(q)
    AudD-->>App: candidatos (título, artista)
    App->>LRC: search(track, artist)
    LRC-->>App: letra LRC sincronizada
    App->>App: songScore ≥ 0.3 → canción
    loop cada frase
        SR->>App: texto
        App->>App: alignLine → línea actual, re-anclar reloj
    end
    Note over Mic,AudD: Alternativa: «Identificar audio» → 9 s → AudD recognize → timecode
```

---

## 2026-11-06 — Medleys (cambio automático de canción) + acordes transportados

### Problema
1. Una vez reconocida una canción, la app se quedaba en ella aunque empezaran otra (medleys en iglesias). El cambio solo se detectaba tras 3 frases largas seguidas sin coincidir, y el reloj seguía avanzando la letra vieja.
2. No había acordes: LRCLIB solo trae letra.

### Cambio
**Medleys**
- Tras cada frase reconocida se compara lo último cantado (2 frases) con la canción actual. Si no coincide (`songScore < 0.25`), se busca la siguiente **inmediatamente**:
  1. **Repertorio local** (`library.ts`): toda canción reconocida/elegida se guarda en `localStorage` (hasta 80). Se compara primero aquí: instantáneo, sin red y sin gastar consultas.
  2. Si no está, **AudD findLyrics** (máx. 1 consulta cada 3 s en modo medley).
  Se cambia si la candidata supera 0.35 y a la actual por +0.15. Si nada coincide en 25 s, se suelta la canción.
- Mientras lo cantado no coincide, el reloj de letra sincronizada se **congela** (no avanza letra equivocada).
- Fin de canción: si el reloj pasa el final y nadie la canta en 20 s, se suelta.
- Al cambiar de canción se "olvida" el 80 % del histograma de tonalidad (la nueva puede ir en otro tono) y se desbloquea el tono.
- UI: insignia «¿cambió?», aviso «Medley: de X a Y», historial del medley, candidatos visibles aunque haya canción.
- Prueba simulada (voz falsa): Océanos → Grande es tu fidelidad → Océanos, **cambio a la primera frase** de cada canción, usando solo el repertorio local.

**Acordes transportados**
- `chords.ts`: parser de cifrados "acordes encima de la letra" y ChordPro `[G]letra`, notación americana (C, Am7, Bb/D, F#m7b5) y latina (Do, Rem, Fa#m, Sib/Re). Ignora encabezados (Coro, Intro…), detecta líneas instrumentales.
- Tono original: Krumhansl sobre las notas de los acordes + peso del primer/último acorde; o manual.
- `transposeShift(original, cantado)`: semitonos −5..+6, tratando el relativo menor/mayor como el mismo tono.
- `mapLyricsToSheet`: empareja cada línea de LRCLIB con la línea del cifrado (similitud de palabras, orden monótono, coros repetidos).
- `ChordSheet.tsx`: editor (pegar cifrado, tono original auto/manual, enlace "Buscar cifrado"), guardado por canción en `localStorage`, render de acordes sobre la letra.
- La tarjeta "Acordes · transportados" muestra los acordes de la línea actual en grande, "Re Mayor → Mi Mayor (+2)" y botones − / auto / + para ajustar a mano.

### Archivos afectados
- Nuevos: `src/song/chords.ts`, `src/song/ChordSheet.tsx`, `src/song/library.ts`.
- `src/song/useSongFollower.ts` (detección de medley, repertorio local, fin de canción, mensajes de límite AudD), `src/song/lyrics.ts` (`raw`), `src/song/SongBar.tsx`, `src/App.tsx`, `src/index.css`.

### Decisiones técnicas
- **Límite de AudD sin token**: se agota rápido (unas decenas de búsquedas). Por eso el repertorio local va primero y el aviso pide el token en ⚙. Para un servicio completo con canciones nuevas, el token es necesario.
- Los cifrados no se descargan de sitios externos (sin API pública ni CORS, y con derechos de autor): el usuario pega el suyo una vez y queda guardado.

```mermaid
flowchart TD
    V[Frase reconocida] --> F{¿coincide con la canción actual?<br/>songScore últimas 2 frases}
    F -- sí --> AL[Alinear línea + re-anclar reloj]
    F -- no --> L{Repertorio local}
    L -- coincide --> SW[Cambiar canción<br/>aviso Medley]
    L -- no --> AD[AudD findLyrics → LRCLIB]
    AD -- mejor candidata --> SW
    AD -- dudoso --> C[Mostrar candidatos]
    F -- no por 25 s --> D[Soltar canción]
    SW --> K[Olvidar tono anterior]
    K --> T[Tono detectado vs tono original del cifrado → transponer]
```

---

## 2026-11-06 — Cuentas, grabación en vivo, biblioteca "mi tono", donaciones

### Cambio
- **Cuentas (Supabase, opcional)**: inicio de sesión con Google o enlace mágico al correo. Datos "local primero" (`src/lib/store.ts`) con sincronización automática al iniciar sesión (último cambio gana, borrados suaves). Sin configurar, la app funciona en modo local. Guía: `docs/CUENTAS_Y_PUBLICACION.md`; esquema + RLS: `supabase/schema.sql`.
- **Grabación en vivo** (`src/lib/recordings.ts`): botón ● REC en la barra superior. Graba el mismo micrófono (sin procesar, 128 kbps opus) en IndexedDB en trozos de 2 s (no se pierde si se cierra la pestaña). Marca automáticamente cada canción reconocida en la línea de tiempo. En Biblioteca → Grabaciones: escuchar, saltar a cada canción, renombrar, descargar, borrar, ver espacio usado. Aviso antes de cerrar la pestaña mientras se graba; se pide almacenamiento persistente.
- **Sesiones y medleys** (`src/lib/sessionTracker.ts`): cada canción reconocida se registra sola con hora, **tono en que se cantó** y **rango de notas** (percentiles 5–95 %). Una sesión agrupa lo tocado (nueva sesión tras 30 min sin canciones). ★ para guardar como medley; renombrar; vista **«Ensayar en mi tono»** con todos los cifrados del medley transportados.
- **Biblioteca → Canciones** (`src/views/SongDetail.tsx`): tono original, en qué tono se cantó (y rango), **Mi tono** con − / original / +, cifrado completo transportado (o letra), conteo de veces tocada.
- **Rango vocal** (Cuenta): prueba de 2 pasos (nota más grave y más aguda sostenidas). Con él, cada canción sugiere **el tono que mejor le queda a tu voz** (`src/lib/voice.ts`: desplaza el rango cantado hasta que quepa en el tuyo, permitiendo octava).
- **Donaciones PayPal no invasivas**: tarjeta en Cuenta + recordatorio tras grabar (máx. 1 cada 14 días). Ocultas con `VITE_STORE_BUILD=true` (reglas de App Store / Google Play).
- **Instalar app (PWA)**: botón «Instalar» (Android/escritorio) e instrucciones para iPhone.
- **Respaldo**: exportar/importar JSON de canciones, cifrados y medleys.
- Cifrados migrados de `lsa.sheets` al nuevo almacén sincronizable.
- `launch.json` fija el puerto 5174 (los datos del navegador dependen del puerto).

### Archivos
- Nuevos: `src/lib/{config,supabase,auth,store,recordings,sessionTracker,voice,install}.ts`, `src/views/{LibraryPanel,AccountPanel,SongDetail}.tsx`, `supabase/schema.sql`, `.env.example`, `docs/CUENTAS_Y_PUBLICACION.md`.
- Modificados: `src/App.tsx`, `src/song/ChordSheet.tsx`, `src/song/SongBar.tsx`, `src/index.css`, `package.json` (`@supabase/supabase-js`).

### Verificado (simulación en navegador)
Voz y micrófono simulados: REC → Océanos → Grande es tu fidelidad → detener. Resultado: sesión con las 2 canciones y la grabación vinculada; tono cantado de cada una (Re / Mi) con su rango; grabación de 21 s reproducible con marcadores en 0:02 y 0:13; prueba de rango vocal Re4–Re5; sugerencia de tono en la ficha.

### Pendiente
- Probar el login real (requiere el proyecto de Supabase).
- Apps nativas con Capacitor.

```mermaid
flowchart LR
    subgraph Dispositivo
      ST[store.ts<br/>localStorage] --- UI[Escenario / Biblioteca / Cuenta]
      IDB[(IndexedDB<br/>grabaciones)] --- UI
      TR[sessionTracker] --> ST
      REC[LiveRecorder] --> IDB
    end
    ST <-->|sync al iniciar sesión<br/>último cambio gana| SB[(Supabase<br/>profiles · songs · sessions<br/>RLS por usuario)]
```

---

## 2026-11-09 — Modo banda (JAM en vivo), bóveda de cifrados, servicios y enfoque de ministerio

### Cambio
**Ministerio / banda** (`src/band/`, `src/views/band/`, `supabase/bands.sql`)
- Crear un ministerio o unirse con **código de invitación** (o enlace `?unirse=CODIGO`, compartible por WhatsApp con el botón «Invitar»).
- Roles: director(a) de alabanza, voz principal, coros, guitarra acústica/eléctrica, bajo, piano/teclado, batería, percusión, cuerdas, vientos, sonido, multimedia.
- Integrantes: cada quien cambia su rol; los admins pueden quitar integrantes y renombrar.

**Modo JAM en vivo** (`src/band/jam.ts`)
- Quien dirige (el teléfono que escucha a la voz principal) pulsa «Dirigir JAM aquí»; los demás «Unirme a la JAM».
- Transmisión por **Supabase Realtime broadcast** (~35 ms de latencia medida): canción, línea actual y siguiente, acordes de la línea **ya transportados**, nota del bajo, tono, BPM y lista del servicio. Presencia: se ve quién está conectado y con qué rol.
- Latido cada 4 s + «hello» al entrar: quien llega tarde recibe el estado al instante.
- Vista según rol: **acordes** (guitarra, piano, director…), **bajo** (notas del bajo en grande, incluida la de acordes con «/»), **batería** (letra + BPM), **letra** (voz, coros, sonido) y **proyección** (multimedia: letra grande en negro, para el proyector).
- **Avisos del director**: Coro, Repetir, Puente, Final, Subir 🔥, Bajar 🙏 aparecen en grande en todas las pantallas.
- Con un servicio elegido: ⏮/⏭ para pasar de canción a mano, con el **tono acordado** del servicio; si la voz canta otra canción de la lista, el marcador avanza solo.

**Bóveda de cifrados** (modo ensayo)
- Cifrados en texto estilo LaCuerda/Cifraclub, compartidos y **editables por toda la banda** (se ve quién editó y cuándo; los cambios llegan en tiempo real vía `postgres_changes`).
- Visor con transporte −½/+½, tamaño de letra, **descarga .txt** e **imprimir / PDF**. El transporte respeta las columnas de los acordes y escribe ♭/♯ según el tono.
- «Subir mis cifrados»: copia los cifrados de la biblioteca personal a la bóveda.
- Las canciones de la bóveda también se **reconocen por voz** (alabanzas propias que no están en internet) y su cifrado tiene prioridad en el escenario.
- Copia local de la bóveda para funcionar con mala señal.

**Servicios y ensayos**
- Servicio / ensayo / evento con fecha, lista ordenada (↑↓), **tono por canción** y notas («coro x2»).
- **Modo ensayo**: todos los cifrados del servicio seguidos, cada uno en su tono. Descargar todo en un .txt o imprimir.
- «Usar en la JAM»: dirige la JAM con esa lista.

**Enfoque cristiano**: subtítulo «Para ministerios de alabanza», lenguaje de ministerio/servicio, versículos (Salmo 33:3, Salmo 100:2), proyección de letras, descripción de la app.

### Verificado
- Realtime broadcast entre dos clientes con la clave pública: 3/3 mensajes, ~34 ms.
- JAM real en dos pestañas (anfitrión simulado → integrante): canción, tono, BPM, acordes sobre la letra, presencia («Ana · dirige», «Luis»), lista del servicio; vistas de guitarra, bajo («La Sol#» para La – Mi/Sol#) y proyección.
- Transporte de cifrado completo Sol → La♭ con bemoles y columnas alineadas.
- **No verificado** (requiere cuentas reales): crear/unirse a banda, guardar en bóveda/servicios. Depende de ejecutar `supabase/bands.sql`.

### Decisiones técnicas
- Canal de JAM `jam:<bandId>` (UUID no adivinable). Es un canal *broadcast* público: suficiente para una banda; para aislarlo del todo se pueden activar canales privados de Realtime con políticas en `realtime.messages`.
- Acordes transportados por quien dirige y enviados ya escritos: los integrantes no necesitan tener el cifrado ni la misma notación.
- Envíos limitados a 4/s cuando solo cambia la nota; los cambios de línea/canción salen al instante.

```mermaid
sequenceDiagram
    participant V as 🎤 Voz (dirige)
    participant RT as Supabase Realtime<br/>jam:bandId
    participant G as 🎸 Guitarra
    participant B as 🎸 Bajo
    participant P as 📽 Proyección
    V->>V: reconoce canción + línea, transporta acordes
    V->>RT: state {canción, línea, acordes, bajo, tono, lista}
    RT-->>G: acordes sobre la letra
    RT-->>B: notas del bajo
    RT-->>P: letra grande
    V->>RT: cue «Coro»
    RT-->>G: aviso en pantalla
    G->>RT: hello (entra tarde)
    RT-->>V: hello
    V->>RT: state completo
```

---

## 2026-11-09 — Arreglo: «function gen_random_bytes(integer) does not exist» al crear banda

- **Causa**: `create_band` usaba `gen_random_bytes` (extensión pgcrypto). En Supabase las extensiones viven en el esquema `extensions`, y la función tenía `search_path = public`, así que no la encontraba.
- **Arreglo**: el código de invitación se genera con `random()` sobre un alfabeto sin caracteres confusos (sin 0/O, 1/I/L). Ya no se necesita ninguna extensión.
- Archivos: `supabase/bands.sql` (corregido), `supabase/fix_create_band.sql` (solo la función, para aplicar el arreglo sin repetir todo).

---

## 2026-11-09 — Agregar canciones a la bóveda: pegado inteligente, búsqueda e importación de archivos

### Decisión: no se descarga automáticamente de LaCuerda / Cifra Club
Se evaluó "jalar" cifras automáticamente de esos sitios y se descartó:
- Las letras y cifrados tienen derechos de autor y los términos de esos sitios prohíben copiarlos de forma automatizada (scraping). Hacerlo desde la app, para todos sus usuarios, expone el proyecto a reclamos y a la baja del hosting.
- No tienen API ni CORS; habría que raspar su HTML desde un servidor, y bloquean accesos automáticos y cambian su página con frecuencia.

En su lugar, la persona de la banda busca la canción, **copia y pega** (uso privado de su ministerio) y la app hace el resto.

### Cambio
- `src/song/importSheet.ts`:
  - `cleanPastedSheet`: quita tablaturas (`E|---`), «Afinación», «Capo», «Composição», «Ver tradução», «Imprimir», avisos, etc.; detecta **tono** (`Tom: G`, `Tono: Sol`, `Key: D`), **BPM**, **título y autor** (`Título - Autor` o dos primeras líneas).
  - `parseChordProFile`: archivos ChordPro (`{title}`, `{artist}`, `{key}`, `{tempo}`, `{soc}`/`{eoc}`, `{comment}`) → formato de la app. Compatible con exportaciones de **CCLI SongSelect** (fuente con licencia para iglesias), OnSong, etc.
  - `searchLinks`: búsqueda en LaCuerda, Cifra Club y Google (se abre en el navegador).
- Editor de la bóveda: botones 🔎 LaCuerda / Cifra Club / Google, **pegado inteligente** (al pegar en el campo vacío se limpia y se llenan título/autor/tono/BPM sin pisar lo ya escrito) y «🧹 Limpiar formato».
- Bóveda: «📂 Importar archivos» — varios `.cho/.chordpro/.pro/.txt` a la vez; omite los que ya existen.
- `chords.ts`: cualquier `[Algo]` suelto que no sea acorde (p. ej. `[Primera Parte]`) cuenta como sección.

### Verificado
- Pegado simulado de una cifra estilo Cifra Club en el editor: título «Santo Santo Santo», autor «Himno», tono Re Mayor detectados; tablatura y textos del sitio eliminados; 12 acordes reconocidos.
- ChordPro con `{soc}`, `{comment}`, `{key}`, `{tempo}` convertido correctamente.

---

## 2026-11-09 — Arreglo: acordes como «LA», «MI», «RE» no se reconocían en algunas cifras

- **Síntoma**: en «Te vengo a decir» unas líneas de acordes (`LA … MI`) salían como letra (en blanco, sin transportar) y otras (`La Mi La`) sí.
- **Causa**: el texto copiado de páginas web trae caracteres invisibles (espacios de ancho cero `U+200B`, guiones suaves) o letras de ancho completo (`ＬＡ`). A la vista son iguales, pero «LA» + carácter invisible ya no es un acorde. Las mayúsculas no eran el problema (`LA`, `SOL`, `DO#m`, `SIb` se reconocen bien).
- **Arreglo**: `normalizeSheetText` (`src/song/chords.ts`) normaliza antes de leer, mostrar o transportar: NFKC (ancho completo → normal), elimina caracteres de ancho cero y convierte espacios especiales en espacios normales. También se aplica al pegar en el editor. Las cifras ya guardadas se corrigen solas al mostrarse, sin volver a pegarlas.

---

## 2026-11-09 — Modo práctica tipo Guitar Hero (bajo) con pista, puntaje, arreglos y grabación

### Cambio
**🎮 Práctica** (botón arriba, o «🎮 Practicar» en cualquier canción de la bóveda):
- Eliges canción (bóveda o biblioteca), **estilo**, BPM, tono (−½/+½), compases por acorde y qué parte practicar.
- **Estilos** (`src/practice/styles.ts`): Norteña (polka 2/4, **primera y quinta abajo** como el tololoche), Vals norteño/ranchera (3/4), Cumbia (con güiro), Rock, Balada, Alabanza/pop. Cada uno con su batería, «pam» de acordes (acordeón, guitarra, piano u órgano sintetizados) y patrón de bajo.
- **Pista sintetizada** con Web Audio (sin archivos de audio): bombo, tarola, hi-hat, güiro, aplausos, acordes y **bajo guía** opcional. Cuenta de entrada de un compás.
- **Carretera tipo Guitar Hero** (`Highway.tsx`, canvas): un carril por cuerda (Sol arriba, Mi abajo, como tablatura), cada nota con su **traste** y nombre, acordes arriba, línea de golpe; las notas se pintan verde (perfecta/bien) o rojo (fallada); puntos de lo que tocaste (cian = nota propia).
- **Escucha del bajo** por la interfaz de audio: detector con `processorOptions` para bajo (análisis a 24 kHz, ventana de 85 ms → llega al Mi grave de 41 Hz; <1 ms por análisis). Cada lectura trae su instante exacto en el reloj del AudioContext (el mismo que programa la pista).
- **Calificación**: perfecta (±80 ms), bien (±200 ms), fallada; la nota cuenta sin importar la octava. Racha, puntaje y estrellas.
- **Tus arreglos**: las notas que tocas fuera de la línea base no cuentan como error; se reportan como «del acorde» (arpegios, octavas) o «de paso / adornos».
- **Tiempo**: te dice si te adelantas o atrasas (ms promedio) y ofrece **ajustar la latencia** automáticamente.
- **Grabación** de tu toma mezclada con la pista (queda en Biblioteca → Grabaciones) e **historial** de prácticas con tu mejor puntaje por canción y estilo.

### Detección de ataques (lo más delicado)
- En notas cortas de bajo la «claridad» de YIN es moderada (0.4–0.7) porque la ventana atrapa el ataque. Exigir 0.72 perdía notas buenas → ahora una nota es válida si **dos lecturas seguidas coinciden** (claridad ≥ 0.35).
- Nota nueva = cambio de tono confirmado, o la misma nota con **golpe de energía** (re-pulsar). Se ignoran los «saltos de octava» del detector justo tras el ataque y el parpadeo de claridad mientras la nota se apaga.

### Verificado (bajista virtual: micrófono simulado que toca la línea a tiempo)
- 28 notas, 2 saltadas a propósito, 2 notas de paso: **26 perfectas, 2 falladas (exactamente las saltadas), 2 notas propias «de paso»**, 93 %, «Vas a tiempo».
- Tocando todo 120 ms tarde: 28 «Bien», 0 perfectas, «Te atrasas ~99 ms» + sugerencia de ajustar latencia.
- Grabación de la toma reproducible desde los resultados.
- **No verificado con un bajo real**: la detección se probó con sonido sintético; con instrumento real puede requerir ajustar la latencia (el propio modo lo sugiere).

### Archivos
- Nuevos: `src/practice/{styles,timeline,engine,history}.ts`, `src/views/practice/{PracticePanel,Highway}.tsx`.
- Modificados: `src/audio/pitchWorklet.ts` (opciones por instancia, diezmado, marca de tiempo), `src/App.tsx`, `src/views/band/Vault.tsx`, `src/index.css`.

```mermaid
flowchart LR
    S[Cifrado] --> TL[timeline: acordes + bajo esperado<br/>cuerda/traste + golpes]
    ST[Estilo: norteña, cumbia…] --> TL
    TL --> SCH[Programador Web Audio<br/>batería · acordes · bajo guía]
    SCH --> OUT[🔊 Pista]
    BASS[🎸 Bajo → interfaz] --> DET[Detector bajo 24 kHz<br/>+ instante exacto]
    DET --> ON[Ataques: 2 lecturas estables<br/>o golpe de energía]
    ON --> J{¿Nota esperada<br/>±200 ms?}
    J -- sí --> HIT[Perfecta / Bien]
    J -- no --> ARR[Nota propia: acorde / de paso]
    OUT --> REC[Grabación: pista + tu toma]
    BASS --> REC
```

---

## 2026-11-09 — Práctica: letra tipo karaoke junto con los acordes

- En la pantalla de práctica, arriba de la carretera, se muestra la **línea actual de la letra con sus acordes encima** (transportados), y debajo la línea que sigue.
- Lo ya tocado se apaga, el tramo del acorde que suena se ilumina y **se va llenando** de izquierda a derecha según avanza el compás; las líneas instrumentales se ven como acordes sueltos.
- `timeline.ts`: cada acorde guarda su línea de letra (`lineIdx`) y su posición en ella (`posInLine`); `Timeline.lines` trae la letra con los acordes ya transportados.
- El texto antes del primer acorde se une a su tramo (no queda un pedacito suelto).
- Verificado en el navegador: en el pulso 4.5 se ilumina «ngo a decir» bajo «Mi» y «Te vengo a decir, te ve» (bajo «La») queda apagado; en el pulso 8.5 cambia a «Que yo te amo a ti».

---

## 2026-11-11 — 🎚 Pistas: separar una canción de YouTube en instrumentos, sacar sus notas y practicar sobre la original

Inspirado en [stemkit](https://github.com/danielravina/stemkit). Stemkit es una app de escritorio (Electron + Python), así que no se puede incrustar en la página; se replicó su mismo flujo con un **motor local** al que la página se conecta.

### Qué hace
- **Enlace de YouTube → pistas**: voz, batería, bajo y otros (4 pistas) o además guitarra y piano (6 pistas). También acepta un archivo de audio propio.
- **Notas automáticas**: tempo, tono, acordes por compás, notas del bajo (con cuerda y traste) y melodía de la voz. Con la letra sincronizada de LRCLIB se arma un **cifrado con los acordes sobre la letra**.
- **Mezclador**: volumen, silencio (M) y solo (S) por pista, formas de onda con clic para saltar, repetición de un tramo A–B y atajos (Sin bajo, Karaoke, Bajo + batería…).
- **Editar pista**: cambiar el tono (±6 semitonos) sin cambiar la velocidad y la velocidad (50–125 %) sin cambiar el tono; acordes y notas se transportan solos.
- **Biblioteca**: cada canción queda guardada en el dispositivo (IndexedDB) y se puede practicar sin el motor y sin internet. El cifrado se guarda además en Biblioteca → Canciones (y por tanto sirve en 🎮 Práctica).
- **Descarga**: ZIP con la mezcla (con tus volúmenes y, si hay, solo el tramo A–B), un MP3 por instrumento, `notas.txt`, `cifrado.txt` y `notas.mid`.

### Decisiones técnicas
- La separación (Demucs/PyTorch) y la descarga (yt-dlp) no pueden correr en Vercel ni en el navegador: viven en `stem-server/` (FastAPI en `127.0.0.1:8765`). Solo acepta peticiones de la app publicada y de `localhost`, y solo enlaces de YouTube de hasta 15 min.
- Todo el entorno (Python 3.11 vía `uv`, ffmpeg de `imageio-ffmpeg`, modelos) queda dentro de `stem-server/` y fuera de git.
- Análisis con `librosa`: pulsos sobre la batería, acordes mayor/menor por pulso (cromagrama + Viterbi, con el bajo empujando la fundamental), tono por Krumhansl, bajo y melodía con pYIN.
- Reproductor: todas las pistas se decodifican y arrancan en el mismo instante del `AudioContext` (sincronía exacta).
- Vite ya no vigila `stem-server/` (bloqueaba la carpeta de datos en Windows).

### Límites conocidos
- Los acordes y notas son una **estimación**: solo mayores/menores (sin 7ª ni inversiones), compás asumido de 4/4 y el tempo puede salir a la mitad o al doble.
- No verificado desde la página publicada en Vercel (solo en `localhost`); Chrome puede pedir permiso para acceder a la red local.
- No hay puntaje en esta pantalla: muestra tu nota en vivo contra la esperada, pero la calificación sigue siendo la de 🎮 Práctica.

### Archivos
- Nuevos: `stem-server/{server.py,analyze.py,requirements.txt,instalar.bat,iniciar.bat,actualizar-youtube.bat,README.md}`, `src/stems/{api,db,player,notes}.ts`, `src/views/stems/{StemsPanel,NoteRoad}.tsx`.
- Modificados: `src/App.tsx` (botón y panel «Pistas»), `src/index.css`, `vite.config.ts`, `.gitignore`.

```mermaid
flowchart LR
    YT[Enlace de YouTube] --> DL[yt-dlp + ffmpeg]
    DL --> DM[Demucs en GPU<br/>voz · batería · bajo · …]
    DM --> AN[Análisis: tempo, tono,<br/>acordes, bajo, melodía]
    DM --> MP3[MP3 por pista]
    AN --> WEB[Página: 🎚 Pistas]
    MP3 --> WEB
    WEB --> IDB[(Biblioteca local<br/>IndexedDB)]
    WEB --> MIX[Mezclador · tramo A–B · tono/velocidad]
    WEB --> ZIP[ZIP: mezcla + pistas + notas + MIDI]
    LRC[LRCLIB: letra sincronizada] --> WEB
```

---

## 2026-11-11 — Recorrido de bienvenida y aviso de «Pistas» en el celular

### Recorrido de bienvenida
- La primera vez que alguien abre la app se muestra un recorrido de 14 pasos que ilumina cada parte (nota y afinador, tonalidad, acordes, campo armónico, reconocimiento de canción, REC, Banda, Biblioteca, Práctica, Pistas, Cuenta y ajustes) y explica para qué sirve.
- Se recuerda en el dispositivo (`lsa.tour.done`): no vuelve a salir solo. Se puede repetir con el botón **?** de la barra superior. No aparece al llegar por un enlace de invitación (`?unirse=`).
- Se puede saltar, ir atrás y manejar con teclado (← → Enter, Esc). Mientras está abierto se oculta el aviso de micrófono para que se vea la pantalla.
- La tarjeta se coloca debajo, arriba o a un lado del elemento según quepa; en el celular se ajusta al ancho de la pantalla.

### Pistas en el celular
- Queda claro que **no funciona en el celular**: al abrir 🎚 Pistas desde un teléfono sin motor se muestra «En el celular todavía no está disponible» y se oculta el formulario de YouTube. El recorrido y el README del motor dicen lo mismo.
- Pendiente (idea): pasar las pistas ya separadas de la PC al celular por la red local con un código QR.

### Archivos
- Nuevo: `src/views/Tour.tsx`.
- Modificados: `src/App.tsx` (marcas `data-tour`, botón «?»), `src/views/stems/StemsPanel.tsx`, `src/index.css`, `stem-server/README.md`.

---

## 2026-11-11 — Práctica automática con la pista original e instalador del Motor de pistas

### Práctica: «Original (automático)»
- Si la canción elegida ya se separó en 🎚 Pistas, Práctica ofrece (y elige por defecto) **Original (automático)**: suena la grabación real sin el bajo, a su tempo y en su tono, y las notas a tocar son las que toca el bajo en ella. No hay que escoger estilo, BPM ni compases.
- El «bajo guía» en este modo es el bajo original de la grabación. Hay puntaje, racha, grabación de la toma y karaoke con la letra sincronizada, igual que en los estilos.
- Las canciones separadas aparecen en la lista aunque no tengan cifrado, marcadas «🎚 con pista original». Desde Pistas hay un botón **🎮 Practicar con puntaje**.
- Con un estilo sintético, el BPM inicial ahora es el tempo real detectado de la canción.
- `engine.ts` reproduce los MP3 de la pista en el mismo reloj que la detección; `trackTimeline.ts` arma la línea de tiempo (en segundos) desde el análisis.
- Probado alimentando el detector con el bajo real de la canción: 11 de 14 notas acertadas en los primeros 37 s. **No probado con un bajo en vivo.**
- Límite: las notas esperadas dependen de la transcripción automática, que se salta notas y a veces se equivoca; lo que toques de más cuenta como «nota propia», no como error.

### Motor de pistas pensado para el usuario final
- Causa de la alerta: la página publicada (HTTPS) intentaba conectarse al motor en la PC y **el navegador lo bloquea** hasta que se le da permiso («Acceso a la red local» en Chrome/Edge, «Acceso a localhost» en Brave). El mensaje culpaba a un `.bat` que el usuario final no tiene.
- La pantalla sin motor ahora explica qué es, ofrece **Descargar el instalador** (lo sirve la propia página en `/motor/`), los 3 pasos, los requisitos y qué hacer si el navegador bloquea la conexión. Si el permiso está denegado, lo dice arriba con los pasos para permitirlo.
- `stem-server/instalador-web.bat`: instala el motor en `%LOCALAPPDATA%\LiveStageAssistant\motor`, sin necesitar el código del proyecto, y crea el acceso directo «Motor de pistas» en el escritorio.
- `scripts/sync-motor.mjs` (antes de `dev` y `build`) copia el motor a `public/motor`.
- **No probado de punta a punta**: se verificó la descarga de archivos y el lanzador, no la instalación completa de 3 GB en una PC limpia.
- Sigue siendo solo para Windows y no sirve en el celular.

---

## 2026-11-23 — 📖 Himnario «Himnos de Gloria y Triunfo» (offline, para músicos)

### Qué se agregó
- Botón **📖 Himnario** en la barra: lista del 1 al 329, búsqueda por número (Enter abre el himno) o por palabras de la letra (sin importar acentos), pestañas **Todos / Con letra / ★ Favoritos / Lista del culto** (con orden ↑↓).
- **Visor del himno**: pantalla completa, pantalla siempre encendida (Wake Lock), **desplazamiento automático** con cuenta regresiva y velocidad guardada por himno (🐢/🐇, ↑/↓), tocar la letra pausa/sigue, barra de progreso.
- **Acordes resaltados** (grandes, en color y con brillo; subrayados en tema claro), modo **Solo acordes** (compases para el músico), modo **Solo letra** (para proyector), tema **Claro** para exteriores, resumen de los acordes del himno arriba.
- Transponer por medio tono, **capo** (muestra las figuras y en qué tono suena), notación Do‑Re‑Mi / C‑D‑E, tamaño de letra A−/A+. **Todos los ajustes quedan guardados** (en las apps de Play Store el tamaño de letra se reinicia).
- Pedales Bluetooth y teclado: PageDown/PageUp avanzan pantalla, ←/→ himno anterior/siguiente, espacio inicia/pausa, F pantalla completa.
- **Simplificación** (`src/hymnal/model.ts`): el coro repetido se escribe una vez y luego aparece «↻ Coro ×N»; si las estrofas tienen la misma progresión (o no traen acordes), los acordes van solo en la primera y las demás dicen «acordes de Estrofa 1». Con «Simplificado» apagado, los acordes se **proyectan** palabra por palabra en todas las estrofas.
- **🎤 Escenario**: manda el himno al escenario de AutoTune con coros completos y acordes en todas las estrofas, para usar el tono en vivo y la letra que sigue al cantante.
- Editor por himno (pegar, 🧹 Limpiar pegado de LaCuerda/Cifra Club/AcordesWeb, tono y BPM) y **Importar** (.json de respaldo, .txt/.cho sueltos con el número en el nombre, o un .txt con muchos himnos separados por `### 12 Título`). **⤒ Respaldo .json** para pasar el himnario a otro músico o al celular.

### La app no trae las letras
- Los textos y la compilación del himnario son de Editorial Vida y los cifrados de esos sitios son aportes de sus usuarios con sus propios términos; no se copiaron. Cada iglesia carga los himnos que tiene derecho a usar. Ver `docs/HIMNARIO.md`.

### Arreglo en el lector de cifrados (afecta a toda la app)
- `SECTION_RE` en `src/song/chords.ts` tomaba como encabezado **cualquier línea que empezara** con «Solo», «Final», «Primera», «Segunda», «Tercera», «Parte», «Coro»… y la borraba (p. ej. «Solo Cristo me salva»). Ahora solo es encabezado si la palabra va sola («Coro», «Estrofa 2», «Primera parte:», «Coro x2», «Intro: G D»).

### Archivos
- Nuevos: `src/hymnal/model.ts`, `src/hymnal/hymnStore.ts`, `src/hymnal/HymnViewer.tsx`, `src/hymnal/HymnalPanel.tsx`, `docs/HIMNARIO.md`, `docs/himnario-plantilla.txt`.
- Modificados: `src/App.tsx` (vista `hymnal`, botón y `sendHymnToStage`), `src/song/chords.ts`, `src/index.css`.

### Probado
- En el navegador con un himno de prueba (estrofas numeradas, coro repetido, estrofas sin acordes): secciones, «↻ Coro», proyección de acordes, transposición Sol→La, cuenta regresiva + desplazamiento, y envío al escenario. `npm run build` pasa.
- **No probado**: pedal Bluetooth real, Wake Lock en un celular, importación masiva con archivos reales, APK.

---

## 2026-11-23 — Himnario: «🧹 Limpiar pegado» reconoce encabezados escritos a mano

- Antes, al pegar con encabezados como «1ra estrofa», «2da estrofa» o «Coro», el botón no cambiaba nada y «1ra estrofa» se quedaba como si fuera letra.
- Nuevo `normalizeHymnText` (`src/hymnal/model.ts`), que convierte «1ra/2da/3ra estrofa», «1° estrofa», «Primera estrofa», «Estrofa 2», «(Verso 3)», «Coro:», «Estribillo» y «Coro x2» a `[Estrofa N]` / `[Coro]`. El visor lo aplica siempre, aunque no se pulse Limpiar.
- Limpiar ahora reescribe el texto en el formato estándar, deja una línea en blanco antes de cada sección y avisa qué encontró («Listo: Estrofa 1 · Coro · Estrofa 2 · Estrofa 3»).
- Probado con un himno pegado con esos encabezados: reconoce las 4 secciones y las estrofas 2 y 3 toman los acordes de la 1.

---

## 2026-12-01 — Fase 1: la app se ordena por secciones (Preparar · En vivo · Ensayar)

### Por qué
La app empezó como una sola pantalla (el escenario) y cada función nueva agregó un botón arriba: llegó a tener 13 controles mezclados (navegación, micrófono, notación, REC…). Además, el micrófono se pedía al abrir la página aunque solo se fuera al Himnario.

### Qué cambió para quien la usa
- **Menú por secciones**: a la izquierda en la compu y abajo en el celular (Inicio · Repertorio · Escenario · Himnario · Más).
  - **Preparar**: Repertorio (canciones, medleys), Himnario, Servicios, Pistas.
  - **En vivo**: Escenario, Banda y JAM.
  - **Ensayar**: Práctica, Grabaciones.
  - Cuenta y ajustes · Ayuda.
- **Inicio**: saludo, accesos rápidos, lo que está activo (micrófono, canción, REC, JAM), el **próximo servicio** de la banda (con «Dirigir JAM con esta lista») y una tarjeta por sección con para qué sirve. También muestra lo que viene («En camino»: Biblia, Proyección, letra sincronizada, app para la compu).
- **«Cómo se usa»** en cada sección: para qué sirve, paso a paso, consejos y «Si algo no funciona». **Ayuda** junta todas las guías y preguntas frecuentes, y repite el recorrido de bienvenida.
- **Recorridos**: el de bienvenida ahora explica el menú (7 pasos); el del Escenario (nota, tono, acordes…) se abre desde su «Cómo se usa».
- **Escenario**: sus controles (REC, nivel, micrófono, Do/C, ↺, ⛶) quedan solo en el Escenario. Si falla el micrófono, el aviso tapa solo el escenario, no el menú.
- **Micrófono solo cuando hace falta**: se enciende al entrar a Escenario o Práctica, al medir el rango vocal o al dirigir la JAM. Una vez encendido sigue escuchando aunque cambies de sección: la JAM sigue transmitiendo y la grabación sigue corriendo (el menú lo indica con «en vivo», el cronómetro de REC y «JAM · n»). El reconocimiento por voz también espera a que se pida el micrófono.
- **Servicios** salió de Banda y es su propia sección; Banda y JAM queda con la bóveda, los integrantes y los botones de la JAM. **Grabaciones** salió de la Biblioteca.
- Cada sección tiene su propia dirección (`#/escenario`, `#/himnario`…): se puede guardar en favoritos y el botón «atrás» funciona. Los enlaces viejos (`?vista=himnario`, `?unirse=CODIGO`) siguen funcionando.
- Práctica y Pistas se cargan solo al abrirlas (la app arranca más ligera).

### Archivos
- Nuevos:
  - `src/app/sections.ts` (secciones y navegación por `#/`), `src/app/Shell.tsx` (menú, encabezado de sección, celular), `src/app/HelpButton.tsx`, `src/app/shell.css`.
  - `src/live/LiveProvider.tsx` (todo el estado en vivo que antes estaba en `App.tsx`), `src/live/controls.tsx` (selector de micrófono y Do/C).
  - `src/views/stage/StageView.tsx` (la pantalla del escenario), `src/views/home/HomeView.tsx`, `src/views/help/HelpView.tsx`.
  - `src/help/guides.ts` (todas las instrucciones en un solo lugar), `src/help/HelpDrawer.tsx`, `src/views/panelEmbed.ts`.
  - `docs/APP_ESCRITORIO.md` (análisis de la app de escritorio en Rust).
- Modificados: `src/App.tsx` (ahora solo junta `LiveProvider` + `Shell`), `src/main.tsx`, `src/views/LibraryPanel.tsx` (`Panel` incrustado, pestañas por sección), `src/views/band/BandPanel.tsx` (modo `services`/`band`), `src/hymnal/HymnalPanel.tsx` (usa `Panel`), `src/views/Tour.tsx` (recorrido general y del escenario), `src/views/AccountPanel.tsx` (pide el micrófono al medir el rango), textos en `PracticePanel`, `StemsPanel`, `NewSong`.

### Decisiones técnicas
- **Dos contextos**: `useLive()` trae todo (cambia con cada nota, ~47 veces por segundo) y `useLiveStatus()` solo lo que cambia poco (notación, micrófono, REC, JAM, sesión). El menú y las secciones usan el segundo, así no se vuelven a dibujar con cada nota.
- **Paneles incrustados**: los paneles existentes (`Panel`) se muestran dentro de la sección cuando están bajo `PanelEmbed` (sin fondo oscuro, sin «cerrar», sin título propio). Fuera de él siguen funcionando como ventana.
- **Navegación con `#/`** en lugar de rutas de servidor: funciona igual en Vercel, en la app instalada (PWA) y en una futura app de escritorio (Tauri) sin configurar nada.
- Las instrucciones viven en `src/help/guides.ts`: la tarjeta de Inicio, «Cómo se usa» y Ayuda leen de ahí.

### Verificado (navegador, micrófono simulado)
- Recorrí Inicio, Repertorio, Himnario, Servicios, Pistas, Banda, Grabaciones, Cuenta y Ayuda: ninguna enciende el micrófono ni el reconocimiento de voz. Al entrar al Escenario se encienden los dos (Práctica también lo pide, por diseño; no se midió).
- Con una voz simulada que canta la escala de Sol: nota Sol4, 392 Hz, «Sol Mayor» y el campo armónico; al ir a Repertorio el menú sigue marcando «en vivo» y al volver la tonalidad sigue ahí.
- «Cómo se usa» del Escenario y su recorrido; Inicio, menú «Más» y Escenario en el celular (375 px); `npm run build` pasa.
- **No verificado**: secciones con cuenta real (Servicios, Banda, JAM) ni con micrófono real; la vista de la JAM para integrantes no cambió.

```mermaid
flowchart TB
    APP[App.tsx] --> LP[LiveProvider<br/>micrófono · tono · canción · REC · JAM]
    LP --> SH[Shell: menú por secciones]
    SH --> INI[🏠 Inicio]
    SH --> PRE[Preparar<br/>Repertorio · Himnario · Servicios · Pistas]
    SH --> VIV[En vivo<br/>Escenario · Banda y JAM]
    SH --> ENS[Ensayar<br/>Práctica · Grabaciones]
    SH --> SIS[Cuenta y ajustes · Ayuda]
    G[help/guides.ts] -.-> INI
    G -.-> HB[«Cómo se usa» de cada sección]
    G -.-> SIS
```

---

## 2026-12-01 — Fase 2: 📜 Biblia (versiones en XML, citas, búsqueda y comparación)

### Qué se agregó
- Sección **Biblia** en *Preparar* (y su «Cómo se usa», tarjeta en Inicio y pregunta en Ayuda).
- **Reina-Valera 1909** (dominio público) incluida: se instala con un clic (≈1.3 MB) y queda en el dispositivo; después funciona sin internet.
- **Importar versiones** en los formatos de OpenLP: **OSIS, Zefania, OpenSong y USFX**, con detección automática del formato y de la codificación. Antes de guardar se revisan nombre, abreviatura y derechos, con un versículo de ejemplo.
- **Citas en español**: «Juan 3:16», «Jn 3.16-18», «1 Co 13:4-7», «Salmo 23», «Primera de Juan 4:8», «Mt 5:3-12; 6:9-13», «Hch 2:1-3:5», «Judas 3»… La cita abre el capítulo con los versículos resaltados.
- **Búsqueda por palabras** en toda la versión, sin importar acentos («jehova pastor»), o frase exacta entre comillas («"no temas"»), con las palabras resaltadas.
- **Leer**: elegir libro y capítulo, ◀ ▶ y flechas del teclado, tamaño de letra A−/A+.
- **Seleccionar y copiar** versículos (Mayús + clic para un tramo): se copian con la cita y la versión.
- **Comparar** dos versiones lado a lado (en el celular, una debajo de la otra).
- **Versiones**: renombrar, borrar y «⤓ Respaldo» (.json) para pasarla a otro dispositivo.

### Decisiones técnicas
- Lector XML propio por eventos (`src/bible/xml.ts`): las Biblias pesan 5–15 MB y así no se arma el árbol completo; funciona igual en el navegador y en Node.
- Todo formato se convierte a un `BiblePack` (libros → capítulos → versículos). Se guarda en IndexedDB (`lsa-biblias`) un registro por capítulo; para buscar palabras se carga la versión completa en memoria una vez.
- La RV1909 se convirtió del USFX de open-bibles con `scripts/build-bible-pack.mjs`, que usa los mismos lectores de la app (cargados con Vite). Se sirve desde `public/biblias/` y no entra en la caché inicial de la PWA.
- Solo se guardan los 66 libros; los demás se informan al importar.
- Ver `docs/BIBLIA.md`.

### Archivos
- Nuevos: `src/bible/{books,xml,formats,reference,search,store}.ts`, `src/views/bible/{BiblePanel.tsx,bible.css}`, `public/biblias/rv1909.json`, `scripts/build-bible-pack.mjs`, `docs/BIBLIA.md`.
- Modificados: `src/app/sections.ts`, `src/app/Shell.tsx` (sección cargada al abrirla), `src/help/guides.ts`, `src/views/home/HomeView.tsx`.

### Verificado (navegador)
- RV1909 convertida: 66 libros, 1,189 capítulos y 31,087 versículos, sin versículos vacíos. Instalación en la app: ~0.3 s.
- Archivos de prueba de cada formato: Zefania (con notas, estilos, entidades y un libro deuterocanónico omitido), OSIS con marcas `sID`/`eID` y OSIS con versículos contenedor, OpenSong y un Zefania en ISO-8859-1. Un archivo que no es Biblia da un mensaje claro.
- 23 citas de ejemplo (incluidas «Mc 16:15» → Marcos, «Flm 1:6» → Filemón y una inválida «Juan 3:20-16»).
- «1 Co 13:4-7» resalta 4–7; «"no temas"» encuentra 49 versículos; «Hch 2:1-3:5» resalta hasta el 2:47; «Abdías 5» y «Judas 3-4» abren el versículo; copiar; importar una segunda versión y compararla; borrarla. Celular (375 px). `npm run build` pasa.
- **No verificado**: archivos reales de OSIS/Zefania/OpenSong de otras fuentes (solo los de prueba y el USFX de la RV1909).

```mermaid
flowchart LR
    XML[Archivo XML<br/>OSIS · Zefania · OpenSong · USFX] --> DET[detectFormat]
    RV[public/biblias/rv1909.json] --> PACK
    DET --> SAX[xml.ts: lector por eventos]
    SAX --> PACK[BiblePack<br/>libros → capítulos → versículos]
    PACK --> IDB[(IndexedDB<br/>un registro por capítulo)]
    IDB --> READ[Leer · comparar]
    IDB --> FIND[Buscar palabras]
    Q[«1 Co 13:4-7»] --> REF[reference.ts] --> READ
```

---

## 2026-12-01 — Fase 3: 📽 Proyección (tipo OpenLP)

### Qué se agregó
- Sección **Proyección** en *En vivo*, con su «Cómo se usa».
- **Orden del servicio** con canciones (Repertorio, bóveda de la banda), himnos (Himnario), pasajes de la Biblia (con cita: «Juan 3:16-18», «Salmo 23») y avisos (texto libre). También **«⛪ Desde un servicio»** trae las canciones de un servicio de la banda. Se reordena con ↑ ↓, se guarda en un archivo («💾 Guardar orden») y se abre en otra compu.
- **Diapositivas automáticas**:
  - Canciones por sección, sin acordes, con 2 a 8 renglones por diapositiva. Si el coro está escrito una sola vez, se repite después de cada estrofa.
  - Pasajes bíblicos repartidos en diapositivas de ~260 letras, con la cita y la versión al pie.
  - Avisos: un renglón en blanco separa diapositivas.
- **Editor**: las diapositivas se editan como texto (bloques separados por un renglón en blanco; `[Coro]` nombra la sección) y se pueden volver a armar desde la canción.
- **En vivo**: un clic en una diapositiva la pone en vivo. Anterior / Siguiente pasan de un elemento al siguiente; hay vista de «Sigue» y los modos **Negro**, **Solo fondo** y **Logo** (texto de bienvenida). Teclado: → / Espacio, ←, B, T, L, Esc.
- **Pantalla del proyector** (`#/salida`): otra ventana que solo muestra la diapositiva.
  - En Chrome y Edge se intenta mover sola a la segunda pantalla.
  - F o doble clic la ponen en pantalla completa y el cursor se esconde.
  - Las flechas en esa ventana también avanzan.
  - La pantalla de control muestra si está conectada.
- **Tema**: fondos (negro, azul noche, vino, bosque, amanecer o una imagen propia, que se reduce a 1920 px, con control de oscurecido), letra (moderna, clásica, escenario), color, tamaño, alineación, mayúsculas, sombra, título/cita al pie y 16:9 o 4:3.
- **Exportar**:
  - **PowerPoint** (.pptx) con el tema.
  - **PDF / Imprimir** (una diapositiva por página).
  - **OpenLyrics** (.xml) por canción, para importarla en OpenLP, con su orden de versos (v1 c1 v2 c1…).
- **Atajos**: «📽 Proyectar» en el visor del Himnario y en la selección de versículos de la Biblia.

### Decisiones técnicas
- **El orden de proyección vive en el dispositivo** (`localStorage`), como el «servicio» de OpenLP. El esquema de servicios de la banda en Supabase no cambió (sigue siendo solo canciones). Las lecturas y los avisos se agregan aquí.
- **Ventana del proyector por BroadcastChannel**: sin servidor y sin internet. Solo la pestaña que abrió Proyección (o puso algo en vivo) manda a la pantalla de salida, para que otra pestaña de la app no la deje en blanco.
- **`SlideView` es una sola vista** para miniaturas, en vivo, impresión y proyector. El tamaño de letra se calcula en proporción a la altura (contando los renglones que se parten) y luego se ajusta midiendo, así se ve igual en todas.
- **PowerPoint con `pptxgenjs` 4.0.1** (versión fija). Se carga solo al exportar (≈127 kB comprimido) y la PWA lo guarda para exportar sin internet.
- **PDF por impresión del navegador**, con página de 297 × 167 mm (16:9).

### Archivos
- Nuevos: `src/projection/{model,store,export}.ts`, `src/projection/SlideView.tsx`, `src/views/projection/{ProjectionPanel,OutputWindow}.tsx`, `src/views/projection/projection.css`.
- Modificados: `src/App.tsx` (ruta `#/salida`), `src/app/{sections.ts,Shell.tsx}`, `src/help/guides.ts`, `src/views/home/HomeView.tsx`, `src/views/bible/BiblePanel.tsx`, `src/hymnal/{HymnalPanel,HymnViewer}.tsx`, `package.json` (`pptxgenjs`).

### Verificado (navegador)
- **Himno de prueba** con el coro escrito una vez: sale Estrofa 1 → Coro → Estrofa 2 → Coro → Estrofa 3 → Coro. Con 2 renglones por diapositiva salen 9. El editor ida y vuelta da las mismas diapositivas.
- **Agregar al orden**: canción del Repertorio, «Salmo 23:1-4» (2 diapositivas), un aviso (2) y, desde la Biblia, «Ro 8:28-31» (3).
- **Pantalla de salida en otra pestaña**:
  - Recibe la diapositiva en vivo con su pie.
  - Las flechas en esa pestaña avanzan y pasan de la canción al salmo.
  - El control marca «● Pantalla conectada».
- **Modos y tema**: negro con B y vuelta con B; tema vino + clásica + mayúsculas en la vista previa.
- **PowerPoint**: se descarga desde la app. Un .pptx generado con el mismo código tiene 5 diapositivas con su texto (65 y 56 pt) y el pie.
- **OpenLyrics**: verseOrder `v1 c1 v2 c1 v3 c1` sin repetir el texto del coro.
- **Impresión**: 8 páginas con el tema (sin abrir el diálogo).
- **Celular** (375 px); `npm run build` pasa.
- **No verificado**:
  - Con un proyector o segunda pantalla real (mover la ventana con el permiso de «administrar ventanas»).
  - Abrir el .pptx en PowerPoint/LibreOffice y el .xml en OpenLP.
  - El PDF final en el diálogo de impresión.

```mermaid
flowchart LR
    SRC[Repertorio · Bóveda · Himnario<br/>Biblia · Avisos · Servicio] --> GEN[Generadores<br/>songSlides · bibleSlides · textSlides]
    GEN --> ORD[(Orden de proyección<br/>localStorage)]
    ORD --> CTL[Control: orden · diapositivas · en vivo]
    CTL -- BroadcastChannel --> OUT[🖥 Pantalla del proyector<br/>#/salida]
    OUT -- teclas → ← --> CTL
    ORD --> EXP[PowerPoint · PDF · OpenLyrics · .json]
```

---

## 2026-12-01 — Fase 4: 🎤 Letra sincronizada (karaoke) en Pistas + Proyección que sigue la pista

### Qué se agregó
- Pestaña **«🎤 Letra y karaoke»** en cada canción de 🎚 Pistas.
- **De dónde sale la letra**:
  - La que ya está guardada.
  - **LRCLIB** (con tiempos por renglón).
  - **El cifrado de la pista**, con sus secciones (Estrofa, Coro…) y sin tiempos.
  - Pegada a mano en **«✎ Editar letra»**: `[Coro]` en una línea marca la sección y `[01:23.45] texto` lleva tiempo.
- **«⏺ Marcar tiempos al ritmo»**:
  - Se reproduce la pista y se pulsa **Enter** (o el botón grande) justo cuando empieza cada renglón; **↑** regresa uno.
  - Para empezar desde otro renglón, se toca en la lista.
  - Se adelanta 0.15 s cada marca para compensar la reacción.
- **Corregir**:
  - Por renglón: ⟲ (momento actual), − / + (0.1 s) y ✕ (quitar tiempo); clic en el tiempo reproduce desde ahí.
  - Para toda la letra: −¼ s / +¼ s.
  - Aviso en rojo si algún tiempo quedó antes que el de arriba.
- **Karaoke**: el renglón que suena se ilumina **palabra por palabra** (de forma proporcional entre su inicio y el del siguiente). Se ve la sección, el renglón anterior y los dos que siguen; antes del primero hay cuenta regresiva.
- **Guardado**:
  - La letra con tiempos queda en el dispositivo (IndexedDB, con la pista).
  - También se guarda como **LRC** en la pista, así la Práctica y «Regenerar cifrado» usan los nuevos tiempos.
  - «⤓ .lrc» la descarga para otros programas.
- **«⏱ Seguir la pista en el proyector»**:
  - Agrega (o actualiza, sin duplicar) la canción en el orden de 📽 Proyección.
  - Las diapositivas se arman por sección, según los renglones por diapositiva, y se cortan también en las pausas instrumentales de más de 5 s. Cada una guarda su segundo de inicio.
  - Al reproducir en Pistas, la diapositiva cambia sola en la pantalla del proyector.
  - Ahí mismo hay botones para abrir la pantalla del proyector y para ir a Proyección.
- **Proyección**: el elemento muestra «⏱ sigue la pista». Si se editan sus diapositivas a mano, los tiempos se quitan para que no se desfasen.

### Decisiones técnicas
- Los tiempos se guardan en el **tiempo original** de la canción (como el análisis y LRCLIB). Así sirven aunque se cambie la velocidad de la pista: se convierten con `velocidad`.
- **Solo tiempos por renglón** (la iluminación por palabra es una aproximación). La alineación automática palabra por palabra queda para la Fase 5 (motor de pistas).
- `openOutput()` (abrir la pantalla del proyector) pasó a `src/projection/output.ts` para usarlo en Pistas y en Proyección.
- `proj.upsertTrackItem` evita duplicar la canción en el orden cada vez que se activa «Seguir la pista».

### Archivos
- Nuevos: `src/stems/lyricSync.ts` (modelo, texto ⇄ renglones, LRC, diapositivas con tiempos), `src/views/stems/LyricsSync.tsx`, `src/views/stems/lyrics.css`, `src/projection/output.ts`.
- Modificados:
  - `src/stems/db.ts` (`sync` en la pista)
  - `src/projection/model.ts` (`timing`, `trackId`)
  - `src/projection/store.ts` (`upsertTrackItem`)
  - `src/views/projection/ProjectionPanel.tsx`
  - `src/views/stems/StemsPanel.tsx` (pestaña nueva)
  - `src/help/guides.ts`

### Verificado (navegador, pista de prueba de 40 s sin motor)
- **Letra**: se cargó la del cifrado con sus secciones (Estrofa 1, Coro, Estrofa 2).
- **Marcar al ritmo** con Enter real mientras sonaba: 8 renglones con tiempos cada ~2 s (0.83, 2.85, 4.87…). Se guardaron en IndexedDB y como LRC.
- **Karaoke** a 1 s: «Sublime gracia del Señor» con la 1.ª palabra llena y la 2.ª al 87 %.
- **Seguir la pista** con la pantalla del proyector en otra pestaña:
  - A los 2 s se mostró la Estrofa 1.
  - A los 9 s, el Coro.
  - A los 26 s, la Estrofa 2.
- **Funciones del modelo**:
  - Texto ⇄ renglones ida y vuelta sin cambios.
  - LRC con título y artista.
  - Corte de diapositiva en una pausa de 21 s.
- `npm run build` pasa.
- **No verificado**: con una canción real separada por el motor, ni con un proyector real.

```mermaid
sequenceDiagram
    participant U as 🙋 Usuario
    participant P as 🎚 Pistas (reproductor)
    participant L as Letra y karaoke
    participant S as 📽 Orden de proyección
    participant O as 🖥 Proyector
    U->>P: ▶ Tocar
    U->>L: Enter al empezar cada renglón
    L->>L: tiempo = reloj − 0.15 s (tiempo original)
    L->>S: ⏱ Seguir la pista: diapositivas + segundos de inicio
    loop cada 150 ms mientras suena
        P->>L: segundo actual
        L->>S: goLive(diapositiva que toca)
        S-->>O: BroadcastChannel
    end
```

---

## 2026-12-01 — Fase 5: 📦 Paquete multitrack, 📂 multitrack propio y 🤖 letra alineada por el motor (+ revisión)

### Revisión de lo anterior
- **Inicio**: «En camino» todavía anunciaba «Letra sincronizada» (ya hecha). Ahora muestra Spotify y la app para la compu.
- **Imprimir diapositivas en 4:3**: la página era 16:9 y cada diapositiva se partía en dos hojas. Ahora usa una página con nombre de 297 × 223 mm.
- **README**: describe la app por secciones (ya no solo «MVP»).
- **Revisión general**: se recorrieron todas las secciones buscando errores en la consola (ninguno). En producción se comprobó que se sirven `biblias/rv1909.json` (1.28 MB comprimido) y los archivos del motor.

### Pendientes de la Fase 4 que se cerraron
- **Partes instrumentales**: «＋ Intro / Interludio / Solo / Final» en la letra.
  - El karaoke muestra «🎸 Interludio» y lo que sigue.
  - Con «Seguir la pista», el proyector pasa a **solo fondo** durante esas partes.
  - En el paquete salen como marcas.
- **Tiempos por palabra** (`SyncLine.w`):
  - El karaoke los usa cuando existen; si no, sigue la aproximación.
  - Se conservan al mover tiempos (±) y al editar el texto de renglones que no cambiaron.

### 📦 Paquete multitrack (en el navegador, sin el motor)
ZIP con:
- `pistas/`: cada pista como está guardada (MP3, o el formato original si es importada) o en **WAV**. Todas empiezan en el segundo 0.
- `pistas/00 Click.wav`: metrónomo con los pulsos detectados (o con el BPM indicado), con el tiempo fuerte más agudo. No se agrega si el multitrack ya trae su propio click.
- `letra/`: `letra.lrc`, `letra-por-palabra.lrc` (LRC mejorado con `<mm:ss.xx>` por palabra), `letra.srt` y `letra.txt` con secciones.
- `marcas-y-notas.mid`: MIDI tipo 1 con tempo, compás, marcas (secciones + instrumentales), letra (eventos *lyric*) y notas del bajo y la melodía transportadas.
- `*.rpp`: proyecto de **REAPER** con cada archivo en su pista, el tempo y las marcas.
- `diapositivas.pptx`: con el tema de la Proyección.
- `cifrado.txt` y un **LEEME** con cómo abrirlo en REAPER, Ableton, Logic, Studio One y apps de secuencias.

Todos los tiempos van en el tiempo de la pista exportada (con su tono y velocidad).

### 📂 Importar un multitrack propio
- Para pistas compradas (MultiTracks.com, Loop Community…) o grabadas: se eligen varios archivos (WAV, MP3, M4A, FLAC, OGG).
- **Se adivina qué es cada uno** por su nombre: «Lead Vox» → Voz, «Bass» → Bajo, «EG1» → Guitarra, «Keys» → Piano; «Pad», «Click», «Coros»… se quedan con su nombre.
- Se pueden cambiar; también se indica título, artista, BPM (para el click) y tono (o «No sé»).
- Queda en el dispositivo y funciona sin el motor: mezclador, letra y karaoke, proyección y paquete.
- **Límites (se avisan en pantalla)**: no se puede cambiar de tono ni de velocidad, y no hay ZIP del motor.

### 🤖 Alinear la letra con el motor (motor 1.1.0)
- Nuevo `POST /align` en `stem-server/server.py`, con `align_lyrics()` en `analyze.py`.
- Usa el modelo **MMS_FA de torchaudio** (alineación forzada; incluido en torchaudio 2.1+, el instalador usa 2.5.1 en Windows y 2.5.1/2.2.2 en Mac).
- **Cómo funciona**:
  - Recibe la letra y la voz separada.
  - Devuelve el inicio de cada renglón **y de cada palabra**.
  - Quita acentos para el modelo («Señor» → «senor») y procesa la voz en tramos de 30 s.
- La primera vez descarga el modelo (~1.2 GB) en `models/`.
- `/health` avisa `features: ["align"]`.
- **En la página**:
  - Botón «🤖 Alinear con el motor» en «Letra y karaoke».
  - Con un motor viejo dice «actualiza el motor».
  - Con un multitrack importado manda la pista de voz.

### Archivos
- Nuevos:
  - `src/stems/exportPack.ts` (WAV, click, MIDI, REAPER, LEEME, paquete)
  - `src/stems/zip.ts` (ZIP sin comprimir, sin librerías)
  - `src/stems/stems.ts` (nombres de pistas y adivinar por nombre)
  - `src/views/stems/ExportPack.tsx`
  - `src/views/stems/ImportMultitrack.tsx`
- Modificados:
  - `src/stems/{lyricSync,db,api}.ts`
  - `src/views/stems/{StemsPanel,LyricsSync}.tsx`, `lyrics.css`
  - `src/projection/export.ts` (`pptxBlob`)
  - `src/views/home/HomeView.tsx`, `src/views/projection/projection.css`, `src/help/guides.ts`
  - `stem-server/{server.py,analyze.py,README.md}`, `README.md`

### Verificado
- **Multitrack importado** (4 WAV sintéticos):
  - Adivinó Voz, Bajo, «Pad» y «Click».
  - Muestra «multitrack importado» y 90 BPM, y oculta el tono.
  - Bloquea el cambio de tono y el ZIP del motor.
- **Letra con secciones**: «Intro» en 0 s hace que el karaoke muestre «🎸 Intro» y lo que sigue.
- **Paquete en WAV**: 13 archivos, todos con CRC correcto.
  - El `.rpp` trae tempo 90, 4 marcas y 5 pistas.
  - El LRC trae título y artista; el LRC por palabra, `<mm:ss.xx>`; el SRT, tiempos correctos.
  - El MIDI trae 2 pistas (marcas y letra) a 480 ppq.
- **Con Python**:
  - Un ZIP generado con el mismo código pasa `zipfile.testzip()`.
  - El click es un WAV válido de 44.1 kHz.
  - El MIDI tiene sus marcas, letra y notas en el tick correcto (4 s = 2880 a 90 BPM).
- **Motor**:
  - `server.py` y `analyze.py` compilan con el entorno del motor (torch/torchaudio 2.5.1, MMS_FA disponible).
  - `align_lyrics()` probado con un **modelo falso**: tramos de 30 s, cuadros → segundos y palabras sin letras.
  - Motor corriendo: `/health` responde `1.1.0` y `features: ["align"]`; `/align` rechaza letra vacía, audio inválido, pista inexistente y orígenes no permitidos.
  - La página muestra «🤖 Alinear con el motor» habilitado.
- `npm run build` pasa.
- **No verificado**:
  - La alineación con el modelo real (requiere descargar ~1.2 GB).
  - Abrir el `.rpp` en REAPER y el MIDI en Ableton.
  - Un multitrack real grande.

```mermaid
flowchart LR
    subgraph Fuentes
      YT[🎚 Separada por el motor]
      MT[📂 Multitrack propio]
    end
    YT --> TR[(Pista en el dispositivo<br/>IndexedDB)]
    MT --> TR
    TR --> LY[🎤 Letra y karaoke<br/>tiempos por renglón y palabra<br/>partes instrumentales]
    MO[🤖 Motor /align<br/>MMS_FA] -- tiempos por palabra --> LY
    TR --> PK[📦 Paquete multitrack]
    LY --> PK
    PK --> Z[ZIP: pistas MP3/WAV · click · LRC/SRT ·<br/>MIDI marcas+letra+notas · REAPER .rpp · .pptx · LEEME]
    LY --> PR[📽 Proyección que sigue la pista]
```

---

## 2026-12-01 — Fase 6: 🎧 Spotify (importar listas de canciones)

### Lo que se puede y lo que no
- **No se descarga audio de Spotify**: va cifrado y sus reglas lo prohíben, aun con Premium. La app lo dice en pantalla y sugiere 🎚 Pistas con archivo propio o un multitrack comprado.
- **Sí se importan las listas**: título, artista y duración.
- **Reglas de la API de Spotify desde febrero de 2026** (revisadas en su guía de migración y en el registro de cambios de julio de 2026), para apps en modo de desarrollo:
  - La cuenta dueña de la app debe ser **Premium**.
  - Puede haber como máximo **5 personas** autorizadas por app.
  - Solo se leen las canciones de listas **propias o colaborativas** (`GET /playlists/{id}/items`; `/tracks` se eliminó).
  - La dirección de regreso debe ser HTTPS o `127.0.0.1` (no `localhost`).
  - Abrirla a todos requiere que Spotify apruebe la app, cosa que en la práctica solo hace con empresas grandes. Por eso **cada ministerio registra su propia app de Spotify** y pega su *Client ID*.

### Qué se agregó
Pestaña **«🎧 Spotify»** en 🎵 Repertorio:
1. **Configuración guiada**:
   - Crear la app en developer.spotify.com con la cuenta Premium.
   - Pegar la dirección de regreso; botón «Copiar» con la dirección exacta de esta app.
   - Agregar los correos en «User Management».
   - Pegar el *Client ID* (se revisa que tenga 32 caracteres).
   - En `localhost` avisa que hay que abrir la app con `127.0.0.1`.
2. **Conectar con Spotify**: inicio de sesión *Authorization Code + PKCE*, todo en el navegador, sin servidor ni *client secret*.
   - Al volver, se cambia el código por el permiso, se limpia la dirección y se abre la pestaña.
   - El permiso se renueva solo cuando vence.
   - Mensajes claros cuando la cuenta no está autorizada (403), se cancela o hay límite de consultas (429).
3. **Tus listas** y «Tus me gusta». Las listas de otros salen con 🔒 y la explicación (para importarlas, primero se copian a una lista propia en Spotify).
4. **Canciones de la lista**: se eligen con casillas y se pueden filtrar. Tienen enlaces a Spotify (escuchar) y a YouTube (buscar el video para separarlo en Pistas). Acciones:
   - **«＋ Traer al Repertorio con letra»**: crea las canciones en el Repertorio y busca su letra en LRCLIB. Avisa cuáles no tienen letra.
   - **«📽 Agregar a Proyección»**: las que ya tienen letra entran al orden con sus diapositivas.
   - **«📋 Copiar lista»**: para WhatsApp o el grupo de la banda.

### Decisiones técnicas
- Toda la comunicación es directa entre el navegador y Spotify. El permiso y el *Client ID* se guardan solo en ese dispositivo (`localStorage`).
- **Se aceptan las dos formas de respuesta** de Spotify (antes y después del cambio de 2026), para no romperse con la transición:
  - `items` o `tracks` en las listas.
  - `item` o `track` en cada canción.
  - Los episodios de podcast se ignoran.
- El regreso de Spotify se reconoce solo si el `state` coincide con el guardado. Así, otro `?code=` en la dirección no se toca.

### Archivos
- Nuevos: `src/spotify/spotify.ts` (PKCE, permiso, API), `src/views/spotify/SpotifyTab.tsx`, `src/views/spotify/spotify.css`.
- Modificados: `src/views/LibraryPanel.tsx` (pestaña), `src/app/Shell.tsx` (terminar el inicio de sesión al volver), `src/help/guides.ts`, `src/views/home/HomeView.tsx`.

### Verificado (navegador, con Spotify y LRCLIB simulados)
- **Configuración**: la guía muestra la dirección de regreso. Avisa en `localhost` y no deja «Conectar» ahí. Revisa el *Client ID*.
- **Regreso de Spotify**:
  - Pide el permiso con `grant_type`, `code`, `redirect_uri`, `client_id` y `code_verifier`.
  - Guarda el permiso, limpia la dirección y lo usa como `Bearer` en las consultas.
- **Listas**: «Domingo» (tuya, 3) se puede abrir; «Top Worship» (de Spotify) sale con 🔒.
- **Canciones**: 2 canciones (se descartó un episodio de podcast) con duración y enlaces.
- **Importar**: «Traer al Repertorio con letra» creó las 2 canciones y encontró 1 letra. «Agregar a Proyección» agregó la que tiene letra (2 diapositivas: Estrofa 1 / Coro) y avisó de la otra.
- **Casos especiales**:
  - Permiso vencido: se renovó con el *refresh token* y lo conservó.
  - 403: muestra el mensaje de «User Management».
  - `?error=access_denied`: «Cancelaste el permiso».
  - Otro `?code` con un `state` ajeno: se ignora.
- `npm run build` pasa.
- **No verificado**: con una cuenta y una app reales de Spotify (requiere Premium y registrar la app).

```mermaid
sequenceDiagram
    participant U as 🙋 Ministerio
    participant A as App (navegador)
    participant S as Spotify
    participant L as LRCLIB
    U->>S: crea su app (Premium) · registra la dirección · agrega correos
    U->>A: pega el Client ID
    A->>S: authorize (PKCE: code_challenge)
    S-->>A: regresa con ?code&state
    A->>S: token (code + code_verifier)
    A->>S: /me · /me/playlists · /playlists/{id}/items
    A->>A: canciones → Repertorio
    A->>L: letra de cada canción
    A->>A: → 📽 Proyección
```

---

## 2026-12-02 — 📽 Proyección + 🎚 pista con una sola acción

Pedido del ministerio: proyectar la letra y tocar la pista al mismo tiempo.

### Qué se agregó
- **Vincular la pista de cada canción del orden**: en las diapositivas de una canción o himno, «🎚 Vincular pista…» deja elegir una canción de 🎚 Pistas (separada o multitrack importado).
  - Si esa pista tiene la letra con tiempos (Letra y karaoke), las diapositivas se rearman con sus tiempos y **avanzan solas**.
  - Si no, la pista suena y las diapositivas se pasan a mano.
  - Las canciones que ya llegaron desde Pistas con «Seguir la pista» quedan vinculadas.
- **«▶ Tocar con su pista»** (o la tecla **P**): suena la pista con la mezcla guardada en Pistas. Al mismo tiempo la proyección va mostrando cada diapositiva, y en las partes instrumentales pone **solo el fondo**.
- **Cuadro «🎚 Pista» en la columna En vivo**:
  - Tocar o pausar, ⏹ detener y el tiempo de la canción.
  - Barra para saltar a otro momento.
  - **«Al terminar, tocar la siguiente canción del orden con pista»**, para que el servicio corra solo.
  - ✕ para quitar la pista.
- **La música no se corta al cambiar de sección**: sigue sonando y proyectando aunque se abra otra (por ejemplo, la Biblia).
- **En el orden**, las canciones muestran «🎚 con pista» y «⏱ avanza sola».

### Decisiones técnicas
- `src/projection/trackPlayer.ts` usa el reproductor de Pistas (`StemPlayer`) fuera de la pantalla, en un módulo propio. Cada 150 ms revisa la diapositiva que toca con los tiempos del elemento (`timing`, en el tiempo original, ajustado por la velocidad de la pista).
- Detecta el final de la canción (el reproductor se detiene solo y vuelve a 0) sin confundirlo con una pausa del operador.
- Al editar las diapositivas a mano se quitan los tiempos, pero la pista sigue vinculada (suena, y las diapositivas se pasan a mano).

### Archivos
- Nuevos: `src/projection/trackPlayer.ts`, `src/views/projection/TrackControls.tsx`.
- Modificados: `src/views/projection/ProjectionPanel.tsx` (tecla P, cuadro de la pista, botones), `src/views/projection/projection.css`, `src/help/guides.ts`.

### Verificado (navegador, dos pistas de prueba de 8 s, pantalla del proyector en otra pestaña)
- **Vincular**: la Canción A (sin pista) se vinculó y sus diapositivas se rearmaron con los tiempos (Estrofa 1 / Coro / Final).
- **Con la tecla P real**:
  - Sonó la Canción A y el proyector pasó solo a su coro (a los ~4 s).
  - Al terminar, con «tocar la siguiente» activado, empezó la Canción B y el proyector mostró su primera línea.
- **Compilación**: `npm run build` pasa.
- **No verificado**: con un servicio real completo, un proyector real y pistas largas.

```mermaid
sequenceDiagram
    participant O as Operador
    participant P as 📽 Proyección
    participant R as trackPlayer
    participant S as 🖥 Proyector
    O->>P: P / «▶ Tocar con su pista»
    P->>R: loadItem(canción) → pistas de 🎚 Pistas
    loop cada 150 ms
        R->>P: diapositiva que toca (timing)
        P-->>S: BroadcastChannel
    end
    R->>R: terminó la canción
    R->>R: ¿«tocar la siguiente»? → siguiente canción con pista
```

---

## 2026-12-02 — 🖥 App de escritorio, Etapa 1 (Tauri 2 + Rust)

### Cambio
- **Programa de Windows** con la misma interfaz de la web, en `src-tauri/`. Instalador NSIS por usuario (sin administrador), en español, de **2.9 MB**.
- **Motor de pistas automático**: al entrar a 🎚 Pistas la app abre el motor sin ventana negra y lo cierra al salir. Ya no hace falta el permiso «Acceso a la red local».
- **Motor siempre al día**: la app trae `server.py`, `analyze.py` y `requirements.txt` y reemplaza los instalados si son distintos (así un motor 1.0 pasa solo a 1.1 con `/align`).
- **Instalar el motor desde la app**: botón en 🎚 Pistas que abre el mismo instalador (`instalador-web.bat`) en modo app. Avisos mientras instala, mientras abre o si falla (con el detalle del registro).
- **Proyector en la segunda pantalla**: «🖥 Abrir pantalla del proyector» abre una ventana nativa directo en la otra pantalla, completa. F la alterna y Esc la quita.
- La web no cambia (sigue con su service worker y el instalador `.bat` en Pistas).

### Archivos
- Nuevos:
  - `src-tauri/`: `Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`.
  - `src-tauri/src/main.rs`, `src-tauri/src/lib.rs` (ventanas y proyector), `src-tauri/src/motor.rs` (abrir, cerrar, actualizar e instalar el motor).
  - `src/platform/desktop.ts` (puente con Rust) y `src/views/stems/DesktopEngine.tsx` (tarjeta del motor en la app).
- Modificados:
  - `vite.config.ts`: `--mode desktop` → `dist-desktop/`, sin PWA.
  - `package.json`: `dev:desktop`, `build:desktop`, `desktop`, `desktop:build`; `@tauri-apps/cli` y `@tauri-apps/api`.
  - `src/projection/output.ts`, `src/views/projection/OutputWindow.tsx`, `src/views/stems/StemsPanel.tsx`, `src/help/guides.ts`.
  - `stem-server/server.py` (acepta el origen `tauri.localhost` / `tauri://localhost`) y `stem-server/instalador-web.bat` (`LSA_MOTOR_DESKTOP` y `LSA_MOTOR_LOCAL`).
  - `.gitattributes` (`*.bat` siempre con CRLF), `.gitignore`, `docs/APP_ESCRITORIO.md`, `docs/PROGRESO.md`.

### Decisiones técnicas
- El motor sigue en Python (Etapa 1). No se empaqueta dentro del instalador porque pesa ~3 GB.
- La app usa la misma carpeta que el instalador de la web (`%LOCALAPPDATA%\LiveStageAssistant\motor`), así un motor ya instalado sirve para las dos.
- Se abre con `CREATE_NO_WINDOW`. La salida va a `motor-app.log` y la tarjeta muestra sus últimas líneas si falla.
- Se abre solo al entrar a Pistas, no al arrancar la app (PyTorch ocupa memoria).
- Antes de abrirlo se revisa si el puerto 8765 ya contesta, para no abrir dos motores.
- Al comparar archivos no cuentan los saltos de línea: si no, un `requirements.txt` con CRLF provocaría reinstalar las librerías sin necesidad.
- El proyector se crea con `WebviewUrl::App("index.html#/salida")` desde un comando `async`. Con un comando síncrono, en Windows la ventana se quedaba en `about:blank`.
- La pantalla se elige así: un monitor con otra posición que el de la ventana principal. Si no hay, abre una ventana normal de 1280×720.
- Al cerrar la ventana principal se cierra todo (`app.exit`) y `RunEvent::Exit` cierra el motor.
- `src/platform/desktop.ts` carga `@tauri-apps/api` con `import()` y solo dentro de la app, para que no pese en la web.

### Verificado
Detalle en `docs/APP_ESCRITORIO.md`. En esta PC (dos pantallas, RTX 3050), con el ejecutable final:
- El motor abrió, se actualizó a 1.1.0 y se conectó.
- El proyector abrió en la otra pantalla y mostró una diapositiva.
- Al cerrar la app se cerró el motor.
- La web sigue igual.
- `npm run build`, `npm run build:desktop`, `cargo build` y `tauri build` pasan.

**No verificado**:
- Instalar con el `setup.exe` y el instalador del motor desde la app en una PC limpia.
- Reconocimiento por voz dentro de la app.
- Mac.

```mermaid
sequenceDiagram
    participant U as Usuario
    participant UI as Interfaz (WebView2)
    participant R as Rust (motor.rs)
    participant M as Motor (python server.py)
    U->>UI: entra a 🎚 Pistas
    UI->>R: motor_start
    R->>R: ¿puerto 8765 libre? ¿instalado?
    R->>R: sync_scripts (server.py/analyze.py al día)
    R->>M: abrir sin ventana (LSA_STEMS_ORIGINS=tauri.localhost)
    UI->>M: GET /health (cada 2 s)
    M-->>UI: ok · cuda
    U->>UI: cierra la app
    UI->>R: RunEvent::Exit
    R->>M: kill
```

---

## 2026-12-02 — 🔁 Repetir coro/puente, 📱 control remoto desde el celular y ⬇ descargas para Windows, Mac y Linux

### Cambio
- **🔁 Repetir** (📽 Proyección, columna En vivo): con una canción en vivo hay un botón por parte («Estrofa 1», «Coro», «Puente»…) y «↺ Esta parte» (tecla **R**).
  - Al terminar la parte que suena, la proyección regresa a la parte pedida.
  - Con pista, **la música también regresa**, justo cuando termina la parte.
  - Sin pista, al pasar a la siguiente diapositiva.
  - Un aviso dice qué va a pasar («Al terminar «Puente» → otra vez «Coro»»), con ✕ para cancelar.
- **📱 Control remoto** (como el de Canva):
  - En Proyección, «📱 Control remoto» muestra un **QR**, un código de 6 letras y cuántos celulares están conectados.
  - El celular abre `#/control/CÓDIGO` (o Inicio → 📱 Control remoto y escribe el código).
  - Desde el celular: ver la diapositiva en vivo y la que sigue, ◀ / Siguiente ▶, **repetir coro/puente**, ▶ tocar / ❚❚ pausar / ⏹ la pista, negro / solo fondo / logo, saltar a cualquier diapositiva o canción del orden.
  - Funciona en la web y en la app de escritorio. Los dos equipos necesitan internet, aunque estén en redes distintas.
- **⬇ Descargas**:
  - GitHub Actions (`.github/workflows/desktop.yml`) arma los instaladores de **Windows** (NSIS), **macOS** (dmg universal, Apple Silicon e Intel) y **Linux** (AppImage y .deb).
  - Los sube a la versión de GitHub con nombres fijos. El README tiene un botón por sistema que apunta a `releases/latest/download/…`.
- **App de escritorio en Mac y Linux**: la tarjeta del motor en 🎚 Pistas da el comando de la Terminal (Mac) o avisa que en Linux todavía no hay motor.
- **README** nuevo: botones de descarga, cómo instalar en cada sistema y qué hace cada sección.

### Archivos
- Nuevos:
  - `src/projection/sections.ts` (partes de una canción).
  - `src/remote/remote.ts` (protocolo, anfitrión y comandos del control remoto).
  - `src/views/remote/RemoteControl.tsx` y `remote.css` (pantalla del celular).
  - `src/views/projection/RepeatControls.tsx`, `RemoteHost.tsx` (QR y código) y `Dialog.tsx` (sacado de `ProjectionPanel.tsx`).
  - `.github/workflows/desktop.yml`.
- Modificados:
  - `src/projection/store.ts` (`repeat`, `queueRepeat`, `cancelRepeat`, `outputConnected`) y `src/projection/trackPlayer.ts` (salto de la pista).
  - `src/views/projection/ProjectionPanel.tsx`, `projection.css`, `src/App.tsx` (ruta `#/control`), `src/views/home/HomeView.tsx`, `src/help/guides.ts`.
  - `src/views/stems/DesktopEngine.tsx`, `src-tauri/tauri.conf.json` (formatos por sistema, firma *ad hoc* en Mac).
  - `package.json` (`qrcode`), `README.md`.

### Decisiones técnicas
- **Partes**: diapositivas seguidas con la misma sección.
- **A qué parte se regresa**: a la última vez que sonó la parte pedida (la actual incluida); si todavía no ha sonado, a la primera. Así «Coro» desde el Puente regresa al coro anterior.
- **El salto con pista**:
  - El *tick* va cada 150 ms. Cuando faltan menos de 0.35 s para que termine la parte, se programa el salto con `setTimeout` al instante exacto (inicio de la siguiente parte, según `timing`).
  - Si alguien adelanta la pista más allá de ese punto, se cancela.
  - Cambiar de canción también lo cancela.
- **Control remoto por Supabase Realtime** (canal `lsa-remote:CÓDIGO`, *broadcast* + *presence*), como la JAM:
  - Sirve igual en la web y en la app, con el celular en otra red.
  - La compu manda el estado al cambiar algo (agrupado cada 120 ms). El tiempo de la pista va como mucho 1 vez por segundo, más un latido cada 4 s.
  - El celular manda comandos (`next`, `prev`, `go`, `repeat`, `play`, `mode`…).
  - **Seguridad**: el código es aleatorio (31⁶ ≈ 900 millones) y cambia cada vez que se activa. Al desactivarlo deja de servir.
  - En la app de escritorio y en `localhost` el QR apunta a la página publicada (el celular no puede abrir `tauri.localhost`).
- **Pantalla del celular**: no carga el micrófono ni el menú. Los botones que se usan a ciegas (◀ ▶, negro, repetir) no se mueven cuando aparecen avisos (se probó: un aviso arriba hacía fallar el toque).
- **Instaladores**:
  - Se arman en cada sistema con `--bundles` (nsis / app,dmg / deb,appimage). Mac usa `--target universal-apple-darwin`.
  - Sin certificados: Windows avisa «Windows protegió su PC» y Mac usa firma *ad hoc*. Los pasos están en el README.
  - Supabase en los instaladores sale de los secretos del repo `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`. Sin ellos, la app funciona sin cuentas ni control remoto.

### Verificado (navegador, una pestaña como compu y otra como celular de 375 px, con la nube real)
- **Repetir sin pista**:
  - Desde Coro, «Coro» → al terminar regresa al inicio de ese coro.
  - Desde el Puente, «Coro» → regresa al coro anterior.
  - «Esta parte» en el Puente → repite el Puente.
- **Repetir con pista** (pista de 22 s, coro de 10 a 14 s): la pista saltó de **13.88 s a 9.96 s**, la diapositiva volvió al coro y luego la canción siguió normal.
- **Control remoto**:
  - El celular se conectó con el código y la compu mostró «● 1 celular».
  - Desde el celular: poner una diapositiva, Siguiente, repetir Coro, Negro y ▶ Tocar.
  - Repetir Coro mientras sonaba la pista: saltó de **13.78 s a 9.94 s**.
- `npm run build`, `npm run build:desktop` y `tauri build` (Windows) pasan.
- **No verificado**:
  - Con un celular real en otra red.
  - Los instaladores de Mac y Linux (los arma GitHub Actions; hay que probarlos en esos equipos).

```mermaid
sequenceDiagram
    participant C as 📱 Celular (#/control/CÓDIGO)
    participant S as Supabase Realtime
    participant P as 💻 Proyección (compu)
    participant T as trackPlayer
    C->>S: cmd {repeat: "Coro"}
    S->>P: cmd
    P->>P: queueRepeat → repeat {fromEnd, to}
    P-->>S: state (aviso «Al terminar … → Coro»)
    S-->>C: state
    loop cada 150 ms
        T->>T: ¿faltan < 0.35 s para que termine la parte?
    end
    T->>T: setTimeout → seek(inicio del coro)
    T->>P: goLive(coro)
    P-->>S: state
```

## 2026-12-03 — ✨ Letra automática en Proyección, login con código y descarga de la app desde la web

### Cambio
- **✨ Generar letra** en 📽 Proyección: si una canción no tiene diapositivas, la letra se busca sola al abrirla (o con el
  botón). Orden: letra de su pista (🎚 Pistas) → texto de sus diapositivas → LRCLIB por título limpio
  («"OVEJA DE TU PRADO" Con Notas Para Guitarra» → «OVEJA DE TU PRADO») y artista, y si no, solo por título.
  - Secciones: las estrofas (renglones en blanco) que se repiten; el **Coro** es la repetida que trae el título (si no,
    la que más se repite); un último renglón repetido es **Final**; las demás **Estrofa 1, 2…**. Así funciona 🔁 Repetir.
  - Con pista y el Motor de pistas abierto: alinea la letra con la voz (`/align`) y las diapositivas avanzan solas. Los
    tiempos de LRCLIB solo se usan si la pista dura lo mismo (±4 s) que esa grabación.
  - Lo encontrado se guarda en la pista (karaoke de 🎚 Pistas). Al vincular una pista sin tiempos se corre solo.
- `slidesWithTimes`: corta por sección, **estrofa** o pausa larga y reparte cada bloque en diapositivas parejas.
- **Login con código de 6 dígitos** (web y escritorio). En la app de escritorio el enlace del correo abría la web: ahora
  se escribe el código. Google no se muestra en escritorio. Mensajes de error de Supabase en español. Aviso «¿No llega?
  Revisa Spam o Promociones», «Enviar otro» y «Cambiar correo».
- **Inicio**: la tarjeta «En camino — App para la compu (en análisis)» se cambió por «App para la compu» con botones de
  descarga (el del sistema detectado primero). No aparece dentro de la app de escritorio.
- **Inicio**: «📱 Control remoto» era un enlace (subrayado, morado); ahora es un botón como los demás.
- **Cuenta → Instalar la app**: en computadoras recomienda la app de escritorio; dentro de la app dice que ya la estás usando.
- Ayuda: FAQ de la app para la compu, ✨ Generar letra y el login con código.
- Docs: plantillas de correo en español con `{{ .Token }}` y qué hacer si los correos caen en Spam (`CUENTAS_Y_PUBLICACION.md`).

### Archivos afectados
- Nuevos: `src/projection/autoLyrics.ts`, `src/views/projection/AutoLyrics.tsx`, `src/views/DesktopDownload.tsx`.
- `src/stems/lyricSync.ts` (`stanza`, `slidesWithTimes`), `src/views/projection/ProjectionPanel.tsx`, `TrackControls.tsx`,
  `projection.css`, `src/lib/auth.ts`, `src/views/AccountPanel.tsx`, `src/views/home/HomeView.tsx`, `src/app/shell.css`,
  `src/index.css`, `src/help/guides.ts`, `docs/CUENTAS_Y_PUBLICACION.md`, `docs/PROGRESO.md`.

### Verificado (navegador)
- «"OVEJA DE TU PRADO" Con Notas Para Guitarra» / Armando Escalona sin diapositivas → encontró *Oveja de Tu Prado — Fernel
  Monroy* y armó: Estrofa 1 · Coro (3 + 3) · Estrofa 1 · Coro · Coro · Final.
- Una canción que no existe → «No encontré la letra…» con «Intentar de nuevo».
- Login: «Enviar enlace» → pantalla del código; un código equivocado → «El código no es válido o ya venció».
- Inicio: botones de descarga y 📱 Control remoto (abre `#/control`). `npm run build` y `npm run build:desktop` pasan.
- **No verificado**: la alineación con el motor (no estaba abierto) y la pantalla de login dentro de la app de escritorio
  (la app instalada estaba abierta y WebView2 no deja abrir otra en modo de prueba).

```mermaid
flowchart TD
    A[Canción sin diapositivas] --> B{¿Su pista trae letra?}
    B -- sí --> E
    B -- no --> C{¿Tiene diapositivas?}
    C -- sí --> E
    C -- no --> D[LRCLIB: título limpio + artista → solo título]
    D --> S[Estrofas: Coro / Estrofa n / Final]
    S --> E{¿Pista + motor con /align?}
    E -- sí --> F[Alinear con la voz → tiempos]
    E -- no --> G[Sin tiempos: se pasan a mano]
    F --> H[slidesWithTimes → diapositivas que avanzan solas]
    G --> H
```

## 2026-12-03 — 📊 Importar el PowerPoint de la prédica, ❤ apoyar al inicio y 💬 enviar comentarios

### Cambio
- **📊 PowerPoint en Proyección**: botón «📊 PowerPoint» en el orden, o arrastrar el `.pptx` encima. Entra como un elemento
  más (📢) con una diapositiva por diapositiva, numeradas con su título.
  - **Web**: se lee el `.pptx` en el navegador (ZIP + XML, sin librerías). De cada diapositiva: el texto de sus cuadros
    (sin número, fecha ni pie) y una imagen (la foto grande, o el fondo de la diapositiva/diseño/patrón). Con texto, la
    imagen va de fondo oscurecida; sin texto, completa. Se usa el tema de la app.
  - **App de escritorio en Windows con PowerPoint**: el propio PowerPoint exporta cada diapositiva a PNG de 1920 px
    (`src-tauri/src/pptx.rs`, PowerShell + COM, sin ventana) y se proyectan **idénticas** (`Slide.full`). Si no hay
    PowerPoint, se usa la forma web. También abre `.ppt` viejos.
  - Las diapositivas ocultas no se traen. Las imágenes se guardan en IndexedDB (`lsa-proj-media`), se borran al quitar el
    elemento y no viajan en «💾 Guardar orden». «✎ Editar texto» conserva las imágenes si no cambia la cantidad.
- **❤ Apoyar el proyecto**: tarjeta en Inicio, justo debajo de la bienvenida, y «❤ Apoyar el proyecto» al final del menú.
  Los instaladores ahora traen el enlace (`VITE_DONATE_URL` en `desktop.yml`); antes la app de escritorio no lo mostraba.
- **💬 Enviar comentarios**: en el menú, en Inicio y en Ayuda («🐞 Reportar un error», «💡 Proponer una mejora»). Tipo,
  mensaje y contacto opcional; se agrega la sección y el sistema. Se guarda en la tabla `feedback` de Supabase
  (`supabase/feedback.sql`: insertar sí, leer no); si falla, ofrece mandarlo por correo ya escrito.
- **App de escritorio**: los enlaces a otros sitios (Ko-fi, Spotify, correo) se abren en el navegador de la compu
  (comando `open_url`, solo http/https/mailto).

### Archivos afectados
- Nuevos: `src/lib/unzip.ts`, `src/projection/pptxImport.ts`, `src/projection/media.ts`, `src-tauri/src/pptx.rs`,
  `src/lib/feedback.ts`, `src/views/Feedback.tsx`, `supabase/feedback.sql`.
- `src/projection/model.ts` (`Slide.image`, `Slide.full`), `SlideView.tsx`, `store.ts`, `OutputWindow.tsx`,
  `ProjectionPanel.tsx`, `projection.css`, `src/platform/desktop.ts`, `src/main.tsx`, `src-tauri/src/lib.rs`,
  `src/app/Shell.tsx`, `src/app/shell.css`, `src/views/home/HomeView.tsx`, `src/views/help/HelpView.tsx`,
  `src/help/guides.ts`, `.github/workflows/desktop.yml`, docs.

### Verificado
- PowerPoint de prueba (5 diapositivas: título, versículo con fondo, una oculta, una foto, puntos):
  - Script de PowerPoint en esta PC: 4 PNG en 2 s, idénticos, sin la oculta; PowerPoint se cerró solo.
  - Web: 4 diapositivas con su texto; el fondo y la foto como imagen; sin la oculta ni el número suelto.
  - Copia idéntica (con los PNG de PowerPoint): miniaturas, «En vivo» y la pantalla del proyector muestran la imagen sin
    texto encima.
- Inicio con la tarjeta de apoyo y el menú con «Enviar comentarios» / «Apoyar el proyecto».
- Comentarios sin la tabla creada → «Enviarlo por correo» con el texto ya escrito.
- `npm run build`, `npm run build:desktop` y `cargo check` pasan.
- **No verificado**: dentro de la app instalada (estaba abierta), con prédicas reales y con la tabla `feedback` creada.

```mermaid
flowchart TD
    A[📊 .pptx de la prédica] --> B{¿App de escritorio en Windows?}
    B -- sí --> C[pptx_to_images: PowerPoint exporta PNG por diapositiva]
    C -- ok --> D[Diapositivas idénticas · full]
    C -- sin PowerPoint --> E
    B -- no --> E[Leer el ZIP en el navegador]
    E --> F[Texto de los cuadros + foto o fondo]
    F --> G[Diapositivas con el tema de la app]
    D --> H[(IndexedDB lsa-proj-media)]
    G --> H
    H --> I[Miniaturas · En vivo · Proyector]
```

## 2026-12-03 — 🕒 Línea del tiempo del culto en Proyección

### Cambio
- Botón **«🕒 Línea del tiempo»** en Proyección: el orden se ve como el programa del culto, con la hora de cada parte, y
  se edita ahí mismo (título, minutos y notas de cada renglón; arrastrar ⠿ o ↑ ↓ para mover; ✕ para quitar).
  - **Empieza a las…** (hora del culto) → cada parte calcula su hora; arriba: a qué hora termina y cuánto dura.
  - **Momentos** con un clic: Bienvenida, Alabanza y adoración, Oración, Ofrenda, Anuncios, Lectura de la Biblia, Prédica,
    Santa Cena, Despedida, u otro escrito a mano. No proyectan nada (al pasar con → se saltan) salvo que se les ponga
    texto con ✎.
  - **Bloques**: «Alabanza y adoración» (30 min) es un bloque; los cantos que quedan debajo van dentro de su tiempo y se
    ve «3 cantos · 15 min de 30 min · caben 15 min más» (o «se pasa N min», en rojo). Cualquier momento puede volverse
    bloque (▤ Bloque).
  - **📋 Plantilla de culto**: Bienvenida · Alabanza y adoración (30) · Oración · Ofrenda · Anuncios · Prédica (40) ·
    Despedida; los cantos que ya estaban quedan dentro de la alabanza y los avisos/PowerPoint después de la prédica.
  - Minutos por omisión: canto 5 (o lo que dura su letra con pista), Biblia 3, aviso 2, PowerPoint 40, momento 5.
- **Barra del tiempo** arriba de las diapositivas: cada parte a lo ancho según lo que dura, los cantos dentro del bloque,
  lo que está en vivo en rojo, una línea roja con la hora actual y **«⏱ Vamos N min atrasados / adelantados»** o
  «✓ A tiempo». Clic en una parte la elige; clic en la hora abre la línea del tiempo.
- En el orden, cada elemento muestra su hora.
- `💾 Guardar orden` guarda también la hora de inicio.

### Archivos afectados
- Nuevos: `src/projection/timeline.ts`, `src/views/projection/Timeline.tsx`.
- `src/projection/model.ts` (`moment`, `minutes`, `note`, `block`), `src/projection/store.ts` (`startTime`, `moveTo`,
  `setStartTime`, `replaceItems`), `ProjectionPanel.tsx`, `AutoLyrics.tsx`, `projection.css`, `src/help/guides.ts`.

### Verificado (navegador)
- 3 cantos + plantilla → quedaron dentro de «Alabanza y adoración» (15 de 30 min) y la Oración a las 10:35.
- Cambiar un canto a 12 min → las horas se recorren solas (10:17, 10:22) y el bloque marca 22 de 30.
- `moveTo` (lo que usa arrastrar): mover la Oración arriba y regresarla.
- Con el culto empezado hace 32 min y el 2.º canto en vivo: «⏱ Vamos 18 min atrasados», la línea roja de la hora y el
  canto en rojo en la barra. A 600 px de ancho no hay desplazamiento a los lados.
- `npm run build` pasa.

```mermaid
flowchart LR
    S[Empieza 10:00] --> B[👋 Bienvenida 5]
    B --> A[🎶 Alabanza y adoración · bloque 30]
    A --> A1[🎵 Canto 1]
    A --> A2[🎵 Canto 2]
    A --> A3[🎵 Canto 3]
    A --> O[🙏 Oración 5]
    O --> F[💝 Ofrenda 5]
    F --> N[📢 Anuncios 5]
    N --> P[🎤 Prédica 40]
    P --> D[🤝 Despedida 5]
    D --> E[🏁 11:35]
```

## 2026-12-03 — Versión 0.1.1 de la app de escritorio

- `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` pasan a **0.1.1**; la etiqueta `v0.1.1` arma los
  instaladores con todo lo de este día (letra automática, login con código, PowerPoint, apoyo, comentarios, línea del
  tiempo). Los botones de descarga (`releases/latest/download/…`) apuntan solos a la nueva versión.
- Pendiente del dueño en Supabase: pegar `supabase/feedback.sql` y cambiar las plantillas de correo (Magic Link y
  Confirm signup) para que incluyan `{{ .Token }}`.

## 2026-12-03 — ▶ Iniciar el culto desde la línea del tiempo y 🎚 mezcla de la pista en Proyección

### Cambio
- **▶ Iniciar culto** en la barra del tiempo: la línea del tiempo arranca a la hora real (se recuerda la planeada y se
  avisa «Empezó N min tarde») y se pone la primera parte.
  - **⏭ Siguiente: <parte>** (o tecla **N**): pasa al siguiente elemento del orden. Con diapositivas → en vivo; con pista →
    la toca (la anterior se quita); momento sin diapositivas (Ofrenda, Oración…) → en la pantalla solo el fondo.
  - **⏱** tiempo transcurrido, «vamos N min atrasados/adelantados» según la parte en la que van, y **⏹ Terminar** (logo
    y regresa la hora planeada). Si se recarga la página, el culto sigue en curso (hasta 6 h).
  - El orden y la barra marcan la parte actual (aunque sea un momento sin diapositivas).
- **🎚 Mezcla en vivo** en la caja «Pista» de Proyección: volumen general, **🎤 Sin voz** con un clic y «Mezcla» con cada
  instrumento (Voz, Batería, Bajo, Guitarra, Piano, Otros o los de un multitrack) con volumen, **M** (silenciar) y
  **S** (solo). «↺ Todas» quita silencios y solos; **💾 Guardar mezcla** la guarda en la pista (también en 🎚 Pistas;
  el solo no se guarda). El volumen general se recuerda.

### Archivos afectados
- Nuevo: `src/projection/service.ts`.
- `src/projection/store.ts` (`run`, `cursor`, `startRun`, `endRun`, `setCursor`; `goLive` mueve el cursor),
  `src/projection/trackPlayer.ts`, `src/stems/player.ts` (`setMaster`), `src/views/projection/Timeline.tsx`,
  `TrackControls.tsx`, `ProjectionPanel.tsx` (tecla N), `projection.css`, `src/help/guides.ts`.

### Verificado (navegador, pista de prueba de 3 instrumentos)
- ▶ Iniciar → Bienvenida (solo fondo), cronómetro, «✓ A tiempo», «Empezó 43 min antes (estaba a las 10:00)».
- N, N → el canto con pista: sonó y puso la primera diapositiva; «Siguiente: Ofrenda».
- 🎤 Sin voz → Voz en M; S en Bajo → Batería atenuada; 💾 Guardar mezcla → la pista quedó con `vocals: 0`.
- N → Ofrenda: la pista se quitó y la pantalla quedó en «Fondo». ⏹ Terminar → logo y la hora regresó a 10:00.
- **No verificado**: oír la mezcla con una pista real (se revisó el estado, no el sonido).

## 2026-12-03 — Versión 0.1.2 de la app de escritorio

- Versión **0.1.2** (`package.json`, `tauri.conf.json`, `Cargo.toml`) con ▶ Iniciar culto y la 🎚 mezcla en vivo; etiqueta `v0.1.2`.

## 2026-12-08 — 📜 Importar Biblias en formato Holy-Bible-XML (Beblia)

### Cambio
- La Biblia ahora acepta el formato **Holy-Bible-XML** de Beblia (github.com/Beblia/Holy-Bible-XML-Format), el que se
  baja de muchos sitios (p. ej. `SpanishRVR1960Bible.xml`): `<bible translation>` → `<testament>` → `<book number>` →
  `<chapter number>` → `<verse number>`. Antes daba «No reconozco el formato», porque `<bible>` solo se aceptaba como
  OpenSong (`<b n>`).
- Datos de la versión desde los atributos de `<bible>`: nombre de `translation` (sin el «(Más información…)» final ni
  el «Spanish» del inicio, que pasa a idioma `es`), abreviatura del final de `link` (`…/GEN.3.RVR1960` → `RVR1960`) y
  derechos de `status`. Se revisan igual antes de guardar. Libros con número mayor a 66 se omiten (deuterocanónicos).
- El mensaje de error, la caja «Agregar una versión» y la ayuda mencionan el formato nuevo.

### Archivos afectados
- `src/bible/formats.ts` (`beblia` en `BibleFormat`/`FORMAT_NAMES`, `detectFormat`, `parseBeblia`),
  `src/views/bible/BiblePanel.tsx`, `src/help/guides.ts`, `docs/BIBLIA.md`.

### Verificado
- Con el archivo real `SpanishRVR1960Bible.xml` (4.7 MB) y `scripts/build-bible-pack.mjs` (mismo lector que la app):
  «RVR 1960 (RVR1960) · beblia · 66 libros · 1189 capítulos · 31104 versículos»; Juan 3:16 y Salmo 119:105 correctos.
- **No verificado**: importarlo desde la pantalla en el navegador (se probó el lector, no el botón).

```mermaid
flowchart LR
    X["&lt;bible translation&gt;"] --> D{detectFormat}
    D -- "&lt;b n&gt;" --> OS[OpenSong]
    D -- "&lt;book number&gt;" --> BE[parseBeblia]
    BE --> P[BiblePack] --> DB[(IndexedDB)]
```

## 2026-12-08 — 🔎 Autocompletar al agregar un pasaje de la Biblia en Proyección

### Cambio
- En **Proyección → ＋ Biblia** el campo ahora sugiere mientras escribes, con la versión elegida:
  - **Libro**: «jua» → Juan, 1 Juan, 2 Juan, 3 Juan (con cuántos capítulos tiene). «corintios» también da 1 y 2 Corintios.
  - **Capítulo**: «Juan 3» → el capítulo con cuántos versículos tiene y cómo empieza.
  - **Versículo**: «Juan 3:1» → 3:1, 3:10…3:19 con su texto; «Juan 3:16-1» → 16-17, 16-18, 16-19 (rango).
  - **Frase o palabras**: «no temas», «jehová es mi pastor» → primero los versículos con la frase exacta y luego los que
    tienen todas las palabras, resaltadas.
- Teclado: ↑/↓ para moverse, **Enter** elige (un versículo o rango se agrega directo al orden), **Tab** solo completa el
  texto y **Esc** cierra la lista sin cerrar el cuadro. Si lo escrito ya es una cita completa, Enter la agrega tal cual.
  Con el mouse, clic en la sugerencia.
- Libros de un capítulo («Judas 3»): el número se toma como versículo.

### Archivos afectados
- Nuevos: `src/bible/suggest.ts` (`suggestBible`), `src/views/bible/BibleRefInput.tsx` (campo con lista, reutilizable).
- `src/views/projection/ProjectionPanel.tsx` (`AddBible` usa el campo nuevo; `add` recibe el texto elegido),
  `src/views/projection/projection.css` (`.bible-ac…`).

### Decisiones técnicas
- La lista va dentro del cuadro (no flotante) para que no la corte el scroll del diálogo.
- La búsqueda por palabras reutiliza `searchWords` (carga la versión completa en memoria la primera vez). No se busca
  texto con abreviaturas cortas («sal», «jn») ni cuando ya hay números escritos.

### Verificado (navegador, RV1909)
- «jua» → 4 libros; Enter → «Juan »; «3» → Juan 3 (36 versículos); «:1» → 3:1, 3:10…; «6-1» → rangos; ↓ + Enter →
  «Juan 3:16-18» quedó en el orden con sus diapositivas.
- «no temas» → Génesis 15:1 primero; Enter lo agregó. «jehova es mi pastor» → Salmos 23:1 primero. «1 co 13:» →
  versículos de 1 Corintios 13. Esc cerró la lista y el cuadro siguió abierto. Sin errores en la consola.

```mermaid
flowchart LR
    T[Lo que escribes] --> S{suggestBible}
    S -- "letras" --> L[Libros]
    S -- "libro + número" --> C[Capítulos]
    S -- "libro + cap:vers" --> V[Versículos / rangos]
    S -- "frase" --> F[searchWords: frase exacta → palabras]
    L & C --> I[Completa el campo]
    V & F --> A[Agrega al orden]
```

## 2026-12-09 — 🎨 Estilo «Jóvenes», Biblia en máximo 3 renglones y logo propio en Proyección

### Cambio
- **Estilos listos** en «🎨 Tema» (con vista previa): **Clásico**, **Jóvenes** y **Jóvenes claro**, sacados del brief de
  identidad de Jóvenes Emmanuel (tipografía «Galería» y recurso «campo»):
  - Fondo **carbón** `#191919` con la retícula al 30 % en hueso (o **hueso** `#F1EBDD` con la retícula al 22 % en
    carbón). Son dos fondos nuevos en la lista: «Carbón con retícula» y «Hueso con retícula».
  - Letra nueva **Galería**: versículo en *Instrument Serif* itálica (sin negritas) y la cita al pie en *IBM Plex Mono*,
    en mayúsculas y con letras separadas (`GÉNESIS 19:16 · RVR1960`). Tinta hueso o negra, a la izquierda y sin sombra.
  - Colores nuevos en la paleta: hueso y negro.
- **Biblia en máximo 3 renglones**: los pasajes se reparten en diapositivas de ~3 renglones (≈ 40 letras por renglón en
  16:9, 30 en 4:3); un versículo largo se parte en un signo de puntuación o entre palabras. La pantalla además mide los
  renglones reales y achica la letra si se pasaría (también con MAYÚSCULAS). Se cambia en «＋ Biblia» → «Renglones por
  diapositiva» (2–6) y los pasajes del orden se vuelven a repartir solos (si no se editaron a mano).
- **Logo propio** (imagen) en «🎨 Tema»: se sube un PNG (se guarda como PNG para no perder lo transparente) y sale grande
  en «✨ Logo» (con el texto debajo, opcional) y, con «En la esquina de las diapositivas», chiquito abajo a la derecha.
  **Se guarda solo en ese dispositivo** (`localStorage`, como la imagen de fondo): no va dentro de la app, no se manda en
  «💾 Guardar orden» ni al control remoto. La pantalla del proyector lo recibe por el canal local.

### Archivos afectados
- Nuevos: `public/estilos/campo-pantalla-claro.svg` y `campo-pantalla-oscuro.svg` (el «campo» 16:9 del brief, en una
  tinta con transparencia).
- `src/projection/model.ts` (`BgPreset` carbon/hueso, `FontDef` con peso/itálica/letra del pie, `STYLES`,
  `charsPerLine`, `Slide.rows`, `ProjItem.bible`, `bibleSlides` con renglones, `passageSlides`, `estimateFontRatio` con
  máximo de renglones, `Theme.logoCorner`), `src/projection/store.ts` (`bibleLines`, `setBibleLines`, `logoImage`,
  `setLogoImage`), `src/projection/SlideView.tsx`, `src/projection/export.ts` (itálica, renglones y pie en mono en el
  PowerPoint), `src/views/projection/ProjectionPanel.tsx` (estilos, logo, `BibleLines`), `OutputWindow.tsx`,
  `projection.css`, `src/views/bible/BiblePanel.tsx` («📽 Proyectar» con los mismos renglones), `src/help/guides.ts`.
- `package.json`: `@fontsource/instrument-serif` y `@fontsource/ibm-plex-mono` (licencia OFL; solo el subconjunto latino).
  `src/main.tsx` las importa; `vite.config.ts` agrega `.woff2` y `estilos/*.svg` a la caché sin internet.

### Decisiones técnicas
- Las letras van dentro de la app (no de Google Fonts) para que funcionen sin internet y en la app de escritorio.
- El PowerPoint usa Georgia itálica y Consolas para el pie (las letras de la identidad pueden no estar en esa compu) y el
  color de fondo sin la retícula.
- Los pasajes agregados antes de este cambio no guardaban sus versículos: para repartirlos en 3 renglones hay que volver
  a agregarlos.

### Verificado (navegador local, RV1909)
- Estilo Jóvenes aplicado: retícula, versículo en itálica hueso a la izquierda y cita en mono; vista previa de los tres.
- Logo (`emmanuel_horizontal_blanco.png`, ~30 KB guardado): grande en «Logo» y chiquito en la esquina.
- Génesis 19:16-18 → 5 diapositivas de 2–3 renglones (letra 8–12 % del alto); con Clásico + MAYÚSCULAS también ≤ 3.
  Cambiar a 2 renglones → 7 diapositivas de 2. `vite build`: las dos letras y los dos fondos entran a la caché.
- **No verificado**: la pantalla del proyector real (segunda pantalla) con el logo; el PowerPoint exportado abierto en
  PowerPoint.

```mermaid
flowchart LR
    V[Versículos] --> S[bibleSlides: ≤ 3 × 40 letras, parte los largos]
    S --> SV[SlideView: mide renglones reales y achica si pasa de 3]
    T[🎨 Tema → Estilo Jóvenes] --> SV
    L[Logo PNG · solo este dispositivo] --> SV
    SV --> P[Proyector / miniaturas / PDF]
```

## 2026-12-09 — 🎬 Los videos del PowerPoint se reproducen

### Cambio
- Al importar un PowerPoint (📊 PowerPoint o arrastrándolo), los **videos de las diapositivas** (MP4, WebM, MOV) ahora se
  traen y **se reproducen** en «En vivo» y en la pantalla del proyector, encima de su portada y debajo del texto.
  Antes solo quedaba la portada (la imagen fija que PowerPoint guarda del video).
- Respetan lo que marcó PowerPoint: **repetir sin fin** («Repetir hasta que se detenga») y **sin sonido**. Si el video
  tiene sonido, suena solo en la pantalla del proyector (no en la vista de «En vivo», para no oírlo doble); si el
  navegador no deja reproducir con sonido sin un clic, arranca sin sonido.
- Si el video ocupa solo una parte de la diapositiva, sale en ese lugar y tamaño.
- Las miniaturas se quedan con la portada (no se reproducen 15 videos a la vez). Negro y Logo lo detienen.
- Un video que se usa en varias diapositivas se guarda una sola vez. Al quitar el elemento del orden se borran también.
- Videos WMV/AVI (que el navegador no reproduce) se quedan con la portada y el mensaje avisa que se conviertan a MP4.
- En la app de escritorio (diapositivas idénticas como imagen) los videos se agregan igual encima de cada imagen.

### Archivos afectados
- `src/projection/model.ts` (`Slide.video`, `SlideVideo`), `src/projection/pptxImport.ts` (`findVideo`, `saveVideo`,
  `pptxVideos`; `importPptx` devuelve también los videos no compatibles), `src/projection/SlideView.tsx` (`<video>`
  con `playVideo` / `videoSound`), `projection.css` (`.slide-video`), `ProjectionPanel.tsx`, `OutputWindow.tsx`,
  `src/help/guides.ts`.

### Decisiones técnicas
- PowerPoint guarda el video como una imagen (`p:pic`) con `a:videoFile` / `p14:media`; la repetición y el silencio van
  en `p:timing` → `p:video` → `p:cMediaNode` (`repeatCount="indefinite"`, `mute="1"` / `vol="0"`), ligados por el id
  de la forma. Se toma el video más grande de cada diapositiva.
- Los videos se guardan en IndexedDB como las imágenes (`lsa-proj-media`), solo en ese dispositivo; «💾 Guardar orden»
  no los incluye (igual que las imágenes del PowerPoint).
- La vista «En vivo» y el proyector reproducen cada uno su copia (no están sincronizados al cuadro).

### Verificado (navegador local, `Cantos_Viernes.pptx` del usuario: 15 diapositivas, 5 MP4 1920×1080)
- Import: «15 diapositivas… 5 videos se reproducen solos»; 5 videos guardados para 15 diapositivas, todos en bucle y
  sin sonido.
- En vivo y en la pantalla del proyector (`#/salida`): el video avanza (`paused: false`), y con «Siguiente» cambia al
  video de la diapositiva 2 en las dos. Solo hay un `<video>` en el panel (las miniaturas no reproducen).
- **No verificado**: la app de escritorio (camino de PowerPoint → imágenes + videos) y un video con sonido.

## 2026-12-09 — 📖 «Seguir leyendo» en los pasajes de la Biblia (Proyección)

### Cambio
- Debajo de las diapositivas de un pasaje hay dos botones con la vista previa del versículo:
  **«◀ Leer el anterior · Juan 3:15»** y **«Seguir leyendo · Juan 3:17 ▶»**. Cada clic agrega ese versículo al pasaje
  (aunque no se haya elegido al principio), vuelve a armar las diapositivas (con los renglones elegidos) y cambia el
  título («Juan 3:16-17»).
- Al final de un capítulo sigue con el próximo (Juan 3:36 → 4:1) y al principio con el último del anterior; al final
  del libro dice «Fin del libro». Se saltan los versículos vacíos de algunas Biblias.
- Lo que está en vivo no se mueve: al agregar el anterior, la diapositiva en vivo se recorre para seguir en el mismo
  texto. Si la última diapositiva está en vivo, «Seguir leyendo» se resalta; con → se pasa al versículo nuevo.

### Archivos afectados
- Nuevo `src/projection/bibleMore.ts` (`neighbor`, `withVerse`, `useNeighbor`).
- `src/projection/model.ts` (`BiblePassage.bibleId` y `n`: de qué Biblia y libro salió), `src/projection/store.ts`
  (`setPassage`), `src/views/projection/ProjectionPanel.tsx` (`KeepReading`; «＋ Biblia» guarda la Biblia),
  `src/views/bible/BiblePanel.tsx` («📽 Proyectar» también), `projection.css` (`.proj-more*`), `src/help/guides.ts`.

### Decisiones técnicas
- Los pasajes agregados antes solo guardaban la abreviatura («RV1909») y el nombre del libro: se busca la Biblia por esa
  abreviatura, así que también funcionan sin volver a agregarlos (si esa Biblia sigue instalada).
- Si el texto del pasaje se editó a mano (✎), ya no tiene los versículos y no salen los botones.

### Verificado (navegador local, RV1909)
- Pasaje viejo «Génesis 19:16-18»: botones 19:15 / 19:19 con vista previa → 16-19 → 15-19 → 14-19; con la última
  diapositiva en vivo, al agregar el anterior la pantalla siguió mostrando el mismo texto.
- Pasaje nuevo «Juan 3:36» → «Seguir leyendo» → «Juan 3:36; Juan 4:1» y el siguiente ya es 4:2.

## 2026-12-09 — 🖥 Vista «En vivo» más grande en Proyección

### Cambio
- La sección Proyección usa hasta **1640 px** de ancho (antes 1100, como las demás secciones) y la columna «En vivo»
  es **tan ancha como la de diapositivas** (antes era la más angosta). Así se distingue qué se está proyectando.
- En una pantalla de 1920: la vista en vivo pasa de ~270 px a **584 × 328 px**. En 1366 (laptop): ~358 px.
- La columna «Orden» conserva su ancho mínimo (255 px) para que los títulos no se partan.

### Archivos afectados
- `src/views/projection/projection.css` (`.section.sec-proyeccion` y columnas de `.proj-grid`).

### Verificado (navegador local)
- 1900 × 950: Orden 329 · Diapositivas 614 · En vivo 614 px; sin barra horizontal.
- 1366 × 768: Orden 255 · Diapositivas 388 · En vivo 388 px; títulos del orden sin partirse. Debajo de 1100 px se
  sigue usando el acomodo de antes (en vivo arriba).

## 2026-12-10 — Versión 0.1.3 de la app de escritorio

- Versión **0.1.3** (`package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock`); etiqueta
  `v0.1.3`. El .exe trae lo que solo estaba en la web desde la 0.1.2: Biblias Holy-Bible-XML (Beblia), autocompletar
  en «＋ Biblia», estilo Jóvenes + Biblia en 3 renglones + logo propio + videos del PowerPoint, «Seguir leyendo» y la
  vista «En vivo» más grande.

## 2026-12-11 — 📱 Control remoto: diapositivas en miniatura y ＋ Agregar desde el celular

### Cambio
- **Vista previa**: el celular ya no ve solo «1. Diapositiva» (las del PowerPoint no tienen texto). Ahora ve la
  **pantalla en vivo** como en el proyector (tema, fondo, logo, Negro/Fondo/Logo), la **siguiente** en chiquito y
  **todas las diapositivas en miniatura** (2 columnas). Las imágenes del PowerPoint, el fondo y el logo los manda la
  compu achicados (~480 px).
- **Ver sin proyectar**: en «Orden», tocar un elemento muestra sus diapositivas («👁 Viendo…»); tocar una la pone en
  vivo. El botón ▶ de cada renglón lo pone en vivo directo (como antes).
- **＋ Agregar** (pestaña nueva): 📜 **Biblia** (cita con el mismo autocompletar de la compu, en la versión que se usó
  la última vez), 🎵 **Canción** (Repertorio, Himnario y bóveda; busca por título, artista o número de himno) y 📢
  **Aviso**. «＋ Agregar al orden» lo pone **después de lo que está en vivo**; «▶ Proyectar ya» además lo pone en vivo.

### Archivos afectados
- Nuevo `src/projection/adders.ts`: arma pasajes (`bibleItem`), canciones (`songSources`, `searchSongs`, `songItem`) y
  avisos (`textItem`); antes vivía dentro de los diálogos de `ProjectionPanel.tsx`, que ahora lo usan.
- `src/remote/remote.ts`: protocolo 2 (`PROTOCOL`, `RemoteSlide`, `theme`/`bg`/`logo` en el estado, `rev` por
  elemento), preguntas `ask`/`answer` (`slides`, `bibles`, `suggest`, `addBible`, `songs`, `addSong`, `addText`,
  `media`) y miniaturas (`thumb`).
- `src/views/remote/RemoteControl.tsx` y `remote.css`: pantalla en vivo, cuadrícula, «Viendo», pestaña ＋ Agregar.
- `src/projection/store.ts`: `proj.addNext` (después de lo en vivo). `src/projection/SlideView.tsx`: `imageUrl`
  (imagen ya resuelta). `src/views/bible/BibleRefInput.tsx`: `suggest` (de dónde salen las sugerencias).
- Estilos movidos sin cambios: `.slide*` → `src/projection/slide.css` (lo importa `SlideView`) y `.bible-ac*` →
  `src/views/bible/bibleRef.css` (lo importa `BibleRefInput`), para usarlos en el celular sin cargar `projection.css`.
- `src/projection/sections.ts`: `sectionNames` acepta cualquier lista con `section`. `src/help/guides.ts`: ayuda del control remoto.
- «＋ Biblia» en la compu ahora recuerda la versión elegida (`lsa.bible.v`), la misma que usa el celular.

### Decisiones técnicas
- El celular no tiene las Biblias, canciones ni imágenes: **todo lo arma la compu** y el celular solo pregunta. Así se
  usa la Biblia instalada en la compu (p. ej. RVR1960) y las imágenes nunca salen completas.
- Supabase Realtime limita el tamaño de cada mensaje: una imagen por mensaje (`media`), JPEG ≤ 150 KB (el logo en PNG
  para no perder lo transparente). El estado solo lleva una huella del fondo y del logo (`@bg:…`, `@logo:…`).
- Las diapositivas de otro elemento se piden aparte (`slides`) y se vuelven a pedir solo si cambia su `rev`.
- **Compatibilidad**: si la compu tiene la versión anterior (sin `v: 2`, p. ej. la app de escritorio 0.1.3), el
  celular sigue funcionando como antes (texto) y la pestaña ＋ Agregar pide actualizar la app de la compu.

### Diagrama Mermaid — Agregar un pasaje desde el celular

```mermaid
sequenceDiagram
    participant Cel as 📱 Celular
    participant RT as Supabase Realtime
    participant PC as 💻 Compu (Proyección)
    Cel->>RT: ask {suggest, «juan 3:1»}
    RT->>PC: ask
    PC->>PC: suggestBible (Biblia de la compu)
    PC-->>Cel: answer [Juan 3:1, 3:10…]
    Cel->>RT: ask {addBible, «Juan 3:16-18», live}
    PC->>PC: bibleItem → proj.addNext → goLive
    PC-->>Cel: answer ✓ (5 diapositivas)
    PC-->>Cel: state (en vivo, tema, diapositivas)
    Cel->>RT: ask {media, [ids]}
    PC-->>Cel: media {id, miniatura} × n
```

### Verificado (navegador local: una pestaña como compu y otra como celular de 375 px)
- 4 diapositivas «de PowerPoint» (solo imagen): en el celular se ven la en vivo, la siguiente y las 4 miniaturas.
- Orden → «Cuán grande es Él»: se ven sus 2 diapositivas sin ponerla en vivo.
- «juan 3:1» sugiere 3:1, 3:10…; «Juan 3:16-18» + ▶ Proyectar ya → 5 diapositivas en vivo, después de «Cantos
  Viernes». Aviso → quedó después del pasaje. Canción: aparece el himno 1 del Himnario.
- La Proyección de la compu se ve igual y marca «1 celular». `npm run build` sin errores.
- **Falta**: probar con un celular real y la compu en otra red; la app de escritorio necesita una versión nueva
  (0.1.4) para tener esto.

### Agregado el mismo día — 📖 Leer anterior / Seguir leyendo en el celular
- Con un **pasaje de la Biblia en vivo**, debajo de Anterior/Siguiente salen «◀ Leer anterior · Juan 3:15» y
  «Seguir leyendo · Juan 3:19 ▶» con el principio del versículo; hacen lo mismo que en la compu (cruzan de capítulo;
  si la última diapositiva está en vivo se queda ahí y con «Siguiente» entra el versículo nuevo; «Seguir leyendo» se
  resalta). Si es el principio o el fin del libro lo dice; si el pasaje se editó a mano no salen.
- Código: preguntas `more` y `keepReading` en `src/remote/remote.ts` (usan `neighbor`/`withVerse` de
  `src/projection/bibleMore.ts` con la Biblia de la compu y `proj.setPassage`); `KeepReading` en
  `RemoteControl.tsx`; `.remote-more*` en `remote.css`.
- Verificado: Juan 3:16-18 con la última diapositiva en vivo → Seguir leyendo → 3:16-19, la pantalla no cambió y
  «Sigue» mostró el 3:19; Leer anterior → 3:15-19 y la pantalla siguió en el mismo texto. Sin errores en la consola.

## 2026-12-11 — 📶 Control remoto sin internet (app de escritorio)

### Cambio
- En la app de escritorio el control remoto ya **no depende del internet**: al activarlo, la compu prende un servidor
  pequeño en su Wi-Fi. El celular abre `http://IP-de-la-compu:47800/#/control/CÓDIGO` (el QR ya la trae) y **la página
  se la da la propia compu**, así que funciona aunque el router no tenga internet o se caiga a media reunión.
- La compu manda todo por los dos caminos: Wi-Fi y nube. El celular que abrió la página por el Wi-Fi usa ese camino y,
  si hay internet, la nube de respaldo. Cada orden («Siguiente», «Negro»…) va por **un solo** camino para que no se
  haga dos veces. Arriba dice «Conectado a la compu · 📶 Wi-Fi» o «· 🌐 internet».
- La ventana «📱 Control remoto» del .exe tiene dos pestañas: **📶 Mismo Wi-Fi (sin internet)** y **🌐 Por internet**,
  con el estado de cada camino y cuántos celulares hay (el mismo celular por los dos caminos cuenta una vez).
- Por el Wi-Fi las imágenes del PowerPoint van más grandes (~1280 px) que por internet (~480 px).
- Al desactivar el control remoto el servidor se apaga y el código deja de servir.
- En la web no cambia nada (el navegador no puede abrir un servidor).

### Archivos afectados
- Nuevo `src-tauri/src/lan.rs` (comandos `lan_start`, `lan_stop`, `lan_ips`); `src-tauri/src/lib.rs` los registra;
  `src-tauri/Cargo.toml` (+ `axum` con `ws`, `tokio`, `futures-util`, `if-addrs`).
- `src/platform/desktop.ts` (`lanStart`, `lanStop`, `lanIps`).
- `src/remote/remote.ts`: caminos (`Link`: `cloud` y `lan`), `HostState` con `cloud`, `lan`, `lanError`; `lanUrl`,
  `servedByLan`, `refreshLanIps`; miniaturas grandes por el Wi-Fi (`thumb(id, big)`).
- `src/views/remote/RemoteControl.tsx` (`useRemote` con los dos caminos, `Via`), `remote.css` (`.remote-via`).
- `src/views/projection/RemoteHost.tsx` (pestañas Wi-Fi / internet, elegir red, estado) y `projection.css`.

### Decisiones técnicas
- **El servidor solo pasa mensajes**: toda la lógica sigue en la página de la compu. La ventana de la app se conecta a
  su propio servidor (`ws://127.0.0.1:PUERTO/ws?role=pc`) y los celulares con `role=phone`; así el protocolo es el
  mismo que por Supabase (`state`, `cmd`, `ask`, `answer`, `media`, más `presence` del servidor).
- **Seguridad**: hace falta el código (cambia cada vez); `role=pc` solo se acepta desde la propia compu; al cambiar el
  código se cierran las conexiones viejas; el servidor solo entrega los archivos de la app (rechaza `..`).
- **La página sale del .exe** (`asset_resolver`), no de internet: en desarrollo Tauri la lee de `dist-desktop/`
  (hay que correr `npm run build:desktop` antes).
- **Qué dirección poner en el QR**: primero la IP con la que la compu sale a su router (socket UDP «conectado», sin
  mandar nada; funciona aunque el router no tenga internet), luego la zona de cobertura de la compu (192.168.137.x),
  luego Wi-Fi/Ethernet; VirtualBox (192.168.56.x), Tailscale (100.64/10) y Bluetooth al final. Si hay varias se elige.
- **Firewall de Windows**: la primera vez que la app abre el puerto, Windows pregunta si la deja usar la red; hay que
  aceptar en «redes privadas». (Pendiente: que el instalador deje la regla lista.)
- El celular abierto desde `https://…vercel.app` no puede usar el Wi-Fi (el navegador bloquea `ws://` desde una página
  `https`): por eso el QR del .exe apunta a la dirección local.

### Diagrama Mermaid — Dos caminos

```mermaid
flowchart LR
    subgraph PC[💻 App de escritorio]
      UI[Página de Proyección<br/>remote.ts] -- ws://127.0.0.1 role=pc --> S[lan.rs<br/>axum :47800]
      UI -- Supabase Realtime --> N[(🌐 Nube)]
    end
    S -- página + WebSocket<br/>mismo Wi-Fi, sin internet --> C[📱 Celular<br/>http://192.168.1.38:47800]
    N -. respaldo si hay internet .-> C
```

### Verificado (esta PC: app de prueba `target/debug` + el navegador como celular)
- La ventana «📱 Control remoto» del .exe mostró «📶 Wi-Fi: ● listo» y «🌐 Internet: ● conectado».
- El «celular» abrió `http://192.168.1.38:47800/#/control/…`: la página vino del .exe y dijo «Conectado a la compu ·
  📶 Wi-Fi». Con **la nube bloqueada en el celular** (21 intentos de Supabase cortados), «Negro» funcionó ida y vuelta
  y la compu marcó «1 celular conectado».
- Al desactivar el control remoto, la dirección dejó de contestar.
- Red sugerida en esta PC: Wi-Fi 192.168.1.38 (antes salía VirtualBox 192.168.56.1); prueba `cargo test lan::`.
- La web por internet sigue igual («· 🌐 internet», «1 celular conectado»). `npm run build` y `cargo check` pasan.
- **Falta**: celular real con el internet del router apagado; zona de cobertura de la compu; Windows preguntó por el
  Firewall y la respuesta se dejó al dueño.

## 2026-12-11 — Versión 0.1.4 de la app de escritorio

- Versión **0.1.4** (`package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock`); etiqueta
  `v0.1.4`. El .exe trae el control remoto nuevo: diapositivas en miniatura, ＋ Agregar (Biblia, cantos, avisos),
  Leer anterior / Seguir leyendo y el **modo sin internet** (📶 Mismo Wi-Fi).

## 2026-12-11 — 🛡 «Permitir en el Firewall» en el control remoto

### Problema
- En la compu del dueño el celular no abría la página del control por Wi-Fi. La red Wi-Fi estaba como **pública** y,
  cuando Windows preguntó por la app, quedó guardado **Bloquear** (reglas `live-stage-assistant.exe`, entrada,
  Bloquear, perfil Público). El aviso de «tu organización» de Windows es el texto genérico cuando hace falta ser
  administrador.

### Cambio
- La pestaña «📶 Mismo Wi-Fi» revisa el Firewall. Si la app está bloqueada (o no tiene permiso), sale un aviso con el
  botón **«🛡 Permitir en el Firewall»**: pide el «Sí» de administrador de Windows una vez, quita los bloqueos de esta
  app y agrega la regla «Live Stage Assistant - control remoto (Wi-Fi)». Si ya está, dice «🛡 Firewall: ● permitido».
- La regla deja entrar solo a esta app (su .exe), solo TCP 47800–47809 y solo desde la red local (`LocalSubnet`).
- En Mac/Linux y en la web no aparece.

### Archivos afectados
- Nuevo `src-tauri/src/firewall.rs` (`firewall_status`, `firewall_allow`); `src-tauri/src/lib.rs`; `Cargo.toml`
  (`base64`, que ya venía con Tauri).
- `src/platform/desktop.ts` (`FirewallStatus`, `firewallStatus`, `firewallAllow`).
- `src/views/projection/RemoteHost.tsx` (`FirewallCheck`), `projection.css` (`.remote-fw`).

### Decisiones técnicas
- PowerShell con `-EncodedCommand` (sin ventana) para no romper rutas con espacios. Revisar es por nombre de regla
  (rápido); se compara la ruta del .exe sin importar mayúsculas (Windows la guarda en minúsculas).
- Permitir: `Start-Process -Verb RunAs` (la ventana UAC de Windows) y se espera a que termine; si no se acepta, avisa.
- El instalador no pone la regla porque se instala sin permisos de administrador.

### Verificado
- En la compu del dueño (con su permiso) se quitaron 4 reglas de bloqueo y se agregó la regla para la app instalada.
- App de prueba: el aviso salió («tiene bloqueada la app»); con el botón y el «Sí» de Windows se quitó el bloqueo,
  se creó la regla y la ventana pasó a «🛡 Firewall de Windows: ● permitido». `cargo test firewall::` pasa.
- Corregido antes de unir: al permitir la versión de prueba se borraba la regla de la app instalada (se llaman
  igual); ahora solo se reemplaza la regla del mismo .exe. Se restauró la regla de la app instalada.
- La ventana propia de Windows («¿Quieres permitir que las redes públicas…?») puede salir con «Permitir» gris y «Tu
  organización administra esta configuración»: por eso el botón usa la ventana de administrador (UAC) en su lugar.

## 2026-12-11 — Versión 0.1.5 de la app de escritorio

- Versión **0.1.5** (`package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml`, `Cargo.lock`); etiqueta
  `v0.1.5`. Trae el botón «🛡 Permitir en el Firewall» del control remoto por Wi-Fi.
