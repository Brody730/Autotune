# 📜 Biblia

Sección para leer, buscar y comparar versiones de la Biblia **sin internet**. Es la base de la
Fase 3 (Proyección), donde los versículos se podrán mandar al proyector como diapositivas.

## Versiones

| Versión | Cómo se obtiene | Derechos |
|---|---|---|
| **Reina-Valera 1909** | Viene con la app: «Instalar» (≈1.3 MB) | Dominio público |
| Cualquier otra | «Importar archivo XML» | La que tenga el archivo |

La RV1909 sale del repositorio [open-bibles](https://github.com/seven1m/open-bibles)
(`spa-rv1909.usfx.xml`, marcada como *Public Domain*) y se convirtió al paquete de la app con
`scripts/build-bible-pack.mjs`. Está en `public/biblias/rv1909.json` (no entra en la caché
inicial de la PWA: se descarga solo cuando alguien la instala).

**Importa solo versiones que tu iglesia tenga derecho a usar.** La Reina-Valera 1960, NVI, NTV,
LBLA, DHH y otras tienen derechos de autor (Sociedades Bíblicas Unidas, Biblica, Tyndale,
Lockman…). En el mismo repositorio hay otras versiones en español con licencia libre:
*La Biblia en Español Sencillo* (CC BY 4.0), *Versión Biblia Libre* y *Palabra de Dios para ti*
(CC BY-SA 4.0).

## Formatos que se pueden importar

Los mismos que acepta OpenLP, más el de Beblia:

| Formato | Cómo se reconoce | Notas |
|---|---|---|
| **Zefania** | raíz `<XMLBIBLE>` | `BIBLEBOOK bnumber` → `CHAPTER cnumber` → `VERS vnumber`. Toma título, abreviatura y derechos de `<INFORMATION>`. Ignora `NOTE`, `XREF`, `CAPTION`. |
| **OSIS** | `<osis>` / `<osisText>` | Versículos como contenedor (`<verse osisID>…</verse>`) o como marcas (`sID`/`eID`). Ignora notas y títulos. Datos de `<header><work>`. |
| **OpenSong** | `<bible>` con `<b n>` | El libro se reconoce por su nombre; si el archivo trae los 66, también por su orden. |
| **Holy-Bible-XML** (Beblia) | `<bible>` con `<book number>` | `testament` → `book number` (1–66) → `chapter number` → `verse number`. Nombre de `translation`, abreviatura del final de `link`, derechos de `status`. Es el formato de github.com/Beblia/Holy-Bible-XML-Format. |
| **USFX** | `<usfx>` | Libros por código Paratext (`GEN`, `MAT`…), `<c>`, `<v>`…`<ve>`. Ignora notas al pie y referencias cruzadas. Nombre del libro de `<h>` o `<toc>`. |
| Respaldo `.json` | `"format": "lsa-biblia"` | El que se descarga con «⤓ Respaldo» para pasar una versión a otro dispositivo. |

- Codificación: UTF-8, UTF-16 o la que diga la declaración XML (p. ej. `ISO-8859-1` en Zefania viejos).
- Solo se guardan los **66 libros**; al importar se avisa cuáles se omitieron (deuterocanónicos).
- **No** se pueden importar todavía módulos de e-Sword, MySword o SWORD (son bases de datos, no XML).

## Citas que entiende

`Juan 3:16` · `Jn 3.16-18` · `1 Co 13:4-7` · `Salmo 23` · `Sal 23 1` · `Primera de Juan 4:8` ·
`I Corintios 13` · `San Juan 1:1` · `Mt 5:3-12; 6:9-13` · `Ro 8:28, 31` · `Hch 2:1-3:5` ·
`Judas 3` (libros de un capítulo).

Si el texto no es una cita, busca las palabras en toda la versión (sin importar acentos ni
mayúsculas). Entre comillas busca la frase exacta: `"no temas"`.

## Agregar otra versión incluida con la app

```bash
node scripts/build-bible-pack.mjs entrada.xml public/biblias/mi-version.json \
  --name "Nombre" --abbr ABREV --rights "Licencia" --lang es
```

Usa los mismos lectores de la app (`src/bible/formats.ts`). Después habría que agregarla en
`BUILTIN` (`src/bible/store.ts`), que hoy solo ofrece la RV1909.

## Archivos

- `src/bible/books.ts` — los 66 libros: códigos OSIS/USFX, nombres y abreviaturas en español e inglés, `findBook`.
- `src/bible/xml.ts` — lector XML por eventos (sin armar el árbol: las Biblias pesan 5–15 MB).
- `src/bible/formats.ts` — detección de formato y lectores → `BiblePack`.
- `src/bible/reference.ts` — lector de citas.
- `src/bible/search.ts` — búsqueda por palabras y resaltado.
- `src/bible/store.ts` — IndexedDB (`lsa-biblias`: un registro por capítulo), instalación de la RV1909, respaldo.
- `src/views/bible/BiblePanel.tsx`, `bible.css` — la sección.
