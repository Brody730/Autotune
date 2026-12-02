/**
 * Nombres de las pistas. Las que separa el motor tienen nombre fijo
 * (vocals, drums…); las de un multitrack importado pueden llamarse como sea
 * (pad, click, coros…), y su nombre visible se guarda en la pista.
 */

export const STEM_INFO: Record<string, { label: string; emoji: string }> = {
  vocals: { label: 'Voz', emoji: '🎤' },
  drums: { label: 'Batería', emoji: '🥁' },
  bass: { label: 'Bajo', emoji: '🎸' },
  guitar: { label: 'Guitarra', emoji: '🎸' },
  piano: { label: 'Piano', emoji: '🎹' },
  other: { label: 'Otros', emoji: '🎶' },
};

export const STEM_ORDER = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'];

export function stemInfo(name: string, labels?: Record<string, string>): { label: string; emoji: string } {
  const known = STEM_INFO[name];
  const label = labels?.[name] ?? known?.label ?? name;
  return { label, emoji: known?.emoji ?? '🎵' };
}

/** Primero las conocidas en su orden y después las demás (multitrack importado). */
export function orderStems(stems: string[]): string[] {
  return [...STEM_ORDER.filter((s) => stems.includes(s)), ...stems.filter((s) => !STEM_ORDER.includes(s))];
}

/**
 * Adivina qué es cada archivo de un multitrack por su nombre
 * («Bass.wav», «02 - Voz principal.mp3», «EG1.wav», «Keys.wav»…).
 * Devuelve el nombre de pista conocido o null (se queda con su propio nombre).
 */
export function guessStem(fileName: string): string | null {
  const n = fileName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '');
  if (/\b(click|clic|metronom|guide|guia|cues?)\b/.test(n)) return null;
  if (/(lead|vox|vocal|voz|voice|canto|cantante)/.test(n) && !/(bg|back|coro|choir|bgv|harm)/.test(n)) return 'vocals';
  if (/(drum|bateria|kit|kick|snare|perc)/.test(n)) return 'drums';
  if (/(bass|bajo)/.test(n) && !/(synth ?bass)/.test(n)) return 'bass';
  if (/(gtr|guitar|guitarra|\beg\d?\b|\bag\d?\b|acoustic|electric)/.test(n)) return 'guitar';
  if (/(piano|keys|teclado|rhodes|\bep\b|organ|organo)/.test(n)) return 'piano';
  return null;
}
