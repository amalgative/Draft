import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { mkdirSync, writeFileSync } from "node:fs";
import type { BlockDefinition } from "../scene/block";
import { makeBlockRefFields } from "../scene/block";
import {
  BY_BLOCK,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makeSpline,
  makePolyline,
  makeText,
  type Entity,
  type PolyVertex,
} from "../scene/entity";
import { defaultLayers } from "../scene/layer";
import { exactLoopArea } from "../scene/regionArea";
import { importDxf } from "../../io/dxfImport";
import { cubicAt, splineSpans } from "../geometry/spline";
import type { ProfileLookups } from "./profileCheck";
import { HEAL_RELATIVE, planProfileExport, writeProfileDxf, type CutPath, type Refusal } from "./profileExport";

/**
 * CAM S2 + S3 — the profile export and the healing inside it (`docs/internal/CAM_SCOPE.md` §3).
 *
 * ⚠ **Every fixture is built to DISTINGUISH.** A plate drawn anticlockwise passes
 * under "never reverse"; so the plate here is drawn CLOCKWISE, and the hole
 * anticlockwise (a circle is stored that way), and each must come out the other
 * way round. A gap of 0.05 heals under any tolerance above it; so beside it sits
 * a gap of 0.2 that must NOT, and the same sheet scaled by 1000 must heal 50.
 *
 * ⚠⚠ **Read back through Draft's reader here, and through `ezdxf` by the gate.**
 * `profile-*.dxf` and the expectations are left in `/tmp/amdr-dxf-samples` for
 * `npm run dxf:oracle`, which computes each polyline's signed area with ITS OWN
 * bulge arithmetic over what ITS OWN parser read — see `tools/dxfOracle.mjs`.
 */

const NONE: ProfileLookups = { block: () => undefined, arrayItems: () => [] };
const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });
const line = (id: string, ax: number, ay: number, bx: number, by: number, layer = "0"): Entity =>
  makeLine(id, { x: ax, y: ay }, { x: bx, y: by }, layer);

/** A rectangle drawn CLOCKWISE — against the convention for a part. */
const cwRect = (id: string, x: number, y: number, w: number, h: number): Entity =>
  makePolyline(id, [v(x, y), v(x, y + h), v(x + w, y + h), v(x + w, y)], true, "0");

/**
 * A rectangle of four LINES with its last corner left open by `gap` along the
 * bottom edge, so it only closes if the export bridges it.
 */
const openRect = (p: string, x: number, y: number, w: number, h: number, gap: number): Entity[] => [
  line(`${p}1`, x + gap, y, x + w, y),
  line(`${p}2`, x + w, y, x + w, y + h),
  line(`${p}3`, x + w, y + h, x, y + h),
  line(`${p}4`, x, y + h, x, y),
];

/**
 * An obround slot of two LINES and two ARC entities — a hole that is exact only
 * if its ends are written as bulges.
 */
const slot = (p: string, cx: number, cy: number, halfLen: number, r: number): Entity[] => [
  line(`${p}l1`, cx - halfLen, cy - r, cx + halfLen, cy - r),
  makeArc(`${p}a1`, { center: { x: cx + halfLen, y: cy }, radius: r, startAngle: -Math.PI / 2, endAngle: Math.PI / 2 }, "0"),
  line(`${p}l2`, cx + halfLen, cy + r, cx - halfLen, cy + r),
  makeArc(`${p}a2`, { center: { x: cx - halfLen, y: cy }, radius: r, startAngle: Math.PI / 2, endAngle: (3 * Math.PI) / 2 }, "0"),
];

const plan = (es: Entity[], tol?: number, lookups: ProfileLookups = NONE) => planProfileExport(es, lookups, tol);
const write = (paths: readonly CutPath[], version: "R12" | "R2000" = "R2000") =>
  writeProfileDxf(paths, defaultLayers(), "sheet", version, "millimeters");

/** What Draft's own reader finds in a written file: each polyline, with its signed area. */
function readBack(text: string) {
  let n = 0;
  const r = importDxf(text, () => `r${++n}`);
  return {
    all: r.entities,
    polylines: r.entities
      .filter((e): e is Extract<Entity, { type: "polyline" }> => e.type === "polyline")
      .map((e) => ({ e, area: exactLoopArea(e.vertices), arcs: e.vertices.filter((q) => q.bulge).length })),
  };
}

/* ─────────────────────────────────────────────────────────── direction */

describe("S2: direction — parts anticlockwise, holes clockwise, whatever was drawn", () => {
  const drawn = [cwRect("plate", 0, 0, 100, 60), makeCircle("bore", { x: 20, y: 20 }, 5, "0")];

  it("the plate drawn clockwise comes out anticlockwise, the bore the other way", () => {
    const p = plan(drawn);
    expect(p.refusals).toEqual([]);
    const plate = p.paths.find((x) => x.role === "part")!;
    const bore = p.paths.find((x) => x.role === "hole")!;
    expect(exactLoopArea(plate.vertices), "a part must run anticlockwise").toBeGreaterThan(0);
    expect(exactLoopArea(bore.vertices), "a hole must run clockwise").toBeLessThan(0);
    // Both were drawn the wrong way, so both were turned — the control that the
    // fixture actually asked the question.
    expect(plate.reversed).toBe(true);
    expect(bore.reversed).toBe(true);
  });

  it.each(["R2000", "R12"] as const)("⚠ and Draft's reader agrees after the round trip (%s)", (version) => {
    const { polylines } = readBack(write(plan(drawn).paths, version).text);
    expect(polylines).toHaveLength(2);
    const [big, small] = [...polylines].sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    expect(big.area).toBeCloseTo(6000, 9);
    expect(small.area, "the bore: clockwise, and still an exact circle").toBeCloseTo(-Math.PI * 25, 9);
    expect(small.arcs, "a circle written as two bulges, not facets").toBe(2);
  });

  it("a contour already the right way round is left alone", () => {
    const p = plan([makePolyline("sq", [v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true, "0")]);
    expect(p.paths[0].reversed).toBe(false);
    expect(p.paths[0].vertices[0]).toEqual(v(0, 0));
  });
});

/* ──────────────────────────────────────────────────────── arcs as bulges */

describe("S2: arcs stay arcs", () => {
  it("a slot of lines and ARC entities is one closed polyline with two bulges, not facets", () => {
    const p = plan([cwRect("plate", 0, 0, 100, 60), ...slot("s", 50, 30, 10, 4)]);
    const hole = p.paths.find((x) => x.role === "hole")!;
    expect(hole.closed).toBe(true);
    expect(hole.vertices, "four spans: two lines, two arcs — a faceted arc would be dozens").toHaveLength(4);
    // tan(π/4), which is 0.9999999999999999 in doubles — a half-circle each.
    expect(hole.vertices.filter((q) => Math.abs(Math.abs(q.bulge ?? 0) - 1) < 1e-12)).toHaveLength(2);
    // Exact area of an obround: the rectangle plus one whole circle.
    expect(exactLoopArea(hole.vertices)).toBeCloseTo(-(20 * 8 + Math.PI * 16), 9);
  });

  it("⚠ an OPEN chain keeps its arcs too — a U-shaped score line", () => {
    const u = [
      line("u1", 0, 10, 0, 0),
      makeArc("u2", { center: { x: 5, y: 0 }, radius: 5, startAngle: Math.PI, endAngle: 2 * Math.PI }, "0"),
      line("u3", 10, 0, 10, 10),
    ];
    const p = plan(u);
    const open = p.paths.find((x) => !x.closed)!;
    expect(open.vertices, "three spans and the last point").toHaveLength(4);
    expect(open.vertices.filter((q) => Math.abs(Math.abs(q.bulge ?? 0) - 1) < 1e-12)).toHaveLength(1);
    const { polylines } = readBack(write(p.paths).text);
    expect(polylines[0].arcs, "the half-circle, still one bulge after the round trip").toBe(1);
  });

  it.each(["R2000", "R12"] as const)("⚠ the bulges are IN the file (%s)", (version) => {
    const { text } = write(plan([cwRect("plate", 0, 0, 100, 60), ...slot("s", 50, 30, 10, 4)]).paths, version);
    // Group 42 is the bulge on both LWPOLYLINE and R12's VERTEX.
    expect(text).toMatch(/\r\n42\r\n-?1(\.0+)?\r\n/);
    const { polylines } = readBack(text);
    const hole = polylines.find((x) => x.area < 0)!;
    expect(hole.arcs).toBe(2);
    expect(hole.area).toBeCloseTo(-(20 * 8 + Math.PI * 16), 9);
  });
});

/* ─────────────────────────────────────────────────────────────── healing */

describe("S3: healing — within a stated tolerance, relative to the drawing", () => {
  /**
   * A 600 × 400 sheet — a real laser bed — so the default is 721 × 1e-4 ≈ 0.072.
   * Two outlines on it: one open by 0.05, one by 0.2.
   */
  const sheet = (k = 1) => [
    ...openRect("a", 0, 0, 200 * k, 100 * k, 0.05 * k),
    ...openRect("b", 300 * k, 0, 200 * k, 100 * k, 0.2 * k),
    // A fixed extent, so the tolerance is known: a part in the far corner.
    makePolyline("far", [v(580 * k, 380 * k), v(600 * k, 380 * k), v(600 * k, 400 * k), v(580 * k, 400 * k)], true, "0"),
  ];

  it("the default is HEAL_RELATIVE of the extent, in drawing units", () => {
    const p = plan(sheet());
    expect(p.tolerance).toBeCloseTo(Math.hypot(600, 400) * HEAL_RELATIVE, 12);
    expect(p.defaulted).toBe(true);
  });

  it("⚠⚠ the 0.05 gap is bridged, and the bridge is reported with its size and both ends", () => {
    const p = plan(sheet());
    expect(p.bridges).toHaveLength(1);
    expect(p.bridges[0].size).toBeCloseTo(0.05, 12);
    const ends = [p.bridges[0].from, p.bridges[0].to].sort((a, b) => a.x - b.x);
    expect(ends[0]).toEqual({ x: 0, y: 0 });
    expect(ends[1]).toEqual({ x: 0.05, y: 0 });
    // …and it closed: that rectangle is a part now, anticlockwise.
    const healed = p.paths.find((x) => x.closed && Math.abs(exactLoopArea(x.vertices) - 20000) < 1)!;
    expect(healed, "the bridged outline did not come out closed").toBeDefined();
    expect(healed.role).toBe("part");
    expect(exactLoopArea(healed.vertices)).toBeGreaterThan(0);
  });

  it("⚠⚠ the 0.2 gap is NOT bridged: it is written open, and it is on the open list with its gap", () => {
    const p = plan(sheet());
    expect(p.refusals).toEqual([]);
    const open = p.paths.filter((x) => !x.closed);
    expect(open).toHaveLength(1);
    expect(p.open).toHaveLength(1);
    expect(p.open[0].gap).toBeCloseTo(0.2, 12);
  });

  it("⚠ relative, not absolute: the same sheet ×1000 heals its 50 and not its 200", () => {
    const p = plan(sheet(1000));
    expect(p.bridges.map((b) => b.size)).toEqual([expect.closeTo(50, 6)]);
    // The control: the ORIGINAL tolerance, absolute, heals nothing at this size.
    expect(plan(sheet(1000), Math.hypot(600, 400) * HEAL_RELATIVE).bridges).toEqual([]);
  });

  it("a tolerance given at the prompt is used, and reported as the drafter's own", () => {
    const p = plan(sheet(), 0.25);
    expect(p.defaulted).toBe(false);
    expect(p.bridges.map((b) => b.size).sort()).toEqual([expect.closeTo(0.05, 12), expect.closeTo(0.2, 12)]);
    expect(p.paths.every((x) => x.closed)).toBe(true);
    // And zero turns healing off.
    expect(plan(sheet(), 0).bridges).toEqual([]);
  });

  it("⚠⚠ an end with TWO candidates is not bridged — it is named as ambiguous", () => {
    // Two lines ending near one loose end: which way it closes is a choice.
    const p = plan([line("a", 0, 0, 10, 0), line("b", 10.01, 0.01, 20, 0), line("c", 10.01, -0.01, 20, -10)], 0.05);
    expect(p.bridges).toEqual([]);
    expect(p.ambiguous.length).toBeGreaterThan(0);
  });

  it("⚠ a stray segment shorter than the tolerance is not healed into a sliver", () => {
    // Its own two ends are within tolerance of each other AND of the chain's end.
    const p = plan([...openRect("r", 0, 0, 100, 50, 0.05), line("stray", 0.01, 0.01, 0.03, 0.02)], 0.1);
    expect(p.paths.some((x) => x.closed && Math.abs(exactLoopArea(x.vertices)) < 1e-3)).toBe(false);
    expect(p.ambiguous.length).toBeGreaterThan(0);
    // Every one of the four ends has two or more candidates, so NOTHING is bridged
    // — not the rectangle through the stray, not the stray to itself.
    expect(p.bridges).toEqual([]);
  });

  it("⚠ JOIN's strictness is untouched: healing lives only in the plan", () => {
    const es = openRect("a", 0, 0, 200, 100, 0.05);
    const before = JSON.stringify(es);
    plan(es, 1);
    expect(JSON.stringify(es)).toBe(before);
  });
});

/* ─────────────────────────────────────────────── what goes, what does not */

describe("S2: blocks exploded, annotation stripped and reported", () => {
  const def = {
    id: "bolt",
    name: "BOLT",
    basePoint: { x: 0, y: 0 },
    entities: [makeCircle("inner", { x: 0, y: 0 }, 3, "0"), makeText("tag", { x: 0, y: 0 }, "M6", 1, "0")],
  } as BlockDefinition;
  const lookups: ProfileLookups = { block: (id) => (id === "bolt" ? def : undefined), arrayItems: () => [] };
  const ref = (id: string, scale: number | { x: number; y: number }): Entity =>
    ({ id, layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("bolt", { x: 10, y: 10 }, { scale }) }) as Entity;
  const label = makeText("label", { x: 2, y: 2 }, "PLATE A", 1, "0");

  it("a bolt-hole block reference is written as a hole at its PLACED size — no INSERT", () => {
    const p = plan([cwRect("plate", 0, 0, 40, 40), ref("r", 2), label], undefined, lookups);
    const { text } = write(p.paths);
    expect(text).not.toMatch(/\r\n0\r\nINSERT\r\n/);
    const { polylines } = readBack(text);
    const hole = polylines.find((x) => x.area < 0)!;
    expect(hole.area, "scale 2 → radius 6, clockwise").toBeCloseTo(-Math.PI * 36, 9);
  });

  it("⚠⚠ text is stripped from the file AND reported — the drawn label and the block's tag", () => {
    const p = plan([cwRect("plate", 0, 0, 40, 40), ref("r", 2), label], undefined, lookups);
    const { text } = write(p.paths);
    expect(text).not.toMatch(/\r\n0\r\n(TEXT|MTEXT)\r\n/);
    expect(readBack(text).all.every((e) => e.type === "polyline")).toBe(true);
    const texts = p.leftOut.find((u) => u.reason === "notLinework" && u.type === "text")!;
    expect(texts.count, "the label and the tag inside the reference").toBe(2);
    expect([...texts.ids].sort()).toEqual(["label", "r"]);
  });

  it("⚠⚠ a reference scaled differently in X and Y is written at the shape it DRAWS", () => {
    // Refused until 2026-09-23, when the block walk drew `{x:2, y:1}` as a
    // uniform 2. It draws the ellipse now, so the laser gets the ellipse: π·6·3.
    const p = plan([cwRect("plate", 0, 0, 40, 40), ref("r", { x: 2, y: 1 })], undefined, lookups);
    expect(p.refusals).toEqual([]);
    const { polylines } = readBack(write(p.paths).text);
    const hole = polylines.find((x) => x.area < 0)!;
    expect(-hole.area / (Math.PI * 18)).toBeCloseTo(1, 2);
  });

  it("⛔ a stretched reference holding what a stretch only APPROXIMATES is REFUSED, not left out", () => {
    // A region's arcs are bulges, and a stretched bulge is tessellated — facets
    // a laser would cut. `placedExactly` names it; the export refuses.
    const disc = {
      id: "disc",
      type: "region",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      loops: [[{ x: -3, y: 0, bulge: 1 }, { x: 3, y: 0, bulge: 1 }]],
    } as Entity;
    const slot = { id: "bolt", name: "SLOT", basePoint: { x: 0, y: 0 }, entities: [disc] } as BlockDefinition;
    const p = plan(
      [cwRect("plate", 0, 0, 40, 40), ref("r", { x: 2, y: 1 })],
      undefined,
      { block: (id) => (id === "bolt" ? slot : undefined), arrayItems: () => [] },
    );
    expect(p.refusals.map((r) => r.kind)).toEqual(["nonUniformScale"]);
    expect(p.paths, "nothing is written when anything is refused").toEqual([]);
  });
});

describe("S2: layers are the drafter's own, passed through", () => {
  const layers = [
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "cut", name: "CUT", color: "#ff0000" },
    { ...defaultLayers()[0], id: "etch", name: "ETCH", color: "#0000ff" },
    { ...defaultLayers()[0], id: "notes", name: "NOTES" },
  ];
  const onLayer = (e: Entity, layerId: string): Entity => ({ ...e, layerId });

  it("⚠ each path is written on its own layer, and an unused layer is not written at all", () => {
    const p = plan([onLayer(cwRect("plate", 0, 0, 40, 40), "cut"), line("score", 5, 20, 35, 20, "etch")]);
    const { text } = writeProfileDxf(p.paths, layers, "sheet", "R2000", "millimeters");
    const r = importDxf(text, (() => { let n = 0; return () => `r${++n}`; })());
    // ⚠ The DXF writer names a layer by its ID (`dxf.ts`, group 8 and the LAYER
    // table alike) — DXFOUT's behaviour, which this export does not change.
    const byLayer = (name: string) => r.entities.filter((e) => r.layers.find((l) => l.id === e.layerId)?.name === name);
    expect(byLayer("cut").map((e) => e.type)).toEqual(["polyline"]);
    expect(byLayer("etch").map((e) => e.type)).toEqual(["polyline"]);
    expect(r.layers.map((l) => l.name), "an operation layer with nothing on it is noise").not.toContain("notes");
  });

  it("⚠ a path joined from two layers takes its first piece's, and says so", () => {
    const p = plan([line("a", 0, 0, 10, 0, "cut"), line("b", 10, 0, 10, 10, "etch"), line("c", 10, 10, 0, 0, "cut")]);
    expect(p.paths).toHaveLength(1);
    expect(p.paths[0].mixedLayers).toBe(true);
    expect(["cut", "etch"]).toContain(p.paths[0].layerId);
    expect(plan([line("a", 0, 0, 10, 0, "cut"), line("b", 10, 0, 10, 10, "cut"), line("c", 10, 10, 0, 0, "cut")]).paths[0].mixedLayers).toBe(false);
  });

  it("⚠ a colour set ByBlock inside a reference is the reference's colour — what is drawn", () => {
    const inner = { ...makeCircle("inner", { x: 0, y: 0 }, 3, "0"), color: "ByBlock" as const };
    const def = { id: "bolt", name: "BOLT", basePoint: { x: 0, y: 0 }, entities: [inner] } as BlockDefinition;
    const ref = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, color: "#ff0000", ...makeBlockRefFields("bolt", { x: 10, y: 10 }, {}) } as Entity;
    const p = plan([ref], undefined, { block: (id) => (id === "bolt" ? def : undefined), arrayItems: () => [] });
    expect(p.paths[0].color).toBe("#ff0000");
  });
});

describe("S2: units", () => {
  const paths = () => plan([cwRect("plate", 0, 0, 40, 40)]).paths;

  it("⚠ R2000 declares the drawing's unit — $INSUNITS 4 for millimetres", () => {
    const { text, report } = write(paths(), "R2000");
    expect(text).toMatch(/\$INSUNITS\r\n70\r\n4\r\n/);
    expect(report.degraded.some((n) => /unit/i.test(n))).toBe(false);
  });

  it("R12 cannot, and the writer SAYS so — its own report, unchanged", () => {
    const { text, report } = write(paths(), "R12");
    expect(text).not.toContain("$INSUNITS");
    expect(report.degraded.length).toBeGreaterThan(0);
  });
});

/* ─────────────────────────────────────────────────────────────── refusals */

describe("S2: refused when a laser would cut it wrongly", () => {
  it("⛔ a closed outline crossing itself, with WHERE", () => {
    const bowtie = makePolyline("bow", [v(0, 0), v(10, 10), v(10, 0), v(0, 10)], true, "0");
    const p = plan([bowtie]);
    expect(p.refusals).toEqual([{ kind: "selfCrossing", at: expect.anything() }]);
    const at = p.refusals[0].at!;
    expect(at.x).toBeCloseTo(5, 9);
    expect(at.y).toBeCloseTo(5, 9);
  });

  it("⛔ two closed outlines crossing each other", () => {
    const p = plan([cwRect("a", 0, 0, 10, 10), cwRect("b", 5, 5, 10, 10)]);
    expect(p.refusals.length).toBeGreaterThan(0);
    expect(p.refusals.every((r) => r.kind === "contourCrossing")).toBe(true);
  });

  it("⛔ two outlines SHARING an edge — cut once, one of them would have no inside", () => {
    // ⚠ 2026-09-23: this case was "a duplicate outline", refused. S4 now cuts a
    // duplicate once (see its own section below); a SHARED edge is still refused,
    // for the reason S4's header gives.
    const p = plan([cwRect("a", 0, 0, 10, 10), cwRect("b", 10, 0, 10, 10)]);
    expect(p.refusals.some((r) => r.kind === "contourOverlap")).toBe(true);
    expect(p.merges).toEqual([]);
  });

  it("⛔ nothing to cut is refused rather than written empty", () => {
    expect(plan([makeText("t", { x: 0, y: 0 }, "HELLO", 1, "0")]).refusals).toEqual([{ kind: "nothingToCut", at: null }]);
  });

  it("an OPEN score line across a part is written, not refused — it is cut as drawn", () => {
    const p = plan([cwRect("plate", 0, 0, 40, 40), line("score", -5, 20, 45, 20)]);
    expect(p.refusals).toEqual([]);
    expect(p.openCrossings.length).toBeGreaterThan(0);
    expect(p.paths.filter((x) => !x.closed)).toHaveLength(1);
  });

  it("⚠ a bridge that would cross another outline is caught by the SAME detector", () => {
    // The gap's two ends straddle a thin separate part: bridging goes through it.
    const p = plan(
      [
        line("a1", 0, 0, 0, 10),
        line("a2", 0, 10, 10, 10),
        line("a3", 10, 10, 10, 0),
        line("a4", 10, 0, 5.2, 0),
        line("a5", 4.8, 0, 0, 0),
        makePolyline("thin", [v(4.9, -1), v(5.1, -1), v(5.1, 1), v(4.9, 1)], true, "0"),
      ],
      0.5,
    );
    expect(p.bridges).toHaveLength(1);
    expect(p.refusals.some((r) => r.kind === "contourCrossing")).toBe(true);
  });
});

/* ───────────────────────────────────────────────────────────── S6: kerf */

/**
 * What a written polyline MEASURES, by this file's own bulge arithmetic over what
 * Draft's reader read — θ = 4·atan(b), not `kerf.ts`'s: extent (arcs' extremes
 * included), each arc's radius, and whether it is closed.
 */
function measure(e: Extract<Entity, { type: "polyline" }>) {
  const q = e.vertices;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const take = (x: number, y: number) => {
    box.minX = Math.min(box.minX, x);
    box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y);
    box.maxY = Math.max(box.maxY, y);
  };
  const radii: number[] = [];
  const spans = e.closed ? q.length : q.length - 1;
  for (let i = 0; i < q.length; i++) take(q[i].x, q[i].y);
  for (let i = 0; i < spans; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    if (!a.bulge) continue;
    const theta = 4 * Math.atan(a.bulge);
    const c = Math.hypot(b.x - a.x, b.y - a.y);
    const r = c / (2 * Math.sin(Math.abs(theta) / 2));
    const h = c / 2 / Math.tan(theta / 2);
    const cx = (a.x + b.x) / 2 - ((b.y - a.y) / c) * h;
    const cy = (a.y + b.y) / 2 + ((b.x - a.x) / c) * h;
    radii.push(r);
    const a0 = Math.atan2(a.y - cy, a.x - cx);
    for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const rel = ((((theta > 0 ? ang - a0 : a0 - ang) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
      if (rel <= Math.abs(theta)) take(cx + r * Math.cos(ang), cy + r * Math.sin(ang));
    }
  }
  return { ...box, width: box.maxX - box.minX, height: box.maxY - box.minY, radii, closed: e.closed, area: exactLoopArea(q) };
}

describe("S6: kerf — measured in the written file, not in the plan", () => {
  /** A 100 × 50 plate drawn CLOCKWISE and a Ø20 bore: both must be turned AND offset. */
  const plate = [cwRect("plate", 0, 0, 100, 50), makeCircle("bore", { x: 30, y: 25 }, 10, "0")];
  const measured = (es: Entity[], kerf: number, version: "R2000" | "R12" = "R2000") =>
    readBack(write(planProfileExport(es, NONE, undefined, kerf).paths, version).text)
      .polylines.map((x) => measure(x.e))
      .sort((a, b) => b.area - a.area);

  it.each(["R2000", "R12"] as const)("⚠⚠ kerf 0.2: the plate's outline measures 100.2 × 50.2 and the bore's radius is 9.9 (%s)", (version) => {
    const [part, hole] = measured(plate, 0.2, version);
    expect(part.width).toBeCloseTo(100.2, 9);
    expect(part.height).toBeCloseTo(50.2, 9);
    expect(part.minX).toBeCloseTo(-0.1, 9);
    expect(part.minY).toBeCloseTo(-0.1, 9);
    expect(hole.radii, "the bore is still two arcs — a circle, not facets").toHaveLength(2);
    for (const r of hole.radii) expect(r).toBeCloseTo(9.9, 9);
    expect(hole.width).toBeCloseTo(19.8, 9);
  });

  it("⚠⚠ the corners are round, radius exactly half the kerf", () => {
    const [part] = measured(plate, 0.2);
    expect(part.radii).toHaveLength(4);
    for (const r of part.radii) expect(r).toBeCloseTo(0.1, 9);
  });

  it("⚠⚠ direction is kept through the offset: the part anticlockwise, the hole clockwise", () => {
    const [part, hole] = measured(plate, 0.2);
    expect(part.area).toBeCloseTo(5000 + 300 * 0.1 + Math.PI * 0.01, 6);
    expect(hole.area).toBeCloseTo(-Math.PI * 9.9 ** 2, 6);
  });

  it("⛔⛔ the control: kerf 0 is today's export exactly — the same bytes, the drawn size", () => {
    const before = write(plan(plate).paths).text;
    const p = planProfileExport(plate, NONE, undefined, 0);
    expect(p.kerf).toBe(0);
    expect(write(p.paths).text).toBe(before);
    const [part, hole] = measured(plate, 0);
    expect(part.width).toBeCloseTo(100, 12);
    for (const r of hole.radii) expect(r).toBeCloseTo(10, 12);
  });

  it("⚠ an open score line is NOT offset — the beam runs on the drawn line", () => {
    const p = planProfileExport([...plate, line("score", 60, 10, 90, 10)], NONE, undefined, 0.2);
    const open = p.paths.find((x) => !x.closed)!;
    expect(open.vertices.map((q) => [q.x, q.y])).toEqual([[60, 10], [90, 10]]);
  });

  it("⚠ the plan says the kerf it used", () => {
    expect(planProfileExport(plate, NONE, undefined, 0.2).kerf).toBe(0.2);
  });

  it("⛔ a notch narrower than the kerf is refused with its MEASURED width, and nothing is written", () => {
    // The plate with a notch 0.2 wide and 5 deep in its top edge.
    const notched = makePolyline(
      "n",
      [v(0, 0), v(0, 50), v(49.9, 50), v(49.9, 45), v(50.1, 45), v(50.1, 50), v(100, 50), v(100, 0)],
      true,
      "0",
    );
    const p = planProfileExport([notched], NONE, undefined, 0.3);
    expect(p.paths).toEqual([]);
    expect(p.refusals).toHaveLength(1);
    const r = p.refusals[0] as Extract<Refusal, { kind: "narrowFeature" }>;
    expect(r.kind).toBe("narrowFeature");
    expect(r.width).toBeCloseTo(0.2, 6);
    // The same notch at kerf 0.1 is cut, and the notch is there in the file: its
    // offset walls stand 0.2 − 0.1 apart.
    const cut = planProfileExport([notched], NONE, undefined, 0.1);
    expect(cut.refusals).toEqual([]);
    const walls = cut.paths[0].vertices.filter((q) => q.y > 45 && q.y < 50 && q.x > 49 && q.x < 51).map((q) => q.x);
    expect(Math.max(...walls) - Math.min(...walls)).toBeCloseTo(0.1, 9);
  });

  it("⛔ a hole narrower than the kerf vanishes under it — refused, with its width", () => {
    const p = planProfileExport([cwRect("plate", 0, 0, 40, 40), makeCircle("pin", { x: 20, y: 20 }, 0.1, "0")], NONE, undefined, 0.3);
    expect(p.refusals.map((r) => r.kind)).toEqual(["narrowFeature"]);
    expect((p.refusals[0] as Extract<Refusal, { kind: "narrowFeature" }>).width).toBeCloseTo(0.2, 4);
  });

  it("⛔ two parts closer than the kerf would overlap once offset — refused by S1's own detectors, run again", () => {
    const pair = [cwRect("a", 0, 0, 10, 10), cwRect("b", 10.1, 0, 10, 10)];
    expect(planProfileExport(pair, NONE, undefined, 0.2).refusals.map((r) => r.kind)).toContain("kerfCrossing");
    // The control: the same pair at a kerf narrower than their gap is written.
    expect(planProfileExport(pair, NONE, undefined, 0.05).refusals).toEqual([]);
  });

  it("⛔ a part inside a hole meets the hole's wall once both move — refused", () => {
    // A frame 40 × 40 with a 20 × 20 window, and a 19.9 × 19.9 part in the window.
    const es = [cwRect("frame", 0, 0, 40, 40), cwRect("window", 10, 10, 20, 20), cwRect("insert", 10.05, 10.05, 19.9, 19.9)];
    expect(planProfileExport(es, NONE).refusals).toEqual([]);
    expect(planProfileExport(es, NONE, undefined, 0.2).refusals.map((r) => r.kind)).toContain("kerfCrossing");
  });
});

/* ─────────────────────────────────────── the samples the ezdxf oracle reads */

/**
 * ⚠ Left for `npm run dxf:oracle` (`tools/dxfOracle.mjs`), which reads them with
 * `ezdxf` — an independent parser — and checks, with its OWN bulge arithmetic,
 * that every closed polyline runs the way `expect` says: parts positive, holes
 * negative, arcs still bulges, units declared on R2000, no annotation left in.
 */
/* ───────────────────────────────────────────────── S4: cut once */

/** A polyline's length, arcs included, by this file's own arithmetic. */
function pathLength(e: Extract<Entity, { type: "polyline" }>): number {
  const q = e.vertices;
  let total = 0;
  const spans = e.closed ? q.length : q.length - 1;
  for (let i = 0; i < spans; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    const c = Math.hypot(b.x - a.x, b.y - a.y);
    if (!a.bulge) total += c;
    else {
      const theta = Math.abs(4 * Math.atan(a.bulge));
      total += (c / (2 * Math.sin(theta / 2))) * theta;
    }
  }
  return total;
}

describe("S4: every line cut once — measured in the written file", () => {
  it("⚠⚠ a duplicate outline is written ONCE, 40 × 20, and the removal reported with its 120 of perimeter", () => {
    // Refused until S4: the laser would have cut it twice.
    const p = plan([cwRect("a", 0, 0, 40, 20), cwRect("b", 0, 0, 40, 20)]);
    expect(p.refusals).toEqual([]);
    expect(p.merges).toHaveLength(1);
    expect(p.merges[0].outline).toBe(true);
    expect(p.merges[0].length).toBeCloseTo(120, 9);
    const { polylines } = readBack(write(p.paths).text);
    expect(polylines).toHaveLength(1);
    const m = measure(polylines[0].e);
    expect([m.width, m.height, m.area]).toEqual([40, 20, 800]);
  });

  it("⚠⚠ four lines and a fifth drawn over one edge CLOSE — the spare goes, the 30 × 10 part is cut", () => {
    // Before S4 the doubled edge made two branches, and the outline never closed.
    const p = plan([...openRect("r", 0, 0, 30, 10, 0), line("dup", 30, 0, 0, 0)]);
    expect(p.refusals).toEqual([]);
    expect(p.branches).toEqual([]);
    expect(p.open).toEqual([]);
    expect(p.merges.map((m) => m.length)).toEqual([30]);
    const { polylines } = readBack(write(p.paths).text);
    expect(polylines).toHaveLength(1);
    expect(polylines[0].area).toBeCloseTo(300, 9);
    expect(pathLength(polylines[0].e)).toBeCloseTo(80, 9);
  });

  it("⚠ the control: without the fifth line the same rectangle is the same part — the merge changed nothing else", () => {
    const p = plan(openRect("r", 0, 0, 30, 10, 0));
    expect(p.merges).toEqual([]);
    expect(readBack(write(p.paths).text).polylines[0].area).toBeCloseTo(300, 9);
  });

  it("⚠⚠ 0→10 and 5→15 are ONE cut 15 long, not 20 — the length the beam travels, measured", () => {
    const p = plan([line("a", 0, 0, 10, 0), line("b", 5, 0, 15, 0)]);
    expect(p.merges.map((m) => m.length)).toEqual([5]);
    expect(p.merges[0].at).toEqual({ x: 7.5, y: 0 });
    const { polylines } = readBack(write(p.paths).text);
    expect(polylines.reduce((s, x) => s + pathLength(x.e), 0)).toBeCloseTo(15, 12);
    expect(p.openOverlaps, "nothing left for S1 to report").toEqual([]);
  });

  it("⛔⛔ the tolerance both ways: lines ½ near apart are one cut, 2 × near apart are two", () => {
    // Healing OFF: two lines 2 × near apart have ends that close to a thin
    // rectangle at the default (measured: 20.00004 of cut), which is S3's rule
    // working, not S4's — and not the question here.
    const at = (gap: number) => plan([line("a", 0, 0, 10, 0), line("b", 0, gap, 10, gap)], 0);
    const near = at(0).mergeTolerance;
    expect(near).toBeCloseTo(10 * 1e-6, 12);
    const merged = at(near / 2);
    expect(readBack(write(merged.paths).text).polylines.reduce((s, x) => s + pathLength(x.e), 0)).toBeCloseTo(10, 9);
    const apart = at(2 * near);
    expect(apart.merges).toEqual([]);
    expect(readBack(write(apart.paths).text).polylines.reduce((s, x) => s + pathLength(x.e), 0)).toBeCloseTo(20, 9);
  });

  it("⚠ a score line drawn along a plate's edge goes; the plate is still a 40 × 40 part", () => {
    const p = plan([cwRect("plate", 0, 0, 40, 40), line("score", 0, 0, 40, 0)]);
    expect(p.refusals).toEqual([]);
    expect(p.paths).toHaveLength(1);
    expect(p.paths[0].role).toBe("part");
    expect(exactLoopArea(p.paths[0].vertices)).toBeCloseTo(1600, 9);
  });

  it("⚠⚠ with a kerf: the duplicate, cut once, is offset once — 40.2 × 20.2", () => {
    const p = planProfileExport([cwRect("a", 0, 0, 40, 20), cwRect("b", 0, 0, 40, 20)], NONE, undefined, 0.2);
    expect(p.refusals).toEqual([]);
    const [only, ...rest] = readBack(write(p.paths).text).polylines.map((x) => measure(x.e));
    expect(rest).toEqual([]);
    expect(only.width).toBeCloseTo(40.2, 9);
    expect(only.height).toBeCloseTo(20.2, 9);
  });

  it("⚠ a duplicate inside a block reference is cut once too — what is drawn, twice, is cut once", () => {
    const def = {
      id: "twice",
      name: "TWICE",
      basePoint: { x: 0, y: 0 },
      entities: [makeCircle("c1", { x: 0, y: 0 }, 3, "0"), makeCircle("c2", { x: 0, y: 0 }, 3, "0")],
    } as BlockDefinition;
    const ref = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("twice", { x: 20, y: 20 }) } as Entity;
    const p = plan([cwRect("plate", 0, 0, 40, 40), ref], undefined, {
      block: (id) => (id === "twice" ? def : undefined),
      arrayItems: () => [],
    });
    expect(p.refusals).toEqual([]);
    const holes = p.paths.filter((x) => x.role === "hole");
    expect(holes).toHaveLength(1);
    expect(exactLoopArea(holes[0].vertices)).toBeCloseTo(-Math.PI * 9, 9);
  });
});

/* ─────────────────────────────────────────────── S5: curves as arcs */

describe("S5: ellipses and splines written as ARCS — measured in the written file", () => {
  /** This file's own ellipse perimeter: a plain 20 000-chord sum. */
  const perimeter = (a: number, b: number): number => {
    let s = 0;
    const n = 20000;
    for (let k = 0; k < n; k++) {
      const t0 = (2 * Math.PI * k) / n;
      const t1 = (2 * Math.PI * (k + 1)) / n;
      s += Math.hypot(a * Math.cos(t1) - a * Math.cos(t0), b * Math.sin(t1) - b * Math.sin(t0));
    }
    return s;
  };
  const oval = makeEllipse("oval", { center: { x: 50, y: 30 }, major: { x: 20, y: 0 }, ratio: 0.5 }, "0");
  const sheet = [cwRect("plate", 0, 0, 100, 60), oval];

  it("⚠⚠ an elliptical hole is written as tangent ARCS, not facets — and its area is π·a·b within the stated tolerance", () => {
    const p = plan(sheet);
    expect(p.refusals).toEqual([]);
    expect(p.fit.curves).toBe(1);
    expect(p.fit.failed).toBe(0);
    const { polylines } = readBack(write(p.paths).text);
    const hole = polylines.find((x) => x.area < 0)!;
    expect(hole.e.vertices.every((q) => q.bulge !== 0), "every span an arc").toBe(true);
    expect(hole.arcs).toBe(p.fit.arcs);
    expect(p.paths.some((x) => x.faceted), "nothing is reported as facets").toBe(false);
    // Every point of the fit is within `tol` of the ellipse, so the enclosed area
    // differs from π·a·b by at most the perimeter times the tolerance.
    const bound = perimeter(20, 10) * p.fit.tolerance;
    expect(Math.abs(-hole.area - Math.PI * 200)).toBeLessThanOrEqual(bound);
    // The stated tolerance: FIT_RELATIVE of the extent, the plate's diagonal.
    expect(p.fit.tolerance).toBeCloseTo(Math.hypot(100, 60) * 1e-5, 12);
    expect(p.fit.deviation).toBeLessThanOrEqual(p.fit.tolerance / 2);
  });

  it("⚠⚠ kerf on an elliptical PART: area π·a·b + P·k/2 + π(k/2)² (Steiner), measured", () => {
    const part = makeEllipse("part", { center: { x: 0, y: 0 }, major: { x: 30, y: 0 }, ratio: 0.5 }, "0");
    const p = planProfileExport([part], NONE, undefined, 0.4);
    expect(p.refusals).toEqual([]);
    const [only] = readBack(write(p.paths).text).polylines.map((x) => measure(x.e));
    const P = perimeter(30, 15);
    const expected = Math.PI * 450 + P * 0.2 + Math.PI * 0.04;
    // The fit is within `tol` of the ellipse, so the offset within `tol` of its offset.
    expect(Math.abs(only.area - expected)).toBeLessThanOrEqual((P + 2 * Math.PI * 0.2) * p.fit.tolerance);
    expect(only.width).toBeCloseTo(60.4, 3);
    expect(only.height).toBeCloseTo(30.4, 3);
    // Concentric offsets of tangent arcs: every span still an arc.
    expect(only.radii.length).toBe(p.paths[0].vertices.length);
  });

  it("⚠ a spline CLOSING an outline with a line: its ends are where S1 chained them, so it still closes", () => {
    // A D: the straight back from (0,-10) to (0,10), the curve round through (15,0).
    const curve = makeSpline("d", { points: [{ x: 0, y: 10 }, { x: 12, y: 7 }, { x: 15, y: 0 }, { x: 12, y: -7 }, { x: 0, y: -10 }], closed: false }, "0");
    const p = plan([line("back", 0, -10, 0, 10), curve]);
    expect(p.refusals).toEqual([]);
    expect(p.open).toEqual([]);
    expect(p.paths).toHaveLength(1);
    expect(p.paths[0].closed).toBe(true);
    // Its area against a dense tessellation of the TRUE spline, this file's shoelace.
    const truth = splineSpans({ points: curve.points, closed: false }).flatMap((c, i) =>
      Array.from({ length: 2000 }, (_, k) => cubicAt(c, k / 2000)).slice(i ? 1 : 0),
    );
    let shoelace = 0;
    const ring = [...truth, { x: 0, y: -10 }];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      shoelace += a.x * b.y - b.x * a.y;
    }
    const drawn = Math.abs(shoelace / 2);
    expect(Math.abs(exactLoopArea(p.paths[0].vertices) - drawn)).toBeLessThanOrEqual(60 * p.fit.tolerance + 1e-6);
  });

  it("⛔ a spline the fit cannot evaluate is written as S1 tessellated it — and REPORTED as facets", () => {
    const bad = makeSpline("bad", { points: [{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: 10, y: 0 }], closed: false }, "0", {
      degree: 3,
      controls: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      knots: [0, 0, 1, 1],
    });
    const p = plan([bad]);
    expect(p.fit.failed).toBe(1);
    expect(p.fit.curves).toBe(0);
    expect(p.paths[0].faceted, "an OPEN path holding facets says so too").toBe(true);
  });

  /**
   * ⚠⚠ The linework is CHECKED AGAIN after S4/S5, on entities that no longer
   * include the text, the 3D and the stretched references — so what the first
   * check left out must be carried over, or it vanishes from the report and a
   * refusal is lost. Both added because their mutants SURVIVED: no test had an
   * ellipse beside a text, or beside a stretched reference.
   */
  it("⛔⛔ with an ellipse to fit, a label is still LISTED as left out, and a stretched region reference still REFUSED", () => {
    const label = makeText("label", { x: 2, y: 2 }, "PLATE A", 1, "0");
    const listed = plan([...sheet, label]);
    expect(listed.fit.curves).toBe(1);
    expect(listed.leftOut.map((u) => [u.reason, u.type, u.count])).toEqual([["notLinework", "text", 1]]);

    const disc = { id: "disc", type: "region", layerId: "0", ...DEFAULT_APPEARANCE, loops: [[{ x: -3, y: 0, bulge: 1 }, { x: 3, y: 0, bulge: 1 }]] } as Entity;
    const def = { id: "d", name: "D", basePoint: { x: 0, y: 0 }, entities: [disc] } as BlockDefinition;
    const stretched = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("d", { x: 20, y: 20 }, { scale: { x: 2, y: 1 } }) } as Entity;
    const refused = plan([...sheet, stretched], undefined, { block: (id) => (id === "d" ? def : undefined), arrayItems: () => [] });
    expect(refused.fit.curves).toBe(1);
    expect(refused.refusals.map((r) => r.kind)).toEqual(["nonUniformScale"]);
  });

  it("⚠ an ellipse set ByBlock inside a red reference is written RED — the colour it is drawn in", () => {
    const e = { ...makeEllipse("e", { center: { x: 0, y: 0 }, major: { x: 4, y: 0 }, ratio: 0.5 }, "0"), color: BY_BLOCK } as Entity;
    const def = { id: "o", name: "O", basePoint: { x: 0, y: 0 }, entities: [e] } as BlockDefinition;
    const ref = { id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("o", { x: 20, y: 20 }), color: "#ff0000" } as Entity;
    const p = plan([cwRect("plate", 0, 0, 40, 40), ref], undefined, { block: (id) => (id === "o" ? def : undefined), arrayItems: () => [] });
    expect(p.fit.curves).toBe(1);
    expect(p.paths.find((x) => x.role === "hole")!.color).toBe("#ff0000");
  });

  it("⚠ R12 writes the same arcs — the loss R12 used to report for ellipses is gone from THIS file", () => {
    const { polylines } = readBack(write(plan(sheet).paths, "R12").text);
    const hole = polylines.find((x) => x.area < 0)!;
    expect(hole.arcs).toBeGreaterThan(8);
    expect(hole.e.vertices.every((q) => q.bulge !== 0)).toBe(true);
  });
});

describe("the laser sheet, left for the independent reader", () => {
  const def = {
    id: "bolt",
    name: "BOLT",
    basePoint: { x: 0, y: 0 },
    entities: [makeCircle("inner", { x: 0, y: 0 }, 3, "0")],
  } as BlockDefinition;
  const lookups: ProfileLookups = { block: (id) => (id === "bolt" ? def : undefined), arrayItems: () => [] };
  const sheet: Entity[] = [
    cwRect("plate", 0, 0, 200, 120),
    makeCircle("bore", { x: 30, y: 30 }, 8, "0"),
    ...slot("s", 100, 60, 20, 6),
    { id: "ref", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("bolt", { x: 170, y: 90 }, { scale: 2 }) } as Entity,
    ...openRect("heal", 300, 0, 200, 100, 0.05),
    makeText("label", { x: 5, y: 5 }, "PLATE A", 4, "0"),
    // A fixed extent of 600 × 400, so the 0.05 gap is inside the default.
    makePolyline("far", [v(580, 380), v(600, 380), v(600, 400), v(580, 400)], true, "0"),
  ];
  const p = planProfileExport(sheet, lookups);

  it("heals the one gap and refuses nothing", () => {
    expect(p.refusals).toEqual([]);
    expect(p.bridges).toHaveLength(1);
    expect(p.paths.every((x) => x.closed)).toBe(true);
  });

  it("writes both versions and the expectations to the DXF sample directory", () => {
    // ⚠ The gate sets this to a directory of its own run; see `tools/gate.mjs`.
    // @ts-expect-error no @types/node in this app tsconfig — vitest runs it, tsc cannot see `process`
    const dir = (process.env.AMDR_DXF_SAMPLES as string | undefined) || "/tmp/amdr-dxf-samples";
    mkdirSync(dir, { recursive: true });
    const expected = p.paths.map((x) => ({
      role: x.role,
      area: exactLoopArea(x.vertices),
      arcs: x.vertices.filter((q) => q.bulge).length,
    }));
    for (const version of ["R2000", "R12"] as const) {
      writeFileSync(`${dir}/profile-${version}.dxf`, write(p.paths, version).text);
    }
    writeFileSync(
      `${dir}/profile-expect.json`,
      JSON.stringify({ insunits: { R2000: 4, R12: null }, polylines: expected }, null, 1),
    );
    // The roles the oracle will check signs against: 3 parts, 3 holes.
    expect(expected.filter((x) => x.role === "part")).toHaveLength(3);
    expect(expected.filter((x) => x.role === "hole")).toHaveLength(3);
    expect(expected.every((x) => (x.role === "part" ? x.area > 0 : x.area < 0))).toBe(true);
  });
});

/**
 * ⚠⚠ **The KERF sheet, for the same independent reader** — and its expectations
 * are WORKED OUT BY HAND here, not copied from the plan. The direction check
 * above compares the file with what Draft computed, which is right for "did the
 * writer carry it" and useless for "is the part the right size": a kerf applied
 * the wrong way round would be written faithfully and agree with itself. So each
 * outline's extent, area and arc radii below are the drawing's numbers plus or
 * minus half of 0.2, and `tools/dxfOracle.mjs` measures the file against them
 * with its own bulge arithmetic.
 */
describe("the kerf sheet, measured by the independent reader against hand-worked sizes", () => {
  const d = 0.1; // half of the 0.2 kerf
  const sheet: Entity[] = [
    cwRect("plate", 0, 0, 100, 50),
    makeCircle("bore", { x: 30, y: 25 }, 10, "0"),
    cwRect("window", 60, 20, 10, 10),
    makePolyline("L", [v(120, 0), v(140, 0), v(140, 10), v(130, 10), v(130, 20), v(120, 20)], true, "0"),
    makeCircle("disc", { x: 160, y: 25 }, 5, "0"),
    line("score", 60, 10, 90, 10),
  ];
  const quarter = Math.PI * d * d;
  /** Hand-worked, one per object: extent, signed area, arc radii, closed. */
  const expected = [
    // A rectangle grown by a disc: A + P·d + π·d²; four corner arcs of radius d.
    { name: "plate", role: "part", closed: true, extent: [-d, -d, 100 + d, 50 + d], area: 5000 + 300 * d + quarter, radii: [d, d, d, d] },
    // A Ø20 hole shrinks to radius 9.9, still two half-circle arcs, clockwise.
    { name: "bore", role: "hole", closed: true, extent: [20 + d, 15 + d, 40 - d, 35 - d], area: -Math.PI * (10 - d) ** 2, radii: [10 - d, 10 - d] },
    // A square hole shrinks with SHARP corners — the beam centre stops at the mitre.
    { name: "window", role: "hole", closed: true, extent: [60 + d, 20 + d, 70 - d, 30 - d], area: -((10 - 2 * d) ** 2), radii: [] },
    // An L: five outside quarter turns rounded, one inside corner mitred.
    { name: "L", role: "part", closed: true, extent: [120 - d, -d, 140 + d, 20 + d], area: 300 + 80 * d + ((5 * Math.PI) / 4 - 1) * d * d, radii: [d, d, d, d, d] },
    { name: "disc", role: "part", closed: true, extent: [155 - d, 20 - d, 165 + d, 30 + d], area: Math.PI * (5 + d) ** 2, radii: [5 + d, 5 + d] },
    // An open score line is NOT offset: exactly where it was drawn.
    { name: "score", role: "open", closed: false, extent: [60, 10, 90, 10], area: 0, radii: [] },
  ];

  it("⚠⚠ Draft's own reader measures the same hand-worked sizes (the suite's half)", () => {
    const p = planProfileExport(sheet, NONE, undefined, 0.2);
    expect(p.refusals).toEqual([]);
    const got = readBack(write(p.paths).text).polylines.map((x) => measure(x.e));
    const at = (g: ReturnType<typeof measure>) => `${g.minX.toFixed(3)},${g.minY.toFixed(3)}`;
    const byPlace = new Map(got.map((g) => [at(g), g]));
    for (const w of expected) {
      const g = byPlace.get(`${w.extent[0].toFixed(3)},${w.extent[1].toFixed(3)}`);
      expect(g, `${w.name}: nothing written where it should start`).toBeDefined();
      expect([g!.minX, g!.minY, g!.maxX, g!.maxY].map((n) => Math.round(n * 1e9) / 1e9)).toEqual(
        w.extent.map((n) => Math.round(n * 1e9) / 1e9),
      );
      expect(g!.area, w.name).toBeCloseTo(w.area, 6);
      expect(g!.radii.map((r) => Math.round(r * 1e9) / 1e9).sort(), w.name).toEqual(
        w.radii.map((r) => Math.round(r * 1e9) / 1e9).sort(),
      );
    }
  });

  it("writes both versions and the hand-worked sizes to the DXF sample directory", () => {
    // @ts-expect-error no @types/node in this app tsconfig — vitest runs it, tsc cannot see `process`
    const dir = (process.env.AMDR_DXF_SAMPLES as string | undefined) || "/tmp/amdr-dxf-samples";
    mkdirSync(dir, { recursive: true });
    const p = planProfileExport(sheet, NONE, undefined, 0.2);
    for (const version of ["R2000", "R12"] as const) {
      writeFileSync(`${dir}/profile-kerf-${version}.dxf`, write(p.paths, version).text);
    }
    writeFileSync(`${dir}/profile-kerf-expect.json`, JSON.stringify({ kerf: 0.2, polylines: expected }, null, 1));
    expect(p.paths).toHaveLength(expected.length);
  });
});
