// Convierte una Biblia en XML (OSIS, Zefania, OpenSong o USFX) al paquete .json
// que la app instala con un clic (public/biblias/). Usa los mismos lectores que
// la app (src/bible/formats.ts), cargados con Vite.
//
// Uso:
//   node scripts/build-bible-pack.mjs <entrada.xml> <salida.json> --name "Reina-Valera 1909" --abbr RV1909 --rights "Dominio público" --lang es
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [input, output, ...rest] = process.argv.slice(2);
if (!input || !output) {
  console.error('Uso: node scripts/build-bible-pack.mjs <entrada.xml> <salida.json> [--name ..] [--abbr ..] [--rights ..] [--lang ..]');
  process.exit(1);
}
const opts = {};
for (let i = 0; i < rest.length; i += 2) opts[rest[i].replace(/^--/, '')] = rest[i + 1];

const vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { decodeBibleFile, parseBible } = await vite.ssrLoadModule('/src/bible/formats.ts');
  const buf = readFileSync(input);
  const text = decodeBibleFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const r = parseBible(text, input.split(/[\\/]/).pop());
  const pack = { ...r.pack, ...Object.fromEntries(['name', 'abbr', 'rights', 'lang'].filter((k) => opts[k]).map((k) => [k, opts[k]])) };
  writeFileSync(output, JSON.stringify(pack));
  const chapters = pack.books.reduce((s, b) => s + b.chapters.length, 0);
  console.log(`${pack.name} (${pack.abbr}) · ${r.format} · ${pack.books.length} libros · ${chapters} capítulos · ${r.verses} versículos`);
  if (r.skippedBooks.length) console.log(`Omitidos: ${r.skippedBooks.join(', ')}`);
} finally {
  await vite.close();
}
