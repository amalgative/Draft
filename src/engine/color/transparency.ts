/**
 * The 32-bit TRANSPARENCY word DXF and DWG both store, decoded and encoded.
 *
 * DXF writes it as group 440 on an entity and as xdata `1071` under the
 * `AcCmTransparency` application on a LAYER; DWG packs the same word into
 * §2.11's `ENC` behind flag `0x2000`. **One word, three doorways** — which is
 * why the codec lives here rather than three times over in the readers.
 *
 * ## The layout, and the two flags that are not values
 *
 * | byte 3 | meaning |
 * | --- | --- |
 * | `0x00` | ByLayer — the entity takes its layer's |
 * | `0x01` | ByBlock — it takes the placing reference's |
 * | `0x02` | a VALUE, in byte 0 |
 *
 * ⚠⚠ **Byte 0 is ALPHA, not transparency**: `255` is opaque and `0` is
 * invisible, so the drafter-facing quantity is `1 - alpha/255`. Reading the
 * byte as a transparency directly inverts every value in the file, and the
 * common case — an opaque `0x020000ff` — inverts to *fully invisible*, so the
 * mistake deletes a drawing rather than tinting it.
 *
 * ⚠ **A word without the `0x02` flag carries no value at all.** `0x00000000` is
 * not "zero transparency" spelled out; it is ByLayer with a zero payload, and
 * 29 of `basement_v1.dxf`'s 30 transparency-bearing layers are exactly that.
 * Decoding it as a number would be a right answer (0) reached by a wrong route,
 * and the route is what the next file gets decided by.
 *
 * ⚠ Corroborated against `ezdxf` 1.4.4, an independent implementation, on the
 * three real drawings in the corpus: it reads one layer of 96 in
 * `basement_v1.dxf` at 0.502 and 836 entities as ByBlock, which is what
 * {@link decodeTransparency} says about the same bytes.
 */

/** What a transparency word says. `byLayer` is also what an ABSENT word means. */
export type DecodedTransparency =
  | { kind: "byLayer" }
  | { kind: "byBlock" }
  /** 0 is opaque and 1 is invisible — the conventional "Transparency %" over 100. */
  | { kind: "value"; transparency: number };

/** Byte 3 — see this file's header. */
const BY_BLOCK_FLAG = 0x01000000;
const VALUE_FLAG = 0x02000000;

export const BY_LAYER_TRANSPARENCY: DecodedTransparency = { kind: "byLayer" };

/**
 * One 32-bit word from group 440, from a LAYER's `AcCmTransparency` xdata, or
 * from DWG's `ENC`.
 *
 * ⚠ Anything that is neither flag decodes as ByLayer rather than throwing: a
 * transparency nobody can parse is a property, not a broken file, and refusing
 * the drawing over one would be the loudest possible response to the smallest
 * possible loss.
 */
export function decodeTransparency(raw: number): DecodedTransparency {
  const u = raw >>> 0;
  if ((u & VALUE_FLAG) !== 0) {
    return { kind: "value", transparency: 1 - (u & 0xff) / 255 };
  }
  if ((u & BY_BLOCK_FLAG) !== 0) return { kind: "byBlock" };
  return BY_LAYER_TRANSPARENCY;
}

/**
 * A drafter's 0..1 transparency as the word a file carries.
 *
 * ⚠ `Math.round`, not truncation. `ezdxf` truncates (`int(...)`), which sends
 * 0.5 to alpha 127 and back to 0.50196 — so a value typed as a half never comes
 * back as one. Rounding is exact on every alpha a file can hold, which is the
 * only round trip that has to close: a file's `0x7f` decodes to 0.50196 and
 * re-encodes to `0x7f`.
 */
export function encodeTransparency(transparency: number): number {
  const clamped = Math.min(1, Math.max(0, transparency));
  return (VALUE_FLAG | Math.round((1 - clamped) * 255)) >>> 0;
}

/** The word meaning "take the placing reference's" — see this file's header. */
export const BY_BLOCK_TRANSPARENCY_WORD = BY_BLOCK_FLAG;
