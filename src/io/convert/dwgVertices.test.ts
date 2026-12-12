import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgPolyline, readDwgVertex } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-vertices-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-vertices-real.json")];

/**
 * ⚠⚠ **VERTEX, POLYLINE AND SEQEND — THE THREE CLASSES THAT ARE PARTS OF OTHER
 * RECORDS.**
 *
 * These are the reason a DXF record count and a Draft entity count cannot
 * agree: 84 VERTEX and 45 SEQEND records in a drawing with 38 polylines,
 * because **a POLYLINE's vertices are not in the polyline** — they are separate
 * objects, owned by handle through the polyline's handle stream and closed by a
 * SEQEND.
 *
 * ## ⚠⚠ THE ACCOUNTING CLOSES FROM THE DWG SIDE ALONE
 *
 * ```
 *   38 polylines own 84 vertices, once each, covering all 84
 *   45 SEQENDs = 38 (one per POLYLINE) + 7 (one per INSERT owning attributes)
 * ```
 *
 * ⚠ **Neither of those needs the DXF.** They are properties of the DWG's own
 * ownership graph, so they check the handle stream in a way the twin cannot —
 * and a handle read one position early breaks them immediately.
 *
 * ## ⚠ WHAT IS NOT TESTED HERE
 *
 * **This drawing has no 3D polylines and no 3D vertices** — 84 of type `0x0A`
 * and 38 of type `0x0F`, and none of `0x0B` or `0x10`. The 3D branches in
 * `readDwgVertex` and `readDwgPolyline` are written from the specification and
 * **have never met a file**, which is asserted below so the claim cannot drift.
 */

const F = fixture as unknown as {
  version: string;
  vertexObjects: string;
  vertices: {
    handle: number;
    at: number;
    length: number;
    point: number[];
    startWidth: number;
    endWidth: number;
    bulge: number;
    flags: number;
  }[];
  polylineObjects: string;
  polylines: {
    handle: number;
    at: number;
    length: number;
    flags: number;
    curveType: number;
    startWidth: number;
    endWidth: number;
    elevation: number;
  }[];
  seqends: number[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const VERTICES = fixture ? bytesOf(F.vertexObjects) : new Uint8Array(0);
const POLYLINES = fixture ? bytesOf(F.polylineObjects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(F.version) : false;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));
const readVertex = (v: (typeof F.vertices)[number]) => readDwgVertex(VERTICES.subarray(v.at, v.at + v.length), R2010, R2013);
const readPolyline = (p: (typeof F.polylines)[number]) => readDwgPolyline(POLYLINES.subarray(p.at, p.at + p.length), R2010, R2013);

describePrivate("⚠⚠ VERTEX — 84 of them", PRIVATE, () => {
  it("the fixture holds every one the census found", () => {
    expect(F.vertices).toHaveLength(84);
    expect(F.polylines).toHaveLength(38);
    expect(F.seqends).toHaveLength(45);
  });

  it("⚠⚠ point, widths, bulge and flags all agree — all 84", () => {
    /**
     * ⚠⚠ **A NEGATIVE START WIDTH IS NOT A WIDTH.** §20.4.11: *"If it's
     * negative, use the abs val for start AND end widths (and note that no end
     * width will be present). This is a compression trick."* **The sign of one
     * field decides whether the next field exists** — read it as an ordinary
     * width and the bulge, which decides whether the segment is a straight line
     * or an arc, comes from the wrong bits.
     */
    const wrong: string[] = [];
    for (const v of F.vertices) {
      const got = readVertex(v);
      if (!got || got.common.handle !== v.handle) {
        wrong.push(`${v.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      const { vertex } = got;
      if (!vertex.point.every((p, i) => agrees(p, v.point[i]!))) wrong.push(`${v.handle.toString(16)}: point ${vertex.point.join()} not ${v.point.join()}`);
      else if (!agrees(vertex.startWidth, v.startWidth) || !agrees(vertex.endWidth, v.endWidth)) wrong.push(`${v.handle.toString(16)}: widths ${vertex.startWidth},${vertex.endWidth} not ${v.startWidth},${v.endWidth}`);
      else if (!agrees(vertex.bulge, v.bulge)) wrong.push(`${v.handle.toString(16)}: bulge ${vertex.bulge} not ${v.bulge}`);
      else if (vertex.flags !== v.flags) wrong.push(`${v.handle.toString(16)}: flags ${vertex.flags} not ${v.flags}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠ and the vertices are real geometry, not 84 points at the origin", () => {
    /**
     * ⚠ **37 distinct points among 84 vertices**, which is fewer than half and
     * is correct: these polylines live inside block DEFINITIONS, and a block
     * drawn at several scales still has one definition — so identical local
     * coordinates recur by design. The first draft of this test guessed a
     * threshold of 40 and failed; **the guess was the defect, not the drawing.**
     */
    const points = F.vertices.map((v) => readVertex(v)!.vertex.point);
    expect(new Set(points.map((p) => p.join())).size, "the vertices are all the same point").toBe(37);
    expect(points.some((p) => p[0] !== 0 || p[1] !== 0)).toBe(true);
    /**
     * ⚠⚠ **EVERY BULGE IN THIS DRAWING IS ZERO**, so comparing bulges against
     * the twin shows only that both sides read zero — the arc-segment path is
     * NOT exercised by any value here. **The completeness oracle below is what
     * verifies the bulge at all**, by proving it was read from the right place.
     */
    expect(F.vertices.every((v) => readVertex(v)!.vertex.bulge === 0)).toBe(true);
  });
});

describePrivate("⚠⚠ POLYLINE — 38, and the ownership graph they define", PRIVATE, () => {
  it("⚠⚠ flags, curve type, widths and elevation agree on all 38", () => {
    const wrong: string[] = [];
    for (const p of F.polylines) {
      const got = readPolyline(p);
      if (!got || got.common.handle !== p.handle) {
        wrong.push(`${p.handle.toString(16)}: did not decode as its own handle`);
        continue;
      }
      const { polyline } = got;
      if (polyline.flags !== p.flags) wrong.push(`${p.handle.toString(16)}: flags ${polyline.flags} not ${p.flags}`);
      else if (polyline.curveType !== p.curveType) wrong.push(`${p.handle.toString(16)}: curve type ${polyline.curveType} not ${p.curveType}`);
      else if (!agrees(polyline.startWidth, p.startWidth) || !agrees(polyline.endWidth, p.endWidth)) wrong.push(`${p.handle.toString(16)}: widths`);
      else if (!agrees(polyline.elevation, p.elevation)) wrong.push(`${p.handle.toString(16)}: elevation ${polyline.elevation} not ${p.elevation}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ the 38 own exactly the 84 vertices, once each — an oracle the twin cannot give", () => {
    /**
     * ⚠⚠ **This checks the HANDLE STREAM, and nothing in the DXF could.** The
     * polylines' owned handles must be exactly the set of VERTEX handles, with
     * no duplicates and none missing. **A handle read one position early lands
     * on some other real object and breaks this immediately**, where a
     * coordinate check would not notice at all.
     */
    const owned = F.polylines.flatMap((p) => readPolyline(p)!.polyline.vertices);
    const vertexHandles = new Set(F.vertices.map((v) => v.handle));
    expect(owned).toHaveLength(84);
    expect(new Set(owned).size, "a vertex is owned twice").toBe(84);
    expect(owned.filter((h) => !vertexHandles.has(h)), "an owned handle is not a VERTEX").toEqual([]);
  });

  it("⚠⚠ and the 45 SEQENDs account for themselves: 38 + 7", () => {
    /**
     * ⚠ **SEQEND is not an entity — it closes one.** Every POLYLINE owns one,
     * and so does every INSERT that carries attributes. This drawing has 38 of
     * the former and 7 of the latter, and 38 + 7 = 45, which is exactly how many
     * SEQEND objects the object map holds.
     *
     * ⚠⚠ **Measured from the DWG's own ownership graph.** The DXF's 45 SEQEND
     * records are the same number arrived at from the other side.
     */
    const fromPolylines = F.polylines.map((p) => readPolyline(p)!.polyline.seqend);
    expect(new Set(fromPolylines).size, "two polylines share a SEQEND").toBe(38);
    const all = new Set(F.seqends);
    expect(all.size).toBe(45);
    expect(fromPolylines.filter((h) => !all.has(h)), "a polyline's SEQEND is not a SEQEND object").toEqual([]);
    // ⚠ The seven the polylines do not claim are the INSERTs that own attributes.
    expect(F.seqends.filter((h) => !fromPolylines.includes(h))).toHaveLength(7);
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
    const wrong = F.vertices.filter((v) => {
      const data = VERTICES.subarray(v.at, v.at + v.length);
      return readVertex(v)!.dataEnd !== dwgDataStreamEnd(data, R2010);
    });
    expect(wrong.map((v) => v.handle.toString(16))).toEqual([]);
  });

  it("⚠⚠ NEITHER 3D FORM occurs here, so neither 3D branch has ever met a file", () => {
    /**
     * ⚠ Written from the specification and untested. §20.4.17's 3D POLYLINE
     * shares a name with §20.4.16's and almost nothing else: **two raw bytes
     * that §20.4.17 says are "NOT DIRECTLY" the DXF groups they are labelled
     * with, and no geometry at all.** Asserting the absence keeps the claim from
     * drifting into "it works".
     */
    expect(F.vertices.every((v) => readVertex(v)!.common.type === 0x0a), "a 3D VERTEX appeared — the 3D branch is now live").toBe(true);
    expect(F.polylines.every((p) => readPolyline(p)!.common.type === 0x0f), "a 3D POLYLINE appeared — the 3D branch is now live").toBe(true);
  });
});
