import { describe, expect, it } from "vitest";
import { SVG_LENGTH_UNRESOLVED, importSvg, isSimilarity, parseTransform } from "./svgImport";
import { parsePath } from "./svgPath";
import { parseXml } from "./svgXml";
import type { Entity } from "../engine/scene/entity";

/**
 * SVG import (spec.md §13.2).
 *
 * ⚠ **The claims worth testing are the ones a wrong answer looks RIGHT for.**
 * An importer that mirrors a drawing produces a plausible picture; one that
 * treats bézier controls as fit points produces a curve of the right shape
 * through the wrong points; one that reads `1-2` as one number produces geometry
 * that is merely somewhere else. None of those looks broken, so each is asserted
 * against a number rather than against "it drew something".
 */

let seq = 0;
const ids = () => `E${++seq}`;
const doc = (body: string, attrs = 'viewBox="0 0 100 100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

const imported = (body: string, attrs?: string): Entity[] => {
  const r = importSvg(doc(body, attrs), ids);
  expect(r).not.toBeNull();
  return r!.entities;
};

describe("the XML reader", () => {
  it("reads elements, attributes and nesting", () => {
    const root = parseXml('<svg a="1"><g b="2"><line x1="0"/></g></svg>')!;
    expect(root.name).toBe("svg");
    expect(root.attrs.a).toBe("1");
    expect(root.children[0].name).toBe("g");
    expect(root.children[0].children[0].attrs.x1).toBe("0");
  });

  it("strips a namespace prefix from a TAG but keeps one on an ATTRIBUTE", () => {
    // ⚠ Two different rules, and both are needed: `<svg:path>` and `<path>` are
    // the same element, while `inkscape:label` and `label` are different
    // attributes — the prefix is what says which program wrote it.
    const root = parseXml('<svg:svg><svg:g inkscape:label="Walls"/></svg:svg>')!;
    expect(root.name).toBe("svg");
    expect(root.children[0].name).toBe("g");
    expect(root.children[0].attrs["inkscape:label"]).toBe("Walls");
  });

  it("skips comments, processing instructions and DOCTYPEs", () => {
    const root = parseXml('<?xml version="1.0"?><!-- <line/> --><svg><rect/></svg>')!;
    expect(root.name).toBe("svg");
    expect(root.children).toHaveLength(1);
    expect(root.children[0].name).toBe("rect");
  });

  it("unescapes the five predefined entities", () => {
    const root = parseXml('<svg id="a &amp; b &lt;c&gt;"/>')!;
    expect(root.attrs.id).toBe("a & b <c>");
  });

  it("returns NULL for what is not a document, rather than half a tree", () => {
    // ⚠ A partial tree is the worst of the three outcomes: it produces SOME
    // geometry, so it looks like the import worked.
    expect(parseXml("not xml at all")).toBeNull();
    expect(parseXml("<a/><b/>")).toBeNull();
  });
});

describe("path data — the lexer, which is where the difficulty is", () => {
  it("splits numbers that run together", () => {
    // `1-2` is TWO numbers. A reader that splits on whitespace reads one.
    const [sub] = parsePath("M0 0L1-2");
    expect(sub.segs[0]).toEqual({ kind: "line", to: { x: 1, y: -2 } });
  });

  it("reads an exponent as part of ONE number", () => {
    const [sub] = parsePath("M0 0L1e2 3");
    expect(sub.segs[0]).toEqual({ kind: "line", to: { x: 100, y: 3 } });
  });

  it("repeats the previous command when the letter is omitted", () => {
    const [sub] = parsePath("M0 0 L1 1 2 2");
    expect(sub.segs).toHaveLength(2);
    expect(sub.segs[1]).toEqual({ kind: "line", to: { x: 2, y: 2 } });
  });

  it("⚠ reads a REPEATED `M` as an implicit LINE, not a second move", () => {
    // The specification's rule, and the one most often missed. As two moves this
    // would be two subpaths and no geometry at all.
    const subs = parsePath("M0 0 1 1");
    expect(subs).toHaveLength(1);
    expect(subs[0].segs).toEqual([{ kind: "line", to: { x: 1, y: 1 } }]);
  });

  it("takes relative commands from the cursor", () => {
    const [sub] = parsePath("M10 10 l5 0 l0 5");
    expect(sub.segs[0]).toEqual({ kind: "line", to: { x: 15, y: 10 } });
    expect(sub.segs[1]).toEqual({ kind: "line", to: { x: 15, y: 15 } });
  });

  it("closes a subpath and starts the next one at the SAME anchor", () => {
    const subs = parsePath("M0 0 L1 0 Z L2 0");
    expect(subs[0].closed).toBe(true);
    // The second subpath begins where the first did, because `Z` returned the
    // cursor there — not at (1, 0) where the line ended.
    expect(subs[1].start).toEqual({ x: 0, y: 0 });
  });

  it("elevates a quadratic to the cubic that draws the SAME curve", () => {
    // Exact, not an approximation: the controls sit two thirds of the way from
    // each end toward the quadratic's single control.
    const [sub] = parsePath("M0 0 Q3 3 6 0");
    expect(sub.segs[0]).toEqual({
      kind: "cubic",
      c1: { x: 2, y: 2 },
      c2: { x: 4, y: 2 },
      to: { x: 6, y: 0 },
    });
  });

  it("reflects the previous control for S, and uses the point itself when there is none", () => {
    const [a] = parsePath("M0 0 C1 1 2 2 3 3 S5 5 6 6");
    // Reflection of (2,2) about (3,3) is (4,4).
    expect((a.segs[1] as { c1: { x: number } }).c1).toEqual({ x: 4, y: 4 });
    const [b] = parsePath("M0 0 L1 1 S5 5 6 6");
    // No previous cubic, so the first control IS the current point.
    expect((b.segs[1] as { c1: { x: number } }).c1).toEqual({ x: 1, y: 1 });
  });

  it("⚠ reads arc FLAGS that are glued to the next number", () => {
    // `a1 1 0 011 1` is rx=1 ry=1 rot=0 largeArc=0 sweep=1 dx=1 dy=1 — real
    // editors emit this, and a character-wise reader gets it wrong.
    const [sub] = parsePath("M0 0 a1 1 0 011 1");
    expect(sub.segs[0]).toMatchObject({
      kind: "arc",
      rx: 1,
      ry: 1,
      largeArc: false,
      sweep: true,
      to: { x: 1, y: 1 },
    });
  });

  it("keeps what it read when a command runs out of numbers", () => {
    const subs = parsePath("M0 0 L1 1 L2");
    expect(subs[0].segs).toHaveLength(1);
  });
});

describe("transforms", () => {
  it("composes LEFT TO RIGHT, so the rightmost acts first", () => {
    // translate then scale: the scale applies to the geometry, the translate to
    // the result. Reversed, the translation would be scaled too — a classic and
    // silent way to import a drawing in the wrong place.
    const m = parseTransform("translate(10 0) scale(2)");
    expect(m.e).toBe(10);
    expect(m.a).toBe(2);
  });

  it("rotates about a POINT when given three arguments", () => {
    const m = parseTransform("rotate(90 1 0)");
    // (1,0) is the pivot and must not move.
    expect(m.a).toBeCloseTo(0, 9);
    expect(m.e).toBeCloseTo(1, 9);
    expect(m.f).toBeCloseTo(-1, 9);
  });

  it("knows a similarity from a shear", () => {
    expect(isSimilarity(parseTransform("rotate(30) scale(2)"))).toBe(true);
    expect(isSimilarity(parseTransform("scale(2 3)"))).toBe(false);
    expect(isSimilarity(parseTransform("skewX(20)"))).toBe(false);
  });
});

describe("⚠ the Y axis flips", () => {
  it("puts the TOP of the viewBox at the top", () => {
    // The decision that, got wrong, produces a drawing that is upside down and
    // otherwise perfect. In SVG y = 10 is NEAR THE TOP of a 100-tall viewBox, so
    // it must arrive at a HIGH y in Draft.
    const [line] = imported('<line x1="0" y1="10" x2="0" y2="90"/>') as [
      Extract<Entity, { type: "line" }>,
    ];
    expect(line.a.y).toBe(90);
    expect(line.b.y).toBe(10);
  });

  it("leaves X alone", () => {
    const [line] = imported('<line x1="10" y1="0" x2="90" y2="0"/>') as [
      Extract<Entity, { type: "line" }>,
    ];
    expect(line.a.x).toBe(10);
    expect(line.b.x).toBe(90);
  });

  it("honours a viewBox that does not start at the origin", () => {
    const [line] = imported('<line x1="50" y1="50" x2="50" y2="50"/>', 'viewBox="50 50 10 10"');
    const l = line as Extract<Entity, { type: "line" }>;
    expect(l.a.x).toBe(0);
    expect(l.a.y).toBe(10);
  });
});

describe("shapes map onto §5's entities", () => {
  it("reads a rect as a CLOSED polyline of four corners", () => {
    const [e] = imported('<rect x="10" y="10" width="20" height="30"/>');
    expect(e.type).toBe("polyline");
    const poly = e as Extract<Entity, { type: "polyline" }>;
    expect(poly.closed).toBe(true);
    expect(poly.vertices).toHaveLength(4);
    // Flipped: SVG's y = 10 top edge is the HIGH y here, and the rect is 30 tall.
    expect(Math.max(...poly.vertices.map((v) => v.y))).toBe(90);
    expect(Math.min(...poly.vertices.map((v) => v.y))).toBe(60);
  });

  it("reads a circle as a CIRCLE under a similarity", () => {
    const [e] = imported('<circle cx="50" cy="50" r="20"/>');
    expect(e.type).toBe("circle");
    expect((e as Extract<Entity, { type: "circle" }>).radius).toBe(20);
  });

  it("reads a circle under a NON-uniform scale as an ellipse, rather than lying", () => {
    // ⚠ The case a naive importer gets wrong by reading `r` and calling it a
    // radius: under `scale(2 1)` that circle is not a circle any more.
    const [e] = imported('<g transform="scale(2 1)"><circle cx="10" cy="10" r="5"/></g>');
    expect(e.type).toBe("ellipse");
    const el = e as Extract<Entity, { type: "ellipse" }>;
    expect(Math.hypot(el.major.x, el.major.y)).toBeCloseTo(10, 9);
    expect(el.ratio).toBeCloseTo(0.5, 9);
  });

  it("keeps §5.6's ratio at or below 1 whichever axis is longer", () => {
    // The invariant that decides which transformed radius is the MAJOR one.
    const [e] = imported('<ellipse cx="10" cy="10" rx="2" ry="8"/>');
    const el = e as Extract<Entity, { type: "ellipse" }>;
    expect(el.ratio).toBeLessThanOrEqual(1);
    expect(Math.hypot(el.major.x, el.major.y)).toBeCloseTo(8, 9);
  });

  it("reads a polygon as closed and a polyline as open", () => {
    const [poly] = imported('<polygon points="0,0 10,0 10,10"/>');
    expect((poly as Extract<Entity, { type: "polyline" }>).closed).toBe(true);
    const [line] = imported('<polyline points="0,0 10,0 10,10"/>');
    expect((line as Extract<Entity, { type: "polyline" }>).closed).toBe(false);
  });
});

describe("paths become the entities they are made of", () => {
  it("makes ONE polyline from a run of straight segments", () => {
    // Not one spline through them, and not four lines: §5.2's polyline is what a
    // chain of segments IS, and a drafter editing it expects one object.
    const out = imported('<path d="M0 0 L10 0 L10 10 L0 10"/>');
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe("polyline");
    expect((out[0] as Extract<Entity, { type: "polyline" }>).vertices).toHaveLength(4);
  });

  it("makes a LINE from a lone segment rather than a two-point polyline", () => {
    const out = imported('<path d="M0 0 L10 10"/>');
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe("line");
  });

  it("splits a path at a CURVE, because §5 has no mixed entity", () => {
    const out = imported('<path d="M0 0 L10 0 C15 0 20 5 20 10 L30 10"/>');
    expect(out.map((e) => e.type)).toEqual(["line", "spline", "line"]);
  });

  it("⚠ a bézier arrives as a spline THROUGH the curve, not through its controls", () => {
    // The trap `dxfImport` names and this module inherits: treating control
    // points as fit points produces a curve of roughly the right shape that
    // passes through points the original never touched.
    //
    // This cubic's controls reach y = 30; the curve itself peaks at 22.5. An
    // importer that stored the controls would have a point at y = 30.
    const out = imported('<path d="M0 0 C0 30 20 30 20 0"/>');
    const spline = out[0] as Extract<Entity, { type: "spline" }>;
    expect(spline.type).toBe("spline");
    // ⚠ The extreme is a MINIMUM, and getting that backwards is the y-flip
    // catching the test author: SVG's y grows DOWN, so controls at y = +30 bulge
    // the curve DOWNWARD, which after the flip is BELOW its endpoints.
    const peak = Math.min(...spline.points.map((p) => p.y));
    expect(peak).toBeCloseTo(100 - 22.5, 6);
    // And NOT where the controls are: that is the whole claim.
    expect(peak).not.toBeCloseTo(100 - 30, 1);
  });

  it("ends the spline exactly ON the bézier's endpoints", () => {
    // The property that says it was evaluated rather than approximated at the
    // ends: a bézier passes through its first and last control exactly.
    const out = imported('<path d="M0 0 C0 30 20 30 20 0"/>');
    const spline = out[0] as Extract<Entity, { type: "spline" }>;
    expect(spline.points[0]).toEqual({ x: 0, y: 100 });
    expect(spline.points[spline.points.length - 1]).toEqual({ x: 20, y: 100 });
  });

  it("reads a CIRCULAR arc as an ARC, which is what a rounded rectangle is made of", () => {
    const out = imported('<path d="M0 0 A10 10 0 0 1 10 10"/>');
    expect(out[0].type).toBe("arc");
    const arc = out[0] as Extract<Entity, { type: "arc" }>;
    expect(arc.radius).toBeCloseTo(10, 9);
  });

  it("⚠ samples a true ELLIPTICAL arc along the ellipse, never along its chord", () => {
    // An arc imported as its own chord is a straight line pretending to be a
    // curve — the first version of this importer did exactly that.
    const out = imported('<path d="M0 0 A20 10 0 0 1 40 0"/>');
    const spline = out[0] as Extract<Entity, { type: "spline" }>;
    expect(spline.type).toBe("spline");
    const ys = spline.points.map((p) => p.y);
    // ⚠ **The flip caught the test author twice on this axis**, which is worth
    // more than the assertion: `sweep=1` runs the parameter from π to 2π, where
    // SVG's y is NEGATIVE — upward on screen — so after the flip the arc bulges
    // UP, to 110. An importer that sampled the chord would leave every point at
    // exactly 100.
    expect(Math.max(...ys)).toBeGreaterThan(101);
    expect(Math.max(...ys)).toBeCloseTo(110, 6);
  });
});

describe("radii too small to span the endpoints", () => {
  it("⚠ grows them until they just reach, so the arc TOUCHES its own ends", () => {
    // A MUTATION SURVIVOR, and a missing case rather than a fixture problem.
    // SVG says radii that cannot span their endpoints are scaled up until they
    // can — refusing instead would drop geometry every browser draws. Uncorrected,
    // the solve produces an arc from (10,0) to (30,0) for a path whose endpoints
    // are (0,0) and (40,0): a curve floating clear of the line it belongs to.
    //
    // Asserted on the ENDPOINTS rather than on the radius, because that is the
    // consequence a drafter would see.
    const out = imported('<path d="M0 0 A10 5 0 0 1 40 0"/>');
    const spline = out[0] as Extract<Entity, { type: "spline" }>;
    expect(spline.type).toBe("spline");
    expect(spline.points[0].x).toBeCloseTo(0, 6);
    expect(spline.points[spline.points.length - 1].x).toBeCloseTo(40, 6);
    // And it is a real half-ellipse: 10 deep once the radii are doubled.
    expect(Math.max(...spline.points.map((q) => q.y))).toBeCloseTo(110, 6);
  });
});

describe("what is reported rather than silently lost", () => {
  it("counts text, images and uses", () => {
    const r = importSvg(doc('<text x="0" y="0">hi</text><image/><use/>'), ids)!;
    expect(r.unsupported.get("text")).toBe(1);
    expect(r.unsupported.get("image")).toBe(1);
    expect(r.unsupported.get("use")).toBe(1);
  });

  it("reports a rounded rectangle's corners, and still imports the rectangle", () => {
    const r = importSvg(doc('<rect x="0" y="0" width="10" height="10" rx="2"/>'), ids)!;
    expect(r.unsupported.get("rounded rectangle corners")).toBe(1);
    expect(r.entities).toHaveLength(1);
  });

  it("says NOTHING for a file it read completely", () => {
    // A warning that fires on every import is one a drafter learns to ignore —
    // §13.2's rule for the DXF writer, read backwards.
    const r = importSvg(doc('<line x1="0" y1="0" x2="1" y2="1"/>'), ids)!;
    expect(r.unsupported.size).toBe(0);
  });

  it("does NOT draw defs, symbols or clip paths", () => {
    const r = importSvg(doc('<defs><line x1="0" y1="0" x2="9" y2="9"/></defs>'), ids)!;
    expect(r.entities).toHaveLength(0);
  });
});

describe("groups become layers", () => {
  it("takes an Inkscape label, an id, or nothing", () => {
    const r = importSvg(
      doc('<g inkscape:label="Walls"><line x1="0" y1="0" x2="1" y2="1"/></g><g id="Doors"><line x1="0" y1="0" x2="2" y2="2"/></g><g><line x1="0" y1="0" x2="3" y2="3"/></g>'),
      ids,
    )!;
    expect(r.layers).toEqual(["Walls", "Doors"]);
    expect(r.entities.map((e) => e.layerId)).toEqual(["Walls", "Doors", "0"]);
  });

  it("nests transforms through groups", () => {
    const [e] = imported('<g transform="translate(10 0)"><g transform="translate(0 10)"><line x1="0" y1="0" x2="0" y2="0"/></g></g>');
    const line = e as Extract<Entity, { type: "line" }>;
    expect(line.a.x).toBe(10);
    expect(line.a.y).toBe(90);
  });
});

describe("refusals", () => {
  it("returns null for a document whose root is not <svg>", () => {
    expect(importSvg("<html><body/></html>", ids)).toBeNull();
  });

  it("returns null for something that is not XML at all", () => {
    expect(importSvg("%PDF-1.4 …", ids)).toBeNull();
  });
});

/**
 * ⛔⛔ **`10mm` IS NOT 10 — a silent 3.78x scale error in a CAD program.**
 *
 * The reader matched the number and dropped the suffix, so a rectangle stated in
 * millimetres arrived at the millimetre COUNT in user units. ⚠ **A filled-in
 * clip is visible as a shape; a wrong scale is only visible if you measure** —
 * and the reason to import a file is that you trust what arrives.
 *
 * ⚠⚠ **`10px` CANNOT TEST THIS.** A px IS a user unit, so it reads 10 whether
 * the suffix is honoured or thrown away. The cases below are `mm`, `in`, `cm`,
 * `pt` and `pc` for that reason — a fixture that cannot distinguish the two
 * behaviours is not evidence, whichever way it comes out.
 */
describe("⛔⛔ a length's UNIT is honoured, not discarded", () => {
  const widthOf = (v: string): number => {
    const r = importSvg(doc(`<rect x="0" y="0" width="${v}" height="5" stroke="#000"/>`), ids)!;
    const vs = (r.entities[0] as unknown as { vertices: { x: number }[] }).vertices;
    return Math.max(...vs.map((q) => q.x)) - Math.min(...vs.map((q) => q.x));
  };

  it("⛔ the absolute units all convert, at their fixed ratios", () => {
    expect(widthOf("10"), "a bare number is user units").toBeCloseTo(10, 9);
    expect(widthOf("10px"), "a px IS a user unit — cannot distinguish, kept as a control").toBeCloseTo(10, 9);
    // ⛔ These are the cases with teeth. 96 user units to the inch.
    expect(widthOf("10mm")).toBeCloseTo((10 * 96) / 25.4, 9);
    expect(widthOf("10in")).toBeCloseTo(960, 9);
    expect(widthOf("10cm")).toBeCloseTo((10 * 96) / 2.54, 9);
    expect(widthOf("10pt")).toBeCloseTo((10 * 96) / 72, 9);
    expect(widthOf("10pc")).toBeCloseTo(160, 9);
    // ⚠ And the conversion must not be a no-op dressed as one.
    expect(widthOf("10mm")).not.toBeCloseTo(10, 3);
  });

  it("⚠ the suffix is read case-insensitively, as CSS says", () => {
    expect(widthOf("10MM")).toBeCloseTo(widthOf("10mm"), 9);
    expect(widthOf("10In")).toBeCloseTo(960, 9);
  });

  /**
   * ⚠ `em`, `ex` and `%` need a font or a viewport this reader does not have.
   * REPORTED and left as the bare number, on `objectBoundingBox`'s terms:
   * guessing would place geometry confidently at the wrong size.
   */
  it("⚠ a unit needing a font or a viewport is REPORTED, not guessed", () => {
    for (const [v, key] of [
      ["50%", SVG_LENGTH_UNRESOLVED.percent],
      ["3em", SVG_LENGTH_UNRESOLVED.em],
      ["3ex", SVG_LENGTH_UNRESOLVED.ex],
      ["3wibble", SVG_LENGTH_UNRESOLVED.unknown],
    ] as const) {
      const r = importSvg(doc(`<rect x="0" y="0" width="${v}" height="5" stroke="#000"/>`), ids)!;
      expect([...r.overdrawn], v).toEqual([[key, 1]]);
    }
  });

  it("⚠ CONTROL — an ordinary unitless drawing reports nothing", () => {
    const r = importSvg(doc(`<rect x="0" y="0" width="10" height="5" stroke="#000"/>`), ids)!;
    expect([...r.overdrawn]).toEqual([]);
  });

  /**
   * ⛔⛔ **THE ROOT IS DIFFERENT, AND MUST STAY DIFFERENT.**
   *
   * §8.1 makes a drawing's units the drafter's business rather than the file's,
   * so `width="210mm"` on the `<svg>` states the page it was drawn for — not the
   * size Draft should give the geometry. **The same suffix means two things
   * depending on where it sits**, and a tidy-up that "fixed" the root would
   * quietly rescale every drawing that states its paper size.
   */
  it("⛔⛔ the ROOT's own mm is still ignored — the geometry does not move", () => {
    const body = `<rect x="0" y="0" width="10" height="5" stroke="#000"/>`;
    const plain = importSvg(doc(body, 'width="100" height="100"'), ids)!;
    const paper = importSvg(doc(body, 'width="100mm" height="100mm"'), ids)!;
    const xs = (r: { entities: Entity[] }) =>
      (r.entities[0] as unknown as { vertices: { x: number; y: number }[] }).vertices.map((q) => [
        Number(q.x.toFixed(6)),
        Number(q.y.toFixed(6)),
      ]);
    expect(xs(paper), "a page size is not a scale factor").toEqual(xs(plain));
    expect([...paper.overdrawn], "and it is not a loss to report either").toEqual([]);
  });
});
