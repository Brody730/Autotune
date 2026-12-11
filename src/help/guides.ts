import type { SectionId } from '../app/sections';

/**
 * Instrucciones de cada sección. Es la misma información para:
 * la tarjeta de Inicio (`summary`), el botón «Cómo se usa» de cada sección y
 * la página de Ayuda. Si cambia cómo funciona algo, se actualiza aquí.
 */

export interface Guide {
  /** Una línea: para qué sirve (va en la tarjeta de Inicio). */
  summary: string;
  /** Un párrafo corto con más detalle. */
  what: string;
  steps: string[];
  tips?: string[];
  problems?: { q: string; a: string }[];
  /** Qué necesita para funcionar (cuenta, compu, internet…). */
  needs?: string;
}

export const GUIDES: Record<SectionId, Guide> = {
  inicio: {
    summary: 'Tu punto de partida: todas las secciones y para qué sirven.',
    what: 'La app está ordenada según el momento: Preparar (antes del servicio), En vivo (durante el servicio) y Ensayar (para mejorar). Cada sección tiene su botón «Cómo se usa» con los pasos.',
    steps: [
      'Antes del servicio: arma tu repertorio, carga los himnos, prepara la lista del servicio y separa las pistas que necesites.',
      'Durante el servicio: abre Escenario en el dispositivo que escucha a la voz principal; si tocas con la banda, dirige o únete a la JAM.',
      'Para mejorar: practica tu instrumento con puntaje y escucha las grabaciones de los servicios.',
    ],
    tips: ['El menú de la izquierda (o el de abajo en el celular) te lleva a cualquier sección.', 'Puedes repetir el recorrido de bienvenida desde Ayuda.'],
  },

  escenario: {
    summary: 'Escucha al cantante: nota, tono, acordes transportados y la letra que avanza.',
    what: 'Pon el dispositivo cerca de la voz principal (o conecta la interfaz de audio). La app detecta la nota y la tonalidad, reconoce la alabanza, muestra la letra que sigue al cantante y los acordes ya transportados al tono en que se está cantando.',
    steps: [
      'Elige tu micrófono o interfaz en el selector 🎤 y permite el acceso cuando el navegador lo pida.',
      'Canta o toca: la nota aparece al instante y, tras unos segundos, la tonalidad con sus notas.',
      'La canción se reconoce sola por lo que se canta. Si no, búscala por nombre o usa «Identificar audio» con una grabación sonando.',
      'Pulsa «Acordes» para pegar el cifrado de esa canción una sola vez: desde entonces se transporta solo al tono que cantes.',
      'Pulsa REC para grabar el servicio o el ensayo; queda en Ensayar → Grabaciones con una marca en cada canción.',
    ],
    tips: [
      'El candado 🔓/🔒 fija la tonalidad para que no cambie a media canción.',
      'Con − / auto / + ajustas el tono de los acordes a mano.',
      'Flechas ↑/↓ o un pedal Bluetooth (PageUp/PageDown) mueven la letra.',
      'Do‑Re‑Mi / C‑D‑E cambia la notación en toda la app.',
      'El micrófono sigue escuchando aunque cambies de sección (la JAM y la grabación no se cortan).',
    ],
    problems: [
      { q: 'Dice «Sin micrófono»', a: 'Da permiso en el candado de la barra de direcciones y pulsa Reintentar. Si otra app usa el micrófono (Zoom, OBS…), ciérrala.' },
      { q: 'No reconoce la canción por voz', a: 'El reconocimiento por voz funciona en Chrome y Edge (Brave lo bloquea). Busca la canción por nombre, o pon tu clave de AudD en ⚙ para más búsquedas al día.' },
      { q: 'La tonalidad cambia sola', a: 'Fíjala con el candado 🔒 o pulsa ↺ para empezar de cero al cambiar de canción.' },
    ],
  },

  repertorio: {
    summary: 'Tus canciones con el tono en que las cantas, medleys y tus listas de Spotify.',
    what: 'Cada canción que se reconoce en el escenario se guarda aquí sola, con el tono en que se cantó y el rango de notas. También puedes crear tus propias canciones pegando la letra y los acordes.',
    steps: [
      'Busca una canción y ábrela: ves su tono original, el tono en que la cantaste y su cifrado.',
      'Con «Mi tono» (− / original / +) la pasas al tono que mejor te queda; si mediste tu rango vocal, la app te sugiere uno.',
      '«＋ Crear mi canción» para pegar la letra con acordes o subir un .txt / ChordPro.',
      'En «Medleys y sesiones» está cada servicio que cantaste; márcalo con ★ para guardarlo como medley y usa «Ensayar en mi tono».',
      'En «🎧 Spotify» conecta tu cuenta (la primera vez te guía paso a paso), abre una de tus listas y pulsa «Traer al Repertorio con letra»; después puedes mandarlas a Proyección.',
    ],
    tips: [
      'Haz un respaldo de vez en cuando en Cuenta y ajustes → Exportar.',
      'De Spotify solo se importa la lista de canciones: el audio no se puede descargar (va cifrado y sus reglas lo prohíben).',
    ],
    problems: [
      { q: 'No veo mis canciones en otro dispositivo', a: 'Inicia sesión en Cuenta y ajustes con la misma cuenta en los dos dispositivos: se sincronizan solas.' },
      { q: 'Spotify dice que no tengo permiso', a: 'Tu correo de Spotify tiene que estar en «User Management» de la app de Spotify del ministerio (máximo 5 personas, regla de Spotify).' },
      { q: 'Una lista sale con 🔒', a: 'Desde 2026 Spotify solo deja leer las canciones de listas tuyas o colaborativas. En Spotify, agrega sus canciones a una lista tuya.' },
    ],
  },

  himnario: {
    summary: 'Himnos de Gloria y Triunfo con acordes, sin internet y con desplazamiento automático.',
    what: 'Lista del 1 al 329 para buscar por número o por palabras de la letra. El visor tiene pantalla completa, desplazamiento automático, acordes resaltados, transporte, capo y modo para proyector.',
    steps: [
      'Escribe el número y pulsa Enter para abrirlo, o busca por palabras de la letra (sin importar acentos).',
      'La app no trae las letras: cárgalas con el editor de cada himno (pega y pulsa 🧹 Limpiar pegado) o con Importar (.json, .txt o .cho).',
      'En el visor: ▶ inicia el desplazamiento (con cuenta regresiva), los botones de los lados cambian la velocidad, − / + transportan medio tono y «Solo acordes» / «Solo letra» cambian la vista.',
      '🎤 Escenario manda el himno al escenario para seguir el tono en vivo.',
    ],
    tips: [
      'Pedal o teclado: PageDown/PageUp avanzan pantalla, ←/→ himno anterior/siguiente, espacio inicia/pausa, F pantalla completa.',
      '«Lista del culto» arma el orden de los himnos de hoy.',
      '⤒ Respaldo .json pasa todo tu himnario a otro músico o al celular.',
    ],
    needs: 'Cada iglesia carga los himnos que tiene derecho a usar (ver docs/HIMNARIO.md).',
  },

  biblia: {
    summary: 'La Biblia sin internet: busca citas o palabras y compara versiones.',
    what: 'Instala la Reina-Valera 1909 con un clic o importa otras versiones en XML (los mismos archivos que usa OpenLP). Busca «Juan 3:16», «Salmo 23» o palabras, lee capítulo por capítulo, compara dos versiones lado a lado y copia los versículos que elijas.',
    steps: [
      'La primera vez: «Instalar Reina-Valera 1909» (dominio público) o «Importar archivo XML» con otra versión (OSIS, Zefania, OpenSong, USFX o Holy-Bible-XML de Beblia).',
      'Escribe una cita y pulsa Buscar: «Juan 3:16», «Jn 3.16-18», «1 Co 13:4-7», «Salmo 23», «Primera de Juan 4:8», «Mt 5:3-12; 6:9».',
      'Si lo que escribes no es una cita, busca esas palabras en toda la Biblia (sin importar acentos). Entre comillas busca la frase exacta: «"no temas"».',
      'Toca los versículos para seleccionarlos (Mayús + clic elige un tramo) y pulsa Copiar: se copian con la cita y la versión.',
      'En «Comparar con» elige otra versión instalada para verlas lado a lado.',
    ],
    tips: [
      '◀ ▶ o las flechas ← → del teclado cambian de capítulo; con el botón del libro eliges libro y capítulo.',
      'A− / A+ cambian el tamaño de la letra (se guarda en este dispositivo).',
      'En Versiones puedes renombrar, borrar o guardar un respaldo .json para pasar una versión a otro dispositivo.',
      '«📽 Proyectar» manda los versículos elegidos al orden de Proyección como diapositivas.',
    ],
    needs: 'Importa solo versiones que tu iglesia tenga derecho a usar: RVR1960, NVI, NTV y LBLA tienen derechos de autor; la RV1909 es de dominio público.',
    problems: [
      { q: 'Dice que no reconoce el formato', a: 'Acepto OSIS, Zefania, OpenSong, USFX y Holy-Bible-XML (Beblia) en XML. Los módulos de e-Sword, MySword o SWORD todavía no se pueden importar.' },
      { q: 'Faltan libros', a: 'Solo se guardan los 66 libros de la Biblia protestante; al importar se avisa cuáles se omitieron.' },
      { q: 'Una cita abre otro libro', a: 'Escribe más letras del libro («Fil» es Filipenses, «Flm» es Filemón) o el nombre completo.' },
    ],
  },

  servicios: {
    summary: 'El orden de cada servicio o ensayo, con el tono de cada canción, para toda la banda.',
    what: 'Arma la lista de un servicio, ensayo o evento con fecha. Cada canción lleva su tono y notas («coro x2»). Toda la banda la ve al momento y desde aquí se dirige la JAM con esa lista.',
    steps: [
      'Inicia sesión y crea o únete a tu ministerio (en Banda y JAM).',
      'Crea un servicio, ensayo o evento con su fecha.',
      'Agrega canciones de la bóveda, ordénalas con ↑↓ y elige el tono de cada una.',
      '«Modo ensayo» muestra todos los cifrados seguidos, cada uno en su tono; se puede descargar en .txt o imprimir.',
      '«Usar en la JAM» abre el escenario dirigiendo la JAM con esa lista (⏮/⏭ para pasar de canción).',
    ],
    needs: 'Necesita cuenta y un ministerio (gratis).',
    problems: [{ q: 'No me deja crear servicios', a: 'Primero inicia sesión en Cuenta y ajustes y luego crea o únete a una banda en Banda y JAM.' }],
  },

  pistas: {
    summary: 'Separa canciones o importa tu multitrack; letra tipo karaoke y paquete para tu programa de audio.',
    what: 'Pega un enlace de YouTube o sube un audio: el Motor de pistas (un programa en tu compu) separa los instrumentos, detecta tempo, tono, acordes y las notas del bajo y la voz. Después mezclas, cambias tono o velocidad y descargas todo.',
    steps: [
      'Instala y abre el «Motor de pistas» en tu computadora (Windows o Mac): esta pantalla te guía con el instalador.',
      'Pega el enlace o sube tu archivo y elige 4 pistas (voz, batería, bajo, otros) o 6 (más guitarra y piano).',
      'En el mezclador: volumen, M (silencio) y S (solo) por pista, tramo A–B para repetir y atajos como «Sin bajo» o «Karaoke».',
      'Cambia el tono (±6) o la velocidad (50–125 %) sin deformar el sonido; los acordes se transportan solos.',
      '¿Ya tienes las pistas por separado (multitrack comprado o grabado)? «📂 Importar un multitrack propio»: elige los archivos, revisa qué es cada uno y guarda. No necesita el motor.',
      '«📦 Paquete multitrack» descarga un ZIP con cada pista (MP3 o WAV), click, letra (.lrc/.srt), MIDI con marcas y letra, proyecto de REAPER y diapositivas. Se arma en el navegador, sin el motor.',
      'En «🎤 Letra y karaoke» trae la letra (LRCLIB con tiempos, o la del cifrado), pulsa «⏺ Marcar tiempos al ritmo», reproduce y presiona Enter justo cuando empieza cada renglón (↑ regresa uno).',
      'Con «⏱ Seguir la pista en el proyector» la canción entra al orden de Proyección y, al reproducir, las diapositivas cambian solas en la pantalla del proyector.',
      'Con el motor abierto, «🤖 Alinear con el motor» marca solo cuándo empieza cada palabra (la letra debe estar completa, con los coros repetidos como se cantan).',
    ],
    tips: [
      'Cada canción separada queda guardada en este dispositivo: después funciona sin el motor y sin internet.',
      'En «✎ Editar letra», una línea [Coro] marca la sección; así las diapositivas se arman por sección.',
      'Si toda la letra va un poco adelantada o atrasada, muévela con −¼ s / +¼ s; cada renglón también tiene ⟲ (poner el momento actual) y − / +.',
      '«⤓ .lrc» descarga la letra con tiempos para otros programas; la Práctica y el cifrado también usan estos tiempos.',
      '«＋ Intro / Interludio / Solo / Final» marca las partes instrumentales: en el proyector se ve solo el fondo y en el paquete salen como marcas.',
      'El paquete trae un LEEME con cómo abrirlo en REAPER, Ableton, Logic y apps de secuencias.',
    ],
    problems: [
      { q: 'No se conecta al motor', a: 'Deja abierta la ventana del Motor de pistas. Si el navegador pregunta por «Acceso a la red local» (Chrome/Edge) o «localhost» (Brave), permítelo. En la app de escritorio no hace falta nada de esto: el motor se abre solo al entrar a Pistas.' },
      { q: 'Uso la app de escritorio y no veo mis canciones', a: 'La app de escritorio guarda sus datos aparte del navegador. Pasa tus canciones con Cuenta y ajustes → Exportar respaldo (en el navegador) e Importar (en la app), o entra con tu cuenta en los dos. Las pistas se vuelven a separar o se importan como multitrack.' },
      { q: 'En el celular no aparece', a: 'La separación necesita la computadora; en el celular todavía no está disponible.' },
      { q: 'Los acordes no son exactos', a: 'Son una estimación automática (mayores y menores, compás de 4/4). Puedes corregir el cifrado en la pestaña de cifrado.' },
      { q: '«Alinear» dice que actualice el motor', a: 'Tu Motor de pistas es de una versión anterior: vuelve a descargar y correr el instalador desde esta pantalla (se conservan tus canciones). La primera alineación descarga el modelo de voz (~1.2 GB).' },
      { q: 'No puedo cambiar el tono de un multitrack importado', a: 'Todavía no: el cambio de tono y velocidad lo hace el motor y solo con las canciones que él separó.' },
    ],
    needs: 'Separar canciones y alinear la letra necesitan el Motor de pistas en la computadora; importar un multitrack, la letra y el paquete funcionan sin él.',
  },

  proyeccion: {
    summary: 'Letras, versículos y avisos en el proyector, como en OpenLP.',
    what: 'Arma el orden del servicio con canciones, himnos, pasajes de la Biblia y avisos. Cada elemento se convierte en diapositivas que puedes editar. Abre la pantalla del proyector (otra ventana) y con un clic pones cada diapositiva en vivo.',
    steps: [
      'Conecta el proyector o la TV a la compu (como segunda pantalla) y pulsa «🖥 Abrir pantalla del proyector». En Chrome y Edge se abre directo en esa pantalla; si no, arrástrala allá y pulsa F para pantalla completa.',
      'Agrega al orden: «＋ Canción / himno» (de tu Repertorio, la bóveda o el Himnario), «＋ Biblia» (escribe la cita), «＋ Aviso» o «⛪ Desde un servicio» para traer la lista de tu banda.',
      'Elige un elemento del orden y haz clic en una diapositiva para ponerla en vivo. Después avanza con → o Espacio (o un pedal) y regresa con ←.',
      'Negro (B), Solo fondo (T) y Logo (L) tapan el texto cuando hace falta; al pulsarlos otra vez vuelve la diapositiva.',
      '«🎨 Tema» cambia el fondo (colores o una imagen tuya), la letra, el tamaño y si va el título o la cita al pie. Arriba hay estilos listos de un clic: Clásico, Jóvenes y Jóvenes claro (retícula, versículo en itálica y la cita en letra de máquina).',
      'Tu logo: en «🎨 Tema» → «Subir logo (PNG)». Sale en el botón «✨ Logo» y, si activas «En la esquina», chiquito abajo a la derecha de cada diapositiva. Se guarda solo en esa compu.',
      'Pista y letra juntas: en una canción, «🎚 Vincular pista…» (de 🎚 Pistas) y luego «▶ Tocar con su pista» o la tecla P. Suena la pista y, si tiene la letra con tiempos, las diapositivas avanzan solas. Con «Al terminar, tocar la siguiente» el servicio corre solo.',
      '🕒 Línea del tiempo: arma el culto completo con horas. Pon a qué hora empieza, agrega momentos (Bienvenida, Ofrenda, Oración, Prédica…) o usa la plantilla de culto, y escribe los minutos de cada parte: las horas se acomodan solas. «Alabanza y adoración» es un bloque (30 min): los cantos que van debajo cuentan dentro y te dice si caben o se pasa. Todo se edita ahí mismo; arrastra (⠿) o usa ↑ ↓ para mover. Arriba de las diapositivas queda una barra con la hora actual y si van atrasados.',
      '▶ Iniciar culto (en la barra del tiempo): la línea arranca a esa hora y se pone la primera parte. «⏭ Siguiente» (o la tecla N) pasa a la siguiente parte: pone sus diapositivas, toca su pista o, si es un momento como la Ofrenda, deja solo el fondo. Se ve el tiempo que lleva y si van atrasados. «⏹ Terminar» deja el logo.',
      '🎚 Mezcla de la pista (en la caja «Pista»): volumen general, «🎤 Sin voz» con un clic y, en «Mezcla», cada instrumento con su volumen, M (silenciar) y S (solo). «💾 Guardar mezcla» la deja así para la próxima vez.',
      '📊 PowerPoint (la prédica del pastor): «📊 PowerPoint» o arrastra el .pptx al orden. En la app de escritorio en Windows con PowerPoint instalado se ve idéntica (cada diapositiva como imagen); si no, trae el texto y las imágenes de cada diapositiva con tu tema. Los videos (MP4) también se traen y se reproducen solos en vivo y en el proyector, con la repetición y el sonido que tenían en PowerPoint. Las diapositivas ocultas no se traen.',
      '✨ Generar letra: si una canción no tiene diapositivas, la app busca la letra sola en internet (con Estrofas y Coro cuando se repiten). Si tiene pista y el Motor de pistas está abierto, además la sincroniza con la voz para que las diapositivas avancen solas.',
      '🔁 Repetir: con una canción en vivo, toca «Coro», «Puente»… (o R para repetir la parte que suena). Al terminar la parte actual se regresa a esa parte; con pista, la música también regresa justo a tiempo. ✕ Cancelar si ya no se repite.',
      '📱 Control remoto: «📱 Control remoto» muestra un QR y un código. Escanéalo con el celular (o en el celular: Inicio → 📱 Control remoto y escribe el código) para pasar diapositivas, repetir coro o puente, tocar la pista y poner negro desde cualquier lugar. Ahí ves las diapositivas en miniatura (toca un elemento del Orden para verlas sin proyectarlas) con un pasaje en vivo tienes «Leer anterior» y «Seguir leyendo», y en «＋ Agregar» pones un pasaje de la Biblia, una canción o un aviso sin ir a la compu. En la web necesita internet en los dos; en la app de escritorio usa la pestaña «📶 Mismo Wi-Fi»: funciona sin internet si el celular está en el mismo Wi-Fi que la compu.',
    ],
    tips: [
      '✎ edita las diapositivas como texto: cada bloque separado por un renglón en blanco es una diapositiva y [Coro] nombra la sección.',
      'En las canciones con el coro escrito una sola vez, el coro se repite solo después de cada estrofa.',
      'Los pasajes de la Biblia salen en diapositivas de máximo 3 renglones (un versículo largo se parte). Se cambia en «＋ Biblia» → «Renglones por diapositiva» y se vuelven a repartir los pasajes del orden.',
      '📖 Seguir leyendo: debajo de las diapositivas de un pasaje están «◀ Leer el anterior» y «Seguir leyendo ▶» (con el versículo que sigue). Cada clic agrega un versículo, aunque no lo hayas elegido al principio, y sigue en el próximo capítulo. Lo que está en vivo no se mueve.',
      'Desde el Himnario («📽 Proyectar») y la Biblia (selecciona versículos → «📽 Proyectar») también se agregan al orden.',
      '«⤓ PowerPoint» y «🖨 PDF / Imprimir» exportan todo el orden; «⤓ OpenLyrics» exporta una canción para OpenLP.',
      '«💾 Guardar orden» guarda el servicio en un archivo para abrirlo en otra compu.',
    ],
    problems: [
      { q: 'No se abre la pantalla del proyector', a: 'El navegador bloqueó la ventana emergente: permite las ventanas emergentes para esta página (icono en la barra de direcciones) y vuelve a pulsar el botón.' },
      { q: 'La pantalla se abrió en la compu y no en el proyector', a: 'Arrástrala a la otra pantalla y pulsa F. En Chrome/Edge, si te pregunta por «administrar ventanas en todas tus pantallas», acepta para que se abra sola allá la próxima vez.' },
      { q: 'Dice «Sin pantalla de salida»', a: 'La pantalla del proyector tiene que estar abierta en el mismo navegador y en la misma compu.' },
    ],
    needs: 'Funciona sin internet. La pantalla del proyector se abre en la misma compu (otra ventana).',
  },

  banda: {
    summary: 'Tu ministerio: bóveda de cifrados compartida, integrantes y JAM en vivo.',
    what: 'Une a todo el ministerio. En la JAM, el dispositivo que escucha a la voz principal transmite la canción, la línea que se canta y los acordes ya transportados a la pantalla de cada integrante, según su instrumento.',
    steps: [
      'Crea tu ministerio o únete con el código de invitación (el botón Invitar lo manda por WhatsApp).',
      'En la Bóveda agrega los cifrados: pégalos desde LaCuerda o Cifra Club (se limpian solos) o importa archivos .cho/.txt.',
      '«🎤 Dirigir JAM aquí» en el dispositivo que escucha a la voz principal.',
      '«👥 Unirme a la JAM» en los demás: cada quien elige su vista (acordes, bajo, batería, letra o proyección).',
      'Quien dirige manda avisos que salen en grande en todas las pantallas: Coro, Repetir, Puente, Final, Subir, Bajar.',
    ],
    tips: ['Las canciones de la bóveda también se reconocen por voz y su cifrado tiene prioridad en el escenario.', 'Cada integrante puede cambiar su rol en Integrantes.'],
    needs: 'Necesita cuenta e internet.',
    problems: [{ q: 'Los integrantes no ven la JAM', a: 'Todos deben estar en la misma banda, con internet, y quien dirige debe tener el escenario escuchando.' }],
  },

  practica: {
    summary: 'Toca tu bajo sobre una pista, estilo Guitar Hero, con puntaje.',
    what: 'Elige una canción y un estilo (norteña, cumbia, vals, rock, balada, alabanza) o la grabación original separada en Pistas. La app escucha cada nota que tocas, la califica y te dice si te adelantas o te atrasas.',
    steps: [
      'Conecta el bajo a tu interfaz de audio y elígela en el selector 🎤 de esta sección.',
      'Elige una canción con acordes (Repertorio o bóveda) o una separada en Pistas («Original (automático)»).',
      'Ajusta estilo, BPM, tono y compases por acorde, y pulsa empezar: hay un compás de cuenta.',
      'Verde = nota perfecta o bien, rojo = fallada. Las notas de adorno no cuentan como error.',
      'Al final ves tu puntaje, si vas a tiempo y la grabación de tu toma.',
    ],
    tips: ['Si siempre dice que te atrasas, usa «Ajustar latencia» en los resultados.'],
    problems: [{ q: 'No aparece ninguna canción', a: 'Agrega una canción con acordes en Repertorio o separa una en Pistas.' }],
  },

  grabaciones: {
    summary: 'Las grabaciones de tus servicios, ensayos y prácticas, con una marca en cada canción.',
    what: 'Todo lo que grabas con REC (en Escenario) o en Práctica se guarda en este dispositivo, en trozos de 2 segundos para no perderse aunque se cierre la pestaña.',
    steps: ['Graba con REC en Escenario.', 'Aquí escucha, salta a cada canción marcada, renombra, descarga o borra.', 'Abajo ves cuánto espacio ocupan.'],
    problems: [
      { q: 'Se borró una grabación', a: 'Si al dispositivo le falta espacio, el navegador puede borrar datos. Descarga las grabaciones importantes.' },
    ],
  },

  cuenta: {
    summary: 'Cuenta opcional, rango vocal, instalar la app y respaldos.',
    what: 'Sin cuenta todo funciona y se guarda en este dispositivo. Con cuenta (Google o tu correo) tus canciones y sesiones se sincronizan y puedes usar Banda, Servicios y JAM.',
    steps: [
      'Inicia sesión con Google o con tu correo: llega un correo con un enlace y un código de 6 dígitos (en la app de escritorio se usa el código). Si no llega, revisa Spam o Promociones.',
      'Mide tu rango vocal: canta tu nota más grave y tu nota más aguda; con eso la app sugiere tu tono en cada canción.',
      '«Instalar» pone la app en tu pantalla de inicio (en iPhone: Compartir → Agregar a inicio).',
      'Exporta un respaldo (.json) de canciones, cifrados y medleys, o impórtalo en otro dispositivo.',
    ],
  },

  ayuda: {
    summary: 'Todas las instrucciones juntas y las preguntas frecuentes.',
    what: 'Aquí están las guías de todas las secciones. En cada sección también tienes el botón «Cómo se usa».',
    steps: [],
  },
};

export const FAQ: { q: string; a: string }[] = [
  { q: '¿Qué navegador uso?', a: 'Chrome o Edge en la computadora y Chrome en Android. En iPhone funciona Safari, pero sin reconocimiento de canción por voz.' },
  {
    q: '¿Funciona sin internet?',
    a: 'Sí: el tono y los acordes del Escenario, el Himnario, la Biblia (ya instalada), tu Repertorio y las pistas ya separadas. Necesitan internet el reconocimiento por voz, la búsqueda de letras, la Banda, los Servicios y la JAM.',
  },
  { q: '¿Dónde se guardan mis datos?', a: 'En este dispositivo. Si inicias sesión, también en tu cuenta para tenerlos en tus otros dispositivos.' },
  { q: '¿Por qué ya no se enciende el micrófono al abrir la app?', a: 'Ahora solo se enciende al entrar a Escenario, a Práctica o al medir tu rango vocal. Una vez encendido, sigue escuchando aunque cambies de sección.' },
  {
    q: '¿Qué versiones de la Biblia puedo usar?',
    a: 'La Reina-Valera 1909 viene incluida (es de dominio público). Otras se importan en XML (OSIS, Zefania, OpenSong, USFX o Holy-Bible-XML de Beblia), solo si tu iglesia tiene derecho a usarlas.',
  },
  {
    q: '¿Puedo bajar canciones de Spotify?',
    a: 'No: el audio de Spotify va cifrado y sus reglas lo prohíben, aun con Premium. Sí puedes importar tus listas (título y artista) al Repertorio, con su letra, y a la Proyección.',
  },
  { q: '¿Cómo reporto un error o propongo una mejora?', a: 'En el menú: «💬 Enviar comentarios» (o en Ayuda). Llega directo a quien hace la app. Si quieres respuesta, deja tu correo o WhatsApp.' },
  { q: '¿Hay app para la computadora?', a: 'Sí: para Windows, Mac y Linux. Descárgala desde Inicio («App para la compu») o en Cuenta y ajustes. Trae el Motor de pistas automático y la pantalla del proyector directo en la segunda pantalla.' },
];
