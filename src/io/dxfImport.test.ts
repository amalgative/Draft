import { describe, expect, test } from "vitest";
import { importDxf, shoelace } from "./dxfImport";
import { exportDxf as exportAny } from "../engine/export/dxf";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type ArcEntity,
  type BlockRefEntity,
  type PolylineEntity,
  type PolyVertex,
  type TextEntity,
} from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { attributeValueOf } from "../engine/scene/blockGeometry";
import { pt, type Point } from "../engine/geometry/vec";
import { exactLoopArea } from "../engine/scene/regionArea";
import { canonicalNormal } from "../engine/geometry/plane";
import { coplanar } from "../engine/scene/entity";

/**
 * ⚠⚠ **Pinned to R12, because that is what this file is ABOUT.** `exportDxf`'s
 * default moved to R2000 on 2026-08-30 (spec.md §13.2), and every assertion
 * below describes an R12 output — the POLYLINE a spline becomes, the exploded
 * hatch, the lineweight loss. Letting them follow the default would not have
 * tested the new version; it would have deleted the old one's coverage and
 * called the deletion a pass.
 */
const exportDxf = (drawing: Parameters<typeof exportAny>[0]) => exportAny(drawing, "R12");


let seq = 0;
const ids = () => `i${++seq}`;

/** Build a minimal DXF from (code, value) pairs, as a real file would arrive. */
const dxf = (...pairs: (string | number)[]) => pairs.join("\r\n") + "\r\n";

describe("tolerance: a bad file is still worth opening", () => {
  test("bare LF line endings are accepted", () => {
    // Plenty of writers emit them despite the specification, and refusing those
    // files would exclude most of Unix.
    const text = ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "0", "0", "ENDSEC", "0", "EOF"].join("\n") + "\n";
    expect(importDxf(text, ids).entities).toHaveLength(1);
  });

  test("an unknown entity type is COUNTED, not fatal", () => {
    // Refusing to open a drawing because one entity in ten thousand is a 3DSOLID
    // is useless to the person who needs the other 9,999.
    //
    // This fixture used a SPLINE until SPLINE became readable, at which point it
    // was still passing and no longer testing what it said: a SPLINE with no
    // points is now a MALFORMED entity rather than an unknown TYPE, and those
    // are different things reached by different code. It then used a 3DSOLID
    // until 2026-09-24, when solids became readable too (`dxfSolidsSubset.test.ts`):
    // LIGHT is a type Draft genuinely has no equivalent for.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LIGHT", 8, "0",
      0, "LINE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 5,
      0, "ENDSEC", 0, "EOF",
    );
    const r = importDxf(text, ids);
    expect(r.entities).toHaveLength(1);
    expect(r.unsupported.get("LIGHT")).toBe(1);
  });

  test("a truncated file yields what it did contain", () => {
    const text = dxf(0, "SECTION", 2, "ENTITIES", 0, "LINE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 5);
    expect(importDxf(text, ids).entities).toHaveLength(1);
  });

  test("a POLYLINE missing its SEQEND does not swallow the rest of the file", () => {
    // The failure this prevents: everything after a malformed polyline silently
    // disappearing into it.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "POLYLINE", 8, "0", 66, 1, 70, 0,
      0, "VERTEX", 10, 0, 20, 0,
      0, "VERTEX", 10, 10, 20, 0,
      0, "CIRCLE", 8, "0", 10, 50, 20, 50, 40, 5,
      0, "ENDSEC", 0, "EOF",
    );
    const r = importDxf(text, ids);
    expect(r.entities.map((e) => e.type).sort()).toEqual(["circle", "polyline"]);
  });

  test("empty input produces an empty drawing, not an error", () => {
    const r = importDxf("", ids);
    expect(r.entities).toEqual([]);
    expect(r.layers.length).toBeGreaterThan(0); // layer 0 always exists
  });
});

describe("entity mapping", () => {
  test("LINE, CIRCLE and ARC read their geometry", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LINE", 8, "0", 10, 1, 20, 2, 11, 3, 21, 4,
      0, "CIRCLE", 8, "0", 10, 5, 20, 6, 40, 7,
      0, "ARC", 8, "0", 10, 0, 20, 0, 40, 5, 50, 0, 51, 90,
      0, "ENDSEC", 0, "EOF",
    );
    const [line, circle, arc] = importDxf(text, ids).entities;
    expect(line).toMatchObject({ type: "line", a: pt(1, 2), b: pt(3, 4) });
    expect(circle).toMatchObject({ type: "circle", center: pt(5, 6), radius: 7 });
    // Degrees in the file, radians in the kernel.
    expect((arc as ArcEntity).endAngle).toBeCloseTo(Math.PI / 2);
  });

  test("LWPOLYLINE reads parallel coordinate lists and keeps bulges", () => {
    // The X and Y lists are separate group codes repeated; reading them as one
    // interleaved stream is the classic way to get every vertex wrong.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LWPOLYLINE", 8, "0", 90, 3, 70, 1,
      10, 0, 20, 0,
      10, 10, 20, 0, 42, 0.5,
      10, 10, 20, 10,
      0, "ENDSEC", 0, "EOF",
    );
    const poly = importDxf(text, ids).entities[0] as PolylineEntity;
    expect(poly.type).toBe("polyline");
    expect(poly.vertices.map((v) => v.x)).toEqual([0, 10, 10]);
    expect(poly.vertices.map((v) => v.y)).toEqual([0, 0, 10]);
    expect(poly.closed).toBe(true);
  });

  test("an aligned TEXT reads its SECOND point, which is the real position", () => {
    // With group 72 or 73 present, point 10 is meaningless in DXF and point 11
    // carries the position. Reading 10 puts every centred label in the wrong place.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "TEXT", 8, "0", 10, 999, 20, 999, 40, 2.5, 1, "ROOM 101", 72, 1, 11, 25, 21, 30,
      0, "ENDSEC", 0, "EOF",
    );
    const t = importDxf(text, ids).entities[0] as TextEntity;
    expect(t.at).toEqual(pt(25, 30));
    expect(t.hAlign).toBe("center");
    expect(t.content).toBe("ROOM 101");
  });

  test("an unaligned TEXT reads its first point", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "TEXT", 8, "0", 10, 5, 20, 6, 40, 2.5, 1, "PLAIN",
      0, "ENDSEC", 0, "EOF",
    );
    expect((importDxf(text, ids).entities[0] as TextEntity).at).toEqual(pt(5, 6));
  });

  test("MTEXT's formatting codes are stripped and \\P becomes a newline", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "MTEXT", 8, "0", 10, 0, 20, 0, 40, 2.5, 1, "{\\fArial|b1;LEVEL 2\\PROOM 101}",
      0, "ENDSEC", 0, "EOF",
    );
    const t = importDxf(text, ids).entities[0] as TextEntity;
    expect(t.content).toBe("LEVEL 2\nROOM 101");
  });

  test("INSERT becomes a block reference", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "INSERT", 8, "0", 2, "DOOR", 10, 10, 20, 20, 41, 2, 50, 90,
      0, "ENDSEC", 0, "EOF",
    );
    const ref = importDxf(text, ids).entities[0] as BlockRefEntity;
    expect(ref.definitionId).toBe("DOOR");
    /**
     * ⚠⚠ **`{x: 2, y: 1}`, and the old `2` was encoding the defect.** The
     * fixture above writes `41, 2` and NO code 42 — and DXF defaults each of
     * 41/42/43 to 1 INDEPENDENTLY, so this insert really is scaled 2 in x and 1
     * in y. Draft used to read 41 and apply it to both axes, and this assertion
     * agreed with it.
     */
    expect(ref.scale).toEqual({ x: 2, y: 1 });
    expect(ref.rotation).toBeCloseTo(Math.PI / 2);
  });
});

describe("tables and blocks", () => {
  test("layers are created, including ones only entities mention", () => {
    // An entity naming a layer the TABLES section forgot would otherwise be
    // unrenderable — which happens in real files more often than it should.
    const text = dxf(
      0, "SECTION", 2, "TABLES",
      0, "LAYER", 2, "WALLS", 70, 0, 62, 1, 6, "CONTINUOUS",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES",
      0, "LINE", 8, "GHOST", 10, 0, 20, 0, 11, 1, 21, 1,
      0, "ENDSEC", 0, "EOF",
    );
    const r = importDxf(text, ids);
    const names = r.layers.map((l) => l.id);
    expect(names).toContain("WALLS");
    expect(names).toContain("GHOST");
  });

  test("a NEGATIVE colour index means the layer is off", () => {
    const text = dxf(
      0, "SECTION", 2, "TABLES",
      0, "LAYER", 2, "HIDDEN", 70, 0, 62, -1,
      0, "ENDSEC", 0, "EOF",
    );
    const layer = importDxf(text, ids).layers.find((l) => l.id === "HIDDEN")!;
    expect(layer.on).toBe(false);
  });

  test("block definitions are collected with their own entities", () => {
    const text = dxf(
      0, "SECTION", 2, "BLOCKS",
      0, "BLOCK", 2, "DOOR", 10, 0, 20, 0,
      0, "LINE", 8, "0", 10, 0, 20, 0, 11, 3, 21, 0,
      0, "ENDBLK",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES",
      0, "INSERT", 2, "DOOR", 10, 5, 20, 5,
      0, "ENDSEC", 0, "EOF",
    );
    const r = importDxf(text, ids);
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0].entities).toHaveLength(1);
    // And the definition's geometry did NOT leak into model space.
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0].type).toBe("blockref");
  });
});

describe("the round trip closes (plan.md Phase 3 exit)", () => {
  function original() {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer));
    d.add(makeCircle(d.nextId(), pt(50, 50), 25, d.activeLayer));
    d.add(
      makeArc(
        d.nextId(),
        { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
        d.activeLayer,
      ),
    );
    d.add(
      makePolyline(
        d.nextId(),
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 20, y: 0, bulge: 0.5 },
          { x: 20, y: 20, bulge: 0 },
        ],
        true,
        d.activeLayer,
      ),
    );
    d.add(makeText(d.nextId(), pt(5, 5), "GRID A", 2.5, d.activeLayer));
    return d;
  }

  test("geometry survives export and re-import", () => {
    const { text } = exportDxf(original());
    const back = importDxf(text, ids);

    const types = back.entities.map((e) => e.type).sort();
    expect(types).toEqual(["arc", "circle", "line", "polyline", "text"]);
    expect(back.skipped).toBe(0);
  });

  test("coordinates survive to full precision", () => {
    // The point of the exercise: a drawing that comes back a millimetre off is
    // not a round trip, it is a redraw.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(123.456789, -98.7654321), pt(0.0001, 1e5), d.activeLayer));

    const back = importDxf(exportDxf(d).text, ids);
    const line = back.entities[0];
    if (line.type !== "line") throw new Error("expected a line");
    expect(line.a.x).toBeCloseTo(123.456789, 6);
    expect(line.a.y).toBeCloseTo(-98.7654321, 6);
    expect(line.b.y).toBeCloseTo(1e5, 6);
  });

  test("a polyline's BULGE survives, so curved spans stay curved", () => {
    const back = importDxf(exportDxf(original()).text, ids);
    const poly = back.entities.find((e) => e.type === "polyline") as PolylineEntity;
    expect(poly.vertices.some((v) => Math.abs(v.bulge - 0.5) < 1e-6)).toBe(true);
    expect(poly.closed).toBe(true);
  });

  test("an arc keeps its sweep rather than being reversed", () => {
    // Degrees ↔ radians in both directions, with a convention that has to match
    // at both ends or the arc comes back as its complement.
    const back = importDxf(exportDxf(original()).text, ids);
    const arc = back.entities.find((e) => e.type === "arc") as ArcEntity;
    expect(arc.startAngle).toBeCloseTo(0);
    expect(arc.endAngle).toBeCloseTo(Math.PI / 2);
  });

  test("a block definition and its reference both survive", () => {
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "DOOR",
      name: "DOOR",
      basePoint: pt(0, 0),
      entities: [makeLine("k", pt(0, 0), pt(3, 0), "0")],
    });
    d.add({
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("DOOR", pt(10, 10), { scale: 2 }),
    });

    const back = importDxf(exportDxf(d).text, ids);
    expect(back.blocks.map((b) => b.id)).toContain("DOOR");
    const ref = back.entities.find((e) => e.type === "blockref") as BlockRefEntity;
    expect(ref.definitionId).toBe("DOOR");
    // The round-trip fixture writes 41 and 42, so this one is genuinely uniform.
    expect(ref.scale).toEqual({ x: 2, y: 2 });
  });

  test("layers survive with their on/off state", () => {
    const d = new Drawing("d1", "D");
    d.addLayer({
      id: "HIDDEN",
      name: "HIDDEN",
      color: "#ff0000",
      lineweight: 0.25,
      linetype: "Continuous",
      on: false,
      frozen: false,
      locked: false,
      plot: true,
    });
    const back = importDxf(exportDxf(d).text, ids);
    expect(back.layers.find((l) => l.id === "HIDDEN")?.on).toBe(false);
  });
});

describe("ELEVATION comes back too (spec.md §16.8)", () => {
  test("a Z ordinate is read, not dropped", () => {
    // The exporter has written group 30 since elevation shipped and nothing
    // read it, so a Draft drawing round-tripped through its own DXF came home
    // FLAT. Found by the entity-plane round trip rather than by anything
    // looking for it.
    const d = new Drawing("d1", "D");
    d.add({ ...makeCircle(d.nextId(), pt(4, 4), 3, d.activeLayer), elevation: 12.5 });
    d.add({
      ...makePolyline(d.nextId(), [
        { x: 0, y: 0, bulge: 0 },
        { x: 5, y: 0, bulge: 0 },
      ], false, d.activeLayer),
      elevation: 7,
    });
    const back = importDxf(exportDxf(d).text, (() => { let n = 0; return () => String(++n); })());
    expect(back.entities.find((e) => e.type === "circle")!.elevation).toBe(12.5);
    // A polyline keeps its elevation in group 38, which readers prefer to the
    // vertex Zs — so it needs its own branch and its own fixture.
    expect(back.entities.find((e) => e.type === "polyline")!.elevation).toBe(7);
  });

  test("a flat drawing still carries no field", () => {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    const back = importDxf(exportDxf(d).text, (() => { let n = 0; return () => String(++n); })());
    expect(back.entities[0].elevation).toBeUndefined();
  });

  test("a POLYLINE's elevation comes from group 38, not from its header point", () => {
    // Draft's own export writes both, so a round trip cannot tell them apart —
    // a fixture where the right answer and the wrong one coincide, and the
    // reason this needs a hand-written file. Foreign writers commonly leave the
    // header point at zero and put the elevation in 38 alone, which is why R12
    // readers prefer it.
    const dxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "POLYLINE", "8", "0", "66", "1",
      "10", "0", "20", "0", "30", "0",
      "38", "9.5", "70", "0",
      "0", "VERTEX", "8", "0", "10", "0", "20", "0",
      "0", "VERTEX", "8", "0", "10", "5", "20", "0",
      "0", "SEQEND", "8", "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const back = importDxf(dxf, (() => { let n = 0; return () => String(++n); })());
    expect(back.entities[0].elevation).toBe(9.5);
  });
});

describe("the ENTITY PLANE crosses DXF whole (spec.md §16.1, `plan.md` 4.10)", () => {
  /** A roof leaning 60° back from the plan, canonical so it compares exactly. */
  const ROOF = canonicalNormal({ x: 0, y: -Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) });

  test("group 210 goes out, comes back, and moves no coordinate", () => {
    // The argument `plan.md` 4.10 makes for choosing a NORMAL over a stored
    // frame, cashed: DXF keeps a planar entity's coordinates in the plane its
    // normal derives, by the same arbitrary axis algorithm Draft uses — so the
    // export is three numbers and the import reads them, with nothing in between
    // to invent an in-plane X and nothing to round. The COORDINATES are what
    // that buys, and they come back untouched.
    const d = new Drawing("d1", "D");
    d.add({ ...makeLine(d.nextId(), pt(0, 0), pt(10, 6), d.activeLayer), normal: ROOF });
    d.add({ ...makeCircle(d.nextId(), pt(4, 4), 3, d.activeLayer), normal: ROOF, elevation: 2 });

    const { text } = exportDxf(d);
    expect(text).toContain("210");
    const back = importDxf(text, (() => { let n = 0; return () => String(++n); })());

    const line = back.entities.find((e) => e.type === "line")!;
    const circle = back.entities.find((e) => e.type === "circle")!;
    expect((line as { b: { x: number; y: number } }).b).toEqual({ x: 10, y: 6 });
    expect((circle as { center: { x: number; y: number } }).center).toEqual({ x: 4, y: 4 });
    expect(circle.elevation).toBe(2);
    for (const axis of ["x", "y", "z"] as const) {
      expect(Math.abs(line.normal![axis] - ROOF[axis])).toBeLessThan(1e-9);
    }
  });

  test("COPLANARITY survives the round trip, which is the property that matters", () => {
    // A normal does NOT come back bit-identical: group 210 is written in fixed
    // notation to nine places, so a tilted plane lands within about 1e-10 of
    // where it left. §16.1 requires coplanarity to be EXACT, and it still is —
    // because two entities on one plane are written from one value and read back
    // as one value, so they agree with each other exactly even though neither
    // agrees exactly with what it was in memory.
    //
    // Nothing depends on the second kind of agreement, and raising the precision
    // for one group code would be a worse answer than saying so: a nano-radian
    // of tilt is far below anything a drafter can mean or a plotter can draw.
    const d = new Drawing("d1", "D");
    d.add({ ...makeLine(d.nextId(), pt(0, 0), pt(10, 6), d.activeLayer), normal: ROOF });
    d.add({ ...makeLine(d.nextId(), pt(0, 6), pt(10, 0), d.activeLayer), normal: ROOF });

    const back = importDxf(exportDxf(d).text, (() => { let n = 0; return () => String(++n); })());
    const [a, b] = back.entities;
    expect(a.normal).toEqual(b.normal);
    expect(coplanar(a, b)).toBe(true);
  });

  test("a FLAT drawing's DXF is untouched — no 210 anywhere", () => {
    // The same rule the field itself follows and the reason it is sparse: a 2D
    // drawing's file must not change because tilted planes became possible.
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    expect(exportDxf(d).text).not.toContain("210");
  });

  test("an OMITTED 230 defaults to 1, which is the format's own default", () => {
    // A writer emitting 210/220 without 230 is unusual and legal, and the
    // default is what makes a partial extrusion mean "mostly up" rather than
    // "flat on its side". Reading it as zero turns a 27° slope into a wall.
    const dxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "0",
      "10", "0", "20", "0", "11", "5", "21", "5",
      "210", "0", "220", "0.5",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const back = importDxf(dxf, (() => { let n = 0; return () => String(++n); })());
    const n = back.entities[0].normal!;
    expect(n.z).toBeGreaterThan(0.85);
    expect(Math.abs(n.y - 0.4472136)).toBeLessThan(1e-6);
  });

  test("an explicit +Z extrusion imports as NO field, not as a plane", () => {
    // Plenty of writers emit 210 as (0, 0, 1) for ordinary flat geometry.
    // Storing it would make every imported entity carry a field, and — worse —
    // would make `isOnWorldPlane`'s cheap read miss the fast path on a drawing
    // that never left the plan.
    const dxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "0",
      "10", "0", "20", "0", "30", "0",
      "11", "5", "21", "5", "31", "0",
      "210", "0", "220", "0", "230", "1",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const back = importDxf(dxf, (() => { let n = 0; return () => String(++n); })());
    expect(back.entities[0].normal).toBeUndefined();
  });
});

describe("what a file says about an object, not only about its layer", () => {
  test("an entity's OWN linetype (group 6) is read, in Draft's spelling", () => {
    // ⚠ Read only from the LAYER table before, so a file saying `6 HIDDEN` on a
    // line handed back a line with no override — INCLUDING a file Draft had just
    // written, which is how it was found. The name is normalised because DXF
    // spells them upper case and Draft's own are mixed: a round trip must not
    // leave `HIDDEN` sitting in the properties panel.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LINE", 8, "0", 6, "HIDDEN", 10, 0, 20, 0, 11, 5, 21, 5,
      0, "ENDSEC", 0, "EOF",
    );
    expect(importDxf(text, ids).entities[0].linetype).toBe("Hidden");
  });

  test("BYLAYER on the entity stays inherited rather than becoming a name", () => {
    // The vacuity guard: a reader that took group 6 literally would give every
    // entity in most files an override spelled "BYLAYER", which resolves to
    // nothing and quietly beats the layer's real linetype.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LINE", 8, "0", 6, "BYLAYER", 10, 0, 20, 0, 11, 5, 21, 5,
      0, "ENDSEC", 0, "EOF",
    );
    expect(importDxf(text, ids).entities[0].linetype).toBe("ByLayer");
  });

  test("an unknown linetype name is KEPT as written", () => {
    // A name Draft has no pattern for still says what the drawing meant, and
    // dropping it would lose the one place that record exists.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LINE", 8, "0", 6, "ZIGZAG", 10, 0, 20, 0, 11, 5, 21, 5,
      0, "ENDSEC", 0, "EOF",
    );
    expect(importDxf(text, ids).entities[0].linetype).toBe("ZIGZAG");
  });
});

describe("attributes arrive with their references (§7.4)", () => {
  test("an INSERT's ATTRIB run becomes the reference's values", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "INSERT", 8, "0", 2, "TAG", 10, 5, 20, 5, 66, 1,
      0, "ATTRIB", 8, "0", 10, 6, 20, 6, 40, 2.5, 1, "204", 2, "ROOM",
      0, "SEQEND", 8, "0",
      0, "ENDSEC", 0, "EOF",
    );
    const back = importDxf(text, ids);
    expect(back.entities).toHaveLength(1);
    expect((back.entities[0] as BlockRefEntity).attributes).toEqual({ ROOM: "204" });
    // The run must be CONSUMED, not counted as junk: an ATTRIB is not an entity
    // type Draft lacks, and reporting it as unsupported would send whoever reads
    // that report looking for a feature that exists.
    expect(back.unsupported.size).toBe(0);
    expect(back.skipped).toBe(0);
  });

  test("a missing 66 flag does not lose the values", () => {
    // Writers disagree about whether 66 is required, and a value that reached the
    // file must not be lost to a flag about the file.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "INSERT", 8, "0", 2, "TAG", 10, 5, 20, 5,
      0, "ATTRIB", 8, "0", 10, 6, 20, 6, 40, 2.5, 1, "204", 2, "ROOM",
      0, "SEQEND", 8, "0",
      0, "ENDSEC", 0, "EOF",
    );
    const back = importDxf(text, ids);
    expect((back.entities[0] as BlockRefEntity).attributes).toEqual({ ROOM: "204" });
  });

  test("an ATTRIB run with no SEQEND does not swallow what follows", () => {
    // POLYLINE's rule, and for the same reason: a malformed run must cost its own
    // values, never the rest of the drawing.
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "INSERT", 8, "0", 2, "TAG", 10, 5, 20, 5, 66, 1,
      0, "ATTRIB", 8, "0", 10, 6, 20, 6, 40, 2.5, 1, "204", 2, "ROOM",
      0, "LINE", 8, "0", 10, 0, 20, 0, 11, 5, 21, 5,
      0, "ENDSEC", 0, "EOF",
    );
    const back = importDxf(text, ids);
    expect(back.entities.map((e) => e.type)).toEqual(["blockref", "line"]);
    expect((back.entities[0] as BlockRefEntity).attributes).toEqual({ ROOM: "204" });
  });

  test("an ATTDEF becomes a text carrying its TAG and its modes", () => {
    const text = dxf(
      0, "SECTION", 2, "BLOCKS",
      0, "BLOCK", 8, "0", 2, "TAG", 70, 0, 10, 0, 20, 0, 3, "TAG",
      0, "ATTDEF", 8, "0", 10, 1, 20, 1, 40, 2.5, 1, "101", 3, "ROOM", 2, "ROOM", 70, 3,
      0, "ENDBLK", 8, "0",
      0, "ENDSEC", 0, "EOF",
    );
    const child = importDxf(text, ids).blocks[0].entities[0] as TextEntity;
    expect(child.tag).toBe("ROOM");
    expect(child.content).toBe("101"); // the DEFAULT, which is what a definition holds
    expect(child.attInvisible).toBe(true);
    expect(child.attMode).toBe("constant");
  });

  test("a stray ATTRIB with no INSERT is counted, not reported as unsupported", () => {
    const text = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "ATTRIB", 8, "0", 10, 0, 20, 0, 40, 2.5, 1, "x", 2, "T",
      0, "ENDSEC", 0, "EOF",
    );
    const back = importDxf(text, ids);
    expect(back.entities).toHaveLength(0);
    expect(back.skipped).toBe(1);
    expect(back.unsupported.size).toBe(0);
  });

  test("Draft's own export round-trips its attributes and its overrides", () => {
    // ⚠ The reason both halves of this landed together: the writer emitting
    // ATTDEF and ATTRIB while the reader called them unsupported would have been
    // a file Draft could write and not read.
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "TAG",
      name: "TAG",
      basePoint: pt(0, 0),
      entities: [makeText("t", pt(1, 1), "101", 2.5, "0", { tag: "ROOM" })],
    });
    d.add({
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("TAG", pt(5, 5), { attributes: { ROOM: "204" } }),
    });
    d.add({ ...makeLine(d.nextId(), pt(0, 0), pt(10, 0), "0"), linetype: "Hidden" });

    const back = importDxf(exportDxf(d).text, ids);
    const ref = back.entities.find((e) => e.type === "blockref") as BlockRefEntity;
    /**
     * ⚠⚠ **Asserted through `attributeValueOf`, not against the map's KEYS.**
     * The values are keyed by PLACEHOLDER now rather than by tag, so this read
     * `{ ROOM: "204" }` and now reads `{ i1: "204" }` — a generated id, which is
     * not a thing a test should pin. What the round trip is really about is that
     * the placeholder still draws "204", and `attributeValueOf` is the one line
     * both the renderer and the DXF writer ask.
     *
     * ⚠ The previous assertion was a proxy for that and stopped being one the
     * moment the key changed. This is the same correction the unit-frame test
     * needed: assert the property the code guarantees, not a literal that
     * happened to equal it.
     */
    const placeholder = back.blocks[0].entities[0] as TextEntity;
    expect(attributeValueOf(placeholder, ref)).toBe("204");
    expect(Object.values(ref.attributes ?? {})).toEqual(["204"]);
    expect(back.entities.find((e) => e.type === "line")!.linetype).toBe("Hidden");
    expect((back.blocks[0].entities[0] as TextEntity).tag).toBe("ROOM");
    expect(back.unsupported.size).toBe(0);
    expect(back.skipped).toBe(0);
  });
});

/**
 * POINT (spec.md §5.7, §13.2).
 *
 * ⚠⚠ **Its place in this repo's DXF priority table was a WHOLE-FILE count, and
 * the corrected one changes what this import is FOR.** Measured per section
 * across the three real drawings in `~/Dev/Test files/CAD/`: the ENTITIES section
 * holds **zero** points and all 108 / 252 / 12 of them are inside **BLOCK
 * DEFINITIONS**. So this restores no model-space geometry — it restores the SNAP
 * TARGETS inside every block that has one, wherever that block is inserted. A
 * door block whose hinge point vanished on import is a block a drafter cannot
 * snap to, and nothing on screen says why.
 *
 * ⚠ Verified against the real files before this test was written: 108, 252 and
 * 12 points now arrive inside `blocks`, none in `entities`, and POINT no longer
 * appears in `unsupported` — the same three numbers it used to be counted under.
 */
describe("POINT", () => {
  test("a point in the ENTITIES section imports where the file puts it", () => {
    const r = importDxf(
      dxf("0", "SECTION", "2", "ENTITIES",
          "0", "POINT", "8", "A-ANNO", "10", "3.5", "20", "-2.25", "30", "0",
          "0", "ENDSEC", "0", "EOF"),
      ids,
    );
    expect(r.entities).toHaveLength(1);
    const p = r.entities[0] as { type: string; at: { x: number; y: number }; layerId: string };
    expect(p.type).toBe("point");
    expect(p.at).toEqual({ x: 3.5, y: -2.25 });
    expect(p.layerId).toBe("A-ANNO");
    expect(r.unsupported.size).toBe(0);
    expect(r.skipped).toBe(0);
  });

  /** ⚠ The case that actually occurs — every real POINT is in a block. */
  test("a point inside a BLOCK definition reaches that block", () => {
    const r = importDxf(
      dxf("0", "SECTION", "2", "BLOCKS",
          "0", "BLOCK", "2", "HINGE", "10", "0", "20", "0",
          "0", "POINT", "8", "0", "10", "1", "20", "2",
          "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "4", "21", "0",
          "0", "ENDBLK",
          "0", "ENDSEC", "0", "EOF"),
      ids,
    );
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0].entities.map((e) => e.type)).toEqual(["point", "line"]);
    expect((r.blocks[0].entities[0] as { at: { x: number; y: number } }).at).toEqual({ x: 1, y: 2 });
    // ⚠ And NOT in model space as well, which is what a sink chosen per-record
    // rather than per-section would do.
    expect(r.entities).toHaveLength(0);
    expect(r.unsupported.size).toBe(0);
  });

  test("POINT is no longer counted as unsupported", () => {
    const r = importDxf(
      dxf("0", "SECTION", "2", "ENTITIES", "0", "POINT", "10", "0", "20", "0", "0", "ENDSEC", "0", "EOF"),
      ids,
    );
    expect([...r.unsupported.keys()]).not.toContain("POINT");
  });
});

/**
 * ATTDEF — §7.4's attribute DEFINITIONS (spec.md §13.2).
 *
 * ⚠⚠ **AN ATTDEF IS DEFINED BY ITS TAG, NOT BY ITS DEFAULT VALUE**, and reading
 * it the other way dropped exactly the definitions that matter most: a field
 * defined EMPTY and filled per insert is the ordinary case, and it is what a
 * title block is.
 *
 * ⚠ Measured across the three real drawings in `~/Dev/Test files/CAD/`: they hold
 * **81 / 105 / 102** ATTDEFs, every one with a tag, of which **28 / 40 / 40**
 * state an empty group 1 — precisely the counts this importer was reporting as
 * `unsupported`. Two thirds already imported; the empty-defaulted third did not.
 * After the fix all 81 / 105 / 102 arrive and ATTDEF is gone from `unsupported`.
 *
 * ⚠⚠ **The failure was LOUD AND MIS-ATTRIBUTED, exactly like group code 70 on
 * DIMENSION.** `unsupported` reported ATTDEF honestly, so this repo's own
 * priority table read it as "Draft has no attribute-definition import" — when
 * Draft has had one all along and was losing a third of them. A block whose
 * fields arrive missing gives `ATTEDIT` nothing to ask for and `ATTEXTRACT`
 * nothing to extract, on the title blocks §7.4 exists for.
 */
describe("ATTDEF", () => {
  const attdef = (...extra: (string | number)[]) =>
    dxf("0", "SECTION", "2", "BLOCKS",
        "0", "BLOCK", "2", "TITLEBLOCK", "10", "0", "20", "0",
        "0", "ATTDEF", "8", "0", "10", "1", "20", "2", "40", "0.25", ...extra,
        "0", "ENDBLK", "0", "ENDSEC", "0", "EOF");

  test("a definition with an EMPTY default value still imports, tag and all", () => {
    // Group 1 present and empty — which is how the reference application writes
    // an unfilled field.
    const r = importDxf(attdef("1", "", "3", "Project name", "2", "PROJECT"), ids);
    expect([...r.unsupported.keys()]).not.toContain("ATTDEF");
    expect(r.skipped).toBe(0);
    const [def] = r.blocks[0].entities as unknown as { type: string; tag?: string; content: string }[];
    expect(def.type).toBe("text");
    expect(def.tag).toBe("PROJECT");
    expect(def.content).toBe("");
  });

  test("a definition with NO group 1 at all imports too", () => {
    const r = importDxf(attdef("2", "REVISION"), ids);
    expect(r.blocks[0].entities).toHaveLength(1);
    expect((r.blocks[0].entities[0] as unknown as { tag?: string }).tag).toBe("REVISION");
  });

  test("its default value and modes are still read when it has them", () => {
    // 70 = 1|8 → invisible, preset.
    const r = importDxf(attdef("1", "N/A", "2", "SHEET", "70", "9"), ids);
    const def = r.blocks[0].entities[0] as unknown as {
      content: string; tag?: string; attInvisible?: boolean; attMode?: string;
    };
    expect(def.content).toBe("N/A");
    expect(def.tag).toBe("SHEET");
    expect(def.attInvisible).toBe(true);
    expect(def.attMode).toBe("preset");
  });

  /**
   * ⚠ **The guard that must NOT have been widened.** A TEXT or an MTEXT with no
   * content is still nothing to draw — only a TAG rescues an empty record, and a
   * TEXT has none.
   */
  test("an empty TEXT is still nothing, and an untagged empty ATTDEF too", () => {
    const empty = importDxf(
      dxf("0", "SECTION", "2", "ENTITIES", "0", "TEXT", "10", "0", "20", "0", "1", "", "0", "ENDSEC", "0", "EOF"),
      ids,
    );
    expect(empty.entities).toHaveLength(0);
    // No group 2, no content: there is no field here and nothing to draw.
    const untagged = importDxf(attdef("1", ""), ids);
    expect(untagged.blocks[0].entities).toHaveLength(0);
  });

  /**
   * ⚠⚠ **The ROUND TRIP was broken by this, and Draft's own writer is at both
   * ends.** `exportDxf` writes a tagged text as an ATTDEF with group 1 carrying
   * the content — empty when the field is unfilled — so a Draft drawing whose
   * title block had an empty field lost that field on its own export/import.
   */
  test("a Draft attribute definition with an empty default survives a round trip", () => {
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "TITLEBLOCK",
      name: "TITLEBLOCK",
      basePoint: pt(0, 0),
      entities: [makeText("t", pt(1, 1), "", 2.5, "0", { tag: "PROJECT" })],
    });
    const back = importDxf(exportDxf(d).text, ids);
    const def = back.blocks[0].entities[0] as unknown as { tag?: string; content: string };
    expect(def.tag).toBe("PROJECT");
    expect(def.content).toBe("");
    expect([...back.unsupported.keys()]).not.toContain("ATTDEF");
  });
});

/**
 * XLINE and RAY — §5.9's construction lines (spec.md §13.2).
 *
 * ⚠⚠ **They were refused for a limit in Draft's own EXPORT.** R12 has neither, so
 * `exportDxf` drops both and says so — correctly. But this importer's header
 * states the opposite posture for READING, and it is the reason SPLINE and
 * ELLIPSE are read: refusing a thing Draft represents perfectly well because of a
 * limit at the other end is a strange thing to do to the person opening the file.
 * `XLineEntity` has carried a `ray` flag the whole time.
 *
 * ⚠ Scoped from the files: `basement_v1.dxf` holds **9 RAYs, all inside BLOCK
 * definitions**, on a layer called `CL` with direction (0, 1) — centre lines in a
 * symbol, which is what §5.9 is for.
 */
describe("XLINE and RAY", () => {
  const line = (type: string, ...extra: (string | number)[]) =>
    dxf("0", "SECTION", "2", "ENTITIES",
        "0", type, "8", "CL", "10", "249.375", "20", "1.5", "30", "0", ...extra,
        "0", "ENDSEC", "0", "EOF");

  test("a RAY imports as a one-ended construction line", () => {
    const r = importDxf(line("RAY", "11", "0", "21", "1", "31", "0"), ids);
    expect([...r.unsupported.keys()]).not.toContain("RAY");
    const x = r.entities[0] as unknown as { type: string; at: Point; dir: Point; ray?: boolean; layerId: string };
    expect(x.type).toBe("xline");
    expect(x.at).toEqual({ x: 249.375, y: 1.5 });
    expect(x.dir).toEqual({ x: 0, y: 1 });
    expect(x.ray).toBe(true);
    expect(x.layerId).toBe("CL");
  });

  /** ⚠ Sparse, as `xlineCommands` writes it — an XLINE says nothing about rays. */
  test("an XLINE imports with no ray flag at all", () => {
    const r = importDxf(line("XLINE", "11", "1", "21", "0"), ids);
    const x = r.entities[0] as unknown as { ray?: boolean };
    expect(x.ray).toBeUndefined();
    expect("ray" in (x as object)).toBe(false);
  });

  /**
   * ⚠⚠ **Group 11 is a DIRECTION, not a second point.** Reading it as a point —
   * the one difference from LINE — would put every construction line through the
   * origin, which on a symbol full of centre lines looks like a starburst.
   */
  test("group 11 is read as a direction and normalised", () => {
    const r = importDxf(line("XLINE", "11", "3", "21", "4"), ids);
    const x = r.entities[0] as unknown as { at: Point; dir: Point };
    expect(x.at).toEqual({ x: 249.375, y: 1.5 });
    expect(x.dir.x).toBeCloseTo(0.6, 12);
    expect(x.dir.y).toBeCloseTo(0.8, 12);
  });

  /**
   * ⚠ **SKIPPED, not unsupported** — Draft supports RAY; this one record is
   * malformed. That distinction did not exist when this test was written: it
   * asserted `unsupported.get("RAY")` and said in a comment that the message was
   * wrong. `toEntity` answers three ways now.
   */
  test("a zero direction names no line, and is skipped rather than guessed", () => {
    const r = importDxf(line("RAY", "11", "0", "21", "0"), ids);
    expect(r.entities).toHaveLength(0);
    expect(r.skipped).toBe(1);
    expect(r.unsupported.has("RAY")).toBe(false);
  });
});

/**
 * LEADER — R13's plain leader, as §8.11's leader dimension (spec.md §13.2).
 *
 * ⚠ Draft already had the target, built for MULTILEADER. Scoped from the files:
 * 2 in each of the three real drawings, all in ENTITIES, **every one with exactly
 * 3 vertices** (code 76) — arrow, bend, then the far end of the landing, which is
 * Draft's model exactly.
 */
describe("LEADER", () => {
  const leader = (...verts: number[][]) =>
    dxf("0", "SECTION", "2", "ENTITIES",
        "0", "LEADER", "8", "A-ANNO", "3", "Standard", "76", verts.length,
        ...verts.flatMap(([x, y]) => ["10", String(x), "20", String(y), "30", "0"]),
        "0", "ENDSEC", "0", "EOF");

  const only = (text: string) => {
    const r = importDxf(text, ids);
    expect([...r.unsupported.keys()]).not.toContain("LEADER");
    return r.entities[0] as unknown as {
      type: string; dimType: string; origin1: Point; origin2: Point;
      textOverride?: string; overrides?: Record<string, number>;
    };
  };

  test("three vertices are arrow, bend and the far end of the landing", () => {
    const d = only(leader([-900, 34], [-886, 44.428], [-874, 44.428]));
    expect(d.type).toBe("dimension");
    expect(d.dimType).toBe("leader");
    expect(d.origin1).toEqual({ x: -900, y: 34 });
    expect(d.origin2).toEqual({ x: -886, y: 44.428 });
    // ⚠ The landing is the LAST span, and rides as an override for the same
    // reason MULTILEADER's does — the file states it and the style would not.
    expect(d.overrides?.leaderLanding).toBeCloseTo(12, 9);
  });

  test("two vertices give an arrow and a bend and no landing override", () => {
    const d = only(leader([0, 0], [10, 10]));
    expect(d.origin1).toEqual({ x: 0, y: 0 });
    expect(d.origin2).toEqual({ x: 10, y: 10 });
    expect(d.overrides?.leaderLanding).toBeUndefined();
  });

  /**
   * ⚠⚠ **A LEADER's NOTE IS NOT IN THIS RECORD** — DXF keeps it in a separate
   * MTEXT the leader points at through code 340, and none of the six real ones
   * carries a 340. So it imports text-less and any note arrives as its own text
   * entity. ⚠ Empty rather than ABSENT: §8.11 reads an absent override as "just
   * the measurement", and a leader measures nothing.
   */
  test("it imports text-less, with an empty override rather than an absent one", () => {
    expect(only(leader([0, 0], [1, 1])).textOverride).toBe("");
  });

  test("a leader with one vertex is not a leader", () => {
    const r = importDxf(leader([0, 0]), ids);
    expect(r.entities).toHaveLength(0);
  });
});

/**
 * SOLID — a filled triangle or quadrilateral, as a SOLID-pattern hatch
 * (spec.md §7.6, §13.2).
 *
 * ⚠ Scoped from the files: 1 / 2 / 2, every one inside a BLOCK definition, and
 * all of them triangles — arrowheads in symbols.
 */
describe("SOLID", () => {
  const solid = (...corners: number[][]) =>
    dxf("0", "SECTION", "2", "ENTITIES",
        "0", "SOLID", "8", "0",
        ...corners.flatMap(([x, y], i) => [String(10 + i), String(x), String(20 + i), String(y)]),
        "0", "ENDSEC", "0", "EOF");

  const loopOf = (text: string) => {
    const r = importDxf(text, ids);
    expect([...r.unsupported.keys()]).not.toContain("SOLID");
    const h = r.entities[0] as unknown as { type: string; patternName: string; loops: Point[][] };
    expect(h.type).toBe("hatch");
    expect(h.patternName).toBe("SOLID");
    return h.loops[0];
  };

  const area = (l: readonly Point[]) => {
    let a = 0;
    for (let i = 0; i < l.length; i++) {
      const p = l[i], q = l[(i + 1) % l.length];
      a += p.x * q.y - q.x * p.y;
    }
    return Math.abs(a / 2);
  };

  /**
   * ⚠⚠ **THE CORNER ORDER IS 10, 11, 13, 12 — NOT 10, 11, 12, 13.** The format's
   * own quirk, and the whole hazard of this entity: read in numeric order the
   * quad crosses itself, and **a bowtie still fills, still selects and still
   * looks like a filled shape at a glance.** This square has area 100 read
   * correctly and encloses ZERO read in numeric order, so the assertion cannot
   * pass on the wrong one.
   */
  test("the fourth and third corners are swapped, and a bowtie is what that costs", () => {
    const loop = loopOf(solid([0, 0], [10, 0], [0, 10], [10, 10]));
    expect(loop).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
    expect(area(loop)).toBeCloseTo(100, 9);
  });

  /**
   * ⚠ **A repeated fourth corner is how DXF spells a TRIANGLE**, and it is
   * dropped rather than stored: a loop with a repeated point carries a
   * zero-length edge for every consumer downstream. All five real ones are
   * triangles — this is the arrowhead out of `basement_v1.dxf`.
   */
  test("a repeated corner means a triangle, and is not kept as a fourth point", () => {
    const loop = loopOf(solid([-1.25, 0.2734375], [0, 0], [-1.25, -0.2734375], [-1.25, -0.2734375]));
    expect(loop).toHaveLength(3);
    expect(loop[0]).toEqual({ x: -1.25, y: 0.2734375 });
    expect(loop[1]).toEqual({ x: 0, y: 0 });
    expect(loop[2]).toEqual({ x: -1.25, y: -0.2734375 });
  });

  /** ⚠ AREA, not point count — three collinear corners are still three points. */
  test("a SOLID enclosing nothing is not imported", () => {
    const r = importDxf(solid([0, 0], [5, 0], [10, 0], [10, 0]), ids);
    expect(r.entities).toHaveLength(0);
  });
});

/**
 * ⚠⚠ **`unsupported` AND `skipped` ARE DIFFERENT ANSWERS, and they were one.**
 *
 * `toEntity` returned a single `null` for "Draft has no equivalent for this
 * TYPE" and for "this RECORD is broken", and the driver reported both as
 * unsupported. So a malformed LWPOLYLINE told the drafter *"LWPOLYLINE entities
 * are not supported"*, which is false — and `splineFrom`'s own comment claimed
 * malformed splines were "SKIPPED and counted" while describing behaviour the
 * module did not have. Two tests in `dxfCurves.test.ts` had SKIPPED in their
 * NAMES and `unsupported` in their assertions.
 *
 * ⚠⚠ **This map is what this repo builds its DXF priority order from, and it
 * mis-attributed FOUR entity types in one day** — ATTDEF, XLINE/RAY, LEADER and
 * SOLID were every one of them already possible while sitting in it. The
 * honest-looking report is what stopped anyone opening the case.
 *
 * ⚠ Which answer each refusal is was decided PER CASE and not by a rule. The two
 * that stay `unsupported` are the interesting ones, and both are below.
 */
describe("unsupported versus skipped", () => {
  test("a type Draft has no case for is UNSUPPORTED", () => {
    const r = importDxf(
      dxf(0, "SECTION", 2, "ENTITIES", 0, "LIGHT", 8, "0", 0, "ENDSEC", 0, "EOF"),
      ids,
    );
    expect(r.unsupported.get("LIGHT")).toBe(1);
    expect(r.skipped).toBe(0);
  });

  /**
   * ⚠ **A DIMENSION SUBTYPE Draft refuses stays UNSUPPORTED**, and that is the
   * decision this split had to preserve. Type 2, the TWO-LINE angular, is read
   * since 0.6.7 (`dxfDimensionAngles.test.ts`); what is still refused AND
   * COUNTED under it is Draft's own 0.6.5 export of a 3-point angular, which
   * put the vertex in 10 and 15 and left out the arc point that chose the
   * sweep. "Draft cannot represent this" — not "broken". (Until 2026-10-02
   * radius, diameter, ordinate and the 3-point angular were refused too;
   * ezdxf's own records are their witness now —
   * `dxfDimensionKindsImport.test.ts`.)
   */
  test("a dimension subtype Draft refuses stays UNSUPPORTED, not skipped", () => {
    // 70 = 2 | 32 → angular, with the block-reference bit real files carry,
    // and the 0.6.5 writer's vertex in both 10 and 15.
    const r = importDxf(
      dxf(0, "SECTION", 2, "ENTITIES",
          0, "DIMENSION", 8, "0", 70, 34, 10, 0, 20, 0, 13, 0, 23, 0, 14, 5, 24, 5, 15, 0, 25, 0,
          0, "ENDSEC", 0, "EOF"),
      ids,
    );
    expect(r.unsupported.get("DIMENSION")).toBe(1);
    expect(r.skipped).toBe(0);
  });

  /**
   * ⚠⚠ **The half that was wrong.** Draft reads LWPOLYLINE, ELLIPSE, SPLINE and
   * RAY perfectly well; a record of one of them that does not describe geometry
   * is BROKEN, and saying its type is unsupported is a false statement to the
   * one person who might act on it.
   */
  test("a broken record of a type Draft DOES read is SKIPPED, and never named", () => {
    const r = importDxf(
      dxf(0, "SECTION", 2, "ENTITIES",
          0, "LWPOLYLINE", 8, "0", 90, 1, 10, 0, 20, 0,
          0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 0, 21, 0, 40, 0.5,
          0, "RAY", 8, "0", 10, 0, 20, 0, 11, 0, 21, 0,
          0, "INSERT", 8, "0", 10, 0, 20, 0,
          0, "ENDSEC", 0, "EOF"),
      ids,
    );
    expect(r.entities).toHaveLength(0);
    expect(r.skipped).toBe(4);
    // ⚠ The point of the whole change: none of these types is DEFAMED.
    expect([...r.unsupported.keys()]).toEqual([]);
  });

  test("one file can report both, and they do not contaminate each other", () => {
    const r = importDxf(
      dxf(0, "SECTION", 2, "ENTITIES",
          0, "LIGHT", 8, "0",
          0, "ELLIPSE", 8, "0", 10, 0, 20, 0, 11, 0, 21, 0, 40, 0.5,
          0, "LINE", 8, "0", 10, 0, 20, 0, 11, 1, 21, 1,
          0, "ENDSEC", 0, "EOF"),
      ids,
    );
    expect(r.entities).toHaveLength(1);
    expect(r.unsupported.get("LIGHT")).toBe(1);
    expect(r.unsupported.has("ELLIPSE")).toBe(false);
    expect(r.skipped).toBe(1);
  });
});

/**
 * VIEWPORT and §9's SHEETS (spec.md §9, §13.2).
 *
 * ⚠ Draft has viewports, so this is not a missing concept — the work was that
 * `DxfImportResult` had no LAYOUT channel at all, and a `Layout` owns its
 * geometry in its own `EntitySpace`.
 *
 * ⚠ Measured against the real drawings: sheets of 11 × 8.5, 17 × 11 and 36 × 24
 * in inches, with viewport scales of 1:246.49, **1:48.00 exactly** — which is
 * `1/4" = 1'-0"` — and 1:49.14. No paper-space geometry reaches model space and
 * no `*Paper_Space*` block definition survives.
 */
describe("VIEWPORT and sheets", () => {
  /** A file with one sheet: LAYOUT in OBJECTS, its block record, its entities. */
  const sheetFile = (...extra: (string | number)[]) =>
    dxf(
      0, "SECTION", 2, "HEADER",
      // ⚠ Two variables, deliberately: the FIRST 70 in the header belongs to
      // `$LUNITS`, so a reader taking "the header's code 70" gets 4 here and
      // reads the paper as unitless. That is the defect this fixture pins.
      9, "$LUNITS", 70, 4,
      9, "$INSUNITS", 70, 1,
      0, "ENDSEC",
      0, "SECTION", 2, "TABLES",
      0, "BLOCK_RECORD", 5, "AA", 2, "*Paper_Space",
      0, "ENDSEC",
      0, "SECTION", 2, "OBJECTS",
      0, "LAYOUT",
      100, "AcDbPlotSettings", 1, "SomePageSetup", 44, 279.4, 45, 431.8, 73, 1,
      100, "AcDbLayout", 1, "11x17", 330, "AA",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES",
      ...extra,
      0, "ENDSEC", 0, "EOF",
    );

  /** The drafter's viewport: a window at 1:48 onto a point far off in the model. */
  const realViewport = [
    0, "VIEWPORT", 8, "0", 67, 1,
    10, 7.5, 20, 5.25, 40, 14.4, 41, 10.5,
    12, -729.8, 22, 182.5, 45, 504,
  ];

  test("a sheet arrives with its name and its paper size in the file's own units", () => {
    const r = importDxf(sheetFile(...realViewport), ids);
    expect(r.layouts).toHaveLength(1);
    expect(r.layouts[0].name).toBe("11x17");
    // ⚠⚠ Stated as 279.4 × 431.8 MILLIMETRES and PORTRAIT, with a plot rotation
    // of 1. Imported as given it would be a sheet 431 inches across.
    expect(r.layouts[0].paper.width).toBeCloseTo(17, 9);
    expect(r.layouts[0].paper.height).toBeCloseTo(11, 9);
  });

  /**
   * ⚠⚠ **The header is ONE record**, so `codes.get(70)` returns the first `70`
   * in the whole section. Written that way first, this read `$LUNITS` and the
   * paper came out unconverted — and **two of the three real files still passed**,
   * because their first header `70` happens to be 1.
   */
  test("$INSUNITS is read as its OWN value, not the header's first code 70", () => {
    const r = importDxf(sheetFile(...realViewport), ids);
    // 17, not 431.8 — which is what taking $LUNITS (4) would give.
    expect(r.layouts[0].paper.width).toBeLessThan(20);
  });

  /**
   * ⚠⚠ **Every DXF fixture in this repository states `$INSUNITS 1`, so only the
   * INCHES arm of `insUnits` was ever taken.** Mutating `case 4` to return
   * "inches" and `case 6` to return "inches" both SURVIVED the whole suite —
   * 234 tests, 0 failing — while a control mutant on `case 1` was killed by two.
   * The instrument worked; the fixtures could not ask the question.
   *
   * ⚠ This is the failure that nothing downstream ever disagrees with. A metric
   * file whose unit code mapped wrongly imports its sheets 25.4x out and looks
   * exactly like a drawing somebody set up oddly — there is no second opinion in
   * the drawing to contradict it, which is what makes it worth a fixture rather
   * than a comment.
   *
   * Prompted by the geometry-kernel session hitting the mirror image: all nine of
   * its STEP fixtures were millimetres, so its CONVERSION_BASED_UNIT path had
   * never run either.
   */
  const metricSheetFile = (code: number) =>
    dxf(
      0, "SECTION", 2, "HEADER",
      9, "$LUNITS", 70, 4,
      9, "$INSUNITS", 70, code,
      0, "ENDSEC",
      0, "SECTION", 2, "TABLES",
      0, "BLOCK_RECORD", 5, "AA", 2, "*Paper_Space",
      0, "ENDSEC",
      0, "SECTION", 2, "OBJECTS",
      0, "LAYOUT",
      100, "AcDbPlotSettings", 1, "SomePageSetup", 44, 279.4, 45, 431.8, 73, 1,
      100, "AcDbLayout", 1, "A3ish", 330, "AA",
      0, "ENDSEC",
      0, "SECTION", 2, "ENTITIES",
      0, "ENDSEC", 0, "EOF",
    );

  test("⚠ a MILLIMETRE file keeps its paper size unconverted", () => {
    // DXF states plot sizes in millimetres, so for a millimetre drawing the
    // conversion is the identity — 431.8 x 279.4, not 17 x 11.
    const r = importDxf(metricSheetFile(4), ids);
    expect(r.layouts[0].paper.width).toBeCloseTo(431.8, 9);
    expect(r.layouts[0].paper.height).toBeCloseTo(279.4, 9);
  });

  test("⚠ a METRE file converts, and by 1000 rather than by 25.4", () => {
    const r = importDxf(metricSheetFile(6), ids);
    expect(r.layouts[0].paper.width).toBeCloseTo(0.4318, 9);
    expect(r.layouts[0].paper.height).toBeCloseTo(0.2794, 9);
  });

  test("⚠ a CENTIMETRE file is not quietly read as millimetres", () => {
    const r = importDxf(metricSheetFile(5), ids);
    expect(r.layouts[0].paper.width).toBeCloseTo(43.18, 9);
  });

  test("⚠ FEET, the other imperial code, is not read as inches", () => {
    const r = importDxf(metricSheetFile(2), ids);
    expect(r.layouts[0].paper.width).toBeCloseTo(431.8 / 304.8, 9);
  });

  test("the viewport lands on the sheet, with the scale the file states", () => {
    const r = importDxf(sheetFile(...realViewport), ids);
    const [vp] = r.layouts[0].entities as unknown as Array<{
      type: string; center: Point; width: number; height: number;
      target: Point; scale: number; on: boolean; locked: boolean;
    }>;
    expect(vp.type).toBe("viewport");
    expect(vp.center).toEqual({ x: 7.5, y: 5.25 });
    expect(vp.width).toBeCloseTo(14.4, 9);
    expect(vp.target).toEqual({ x: -729.8, y: 182.5 });
    // 10.5 paper units over 504 model units — 1:48, which is 1/4" = 1'-0".
    expect(vp.scale).toBeCloseTo(1 / 48, 12);
    expect(vp.on).toBe(true);
    expect([...r.unsupported.keys()]).not.toContain("VIEWPORT");
  });

  /**
   * ⚠⚠ **THE TRAP.** Every layout carries a VIEWPORT that is not one — the paper
   * space's own overall view. Importing it puts a spurious window across the
   * whole sheet on top of the real ones.
   *
   * ⚠⚠ **`id` DOES NOT IDENTIFY IT.** Three of the five real layouts carry `id`:1
   * for it, and **both records in `basement_v1.dxf`'s `24x36` carry `id`:0** —
   * so this fixture gives the pseudo-viewport an `id` of 0 and a `status` of 0,
   * exactly as that file does. An id or status test passes the real files two
   * times in three and fails on the third.
   */
  test("the paper space's OWN view is dropped, and not by its id", () => {
    const pseudo = [
      0, "VIEWPORT", 8, "0", 67, 1, 69, 0, 68, 0,
      // Self-referential: view centre IS the paper centre, view height IS the
      // paper height. A window looking at itself, at a paper scale of 1.
      10, 9.687, 20, 4.4, 40, 47.477, 41, 23.968,
      12, 9.687, 22, 4.4, 45, 23.968,
    ];
    const r = importDxf(sheetFile(...pseudo, ...realViewport), ids);
    const vps = r.layouts[0].entities.filter((e) => e.type === "viewport");
    expect(vps).toHaveLength(1);
    expect((vps[0] as unknown as { scale: number }).scale).toBeCloseTo(1 / 48, 12);
    // ⚠ Dropped SILENTLY: nothing was lost, so §13.2 has nothing to report.
    expect(r.skipped).toBe(0);
    expect([...r.unsupported.keys()]).toEqual([]);
  });

  /**
   * ⚠⚠ **A sheet's geometry must NEVER reach model space.** A border and title
   * block at 1:1 in the middle of the building is the failure, and it looks like
   * the drawing was always like that.
   */
  test("paper-space geometry goes to the sheet and not to model space", () => {
    const r = importDxf(
      sheetFile(
        ...realViewport,
        0, "LINE", 8, "0", 67, 1, 10, 0, 20, 0, 11, 17, 21, 0,
        0, "LINE", 8, "0", 10, 100, 20, 100, 11, 200, 21, 200,
      ),
      ids,
    );
    expect(r.entities.map((e) => e.type)).toEqual(["line"]);
    expect(r.layouts[0].entities.map((e) => e.type).sort()).toEqual(["line", "viewport"]);
  });

  /** ⚠ Model space declares a paper size like any other layout. It is not a sheet. */
  test("model space is not imported as a sheet", () => {
    const r = importDxf(
      dxf(
        0, "SECTION", 2, "TABLES",
        0, "BLOCK_RECORD", 5, "BB", 2, "*Model_Space",
        0, "ENDSEC",
        0, "SECTION", 2, "OBJECTS",
        0, "LAYOUT",
        100, "AcDbPlotSettings", 44, 609.6, 45, 914.4, 73, 1,
        100, "AcDbLayout", 1, "Model", 330, "BB",
        0, "ENDSEC", 0, "EOF",
      ),
      ids,
    );
    expect(r.layouts).toEqual([]);
  });

  /**
   * ⚠ A `LAYOUT` is two subclasses and **code 1 appears in BOTH** — the page
   * setup's name first, the sheet's name second. A flattened code map names the
   * sheet after a printer configuration.
   */
  test("the sheet's name comes from AcDbLayout, not from the plot settings", () => {
    expect(importDxf(sheetFile(...realViewport), ids).layouts[0].name).toBe("11x17");
  });
});

describe("§13.2 a number that is THERE and unreadable is not a number that is absent", () => {
  const lineWith = (x: string) =>
    [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "0",
      "10", x, "20", "0.0", "30", "0.0",
      "11", "10.0", "21", "0.0", "31", "0.0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");

  const read = (text: string) => {
    let n = 0;
    return importDxf(text, () => `e${++n}` as never);
  };

  test("⚠⚠ a LINE whose x is 1E400 is SKIPPED, not silently drawn from the origin", () => {
    /**
     * `Number("1E400")` is `Infinity` under IEEE 754, and a text-mangling
     * exporter or an overflowing unit conversion produces it easily. `num`
     * returned its fallback for a value that was present and unreadable exactly
     * as it does for one that is absent, so this imported as a line starting at
     * (0, 0) — measured: one entity, `x = 0`, and every count in the report zero.
     *
     * ⚠ That fits none of §13.2's three channels. `unsupported` is what Draft
     * cannot represent, `skipped` is a broken record, `approximated` is usable
     * geometry with a caveat. **Geometry silently moved somewhere else is none of
     * them**, and it is worse than an absence because an absence is visible.
     */
    const bad = read(lineWith("1E400"));
    expect(bad.entities).toHaveLength(0);
    expect(bad.skipped).toBe(1);

    // ⚠ And the ordinary case is untouched — the guard must not cost a good file.
    const good = read(lineWith("5.0"));
    expect(good.entities).toHaveLength(1);
    expect(good.skipped).toBe(0);
  });

  test("⚠ every costume of the fault, not just the one a `> 0` test would catch", () => {
    // `!(x > 0)` catches NaN because NaN loses every comparison, and ACCEPTS
    // Infinity because Infinity is ordered. A guard written for one costume
    // catches half the fault; this one is written on `Number.isFinite`.
    for (const bad of ["1E400", "-1E400", "nan", "NaN", "Infinity", "-Infinity"]) {
      const r = read(lineWith(bad));
      expect(r.entities, `x = ${bad}`).toHaveLength(0);
      expect(r.skipped, `x = ${bad}`).toBe(1);
    }
    // A value that merely LOOKS odd but parses is fine, and must still import.
    for (const ok of ["5", "5.", "+5.0", "1E3", "-0.0", " 5.0 "]) {
      expect(read(lineWith(ok)).entities, `x = ${ok}`).toHaveLength(1);
    }
  });

  test("⚠⚠ and it rejects NOTHING in the three real production drawings", () => {
    /**
     * The negative control, and the one that matters: a guard that over-rejects
     * loses a drafter's work, which is worse than the defect it closes. Measured
     * across `basement_v1.dxf`, `Amalagtive_template.dxf` and
     * `6200-004 GUEST ROOM.dxf` — 999 entities between them, **0 skipped**.
     *
     * ⚠ Asserted here as the SHAPE rather than by reading those files, which live
     * outside the repository; a test that skipped when they were absent would be
     * a negative reporting as green. What is pinned is that a record whose float
     * groups all parse is never condemned, over the full 10-59 range the scan
     * covers.
     */
    const codes: string[] = ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0"];
    for (let c = 10; c <= 59; c++) codes.push(String(c), "1.5");
    codes.push("0", "ENDSEC", "0", "EOF");
    const r = read(codes.join("\n"));
    expect(r.skipped).toBe(0);
    expect(r.entities).toHaveLength(1);
  });
});

/**
 * §13.2's LWPOLYLINE bulges, which decide WHICH EDGE of a polyline is curved.
 *
 * ⚠⚠⚠ **Every arc landed on the wrong edge, in every real drawing we hold.** The
 * reader took the bulges from `codes.get(42)` and indexed them alongside the
 * vertices — but that list carries only the vertices that HAVE a bulge, so it
 * compacts: four vertices with one bulge on vertex 1 gave `[0.5]`, and `[0]` hung
 * the arc on vertex 0. The comment two lines above the bug said so in as many
 * words — "which is why the bulge cannot simply be indexed alongside" — and the
 * next line did it anyway.
 *
 * ⚠⚠ Counted on the corpus: `basement_v1.dxf` has **91 bulged LWPOLYLINEs, 91 of
 * them sparse**; `6200-004 GUEST ROOM.dxf` has **170, all 170 sparse**. Not one
 * polyline in either drawing carries a bulge on every vertex, which was the only
 * shape the old reader got right.
 *
 * ⚠ **A SQUARE CANNOT SEE THIS**, and `regionArea.test.ts` says so in those
 * words: rotating a bulge between two edges of equal length changes no area, so
 * a square round-trips looking perfect. These use a 20x5 RECTANGLE, where the
 * same rotation moves the arc from the 5-long edge to the 20-long one — 104.37
 * against 169.89 — and the assertions are on the AREA rather than on the bulge
 * INDEX, so a rotation that happened to preserve the shape could not pass either.
 */
describe("§13.2 an LWPOLYLINE's bulges stay on their own edges", () => {
  /** 20 wide, 5 tall — sides different enough that a moved arc is unmissable. */
  const rect = (bulges: readonly number[]): PolyVertex[] =>
    [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 5 },
      { x: 0, y: 5 },
    ].map((p, i) => ({ ...p, bulge: bulges[i] ?? 0 }));

  const roundTrip = (vs: PolyVertex[]): PolyVertex[] => {
    const d = new Drawing("d", "D");
    d.add(makePolyline(d.nextId(), vs, true, d.activeLayer));
    const written = exportAny(d) as unknown as { text: string };
    let n = 0;
    const back = importDxf(typeof written === "string" ? written : written.text, () => `i${n++}`);
    const p = back.entities.find((e) => e.type === "polyline") as PolylineEntity | undefined;
    return p?.vertices ?? [];
  };

  const CASES: [string, number[]][] = [
    ["one bulge, on the SHORT edge", [0, 0.5, 0, 0]],
    ["one bulge, on a LONG edge", [0.5, 0, 0, 0]],
    ["two bulges with a straight span between", [0, 0.5, 0, 0.3]],
    ["a NEGATIVE bulge, which curves the other way", [0, 0, -0.4, 0]],
    ["a bulge on every vertex — the only case that used to work", [0.2, 0.5, 0.1, 0.3]],
  ];

  test.each(CASES)("%s survives the round trip", (_name, bulges) => {
    const before = rect(bulges);
    const after = roundTrip(before);
    expect(after).toHaveLength(before.length);
    // ⚠ The AREA is the assertion: it is the quantity a moved arc changes, and it
    // cannot be satisfied by arcs of the right sizes in the wrong places.
    expect(exactLoopArea(after)).toBeCloseTo(exactLoopArea(before), 9);
    expect(after.map((v) => v.bulge)).toEqual(before.map((v) => v.bulge));
  });

  /**
   * ⚠⚠ The control that says the fixture can FAIL. Rotating the bulges by one
   * gives the same multiset of arcs on the same outline, and the area must move —
   * otherwise every assertion above would pass on the broken reader.
   */
  test("⚠⚠ and a rotation of those same bulges is a DIFFERENT shape", () => {
    const right = rect([0, 0.5, 0, 0]);
    const rotated = rect([0.5, 0, 0, 0]);
    expect(Math.abs(exactLoopArea(right) - exactLoopArea(rotated))).toBeGreaterThan(60);
  });
});

/**
 * §7.3's per-entity ink through §13.2's channel.
 *
 * ⚠⚠ **Draft WROTE true colour and lineweight and did not read either back**, so
 * a polyline set to `#00ff00` and 1.4mm went out as `420 65280` / `370 140` and
 * returned `ByLayer`/`ByLayer`. A Draft → DXF → Draft loss of information the
 * file plainly contained, not a foreign-file limitation. ⚠ The writer was
 * cleared first by reading the bytes — as it was for the bulge defect above,
 * where the export also turned out to be correct.
 *
 * ⚠ **Group 62 stays unread on purpose.** `linetypeOf`'s docstring argues it:
 * an ACI index is a palette entry and turning one back into a colour is a
 * decision about which palette, not a lookup. 420 is an exact RGB integer, which
 * that argument never covered, and 370 is hundredths of a millimetre.
 */
describe("§13.2 an entity's own colour and lineweight survive the round trip", () => {
  const withCodes = (...extra: (string | number)[]) =>
    dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LWPOLYLINE", 8, "0", 90, 3, 70, 1, ...extra,
      10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 5,
      0, "ENDSEC", 0, "EOF",
    );
  const read = (...extra: (string | number)[]) => {
    let n = 0;
    const r = importDxf(withCodes(...extra), () => `i${n++}`);
    return { e: r.entities[0] as PolylineEntity | undefined, colorIndexed: r.colorIndexed };
  };

  test("⚠⚠ TRUE COLOUR (420) and LINEWEIGHT (370) are read", () => {
    const { e } = read(62, 3, 420, 65280, 370, 140);
    expect(e?.color).toBe("#00ff00");
    expect(e?.lineweight).toBe(1.4);
  });

  test("⚠ six hex digits, so #0000ff does not become #ff", () => {
    // 255 is pure blue; padded to six it is `#0000ff`, unpadded it is `#ff`,
    // and one of those is a different colour.
    expect(read(420, 255).e?.color).toBe("#0000ff");
  });

  test("⚠ ByLayer and ByBlock LINEWEIGHTS (-1, -2) stay inherited, not negative — each as ITSELF", () => {
    // ⛔ −2 read as ByLayer until 2026-09-23 — "inherited" was right, and FROM
    // WHERE was wrong: inside a block, ByLayer asks the part's own layer and
    // ByBlock asks the reference that placed it (§7.4).
    for (const v of [-1, -3]) expect(read(370, v).e?.lineweight).toBe("ByLayer");
    expect(read(370, -2).e?.lineweight).toBe("ByBlock");
  });

  /**
   * ⚠⚠ **The asymmetry this creates is REPORTED, which is what makes it a
   * decision rather than an inconsistency.** A file carrying 420 arrives
   * coloured and one carrying only 62 does not; without a count, a drafter has
   * no way to know why two files behaved differently.
   */
  /**
   * ⚠⚠ **THE PALETTE IS READ NOW (2026-09-06).** A real 96-layer architectural
   * plan arrived with 598 indices unread and rendered in the wrong colours —
   * and colour in an architectural plan is layer semantics, so it was the
   * difference between a drawing and a picture of one.
   *
   * ⚠ The table is generated from `ezdxf` and compared against it at gate time
   * (`engine/color/aciPalette.test.ts`); this file only checks the WIRING.
   */
  test("⚠⚠ a palette index becomes a colour", () => {
    expect(read(62, 3).e?.color).toBe("#00ff00");
    expect(read(62, 1).e?.color).toBe("#ff0000");
    expect(read(62, 250).e?.color).toBe("#000000");
    expect(read(62, 3).colorIndexed).toBe(0);
  });

  /**
   * ⚠⚠ **ACI 7 IS NOT WHITE — it is the opposite of the paper.** A file full of
   * 7s is an ordinary architectural drawing, and taken literally it arrives as
   * white lines on white paper. It means what absence means, so it is neither
   * coloured nor counted as a loss.
   */
  test("⚠⚠ index 7 is the FOREGROUND, not #ffffff, and is not a loss", () => {
    expect(read(62, 7).e?.color).toBe("ByLayer");
    expect(read(62, 7).colorIndexed).toBe(0);
  });

  test("⚠ ByLayer and ByBlock arrive as THEMSELVES, and neither is a loss", () => {
    // 256 is ByLayer and 0 is ByBlock — both mean "look elsewhere", and not the
    // SAME elsewhere. ⛔ This asserted 0 → ByLayer, pinning the defect as
    // correct: it said Draft "honours exactly" a ByBlock it had just discarded.
    expect(read(62, 256).e?.color).toBe("ByLayer");
    expect(read(62, 0).e?.color).toBe("ByBlock");
    expect(read(62, 256).colorIndexed).toBe(0);
    expect(read(62, 0).colorIndexed).toBe(0);
    expect(read().colorIndexed).toBe(0);
  });

  test("⚠ a BYBLOCK linetype arrives as ByBlock, not as ByLayer", () => {
    expect(read(6, "BYBLOCK").e?.linetype).toBe("ByBlock");
    expect(read(6, "BYLAYER").e?.linetype).toBe("ByLayer");
  });

  /**
   * ⚠⚠ **THE BUCKET MUST STAY FILLABLE.** A counter that can no longer be
   * non-zero reports "nothing was lost" forever, which reads as a guarantee and
   * is a tautology. An index outside 1–255 names a palette entry that does not
   * exist, and `basement_v1.dxf` carries 39 records at 257.
   */
  test("⚠⚠ an index OUTSIDE the palette is still counted, so the count can fill", () => {
    expect(read(62, 300).colorIndexed).toBe(1);
    expect(read(62, 300).e?.color).toBe("ByLayer");
    expect(read(62, 257).colorIndexed).toBe(1);
  });

  /**
   * ⚠ **A NEGATIVE index is not a colour at all** — it is DXF's layer-off flag,
   * and `layer.on = aci >= 0` in the layer table reads it. The acceptance file
   * declares none, so without this case the rule would never have been tested.
   */
  test("⚠ a negative index is neither coloured nor counted", () => {
    expect(read(62, -7).e?.color).toBe("ByLayer");
    expect(read(62, -7).colorIndexed).toBe(0);
  });

  test("⚠ and a TRUE colour beside an index is not counted — nothing was lost", () => {
    expect(read(62, 3, 420, 65280).colorIndexed).toBe(0);
  });

  /**
   * ⚠⚠ The counter sat after the POLYLINE branch's `continue` when first
   * written, so it missed every polyline — the commonest entity in the corpus
   * and the one carrying most of the colour indices. It counts at the one place
   * that sees every entity record exactly once.
   */
  test("⚠⚠ POLYLINEs are counted too, not only the branches below them", () => {
    // ⚠ Retargeted 2026-09-06 onto an OUT-OF-RANGE index. The original used 3
    // and 4, which are read now — so the case would have passed at zero and
    // stopped testing the placement of the counter it exists for.
    const many = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LWPOLYLINE", 8, "0", 90, 2, 70, 0, 62, 300, 10, 0, 20, 0, 10, 5, 20, 0,
      0, "LWPOLYLINE", 8, "0", 90, 2, 70, 0, 62, 301, 10, 0, 20, 9, 10, 5, 20, 9,
      0, "ENDSEC", 0, "EOF",
    );
    let n = 0;
    expect(importDxf(many, () => `i${n++}`).colorIndexed).toBe(2);
  });

  /** ⚠ And the ordinary case now arrives coloured rather than counted. */
  test("⚠⚠ two polylines with palette indices arrive COLOURED", () => {
    const many = dxf(
      0, "SECTION", 2, "ENTITIES",
      0, "LWPOLYLINE", 8, "0", 90, 2, 70, 0, 62, 3, 10, 0, 20, 0, 10, 5, 20, 0,
      0, "LWPOLYLINE", 8, "0", 90, 2, 70, 0, 62, 4, 10, 0, 20, 9, 10, 5, 20, 9,
      0, "ENDSEC", 0, "EOF",
    );
    let n = 0;
    const r = importDxf(many, () => `i${n++}`);
    expect(r.entities.map((e) => e.color)).toEqual(["#00ff00", "#00ffff"]);
    expect(r.colorIndexed).toBe(0);
  });
});

/**
 * §7.1's LAYER TABLE through §13.2's channel — the sibling of the entity ink
 * above, and it had every one of the same three defects.
 *
 * ⚠⚠ **The entity path was fixed for 62/420, 370 and 6 earlier the same day and
 * the layer table was not asked about.** It read group 62 only for the on/off
 * SIGN, never for the colour; 420 and 370 not at all; and took the linetype raw.
 * Measured, one layer out and back: `#ff8800` returned `#ffffff`, `0.7` returned
 * `0.25`, and `Dashed` returned `DASHED`. **A fix is not applied to the pattern.**
 *
 * ⚠⚠ The uppercasing is the sharpest of the three, because the rule against it
 * was already written — inside `linetypeOf`, the function this path did not
 * call: *"a round trip must not turn `Hidden` into `HIDDEN` in the properties
 * panel."* **A rule stated in the function that enforces it is invisible to the
 * path that needed it**, so the layer path now goes THROUGH that function rather
 * than repeating its logic.
 *
 * ⚠ Checked before concluding there were two: **LAYER is the only table this
 * importer parses** — no LTYPE, STYLE, DIMSTYLE or VPORT reader exists — so
 * there is no third caller to fix today, and text and dimension styles genuinely
 * cannot cross a DXF at all.
 */
describe("§13.2 a LAYER's own ink survives the round trip", () => {
  const roundTrip = () => {
    const d = createDrawing();
    // ⚠ The fields are `on` and `plot`, NOT `visible`/`plottable` — building this
    // fixture with the wrong names made the exporter write a NEGATIVE colour
    // index, and the layer came back off. The failure looked like a defect.
    d.addLayer({
      id: "SITE", name: "SITE", color: "#ff8800", lineweight: 0.7,
      linetype: "Dashed", on: true, frozen: false, locked: false, plot: true,
    } as never);
    d.addLayer({
      id: "OFFLAYER", name: "OFFLAYER", color: "#0000ff", lineweight: 0.13,
      linetype: "Continuous", on: false, frozen: false, locked: true, plot: true,
    } as never);
    const w = exportAny(d) as unknown as { text: string };
    let n = 0;
    return importDxf(typeof w === "string" ? w : w.text, () => `i${n++}`);
  };
  const layer = (name: string) =>
    roundTrip().layers.find((l) => l.name === name) as never as {
      color: string; lineweight: number; linetype: string; on: boolean; locked: boolean;
    };

  test("⚠⚠ its COLOUR survives — it came back #ffffff", () => {
    expect(layer("SITE").color).toBe("#ff8800");
    expect(layer("OFFLAYER").color).toBe("#0000ff");
  });

  test("⚠⚠ its LINEWEIGHT survives — it came back 0.25", () => {
    expect(layer("SITE").lineweight).toBeCloseTo(0.7, 9);
    expect(layer("OFFLAYER").lineweight).toBeCloseTo(0.13, 9);
  });

  /**
   * ⚠⚠ Not merely present but in DRAFT's spelling. DXF writes linetype names
   * upper case; `linetypeByName` maps them back, and asserting the exact string
   * is what catches a path that took the raw one — `DASHED` would satisfy a test
   * that only asked whether a linetype arrived.
   */
  test("⚠⚠ its LINETYPE keeps Draft's spelling, not DXF's shouting", () => {
    expect(layer("SITE").linetype).toBe("Dashed");
    expect(layer("OFFLAYER").linetype).toBe("Continuous");
  });

  test("⚠ and the on/off and locked flags still cross, which they always did", () => {
    expect(layer("SITE").on).toBe(true);
    expect(layer("OFFLAYER").on).toBe(false);
    expect(layer("OFFLAYER").locked).toBe(true);
  });

  /**
   * ⚠⚠ **LAYER `0` CARRIES `62 -> 7` WITH NO `420`, and it used to be the one
   * counted as a loss.** It is not one: ACI 7 means *the opposite of the paper*,
   * which is exactly what no override already is. **Reading the palette turned
   * this case from a reported loss into a correctly honoured value** — and
   * counting it now would report a loss that did not happen.
   *
   * ⚠ The two layers that carry a true colour were never counted, and still are
   * not. Nothing in this file is lost any more, which is why the assertion is
   * zero rather than a smaller number.
   */
  test("⚠⚠ a LAYER at ACI 7 is the FOREGROUND, and nothing here is a loss", () => {
    expect(roundTrip().colorIndexed).toBe(0);
    /**
     * ⚠⚠ **`ByBackground`, not `#ffffff` — and reading the palette is what
     * exposed that.** `aciToHex` correctly declines to colour ACI 7, and the
     * layer then kept the literal white `makeLayer` had given it before anyone
     * asked. **On a white sheet that is an invisible layer**, which is the
     * "drawing of white lines" this change exists to prevent.
     */
    expect(layer("0").color).toBe("ByBackground");
  });
});

/**
 * ⛔⛔ **`shoelace` had FIVE callers and no test of its own** — found by asking
 * *"does anything but ONE thing exercise this?"* over `src/io/`. Its one
 * external caller and its four internal ones all ask the same narrow question,
 * `Math.abs(shoelace(loop)) < ε`, so **the sign and the magnitude were promises
 * nothing collected.**
 *
 * ⚠ Pinned here rather than left implicit: the orientation is what a reader of
 * the name would assume, and it had never been asserted anywhere.
 */
describe("⛔ shoelace — twice the signed area, and what ZERO does not mean", () => {
  const sq = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  test("⚠ TWICE the area, positive counter-clockwise", () => {
    // ⚠ Twice, not once — a caller comparing against a real area would be out
    // by a factor of two and every one of them happens to compare against zero.
    expect(shoelace(sq)).toBe(2);
  });

  test("⚠ and negative clockwise, which is the half nothing uses", () => {
    expect(shoelace([...sq].reverse())).toBe(-2);
  });

  test("⚠ a collinear run encloses nothing and reads zero", () => {
    expect(shoelace([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toBe(0);
  });

  /**
   * ⛔⛔ **THE CASE THE OLD DOCBLOCK GOT WRONG.** It read *"Zero means it
   * encloses nothing"*. A symmetric bowtie encloses two lobes and returns ZERO,
   * because they cancel — and **every caller reads 0 as "degenerate, discard"**.
   *
   * ⚠ Asserted rather than fixed: exact cancellation needs near-perfect
   * symmetry, nothing in the corpus produces one, and a self-crossing boundary
   * has no well-defined inside for a hatch to fill. **The sentence was the
   * defect.** This case exists so the corrected sentence has teeth and so the
   * next person meets the limit as a fact rather than as prose.
   */
  test("⛔⛔ a symmetric bowtie encloses TWO lobes and still reads zero", () => {
    expect(
      shoelace([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }]),
      "the lobes no longer cancel — re-read the docblock, it is written around this",
    ).toBe(0);
  });
});
