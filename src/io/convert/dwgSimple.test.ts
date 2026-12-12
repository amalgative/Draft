import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgSimpleEntity } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-simple-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-simple-real.json")];

/**
 * ⚠⚠ **THE SMALL TYPES — CIRCLE, POINT, SOLID, ELLIPSE and RAY.**
 *
 * Six prescriptions on top of the common entity data, and the reason to take
 * them together: **they exercise `readDwgCommonEntity` on five more record
 * shapes without adding anything new to it.** 295 more objects through the same
 * header, and the header still needed no change.
 *
 * ⚠ Field order is per-prescription and NOT a family habit. SOLID's thickness
 * comes **first**, before any geometry; CIRCLE's comes after the radius; POINT's
 * after the point. An ELLIPSE's extrusion is a plain `3BD` where CIRCLE's is a
 * `BE`. **Nothing about one of these predicts the next.**
 *
 * ⚠ §20.4.39: an ELLIPSE's centre and semi-major axis are **WCS** *"even though
 * an ellipse is planar and has an extrusion vector"* — so they are not in the
 * entity's own plane the way a SOLID's corners are.
 */

const F = fixture as unknown as {
  version: string;
  objects: string;
  entities: { handle: number; at: number; length: number; kind: string; groups: Record<string, string> }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const OBJECTS = fixture ? bytesOf(F.objects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want));
const dataOf = (e: (typeof F.entities)[number]) => OBJECTS.subarray(e.at, e.at + e.length);
const read = (e: (typeof F.entities)[number]) => readDwgSimpleEntity(dataOf(e), R2010, R2013);
const of = (e: (typeof F.entities)[number], ...codes: string[]) => codes.map((c) => +(e.groups[c] ?? 0));
const kindsIn = (kind: string) => F.entities.filter((e) => e.kind === kind);

describePrivate("⚠⚠ the small types, against the twin", PRIVATE, () => {
  it("the census: 252 points, 24 circles, 9 rays, 8 ellipses, 2 solids", () => {
    const counts = Object.fromEntries(
      [...new Set(F.entities.map((e) => e.kind))].map((k) => [k, kindsIn(k).length]),
    );
    expect(counts).toEqual({ CIRCLE: 24, POINT: 252, SOLID: 2, ELLIPSE: 8, RAY: 9 });
  });

  it("⚠⚠ CIRCLE — centre and radius on all 24", () => {
    for (const e of kindsIn("CIRCLE")) {
      const got = read(e)!;
      expect(got.common.handle).toBe(e.handle);
      expect(got.entity.point.every((v, i) => agrees(v, of(e, "10", "20", "30")[i]!)), `${e.handle.toString(16)} centre`).toBe(true);
      expect(agrees(got.entity.radius, of(e, "40")[0]!), `${e.handle.toString(16)} radius`).toBe(true);
    }
    // ⚠ Not vacuous: real circles, of more than one size.
    expect(new Set(kindsIn("CIRCLE").map((e) => read(e)!.entity.radius)).size).toBeGreaterThan(3);
  });

  it("⚠⚠ POINT — position and X-axis angle on all 252", () => {
    /**
     * ⚠ §20.4.31's group 50 is the point's X-axis angle, **radians here and
     * degrees in the DXF** — the fourth type today where that is true.
     */
    for (const e of kindsIn("POINT")) {
      const got = read(e)!.entity;
      expect(got.point.every((v, i) => agrees(v, of(e, "10", "20", "30")[i]!)), `${e.handle.toString(16)}`).toBe(true);
      expect(Math.abs(got.start - (of(e, "50")[0]! * Math.PI) / 180) < 1e-10).toBe(true);
    }
    expect(new Set(kindsIn("POINT").map((e) => read(e)!.entity.point.join())).size).toBeGreaterThan(100);
  });

  it("⚠⚠ RAY — start point and direction on all 9", () => {
    for (const e of kindsIn("RAY")) {
      const got = read(e)!.entity;
      expect(got.point.every((v, i) => agrees(v, of(e, "10", "20", "30")[i]!)), `${e.handle.toString(16)} point`).toBe(true);
      expect(got.vector.every((v, i) => agrees(v, of(e, "11", "21", "31")[i]!)), `${e.handle.toString(16)} vector`).toBe(true);
    }
  });

  it("⚠⚠ ELLIPSE — centre, semi-major axis, ratio and both angles on all 8", () => {
    for (const e of kindsIn("ELLIPSE")) {
      const got = read(e)!.entity;
      expect(got.point.every((v, i) => agrees(v, of(e, "10", "20", "30")[i]!)), `${e.handle.toString(16)} centre`).toBe(true);
      expect(got.vector.every((v, i) => agrees(v, of(e, "11", "21", "31")[i]!)), `${e.handle.toString(16)} axis`).toBe(true);
      expect(agrees(got.axisRatio, of(e, "40")[0]!), `${e.handle.toString(16)} ratio`).toBe(true);
      // ⚠ These two are ALREADY radians in the DXF — group 41/42 are eccentric
      // anomalies, unlike every other angle in this drawing. No conversion.
      expect(agrees(got.start, of(e, "41")[0]!), `${e.handle.toString(16)} start`).toBe(true);
      expect(agrees(got.end, of(e, "42")[0]!), `${e.handle.toString(16)} end`).toBe(true);
    }
    expect(kindsIn("ELLIPSE").every((e) => read(e)!.entity.axisRatio > 0)).toBe(true);
  });

  it("⚠⚠ SOLID — all four corners, in the entity's own plane", () => {
    /**
     * ⚠ Two of them, and they are the reason DXF's SOLID becomes a hatch in
     * Draft. The corners are `2RD` pairs with a separate elevation — **not
     * points**, which is why the DXF's 30/31/32/33 groups are not compared here.
     */
    for (const e of kindsIn("SOLID")) {
      const got = read(e)!.entity;
      expect(got.corners).toHaveLength(4);
      const want = [["10", "20"], ["11", "21"], ["12", "22"], ["13", "23"]];
      got.corners.forEach((corner, i) => {
        expect(corner.every((v, j) => agrees(v, +(e.groups[want[i]![j]!] ?? 0))), `${e.handle.toString(16)} corner ${i}`).toBe(true);
      });
    }
  });

  it("⚠⚠ and every one of the 295 ends exactly where its data stream does", () => {
    /**
     * ⚠ The completeness oracle across all five types at once. **These
     * prescriptions have fields no DXF record shows** — a POINT's thickness,
     * a CIRCLE's extrusion — and this is what verifies those were consumed.
     */
    const wrong = F.entities.filter((e) => read(e)!.dataEnd !== dwgDataStreamEnd(dataOf(e), R2010));
    expect(wrong.map((e) => `${e.kind} ${e.handle.toString(16)}`)).toEqual([]);
    expect(F.entities).toHaveLength(295);
  });

  it("⚠ XLINE has no instance here, so that branch has never met a file", () => {
    /**
     * ⚠ §20.4.43 is one line — *"Same as RAY (40) — except for type code"* — so
     * the branch is as safe as a branch can be without evidence. **It still has
     * none**, and this drawing has 9 RAYs and no XLINE at all.
     */
    expect(kindsIn("XLINE")).toHaveLength(0);
    expect(kindsIn("RAY").length).toBeGreaterThan(0);
  });
});
