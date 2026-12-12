import { describe, expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  readDwgArc,
  readDwgCommonEntity,
  readDwgLine,
  readDwgObjectPreamble,
  readDwgSimpleEntity,
} from "./dwg";
import {
  DWG_TYPE_ARC,
  DWG_TYPE_CIRCLE,
  DWG_TYPE_LINE,
  writeDwgArc,
  writeDwgCircle,
  writeDwgCommon,
  writeDwgLine,
  type DwgWriteArc,
  type DwgWriteCircle,
  type DwgWriteCommon,
  type DwgWriteEed,
  type DwgWriteLine,
} from "./dwgEntityWriter";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
import { publicObjectsOfType } from "../../testing/publicDwg";
const lineFixture = privateJson("dwg-lines-real.json");
const arcFixture = privateJson("dwg-arcs-real.json");
const simpleFixture = privateJson("dwg-simple-real.json");
const r2010Fixture = privateJson("dwg-r2010-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-lines-real.json"), extractPath("dwg-arcs-real.json"), extractPath("dwg-simple-real.json"), extractPath("dwg-r2010-real.json")];

/**
 * ⛔⛔⛔ **2,792 REAL ENTITIES FROM THE REFERENCE APPLICATION, DECODED AND WRITTEN
 * BACK BIT FOR BIT.**
 *
 * A round trip through `DwgBits` proves very little here and is not the test
 * this file rests on. Every compressed form in §2 has several legal spellings of
 * one number — `BS 0` is `10`, or `01` and a zero byte, or `00` and a zero short
 * — so a round trip passes for a writer emitting a form no real file contains,
 * and it is blind by construction to an encoder and decoder that are wrong in
 * the **same** direction.
 *
 * ▶ So the load-bearing describe blocks below take the raw object bytes the
 * reference application wrote — already checked into `fixtures/dwg-*-real.json`
 * with the drawings'
 * sha256 — decode every field verbatim, re-encode through `dwgEntityWriter.ts`,
 * and assert the **bits are identical**:
 *
 * | corpus | file | version | objects |
 * |---|---|---|---|
 * | LINE | `basement.dwg` | AC1032 (R2018) | 2,290 |
 * | LINE | `6200-004 GUEST ROOM.dwg` | AC1024 (R2010) | 40 |
 * | ARC | `basement.dwg` | AC1032 | 438 |
 * | CIRCLE | `basement.dwg` | AC1032 | 24 |
 *
 * **2,792 objects, two generations, zero mismatched bits.** Nothing in that
 * comparison passes through Draft's opinion of what the bytes should be.
 *
 * ## ⚠⚠ THE INSTRUMENT IS AN INSTRUMENT TOO
 *
 * `decodeVerbatim` below is mine, and it was written by following the same
 * traversal `readDwgCommonEntity` follows. **Agreement between the two would be
 * weak corroboration** — one reads the other's shape. So it is anchored twice
 * to things that are not mine:
 *
 * 1. Every field it shares with `dwg.ts`'s reader is asserted equal, and that
 *    reader's geometry is verified **against the DXF twin, per handle**, in
 *    `dwgLine.test.ts`, `dwgArcPolyline.test.ts` and `dwgSimple.test.ts`.
 * 2. It must finish at `dwgDataStreamEnd` — §20.1's completeness oracle — on
 *    all 2,792. A traversal that skipped a field or read a spare one does not.
 *
 * ⚠ If both halves were wrong together the bits would still match. That is the
 * residual risk of a decode-and-re-encode oracle and it cannot be argued away;
 * what closes it is (1), because the DXF twin was produced by the reference
 * application and not by either side of this.
 *
 * ## ⚠⚠ WHAT THE 2,792 OBJECTS DO NOT COVER — measured, not guessed
 *
 * **Thirty-six deliberate defects were run past an isolated copy of the writer**
 * on 2026-09-18, each an anchored one-line substitution. Two numbers, and they
 * answer different questions:
 *
 * | oracle | mutants | killed | blind to |
 * |---|---|---|---|
 * | the four real-file describes ALONE | 36 | **24** | **12** |
 * | this whole file | 36 | **36** | 0 |
 *
 * ⛔⛔ **THE TWELVE ARE THE POINT.** A re-encoding oracle can only see a field
 * some real object in the corpus actually carries, and "2,792 objects, zero
 * mismatched bits" hides that completely. What it is blind to, measured:
 *
 * | the corpus cannot see | why | covered by |
 * |---|---|---|
 * | ENC drops the 0x8000 RGB flag | 0 of 2,792 carry an explicit RGB | hand-built |
 * | ENC drops the 0x4000 colour-book flag | 0 of 2,792 set it | hand-built |
 * | LINE derives its "Z's are zero" bit | all 2,792 are flat AND flagged | hand-built |
 * | the graphics-present bit forced clear | 0 of 2,792 carry a proxy graphic | hand-built |
 * | the graphics length written `RL` not `BLL` | as above | hand-built |
 * | §2.12's proxy-type arm loses its 0x1f0 bias | 0x11–0x13 all take the byte arm | hand-built |
 * | reactors written `BS` instead of `BL` | the corpus holds 0, 1, 2, 3 | hand-built |
 * | the EED length written `BL` instead of `BS` | every block is 17 bytes | hand-built |
 * | four refusal guards deleted | ⚠ a refusal writes no bits at all | hand-built |
 *
 * ⚠⚠ **`BS` AND `BL` ARE BYTE-IDENTICAL EXCEPT AT 0 AND 256**, which is why two
 * of those rows exist. No drawing will close them: it would take an entity with
 * 256 reactors, or an EED block of exactly 256 bytes. The hand-built cases below
 * construct precisely those, and they are the entire evidence for both fields.
 *
 * ▶ And what the corpus DOES see, at its widest and its narrowest: swapping the
 * invisible `BS` with the lineweight `RC` moves **all 2,792**; writing the
 * handle-stream size as an `MCS` moves **77**; confusing `dwgIsR2013Plus` with
 * `dwgIsR2010Plus` moves **2,752 one way and 40 the other**, which is exactly
 * why both generations are in the fixture list.
 */

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A bit string, so a failure reads as a pattern rather than as a byte count. */
function bitsOf(data: Uint8Array, count: number): string {
  let out = "";
  for (let k = 0; k < count; k++) out += (data[k >> 3]! >> (7 - (k & 7))) & 1;
  return out;
}

/** What a writer produced, as a bit string. */
function written(write: (w: DwgBitWriter) => void): string {
  const w = new DwgBitWriter();
  write(w);
  return bitsOf(w.bytes(), w.position);
}

const clean = (pattern: string) => pattern.replace(/\s+/g, "");

/** The first differing bit, or −1 when the two strings are the same. */
function firstDifference(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let k = 0; k < shared; k++) if (a[k] !== b[k]) return k;
  return a.length === b.length ? -1 : shared;
}

/**
 * ⚠⚠ **THE VERBATIM DECODER — every field, including the ones `dwg.ts` drops.**
 *
 * `readDwgCommonEntity` returns fourteen values and consumes far more than
 * fourteen fields: the two preamble sizes, the EED blocks, the graphics blob,
 * the ENC transparency, the shadow byte and the upper fifteen bits of the
 * invisible `BS` are all stepped over. **None of them can be recovered from its
 * return value**, and all of them are positional — so a re-encoding oracle needs
 * a decoder that keeps them.
 *
 * ⚠ It is not a second reader and must never be used as one. `checkAgainstDwgTs`
 * asserts it agrees with the shipping reader on every field they share.
 */
function decodeVerbatim(b: DwgBits, r2010Plus: boolean, r2013Plus: boolean): DwgWriteCommon {
  const sizeBytes = b.ms();
  const handleStreamBits = r2010Plus ? b.mc() : 0;
  let type: number;
  if (r2010Plus) {
    const pair = b.bb();
    type = pair === 0 ? b.rc() : pair === 1 ? b.rc() + 0x1f0 : b.rs() & 0xffff;
    // ⚠ The writer emits `10` for the raw-short form, so a file using `11`
    // would re-encode to different bits for a reason that is not a defect.
    // **Measured: 0 of 2,792 objects take either code**, so the question has
    // never arisen — and a silent pass is what would hide it if it did.
    if (pair >= 2) throw new Error(`object type used bit pair ${pair}`);
  } else {
    type = b.bs();
  }
  const self = b.handle();
  if (self.code !== 0) throw new Error(`the entity's own handle had code ${self.code}`);

  const eed: DwgWriteEed[] = [];
  for (let length = b.bs(); length !== 0; length = b.bs()) {
    const app = b.handle();
    const data: number[] = [];
    for (let k = 0; k < length; k++) data.push(b.rc());
    eed.push({ appHandleCode: app.code, appHandle: app.value, data });
  }

  let graphics: number[] | null = null;
  if (b.b() === 1) {
    const length = r2010Plus ? b.bll() : b.rl();
    graphics = [];
    for (let k = 0; k < length; k++) graphics.push(b.rc());
  }

  const entmode = b.bb();
  const reactors = b.bl();
  const xdicMissing = b.b() === 1;
  const hasDsBinaryData = r2013Plus ? b.b() === 1 : false;
  const color = b.enc();
  const ltypeScale = b.bd();
  const ltypeFlags = b.bb();
  const plotstyleFlags = b.bb();
  let materialFlags = 0;
  let shadowFlags = 0;
  let visualStyles: [boolean, boolean, boolean] = [false, false, false];
  if (r2010Plus) {
    materialFlags = b.bb();
    shadowFlags = b.rc();
    visualStyles = [b.b() === 1, b.b() === 1, b.b() === 1];
  }
  const invisibleRaw = b.bs();
  const lineweight = b.rc();

  return {
    preamble: { sizeBytes, handleStreamBits },
    type,
    handle: self.value,
    eed,
    graphics,
    entmode,
    reactors,
    xdicMissing,
    hasDsBinaryData,
    color: {
      index: color.index,
      rgb: color.rgb,
      transparency: color.transparency,
      book: color.book,
    },
    ltypeScale,
    ltypeFlags,
    plotstyleFlags,
    materialFlags,
    shadowFlags,
    visualStyles,
    invisibleRaw,
    lineweight,
  };
}

/**
 * ⚠⚠ **Anchors {@link decodeVerbatim} to the shipping reader**, whose geometry
 * is verified against the DXF twin per handle elsewhere. Without this the
 * re-encoding oracle would only show that my decoder and my writer invert each
 * other, which they would do for a traversal that named every field wrongly and
 * consumed the right bits.
 */
function checkAgainstDwgTs(
  data: Uint8Array,
  mine: DwgWriteCommon,
  r2010Plus: boolean,
  r2013Plus: boolean,
): string | null {
  const theirs = readDwgCommonEntity(new DwgBits(data), r2010Plus, r2013Plus);
  if (!theirs) return "dwg.ts refused the object";
  const disagreements: string[] = [];
  const same = (what: string, a: unknown, c: unknown) => {
    if (a !== c) disagreements.push(`${what}: ${String(a)} vs ${String(c)}`);
  };
  same("type", mine.type, theirs.type);
  same("handle", mine.handle, theirs.handle);
  same("color", mine.color.index, theirs.color);
  same("rgb", mine.color.rgb, theirs.rgb);
  same("book", mine.color.book, theirs.refs.colorBook);
  same("ltypeScale", mine.ltypeScale, theirs.ltypeScale);
  same("invisible", (mine.invisibleRaw & 1) === 1, theirs.invisible);
  same("lineweight", mine.lineweight, theirs.lineweight);
  same("hasGraphics", mine.graphics !== null, theirs.hasGraphics);
  same("entmode", mine.entmode, theirs.refs.entmode);
  same("reactors", mine.reactors, theirs.refs.reactors);
  same("xdicMissing", mine.xdicMissing, theirs.refs.xdicMissing);
  same("ltypeFlags", mine.ltypeFlags, theirs.refs.ltypeFlags);
  same("plotstyleFlags", mine.plotstyleFlags, theirs.refs.plotstyleFlags);
  same("materialFlags", mine.materialFlags, theirs.refs.materialFlags);
  same("visualStyles", mine.visualStyles.join(), theirs.refs.visualStyles.join());
  return disagreements.length === 0 ? null : disagreements.join("; ");
}

/** What one re-encoded object produced, and where it first went wrong. */
interface Outcome {
  handle: number;
  /** Null when the bits are identical. */
  complaint: string | null;
}

/**
 * Decodes one object, re-encodes it, and compares — the shape every real-file
 * describe below shares.
 *
 * ⚠ Three separate claims are checked per object and a failure names which:
 * the decoder agrees with `dwg.ts`; the decode ends at §20.1's data-stream end;
 * the re-encoded bits are identical.
 */
function reencode(
  data: Uint8Array,
  handle: number,
  r2010Plus: boolean,
  r2013Plus: boolean,
  body: (b: DwgBits, common: DwgWriteCommon, w: DwgBitWriter) => void,
): Outcome {
  const hex = handle.toString(16);
  let common: DwgWriteCommon;
  const b = new DwgBits(data);
  try {
    common = decodeVerbatim(b, r2010Plus, r2013Plus);
  } catch (error) {
    return { handle, complaint: `${hex}: ${(error as Error).message}` };
  }
  const drift = checkAgainstDwgTs(data, common, r2010Plus, r2013Plus);
  if (drift) return { handle, complaint: `${hex}: the decoder disagrees with dwg.ts — ${drift}` };

  const w = new DwgBitWriter();
  body(b, common, w);
  const end = b.position;

  if (end !== dwgDataStreamEnd(data, r2010Plus)) {
    return {
      handle,
      complaint: `${hex}: the decode ended at bit ${end}, §20.1's data stream at ${dwgDataStreamEnd(data, r2010Plus)}`,
    };
  }
  if (w.position !== end) {
    return { handle, complaint: `${hex}: wrote ${w.position} bits where the reference application wrote ${end}` };
  }
  const want = bitsOf(data, end);
  const got = bitsOf(w.bytes(), w.position);
  const at = firstDifference(want, got);
  if (at === -1) return { handle, complaint: null };
  return {
    handle,
    complaint:
      `${hex}: first differs at bit ${at} — the reference application ` +
      `${want.slice(at, at + 24)}, this writer ${got.slice(at, at + 24)}`,
  };
}

/** Decodes and re-encodes a LINE's own fields. §20.4.21. */
const lineBody = (b: DwgBits, common: DwgWriteCommon, w: DwgBitWriter, r2013Plus: boolean) => {
  const zerosZ = b.b() === 1;
  const sx = b.rd();
  const ex = b.dd(sx);
  const sy = b.rd();
  const ey = b.dd(sy);
  const sz = zerosZ ? 0 : b.rd();
  const ez = zerosZ ? 0 : b.dd(sz);
  const line: DwgWriteLine = {
    start: [sx, sy, sz],
    end: [ex, ey, ez],
    zerosZ,
    thickness: b.bt(),
    extrusion: b.be(),
  };
  writeDwgLine(w, common, line, true, r2013Plus);
  return line;
};

describePrivate("⛔⛔⛔ every LINE in `basement.dwg` (AC1032), re-encoded bit for bit", PRIVATE, () => {
  const F = lineFixture as unknown as {
    file: string;
    version: string;
    objects: string;
    lines: { handle: number; at: number; length: number }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  /** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
  const R2013 = dwgIsR2013Plus(F.version);
  const dataOf = (l: { at: number; length: number }) => OBJECTS.subarray(l.at, l.at + l.length);

  it("⚠ vacuity — the fixture is the drawing it claims to be, and it is not empty", () => {
    expect([F.file, F.version]).toEqual(["basement.dwg", "AC1032"]);
    expect(F.lines).toHaveLength(2290);
    expect([R2010, R2013]).toEqual([true, true]);
  });

  it("⛔⛔⛔ all 2,290 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = F.lines
      .map((l) => reencode(dataOf(l), l.handle, R2010, R2013, (b, c, w) => lineBody(b, c, w, R2013)))
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  /**
   * ⚠⚠ **A CENSUS OF WHAT THOSE 2,290 ACTUALLY EXERCISE.** Without it, "2,290
   * objects re-encode" is a number and not a claim: a corpus in which every
   * entity carried the same defaults would produce the same headline and test
   * one path. These are the counts measured on 2026-09-18, and they are here so
   * that a corpus change which QUIETLY narrows the coverage fails a test.
   *
   * ⚠ **332 of the 2,290 carry a per-entity transparency** — the field
   * `readDwgCommonEntity` decodes and drops. Deleting the writer's 0x2000 flag
   * moves 332 objects' bits, which is what makes it a measured field rather
   * than a documented one.
   */
  it("⚠⚠ the census — what the 2,290 exercise, and what they leave untouched", () => {
    const seen = {
      withEed: 0,
      withTransparency: 0,
      withRgb: 0,
      withGraphics: 0,
      withColorBook: 0,
      invisible: 0,
      ltypeByHandle: 0,
      entmodeNotZero: 0,
      ltypeScaleNotOne: 0,
      flatZ: 0,
    };
    for (const l of F.lines) {
      const data = dataOf(l);
      const b = new DwgBits(data);
      const c = decodeVerbatim(b, R2010, R2013);
      if (c.eed.length > 0) seen.withEed++;
      if (c.color.transparency !== null) seen.withTransparency++;
      if (c.color.rgb !== null) seen.withRgb++;
      if (c.graphics !== null) seen.withGraphics++;
      if (c.color.book) seen.withColorBook++;
      if (c.invisibleRaw !== 0) seen.invisible++;
      if (c.ltypeFlags === 3) seen.ltypeByHandle++;
      if (c.entmode !== 0) seen.entmodeNotZero++;
      if (c.ltypeScale !== 1) seen.ltypeScaleNotOne++;
      if (b.b() === 1) seen.flatZ++;
    }
    expect(seen).toEqual({
      withEed: 1767,
      withTransparency: 332,
      // ⛔ The three zeros are the STATED LIMITS of this oracle, pinned so that
      // they cannot quietly become non-zero and be mistaken for coverage that
      // was always there. A drawing with an explicit RGB or a proxy graphic on
      // a LINE would flip one, and this test is where that gets noticed.
      withRgb: 0,
      withGraphics: 0,
      withColorBook: 0,
      invisible: 1402,
      ltypeByHandle: 28,
      entmodeNotZero: 104,
      ltypeScaleNotOne: 4,
      // ⚠ ALL 2,290 are flat, so the writer's "Z's are zero" bit is exercised
      // in one position only. See the hand-built test for the other.
      flatZ: 2290,
    });
  });

  /**
   * ⚠⚠ **A LIVE CONTROL, because a passing oracle proves nothing about its own
   * sensitivity.** The DS-bit gate is one bit in a hundred and forty-eight, and
   * it is the bit that cost the reader a day. Writing with `r2013Plus` false —
   * everything else unchanged — must move every one of the 2,290.
   */
  it("⛔⛔ ONE BIT fewer and all 2,290 differ — the oracle can see", () => {
    let identical = 0;
    for (const l of F.lines) {
      const data = dataOf(l);
      const b = new DwgBits(data);
      const common = decodeVerbatim(b, R2010, R2013);
      const w = new DwgBitWriter();
      // ⚠ Decoded as R2013+, written as if it were not — the exact confusion
      // between `dwgIsR2010Plus` and `dwgIsR2013Plus`.
      lineBody(b, common, w, false);
      if (bitsOf(w.bytes(), w.position) === bitsOf(data, b.position)) identical++;
    }
    expect(identical, "the DS bit stopped mattering — read the comment").toBe(0);
  });
});

describePrivate("⛔⛔⛔ the AC1024 LINEs — the OTHER side of the R2013 gate", PRIVATE, () => {
  /**
   * ⚠⚠ **This corpus exists to fail when the version gate is widened.** The
   * `AC1032` lines above cannot see a writer that emits the DS bit
   * unconditionally, and these forty cannot see one that never emits it. A
   * mutation that widened the gate left `basement.dwg` entirely green and moved
   * all forty of these.
   */
  const F = r2010Fixture as unknown as {
    file: string;
    version: string;
    objects: string;
    lines: { handle: number; at: number; length: number }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);

  it("⚠ vacuity — an AC1024 file, and the two gates genuinely differ on it", () => {
    expect([F.file, F.version]).toEqual([realName("6200-004 GUEST ROOM.dwg"), "AC1024"]);
    expect([R2010, R2013], "AC1024 is R2010 and is NOT R2013").toEqual([true, false]);
    expect(F.lines).toHaveLength(40);
  });

  it("⛔⛔⛔ all 40 produce the IDENTICAL bits, with the DS bit ABSENT", () => {
    const wrong = F.lines
      .map((l) =>
        reencode(
          OBJECTS.subarray(l.at, l.at + l.length),
          l.handle,
          R2010,
          R2013,
          (b, c, w) => lineBody(b, c, w, R2013),
        ),
      )
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⛔⛔ and ONE BIT MORE ruins all 40 — the gate is not decoration", () => {
    let identical = 0;
    for (const l of F.lines) {
      const data = OBJECTS.subarray(l.at, l.at + l.length);
      const b = new DwgBits(data);
      const common = decodeVerbatim(b, R2010, R2013);
      const w = new DwgBitWriter();
      lineBody(b, common, w, true); // ⚠ the gate widened to every version
      if (bitsOf(w.bytes(), w.position) === bitsOf(data, b.position)) identical++;
    }
    expect(identical, "R2010 accepted a bit only R2013+ has").toBe(0);
  });

  /** ⚠ 16 of the 40 carry a transparency, on a file two generations older. */
  it("⚠ the per-entity transparency dwg.ts drops is in BOTH generations", () => {
    const withTransparency = F.lines.filter((l) => {
      const data = OBJECTS.subarray(l.at, l.at + l.length);
      return decodeVerbatim(new DwgBits(data), R2010, R2013).color.transparency !== null;
    });
    expect(withTransparency).toHaveLength(16);
  });
});

describePrivate("⛔⛔⛔ every ARC in `basement.dwg`, re-encoded bit for bit", PRIVATE, () => {
  const F = arcFixture as unknown as {
    version: string;
    objects: string;
    arcs: { handle: number; at: number; length: number }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);

  it("⚠ vacuity — all 438 the census found, and they decode as ARCs", () => {
    expect(F.arcs).toHaveLength(438);
    const first = OBJECTS.subarray(F.arcs[0]!.at, F.arcs[0]!.at + F.arcs[0]!.length);
    expect(readDwgArc(first, R2010, R2013)?.common.type).toBe(DWG_TYPE_ARC);
  });

  it("⛔⛔⛔ all 438 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = F.arcs
      .map((a) =>
        reencode(
          OBJECTS.subarray(a.at, a.at + a.length),
          a.handle,
          R2010,
          R2013,
          (b, common, w) => {
            /**
             * ⚠⚠ Centre, radius, thickness, extrusion, THEN the angles.
             * §20.4.18 puts the thickness and extrusion in the MIDDLE of the
             * geometry, where LINE puts them after it. A mutation that wrote
             * the angles first moved all 438 — which is the only reason to
             * believe the order rather than to remember it.
             */
            const arc: DwgWriteArc = {
              center: b.bd3(),
              radius: b.bd(),
              thickness: b.bt(),
              extrusion: b.be(),
              startAngle: b.bd(),
              endAngle: b.bd(),
            };
            writeDwgArc(w, common, arc, R2010, R2013);
          },
        ),
      )
      .filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });
});

describePrivate("⛔⛔⛔ every CIRCLE in `basement.dwg`, re-encoded bit for bit", PRIVATE, () => {
  const F = simpleFixture as unknown as {
    version: string;
    objects: string;
    entities: { handle: number; at: number; length: number; kind: string }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
  const R2013 = dwgIsR2013Plus(F.version);
  const CIRCLES = F.entities.filter((e) => e.kind === "CIRCLE");

  it("⚠ vacuity — 24 circles, and dwg.ts agrees they are type 0x12", () => {
    expect(CIRCLES).toHaveLength(24);
    const types = new Set(
      CIRCLES.map(
        (e) =>
          readDwgSimpleEntity(OBJECTS.subarray(e.at, e.at + e.length), R2010, R2013)?.common.type,
      ),
    );
    expect([...types]).toEqual([DWG_TYPE_CIRCLE]);
  });

  it("⛔⛔⛔ all 24 produce the IDENTICAL bits the reference application wrote", () => {
    const wrong = CIRCLES.map((e) =>
      reencode(
        OBJECTS.subarray(e.at, e.at + e.length),
        e.handle,
        R2010,
        R2013,
        (b, common, w) => {
          const circle: DwgWriteCircle = {
            center: b.bd3(),
            radius: b.bd(),
            thickness: b.bt(),
            // ⚠ A `BE`, not the plain `3BD` an ELLIPSE takes. Writing the
            // uncompressed form moved all 24.
            extrusion: b.be(),
          };
          writeDwgCircle(w, common, circle, R2010, R2013);
        },
      ),
    ).filter((o) => o.complaint !== null);
    expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });
});

/**
 * ⚠⚠ **THE SAME RE-ENCODING ON THE PUBLIC FILES — added 2026-10-10**, when the extracts
 * the three suites above read moved to the private root. The library model and the
 * reference application's re-saves (`testing/publicDwg.ts`) hold 8,906 LINEs, 1,491
 * ARCs and 1,635 CIRCLEs that the reference application wrote, and the verbatim decode,
 * the `dwg.ts` cross-check and the data-stream end are the same `reencode` the corpus
 * suites use.
 *
 * ⚠ What it lacks: every one is AC1032, so the R2013 gate's OTHER side — the AC1024
 * LINEs above — has no public witness.
 */
describe("⛔⛔⛔ every LINE, ARC and CIRCLE the reference application wrote in the public files, re-encoded bit for bit", () => {
  const CASES: { name: string; type: number; count: number; body: (b: DwgBits, c: DwgWriteCommon, w: DwgBitWriter) => void }[] = [
    { name: "LINE", type: DWG_TYPE_LINE, count: 8906, body: (b, c, w) => lineBody(b, c, w, true) },
    {
      name: "ARC",
      type: DWG_TYPE_ARC,
      count: 1491,
      body: (b, c, w) => {
        const arc: DwgWriteArc = {
          center: b.bd3(),
          radius: b.bd(),
          thickness: b.bt(),
          extrusion: b.be(),
          startAngle: b.bd(),
          endAngle: b.bd(),
        };
        writeDwgArc(w, c, arc, true, true);
      },
    },
    {
      name: "CIRCLE",
      type: DWG_TYPE_CIRCLE,
      count: 1635,
      body: (b, c, w) => {
        const circle: DwgWriteCircle = { center: b.bd3(), radius: b.bd(), thickness: b.bt(), extrusion: b.be() };
        writeDwgCircle(w, c, circle, true, true);
      },
    },
  ];
  for (const k of CASES) {
    it(`⛔⛔⛔ all ${k.count} ${k.name}s produce the IDENTICAL bits the reference application wrote`, () => {
      const all = publicObjectsOfType(k.type);
      expect(all).toHaveLength(k.count);
      const wrong = all.map((o) => reencode(o.data, o.handle, true, true, k.body)).filter((o) => o.complaint !== null);
      expect(wrong.slice(0, 5).map((o) => o.complaint)).toEqual([]);
      expect(wrong).toHaveLength(0);
    });
  }
});

/**
 * ⚠ **A HAND-COMPUTED PATTERN — weaker than the real files and covering ground
 * they do not.**
 *
 * The bits below were worked out from §20.2 and §20.4.1 field by field, not
 * taken from this writer's output. It is the only test here that states the
 * common entity's LAYOUT rather than asserting that a re-encoding matches, so
 * it is what a reader can check the implementation against by eye.
 */
describe("⚠ the common entity data, bit by bit, computed by hand from §20.4.1", () => {
  const MINIMAL: DwgWriteCommon = {
    preamble: { sizeBytes: 48, handleStreamBits: 64 },
    type: DWG_TYPE_LINE,
    handle: 0x2f,
    eed: [],
    graphics: null,
    entmode: 0,
    reactors: 0,
    xdicMissing: true,
    hasDsBinaryData: false,
    color: { index: 256, rgb: null, transparency: null, book: false },
    ltypeScale: 1,
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    shadowFlags: 0,
    visualStyles: [false, false, false],
    invisibleRaw: 0,
    lineweight: 30,
  };

  it("⚠ ninety bits, in the order §20.2 and §20.4.1 prescribe", () => {
    expect(written((w) => writeDwgCommon(w, MINIMAL, true, true))).toBe(
      clean(
        // §20.2's preamble
        "0011000000000000" + // MS 48 — a modular short, little-endian
          "01000000" + // MC 64 — handle stream bits, UNSIGNED
          "00" + // §2.12's bit pair: a one-byte type follows
          "00010011" + // 0x13, LINE
          "0000" + // §2.13 code 0 — the entity's own handle
          "0001" + // one byte of handle
          "00101111" + // 0x2f
          // §28's EED, terminated immediately
          "10" + // BS 0
          "0" + // no proxy graphics
          // §20.4.1
          "00" + // entmode 0 — an owner handle is in the handle stream
          "10" + // BL 0 reactors
          "1" + // XDic Missing
          "0" + // R2013+ Has DS binary data
          "11" + // §2.11's ENC: BS 256, the code `11` — ByLayer
          "01" + // BD 1.0 ltype scale, the code `01`
          "00" + // ltype flags — ByLayer
          "00" + // plotstyle flags
          "00" + // material flags (R2007+)
          "00000000" + // shadow flags (R2007+) — consumed and dropped by dwg.ts
          "000" + // three visual-style bits (R2010+)
          "10" + // BS 0 invisibility
          "00011110", // RC 30 — the lineweight INDEX, 0.30mm
      ),
    );
  });

  /**
   * ⛔⛔ **`BS 256` IS THE TWO BITS `11`, AND THIS IS THE MOST COMMON COLOUR IN
   * ANY DRAWING.** ByLayer is 256. A writer that spelled it `00` and a raw short
   * would add sixteen bits to nearly every entity in the file — legal, readable
   * by Draft, and not what the reference application wrote. **Measured: 1,958
   * of the 2,290 lines are ByLayer and every one of them uses `11`.**
   */
  it("⛔⛔ ByLayer costs TWO bits, because §2.2 gives 256 its own code", () => {
    const byLayer = { ...MINIMAL };
    expect(written((w) => writeDwgCommon(w, byLayer, true, true))).toHaveLength(90);
    const explicit = { ...MINIMAL, color: { ...MINIMAL.color, index: 8 } };
    // ⚠ An index of 8 is a byte, so `01` and eight bits — eight more than 256.
    expect(written((w) => writeDwgCommon(w, explicit, true, true))).toHaveLength(98);
  });

  /**
   * ⚠⚠ **THE FIELDS THE REAL FILES CANNOT SEE.** Each of the cases from here to
   * the end of this describe corresponds to a mutation that re-encoded **all
   * 2,792 real objects identically** — see the twelve rows in this file's header
   * — so these are the whole of the evidence for those fields and are labelled
   * accordingly. **A hand-built case is Draft marking its own homework against
   * the specification**, which is a weaker standard than a file the reference
   * application wrote, and the honest thing is to say which rests on which.
   */
  it("⚠⚠ an explicit RGB sets 0x8000 and costs a BL — 0 of 2,792 real objects do", () => {
    const clear = written((w) => writeDwgCommon(w, MINIMAL, true, true));
    const rgb = { ...MINIMAL, color: { index: 0, rgb: 0xc0ffee, transparency: null, book: false } };
    const bits = written((w) => writeDwgCommon(w, rgb, true, true));
    /**
     * ⚠ `0x8000 | 0` is 32,768 — neither 0, nor 256, nor a byte — so §2.2's
     * `BS` takes its raw-short form: sixteen bits where ByLayer took two, plus
     * the `BL` that carries the colour itself. **Asserted as an arithmetic
     * difference rather than as a slice**, because a slice index is a second
     * copy of the layout and goes stale where a length does not.
     */
    expect(bits.length - clear.length).toBe(16 + 34);
    const back = readDwgCommonEntity(new DwgBits(bytesOfBits(bits)), true, true)!;
    expect([back.color, back.rgb]).toEqual([0, 0xc0ffee]);
    // ⛔ And the RGB flag is what carries it: without 0x8000 the reader finds
    // no colour long at all and every field after it is displaced by 34 bits.
    expect(back.lineweight, "the RGB long displaced the fields after it").toBe(30);
  });

  it("⚠⚠ a transparency sets 0x2000 and costs a BL — the field dwg.ts DROPS", () => {
    const clear = written((w) => writeDwgCommon(w, MINIMAL, true, true));
    const opaque = {
      ...MINIMAL,
      color: { ...MINIMAL.color, transparency: 0x01000000 },
    };
    const bits = written((w) => writeDwgCommon(w, opaque, true, true));
    /**
     * ⚠ ByLayer + 0x2000 is 8,448 — not 0, not 256, not a byte — so the ENC
     * grows from two bits to eighteen, and the `BL` adds thirty-four more.
     * **`readDwgCommonEntity` would decode this object and return nothing that
     * mentions transparency at all**, which is why the check below reads it back
     * through `DwgBits.enc()` rather than through the reader.
     */
    expect(bits.length - clear.length).toBe(16 + 34);
    const b = new DwgBits(bytesOfBits(bits));
    // Step the preamble and the fields before the colour, then read the ENC.
    b.ms();
    b.mc();
    b.bb();
    b.rc();
    b.handle();
    b.bs();
    b.b();
    b.bb();
    b.bl();
    b.b();
    b.b();
    expect(b.enc()).toEqual({
      index: 256,
      rgb: null,
      transparency: 0x01000000,
      book: false,
    });
  });

  /**
   * ⚠⚠ **The colour-book flag costs a bit HERE and a handle THERE.** §2.11's
   * 0x4000 says an `AcDbColor` handle follows **in the handle stream**, so
   * nothing is written for it beside the colour and the only visible effect is
   * on the `ENC` short's width. **0 of 2,792 real objects set it**, and dropping
   * it from the recomposition left the whole real-file oracle green.
   */
  it("⚠⚠ the colour-book flag widens the ENC and writes nothing else — 0 of 2,792 set it", () => {
    const clear = written((w) => writeDwgCommon(w, MINIMAL, true, true));
    const book = { ...MINIMAL, color: { ...MINIMAL.color, book: true } };
    const bits = written((w) => writeDwgCommon(w, book, true, true));
    // ⚠ 256 | 0x4000 is 16,640 — no longer §2.2's `11` code, so a raw short.
    expect(bits.length - clear.length, "0x4000 cost something other than 16 bits").toBe(16);
    const back = readDwgCommonEntity(new DwgBits(bytesOfBits(bits)), true, true)!;
    expect([back.color, back.refs.colorBook]).toEqual([256, true]);
  });

  it("⚠⚠ a proxy graphic writes a BLL length and its bytes — 0 of 2,792 do", () => {
    const blob = [...Array(236).keys()].map((k) => k & 0xff);
    const withGraphics = { ...MINIMAL, graphics: blob };
    const bits = written((w) => writeDwgCommon(w, withGraphics, true, true));
    /**
     * ⚠ 236 needs one byte, so §2.4's three-bit length is `001` — which is the
     * exact prefix `dwgBits.bll()` records finding on the corpus's only two
     * graphics-bearing entities, and the reason it reads three plain bits rather
     * than §2.1's early-terminating triplet.
     */
    expect(bits.slice(52, 53), "the graphics-present flag").toBe("1");
    expect(bits.slice(53, 56), "§2.4's length is three plain bits").toBe("001");
    expect(bits.length - 90).toBe(3 + 8 + 236 * 8);
    const back = readDwgCommonEntity(new DwgBits(bytesOfBits(bits)), true, true)!;
    expect(back.hasGraphics).toBe(true);
    expect(back.lineweight, "the graphics blob displaced the fields after it").toBe(30);
  });

  /**
   * ⚠⚠ **`BS` AND `BL` ARE INDISTINGUISHABLE EXCEPT AT 0 AND 256, AND NO
   * DRAWING WILL EVER SETTLE IT.** A mutation writing the reactor count through
   * `bs()` instead of `bl()` re-encoded all 2,792 real objects identically,
   * because the corpus holds reactor counts 0, 1, 2 and 3. **256 is the one
   * value that tells them apart** — `BS` gives it a two-bit code and `BL` calls
   * that code unused — so this hand-written case is the entire evidence.
   */
  it("⚠⚠ reactors go through BL, and only a count of 256 can prove it", () => {
    const many = { ...MINIMAL, reactors: 256 };
    const bits = written((w) => writeDwgCommon(w, many, true, true));
    // BL 256 is `00` plus a raw long: 34 bits where BL 0 took 2.
    expect(bits.length - 90).toBe(32);
    expect(readDwgCommonEntity(new DwgBits(bytesOfBits(bits)), true, true)!.refs.reactors).toBe(256);
  });

  /**
   * ⛔⛔ **§2.12's BIT PAIR IS NOT A LENGTH, and the middle arm has no oracle in
   * the corpus.** `01` means *"read the following byte and add 0x1f0"*, which is
   * how the two proxy types (0x1f2, 0x1f3) reach a one-byte encoding. LINE, ARC
   * and CIRCLE are 0x13, 0x11 and 0x12, so **all 2,792 real objects take the
   * `00` arm** — a mutation dropping the 0x1f0 bias from the `01` arm left the
   * entire real-file oracle green, and this is the test that killed it.
   */
  it("⛔⛔ §2.12's three type encodings, including the arm no entity here uses", () => {
    for (const type of [0x00, 0x11, 0x12, 0x13, 0xff, 0x100, 0x1ef, 0x1f0, 0x1f2, 0x2ef, 0x2f0]) {
      const w = new DwgBitWriter();
      writeDwgCommon(w, { ...MINIMAL, type }, true, true);
      const back = readDwgObjectPreamble(w.bytes(), 0, true)!;
      expect([back.type, back.size], `type 0x${type.toString(16)}`).toEqual([type, 48]);
    }
    // ⚠ And the three arms cost different numbers of bits, which is the whole
    // point of there being three: a proxy type that fell through to the raw
    // short would be legal, readable, and eight bits longer than the reference
    // application's.
    const width = (type: number) => written((w) => writeDwgCommon(w, { ...MINIMAL, type }, true, true)).length;
    expect(width(0x13), "a byte type").toBe(90);
    expect(width(0x1f2), "a proxy type still fits one byte").toBe(90);
    expect(width(0x100), "0x100 is below the proxy window and needs a raw short").toBe(98);
  });

  /**
   * ⚠⚠ **The pre-R2010 branch is NO LONGER the reader's inverse, and that is
   * the reader being right.** This writer copied the reader's pre-R2010 gates
   * when neither had met a file. The real 2007 drawing (2026-09-24) showed that
   * R2000–R2007 objects carry §20.1's `RL` after the type, which the reader now
   * requires (`readDwgObjectHead`) and this branch does not write. Draft
   * writes R2010+ only, so the branch is dead; this pins that a stream without
   * the `RL` is refused rather than read 32 bits out. See `docs/formats/DWG_R2007.md`.
   */
  it("⚠ pre-R2010: the writer's branch has no RL, and the reader refuses it", () => {
    const bits = written((w) => writeDwgCommon(w, MINIMAL, false, false));
    // Gone: MC 64 (8), the type pair (2) replaced by a BS (the type is a byte,
    // so 2 + 8 either way), the DS bit (1), material (2), shadow (8), visual (3).
    expect(90 - bits.length).toBe(8 + 1 + 2 + 8 + 3);
    expect(readDwgCommonEntity(new DwgBits(bytesOfBits(bits)), false, false)).toBeNull();
  });
});

/** Bit string back to bytes, so a written pattern can be read again. */
function bytesOfBits(bits: string): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let k = 0; k < bits.length; k++) {
    if (bits[k] === "1") out[k >> 3]! |= 1 << (7 - (k & 7));
  }
  return out;
}

/**
 * ⚠ **THE WEAKEST TESTS IN THIS FILE, and kept because they cover the branches
 * 2,792 real objects do not reach.** A round trip through `DwgBits` cannot see a
 * writer and reader wrong in the same direction — but every real LINE in the
 * corpus is flat, has zero thickness and a default extrusion, so the long form
 * of `BT`, `BE` and the Z coordinates has no oracle but this one.
 */
describe("⚠ round trips — the branches no real object in the corpus reaches", () => {
  const COMMON = (type: number): DwgWriteCommon => ({
    preamble: { sizeBytes: 64, handleStreamBits: 64 },
    type,
    handle: 0x60627ce,
    eed: [{ appHandleCode: 5, appHandle: 0x2f, data: [0x01, 0x02, 0x03] }],
    graphics: null,
    entmode: 2,
    reactors: 1,
    xdicMissing: true,
    hasDsBinaryData: false,
    color: { index: 8, rgb: null, transparency: null, book: false },
    ltypeScale: 8,
    ltypeFlags: 3,
    plotstyleFlags: 0,
    materialFlags: 0,
    shadowFlags: 0,
    visualStyles: [false, false, false],
    invisibleRaw: 1,
    lineweight: 29,
  });

  /**
   * ⛔⛔ **A LINE WITH A NON-ZERO Z IS A CASE THE CORPUS CANNOT TEST.** All 2,792
   * real objects set §20.4.21's *"Z's are zero"* bit, so this and the next are
   * the only evidence the other branch is written at all.
   */
  it("⛔⛔ a LINE with Z survives — 130 bits the flat form never writes", () => {
    const line: DwgWriteLine = {
      start: [1.5, -2.25, 3.125],
      end: [4.5, -2.25, -7.75],
      zerosZ: false,
      thickness: 0,
      extrusion: [0, 0, 1],
    };
    const w = new DwgBitWriter();
    writeDwgLine(w, COMMON(DWG_TYPE_LINE), line, true, true);
    const back = readDwgLine(w.bytes(), true, true)!;
    expect(back.line.start).toEqual([1.5, -2.25, 3.125]);
    expect(back.line.end).toEqual([4.5, -2.25, -7.75]);

    const flat = new DwgBitWriter();
    writeDwgLine(flat, COMMON(DWG_TYPE_LINE), { ...line, start: [1.5, -2.25, 0], end: [4.5, -2.25, 0], zerosZ: true }, true, true);
    // ⚠ 64 bits of raw Z and 66 of `DD` code-11 Z — the difference the flag buys.
    expect(w.position - flat.position).toBe(64 + 66);
  });

  /**
   * ⛔⛔⛔ **THE FLAG IS NOT A FUNCTION OF THE COORDINATES, AND THIS IS THE ONLY
   * TEST ANYWHERE THAT SAYS SO.**
   *
   * ⚠⚠ Measured: a writer that DERIVED the flag from `start.z === 0 && end.z === 0`
   * re-encoded all 2,792 real objects **identically**, because every one of them
   * is flat *and* has the flag set. It also survives the test above, whose line
   * has a real Z — derivation gets that one right too.
   *
   * ▶ **The one case that separates them is a line with both Z at zero and the
   * flag CLEAR** — 130 bits of explicit zeros, which is legal, which the
   * reference application may write, and which a deriving writer silently
   * shortens. A shortened object is
   * not a wrong drawing; it is a different byte count, and every size and offset
   * in §20.2's preamble and §23.1's object map is computed from that count.
   */
  it("⛔⛔⛔ a flat LINE with the flag CLEAR keeps its explicit zeros", () => {
    const explicit: DwgWriteLine = {
      start: [1.5, -2.25, 0],
      end: [4.5, -2.25, 0],
      zerosZ: false,
      thickness: 0,
      extrusion: [0, 0, 1],
    };
    const long = new DwgBitWriter();
    writeDwgLine(long, COMMON(DWG_TYPE_LINE), explicit, true, true);
    const short = new DwgBitWriter();
    writeDwgLine(short, COMMON(DWG_TYPE_LINE), { ...explicit, zerosZ: true }, true, true);
    // ⚠ 64 bits of raw zero Z and 2 bits of `DD` code 00 — the end Z defaults
    // to the start's, so the shorter form of the LONG spelling is still 66 bits.
    expect(long.position - short.position).toBe(66);

    /**
     * ⛔⛔ **THE LENGTH ABOVE IS NOT ENOUGH, AND A MUTANT PROVED IT.** A writer
     * deriving the flag still writes the two Z fields — it only writes the wrong
     * FLAG — so it produces an object of exactly the same length whose flag says
     * the Z's are absent and whose bits contain them. **Both length assertions
     * and both end-point assertions passed against that writer.**
     *
     * ▶ What it cannot survive is reading the flag itself, and reading the
     * fields the mis-set flag displaces: with the flag wrongly set, the reader
     * skips 130 bits of Z and takes the thickness and extrusion out of them.
     */
    const flagOf = (bytes: Uint8Array): number => {
      const b = new DwgBits(bytes);
      readDwgCommonEntity(b, true, true);
      return b.b();
    };
    expect(flagOf(long.bytes()), "the flag was DERIVED from the coordinates").toBe(0);
    expect(flagOf(short.bytes())).toBe(1);

    for (const bytes of [long.bytes(), short.bytes()]) {
      const back = readDwgLine(bytes, true, true)!;
      expect(back.line.end).toEqual([4.5, -2.25, 0]);
      // ⚠ The consequence, not the cause: a wrongly-set flag leaves the
      // thickness and extrusion being read out of the Z coordinates' bits.
      expect([back.line.thickness, back.line.extrusion]).toEqual([0, [0, 0, 1]]);
    }
  });

  /**
   * ⛔⛔ **§2.9 PATCHES BYTES, NOT MAGNITUDES.** These three end points are at
   * increasing distances from the same start and take DIFFERENT codes in an
   * order that has nothing to do with distance — which is the property a writer
   * choosing its code by closeness would get wrong while still producing
   * coordinates.
   */
  it("⛔⛔ the end point's DD code follows the BYTES, not the distance", () => {
    const codeFor = (start: number, end: number): string => {
      const w = new DwgBitWriter();
      writeDwgLine(
        w,
        COMMON(DWG_TYPE_LINE),
        { start: [start, 0, 0], end: [end, 0, 0], zerosZ: true, thickness: 0, extrusion: [0, 0, 1] },
        true,
        true,
      );
      const b = new DwgBits(w.bytes());
      readDwgCommonEntity(b, true, true);
      b.b();
      b.rd();
      const at = b.position;
      return bitsOf(w.bytes(), at + 2).slice(at, at + 2);
    };
    // Identical: two bits and nothing else.
    expect(codeFor(1234.5678, 1234.5678)).toBe("00");
    // A patch of the low four bytes — same exponent and high mantissa.
    const v = new DataView(new ArrayBuffer(8));
    v.setFloat64(0, 1234.5678, true);
    v.setUint32(0, 0x1234abcd, true);
    expect(codeFor(1234.5678, v.getFloat64(0, true))).toBe("01");
    // ⚠ FAR apart in value and still only four bytes different — the point.
    expect(codeFor(1e300, -1e300), "the sign lives in byte 7").toBe("11");
    // And a value that needs the whole double.
    expect(codeFor(3, -9.75e19)).toBe("11");
  });

  it("⚠ a thickness and a non-default extrusion survive on all three types", () => {
    const line = new DwgBitWriter();
    writeDwgLine(
      line,
      COMMON(DWG_TYPE_LINE),
      { start: [0, 0, 0], end: [10, 0, 0], zerosZ: true, thickness: 2.5, extrusion: [0, 1, 0] },
      true,
      true,
    );
    const backLine = readDwgLine(line.bytes(), true, true)!;
    expect([backLine.line.thickness, backLine.line.extrusion]).toEqual([2.5, [0, 1, 0]]);

    const arc = new DwgBitWriter();
    const arcRecord: DwgWriteArc = {
      center: [1, 2, 3],
      radius: 4.5,
      thickness: 0.25,
      extrusion: [0.5, -0.5, 0.7071067811865476],
      startAngle: 0.5,
      endAngle: 5.75,
    };
    writeDwgArc(arc, COMMON(DWG_TYPE_ARC), arcRecord, true, true);
    const backArc = readDwgArc(arc.bytes(), true, true)!;
    expect(backArc.arc).toEqual(arcRecord);

    const circle = new DwgBitWriter();
    writeDwgCircle(
      circle,
      COMMON(DWG_TYPE_CIRCLE),
      { center: [-1, -2, -3], radius: 0.156, thickness: 9, extrusion: [0, -1, 0] },
      true,
      true,
    );
    const backCircle = readDwgSimpleEntity(circle.bytes(), true, true)!;
    expect(backCircle.entity.point).toEqual([-1, -2, -3]);
    expect([backCircle.entity.radius, backCircle.entity.thickness]).toEqual([0.156, 9]);
    expect(backCircle.entity.extrusion).toEqual([0, -1, 0]);
  });

  /**
   * ⚠ **Several EED blocks in a row — the corpus has at most one.** The
   * terminator is a `BS 0`, so a second block after a first is the only thing
   * that shows the loop writes lengths and not just a sentinel.
   */
  it("⚠ three EED blocks round-trip, and the fields after them do not move", () => {
    const common = COMMON(DWG_TYPE_CIRCLE);
    common.eed = [
      { appHandleCode: 5, appHandle: 0x2f, data: [0x01] },
      { appHandleCode: 5, appHandle: 0x30, data: [...Array(17).keys()] },
      { appHandleCode: 3, appHandle: 0x1234, data: [0xff, 0xfe] },
    ];
    const w = new DwgBitWriter();
    writeDwgCircle(w, common, { center: [7, 8, 9], radius: 1, thickness: 0, extrusion: [0, 0, 1] }, true, true);
    const back = readDwgSimpleEntity(w.bytes(), true, true)!;
    expect(back.common.handle).toBe(0x60627ce);
    expect(back.entity.point, "an EED block displaced the geometry").toEqual([7, 8, 9]);
    expect(back.entity.radius).toBe(1);
  });

  /**
   * ⚠⚠ **§28's EED LENGTH IS A `BS`, AND ONLY A 256-BYTE BLOCK CAN SAY SO.**
   * `BS` and `BL` are byte-identical for every value except 0 and 256, a
   * zero-length block is refused as §28's terminator, and **every EED block in
   * the corpus is 17 bytes** — so a mutation writing the length through `bl()`
   * re-encoded all 2,792 real objects identically. `BS 256` is the two bits
   * `11`; `BL 256` is a code and a raw long, thirty-two bits longer.
   */
  it("⚠⚠ a 256-byte EED block — the one length that distinguishes BS from BL", () => {
    const common = COMMON(DWG_TYPE_CIRCLE);
    const circle: DwgWriteCircle = { center: [7, 8, 9], radius: 1, thickness: 0, extrusion: [0, 0, 1] };
    const small = new DwgBitWriter();
    writeDwgCircle(small, { ...common, eed: [{ appHandleCode: 5, appHandle: 0x2f, data: [1] }] }, circle, true, true);
    const big = new DwgBitWriter();
    writeDwgCircle(
      big,
      { ...common, eed: [{ appHandleCode: 5, appHandle: 0x2f, data: [...Array(256).keys()].map((k) => k & 0xff) }] },
      circle,
      true,
      true,
    );
    // ⚠ BS 1 costs ten bits and BS 256 costs two, so the length field SHRINKS
    // by eight while the payload grows by 255 bytes. A `BL` would grow it by 24.
    expect(big.position - small.position).toBe(255 * 8 - 8);
    const back = readDwgSimpleEntity(big.bytes(), true, true)!;
    expect(back.entity.point, "a 256-byte EED block displaced the geometry").toEqual([7, 8, 9]);
  });
});

/**
 * ⛔ **WHAT THE WRITER REFUSES.** Each of these is a way to produce a file that
 * parses and is wrong, which is the only kind of defect that reaches a drafter.
 */
describe("⛔ refusals — the writer will not produce a readable wrong file", () => {
  const BASE: DwgWriteCommon = {
    preamble: { sizeBytes: 48, handleStreamBits: 64 },
    type: DWG_TYPE_LINE,
    handle: 1,
    eed: [],
    graphics: null,
    entmode: 0,
    reactors: 0,
    xdicMissing: true,
    hasDsBinaryData: false,
    color: { index: 256, rgb: null, transparency: null, book: false },
    ltypeScale: 1,
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    shadowFlags: 0,
    visualStyles: [false, false, false],
    invisibleRaw: 0,
    lineweight: 30,
  };

  /**
   * ⛔⛔ The flag says both Z are zero; the coordinates say otherwise. Writing it
   * silently flattens the line and **the file still opens** — a wall at the
   * wrong height is not a parse error.
   */
  it("⛔⛔ a LINE whose 'Z's are zero' flag would DISCARD a Z", () => {
    expect(() =>
      writeDwgLine(
        new DwgBitWriter(),
        BASE,
        { start: [0, 0, 5], end: [1, 0, 5], zerosZ: true, thickness: 0, extrusion: [0, 0, 1] },
        true,
        true,
      ),
    ).toThrow(/discard/);
  });

  /** ⛔ An EED block of no bytes IS §28's terminator, so it would truncate. */
  it("⛔ an EED block with no data, which would terminate the list early", () => {
    const common = { ...BASE, eed: [{ appHandleCode: 5, appHandle: 1, data: [] }] };
    expect(() => writeDwgCommon(new DwgBitWriter(), common, true, true)).toThrow(/terminate/);
  });

  /** ⛔ §2.11 keeps the flags in the high byte; an index of 0x2000 IS a flag. */
  it("⛔ a colour index that would overflow §2.11's 13 bits into the flags", () => {
    const common = { ...BASE, color: { ...BASE.color, index: 0x2000 } };
    expect(() => writeDwgCommon(new DwgBitWriter(), common, true, true)).toThrow(/13 bits/);
  });

  /** ⛔ The type code decides how the entity's own fields are read back. */
  it("⛔ a record written under the wrong type code", () => {
    const arc: DwgWriteArc = {
      center: [0, 0, 0],
      radius: 1,
      thickness: 0,
      extrusion: [0, 0, 1],
      startAngle: 0,
      endAngle: 1,
    };
    expect(() => writeDwgArc(new DwgBitWriter(), BASE, arc, true, true)).toThrow(/0x13/);
    expect(() =>
      writeDwgLine(
        new DwgBitWriter(),
        { ...BASE, type: DWG_TYPE_CIRCLE },
        { start: [0, 0, 0], end: [1, 0, 0], zerosZ: true, thickness: 0, extrusion: [0, 0, 1] },
        true,
        true,
      ),
    ).toThrow(/0x12/);
    expect(() =>
      writeDwgCircle(
        new DwgBitWriter(),
        { ...BASE, type: DWG_TYPE_ARC },
        { center: [0, 0, 0], radius: 1, thickness: 0, extrusion: [0, 0, 1] },
        true,
        true,
      ),
    ).toThrow(/0x11/);
  });
});
