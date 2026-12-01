/**
 * Los 66 libros de la Biblia con sus códigos en cada formato y sus nombres y
 * abreviaturas en español (y en inglés, para versiones en inglés).
 * `n` es el número canónico (1 = Génesis … 66 = Apocalipsis), igual que en Zefania.
 */

export interface BookDef {
  n: number;
  /** Código OSIS (Gen, Exod, Matt…). */
  osis: string;
  /** Código Paratext/USFX (GEN, EXO, MAT…). */
  usfx: string;
  es: string;
  /** Abreviaturas comunes en español (sin acentos ni puntos). */
  esAbbr: string[];
  en: string;
  enAbbr: string[];
}

const B = (n: number, osis: string, usfx: string, es: string, esAbbr: string, en: string, enAbbr: string): BookDef => ({
  n,
  osis,
  usfx,
  es,
  esAbbr: esAbbr ? esAbbr.split(' ') : [],
  en,
  enAbbr: enAbbr ? enAbbr.split(' ') : [],
});

export const BOOKS: BookDef[] = [
  B(1, 'Gen', 'GEN', 'Génesis', 'gn gen ge', 'Genesis', 'gen ge gn'),
  B(2, 'Exod', 'EXO', 'Éxodo', 'ex exo exod', 'Exodus', 'ex exo exod'),
  B(3, 'Lev', 'LEV', 'Levítico', 'lv lev', 'Leviticus', 'lev lv'),
  B(4, 'Num', 'NUM', 'Números', 'nm num nu', 'Numbers', 'num nm nu'),
  B(5, 'Deut', 'DEU', 'Deuteronomio', 'dt deut deu', 'Deuteronomy', 'deut dt'),
  B(6, 'Josh', 'JOS', 'Josué', 'jos', 'Joshua', 'josh jos'),
  B(7, 'Judg', 'JDG', 'Jueces', 'jue jc', 'Judges', 'judg jdg'),
  B(8, 'Ruth', 'RUT', 'Rut', 'rt', 'Ruth', 'ru rth'),
  B(9, '1Sam', '1SA', '1 Samuel', '1s 1sa 1sam 1sm', '1 Samuel', '1sam 1sa 1sm'),
  B(10, '2Sam', '2SA', '2 Samuel', '2s 2sa 2sam 2sm', '2 Samuel', '2sam 2sa 2sm'),
  B(11, '1Kgs', '1KI', '1 Reyes', '1r 1re 1rey', '1 Kings', '1kgs 1ki 1kg'),
  B(12, '2Kgs', '2KI', '2 Reyes', '2r 2re 2rey', '2 Kings', '2kgs 2ki 2kg'),
  B(13, '1Chr', '1CH', '1 Crónicas', '1cr 1cro 1cron', '1 Chronicles', '1chr 1ch 1chron'),
  B(14, '2Chr', '2CH', '2 Crónicas', '2cr 2cro 2cron', '2 Chronicles', '2chr 2ch 2chron'),
  B(15, 'Ezra', 'EZR', 'Esdras', 'esd', 'Ezra', 'ezr'),
  B(16, 'Neh', 'NEH', 'Nehemías', 'neh ne', 'Nehemiah', 'neh ne'),
  B(17, 'Esth', 'EST', 'Ester', 'est', 'Esther', 'esth est'),
  B(18, 'Job', 'JOB', 'Job', 'jb', 'Job', 'jb'),
  B(19, 'Ps', 'PSA', 'Salmos', 'sal sl salmo ps', 'Psalms', 'ps psa psalm pss'),
  B(20, 'Prov', 'PRO', 'Proverbios', 'pr prov pro', 'Proverbs', 'prov pr pro prv'),
  B(21, 'Eccl', 'ECC', 'Eclesiastés', 'ec ecl ecles qo', 'Ecclesiastes', 'eccl ecc ec qoh'),
  B(22, 'Song', 'SNG', 'Cantares', 'cnt cant ct cantar', 'Song of Solomon', 'song sos sng cant'),
  B(23, 'Isa', 'ISA', 'Isaías', 'is isa', 'Isaiah', 'isa is'),
  B(24, 'Jer', 'JER', 'Jeremías', 'jer jr', 'Jeremiah', 'jer jr'),
  B(25, 'Lam', 'LAM', 'Lamentaciones', 'lm lam', 'Lamentations', 'lam la'),
  B(26, 'Ezek', 'EZK', 'Ezequiel', 'ez eze ezeq', 'Ezekiel', 'ezek eze ezk'),
  B(27, 'Dan', 'DAN', 'Daniel', 'dn dan da', 'Daniel', 'dan dn da'),
  B(28, 'Hos', 'HOS', 'Oseas', 'os', 'Hosea', 'hos ho'),
  B(29, 'Joel', 'JOL', 'Joel', 'jl', 'Joel', 'jl'),
  B(30, 'Amos', 'AMO', 'Amós', 'am', 'Amos', 'am'),
  B(31, 'Obad', 'OBA', 'Abdías', 'abd ab', 'Obadiah', 'obad ob'),
  B(32, 'Jonah', 'JON', 'Jonás', 'jon', 'Jonah', 'jon jnh'),
  B(33, 'Mic', 'MIC', 'Miqueas', 'mi miq', 'Micah', 'mic mc'),
  B(34, 'Nah', 'NAM', 'Nahúm', 'nah na', 'Nahum', 'nah na'),
  B(35, 'Hab', 'HAB', 'Habacuc', 'hab', 'Habakkuk', 'hab hb'),
  B(36, 'Zeph', 'ZEP', 'Sofonías', 'sof so', 'Zephaniah', 'zeph zep zp'),
  B(37, 'Hag', 'HAG', 'Hageo', 'hag hg', 'Haggai', 'hag hg'),
  B(38, 'Zech', 'ZEC', 'Zacarías', 'zac za', 'Zechariah', 'zech zec zc'),
  B(39, 'Mal', 'MAL', 'Malaquías', 'mal ml', 'Malachi', 'mal ml'),
  B(40, 'Matt', 'MAT', 'Mateo', 'mt mat', 'Matthew', 'matt mt mat'),
  B(41, 'Mark', 'MRK', 'Marcos', 'mr mc mar mrc', 'Mark', 'mk mrk mar'),
  B(42, 'Luke', 'LUK', 'Lucas', 'lc luc lu', 'Luke', 'lk luk lu'),
  B(43, 'John', 'JHN', 'Juan', 'jn ju', 'John', 'jn jhn joh'),
  B(44, 'Acts', 'ACT', 'Hechos', 'hch hech hec', 'Acts', 'ac act'),
  B(45, 'Rom', 'ROM', 'Romanos', 'ro rom rm', 'Romans', 'rom ro rm'),
  B(46, '1Cor', '1CO', '1 Corintios', '1co 1cor', '1 Corinthians', '1cor 1co'),
  B(47, '2Cor', '2CO', '2 Corintios', '2co 2cor', '2 Corinthians', '2cor 2co'),
  B(48, 'Gal', 'GAL', 'Gálatas', 'ga gal gl', 'Galatians', 'gal ga'),
  B(49, 'Eph', 'EPH', 'Efesios', 'ef efe', 'Ephesians', 'eph ep'),
  B(50, 'Phil', 'PHP', 'Filipenses', 'fil flp fili', 'Philippians', 'phil php pp'),
  B(51, 'Col', 'COL', 'Colosenses', 'col', 'Colossians', 'col'),
  B(52, '1Thess', '1TH', '1 Tesalonicenses', '1ts 1tes', '1 Thessalonians', '1thess 1th 1thes'),
  B(53, '2Thess', '2TH', '2 Tesalonicenses', '2ts 2tes', '2 Thessalonians', '2thess 2th 2thes'),
  B(54, '1Tim', '1TI', '1 Timoteo', '1ti 1tim', '1 Timothy', '1tim 1ti'),
  B(55, '2Tim', '2TI', '2 Timoteo', '2ti 2tim', '2 Timothy', '2tim 2ti'),
  B(56, 'Titus', 'TIT', 'Tito', 'tit', 'Titus', 'tit'),
  B(57, 'Phlm', 'PHM', 'Filemón', 'flm film', 'Philemon', 'phlm phm'),
  B(58, 'Heb', 'HEB', 'Hebreos', 'he heb', 'Hebrews', 'heb'),
  B(59, 'Jas', 'JAS', 'Santiago', 'stg sant st', 'James', 'jas jm'),
  B(60, '1Pet', '1PE', '1 Pedro', '1p 1pe 1ped', '1 Peter', '1pet 1pe 1pt'),
  B(61, '2Pet', '2PE', '2 Pedro', '2p 2pe 2ped', '2 Peter', '2pet 2pe 2pt'),
  B(62, '1John', '1JN', '1 Juan', '1jn 1ju', '1 John', '1john 1jn 1jo'),
  B(63, '2John', '2JN', '2 Juan', '2jn 2ju', '2 John', '2john 2jn 2jo'),
  B(64, '3John', '3JN', '3 Juan', '3jn 3ju', '3 John', '3john 3jn 3jo'),
  B(65, 'Jude', 'JUD', 'Judas', 'jud jds', 'Jude', 'jud jd'),
  B(66, 'Rev', 'REV', 'Apocalipsis', 'ap apoc', 'Revelation', 'rev re rv'),
];

export const bookByNum = (n: number): BookDef | undefined => BOOKS[n - 1];

const byOsis = new Map(BOOKS.map((b) => [b.osis.toLowerCase(), b.n]));
const byUsfx = new Map(BOOKS.map((b) => [b.usfx.toLowerCase(), b.n]));
export const bookFromOsis = (code: string): number | null => byOsis.get(code.toLowerCase()) ?? null;
export const bookFromUsfx = (code: string): number | null => byUsfx.get(code.toLowerCase()) ?? null;

/** Antiguo Testamento: libros 1–39. */
export const isOT = (n: number) => n <= 39;

/** «Génesis», «1 Corintios»… → «genesis», «1corintios» (sin acentos, espacios ni puntos). */
export function normBookName(s: string): string {
  let t = s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.°º]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // «San Juan», «Evangelio según San Mateo», «Libro de los Salmos», «Carta a los Romanos»
  t = t.replace(/^(el )?(santo )?evangelio (segun |de )?/, '').replace(/^san(ta|to)? /, '');
  t = t.replace(/^(libro|carta|epistola) (de |a )?(los |las |el |la )?/, '');
  // Números ordinales: «Primera de Corintios», «1ra», «I», «II Reyes»…
  t = t
    .replace(/^(primer[ao]?|1(ra|ro|era|a|o|er)?|i)( de| a)? /, '1 ')
    .replace(/^(segund[ao]|2(da|do|a|o)?|ii)( de| a)? /, '2 ')
    .replace(/^(tercer[ao]?|3(ra|ro|era|a|o|er)?|iii)( de| a)? /, '3 ')
    .replace(/^(1ra|1ro|1era|1a|1o)(?=[a-z])/, '1')
    .replace(/^(2da|2do|2a|2o)(?=[a-z])/, '2')
    .replace(/^(3ra|3ro|3era|3a|3o)(?=[a-z])/, '3');
  return t.replace(/ /g, '');
}

interface Alias {
  key: string;
  n: number;
  full: boolean;
}

let aliasCache: { extra: string; list: Alias[] } | null = null;

/**
 * Busca el libro por nombre o abreviatura («Jn», «juan», «1 Co», «Primera de
 * Corintios», «Salmo», «Ps», «Apoc»). `extraNames` son los nombres que trae
 * el archivo de la Biblia (por si usa otros, p. ej. «Cantar de los Cantares»).
 */
export function findBook(input: string, extraNames: { n: number; name: string }[] = []): number | null {
  const q = normBookName(input);
  if (!q) return null;
  const extraKey = extraNames.map((e) => `${e.n}:${e.name}`).join('|');
  if (!aliasCache || aliasCache.extra !== extraKey) {
    // Primero el español: «Mc» es Marcos (en inglés sería Miqueas)
    const list: Alias[] = [];
    for (const e of extraNames) list.push({ key: normBookName(e.name), n: e.n, full: true });
    for (const b of BOOKS) {
      list.push({ key: normBookName(b.es), n: b.n, full: true });
      for (const a of b.esAbbr) list.push({ key: a, n: b.n, full: false });
    }
    for (const b of BOOKS) {
      list.push({ key: normBookName(b.en), n: b.n, full: true });
      for (const a of b.enAbbr) list.push({ key: a, n: b.n, full: false });
    }
    aliasCache = { extra: extraKey, list };
  }
  const list = aliasCache.list;
  // 1) Igual a un nombre o abreviatura
  const exact = list.find((a) => a.key === q);
  if (exact) return exact.n;
  // 2) Principio de un nombre completo (el primero en orden bíblico): «gene», «hech», «filip»
  if (q.length >= 2) {
    const pre = list.filter((a) => a.full && a.key.startsWith(q)).sort((a, b) => a.n - b.n)[0];
    if (pre) return pre.n;
  }
  return null;
}
