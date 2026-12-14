/**
 * Lightweight Adobe Illustrator (`.ai`) container detection extracted from `aiImport.ts`.
 *
 * Kept free of `pdfImport` so format sniffing (`io/convert/sniff.ts`) does not
 * pull the heavy PDF/AI importer into the initial bundle. Re-exported by `aiImport.ts`.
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
export const MARKER_SCAN_LIMIT = 1_048_576;

/** Present in every PDF-compatible `.ai`: the container for the real artwork. */
const PRIVATE_DATA_KEY = "AIPrivateData";

/**
 * Identify an AI file, or null for anything that is not one.
 *
 * ⚠ **`"pdf"` requires the private-data marker, not merely a `%PDF-` header.**
 * A plain PDF named `.ai` is a plain PDF, and calling it artwork would put the
 * layer machinery in `aiImport.ts` to work on a file that has none.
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

/** Bytes as Latin-1, which is the encoding PDF's own syntax is written in. */
export function latin1(bytes: Uint8Array, from: number, to: number): string {
  let out = "";
  // Chunked, because `String.fromCharCode(...a_million_things)` overflows the
  // argument stack — and this is handed a megabyte by `aiFlavour`.
  for (let i = from; i < to; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(to, i + 8192)));
  }
  return out;
}
