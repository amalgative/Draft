/**
 * The two encodings R2007 and R2010 changed, WRITTEN — §2.12 and §20.1.
 *
 * ⚠⚠ **These are the parts of an object a pre-2010 writer gets wrong while
 * still producing a file.** The reader's own note measures it: reading
 * `basement.dwg`'s type codes the pre-2010 way yields **329 distinct type codes
 * of which only 250 of 10,094 are below 100** — plausible numbers, none of them
 * right. The writing direction has the same shape, and worse: another program
 * is the one that has to read it.
 *
 * ## What is here, and why the object frame is here with them
 *
 * 1. **§2.12's object type.** From R2010 the type is a two-bit code and then one
 *    or two bytes, not a bit short.
 * 2. **§20.1's string stream.** From R2007 every `TV` in an object is moved out
 *    of the data stream into a stream of `TU` characters at the far end of the
 *    object, behind a size field and a one-bit present flag.
 * 3. ⚠⚠ **And {@link writeDwgObject}, because a string stream cannot be written
 *    without the object frame.** Its position is defined BACKWARDS — from where
 *    the handle stream begins, which is `objectEnd − handleStreamBits`, which
 *    needs the `MS` size and the R2010+ `MC`. A function that wrote the strings
 *    and left the frame to the caller would be handing the caller the only part
 *    that is easy to get wrong. **The one-byte subtlety is in that arithmetic**
 *    (see below), not in the strings.
 *
 * ## ⛔⛔ THE ENCODING IS A CHOICE, AND A ROUND TRIP CANNOT CHECK IT
 *
 * `dwgBitWriter.ts` states the rule this file follows: **every form takes its
 * SHORTEST legal spelling**, because that is what real files contain and a round
 * trip through `dwgBits.ts` passes for any legal spelling. So the oracle is real
 * bytes, and the numbers are in `dwgStringStream.test.ts`:
 *
 * | claim | measured |
 * |---|---|
 * | §2.12 type fields re-encoded bit-identically | **38,004 of 38,004** objects, 3 drawings |
 * | whole objects reassembled byte-identically | **38,004 of 38,004** |
 * | string streams re-encoded bit-identically | **11,069 of 11,069** carrying one |
 * | `TU` strings re-encoded | **31,571** |
 *
 * ⚠ The committed test carries the fixture's 349-object sample of that walk plus
 * `dwg-objects-real.json`'s 10,094 real preambles; the whole-corpus figures were
 * measured by a probe over the three drawings, which are not in the repository.
 */
import { DwgBitWriter } from "./dwgBitWriter";

/**
 * ⚠ A `TU`'s character count is a `BS`, and `DwgBits.bs()` returns it SIGNED —
 * `rs()` sign-extends. A count of 40,000 would be written as `0x9C40` and read
 * back as −25,536, which `tu()` turns into the empty string. **Refused rather
 * than written**, in the same spirit as `t()` refusing a character above 0xFF.
 *
 * ⚠ Measured: the longest string in three real drawings is **306 characters**
 * (`6200-004 GUEST ROOM.dwg`), the only one over 255. Nothing in the corpus
 * comes within two orders of magnitude of this bound.
 */
const TU_MAX_CHARS = 32767;

/**
 * `TU` — R2007+ text: a `BS` character count, then **two bytes per character,
 * low byte first**.
 *
 * ⚠⚠ **The count is in UTF-16 CODE UNITS, which is what `value.length` is and
 * what `[...value].length` is not.** A character outside the BMP is a surrogate
 * PAIR and occupies two `TU` characters; counting code points would declare one
 * character too few and leave the reader standing in the middle of a surrogate,
 * with every string after it in the stream displaced. `DwgBits.tu()` reads code
 * units too, so the two agree by construction.
 *
 * ⚠ **Unexercised by the corpus, and said plainly:** all **31,571** strings in
 * the three drawings are below U+0100 — not one character needs the high byte
 * for anything but a zero. The two-byte layout is nevertheless verified, because
 * those 31,571 strings re-encode bit-identically *including* their zero high
 * bytes; what is NOT verified is a real file's treatment of an astral character.
 *
 * ⚠ An empty string is a real and common value — **14,508 of the 31,571** — and
 * it costs the two bits of `BS`'s zero code and nothing else.
 */
export function writeDwgTu(w: DwgBitWriter, value: string): void {
  if (value.length > TU_MAX_CHARS) {
    throw new Error(`TU of ${value.length} characters exceeds BS's signed range`);
  }
  w.bs(value.length);
  // ⚠ `rs` is the raw little-endian 16 bits `DwgBits.tu()` reassembles as
  // `rc() | (rc() << 8)`. It masks, so a lone surrogate passes through unharmed.
  for (let k = 0; k < value.length; k++) w.rs(value.charCodeAt(k));
}

/**
 * §2.12's object type, R2010+ — **a two-bit code and then one or two bytes.**
 *
 * ```
 *   00  the type is the following byte                 types 0x000 … 0x0ff
 *   01  the type is the following byte + 0x1f0         types 0x1f0 … 0x2ef
 *   10  the type is the following raw short            everything else
 *   11  not used
 * ```
 *
 * ⚠⚠ **The bit pair is not a length.** Code `01` is an OFFSET, which is how the
 * two proxy types `0x1f2`/`0x1f3` and the whole first block of class-based types
 * reach a one-byte encoding. A writer that read it as a length would put them at
 * 2 and 3 — and 2 and 3 are real types, so nothing would fail.
 *
 * ⚠ **Which branch real files take, measured over 38,004 objects:**
 *
 * | code | objects | what lands there |
 * |---|---|---|
 * | `00` | 34,875 | every fixed type — LINE, MTEXT, LAYER … |
 * | `01` | 3,030 | class-based types 0x1f0–0x2ef |
 * | `10` | 99 | types 0x2f0–0x309 only |
 * | `11` | **0** | never used, in any of the three |
 *
 * ⚠⚠ **The corpus holds NO type between 0x100 and 0x1ef**, so the raw-short
 * branch is verified only above 0x2ef. It is written from §2.12's table, and the
 * table leaves no room for another reading — but no file here says so.
 */
export function writeDwgObjectType(w: DwgBitWriter, type: number, r2010Plus = true): void {
  if (!Number.isInteger(type) || type < 0 || type > 0xffff) {
    throw new Error(`object type ${type} is not a 16-bit unsigned integer`);
  }
  if (!r2010Plus) {
    /**
     * §2.12: *"Until R2007, the object type was a bit short."*
     *
     * ⛔ **Untested — and this is the same sentence the reader's pre-2010 branch
     * carries.** Nothing in the corpus is older than R2010, so this branch has
     * never met a file in either direction. It is here because §2.12 defines it,
     * **not because anything proves it right.**
     */
    return w.bs(type);
  }
  if (type <= 0xff) {
    w.bb(0);
    return w.rc(type);
  }
  if (type >= 0x1f0 && type <= 0x2ef) {
    w.bb(1);
    return w.rc(type - 0x1f0);
  }
  w.bb(2);
  w.rs(type);
}

/**
 * ⚠ §20.1's size field switches to TWO shorts above this, and the high short is
 * written FIRST — at the LOWER bit position, immediately after the string data.
 * `DwgBits`-side: `stringBits = (low & 0x7fff) | (high << 15)`.
 */
const STRING_STREAM_SHORT_MAX = 0x8000;

/**
 * §20.1's STRING STREAM — the R2007+ home of every `TV` in an object.
 *
 * ```
 *   ... data stream ... | string data | 16-bit size | 1-bit flag | handle stream
 * ```
 *
 * ⚠⚠ **Write this exactly where the data stream ends and the handle stream
 * begins**, which for a writer means: after everything the object's field list
 * puts in the data stream, and before its handles. The prescription lists the
 * `TV` fields *among* the data, and **in the data stream there is nothing to
 * write for them** — §20.1: *"even though the location of the TV type fields in
 * the object descriptions list these fields in among the normal object data."*
 *
 * ⚠⚠ **An empty list writes ONE ZERO BIT and no size field at all**, and that is
 * a measured rule rather than a convenient one: **26,935 of 38,004** real
 * objects have no string stream, and **0 of the 11,069** that do carry one carry
 * zero strings. An empty DICTIONARY is the clean case — 1,467 of them across the
 * three drawings write the flag clear while 5,513 non-empty ones write it set.
 *
 * ⛔ **"All the strings are empty" is NOT the same question.** 339 real objects
 * carry a string stream whose every string is empty, and they write the flag SET
 * and one `BS` zero code per field. **The flag says whether the object has `TV`
 * FIELDS, not whether it has text**, and collapsing the two would silently drop
 * fields from every object whose names happen to be blank.
 *
 * ⚠ The strings go in **PRESCRIPTION ORDER** — the order the object's field list
 * names them, not any order the stream itself declares. There is no count and no
 * delimiter: the reader knows how many to take because it knows the type.
 */
export function writeDwgStringStream(w: DwgBitWriter, strings: readonly string[]): void {
  if (strings.length === 0) return w.b(0);
  const start = w.position;
  for (const value of strings) writeDwgTu(w, value);
  const bits = w.position - start;
  if (bits < STRING_STREAM_SHORT_MAX) {
    // ⚠ Shortest form: one short. 11,066 of the 11,069 real streams are here.
    w.rs(bits);
  } else {
    const high = Math.floor(bits / STRING_STREAM_SHORT_MAX);
    if (high > 0xffff) throw new Error(`string stream of ${bits} bits exceeds the size field's range`);
    // ⚠⚠ High short FIRST, then the low short with 0x8000 set to say so. Three
    // real objects take this branch — one per drawing, 62,738 bits of strings —
    // and they re-encode bit-identically. **The 32,767/32,768 boundary itself is
    // not in the corpus**: nothing sits near it, so which side each form claims
    // rests on §20.1 and on those three, not on a measured crossing.
    w.rs(high);
    w.rs((bits % STRING_STREAM_SHORT_MAX) | 0x8000);
  }
  w.b(1);
}

/** A run of bits that is not a whole number of bytes — what a writer produces. */
export interface DwgBitRun {
  readonly bytes: Uint8Array;
  readonly bits: number;
}

/** What a {@link DwgBitWriter} has produced so far, as a run. */
export function dwgBitRun(w: DwgBitWriter): DwgBitRun {
  return { bytes: w.bytes(), bits: w.position };
}

/**
 * Appends a run to a writer **bit for bit** — the trailing bits of a run are not
 * a byte, so a byte-wise copy would lose or invent up to seven of them and
 * displace everything after.
 */
export function writeDwgBitRun(w: DwgBitWriter, run: DwgBitRun): void {
  let k = 0;
  // ⚠ Whole bytes only while both sides are aligned; the general path is one bit
  // at a time, which a megabyte object pays for. Correctness first.
  if ((w.position & 7) === 0) {
    for (; k + 8 <= run.bits; k += 8) w.rc(run.bytes[k >> 3] ?? 0);
  }
  for (; k < run.bits; k++) w.b(((run.bytes[k >> 3] ?? 0) >> (7 - (k & 7))) & 1);
}

/** The three streams of §20.2's object, plus the type that names it. */
export interface DwgObjectParts {
  /** §2.12's type code. */
  type: number;
  /** §20.2's data stream — everything the field list puts after the type. */
  data: DwgBitRun;
  /** The object's `TV`s in prescription order; empty means no string stream. */
  strings: readonly string[];
  /** §20.4.2's handle stream. */
  handles: DwgBitRun;
}

/**
 * Assembles one R2010+/R2007+ object — §20.2.
 *
 * ## ⛔⛔ THE ONE-BYTE SUBTLETY, WHICH IS A WRITER'S PROBLEM TOO
 *
 * §20.4.1 calls the leading `MS` *"Entity length (not counting itself or CRC)"*
 * and says nothing about the R2010+ `MC` handle-stream size that follows it.
 * **The count starts after the `MC` as well.** On the reading side that error is
 * exactly one byte and it put the string stream 8 bits out — *"no string stream
 * present"* for most objects and garbled unicode for the rest. On the writing
 * side it is the same byte and another program is the one that finds out.
 *
 * ```
 *   MS size | MC handleBits | type | data | string stream | handles | pad
 *                           ^-------- size × 8 bits --------------------^
 *                                                          ^- handleBits -^
 * ```
 *
 * ⚠⚠ **Verified, not reasoned: 38,004 of 38,004 real objects** from three
 * drawings dissect into these four parts and reassemble to the **identical
 * bytes** — which is a statement about `size` and `handleBits` having the same
 * origin, because any other origin changes both fields.
 *
 * ⚠ **The pad is inside the handle stream's span**, so `handleBits` counts it.
 * That follows from the layout rather than from a measurement: every real object
 * arrives already whole-byte, so the corpus exercises `pad = 0` and **nothing
 * here proves what another reader does with a handle stream that ends
 * mid-byte.** The round-trip tests cover the path; only the reader agrees with
 * it.
 *
 * ⚠ **The CRC is not written.** §20.2 puts two bytes after the object and the
 * `MS` excludes them; `dwg.ts` never checks them, and this function's caller —
 * whatever assembles the `AcDb:AcDbObjects` section — has to supply them.
 *
 * ⛔ **R2010+ only, and it refuses rather than guessing.** Below R2010 there is
 * no `MC` and the handle stream is located by a field this writer does not
 * produce; below R2007 there is no string stream at all and `TV`s are written
 * inline as `T`. Neither is written from a file, so neither is written.
 */
export function writeDwgObject(parts: DwgObjectParts): Uint8Array {
  const body = new DwgBitWriter();
  writeDwgObjectType(body, parts.type);
  writeDwgBitRun(body, parts.data);
  writeDwgStringStream(body, parts.strings);
  writeDwgBitRun(body, parts.handles);
  const pad = (8 - (body.position & 7)) & 7;
  for (let k = 0; k < pad; k++) body.b(0);

  const out = new DwgBitWriter();
  // ⚠⚠ Both counted from HERE — after the MC, not after the MS.
  out.ms(body.position / 8);
  out.mc(parts.handles.bits + pad);
  writeDwgBitRun(out, dwgBitRun(body));
  return out.bytes();
}
