import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgArc, readDwgLwPolyline } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const arcFixture = privateJson("dwg-arcs-real.json");
const polyFixture = privateJson("dwg-polylines-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-arcs-real.json"), extractPath("dwg-polylines-real.json")];

/**
 * ⚠⚠ **TWO MORE ENTITY TYPES, THE SAME PER-HANDLE CHECK — AND THAT IS THE
 * POINT.**
 *
 * The PM's reason for taking these before SPLINE: *"two more types passing the
 * same per-handle endpoint check turns 'LINE works' into 'the common entity
 * format works', which is the claim that actually carries."* **438 arcs and 617
 * polylines share every bit of `readDwgCommonEntity` with the 2,290 lines**, so
 * if the common header were subtly wrong for anything but LINE, this is where
 * it appears.
 */

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/**
 * ⚠ The DXF's own precision, not this reader's: the reference application
 * writes 16 significant digits where a double needs 17, so the twin cannot
 * round-trip its own
 * numbers. Same bound and same reason as `dwgLine.test.ts`.
 */
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));

describePrivate("⚠⚠ every ARC in `basement.dwg`, against its DXF twin", PRIVATE, () => {
  const F = arcFixture as unknown as {
    version: string;
    objects: string;
    arcs: { handle: number; at: number; length: number; center: number[]; radius: number; startDegrees: number; endDegrees: number }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = dwgIsR2013Plus(F.version);

  it("the fixture holds all 438 the census found", () => {
    expect(F.arcs).toHaveLength(438);
  });

  it("⚠⚠ centre and radius agree on all 438, by handle", () => {
    const wrong: string[] = [];
    for (const a of F.arcs) {
      const got = readDwgArc(OBJECTS.subarray(a.at, a.at + a.length), R2010, R2013);
      if (!got || got.common.handle !== a.handle) {
        wrong.push(`${a.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      if (!got.arc.center.every((v, i) => agrees(v, a.center[i]!)) || !agrees(got.arc.radius, a.radius)) {
        wrong.push(`${a.handle.toString(16)}: ${got.arc.center.join()} r${got.arc.radius} not ${a.center.join()} r${a.radius}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ and the angles agree — in RADIANS, which the DXF does not store", () => {
    /**
     * ⚠⚠ **The DWG stores radians and the DXF prints degrees.** The conversion
     * is done here rather than in the reader, so it is visible: a reader that
     * quietly returned degrees would be wrong by a factor of 57 and every arc
     * would still be an arc, of the wrong sweep, drawn from the wrong place.
     *
     * ⚠ The tolerance is looser than the coordinates' because the degree value
     * goes through a multiplication before it can be compared at all — the
     * error is the DXF's printed precision times π/180, not this reader's.
     */
    const wrong: string[] = [];
    for (const a of F.arcs) {
      const got = readDwgArc(OBJECTS.subarray(a.at, a.at + a.length), R2010, R2013)!;
      const start = (a.startDegrees * Math.PI) / 180;
      const end = (a.endDegrees * Math.PI) / 180;
      if (Math.abs(got.arc.startAngle - start) > 1e-10 || Math.abs(got.arc.endAngle - end) > 1e-10) {
        wrong.push(`${a.handle.toString(16)}: ${got.arc.startAngle},${got.arc.endAngle} not ${start},${end}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });


  it("⚠⚠ THE COMPLETENESS ORACLE: the read ends exactly where the data stream does", () => {
    /**
     * ⚠⚠ **A value comparison cannot verify a field whose value is always the
     * same.** The data stream runs to one bit before the handle stream — §20.1's
     * string-stream-present bit — so a reader that has consumed **every** field
     * finishes exactly there, and one that skipped a field or read a spare one
     * does not.
     *
     * ⚠ This is what proves the fields nothing else can: every vertex in this
     * drawing has bulge 0, so comparing bulges against the twin shows only that
     * both sides read zero. **Landing on the last bit shows the bulge was read
     * from the right place.**
     */
    /**
     * ⚠ **This check did not exist when this file was written**, and for a day
     * these fixtures were truncated by a byte or two while every assertion here
     * passed. **This is the check that would have caught it** — a truncated
     * object moves where the data stream ends.
     */
    const wrong = F.arcs.filter((a) => {
      const data = OBJECTS.subarray(a.at, a.at + a.length);
      return readDwgArc(data, R2010, R2013)!.dataEnd !== dwgDataStreamEnd(data, R2010);
    });
    expect(wrong.map((a) => a.handle.toString(16))).toEqual([]);
  });

  it("⚠ every radius is positive and every angle is in range — not a vacuous pass", () => {
    // ⚠ Without this, a reader returning zeros would satisfy nothing above only
    // by luck. Arcs have real size; assert it.
    const arcs = F.arcs.map((a) => readDwgArc(OBJECTS.subarray(a.at, a.at + a.length), R2010, R2013)!.arc);
    expect(arcs.every((a) => a.radius > 0)).toBe(true);
    expect(arcs.every((a) => a.startAngle >= 0 && a.startAngle <= 2 * Math.PI + 1e-9)).toBe(true);
    expect(new Set(arcs.map((a) => a.radius)).size, "every arc has the same radius — suspicious").toBeGreaterThan(10);
  });
});

describePrivate("⚠⚠ every LWPOLYLINE in `basement.dwg`, vertex by vertex", PRIVATE, () => {
  const F = polyFixture as unknown as {
    version: string;
    objects: string;
    polylines: { handle: number; at: number; length: number; flag: number; count: number; elevation: number; points: number[][] }[];
  };
  const OBJECTS = bytesOf(F.objects);
  const R2010 = dwgIsR2010Plus(F.version);
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = dwgIsR2013Plus(F.version);

  it("the fixture holds all 617 the census found", () => {
    expect(F.polylines).toHaveLength(617);
  });

  it("⚠⚠ the vertex COUNT agrees on all 617", () => {
    // The cheapest check, and the one that fails first if the flag word's
    // conditionals were read in the wrong order.
    const wrong = F.polylines.filter((p) => {
      const got = readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013);
      return !got || got.polyline.points.length !== p.count;
    });
    expect(wrong.map((p) => `${p.handle.toString(16)}: wanted ${p.count}`)).toEqual([]);
  });

  it("⚠⚠ and EVERY VERTEX agrees, in order, on all 617", () => {
    /**
     * ⚠⚠ **In order.** Each vertex after the first is two `DD`s defaulting to
     * the PREVIOUS vertex, so the points are a chain: **one wrong vertex moves
     * every vertex after it**, and comparing the set rather than the sequence
     * would miss a reversed or rotated run entirely.
     */
    const wrong: string[] = [];
    for (const p of F.polylines) {
      const got = readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013);
      if (!got || got.common.handle !== p.handle) {
        wrong.push(`${p.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      const bad = got.polyline.points.findIndex(
        (v, i) => !agrees(v[0], p.points[i]![0]!) || !agrees(v[1], p.points[i]![1]!),
      );
      if (bad !== -1) {
        wrong.push(`${p.handle.toString(16)}: vertex ${bad} is ${got.polyline.points[bad]!.join()} not ${p.points[bad]!.join()}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ §20.4.85's flag word is NOT the DXF's group 70, whatever the table says", () => {
    /**
     * ⚠⚠ **The prescription labels the field `Flag BS 70`, and it is not group
     * 70.** The DWG flag says which optional fields the record CONTAINS —
     * §20.4.85's 1, 2, 4, 8, 16, 32, 1024. The DXF's group 70 says whether the
     * polyline is closed and whether its linetype is generated across it. **A
     * reader that trusted the label would compare two different fields and find
     * a defect in whichever one it did not understand** — which is what the
     * first draft of this test did.
     *
     * ⚠ Two bits the specification does not list at all are derivable from the
     * twin, and hold on **all 617 with no exceptions**:
     *
     * ```
     *   DWG 0x200  <->  DXF 70 bit 1    (closed)     151 of 617
     *   DWG 0x100  <->  DXF 70 bit 128  (plinegen)   236 of 617
     * ```
     *
     * They are asserted rather than assumed, because a bit found by correlation
     * is exactly the kind of thing that holds in one drawing and not the next.
     */
    const wrong: string[] = [];
    for (const p of F.polylines) {
      const got = readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013)!;
      const closed = (got.polyline.flag & 0x200) !== 0;
      const plinegen = (got.polyline.flag & 0x100) !== 0;
      if (closed !== ((p.flag & 1) !== 0) || plinegen !== ((p.flag & 128) !== 0)) {
        wrong.push(`${p.handle.toString(16)}: dwg 0x${got.polyline.flag.toString(16)} vs dxf ${p.flag}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
    // ⚠ Not vacuous: both bits actually occur, and both ways round.
    const flags = F.polylines.map((p) => readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013)!.polyline.flag);
    expect(flags.filter((f) => (f & 0x200) !== 0).length).toBe(151);
    expect(flags.filter((f) => (f & 0x100) !== 0).length).toBe(236);
  });

  it("⚠ elevation agrees — that one IS group 38, and it is a real field", () => {
    const wrong = F.polylines.filter((p) => {
      const got = readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013)!;
      return !agrees(got.polyline.elevation, p.elevation);
    });
    expect(wrong.map((p) => p.handle.toString(16))).toEqual([]);
  });


  it("⚠⚠ THE COMPLETENESS ORACLE: the read ends exactly where the data stream does", () => {
    /**
     * ⚠⚠ **A value comparison cannot verify a field whose value is always the
     * same.** The data stream runs to one bit before the handle stream — §20.1's
     * string-stream-present bit — so a reader that has consumed **every** field
     * finishes exactly there, and one that skipped a field or read a spare one
     * does not.
     *
     * ⚠ This is what proves the fields nothing else can: every vertex in this
     * drawing has bulge 0, so comparing bulges against the twin shows only that
     * both sides read zero. **Landing on the last bit shows the bulge was read
     * from the right place.**
     */
    const wrong = F.polylines.filter((p) => {
      const data = OBJECTS.subarray(p.at, p.at + p.length);
      return readDwgLwPolyline(data, R2010, R2013)!.dataEnd !== dwgDataStreamEnd(data, R2010);
    });
    expect(wrong.map((p) => p.handle.toString(16))).toEqual([]);
  });

  it("⚠ and this drawing exercises more than one shape of the record", () => {
    /**
     * ⚠ The check that the 617 are not all the same trivial case. If every
     * polyline had the same flag word and two vertices, passing would say
     * almost nothing about the conditionals the flag controls.
     */
    const flags = new Set(
      F.polylines.map((p) => readDwgLwPolyline(OBJECTS.subarray(p.at, p.at + p.length), R2010, R2013)!.polyline.flag),
    );
    const counts = new Set(F.polylines.map((p) => p.count));
    expect(flags.size, "every polyline has the same flag word").toBeGreaterThan(4);
    expect(Math.max(...counts), "no polyline has more than a handful of vertices").toBeGreaterThan(4);
    // ⚠ The optional fields §20.4.85 gates: bulges, const width and widths all
    // occur here, so those branches are executed rather than merely written.
    expect([...flags].some((f) => (f & 16) !== 0), "no polyline carries bulges").toBe(true);
    expect([...flags].some((f) => (f & 4) !== 0), "no polyline carries a constant width").toBe(true);
    expect([...flags].some((f) => (f & 32) !== 0), "no polyline carries per-vertex widths").toBe(true);
  });
});
