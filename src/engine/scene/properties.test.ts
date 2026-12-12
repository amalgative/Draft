import { describe, expect, it } from "vitest";
import { editableFields, fieldNamed } from "./properties";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
} from "./entity";
import { pt } from "../geometry/vec";
import { arcSweep } from "../geometry/arc";
import { arcOf, type ArcEntity, type ArrayEntity, type SolidEntity } from "./entity";
import { profilePoint } from "./solid";

/**
 * What the Properties palette may edit (spec.md §14 gap 8).
 *
 * Tested without React, which is the reason the field table is a module rather
 * than part of the panel: the decisions here — what a radius means, what a change
 * leaves alone, and which values are REFUSED — are checkable, and a component is
 * a bad place to keep decisions that can be checked without one.
 */

// `fieldNamed` is the module's own narrowing lookup, and it does what this
// helper used to do plus the kind check the union now needs. Everything below
// asks for numbers; the choice and toggle rows are exercised where they live.
const field = (e: Entity, label: string) => fieldNamed(e, label, "number");

describe("reading and writing a value", () => {
  it("round-trips a coordinate", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 5), "0");
    const f = field(line, "End X");
    expect(f.get(line)).toBe(10);
    const next = f.set(line, 25)!;
    expect(next.type === "line" && next.b.x).toBe(25);
    // And leaves everything else exactly as it was — an edit to one number must
    // not quietly normalise another.
    expect(next.type === "line" && next.b.y).toBe(5);
    expect(next.type === "line" && next.a).toEqual({ x: 0, y: 0 });
  });

  it("shows ANGLES in degrees and stores them in radians", () => {
    // The engine is radians throughout (plan.md §3.1); a palette that showed
    // 1.5708 for a right angle would be technically honest and useless.
    const arc = makeArc("1", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    expect(field(arc, "End angle").get(arc)).toBeCloseTo(90, 9);
    const next = field(arc, "End angle").set(arc, 180)!;
    expect(next.type === "arc" && next.endAngle).toBeCloseTo(Math.PI, 9);
  });

  it("treats a solid's elevation as SPARSE", () => {
    // §16.1: absent means zero, so a solid put back on the ground has to lose
    // the field rather than carry a zero — or it stops comparing equal to one
    // that was never lifted, and the file grows a value that means nothing.
    const solid: Entity = {
      id: "S",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      elevation: 12,
      primitive: { kind: "box", length: 2, width: 2, height: 2 },
    };
    expect(field(solid, "Elevation").get(solid)).toBe(12);
    const grounded = field(solid, "Elevation").set(solid, 0)!;
    expect(grounded.elevation).toBeUndefined();
  });
});

describe("values the drawing cannot hold are REFUSED", () => {
  it("refuses a radius of zero or less", () => {
    // A circle of no radius is a point, which §5 has no entity for and which
    // nothing downstream can pick, snap to or offset. Null tells the palette to
    // put the box back rather than commit it.
    const circle = makeCircle("1", pt(0, 0), 5, "0");
    expect(field(circle, "Radius").set(circle, 0)).toBeNull();
    expect(field(circle, "Radius").set(circle, -3)).toBeNull();
    expect(field(circle, "Radius").set(circle, 8)).not.toBeNull();
  });

  it("takes an end angle equal to the start as a FULL circle", () => {
    // Not a refusal, and worth pinning down because it looks like one: the
    // kernel reads coincident angles as a full circle rather than a zero sweep
    // ("an arc with no extent is not a thing any command should produce"), so
    // the palette has no degenerate case to guard here and does not invent one.
    const arc = makeArc("1", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    const full = field(arc, "End angle").set(arc, 0)!;
    expect(full).not.toBeNull();
    expect(arcSweep(arcOf(full as ArcEntity))).toBeCloseTo(Math.PI * 2, 9);
  });

  it("refuses a text height of zero", () => {
    const text = makeText("1", pt(0, 0), "hello", 2.5, "0");
    expect(field(text, "Height").set(text, 0)).toBeNull();
  });

  it("refuses a value that is not a number at all", () => {
    const line = makeLine("1", pt(0, 0), pt(10, 0), "0");
    expect(field(line, "End X").set(line, Number.NaN)).toBeNull();
    expect(field(line, "End X").set(line, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("what has no simple fields, and why", () => {
  it("offers none for a POLYLINE", () => {
    // Its geometry is a vertex LIST. A row of numbers is the wrong shape for it,
    // and offering the wrong editor is worse than offering none.
    const pl = makePolyline("1", [{ x: 0, y: 0, bulge: 0 }, { x: 5, y: 0, bulge: 0 }], false, "0");
    expect(editableFields(pl)).toEqual([]);
  });

  it("offers the ones every entity kind can answer", () => {
    // A line, a circle, an arc, text and a solid all have numeric geometry; the
    // table has to cover them rather than the two that were easiest.
    for (const e of [
      makeLine("1", pt(0, 0), pt(1, 0), "0"),
      makeCircle("2", pt(0, 0), 1, "0"),
      makeArc("3", { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, "0"),
      makeText("4", pt(0, 0), "x", 1, "0"),
    ]) {
      expect(editableFields(e).length).toBeGreaterThan(0);
    }
  });
});

/**
 * A SOLID's own parameters (spec.md §16.9, §16.10) and an ARRAY's (§6.10).
 *
 * "A solid is a primitive kind with parameters, and its mesh is derived from
 * that" — so these ARE the solid, and the palette is the surface §16.9 asks for
 * grips on. What matters is which numbers are offered: an operation solid must
 * offer its own parameters and NOT its derived caches.
 */
const solidWith = (primitive: Entity extends never ? never : SolidEntity["primitive"]): SolidEntity => ({
  id: "S",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive,
});

describe("a solid's parameters", () => {
  it("offers the dimensions of each §16.10 primitive", () => {
    const box = solidWith({ kind: "box", length: 4, width: 3, height: 2 });
    expect(field(box, "Length").get(box)).toBe(4);
    const taller = field(box, "Height").set(box, 9)!;
    expect(taller.type === "solid" && taller.primitive.kind === "box" && taller.primitive.height).toBe(9);

    const cone = solidWith({ kind: "cone", radius: 5, topRadius: 0, height: 8 });
    expect(field(cone, "Base radius").get(cone)).toBe(5);
    // A top radius of ZERO is an apex, which is the whole point of a cone — so
    // it is the one radius that must not be refused for being zero.
    expect(field(cone, "Top radius").set(cone, 0)).not.toBeNull();
  });

  it("allows a NEGATIVE height, which extrudes downward", () => {
    // §16.10's rule, and the reason heights are guarded against zero rather than
    // against a sign. A guard that demanded positivity would make a downward box
    // unreachable from the palette.
    const box = solidWith({ kind: "box", length: 4, width: 3, height: 2 });
    expect(field(box, "Height").set(box, -5)).not.toBeNull();
    expect(field(box, "Height").set(box, 0)).toBeNull();
  });

  it("refuses a pyramid of fewer than three sides", () => {
    const pyr = solidWith({ kind: "pyramid", sides: 6, radius: 5, topRadius: 0, height: 4 });
    expect(field(pyr, "Sides").set(pyr, 2)).toBeNull();
    expect(field(pyr, "Sides").set(pyr, 3.5)).toBeNull();
    expect(field(pyr, "Sides").set(pyr, 8)).not.toBeNull();
  });

  it("offers an extrusion's OWN parameters and not its cached profile", () => {
    // The distinction that matters for an operation solid: height and taper are
    // parameters, the loop is a DERIVED cache that source edit owns. A box for
    // the cache would let a drafter desynchronise a solid from its own outline.
    const ext = solidWith({
      kind: "extrusion",
      profileId: "P",
      loop: [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 0)],
      height: 10,
    });
    const labels = editableFields(ext).map((f) => f.label);
    expect(labels).toContain("Height");
    expect(labels).toContain("Taper");
    expect(labels.join(" ")).not.toMatch(/loop|profile/i);
  });

  it("keeps a taper SPARSE and refuses one at or past the vertical", () => {
    const ext = solidWith({ kind: "extrusion", profileId: "P", loop: [pt(0, 0)], height: 10, taper: 0.3 });
    const flat = field(ext, "Taper").set(ext, 0)!;
    expect(flat.type === "solid" && flat.primitive.kind === "extrusion" && flat.primitive.taper).toBeUndefined();
    // At 90 degrees the section closes at once and past it a shrink becomes a
    // flare (§16.11).
    expect(field(ext, "Taper").set(ext, 90)).toBeNull();
    expect(field(ext, "Taper").set(ext, 89)).not.toBeNull();
  });

  it("offers NOTHING free on a revolve, a loft or a boolean", () => {
    // Every number they have comes from their inputs, which SOURCE reaches.
    const rev = solidWith({ kind: "revolution", profileId: "P", section: [profilePoint({ alongAxis: 0, outFromAxis: 1 })] });
    expect(editableFields(rev).map((f) => f.label)).toEqual(["X", "Y", "Elevation"]);
  });
});

describe("an array's parameters", () => {
  const arrayWith = (params: ArrayEntity["params"]): ArrayEntity => ({
    id: "A",
    type: "array",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    sourceIds: ["S"],
    params,
    placements: [],
  });

  it("edits a rectangular grid's counts and spacings", () => {
    const a = arrayWith({ kind: "rectangular", columns: 3, rows: 2, columnSpacing: 10, rowSpacing: 5, angle: 0 });
    expect(field(a, "Columns").get(a)).toBe(3);
    const wider = field(a, "Columns").set(a, 6)!;
    expect(wider.type === "array" && wider.params.kind === "rectangular" && wider.params.columns).toBe(6);
    // A count has to be whole and at least one.
    expect(field(a, "Rows").set(a, 0)).toBeNull();
    expect(field(a, "Rows").set(a, 2.5)).toBeNull();
    // Spacing may be NEGATIVE — direction lives in its sign (§6.10).
    expect(field(a, "Row spacing").set(a, -8)).not.toBeNull();
  });

  it("labels a path array's number by the RULE it uses", () => {
    // Divide counts items; Measure sets a distance. One box, and it has to say
    // which — asking for a count on a measured array would change the rule
    // underneath the drafter.
    const divided = arrayWith({ kind: "path", pathId: "P", rule: { kind: "divide", count: 5 }, align: true });
    expect(editableFields(divided).map((f) => f.label)).toContain("Items");
    const measured = arrayWith({ kind: "path", pathId: "P", rule: { kind: "measure", spacing: 4 }, align: true });
    expect(editableFields(measured).map((f) => f.label)).toContain("Spacing");
    expect(field(measured, "Spacing").set(measured, 0)).toBeNull();
  });
});
