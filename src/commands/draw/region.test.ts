import { describe, expect, it } from "vitest";
import { regionCommand, regionLoopOf } from "./regionCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  entityBounds,
  flatten,
  gripPoints,
  hitTest,
  makeCircle,
  makeLine,
  makePolyline,
  type RegionEntity,
} from "../../engine/scene/entity";
import { translateEntity, scaleEntity } from "../../engine/geometry/transform";
import { profileRefusal } from "../../engine/scene/profile";
import { pt } from "../../engine/geometry/vec";
import { createDrawing } from "../../engine/scene/drawing";
import { serialize, deserialize } from "../../io/amdr";
import { exportDxf } from "../../engine/export/dxf";
import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * §5.14's REGION — a closed AREA, as opposed to a closed curve.
 *
 * ⚠⚠ **The thing that makes it a new entity rather than a name for a closed
 * polyline is HOLES**, and every test here that matters is about a loop list
 * rather than a loop. `loops[0]` is the outer boundary; everything after it is a
 * hole, and the routines that walk a region have to walk all of them.
 *
 * ⚠ The BOOLEANS are not built — Draft has no 2D area boolean, and that half is
 * with the geometry-kernel session. This covers the entity and the door that
 * creates one, which is everything that does not need the boolean.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (m) => echoes.push(m),
  });
  return { drawing, session, echoes };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[] = []) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const regions = (d: Drawing): RegionEntity[] =>
  [...d.all()].filter((e): e is RegionEntity => e.type === "region");

/** A square with a square hole — the shape no polyline can hold. */
const holed = (): RegionEntity => ({
  id: "r1",
  layerId: "0",
  color: "ByLayer",
  lineweight: "ByLayer",
  linetype: "ByLayer",
  type: "region",
  loops: [
    [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ],
    [
      { x: 4, y: 4, bulge: 0 },
      { x: 6, y: 4, bulge: 0 },
      { x: 6, y: 6, bulge: 0 },
      { x: 4, y: 6, bulge: 0 },
    ],
  ],
});

describe("§5.14 REGION, driven", () => {
  it("converts a closed polyline, and CONSUMES it", async () => {
    const { drawing, session } = harness();
    const p = makePolyline(
      drawing.nextId(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      true,
      drawing.activeLayer,
    );
    drawing.add(p);
    drawing.setSelection([p.id]);
    await drive(session, regionCommand);

    const [r] = regions(drawing);
    expect(r, "no region was created").toBeDefined();
    expect(r.loops).toHaveLength(1);
    expect(r.loops[0]).toHaveLength(4);
    // ⚠ The source is gone: leaving both would put two objects where the drafter
    // sees one outline, and the second is selectable and plottable.
    expect(drawing.get(p.id), "the source polyline survived").toBeUndefined();
  });

  it("converts a CIRCLE exactly, as two bulged semicircles", async () => {
    const { drawing, session } = harness();
    const c = makeCircle(drawing.nextId(), pt(0, 0), 5, drawing.activeLayer);
    drawing.add(c);
    drawing.setSelection([c.id]);
    await drive(session, regionCommand);

    const [r] = regions(drawing);
    expect(r.loops[0]).toHaveLength(2);
    expect(r.loops[0].every((v) => v.bulge === 1)).toBe(true);
    // Exact, not tessellated: the bounds are the circle's own, to 12 places.
    const b = entityBounds(r);
    expect(b.minX).toBeCloseTo(-5, 12);
    expect(b.maxX).toBeCloseTo(5, 12);
    expect(b.minY).toBeCloseTo(-5, 12);
    expect(b.maxY).toBeCloseTo(5, 12);
  });

  it("⚠ REFUSES an open polyline, and says how to close it", async () => {
    const { drawing, session, echoes } = harness();
    const p = makePolyline(
      drawing.nextId(),
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
      ],
      false,
      drawing.activeLayer,
    );
    drawing.add(p);
    drawing.setSelection([p.id]);
    await drive(session, regionCommand);

    expect(regions(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain(t("region.refuse.openPolyline"));
    // ⚠ And it did NOT consume the source. A refusal that ate the input would be
    // the worst of both.
    expect(drawing.get(p.id)).toBeDefined();
  });

  it("⚠⚠ REFUSES a boundary that crosses itself, and says how many places", () => {
    /**
     * A bowtie: the closed quadrilateral with two vertices swapped. It is
     * `closed`, it has four vertices, and every earlier check passes it — which
     * is exactly what happened to a real hatch boundary out of `basement_v1.dxf`
     * before this guard existed. A figure-eight has no consistent inside, so the
     * area REGION produced depended on which winding rule ran, and that answer
     * would then have travelled into AREA, MASSPROP and every boolean after it.
     */
    const bowtie = regionLoopOf({
      id: "x",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "polyline",
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
    });
    // ⚠ The SINGULAR sentence, because there is one crossing. The plural key
    // exists so the count can be stated, and a message reading "at 1 places"
    // would be the tell that it was never exercised.
    expect(bowtie).toEqual({
      refusal: tPlural("region.refuse.selfIntersecting", 1, { count: 1 }),
    });
    expect((bowtie as { refusal: string }).refusal).toContain("crosses itself");

    // ⚠⚠ And the SAME four points in an order that does not cross are accepted.
    // Without this the guard could be refusing every polyline and still pass.
    const square = regionLoopOf({
      id: "y",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "polyline",
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
    });
    expect(square).toHaveProperty("loop");
  });

  it("⚠⚠ REFUSES an ellipse rather than approximating it silently", () => {
    // §13.2: an approximation is REPORTED. A region standing in for the curve a
    // drafter drew, with nothing said, is the trade this refusal exists to prevent.
    const got = regionLoopOf({
      id: "e",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "ellipse",
      center: pt(0, 0),
      major: pt(4, 0),
      ratio: 0.5,
    });
    // ⚠⚠ The RIGHT refusal, not merely a refusal. A mutant deleting this case
    // let an ellipse fall through to `notClosed` and survived a test that only
    // asked whether something was refused — and that sentence would tell a
    // drafter their closed ellipse is not closed, which is both false and
    // unactionable. The reason a refusal names is the whole of its value.
    expect(got).toEqual({ refusal: t("region.refuse.approximate") });
  });

  it("converts several at once and reports the count", async () => {
    const { drawing, session, echoes } = harness();
    const a = makeCircle(drawing.nextId(), pt(0, 0), 2, drawing.activeLayer);
    const b = makeCircle(drawing.nextId(), pt(20, 0), 3, drawing.activeLayer);
    drawing.add(a);
    drawing.add(b);
    drawing.setSelection([a.id, b.id]);
    await drive(session, regionCommand);
    expect(regions(drawing)).toHaveLength(2);
    expect(echoes.join(" ")).toContain("2");
  });

  it("⚠ converts what it can AND reports what it could not", async () => {
    const { drawing, session, echoes } = harness();
    const c = makeCircle(drawing.nextId(), pt(0, 0), 2, drawing.activeLayer);
    const l = makeLine(drawing.nextId(), pt(0, 0), pt(9, 9), drawing.activeLayer);
    drawing.add(c);
    drawing.add(l);
    drawing.setSelection([c.id, l.id]);
    await drive(session, regionCommand);

    expect(regions(drawing), "the circle should still have converted").toHaveLength(1);
    expect(echoes.join(" ")).toContain(t("region.refuse.notClosed"));
    // The line is untouched — only what converted is consumed.
    expect(drawing.get(l.id)).toBeDefined();
  });
});

describe("§5.14 a region with a HOLE — the shape no polyline can hold", () => {
  it("its bounds are the OUTER loop's", () => {
    const b = entityBounds(holed());
    expect(b).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  });

  it("⚠ it flattens to ONE CHAIN PER LOOP, not one joined chain", () => {
    // A single chain would join the outer boundary to the hole with a segment
    // crossing the area, and TRIM, FILLET and JOIN all read this.
    const chains = flatten(holed(), 0.01);
    expect(chains).toHaveLength(2);
    // Five points for four vertices: each chain CLOSES, ending where it began,
    // exactly as a closed polyline flattens. An area whose boundary chain did
    // not close would leave a gap for anything that walks it.
    expect(chains[0]).toHaveLength(5);
    expect(chains[1]).toHaveLength(5);
    expect(chains[0][0]).toEqual(chains[0][4]);
  });

  it("⚠ it is PICKED on the hole's edge as well as the outer one", () => {
    const r = holed();
    expect(hitTest(r, pt(5, 0), 0.1), "outer edge").toBe(true);
    expect(hitTest(r, pt(5, 4), 0.1), "hole edge").toBe(true);
    // Not in the middle of the hole, and not out in the solid part: a region
    // picks by its boundary, as a circle picks by its perimeter.
    expect(hitTest(r, pt(5, 5), 0.1), "inside the hole").toBe(false);
    expect(hitTest(r, pt(2, 2), 0.1), "inside the material").toBe(false);
  });

  it("⚠⚠ its bounds take EVERY loop, so a malformed region still boxes correctly", () => {
    // The outer loop alone gives the same answer for any well-formed region —
    // holes are inside it by construction — so a mutant reading only `loops[0]`
    // survives every other test in this file. The invariant is not ENFORCED
    // anywhere: a region can arrive from a file somebody else wrote. This is the
    // case the code comment claims to defend against, and without it that claim
    // was untested.
    const wrong = holed();
    wrong.loops[1] = [
      { x: 20, y: 20, bulge: 0 },
      { x: 24, y: 20, bulge: 0 },
      { x: 24, y: 24, bulge: 0 },
    ];
    const b = entityBounds(wrong);
    expect(b.maxX, "the stray loop was not boxed").toBeCloseTo(24, 12);
    expect(b.maxY).toBeCloseTo(24, 12);
  });

  it("⚠ every loop has grips, so a hole can be reshaped", () => {
    expect(gripPoints(holed())).toHaveLength(8);
  });

  it("⚠⚠ transforms carry the HOLES, not just the boundary", () => {
    // A region whose outer loop moved and whose hole did not would be a
    // different area — and would still draw, and still look almost right.
    const moved = translateEntity(holed(), 100, 0) as RegionEntity;
    expect(moved.loops).toHaveLength(2);
    expect(moved.loops[1][0].x).toBeCloseTo(104, 12);
    const big = scaleEntity(holed(), pt(0, 0), 2) as RegionEntity;
    expect(big.loops[1][0].x).toBeCloseTo(8, 12);
    expect(entityBounds(big).maxX).toBeCloseTo(20, 12);
  });

  it("⚠⚠ is REFUSED as an extrusion profile, because the holes would vanish", () => {
    // `profileLoop` reads `flatten(e)[0]` — the first loop — so a holed region
    // would extrude to a solid body with its holes quietly filled in.
    expect(profileRefusal(holed())).toBe(t("profile.refuse.regionHoles"));
  });

  it("⚠ a region with ONE loop IS a legal profile — the rule is about loss", () => {
    const solid = { ...holed(), loops: [holed().loops[0]] };
    expect(profileRefusal(solid)).toBeNull();
  });
});

/**
 * ⚠⚠ **The sweep the invisible renderer prompted.** Adding `region` to the
 * `Entity` union made `tsc` name 15 files, and I treated that as the work list.
 * It is not: it is a list of wherever someone happened to write an exhaustive
 * switch, which is a property of how each file was AUTHORED rather than of what
 * the change touches. The renderer had none, so a region shipped invisible with
 * 7130 tests green.
 *
 * These are the two places that would have been worse than invisible, checked
 * rather than assumed. Saving is the worse of the two: a region that draws and
 * cannot be reopened destroys work, where one that cannot be drawn only wastes
 * a click.
 */
describe("§5.14 a region survives the two round trips that matter", () => {
  const holedRegion = () => holed();

  it("⚠⚠ .amdr: it comes back IDENTICAL, holes and bulges included", () => {
    const d = createDrawing();
    const r = { ...holedRegion(), id: d.nextId(), layerId: d.activeLayer };
    // A bulged hole, so the round trip has to carry a curve and not just points.
    r.loops[1] = [
      { x: 4, y: 4, bulge: 1 },
      { x: 6, y: 4, bulge: 1 },
    ];
    d.add(r as never);

    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2");
    expect(back.skipped, "rows were skipped on the way back in").toBe(0);
    const got = [...back.drawing.all()].filter((e): e is RegionEntity => e.type === "region");
    expect(got, "the region did not survive the round trip").toHaveLength(1);
    // ⚠ Compared against the ORIGINAL, not against a second serialization — two
    // serializations agree about a field the WRITER dropped.
    expect(got[0].loops).toEqual(r.loops);
  });

  it("⚠ DXF: every loop is written, and §13.2 reports what was lost", () => {
    const d = createDrawing();
    d.add({ ...holedRegion(), id: d.nextId(), layerId: d.activeLayer } as never);
    const out = exportDxf(d);

    // DXF's own REGION is an ACIS body Draft cannot write, so the loops go out as
    // closed polylines — BOTH of them, or the hole silently fills in.
    const polylines = (out.text.match(/LWPOLYLINE|\bPOLYLINE\b/g) ?? []).length;
    expect(polylines, "a region wrote fewer paths than it has loops").toBeGreaterThanOrEqual(2);
    // ⚠ And the loss is REPORTED. A shape that arrives looking right while
    // quietly ceasing to be an area is exactly what the channel exists for.
    expect(out.report.degraded.join(" ")).toContain(t("dxfExport.degraded.regions"));
  });
});
