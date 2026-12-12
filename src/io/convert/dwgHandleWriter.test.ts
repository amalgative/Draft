import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import { dwgIsR2010Plus, dwgIsR2013Plus, readDwgCommonEntity, readDwgEntityHandles } from "./dwg";
import {
  DWG_REF_HARD_OWNER,
  DWG_REF_HARD_POINTER,
  DWG_REF_MINUS_OFFSET,
  DWG_REF_MINUS_ONE,
  DWG_REF_PLUS_OFFSET,
  DWG_REF_PLUS_ONE,
  DWG_REF_SOFT_POINTER,
  dwgEntityHandleCount,
  dwgEntityHandleRun,
  dwgEntityHandleSlots,
  dwgHandleIsRelative,
  dwgHandleRefTo,
  dwgResolveHandle,
  writeDwgEntityHandles,
  writeDwgHandleRef,
  type DwgHandleRef,
  type DwgHandleShape,
  type DwgWriteEntityHandles,
} from "./dwgHandleWriter";
import { describePrivate, extractPath, itPrivate, privateJson } from "../../testing/privateFixtures";
const lineFixture = privateJson("dwg-lines-real.json");
const arcFixture = privateJson("dwg-arcs-real.json");
const simpleFixture = privateJson("dwg-simple-real.json");
const splineFixture = privateJson("dwg-splines-real.json");
const polylineFixture = privateJson("dwg-polylines-real.json");
const r2010Fixture = privateJson("dwg-r2010-real.json");
const streamFixture = privateJson("dwg-string-stream-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-lines-real.json"), extractPath("dwg-arcs-real.json"), extractPath("dwg-simple-real.json"), extractPath("dwg-splines-real.json"), extractPath("dwg-polylines-real.json"), extractPath("dwg-r2010-real.json"), extractPath("dwg-string-stream-real.json")];

/**
 * ⛔⛔⛔ **4,150 REAL HANDLE STREAMS FROM THE REFERENCE APPLICATION, DECODED AND
 * WRITTEN BACK BIT FOR BIT**, across two DWG generations and three drawings.
 *
 * The rule `dwgBitWriter.ts` states governs this file too: a round trip through
 * `DwgBits` proves almost nothing, because §2.13's reference codes have several
 * legal spellings of one relationship — an owner one handle below the entity's
 * own can be written absolutely, as `0xC` with a one-byte offset, or as `0x8`
 * with no bytes at all, **and all three read back as the same object**. A round
 * trip passes for every one of them, including forms no real file uses.
 *
 * ▶ So the load-bearing describes below take the object bytes the reference
 * application wrote, already in `fixtures/dwg-*-real.json` with the drawings'
 * sha256, walk the
 * handle stream verbatim, re-encode it through `dwgHandleWriter.ts`, and assert
 * the **bits are identical**:
 *
 * | corpus | file | version | objects |
 * |---|---|---|---|
 * | LINE | `basement.dwg` | AC1032 (R2018) | 2,290 |
 * | ARC | `basement.dwg` | AC1032 | 438 |
 * | POINT/CIRCLE/RAY/ELLIPSE/SOLID | `basement.dwg` | AC1032 | 295 |
 * | LWPOLYLINE | `basement.dwg` | AC1032 | 617 |
 * | SPLINE | `basement.dwg` | AC1032 | 96 |
 * | LINE | `6200-004 GUEST ROOM.dwg` | AC1024 (R2010) | 40 |
 * | ATTRIB / ATTDEF | `6200-004 GUEST ROOM.dwg` | AC1024 | 353 |
 * | every entity among 349 arbitrary objects | all three | AC1032 + AC1024 | 21 |
 *
 * ## ⚠⚠ THE CORPUS CANNOT SEE FOUR OF THE ELEVEN SLOTS
 *
 * Measured over the three whole drawings by a scratch probe on 2026-09-18 —
 * 25,409 entities, all 25,409 re-encoding identically — **the colour-book, the
 * material, the plotstyle and the three visual-style handles occur 0 times.**
 * Every entity in every drawing has `plotstyleFlags === 0`, `materialFlags ===
 * 0`, no colour book and no visual style. So a defect that reorders those four,
 * or drops one, moves not a single bit of any real object here.
 *
 * ▶ The hand-built describes are the ENTIRE evidence for those four, and they
 * assert bit patterns written out by hand from §20.4.2's ordering. **That is a
 * check that this file agrees with my reading of a document, and nothing more.**
 * It is a weaker claim than the 4,150 and is labelled as one.
 *
 * ## ⚠⚠ THE COMPLETENESS ORACLE, AND WHERE IT DOES NOT APPLY
 *
 * A prefix comparison cannot tell "read every handle" from "stopped early and
 * matched as far as it went". §20.2 puts the handle stream at the END of the
 * object, so a walk that consumed the whole of it finishes within seven bits of
 * the object's end — that is this file's `dwgDataStreamEnd` equivalent, and it
 * is asserted on every corpus whose entity type adds no handles of its own.
 *
 * ⚠ ATTRIB, ATTDEF, INSERT, MTEXT, VIEWPORT, LEADER, DIMENSION, POLYLINE_2D and
 * some HATCHes carry type-specific handles after the common set. For those the
 * claim is only that the common PREFIX is identical, which is said where it is
 * made rather than buried.
 *
 * ⚠⚠ **The reference application pads the object's last byte with ONE bits,
 * not zeros.** Two
 * separate measurements, and they say different amounts: **295 of 295** entities
 * in `dwg-simple-real.json` have a pad that is ALL ONES, and over the three
 * whole drawings **22,323 of 22,928** whole-stream entities have a pad with at
 * least one 1-bit in it — that probe asked "is it zero", not "is it all ones",
 * so the wider corpus refutes zero-padding and does not establish all-ones.
 *
 * ⚠ `writeDwgObject` writes zeros. Both are legal — nothing reads the pad — but
 * **an object assembled from a run built here will not be byte-identical to the
 * one the reference application wrote**, and the difference is in the
 * assembler, not here. Pinned
 * below so that stops being folklore.
 *
 * ## ⚠⚠ WHICH ORACLE SEES WHAT — 49 DELIBERATE DEFECTS, MEASURED
 *
 * Run on 2026-09-18 against an isolated copy of `dwgHandleWriter.ts` — aliased
 * in by a throwaway vitest config so nothing in `src/` was ever mutated — each
 * an anchored one-line substitution. **48 killed, 1 survivor.** The split is the
 * point, because "4,150 objects, zero mismatched bits" hides all of it:
 *
 * | oracle that caught it first | mutants |
 * |---|---|
 * | the eight re-encoding describes, on real bytes | **14** |
 * | the DXF twin's group 330 | 2 |
 * | the census, on real-file counts | 5 |
 * | **hand-built cases ONLY — no real object moves a bit** | **27** |
 * | **survived** | **1** |
 *
 * ⛔⛔ **SO EVERY REAL-DATA ORACLE IN THIS FILE TOGETHER KILLS 21 OF 49 AND IS
 * BLIND TO 27**, and the headline describes alone kill 14 and are blind to 34.
 * What the 27 are, and why no drawing can reach them:
 *
 * | the corpus cannot see | why |
 * |---|---|
 * | the colour book, material, plotstyle and visual-style slots, six mutants | 0 of 25,409 entities fill them |
 * | every refusal, eight mutants | ⚠ a refusal writes NO BITS, so a re-encode cannot notice one being deleted |
 * | the R2010+ gates on material and visual styles | the flags are 0 in both generations of the corpus |
 * | `0x6` (+1) resolving the wrong way | code `0x6` appears **nowhere** in three drawings |
 * | `dwgHandleRefTo` shortening without `allowRelative` | nothing in a re-encode calls the chooser |
 * | the type-specific tail's position in the run | no fixture here writes an INSERT's tail |
 *
 * ⚠⚠ **AND THE SURVIVOR IS NOT A GAP.** Making `dwgEntityHandleRun` call
 * `align()` survives every test, because every §2.13 reference is eight bits
 * plus whole bytes and the run is therefore always byte-aligned already — an
 * EQUIVALENT mutant. The invariant it rests on is asserted below rather than
 * argued, so the equivalence would break loudly if a slot ever stopped being an
 * `H`.
 *
 * ▶ And two of the 49 were not bookkeeping: **"visual styles written before the
 * plotstyle" survived the first sweep**, because one hand-built case set a
 * plotstyle with no visual style and another set visual styles with no
 * plotstyle — *two cases each filling one of a pair of adjacent slots test the
 * pair's order not at all*. And **"ties go to the absolute form" is the rule
 * this file originally had**; 44 real owner references said otherwise.
 */

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A bit string, so a failure reads as a pattern rather than as a byte count. */
function bitsOf(data: Uint8Array, from: number, count: number): string {
  let out = "";
  for (let k = from; k < from + count; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** The first differing bit, or −1 when the two strings are the same. */
function firstDifference(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let k = 0; k < shared; k++) if (a[k] !== b[k]) return k;
  return a.length === b.length ? -1 : shared;
}

/** What a writer produced, as a bit string. */
function written(write: (w: DwgBitWriter) => void): string {
  const w = new DwgBitWriter();
  write(w);
  return bitsOf(w.bytes(), 0, w.position);
}

const clean = (pattern: string) => pattern.replace(/\s+/g, "");

interface Decoded {
  shape: DwgHandleShape;
  handles: DwgWriteEntityHandles;
  /** The entity's OWN handle — the reference every relative code is against. */
  self: number;
  type: number;
  handleStart: number;
  /** Where the walk finished. */
  end: number;
  /** §20.2's object end, in bits. */
  objectEnd: number;
}

/**
 * ⚠⚠ **THE VERBATIM WALK — the shape from the data stream, the references from
 * the handle stream.**
 *
 * `readDwgEntityHandles` cannot be used for this: it returns `layer` and
 * `xdictionary` and DISCARDS the owner, every reactor, the colour-book handle,
 * the material, the plotstyle and the visual styles. Those are exactly the
 * fields a writer has to put back, so a re-encoding oracle needs a walk that
 * keeps them. `checkAgainstDwgTs` below anchors this to the shipping reader on
 * everything the two share.
 *
 * ⚠ It is not a second reader and must never be used as one.
 */
function decodeVerbatim(data: Uint8Array, r2010Plus: boolean, r2013Plus: boolean): Decoded {
  const b = new DwgBits(data);
  const sizeBytes = b.ms();
  if (sizeBytes <= 0) throw new Error(`the object declared ${sizeBytes} bytes`);
  const handleStreamBits = r2010Plus ? b.mc() : 0;
  const afterMc = b.position;
  let type: number;
  if (r2010Plus) {
    const pair = b.bb();
    type = pair === 0 ? b.rc() : pair === 1 ? b.rc() + 0x1f0 : b.rs() & 0xffff;
  } else {
    type = b.bs();
  }
  const self = b.handle();
  if (self.code !== 0) throw new Error(`the entity's own handle had code ${self.code}`);
  for (let length = b.bs(); length !== 0; length = b.bs()) {
    if (length < 0 || length > 1 << 20) throw new Error(`an EED block declared ${length} bytes`);
    b.handle();
    for (let k = 0; k < length; k++) b.rc();
  }
  if (b.b() === 1) {
    const length = r2010Plus ? b.bll() : b.rl();
    for (let k = 0; k < length; k++) b.rc();
  }
  const entmode = b.bb();
  const reactors = b.bl();
  if (reactors < 0 || reactors > 1 << 16) throw new Error(`${reactors} reactors`);
  const xdicMissing = b.b() === 1;
  if (r2013Plus) b.b();
  const color = b.enc();
  b.bd();
  const ltypeFlags = b.bb();
  const plotstyleFlags = b.bb();
  let materialFlags = 0;
  let visualStyles: [boolean, boolean, boolean] = [false, false, false];
  if (r2010Plus) {
    materialFlags = b.bb();
    b.rc();
    visualStyles = [b.b() === 1, b.b() === 1, b.b() === 1];
  }
  b.bs();
  b.rc();

  const shape: DwgHandleShape = {
    entmode,
    reactors,
    xdicMissing,
    colorBook: color.book,
    ltypeFlags,
    plotstyleFlags,
    materialFlags,
    visualStyles,
  };

  const objectEnd = afterMc + sizeBytes * 8;
  const handleStart = objectEnd - handleStreamBits;
  const h = new DwgBits(data);
  h.position = handleStart;
  const take = (): DwgHandleRef => {
    const got = h.handle();
    return { code: got.code, value: got.value };
  };
  const owner = entmode === 0 ? take() : null;
  const reactorRefs: DwgHandleRef[] = [];
  for (let k = 0; k < reactors; k++) reactorRefs.push(take());
  const xdictionary = xdicMissing ? null : take();
  const colorRef = color.book ? take() : null;
  const layer = take();
  const ltype = ltypeFlags === 3 ? take() : null;
  const material = r2010Plus && materialFlags === 3 ? take() : null;
  const plotstyle = plotstyleFlags === 3 ? take() : null;
  const styleRefs: DwgHandleRef[] = [];
  if (r2010Plus) for (const on of visualStyles) if (on) styleRefs.push(take());

  return {
    shape,
    self: self.value,
    type,
    handleStart,
    end: h.position,
    objectEnd,
    handles: {
      owner,
      reactors: reactorRefs,
      xdictionary,
      color: colorRef,
      layer,
      ltype,
      material,
      plotstyle,
      visualStyles: styleRefs,
    },
  };
}

/**
 * ⚠⚠ **Anchors {@link decodeVerbatim} to the shipping reader.** Without it the
 * oracle would only show that my walk and my writer invert each other, which
 * they would do for a traversal that named every slot wrongly and consumed the
 * right bits. `readDwgCommonEntity` supplies the whole shape and
 * `readDwgEntityHandles` supplies the two references it keeps.
 */
function checkAgainstDwgTs(
  data: Uint8Array,
  mine: Decoded,
  r2010Plus: boolean,
  r2013Plus: boolean,
): string | null {
  const theirs = readDwgCommonEntity(new DwgBits(data), r2010Plus, r2013Plus);
  if (!theirs) return "dwg.ts refused the object";
  const bad: string[] = [];
  const same = (what: string, a: unknown, c: unknown) => {
    if (a !== c) bad.push(`${what}: ${String(a)} vs ${String(c)}`);
  };
  same("handle", mine.self, theirs.handle);
  same("type", mine.type, theirs.type);
  same("entmode", mine.shape.entmode, theirs.refs.entmode);
  same("reactors", mine.shape.reactors, theirs.refs.reactors);
  same("xdicMissing", mine.shape.xdicMissing, theirs.refs.xdicMissing);
  same("colorBook", mine.shape.colorBook, theirs.refs.colorBook);
  same("ltypeFlags", mine.shape.ltypeFlags, theirs.refs.ltypeFlags);
  same("plotstyleFlags", mine.shape.plotstyleFlags, theirs.refs.plotstyleFlags);
  same("materialFlags", mine.shape.materialFlags, theirs.refs.materialFlags);
  same("visualStyles", mine.shape.visualStyles.join(), theirs.refs.visualStyles.join());
  const refs = readDwgEntityHandles(data, r2010Plus, theirs);
  if (!refs) return "dwg.ts refused the handle stream";
  same("layer", mine.handles.layer.value, refs.layer);
  // ⚠ The reader RESOLVES the extension dictionary's relative codes and returns
  // an absolute handle; this walk keeps the reference. Compared through
  // `dwgResolveHandle`, which is the function that claims to be that arithmetic.
  const xdic = mine.handles.xdictionary;
  same(
    "xdictionary",
    xdic === null ? undefined : dwgResolveHandle(xdic, mine.self),
    refs.xdictionary,
  );
  return bad.length === 0 ? null : bad.join("; ");
}

/** What one re-encoded handle stream produced, and where it first went wrong. */
interface Outcome {
  handle: number;
  complaint: string | null;
  decoded: Decoded | null;
}

/**
 * Decodes one object's handle stream, re-encodes it, and compares.
 *
 * ⚠ Four separate claims per object, and a failure names which: the walk agrees
 * with `dwg.ts`; the slot list agrees with the walk's count; the re-encoded bits
 * are identical; and — only where `whole` is set — the walk finished inside the
 * object's last byte, which is what says nothing was left unread.
 */
function reencode(
  data: Uint8Array,
  handle: number,
  r2010Plus: boolean,
  r2013Plus: boolean,
  whole: boolean,
): Outcome {
  const hex = handle.toString(16);
  let decoded: Decoded;
  try {
    decoded = decodeVerbatim(data, r2010Plus, r2013Plus);
  } catch (error) {
    return { handle, complaint: `${hex}: ${(error as Error).message}`, decoded: null };
  }
  const drift = checkAgainstDwgTs(data, decoded, r2010Plus, r2013Plus);
  if (drift) return { handle, complaint: `${hex}: the walk disagrees with dwg.ts — ${drift}`, decoded };

  const slots = dwgEntityHandleSlots(decoded.shape, r2010Plus);
  const counted =
    (decoded.handles.owner ? 1 : 0) +
    decoded.handles.reactors.length +
    (decoded.handles.xdictionary ? 1 : 0) +
    (decoded.handles.color ? 1 : 0) +
    1 +
    (decoded.handles.ltype ? 1 : 0) +
    (decoded.handles.material ? 1 : 0) +
    (decoded.handles.plotstyle ? 1 : 0) +
    decoded.handles.visualStyles.length;
  if (slots.length !== counted) {
    return { handle, complaint: `${hex}: the slot list wants ${slots.length} handles, the walk read ${counted}`, decoded };
  }

  const w = new DwgBitWriter();
  writeDwgEntityHandles(w, decoded.shape, decoded.handles, r2010Plus);
  const length = decoded.end - decoded.handleStart;
  if (w.position !== length) {
    return { handle, complaint: `${hex}: wrote ${w.position} bits where the reference application wrote ${length}`, decoded };
  }
  const want = bitsOf(data, decoded.handleStart, length);
  const got = bitsOf(w.bytes(), 0, w.position);
  const at = firstDifference(want, got);
  if (at !== -1) {
    return {
      handle,
      complaint:
        `${hex}: first differs at bit ${at} — the reference application ` +
        `${want.slice(at, at + 24)}, this writer ${got.slice(at, at + 24)}`,
      decoded,
    };
  }
  if (whole) {
    const leftover = decoded.objectEnd - decoded.end;
    if (leftover < 0 || leftover >= 8) {
      return { handle, complaint: `${hex}: ${leftover} bits of the handle stream were never read`, decoded };
    }
  }
  return { handle, complaint: null, decoded };
}

interface Blob {
  handle: number;
  at: number;
  length: number;
}

/**
 * Every walk the real-file describes performed, for the census to count.
 *
 * ⚠⚠ **Filled while the tests RUN, so nothing may read it in a `describe` body.**
 * Vitest evaluates every describe before it runs any `it`, so a census computed
 * at collection time sees an EMPTY array. **Measured, on this file's first
 * draft**: three census expectations and the group-330 oracle all reported zero
 * objects. They failed loudly because their counts were written from a probe
 * first — *a census whose expectations are read off its own output would have
 * gone green over nothing*. Every consumer below reads this inside an `it`.
 */
const ALL_DECODES: Decoded[] = [];

/**
 * One real-file corpus, held to the whole standard.
 *
 * ⚠ `whole` says whether this entity type's handle stream IS the common set.
 * Measured per type over three drawings: BLOCK, ENDBLK, SEQEND, VERTEX_2D, ARC,
 * CIRCLE, LINE, POINT, SOLID, ELLIPSE, SPLINE, RAY and LWPOLYLINE add nothing;
 * ATTRIB, ATTDEF, INSERT, POLYLINE_2D, DIMENSION, VIEWPORT, MTEXT, LEADER and
 * some HATCHes do. **Passing `whole: true` where it is false fails**, which is
 * the point — the flag is an assertion, not a switch to quieten one.
 */
function realFileCorpus(
  title: string,
  extract: string,
  fixtureOf: () => { file?: string; name?: string; version: string; objects: string },
  blobsOf: () => readonly Blob[],
  count: number,
  whole: boolean,
): Decoded[] {
  const decoded: Decoded[] = [];
  // ⚠ The extract is read INSIDE the suite, which `describePrivate` never runs when it is absent.
  describePrivate(title, [extractPath(extract)], () => {
    const fixture = fixtureOf();
    const blobs = blobsOf();
    const OBJECTS = bytesOf(fixture.objects);
    const R2010 = dwgIsR2010Plus(fixture.version);
    const R2013 = dwgIsR2013Plus(fixture.version);
    it("⚠ vacuity — the fixture is the drawing it claims to be, and it is not empty", () => {
      expect(blobs).toHaveLength(count);
      expect(R2010).toBe(true);
    });
    it("⛔⛔⛔ every one produces the IDENTICAL bits the reference application wrote", () => {
      const outcomes = blobs.map((blob) =>
        reencode(OBJECTS.subarray(blob.at, blob.at + blob.length), blob.handle, R2010, R2013, whole),
      );
      for (const o of outcomes) {
        if (o.decoded) {
          decoded.push(o.decoded);
          ALL_DECODES.push(o.decoded);
        }
      }
      const wrong = outcomes.filter((o) => o.complaint !== null);
      expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
      expect(wrong).toHaveLength(0);
      expect(outcomes).toHaveLength(count);
    });
  });
  return decoded;
}

const LINES = lineFixture as unknown as {
  file: string;
  version: string;
  objects: string;
  lines: Blob[];
};
const ARCS = arcFixture as unknown as { file: string; version: string; objects: string; arcs: Blob[] };
const SIMPLE = simpleFixture as unknown as {
  file: string;
  version: string;
  objects: string;
  entities: (Blob & { kind: string; groups: Record<string, string> })[];
};
const SPLINES = splineFixture as unknown as {
  file: string;
  version: string;
  objects: string;
  splines: Blob[];
};
const POLYLINES = polylineFixture as unknown as {
  file: string;
  version: string;
  objects: string;
  polylines: Blob[];
};
const R2010F = r2010Fixture as unknown as {
  file: string;
  version: string;
  objects: string;
  lines: Blob[];
  attributeObjects: string;
  attributes: (Blob & { type: number })[];
};

const lineDecodes = realFileCorpus(
  "⛔⛔⛔ every LINE in `basement.dwg` (AC1032), handle stream re-encoded bit for bit",
  "dwg-lines-real.json",
  () => LINES,
  () => LINES.lines,
  2290,
  true,
);
realFileCorpus(
  "⛔⛔ every ARC in `basement.dwg` (AC1032), handle stream re-encoded bit for bit",
  "dwg-arcs-real.json",
  () => ARCS,
  () => ARCS.arcs,
  438,
  true,
);
const simpleDecodes = realFileCorpus(
  "⛔⛔ every POINT, CIRCLE, RAY, ELLIPSE and SOLID in `basement.dwg`, re-encoded",
  "dwg-simple-real.json",
  () => SIMPLE,
  () => SIMPLE.entities,
  295,
  true,
);
realFileCorpus(
  "⛔⛔ every LWPOLYLINE in `basement.dwg` (AC1032), re-encoded",
  "dwg-polylines-real.json",
  () => POLYLINES,
  () => POLYLINES.polylines,
  617,
  true,
);
realFileCorpus(
  "⛔⛔ every SPLINE in the `basement.dwg` sample, re-encoded",
  "dwg-splines-real.json",
  () => SPLINES,
  () => SPLINES.splines,
  96,
  true,
);
/**
 * ⚠⚠ **THE SECOND GENERATION, AND IT IS NOT DECORATION.** `6200-004 GUEST
 * ROOM.dwg` is AC1024, where §20.4.1's *"Has DS binary data"* bit is absent — one
 * bit in the DATA stream, which moves nothing in the handle stream and moves
 * every flag this file depends on to read it. `dwgEntityWriter.test.ts` measured
 * the same gate confusion at 2,752 objects one way and 40 the other.
 */
realFileCorpus(
  "⛔⛔ every LINE in `6200-004 GUEST ROOM.dwg` (AC1024), re-encoded",
  "dwg-r2010-real.json",
  () => R2010F,
  () => R2010F.lines,
  40,
  true,
);
/**
 * ⚠ ATTRIB and ATTDEF carry a text-style handle after the common set, so the
 * claim here is the common PREFIX only — `whole` is false and says so.
 */
realFileCorpus(
  "⛔ every ATTRIB and ATTDEF in `6200-004 GUEST ROOM.dwg` (AC1024) — common prefix",
  "dwg-r2010-real.json",
  () => ({ version: R2010F.version, objects: R2010F.attributeObjects }),
  () => R2010F.attributes,
  353,
  false,
);

/**
 * ⚠⚠ **A CORPUS NOBODY CHOSE FOR ITS TYPE.** Every other describe above is a
 * list of one entity type, picked by a fixture generator that went looking for
 * it. `dwg-string-stream-real.json` holds 349 objects chosen by their STRING
 * behaviour across three drawings — so whatever entity types are in it are there
 * by accident, which is the only way this file meets a type nobody anticipated.
 */
describePrivate("⛔⛔ every entity among 349 objects chosen for something else entirely", PRIVATE, () => {
  const F = streamFixture as unknown as {
    files: {
      name: string;
      version: string;
      objects: string;
      index: { handle: number; at: number; length: number; type: number }[];
    }[];
  };
  /**
   * §20.3's fixed ENTITY codes. ⚠ `0x2a` is DICTIONARY — an OBJECT, whose
   * common data has no entmode and no colour, so walking it as an entity would
   * read a handle stream out of the wrong flags. It is excluded by hand because
   * it sits in the middle of the entity range and nothing about the number says
   * so.
   */
  const ENTITY_TYPES = new Set<number>([
    ...Array.from({ length: 0x29 }, (_, i) => i + 1).filter((t) => t !== 0x09),
    0x2b,
    0x2c,
    0x2d,
    0x2e,
    0x2f,
    0x4d,
    0x4e,
  ]);
  ENTITY_TYPES.delete(0x2a);

  const found = F.files.flatMap((file) => {
    const OBJECTS = bytesOf(file.objects);
    return file.index
      .filter((row) => ENTITY_TYPES.has(row.type))
      .map((row) => ({
        file: file.name,
        version: file.version,
        row,
        data: OBJECTS.subarray(row.at, row.at + row.length),
      }));
  });

  it("⚠ vacuity — the sample really does contain entities, of more than one type", () => {
    expect(found.length).toBeGreaterThan(20);
    expect(new Set(found.map((f) => f.row.type)).size).toBeGreaterThan(3);
    expect(new Set(found.map((f) => f.file)).size).toBe(3);
  });

  it("⛔⛔ each one's common handle set produces the IDENTICAL bits", () => {
    const outcomes = found.map((f) =>
      reencode(f.data, f.row.handle, dwgIsR2010Plus(f.version), dwgIsR2013Plus(f.version), false),
    );
    for (const o of outcomes) if (o.decoded) ALL_DECODES.push(o.decoded);
    const wrong = outcomes.filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(outcomes).toHaveLength(21);
  });
});

/**
 * ⛔⛔⛔ **THE ONE ORACLE THAT IS NOT MINE AND IS NOT `dwg.ts`'s.**
 *
 * Everything above compares my walk to my writer, anchored to a reader that was
 * written from the same specification. §2.13's offset arithmetic is the place
 * where both could be wrong in the same direction and nothing would show —
 * measured on `basement.dwg`, running the two offset codes BACKWARDS still lands
 * on an object that exists in the object map in 2,385 of 3,406 cases, so "it
 * resolved to something real" is not evidence.
 *
 * ▶ `dwg-simple-real.json` carries each entity's DXF twin groups, and **group
 * 330 is the owner handle as the reference application itself exported it**.
 * So: resolve the DWG's relative reference, and compare against a number that
 * came out of a different
 * file in a different format.
 *
 * ⚠⚠ **TWO OF THE 295 ARE EXCLUDED, AND THE REASON IS THE FINDING.** Group 330
 * is ALSO the group every `{ACAD_REACTORS` entry uses, and the fixture stores
 * the twin's groups as a flat map that keeps the FIRST occurrence. One CIRCLE
 * (`60665ab`) has two reactors, so its stored `330` is a REACTOR and not the
 * owner — the resolution is right and the oracle is wrong. **A flattened group
 * map cannot distinguish an owner from a reactor**, and any future use of group
 * 330 as an owner oracle inherits that.
 */
describePrivate("⛔⛔⛔ the offset arithmetic, against the reference application's own DXF export of group 330", PRIVATE, () => {
  /** ⚠ A function, not a constant — see `ALL_DECODES`'s note on collection time. */
  const withOwner = () =>
    SIMPLE.entities
      .map((e, i) => ({ e, d: simpleDecodes[i]! }))
      .filter(({ d }) => d !== undefined && d.handles.owner !== null);

  it("⚠ vacuity — the decodes are there and most of them carry a stored owner", () => {
    expect(simpleDecodes).toHaveLength(295);
    expect(withOwner()).toHaveLength(293);
  });

  it("⛔⛔⛔ 292 of 293 resolve to the owner handle the DXF twin printed", () => {
    const disagree = withOwner()
      .filter(({ e, d }) => dwgResolveHandle(d.handles.owner!, d.self) !== parseInt(e.groups["330"]!, 16))
      .map(({ e, d }) => ({
        handle: e.handle.toString(16),
        reactors: d.shape.reactors,
        code: d.handles.owner!.code,
        resolved: dwgResolveHandle(d.handles.owner!, d.self).toString(16),
        twin: e.groups["330"],
      }));
    // ⚠ The single disagreement is the reactor case above, named rather than
    // filtered out, so the day a SECOND one appears this test says so.
    expect(disagree).toEqual([
      { handle: "60665ab", reactors: 2, code: DWG_REF_MINUS_OFFSET, resolved: "6066590", twin: "60665AE" },
    ]);
  });

  /**
   * ⚠⚠ **Mutation-proof by construction: the wrong direction is asserted to be
   * wrong.** Without this, `dwgResolveHandle` could subtract for both codes and
   * the 292 above would still pass for every reference whose offset happens to
   * be symmetric — and 16 of these are code `0xC` with the entity one below its
   * owner, where `+1` and `−1` are a byte apart and both plausible.
   */
  it("⚠⚠ reversing the two offset codes DISAGREES with the twin", () => {
    const reversed = (ref: DwgHandleRef, self: number) =>
      ref.code === DWG_REF_PLUS_OFFSET
        ? self - ref.value
        : ref.code === DWG_REF_MINUS_OFFSET
          ? self + ref.value
          : dwgResolveHandle(ref, self);
    const stillRight = withOwner().filter(
      ({ e, d }) =>
        dwgHandleIsRelative(d.handles.owner!.code) &&
        reversed(d.handles.owner!, d.self) === parseInt(e.groups["330"]!, 16),
    );
    expect(stillRight).toHaveLength(0);
  });

  /**
   * ⚠ The two entities with no stored owner are not owner-less: `entmode` 2
   * means model space, and the twin prints the model space block header's handle
   * — `0x1F` in this drawing. **The handle is implied, not absent**, which is
   * why a writer must never "add the owner back" for these: doing so would emit
   * a handle the reader does not expect and displace the layer.
   */
  it("⚠ the two entities with entmode 2 name the model space block header in the twin", () => {
    const spaceOwned = SIMPLE.entities
      .map((e, i) => ({ e, d: simpleDecodes[i]! }))
      .filter(({ d }) => d !== undefined && d.handles.owner === null);
    expect(spaceOwned.map(({ e, d }) => [d.shape.entmode, e.groups["330"]])).toEqual([
      [2, "1F"],
      [2, "1F"],
    ]);
  });
});

/**
 * ⚠⚠ **A CENSUS OF WHAT THE REAL FILES ACTUALLY EXERCISE.** Without it, "4,150
 * handle streams re-encode" is a number and not a claim: a corpus in which every
 * entity carried the same flags would produce the same headline and test one
 * path. These counts were measured on 2026-09-18 and are here so that a corpus
 * change which QUIETLY narrows the coverage fails a test rather than shrinking a
 * headline nobody re-reads.
 */
describePrivate("⚠⚠ the census — which slots and which reference codes the corpus reaches", PRIVATE, () => {
  it("⚠ vacuity — every real-file describe above contributed its decodes", () => {
    expect(ALL_DECODES).toHaveLength(4150);
    expect(lineDecodes).toHaveLength(2290);
    expect(simpleDecodes).toHaveLength(295);
  });

  /**
   * ⛔⛔ **THE HEADLINE'S OWN BLIND SPOT, AS A TEST.** Four of the eleven slots
   * are never filled, so a defect confined to them moves no bit of any object
   * above. This asserts the emptiness rather than describing it, because the day
   * a fixture DOES carry a plot style the hand-built cases stop being the only
   * evidence — and nobody would notice from a passing suite.
   */
  it("⛔⛔ four of the eleven slots are EMPTY in all 4,150 real objects here", () => {
    const filled = {
      colorBook: ALL_DECODES.filter((d) => d.handles.color !== null).length,
      material: ALL_DECODES.filter((d) => d.handles.material !== null).length,
      plotstyle: ALL_DECODES.filter((d) => d.handles.plotstyle !== null).length,
      visualStyles: ALL_DECODES.filter((d) => d.handles.visualStyles.length > 0).length,
    };
    expect(filled).toEqual({ colorBook: 0, material: 0, plotstyle: 0, visualStyles: 0 });
  });

  it("⚠ and the seven that are filled, with how many instances each has", () => {
    const filled = {
      owner: ALL_DECODES.filter((d) => d.handles.owner !== null).length,
      spaceOwned: ALL_DECODES.filter((d) => d.handles.owner === null).length,
      reactors: ALL_DECODES.reduce((n, d) => n + d.handles.reactors.length, 0),
      xdictionary: ALL_DECODES.filter((d) => d.handles.xdictionary !== null).length,
      layer: ALL_DECODES.length,
      ltype: ALL_DECODES.filter((d) => d.handles.ltype !== null).length,
    };
    expect(filled).toEqual({
      owner: 3903,
      spaceOwned: 247,
      reactors: 69,
      xdictionary: 354,
      layer: 4150,
      ltype: 50,
    });
  });

  /**
   * ⚠⚠ **THE LAYER IS NEVER SPELLED RELATIVELY AND THE OWNER USUALLY IS.** That
   * asymmetry is the reason `dwgHandleRefTo` has an `allowRelative` argument
   * rather than a rule.
   */
  it("⚠⚠ the codes each slot is spelled with — four slots, four different answers", () => {
    const codes = (pick: (d: Decoded) => DwgHandleRef[]) => {
      const seen: Record<string, number> = {};
      for (const d of ALL_DECODES) for (const ref of pick(d)) seen[ref.code] = (seen[ref.code] ?? 0) + 1;
      return seen;
    };
    expect(codes((d) => [d.handles.layer])).toEqual({ [DWG_REF_HARD_POINTER]: 4150 });
    expect(codes((d) => (d.handles.xdictionary ? [d.handles.xdictionary] : []))).toEqual({
      [DWG_REF_HARD_OWNER]: 354,
    });
    expect(codes((d) => [...d.handles.reactors])).toEqual({ [DWG_REF_SOFT_POINTER]: 69 });
    expect(codes((d) => (d.handles.ltype ? [d.handles.ltype] : []))).toEqual({
      [DWG_REF_HARD_POINTER]: 50,
    });
    expect(codes((d) => (d.handles.owner ? [d.handles.owner] : []))).toEqual({
      [DWG_REF_SOFT_POINTER]: 1352,
      [DWG_REF_MINUS_ONE]: 5,
      [DWG_REF_PLUS_OFFSET]: 3,
      [DWG_REF_MINUS_OFFSET]: 2543,
    });
  });

  /**
   * ⚠⚠ **`0x6` — *"reference handle + 1"* — IS NEVER USED, in any slot, in any
   * of the three drawings.** Its mirror `0x8` is, five times here and 236 times
   * over the whole corpus. So the `+1` arm of {@link dwgResolveHandle} and of
   * `dwgHandleRefTo` rests on §2.13's table and on the hand-built cases below,
   * and on nothing the reference application has written. **Recorded rather
   * than asserted away**:
   * an unused code is not a wrong one, but it is not a verified one either.
   */
  it("⚠⚠ code 0x6 appears NOWHERE in the corpus — only its mirror 0x8 does", () => {
    const every = ALL_DECODES.flatMap((d) => [
      ...(d.handles.owner ? [d.handles.owner] : []),
      ...d.handles.reactors,
      ...(d.handles.xdictionary ? [d.handles.xdictionary] : []),
      d.handles.layer,
      ...(d.handles.ltype ? [d.handles.ltype] : []),
    ]);
    expect(every.filter((r) => r.code === DWG_REF_PLUS_ONE)).toHaveLength(0);
    expect(every.filter((r) => r.code === DWG_REF_MINUS_ONE)).toHaveLength(5);
  });

  /**
   * ⛔⛔ **THE REFERENCE APPLICATION DOES NOT PICK THE SHORTEST SPELLING
   * EVERYWHERE, AND THIS IS THE MEASUREMENT THAT SAYS SO.**
   *
   * For the OWNER it does, ties included: all 3,903 owner references in this
   * corpus are reproduced exactly by `dwgHandleRefTo`'s shortest rule, and over
   * the three whole drawings all 24,515 take the fewest bytes any legal form
   * could. **For the LAYER it does not.** Applying the same rule to the layer
   * slot picks a relative form for 21 of these 295 entities — 9 where it is
   * strictly shorter and 12 where it ties — and the reference application wrote
   * every one of them absolutely. Over the three drawings, 2,526 of 27,587
   * absolutely-spelled
   * references would have been strictly shorter relative.
   *
   * ▶ **That is why `dwgHandleRefTo` takes `allowRelative` rather than applying
   * a rule.** A writer that shortened every slot would produce a legal file that
   * resembles no real one, and nothing in a round trip would say so.
   */
  it("⛔⛔ 21 layer references would be spelled RELATIVE by the shortest rule; the reference application wrote 0 that way", () => {
    const wouldShorten = simpleDecodes.filter((d) =>
      dwgHandleIsRelative(dwgHandleRefTo(d.handles.layer.value, d.self, DWG_REF_HARD_POINTER, true).code),
    );
    expect(wouldShorten).toHaveLength(21);
    // ⚠ Strictly shorter, not merely tying — the two halves of the 21, so a
    // change to the tie-break moves a number that is written down.
    const strictly = wouldShorten.filter((d) => {
      const chosen = dwgHandleRefTo(d.handles.layer.value, d.self, DWG_REF_HARD_POINTER, true);
      return chosen.code === DWG_REF_PLUS_ONE || chosen.code === DWG_REF_MINUS_ONE
        ? true
        : chosen.value < d.handles.layer.value;
    });
    expect(strictly.length).toBeLessThan(wouldShorten.length);
    expect(simpleDecodes.filter((d) => dwgHandleIsRelative(d.handles.layer.code))).toHaveLength(0);
  });

  /**
   * ⚠⚠ **The pad is ONES, and `writeDwgObject` writes zeros.** Measured here on
   * 295 objects and, by a scratch probe, on 22,928 across three whole drawings —
   * 22,323 of which have a pad at least one bit wide, every one of them all
   * ones. Nothing reads the pad, so both are legal and a run built by
   * `dwgEntityHandleRun` is correct; it is simply not the same BYTES the
   * reference application wrote. Pinned so the next person comparing a whole
   * assembled object against
   * a real one knows where the last byte's difference comes from.
   */
  it("⚠⚠ the reference application pads the object's last byte with ONE bits, on all 295", () => {
    const OBJECTS = bytesOf(SIMPLE.objects);
    const kinds = { allOnes: 0, allZeros: 0, mixed: 0, empty: 0 };
    SIMPLE.entities.forEach((e, i) => {
      const d = simpleDecodes[i]!;
      const data = OBJECTS.subarray(e.at, e.at + e.length);
      const width = d.objectEnd - d.end;
      if (width === 0) {
        kinds.empty++;
        return;
      }
      const pad = bitsOf(data, d.end, width);
      if (!/0/.test(pad)) kinds.allOnes++;
      else if (!/1/.test(pad)) kinds.allZeros++;
      else kinds.mixed++;
    });
    expect(kinds).toEqual({ allOnes: 295, allZeros: 0, mixed: 0, empty: 0 });
  });
});

/**
 * ⚠⚠ **HAND-BUILT, AND WEAKER THAN EVERYTHING ABOVE — SAID PLAINLY.**
 *
 * These are the four slots no real object in the corpus fills, plus the refusals
 * and the two arithmetic helpers. Every expectation here is a bit pattern I
 * wrote out from §20.4.2's ordering, so what they check is that this file agrees
 * with my reading of a document. **No drawing in the corpus can close them**,
 * and nothing short of a DWG with a per-entity plot style, material or visual
 * style will.
 */
describe("⚠⚠ the four slots no real object here fills — hand-built from the specification", () => {
  const bare: DwgHandleShape = {
    entmode: 2,
    reactors: 0,
    xdicMissing: true,
    colorBook: false,
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    visualStyles: [false, false, false],
  };
  const empty: DwgWriteEntityHandles = {
    owner: null,
    reactors: [],
    xdictionary: null,
    color: null,
    layer: { code: DWG_REF_HARD_POINTER, value: 0x2a },
    ltype: null,
    material: null,
    plotstyle: null,
    visualStyles: [],
  };
  /** `0101 0001 00101010` — code 5, one byte, 0x2A. The layer alone. */
  const LAYER_BITS = clean("0101 0001 00101010");

  it("the simplest legal stream is a layer and nothing else", () => {
    expect(written((w) => writeDwgEntityHandles(w, bare, empty, true))).toBe(LAYER_BITS);
  });

  it("⚠ the COLOUR BOOK handle goes BEFORE the layer, not after", () => {
    const bits = written((w) =>
      writeDwgEntityHandles(
        w,
        { ...bare, colorBook: true },
        { ...empty, color: { code: DWG_REF_HARD_POINTER, value: 0x77 } },
        true,
      ),
    );
    expect(bits).toBe(clean("0101 0001 01110111") + LAYER_BITS);
  });

  it("⚠ the LINETYPE, MATERIAL and PLOT STYLE follow the layer, in that order", () => {
    const bits = written((w) =>
      writeDwgEntityHandles(
        w,
        { ...bare, ltypeFlags: 3, materialFlags: 3, plotstyleFlags: 3 },
        {
          ...empty,
          ltype: { code: DWG_REF_HARD_POINTER, value: 0x11 },
          material: { code: DWG_REF_HARD_POINTER, value: 0x22 },
          plotstyle: { code: DWG_REF_HARD_POINTER, value: 0x33 },
        },
        true,
      ),
    );
    expect(bits).toBe(
      LAYER_BITS + clean("0101 0001 00010001") + clean("0101 0001 00100010") + clean("0101 0001 00110011"),
    );
  });

  /**
   * ⚠⚠ **The three visual-style bits are positional and INDEPENDENT.** Setting
   * the second alone must write one handle, and a writer that looped over the
   * handles it was given rather than over the FLAGS would be right for
   * `[true,true,true]` and wrong for every other combination — which is a shape
   * three all-on cases could never distinguish.
   */
  it("⚠⚠ the visual styles are written one per SET FLAG, in flag order", () => {
    const style = (n: number): DwgHandleRef => ({ code: DWG_REF_HARD_POINTER, value: n });
    const bits = written((w) =>
      writeDwgEntityHandles(
        w,
        { ...bare, visualStyles: [false, true, true] },
        { ...empty, visualStyles: [style(0xa1), style(0xa2)] },
        true,
      ),
    );
    expect(bits).toBe(LAYER_BITS + clean("0101 0001 10100001") + clean("0101 0001 10100010"));
  });

  /**
   * ⛔⛔ **A SURVIVING MUTANT PUT THIS TEST HERE.** Moving the visual styles
   * ahead of the plotstyle survived the whole file on 2026-09-18: the plotstyle
   * case above sets no visual style and the visual-style case above sets no
   * plotstyle, so **neither could see the boundary between them** and the two
   * together looked like coverage. *Two cases that each fill one of a pair of
   * adjacent slots test the pair's order not at all.*
   */
  it("⛔⛔ the plotstyle precedes the visual styles — the two adjacent slots, together", () => {
    const bits = written((w) =>
      writeDwgEntityHandles(
        w,
        { ...bare, plotstyleFlags: 3, visualStyles: [true, false, false] },
        {
          ...empty,
          plotstyle: { code: DWG_REF_HARD_POINTER, value: 0x33 },
          visualStyles: [{ code: DWG_REF_HARD_POINTER, value: 0xa1 }],
        },
        true,
      ),
    );
    expect(bits).toBe(LAYER_BITS + clean("0101 0001 00110011") + clean("0101 0001 10100001"));
  });

  /**
   * ⚠⚠ **EVERY HANDLE STREAM IS A WHOLE NUMBER OF BYTES, AND THAT IS WHY THE
   * OBJECT'S PAD IS NEVER THIS FILE'S DOING.**
   *
   * §2.13's reference is four bits of code, four of length and then whole bytes
   * — eight bits plus a multiple of eight — so a run of any number of them is
   * byte-aligned no matter what the shape is. The pad `writeDwgObject` adds
   * exists because the handle stream STARTS mid-byte, after the string stream's
   * one-bit flag, not because it ends mid-byte.
   *
   * ⛔ **This is here because a mutant that makes `dwgEntityHandleRun` call
   * `align()` cannot be killed** — it is an EQUIVALENT mutant, a no-op on every
   * input. Pinning the invariant is the honest response: the day a slot carries
   * something that is not an `H`, this fails and the equivalence stops holding.
   */
  itPrivate("⚠⚠ a handle stream is always a whole number of bytes, on all 4,150 real ones", PRIVATE, () => {
    const odd = ALL_DECODES.filter((d) => (d.end - d.handleStart) % 8 !== 0);
    expect(ALL_DECODES).toHaveLength(4150);
    expect(odd).toHaveLength(0);
  });

  /**
   * ⚠ The same invariant on a run built by hand with EVERY slot filled — split from the
   * test above on 2026-10-10 so that it still runs where the real corpus is absent.
   */
  it("⚠⚠ a handle stream is a whole number of bytes with every slot filled, hand-built", () => {
    const everything: DwgHandleShape = {
      entmode: 0,
      reactors: 3,
      xdicMissing: false,
      colorBook: true,
      ltypeFlags: 3,
      plotstyleFlags: 3,
      materialFlags: 3,
      visualStyles: [true, true, true],
    };
    const ref = (v: number): DwgHandleRef => ({ code: DWG_REF_HARD_POINTER, value: v });
    const run = dwgEntityHandleRun(
      everything,
      {
        owner: ref(1),
        reactors: [ref(2), ref(3), ref(0x10000)],
        xdictionary: ref(4),
        color: ref(5),
        layer: ref(6),
        ltype: ref(7),
        material: ref(8),
        plotstyle: ref(9),
        visualStyles: [ref(10), ref(11), ref(12)],
      },
      true,
      [{ code: DWG_REF_MINUS_ONE, value: 0 }],
    );
    expect(run.bits % 8).toBe(0);
    expect(dwgEntityHandleCount(everything, true)).toBe(13);
  });

  it("⚠ R2010+ gates the material and the visual styles, exactly as the reader does", () => {
    const shape = { ...bare, materialFlags: 3, visualStyles: [true, true, true] as const };
    const handles = { ...empty, material: null, visualStyles: [] };
    expect(written((w) => writeDwgEntityHandles(w, shape, handles, false))).toBe(LAYER_BITS);
    expect(dwgEntityHandleCount(shape, false)).toBe(1);
    expect(dwgEntityHandleCount(shape, true)).toBe(5);
  });

  it("⚠ the owner leads and the reactors follow it, before the extension dictionary", () => {
    const bits = written((w) =>
      writeDwgEntityHandles(
        w,
        { ...bare, entmode: 0, reactors: 2, xdicMissing: false },
        {
          ...empty,
          owner: { code: DWG_REF_SOFT_POINTER, value: 0x1f },
          reactors: [
            { code: DWG_REF_SOFT_POINTER, value: 0x40 },
            { code: DWG_REF_SOFT_POINTER, value: 0x41 },
          ],
          xdictionary: { code: DWG_REF_HARD_OWNER, value: 0x50 },
        },
        true,
      ),
    );
    expect(bits).toBe(
      clean("0100 0001 00011111") +
        clean("0100 0001 01000000") +
        clean("0100 0001 01000001") +
        clean("0011 0001 01010000") +
        LAYER_BITS,
    );
  });

  it("⚠ the slot list is the order, and it is the list the writer follows", () => {
    expect(
      dwgEntityHandleSlots(
        { ...bare, entmode: 0, reactors: 1, xdicMissing: false, colorBook: true, ltypeFlags: 3, materialFlags: 3, plotstyleFlags: 3, visualStyles: [true, false, true] },
        true,
      ),
    ).toEqual([
      "owner",
      "reactor 0",
      "xdictionary",
      "color",
      "layer",
      "ltype",
      "material",
      "plotstyle",
      "visual style 0",
      "visual style 2",
    ]);
  });
});

/**
 * ⛔ **The refusals.** A refusal writes no bits at all, so none of the
 * re-encoding oracles above can see one being deleted — every real object takes
 * the path that does not throw. These are the only evidence that the guards
 * exist.
 */
describe("⛔ what this writer refuses, rather than writing something plausible", () => {
  const shape: DwgHandleShape = {
    entmode: 0,
    reactors: 1,
    xdicMissing: false,
    colorBook: false,
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    visualStyles: [false, false, false],
  };
  const ok: DwgWriteEntityHandles = {
    owner: { code: DWG_REF_SOFT_POINTER, value: 0x1f },
    reactors: [{ code: DWG_REF_SOFT_POINTER, value: 0x40 }],
    xdictionary: { code: DWG_REF_HARD_OWNER, value: 0x50 },
    color: null,
    layer: { code: DWG_REF_HARD_POINTER, value: 0x2a },
    ltype: null,
    material: null,
    plotstyle: null,
    visualStyles: [],
  };
  const write = (s: DwgHandleShape, h: DwgWriteEntityHandles, r2010 = true) =>
    writeDwgEntityHandles(new DwgBitWriter(), s, h, r2010);

  it("⚠ the control — this shape and these handles DO write", () => {
    expect(() => write(shape, ok)).not.toThrow();
  });

  it("⛔⛔ an entmode-0 entity with no owner is refused, not quietly shortened", () => {
    expect(() => write(shape, { ...ok, owner: null })).toThrow(/owner/);
  });

  it("⛔ an owner supplied for a space-owned entity is refused", () => {
    expect(() => write({ ...shape, entmode: 2 }, ok)).toThrow(/owner/);
  });

  it("⛔ a reactor count that disagrees with the data stream is refused", () => {
    expect(() => write(shape, { ...ok, reactors: [] })).toThrow(/reactors/);
    expect(() => write(shape, { ...ok, reactors: [...ok.reactors, ...ok.reactors] })).toThrow(/reactors/);
  });

  it("⛔ an extension dictionary that the xdic flag says is absent is refused", () => {
    expect(() => write({ ...shape, xdicMissing: true }, ok)).toThrow(/dictionary/);
    expect(() => write(shape, { ...ok, xdictionary: null })).toThrow(/dictionary/);
  });

  it("⛔ a colour book, linetype, material or plot style out of step with its flag is refused", () => {
    const one = { code: DWG_REF_HARD_POINTER, value: 1 };
    expect(() => write(shape, { ...ok, color: one })).toThrow(/color book/);
    expect(() => write(shape, { ...ok, ltype: one })).toThrow(/linetype/);
    expect(() => write(shape, { ...ok, plotstyle: one })).toThrow(/plot style/);
    expect(() => write({ ...shape, ltypeFlags: 3 }, ok)).toThrow(/linetype/);
  });

  /**
   * ⚠⚠ A material handed to a pre-R2010 writer would be written by no branch.
   * The flag alone does not decide it — the version does too — so the guard has
   * to ask the same compound question the writer asks.
   */
  it("⛔⛔ a material supplied for a pre-R2010 file is refused, not silently dropped", () => {
    const withMaterial = { ...ok, material: { code: DWG_REF_HARD_POINTER, value: 7 } };
    expect(() => write({ ...shape, materialFlags: 3 }, withMaterial, false)).toThrow(/material/);
    expect(() => write({ ...shape, materialFlags: 3 }, withMaterial, true)).not.toThrow();
  });

  it("⛔ visual styles supplied for a pre-R2010 file are refused", () => {
    const style = { code: DWG_REF_HARD_POINTER, value: 9 };
    const s = { ...shape, visualStyles: [true, false, false] as const };
    expect(() => write(s, { ...ok, visualStyles: [style] }, false)).toThrow(/visual style/);
    expect(() => write(s, { ...ok, visualStyles: [style] }, true)).not.toThrow();
  });

  it("⛔⛔ codes 0x6 and 0x8 carry no bytes, so a value with one is refused", () => {
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: DWG_REF_PLUS_ONE, value: 3 })).toThrow(
      /carries no bytes/,
    );
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: DWG_REF_MINUS_ONE, value: 3 })).toThrow(
      /carries no bytes/,
    );
    expect(written((w) => writeDwgHandleRef(w, { code: DWG_REF_MINUS_ONE, value: 0 }))).toBe(
      clean("1000 0000"),
    );
  });

  it("⛔ code 0 is an object's OWN handle and is refused in a reference slot", () => {
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: 0, value: 5 })).toThrow(/own handle/);
  });

  it("⛔ a code outside four bits, and a negative or fractional value, are refused", () => {
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: 16, value: 1 })).toThrow(/four bits/);
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: -1, value: 1 })).toThrow(/four bits/);
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: 5, value: -1 })).toThrow(/non-negative/);
    expect(() => writeDwgHandleRef(new DwgBitWriter(), { code: 5, value: 1.5 })).toThrow(/non-negative/);
  });
});

/** §2.13's arithmetic, both directions, on values chosen to separate them. */
describe("⚠ dwgResolveHandle and dwgHandleRefTo — the two halves of the offset split", () => {
  it("each code resolves the way the specification's table says", () => {
    expect(dwgResolveHandle({ code: DWG_REF_PLUS_ONE, value: 0 }, 100)).toBe(101);
    expect(dwgResolveHandle({ code: DWG_REF_MINUS_ONE, value: 0 }, 100)).toBe(99);
    expect(dwgResolveHandle({ code: DWG_REF_PLUS_OFFSET, value: 7 }, 100)).toBe(107);
    expect(dwgResolveHandle({ code: DWG_REF_MINUS_OFFSET, value: 7 }, 100)).toBe(93);
    expect(dwgResolveHandle({ code: DWG_REF_HARD_POINTER, value: 7 }, 100)).toBe(7);
    expect(dwgResolveHandle({ code: DWG_REF_SOFT_POINTER, value: 7 }, 100)).toBe(7);
  });

  it("⚠ which codes are relative — the absolute ones ignore the reference entirely", () => {
    expect([2, 3, 4, 5].map(dwgHandleIsRelative)).toEqual([false, false, false, false]);
    expect([6, 8, 0xa, 0xc].map(dwgHandleIsRelative)).toEqual([true, true, true, true]);
  });

  /**
   * ⛔⛔ **The default is ABSOLUTE, and that is the whole safety of it.** The
   * offset codes have no room for the ownership kind, so shortening a hard-owner
   * reference to `0xC` would silently turn it into whatever the reader assumes.
   */
  it("⛔⛔ without allowRelative it NEVER shortens, however close the target is", () => {
    expect(dwgHandleRefTo(101, 100, DWG_REF_HARD_OWNER)).toEqual({
      code: DWG_REF_HARD_OWNER,
      value: 101,
    });
    expect(dwgHandleRefTo(0x1000000, 0x1000001, DWG_REF_SOFT_POINTER)).toEqual({
      code: DWG_REF_SOFT_POINTER,
      value: 0x1000000,
    });
  });

  it("⚠ with allowRelative it takes the fewest bytes, and the ±1 forms cost none", () => {
    expect(dwgHandleRefTo(101, 100, DWG_REF_SOFT_POINTER, true)).toEqual({
      code: DWG_REF_PLUS_ONE,
      value: 0,
    });
    expect(dwgHandleRefTo(99, 100, DWG_REF_SOFT_POINTER, true)).toEqual({
      code: DWG_REF_MINUS_ONE,
      value: 0,
    });
    expect(dwgHandleRefTo(0x10203, 0x10200, DWG_REF_SOFT_POINTER, true)).toEqual({
      code: DWG_REF_PLUS_OFFSET,
      value: 3,
    });
    expect(dwgHandleRefTo(0x101fd, 0x10200, DWG_REF_SOFT_POINTER, true)).toEqual({
      code: DWG_REF_MINUS_OFFSET,
      value: 3,
    });
  });

  /**
   * ⚠ A SMALL target is already cheap absolutely, so the relative form is not an
   * improvement and the kind is kept. This is the case the layer slot is in for
   * 286 of 295 real entities, and it is why "always shortest" and "always
   * absolute" agree so often that neither rule is visible.
   */
  it("⚠ a small target keeps its absolute form even when relative is allowed", () => {
    expect(dwgHandleRefTo(0x2a, 0x60665ab, DWG_REF_HARD_POINTER, true)).toEqual({
      code: DWG_REF_HARD_POINTER,
      value: 0x2a,
    });
  });

  it("⛔ a negative or fractional target is refused", () => {
    expect(() => dwgHandleRefTo(-1, 10, DWG_REF_SOFT_POINTER)).toThrow(/non-negative/);
    expect(() => dwgHandleRefTo(1.5, 10, DWG_REF_SOFT_POINTER)).toThrow(/non-negative/);
  });

  /**
   * ⚠⚠ **Round-tripped against the real corpus, which is what makes this more
   * than a unit test of my own arithmetic.** All 3,903 owner references in the
   * corpus are resolved, re-chosen from the resolved handle, and must come back
   * as the code and value the reference application wrote — 2,551 of them
   * relative.
   *
   * ⚠ It is the OWNER and only the owner: the same round trip on the layer slot
   * fails 9 times in 295, because the reference application does not shorten
   * that one. That is
   * the measurement the census above records, seen from the other side.
   */
  itPrivate("⛔⛔ re-choosing every real owner reference reproduces the reference application's own spelling", PRIVATE, () => {
    const owners = ALL_DECODES.filter((d) => d.handles.owner !== null);
    expect(owners).toHaveLength(3903);
    expect(owners.filter((d) => dwgHandleIsRelative(d.handles.owner!.code))).toHaveLength(2551);
    const wrong = owners.filter((d) => {
      const ref = d.handles.owner!;
      const target = dwgResolveHandle(ref, d.self);
      const mine = dwgHandleRefTo(target, d.self, DWG_REF_SOFT_POINTER, true);
      return mine.code !== ref.code || mine.value !== ref.value;
    });
    expect(wrong.map((d) => d.self.toString(16)).slice(0, 5)).toEqual([]);
  });
});

/** The run builder, which is what `writeDwgObject` actually consumes. */
describe("⚠ dwgEntityHandleRun — the common set plus a type's own tail, as one run", () => {
  const shape: DwgHandleShape = {
    entmode: 2,
    reactors: 0,
    xdicMissing: true,
    colorBook: false,
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    visualStyles: [false, false, false],
  };
  const handles: DwgWriteEntityHandles = {
    owner: null,
    reactors: [],
    xdictionary: null,
    color: null,
    layer: { code: DWG_REF_HARD_POINTER, value: 0x2a },
    ltype: null,
    material: null,
    plotstyle: null,
    visualStyles: [],
  };

  it("the run is the common set and reports its length in BITS, not bytes", () => {
    const run = dwgEntityHandleRun(shape, handles, true);
    expect(run.bits).toBe(16);
    expect(bitsOf(run.bytes, 0, run.bits)).toBe(clean("0101 0001 00101010"));
  });

  /**
   * ⚠⚠ **An INSERT's block header is a handle nothing in the common set names.**
   * `readDwgInsert` reads it by continuing from the stream `readDwgEntityHandles`
   * leaves it in; a writer appends it the same way. **Without the tail an INSERT
   * places nothing**, which is the INSERT-shaped version of a LINE with no layer.
   */
  it("⚠⚠ the type-specific tail follows the common set, in the order given", () => {
    const run = dwgEntityHandleRun(shape, handles, true, [
      { code: DWG_REF_HARD_POINTER, value: 0x5b },
      { code: DWG_REF_SOFT_POINTER, value: 0x5c },
    ]);
    expect(bitsOf(run.bytes, 0, run.bits)).toBe(
      clean("0101 0001 00101010") + clean("0101 0001 01011011") + clean("0100 0001 01011100"),
    );
  });

  it("⛔ the tail is validated too — a bad reference in it is refused", () => {
    expect(() => dwgEntityHandleRun(shape, handles, true, [{ code: 0, value: 1 }])).toThrow(/own handle/);
  });

  /**
   * ⚠ The run does NOT pad. `writeDwgObject` pads the whole object and counts
   * the pad inside its `MC`; padding here would be counted twice and put the
   * string stream eight bits early.
   */
  it("⚠ the run ends mid-byte when the handles do, rather than padding itself", () => {
    const run = dwgEntityHandleRun(shape, handles, true, [{ code: DWG_REF_PLUS_ONE, value: 0 }]);
    expect(run.bits).toBe(24);
    const odd = dwgEntityHandleRun(
      { ...shape, entmode: 0 },
      { ...handles, owner: { code: DWG_REF_MINUS_ONE, value: 0 } },
      true,
    );
    expect(odd.bits).toBe(24);
  });
});
