/**
 * FORKED from amalgative_redline (src/engine/fonts/sfnt.ts) — `tables` and
 * `embeddingOf` only, and the rule unchanged, so the two apps agree about which
 * fonts may leave in a PDF. Redline's `faceOffsets`, `postScriptName` and
 * `extractFace` are not needed here: Draft splits a `.ttc` into one face on the
 * Rust side (`src-tauri/src/commands/system_fonts.rs`), so a plot only ever sees
 * a single face — or, from Linux's `fc-match`, a whole file that fontkit refuses
 * anyway.
 *
 * ⚠⚠ **An OS/2 `fsType` embedding permission, and a LICENCE, not a preference.**
 * A face whose foundry marked it *Restricted License* may be drawn on this
 * computer and may NOT be copied into a document that leaves it. Draft embedded
 * whatever the host returned until 2026-09-30 (owner's ruling, option (a)); a plot
 * now falls back to a standard face for such a font and SAYS so (§13.2).
 *
 * ⚠ **Here, in TypeScript at the plot's embed site, and not in Rust**, because
 * this is the one place BOTH hosts' bytes pass through: Linux's `fc-match` path
 * and macOS/Windows' `system_fonts` path hand `plotPdf.ts` bytes the same way,
 * and a Rust check would have to be written twice — once per resolver — or the
 * Linux resolver changed, which the owner ruled out. It also keeps the rule
 * under `npm test` on every host, with no toolchain.
 *
 * ⚠ **Not applied to the font LIST.** A restricted face still draws on screen,
 * which is all the list promises; Redline lists them too (§62.1 records the
 * permission beside the face, §62.3 acts on it at export).
 */

const u16 = (d: Uint8Array, o: number): number | null => (o + 2 <= d.length ? (d[o] << 8) | d[o + 1] : null);
const u32 = (d: Uint8Array, o: number): number | null =>
  o + 4 <= d.length ? ((d[o] << 24) >>> 0) + (d[o + 1] << 16) + (d[o + 2] << 8) + d[o + 3] : null;
const tagAt = (d: Uint8Array, o: number) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);

interface TableRecord {
  tag: string;
  offset: number;
  length: number;
}

/** The table records of the face whose directory starts at `at`, or null if cut off. */
function tables(d: Uint8Array, at: number): TableRecord[] | null {
  const n = u16(d, at + 4);
  if (n === null) return null;
  const out: TableRecord[] = [];
  for (let i = 0; i < n; i++) {
    const r = at + 12 + 16 * i;
    const offset = u32(d, r + 8);
    const length = u32(d, r + 12);
    if (offset === null || length === null) return null;
    if (offset + length > d.length) return null;
    out.push({ tag: tagAt(d, r), offset, length });
  }
  return out;
}

export interface Embedding {
  /** May the outlines go into the PDF at all. */
  embeddable: boolean;
  /** fsType bit 8: embed the whole face, never a subset. */
  noSubset: boolean;
}

/**
 * OpenType OS/2 `fsType` — may this face be embedded in a plotted PDF.
 *
 * - **Restricted License** (bit 1, with neither Preview & Print nor Editable set)
 *   and **bitmap embedding only** (bit 9) → not embeddable.
 * - ⚠ Bits 1/2/3 are meant to be exclusive and are set together in the wild; the
 *   LEAST restrictive wins, as the OpenType spec directs.
 * - ⚠ **No OS/2 table means installable** — that is what the spec says its absence
 *   means (older TrueType fonts have none). Refusing those would refuse fonts no
 *   licence restricted.
 * - `null` when the bytes are not one readable face — a `ttcf` collection, or a
 *   file cut off before its tables — never "installable" for bytes this could not
 *   read. The caller falls back, as it does for a face fontkit cannot parse.
 */
export function embeddingOf(d: Uint8Array): Embedding | null {
  if (d.length < 12 || tagAt(d, 0) === "ttcf") return null;
  const ts = tables(d, 0);
  if (!ts) return null;
  const os2 = ts.find((t) => t.tag === "OS/2");
  if (!os2 || os2.length < 10) return { embeddable: true, noSubset: false };
  const fs = u16(d, os2.offset + 8);
  if (fs === null) return null;
  const restricted = (fs & 0x000e) === 0x0002;
  const bitmapOnly = (fs & 0x0200) !== 0;
  return { embeddable: !restricted && !bitmapOnly, noSubset: (fs & 0x0100) !== 0 };
}
