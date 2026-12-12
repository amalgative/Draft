/**
 * §20.4.2's per-entity HANDLE STREAM, WRITTEN — the inverse of
 * `readDwgEntityHandles` in `dwg.ts`, and the half of an object that decides
 * what the entity BELONGS to rather than what it looks like.
 *
 * ## ⛔⛔ A LINE WRITTEN WITHOUT THIS HAS NO LAYER AND NO OWNER
 *
 * `dwgEntityWriter.ts` writes a LINE's geometry to the bit. None of that names
 * a layer: §20.4.1 keeps only the linetype/plotstyle/material FLAGS in the data
 * stream and puts every actual reference — owner, reactors, extension
 * dictionary, colour book, **layer**, linetype, material, plotstyle and the
 * three visual styles — at the far end of the object, in its own stream. An
 * entity whose handle stream is missing is not an entity with defaults; it is
 * an entity no reader can place.
 *
 * ⚠⚠ **The reader is not a specification of this.** `readDwgEntityHandles`
 * returns exactly two values — `layer` and `xdictionary` — and STEPS PAST the
 * rest. The owner, every reactor, the colour-book handle, the material, the
 * plotstyle and the three visual styles are read and dropped. So a writer built
 * from the reader's return type would emit two handles where the format wants
 * up to eleven, and every field after the first omission would be displaced.
 * **This file is the inverse of the reader's TRAVERSAL, not of its result** —
 * the same relationship `dwgEntityWriter.ts` has to `readDwgCommonEntity`.
 *
 * ## ⚠⚠ THE CODE/VALUE SPLIT IS DELIBERATE, AND IT MATCHES THE READER'S
 *
 * `DwgBits.handle()` returns `{code, value}` and does no arithmetic, because
 * §2.13's codes `0x6`/`0x8`/`0xA`/`0xC` are OFFSETS from a reference handle and
 * only the caller knows what the reference is. **{@link writeDwgHandleRef} has
 * the same split**: it is handed a code and a value and writes them, and
 * {@link dwgHandleRefTo} is the separate function that decides which code a
 * given target deserves. Fusing the two would put a subtraction inside a bit
 * writer, where a sign error reads back as a different object.
 *
 * ▶ {@link dwgResolveHandle} is the arithmetic itself, extracted so both
 * directions state it once. It is checked against something that is neither
 * this file nor `dwg.ts`: **the corpus's own DXF export of group 330**, the owner
 * handle, for 295 entities in `dwg-simple-real.json`.
 *
 * ## The oracle, and its measured limits
 *
 * `dwgHandleWriter.test.ts` decodes the handle stream out of real
 * objects, re-encodes it here, and compares the BITS — the standard every other
 * piece of this writer is held to. Beyond the committed fixtures, a scratch
 * probe over the three whole drawings on 2026-09-18 read and re-encoded the
 * common handle set of **25,409 entities, with 0 mismatches**:
 *
 * | drawing | version | entities | identical |
 * |---|---|---|---|
 * | `basement.dwg` | AC1032 | 6,749 | 6,749 |
 * | `6200-004 GUEST ROOM.dwg` | AC1024 | 14,723 | 14,723 |
 * | `Amalagtive_template.dwt` | AC1032 | 3,937 | 3,937 |
 *
 * ⚠⚠ **WHAT THOSE 25,409 NEVER EXERCISE.** A re-encoding oracle sees only the
 * slots real objects fill, and four of the eleven are empty in all three
 * drawings. Measured, not assumed — the census is the same probe:
 *
 * | slot | instances in 25,409 | so the ORDER of this slot is |
 * |---|---|---|
 * | layer | 25,409, every one code `0x5` | pinned |
 * | owner | 24,515 (894 entities are space-owned) | pinned |
 * | extension dictionary | 1,915, every one code `0x3` | pinned |
 * | reactors | 213, every one code `0x4` | pinned |
 * | linetype | 50, every one code `0x5` | pinned |
 * | **colour book** | **0** | **unpinned — from the specification alone** |
 * | **material** | **0** | **unpinned** |
 * | **plotstyle** | **0** | **unpinned** |
 * | **visual styles** | **0** | **unpinned** |
 *
 * ⛔ So a mutation that swaps the material and plotstyle slots, or moves the
 * colour-book handle to the other side of the layer, **moves not one bit of any
 * real object in this corpus**. The hand-built cases in the test are the entire
 * evidence for those four, and they were written from the specification's
 * ordering — which is to say they check that this file agrees with my reading of
 * a document, and no further. *A stated limit is worth more than a clean number.*
 *
 * ⚠ Nothing here writes the trailing pad, and it could not: every §2.13
 * reference is eight bits plus whole bytes, so a run of them is ALWAYS a whole
 * number of bytes. The object's pad exists because the handle stream STARTS
 * mid-byte, after the string stream's flag bit, and `writeDwgObject` adds it and
 * counts it inside its `MC`.
 *
 * ⚠⚠ **Real objects do not pad with zeros** — of 22,928 entities whose
 * whole handle stream is the common set, 22,323 have at least one 1-bit in the
 * pad, and on the 295 measured bit by bit the pad is ALL ones. `writeDwgObject`
 * writes zeros, so an object reassembled from a handle run built here is a legal
 * object with the same handles and **not the same bytes** as the real one.
 * That is a limit of the assembler, recorded where a reader of this file will
 * meet it.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { dwgBitRun, type DwgBitRun } from "./dwgStringStream";

/**
 * §2.13's four-bit reference codes.
 *
 * ⚠⚠ **`0x6`/`0x8`/`0xA`/`0xC` say nothing about what the reference MEANS.**
 * The first four codes carry the ownership kind — soft or hard, pointer or owner
 * — and the offset forms carry only an arithmetic relationship to the reading
 * object's own handle. So converting an absolute reference to an offset one is
 * not a re-spelling: **it discards the kind.** That is why
 * {@link dwgHandleRefTo} takes the absolute code as an argument and will not
 * invent one.
 */
export const DWG_REF_SOFT_OWNER = 0x2;
export const DWG_REF_HARD_OWNER = 0x3;
export const DWG_REF_SOFT_POINTER = 0x4;
export const DWG_REF_HARD_POINTER = 0x5;
/** *"Reference handle + 1"*, and it carries NO bytes at all. */
export const DWG_REF_PLUS_ONE = 0x6;
/** *"Reference handle − 1"*, no bytes. */
export const DWG_REF_MINUS_ONE = 0x8;
/** *"Reference handle + the following offset"*. */
export const DWG_REF_PLUS_OFFSET = 0xa;
/** *"Reference handle − the following offset"*. */
export const DWG_REF_MINUS_OFFSET = 0xc;

/**
 * One §2.13 reference, split the way `DwgBits.handle()` splits it.
 *
 * ⚠ `value` is **whatever the four-bit length prefixes**, which for codes `0xA`
 * and `0xC` is an OFFSET and not a handle. Calling the field `handle` would
 * have been a lie in 15,656 of the corpus's 24,515 owner references.
 */
export interface DwgHandleRef {
  /** §2.13's four-bit code. */
  readonly code: number;
  /** The bytes behind it, as a number. An offset for the relative codes. */
  readonly value: number;
}

/**
 * Which slots the handle stream contains — every one of them conditional on a
 * flag that lives in the DATA stream.
 *
 * ⚠⚠ **The handle stream cannot be written without these**, exactly as it
 * cannot be read without them. `DwgCommonEntity["refs"]` from `dwg.ts` is
 * assignable to this by construction, so a caller that has read an entity
 * already holds one.
 */
export interface DwgHandleShape {
  /** §20.4.1's entmode. **0 is the case where an owner handle IS present**; the
   * other values say model or paper space, which is implied and stores nothing. */
  readonly entmode: number;
  readonly reactors: number;
  /** ⚠ Inverted, as in the file: 1 means NO extension dictionary is stored. */
  readonly xdicMissing: boolean;
  /** §2.11's 0x4000 — an `AcDbColor` handle follows here rather than an RGB. */
  readonly colorBook: boolean;
  /** 3 means a handle is stored; anything else names a default. */
  readonly ltypeFlags: number;
  readonly plotstyleFlags: number;
  readonly materialFlags: number;
  readonly visualStyles: readonly [boolean, boolean, boolean];
}

/**
 * The references themselves, one field per slot.
 *
 * ⚠ Every optional field must be present exactly when {@link DwgHandleShape}
 * says so and absent otherwise — {@link writeDwgEntityHandles} refuses either
 * mismatch rather than writing a stream whose length disagrees with the flags.
 * **A missing handle here does not shorten the object; it shifts every handle
 * after it into the wrong slot.**
 */
export interface DwgWriteEntityHandles {
  /** Present when `entmode === 0`. ⛔ The BLOCK HEADER the entity lives in. */
  readonly owner: DwgHandleRef | null;
  readonly reactors: readonly DwgHandleRef[];
  /** Present when `xdicMissing` is false. */
  readonly xdictionary: DwgHandleRef | null;
  /** Present when `colorBook` is set. */
  readonly color: DwgHandleRef | null;
  /** ⛔⛔ ALWAYS present. There is no default layer and no flag that omits it. */
  readonly layer: DwgHandleRef;
  /** Present when `ltypeFlags === 3`. */
  readonly ltype: DwgHandleRef | null;
  /** R2007+, present when `materialFlags === 3`. ⚠ Gated on R2010+ below. */
  readonly material: DwgHandleRef | null;
  /** Present when `plotstyleFlags === 3`. */
  readonly plotstyle: DwgHandleRef | null;
  /** R2010+, one per set bit of `visualStyles`, in that order. */
  readonly visualStyles: readonly DwgHandleRef[];
}

/** §2.13's codes that carry no bytes at all. */
const NO_BYTES = new Set<number>([DWG_REF_PLUS_ONE, DWG_REF_MINUS_ONE]);

/** §2.13's codes whose `value` is an offset from a reference handle. */
const RELATIVE = new Set<number>([
  DWG_REF_PLUS_ONE,
  DWG_REF_MINUS_ONE,
  DWG_REF_PLUS_OFFSET,
  DWG_REF_MINUS_OFFSET,
]);

/** Whether a code's `value` is an offset rather than a handle. */
export function dwgHandleIsRelative(code: number): boolean {
  return RELATIVE.has(code);
}

/**
 * §2.13's arithmetic: what a reference actually points AT.
 *
 * ⚠⚠ **This is the half `DwgBits.handle()` deliberately does not do**, and the
 * direction of the two offset codes is the whole of it: `0xA` adds and `0xC`
 * subtracts. Getting them the wrong way round produces a handle that is *still a
 * plausible handle* — measured on `basement.dwg`, the reversed arithmetic lands
 * on an object that EXISTS in the object map in **2,385 of 3,406** relative
 * owner references. So "it resolved to something real" is not evidence, and
 * `dwgHandleWriter.test.ts` uses the DXF twin's group 330 instead.
 *
 * ⚠ `reference` is the reading object's OWN handle for everything in an
 * entity's handle stream. Other streams reference other things; this function
 * takes it as an argument so that never becomes an assumption.
 */
export function dwgResolveHandle(ref: DwgHandleRef, reference: number): number {
  switch (ref.code) {
    case DWG_REF_PLUS_ONE:
      return reference + 1;
    case DWG_REF_MINUS_ONE:
      return reference - 1;
    case DWG_REF_PLUS_OFFSET:
      return reference + ref.value;
    case DWG_REF_MINUS_OFFSET:
      return reference - ref.value;
    default:
      return ref.value;
  }
}

/** How many bytes §2.13's four-bit length prefix needs for a value. */
function handleWidth(value: number): number {
  let width = 0;
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) width++;
  return width;
}

/**
 * The SHORTEST §2.13 spelling of a reference to `target` from an object whose
 * own handle is `reference`.
 *
 * ⛔⛔ **THE OFFSET FORMS DISCARD THE OWNERSHIP KIND, SO THIS IS A CHOICE AND
 * NOT A COMPRESSION.** `absoluteCode` says what the reference means when it is
 * spelled absolutely — soft pointer, hard owner, and so on — and the offset
 * codes have no room for it. This function will therefore only ever return an
 * offset form when `allowRelative` is set, and the caller is the one asserting
 * that this particular slot is a slot where real files spell references that way.
 *
 * ⚠ **Measured, and it is not uniform across slots.** Over 25,409 real entities:
 * the OWNER is spelled relatively 15,656 times and absolutely 8,859; the layer,
 * the extension dictionary, the reactors and the linetype are spelled
 * absolutely **every single time** — 27,587 references, 0 relative. So a writer
 * that applied this to the layer slot would produce a legal file that no real
 * file resembles.
 *
 * ⛔⛔ **TIES GO TO THE RELATIVE FORM, AND THAT IS A MEASUREMENT THAT REFUTED A
 * RATIONALE.** This read `<` and broke ties toward the absolute form, argued as
 * "the conservative half — it keeps the ownership kind". **44 real owner
 * references in the committed corpus are ties, and every one of them is
 * written as `0xC`.** The argument was sound and the file disagreed; the `<=` is
 * the file's answer. With it, all 3,903 owner references in the corpus are
 * reproduced exactly, code and value.
 */
export function dwgHandleRefTo(
  target: number,
  reference: number,
  absoluteCode: number,
  allowRelative = false,
): DwgHandleRef {
  if (!Number.isInteger(target) || target < 0) {
    throw new Error(`a handle reference to ${target} is not a non-negative integer`);
  }
  const absolute: DwgHandleRef = { code: absoluteCode, value: target };
  if (!allowRelative) return absolute;
  const best = handleWidth(target);
  if (target === reference + 1) return { code: DWG_REF_PLUS_ONE, value: 0 };
  if (target === reference - 1) return { code: DWG_REF_MINUS_ONE, value: 0 };
  if (target > reference && handleWidth(target - reference) <= best) {
    return { code: DWG_REF_PLUS_OFFSET, value: target - reference };
  }
  if (target < reference && handleWidth(reference - target) <= best) {
    return { code: DWG_REF_MINUS_OFFSET, value: reference - target };
  }
  return absolute;
}

/**
 * One §2.13 reference, written — four bits of code, four of length, then that
 * many bytes, most significant first.
 *
 * ⚠ The packing is `DwgBitWriter.handle()`'s and is not repeated here; what this
 * adds is the refusals, which are the reason it exists as a function.
 *
 * ⛔ **Codes `0x6` and `0x8` carry NO bytes.** A caller that supplied a value
 * with one of them would write a length and bytes the reader's `+1`/`−1` arm
 * ignores: the object would still parse, every field after it would still be in
 * the right place, and the reference would silently be to the wrong object.
 * That is refused rather than trimmed, because trimming it would make the same
 * mistake quietly.
 *
 * ⛔ **Code 0 is refused.** §2.13 gives it to an object's own handle, and
 * `readDwgCommonEntity` rejects any other code there — so a 0 in a REFERENCE
 * slot is a caller that has confused the two. Measured: 0 of 27,587 real
 * references in three drawings use it.
 */
export function writeDwgHandleRef(w: DwgBitWriter, ref: DwgHandleRef): void {
  if (!Number.isInteger(ref.code) || ref.code < 0 || ref.code > 0xf) {
    throw new Error(`a handle reference code must be four bits; ${ref.code} is not`);
  }
  if (ref.code === 0) {
    throw new Error("code 0 is an object's own handle, not a reference to another object");
  }
  if (!Number.isInteger(ref.value) || ref.value < 0) {
    throw new Error(`a handle reference value must be a non-negative integer; ${ref.value} is not`);
  }
  if (NO_BYTES.has(ref.code) && ref.value !== 0) {
    throw new Error(
      `reference code 0x${ref.code.toString(16)} carries no bytes, so the value ${ref.value} would be lost`,
    );
  }
  w.handle(ref.code, ref.value);
}

/**
 * The slots the shape calls for, **in file order** — the single statement of
 * that order, which both {@link writeDwgEntityHandles} and the test read.
 *
 * ⚠⚠ A separate list in the test would be a second opinion about the order and
 * would agree with this one by construction. It is here so the ORDER is checked
 * against real bytes rather than against itself: the test walks a real object's
 * stream using this list and re-encodes with it, and the four slots no real
 * object fills (colour book, material, plotstyle, visual style) are covered by
 * hand-built cases that assert the resulting BIT PATTERN, not the list.
 *
 * ⚠ `r2010Plus` gates the material and the visual styles because that is where
 * `readDwgEntityHandles` gates them. §20.4.2 puts the material at R2007+; the
 * reader reads the material FLAGS under R2010+ and the two must agree or the
 * writer stops being the reader's inverse. Nothing older than R2010 is in the
 * corpus in either direction. See `dwgIsR2010Plus`.
 */
export function dwgEntityHandleSlots(shape: DwgHandleShape, r2010Plus: boolean): string[] {
  const slots: string[] = [];
  if (shape.entmode === 0) slots.push("owner");
  for (let k = 0; k < shape.reactors; k++) slots.push(`reactor ${k}`);
  if (!shape.xdicMissing) slots.push("xdictionary");
  if (shape.colorBook) slots.push("color");
  slots.push("layer");
  if (shape.ltypeFlags === 3) slots.push("ltype");
  if (r2010Plus && shape.materialFlags === 3) slots.push("material");
  if (shape.plotstyleFlags === 3) slots.push("plotstyle");
  if (r2010Plus) {
    shape.visualStyles.forEach((on, k) => {
      if (on) slots.push(`visual style ${k}`);
    });
  }
  return slots;
}

/** How many references the shape calls for. ⚠ The length of the list above. */
export function dwgEntityHandleCount(shape: DwgHandleShape, r2010Plus: boolean): number {
  return dwgEntityHandleSlots(shape, r2010Plus).length;
}

/**
 * Writes §20.4.2's COMMON entity handle set, in file order.
 *
 * ⚠⚠ **This is the common set and nothing else.** An INSERT's block header, a
 * POLYLINE's vertices and its SEQEND, a VIEWPORT's frozen layers all follow it
 * in the same stream, in each type's own prescription order — `dwg.ts` reads
 * them by continuing with the `bits` `readDwgEntityHandles` hands back. Write
 * them the same way, with {@link writeDwgHandleRef}, after calling this.
 *
 * ⛔ **Every presence mismatch is refused.** Supplying a layer and no owner for
 * an `entmode === 0` entity does not produce a shorter stream: it produces one
 * where the LAYER handle is read as the owner, which is the defect this whole
 * file exists to prevent. The same is true of a reactor count that disagrees
 * with the `BL` already written into the data stream.
 */
export function writeDwgEntityHandles(
  w: DwgBitWriter,
  shape: DwgHandleShape,
  handles: DwgWriteEntityHandles,
  r2010Plus: boolean,
): void {
  const need = (what: string, wanted: boolean, got: DwgHandleRef | null) => {
    if (wanted && got === null) throw new Error(`the ${what} handle is required here and was not supplied`);
    if (!wanted && got !== null) throw new Error(`no ${what} handle belongs here, and one was supplied`);
  };
  need("owner", shape.entmode === 0, handles.owner);
  need("extension dictionary", !shape.xdicMissing, handles.xdictionary);
  need("color book", shape.colorBook, handles.color);
  need("linetype", shape.ltypeFlags === 3, handles.ltype);
  // ⚠ The R2010+ gate is part of the condition, not a separate one: a material
  // supplied for a pre-R2010 file would be written by no branch and dropped.
  need("material", r2010Plus && shape.materialFlags === 3, handles.material);
  need("plot style", shape.plotstyleFlags === 3, handles.plotstyle);
  if (handles.reactors.length !== shape.reactors) {
    throw new Error(
      `the data stream says ${shape.reactors} reactors and ${handles.reactors.length} were supplied`,
    );
  }
  const styles = r2010Plus ? shape.visualStyles.filter(Boolean).length : 0;
  if (handles.visualStyles.length !== styles) {
    throw new Error(
      `the data stream says ${styles} visual style handles and ${handles.visualStyles.length} were supplied`,
    );
  }

  if (handles.owner) writeDwgHandleRef(w, handles.owner);
  for (const reactor of handles.reactors) writeDwgHandleRef(w, reactor);
  if (handles.xdictionary) writeDwgHandleRef(w, handles.xdictionary);
  if (handles.color) writeDwgHandleRef(w, handles.color);
  writeDwgHandleRef(w, handles.layer);
  if (handles.ltype) writeDwgHandleRef(w, handles.ltype);
  if (handles.material) writeDwgHandleRef(w, handles.material);
  if (handles.plotstyle) writeDwgHandleRef(w, handles.plotstyle);
  for (const style of handles.visualStyles) writeDwgHandleRef(w, style);
}

/**
 * The whole stream as a run, ready for `writeDwgObject`'s `handles` field.
 *
 * ⚠ `extra` is the type-specific tail, already in its own prescription order.
 * It is a plain list because its ORDER is a fact about the entity type and not
 * about §20.4.2 — an INSERT's is `[block header, …attributes, seqend]` and a
 * VIEWPORT's is a run of frozen layers; naming them here would put eleven
 * prescriptions in one function.
 *
 * ⚠⚠ **No pad, and a pad here would be a NO-OP** — every §2.13 reference is
 * eight bits plus whole bytes, so this run is always a whole number of bytes.
 * `dwgHandleWriter.test.ts` pins that on all 4,150 real streams, because it is
 * what makes the object's trailing pad `writeDwgObject`'s business and not this
 * function's: the pad exists because the handle stream STARTS mid-byte, after
 * the string stream's flag bit.
 *
 * ⛔ **A mutation that adds `w.align()` here survives the whole suite, and that
 * is the correct outcome rather than a gap** — it is an equivalent mutant on
 * every input the format allows. The invariant is asserted instead, so the day a
 * slot carries something that is not an `H` the equivalence stops holding loudly.
 */
export function dwgEntityHandleRun(
  shape: DwgHandleShape,
  handles: DwgWriteEntityHandles,
  r2010Plus: boolean,
  extra: readonly DwgHandleRef[] = [],
): DwgBitRun {
  const w = new DwgBitWriter();
  writeDwgEntityHandles(w, shape, handles, r2010Plus);
  for (const ref of extra) writeDwgHandleRef(w, ref);
  return dwgBitRun(w);
}
