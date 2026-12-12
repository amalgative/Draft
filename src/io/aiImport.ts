import { importPdf, type PdfImportResult, type PdfjsLike } from "./pdfImport";
import type { Entity, EntityId } from "../engine/scene/entity";

/**
 * AI artwork import — the `.ai` half of spec.md §13.2's vector row.
 *
 * ## ⚠⚠ A MODERN `.ai` IS A PDF, AND THAT WAS MEASURED BEFORE IT WAS BUILT ON
 *
 * Both real `.ai` files on this machine were opened before a line of this was
 * written, and both are `%PDF-1.5` with a real `/Type/Page`:
 *
 * ```
 *                 bytes   PDF ver  page size    paths  strings  written by
 *   logo.ai     389,184   1.5      512 × 512        6        0  CC 22.1 (2020)
 *   banner.ai   373,791   1.5      1280 × 400       6        2  CC 23.0 (2022)
 * ```
 *
 * ⚠ **Confirmed against a second implementation, not just asserted.** poppler's
 * `pdftocairo -svg` renders the same two pages as **6 body paths each** — the
 * identical count — and `logo.ai`'s coordinates agree exactly once poppler's
 * y-down SVG is flipped: its `0 0 → 0 512 → 113.421875 512 → 113.421875
 * 456.929688` is this reader's `0,512 → 0,0 → 113.42,0 → 113.42,55.07`.
 * **Two readers by different authors, the same six shapes, the same numbers.**
 *
 * ⚠ So the geometry is `pdfImport.ts`'s job entirely and this module does not
 * decode a single path. What is here is what a `.ai` has that a PDF does not.
 *
 * ## ⚠⚠ WHAT A `.ai` HAS THAT A PDF DOES NOT, AND IT IS MOST OF THE FILE
 *
 * **The PDF page in a `.ai` is a COMPATIBILITY RENDERING.** The artwork the
 * drafter actually edits lives in `/AIPrivateData1…6`, and it is not a footnote:
 *
 * ```
 *   logo.ai     334,481 bytes of private artwork   85.9% of the file
 *   banner.ai   311,210 bytes                      83.3% of the file
 * ```
 *
 * ⚠ Opened rather than guessed at: each is a DSC header, a hex thumbnail, then
 * `%AI12_CompressedData` and a zlib stream, and inflating that stream gives
 * **855,373 and 857,367 bytes** of `%!PS-Adobe-3.0` beginning `%%Creator: Adobe
 * Illustrator(R) 17.0`. Gradients, symbols, brush patterns, placed rasters and
 * live text all live in there. **Draft reads none of it**, and `lost` says so —
 * §13.2's rule is that a loss is reported where it is observable, and the only
 * place this one is observable is here.
 *
 * ## ⚠⚠ LAYERS ARE THE ONE THING THAT SURVIVES, AND TWO STRUCTURES AGREE ON IT
 *
 * The page brackets its paint in optional-content sections, and the groups they
 * name are the artwork's own layers. Measured through pdf.js:
 *
 * ```
 *   logo.ai     1 section    48R                    → "Layer 1"
 *   banner.ai   3 sections   265R, 266R, 267R       → "Layer 2", "Layer 1", "Layer 3"
 * ```
 *
 * ⚠⚠ **And the inflated private artwork agrees independently**: it carries
 * `%AI5_BeginLayer` exactly **once** in `logo.ai` and **three times** in
 * `banner.ai`. Two records written by different parts of the AI authoring
 * application, read by two different code paths here, same answer both times.
 * That is the strongest statement two files can support, and it is why this
 * module attributes layers at all rather than dropping everything on the active
 * one.
 *
 * ⚠ The 25 `/Type/OCG` objects in `banner.ai` are NOT 25 layers — 25 objects
 * carrying 3 distinct names, of which the page opens 3. Counting OCG objects
 * would have reported 25 layers on a 3-layer file, which is why the count comes
 * from what the PAGE opens and never from a census of the file.
 *
 * ## ⛔⛔ WHAT TWO FILES CANNOT TELL YOU — read before trusting anything above
 *
 * **Two files is a thin corpus and both are from the same project, by the same
 * author, in the same style.** Concretely, nothing here has ever seen:
 *
 * - A **PostScript-era `.ai`** (pre-CS). `aiFlavour` detects and this module
 *   refuses one, and **that branch has met no real file.** What it is written
 *   against is real bytes rather than an invention: the `%!PS-Adobe-3.0` /
 *   `%%Creator: Adobe Illustrator(R) …` header pair above was read out of these
 *   two files' own private streams, which use the same legacy encoding.
 * - A `.ai` **saved without PDF compatibility**, which has no readable page at
 *   all. `pdfImport` would return zero entities and the refusal below says so.
 * - **More than one artboard** — both files are one page, so multi-artboard
 *   ordering is untested.
 * - A `.ai` whose objects live in an **object stream** (compressed xref). Both
 *   of these use a classic xref with plain objects, so `objectOffsets` finds
 *   every OCG; in a file that does not, the names are simply unavailable and
 *   `layersUnnamed` counts the sections it could not name. ⚠ That is a
 *   degradation with a report, not a silent one.
 * - Raster placement, gradients, clipping or text-on-a-path reaching the PAGE.
 *   All exist in the private artwork of these two and none of it survives into
 *   their compatibility page, so `pdfImport`'s `unsupported` and `overdrawn`
 *   channels are both **empty for both files** and neither has been exercised
 *   by a real `.ai`.
 */

/** How the artwork is encoded, which decides whether Draft can read it. */
export type AiFlavour = "pdf" | "postscript";

/**
 * ⚠⚠ **A BOUNDED SCAN, AND THE BOUND IS A REAL DECISION.**
 *
 * The markers that identify an `.ai` are not at a fixed offset: measured, the
 * XMP packet naming the writing application sits at **1,464** and **1,953**
 * bytes, and `/AIPrivateData1` at **50,635** and **50,225**. A whole-file scan
 * would answer for every layout — and costs **214 ms on the 59 MB bid set**,
 * paid by every drafter opening any PDF, to answer a question about `.ai`.
 *
 * ⚠ 1 MB is chosen against that measurement: it is ~35× past the furthest
 * marker in either file and bounded work on a large one. **A `.ai` whose
 * markers fall past it is detected as `pdf`, which is TRUE** — it is a PDF —
 * and `sniff`'s `equivalent()` pairs the two so that answer is not reported to
 * the drafter as a contradiction of the file's own name.
 */
const MARKER_SCAN_LIMIT = 1_048_576;

/** Present in every PDF-compatible `.ai`: the container for the real artwork. */
const PRIVATE_DATA_KEY = "AIPrivateData";

/**
 * Identify an AI file, or null for anything that is not one.
 *
 * ⚠ **`"pdf"` requires the private-data marker, not merely a `%PDF-` header.**
 * A plain PDF named `.ai` is a plain PDF, and calling it artwork would put the
 * layer machinery below to work on a file that has none.
 */
export function aiFlavour(bytes: Uint8Array): AiFlavour | null {
  /**
   * ⚠⚠ **THE FIRST TEN BYTES DECIDE WHETHER THE EXPENSIVE READ HAPPENS AT
   * ALL.** `sniff()` calls this on its way past every file a drafter opens, and
   * the window below is a megabyte: decoding that for a DWG, to learn that it
   * does not begin `%PDF-`, would be a cost paid by everyone to answer a
   * question about nobody's file.
   */
  const opening = latin1(bytes, 0, Math.min(bytes.length, 10));
  if (opening.startsWith("%!PS-Adobe")) {
    /**
     * ⚠ The legacy form, and BOTH halves are required: `%!PS-Adobe` alone is
     * any PostScript or EPS file, and the creator comment is what narrows it.
     * The exact spelling comes from the header of these two files' own private
     * artwork streams — `%%Creator: Adobe Illustrator(R) 17.0` — rather than
     * from a format note, so it is a string that has been seen rather than
     * supposed. ⚠ 4 kB because a DSC header block is the top of the file.
     */
    const dsc = latin1(bytes, 0, Math.min(bytes.length, 4096));
    return /%%Creator:\s*Adobe Illustrator/.test(dsc) ? "postscript" : null;
  }
  if (!opening.startsWith("%PDF-")) return null;
  return latin1(bytes, 0, Math.min(bytes.length, MARKER_SCAN_LIMIT)).includes(PRIVATE_DATA_KEY)
    ? "pdf"
    : null;
}

/**
 * Why an `.ai` could not be read. Each maps to one sentence the drafter gets.
 *
 * ⚠⚠ **`importAi` NEVER THROWS, AND THIS UNION IS WHY IT CAN AFFORD NOT TO.**
 * Until 2026-10-18 a file pdf.js could not parse escaped as pdf.js's own
 * exception, and the drafter read `Invalid PDF structure.` where every other
 * IMPORT row refuses with a sentence. Every failure now arrives as one of these, and the
 * row maps each to a catalogue key; nothing pdf.js says reaches the screen.
 */
export type AiRefusal =
  /** Zero bytes. Nothing to classify — usually a copy that never finished. */
  | "empty"
  /** Neither a PDF header nor the PostScript form: a renamed file of another kind. */
  | "notPdf"
  /** A pre-CS PostScript file. Draft reads the PDF-based form and not this one. */
  | "postscript"
  /** pdf.js asked for a password. Draft has no way to supply one. */
  | "encrypted"
  /** A PDF header, and a structure pdf.js could not read: damaged or cut short. */
  | "damaged"
  /** PDF-based, but the compatibility page holds nothing readable. */
  | "noPage";

/**
 * ⚠ **pdf.js's own window for the header, not a stricter one.** pdf.js looks
 * for `%PDF-` anywhere in the first 1,024 bytes (`find`'s default limit in
 * `checkHeader`), so a file with a few bytes of junk ahead of the header is one
 * it reads. Refusing it here as "not a PDF" would refuse a readable file.
 */
const PDF_HEADER_WINDOW = 1024;

function hasPdfHeader(bytes: Uint8Array): boolean {
  return latin1(bytes, 0, Math.min(bytes.length, PDF_HEADER_WINDOW)).includes("%PDF-");
}

/**
 * ⚠⚠ **BY THE EXCEPTION'S `name`, NEVER ITS SENTENCE.** pdf.js rejects a
 * document that needs a password with a `PasswordException` (measured on
 * 6.2.108: `name` `"PasswordException"`, `code` 1, message `No password
 * given`). The message is prose and can be reworded in any release; the class
 * name is what pdf.js exports it as. Anything else that escapes is the file's
 * structure failing, which is `damaged`.
 */
function isPasswordFailure(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "PasswordException";
}

export type AiRead =
  | { ok: true; value: AiImportResult }
  | { ok: false; refusal: AiRefusal };

export interface AiImportResult {
  entities: Entity[];
  /**
   * Layer names in the order the page opens them, so a caller can create them
   * before the entities that name them arrive.
   *
   * ⚠ NAMES, and the name is the id — §7.1's convention for every named table
   * here, and what stops a second import making two layers called `Layer 1`.
   */
  layers: string[];
  /**
   * Sections of the page painted inside a group this reader could not name.
   *
   * ⚠⚠ **A COUNT RATHER THAN A SILENCE.** Those entities land on the drawing's
   * active layer, which is exactly what an `.ai` with no layers would also do —
   * so without this number the two are indistinguishable, and a drafter looking
   * for a layer that is in their file has nothing to go on.
   */
  layersUnnamed: number;
  /**
   * Named layers the page opened and then painted NOTHING into.
   *
   * ⚠⚠ **`banner.ai` has two of them** — it opens `Layer 2`, `Layer 1` and
   * `Layer 3`, and everything on the sheet is in `Layer 1`. A drafter who sees
   * three layers in their own editor and one in Draft would otherwise have to
   * guess whether Draft lost two or whether two were empty. **No layer is
   * created for these**: an empty layer built on the assumption that a section
   * meant a layer is a guess left sitting in their drawing.
   */
  layersEmpty: number;
  /**
   * Bytes of artwork held in the file's private format, which Draft does not
   * read. **334,481 and 311,210 in the two real files — 85.9% and 83.3%.**
   */
  privateArtworkBytes: number;
  /** Everything the PDF reader itself found and lost, passed through unchanged. */
  pdf: PdfImportResult;
}

/**
 * Read an `.ai`.
 *
 * ⚠ `pdfjs` is injected exactly as `importPdf` takes it, for the same reason —
 * `pdfjsLoader.ts` must stay behind a dynamic `import()` or its 1.3 MB worker
 * lands in the first load. This module names no package and `lazyDeps.test.ts`
 * is what holds that.
 */
export async function importAi(
  bytes: Uint8Array,
  nextId: () => EntityId,
  layer: string,
  pdfjs: PdfjsLike,
): Promise<AiRead> {
  // ⚠ Measured on pdf.js 6.2.108 before this was written: an empty buffer, a
  // renamed text file and a PDF cut anywhere from 5% to 90% of its length all
  // reject as `InvalidPDFException`, and an encrypted one as
  // `PasswordException`. The first two are told apart HERE, from the bytes,
  // because one exception class cannot say which the drafter has.
  if (!bytes.length) return { ok: false, refusal: "empty" };
  const flavour = aiFlavour(bytes);
  if (flavour === "postscript") return { ok: false, refusal: "postscript" };
  if (flavour === null && !hasPdfHeader(bytes)) return { ok: false, refusal: "notPdf" };

  const names = ocgNames(bytes);
  const layers: string[] = [];
  let layersUnnamed = 0;
  /**
   * ⚠⚠ **`seen` is keyed on the GROUP REFERENCE, not on the name, and that is
   * not the same de-duplication.** `banner.ai` opens three distinct groups with
   * three distinct names; a file that opened the same group twice would be one
   * layer counted once either way. But two DIFFERENT groups sharing a name —
   * which `banner.ai` proves is ordinary, its 25 OCG objects carrying 3 names —
   * must collapse to one layer, because the name is the id.
   */
  const seen = new Set<string>();
  const layerFor = (ocg: string | null): string => {
    if (ocg === null) return layer;
    const name = names.get(ocg);
    if (name === undefined) {
      // ⚠ Counted once per SECTION, which is what the drafter can go and look
      // at. Counting once per entity would report a number about path density.
      if (!seen.has(ocg)) {
        seen.add(ocg);
        layersUnnamed++;
      }
      return layer;
    }
    if (!layers.includes(name)) layers.push(name);
    return name;
  };

  let pdf: PdfImportResult;
  try {
    pdf = await importPdf(bytes, nextId, layer, pdfjs, { layerFor });
  } catch (err) {
    return { ok: false, refusal: isPasswordFailure(err) ? "encrypted" : "damaged" };
  }
  if (!pdf.entities.length) return { ok: false, refusal: "noPage" };

  /**
   * ⚠⚠ **COUNTED AFTER THE IMPORT, FROM WHAT THE ENTITIES SAY — never from
   * `layerFor`'s own call log.** `layerFor` is asked once per subpath and once
   * for the text, and a section whose only path was a clip boundary or an
   * unpainted `n` would have called it and produced nothing. Asking the
   * entities is asking the only record that survives.
   */
  const used = new Set(pdf.entities.map((e) => e.layerId));
  const kept = layers.filter((name) => used.has(name));

  return {
    ok: true,
    value: {
      entities: pdf.entities,
      layers: kept,
      layersUnnamed,
      layersEmpty: layers.length - kept.length,
      privateArtworkBytes: privateBytes(bytes),
      pdf,
    },
  };
}

// --- reading the parts pdf.js does not expose --------------------------------

/**
 * ⚠⚠ **A NARROW BYTE SCAN, AND NOT A SECOND PDF PARSER.**
 *
 * pdf.js hands back an optional-content group as its own reference string
 * (`"265R"`) and — in the version pinned here — offers **no way to ask what
 * that group is called**: `getOptionalContentConfig()` returns `creator`,
 * `name` and `renderingIntent`, and `getGroups` is `undefined`. The names are
 * sitting in the file in plain bytes:
 *
 * ```
 *   265 0 obj\r<</Intent 276 0 R/Name(Layer 2)/Type/OCG/Usage 277 0 R>>\r
 * ```
 *
 * ⚠ So this reads exactly that and nothing else. It does not decode streams,
 * follow the xref, or resolve an indirect `/Name`; a group it cannot answer for
 * is reported as unnamed rather than guessed at, which is what `layersUnnamed`
 * exists for.
 */
function ocgNames(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ref, at] of objectOffsets(bytes)) {
    // ⚠ Bounded: an OCG dictionary is tens of bytes, and reading further would
    // walk into whatever stream follows it.
    const body = latin1(bytes, at, Math.min(bytes.length, at + 512));
    const end = body.indexOf("endobj");
    const dict = end >= 0 ? body.slice(0, end) : body;
    if (!/\/Type\s*\/OCG\b/.test(dict)) continue;
    const name = pdfString(dict);
    if (name !== null) out.set(ref, name);
  }
  return out;
}

/**
 * `/Name` as a string, for the two encodings a name is written in.
 *
 * ⚠ The hex form is UTF-16BE with a BOM — it is how a layer named in anything
 * but Latin-1 arrives, and both real files happen to use the literal form, so
 * **this branch is the one with no real file behind it.** Written because a
 * drafter working in French or Japanese is the ordinary case for this product
 * and a mangled layer name is worse than an unnamed one.
 */
function pdfString(dict: string): string | null {
  const literal = /\/Name\s*\(((?:\\.|[^\\)])*)\)/.exec(dict);
  if (literal) return literal[1].replace(/\\([\\()])/g, "$1");
  const hex = /\/Name\s*<([0-9A-Fa-f\s]*)>/.exec(dict);
  if (!hex) return null;
  const digits = hex[1].replace(/\s+/g, "");
  if (digits.length < 2) return null;
  const units: number[] = [];
  for (let i = 0; i + 3 < digits.length; i += 4) units.push(parseInt(digits.slice(i, i + 4), 16));
  // The BOM is the marker for UTF-16BE; without it the string is bytes.
  if (units[0] === 0xfeff) return String.fromCharCode(...units.slice(1));
  let out = "";
  for (let i = 0; i + 1 < digits.length; i += 2) out += String.fromCharCode(parseInt(digits.slice(i, i + 2), 16));
  return out;
}

/**
 * Every `N G obj` in the file, keyed by pdf.js's own reference spelling.
 *
 * ⚠⚠ **The KEY has to match what pdf.js hands back or the lookup silently finds
 * nothing** — and "silently" is the word: an unnamed group is a legitimate
 * outcome, so a wrong key would look exactly like a file with no layer names.
 * pdf.js writes a reference as `${num}R` at generation 0 and `${num}R${gen}`
 * otherwise, which is what this builds.
 *
 * ⚠ ONE pass. A lookup-per-group would be one full scan per layer, and these
 * files are 380 kB.
 */
function objectOffsets(bytes: Uint8Array): Map<string, number> {
  const out = new Map<string, number>();
  const isDigit = (b: number) => b >= 0x30 && b <= 0x39;
  const isSpace = (b: number) => b === 0x20 || b === 0x0d || b === 0x0a || b === 0x09 || b === 0x00 || b === 0x0c;
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] !== 0x6f || bytes[i + 1] !== 0x62 || bytes[i + 2] !== 0x6a) continue; // "obj"
    // ⚠ `obj` must END here too, or `objstm` and any word ending in those three
    // letters inside a stream would be read as an object header.
    const after = bytes[i + 3];
    if (after !== undefined && !isSpace(after) && after !== 0x3c && after !== 0x5b) continue;
    let p = i - 1;
    while (p >= 0 && isSpace(bytes[p]!)) p--;
    const genEnd = p;
    while (p >= 0 && isDigit(bytes[p]!)) p--;
    if (p === genEnd) continue;
    const gen = Number(latin1(bytes, p + 1, genEnd + 1));
    while (p >= 0 && isSpace(bytes[p]!)) p--;
    const numEnd = p;
    while (p >= 0 && isDigit(bytes[p]!)) p--;
    if (p === numEnd) continue;
    const num = Number(latin1(bytes, p + 1, numEnd + 1));
    out.set(gen === 0 ? `${num}R` : `${num}R${gen}`, i + 3);
  }
  return out;
}

/**
 * How much of the file is artwork held in the private format.
 *
 * ⚠⚠ **Summed from the streams' own `/Length`, and checked against an
 * independent reading of both files: 334,481 and 311,210 bytes.** The number is
 * quoted to the drafter, so it is not allowed to be an estimate — an `.ai` is
 * mostly this, and "most of your file did not come through" is a different
 * sentence from "some of it did not".
 */
function privateBytes(bytes: Uint8Array): number {
  const head = latin1(bytes, 0, Math.min(bytes.length, MARKER_SCAN_LIMIT));
  const offsets = objectOffsets(bytes);
  let total = 0;
  // `/AIPrivateData1 62 0 R`, `/AIPrivateData2 63 0 R`, … — six of them in both
  // real files, but the count is read rather than assumed.
  for (const m of head.matchAll(/\/AIPrivateData\d+\s+(\d+)\s+(\d+)\s+R/g)) {
    const gen = Number(m[2]);
    const at = offsets.get(gen === 0 ? `${m[1]}R` : `${m[1]}R${gen}`);
    if (at === undefined) continue;
    const dict = latin1(bytes, at, Math.min(bytes.length, at + 256));
    const len = /\/Length\s+(\d+)/.exec(dict);
    if (len) total += Number(len[1]);
  }
  return total;
}

/** Bytes as Latin-1, which is the encoding PDF's own syntax is written in. */
function latin1(bytes: Uint8Array, from: number, to: number): string {
  let out = "";
  // Chunked, because `String.fromCharCode(...a_million_things)` overflows the
  // argument stack — and this is handed a megabyte by `aiFlavour`.
  for (let i = from; i < to; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(to, i + 8192)));
  }
  return out;
}
