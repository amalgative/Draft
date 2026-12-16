import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see threeDmRealModels.test.ts
import { readFileSync } from "node:fs";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { Drawing } from "../engine/scene/drawing";
import { makeLayer, type Layer } from "../engine/scene/layer";
import { BY_BACKGROUND, makeLine, makePolyline, type EntityId } from "../engine/scene/entity";
import { bulgeToArc, arcPointAt } from "../engine/geometry/arc";
import { bsplinePointAt } from "../engine/geometry/bspline";
import { pt, type Point } from "../engine/geometry/vec";

/**
 * ⛔⛔ **LAYER APPEARANCE, THE UNLISTED LAYER, AND THE `PolyCurve` THAT CAME
 * HOME A SPLINE — THE THREE LOSSES `threeDmRoundTrip.test.ts` PINNED, MEASURED
 * WITH McNEEL'S OWN LIBRARY READING DRAFT'S BYTES.**
 *
 * ## ⚠⚠ WHAT WAS WRONG, WITH THE NUMBERS TAKEN BEFORE THE FIX
 *
 * 1. **`exportThreeDm` set only `name` on a `Layer`.** A red, off, locked layer
 *    arrived `{r:0,g:0,b:0,a:255}`, `visible: true`, `locked: false` — **and
 *    `unsupported`, `approximated` and `skipped` were all empty**, which is
 *    §13.2's rule broken in the direction that has nobody downstream to catch
 *    it: a drafter reading a bad DXF can compare it to Draft, and one opening
 *    our `.3dm` in the 3DM authoring application next week cannot.
 * 2. **An entity whose layer the drawing does not list was filed on index 0 by
 *    the BINDING**, because `attributesFor` handed it `null`. Nothing counted.
 * 3. **A bulged polyline came home a spline.** The writer was exact; the reader
 *    had no `PolyCurve` branch, so a rounded rectangle returned as a degree-2
 *    rational spline of 13 control points — shape preserved to 5.3e-5, entity
 *    kind and editable bulges gone.
 *
 * ## ⚠⚠ THE INSTRUMENT, AND WHY IT IS NOT DRAFT AGREEING WITH DRAFT
 *
 * Every layer claim below is read out of a **real archive** — `toByteArray`,
 * then `File3dm.fromByteArray` — with the 3DM library's raw binding rather than
 * through `threeDmImport.ts`. Draft's reader did not read layer appearance at
 * all when this was written, and reads it since 0.6.7 (the foot of this file);
 * it is still not the witness here, because Draft agreeing with Draft is not
 * the claim.
 *
 * ⚠ **`⚠⚠ INSTRUMENT` below calibrates that readout before anything trusts it**,
 * and `⚠⚠ TEETH` proves the two places where the fix is a single token that a
 * plausible-looking alternative would silently break.
 *
 * ## ⚠ WHAT THESE TESTS WERE MEASURED TO CATCH
 *
 * Seventeen mutants applied to `threeDmExport.ts` and `threeDmImport.ts` and
 * run against this file and `threeDmRoundTrip.test.ts`; **all seventeen were
 * killed, none survived.** Including the four a reasonable person would write
 * instead — `visible = on` (3 dead), `visible = !frozen` (5), the hierarchy left
 * unresolved (1), the recovered bulge's sign flipped (5) — and the two shaped
 * like tidying: the colour's alpha dropped (3) and the full-circle guard removed
 * (1). ⚠ `hasGap` is the one branch NO mutant killed, and `bulgedPolylineOf`
 * says why rather than leaving it to be rediscovered.
 *
 * ## ⚠ WHAT THIS FILE STILL DOES NOT ESTABLISH
 *
 * **Nothing here says the 3DM authoring application opens the archive.**
 * openNURBS is on both sides — the library that writes it is the library that
 * reads it back. What it does establish is that McNeel's own code finds the
 * colour, the visibility and the lock Draft put there, which is a different and
 * much weaker claim than "the 3DM authoring application is happy", and far
 * stronger than "Draft can read Draft".
 *
 * ⚠ **No corpus here on purpose.** The six openNURBS models hold no `PolyCurve`
 * at all — checked, their curve objects are `LineCurve`, `NurbsCurve`,
 * `ArcCurve` and `PolylineCurve` — and the layer claims they CAN witness are in
 * `threeDmRoundTrip.test.ts`'s corpus block, which is already registered in
 * `siblingRepoNames.test.ts`. So this file never skips.
 */

let writer: ThreeDmWriteLike;
let reader: ThreeDmLike;
let raw: RawThreeDm;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  writer = await loadThreeDmWriter();
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
}, 120_000);

/**
 * The slice of the 3DM library this file interrogates Draft's output with.
 *
 * ⚠ Deliberately not `ThreeDmLike` or `ThreeDmWriteLike`: those are the
 * reader's and writer's own views and name only what each uses. Asking the
 * library questions neither half asks is the entire point.
 */
interface RawThreeDm {
  File3dm: { new (): RawFile; fromByteArray(bytes: Uint8Array): RawFile | null };
  Layer: new () => RawLayer;
  Line: new (a: number[], b: number[]) => object;
  Circle: new (center: number[], radius: number) => object;
  /**
   * ⚠ BOTH forms. `createFromPoints` is what `threeDmExport.ts` uses and
   * cannot express a full turn — three points, two of which would coincide —
   * so the whole-circle fixture below needs the `(circle, sweep)` constructor
   * the writer deliberately avoids for placement reasons.
   */
  Arc: {
    new (circle: object, angleRadians: number): object;
    createFromPoints(a: number[], b: number[], c: number[]): object | null;
  };
  PolyCurve: new () => {
    appendLine(line: object): boolean;
    appendArc(arc: object): boolean;
    appendCurve(curve: object): boolean;
  };
  NurbsCurve: { create(periodic: boolean, degree: number, points: number[][]): object | null };
}
interface RawFile {
  objects(): {
    count: number;
    get(i: number): { geometry(): RawGeometry | null; attributes(): { layerIndex: number } | null };
    addCurve(curve: object, attributes: null): string | null;
  };
  layers(): { count: number; get(i: number): RawLayer; add(l: RawLayer): number };
  toByteArray(): Uint8Array | number[];
}
interface RawLayer {
  name: string;
  color: { r: number; g: number; b: number; a?: number };
  visible: boolean;
  locked: boolean;
}
interface RawGeometry {
  objectType: unknown;
  domain?: number[];
  pointAt?(t: number): number[];
}

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `t${++n}` as EntityId;
};

/** Export, then hand the bytes to the 3DM library rather than to Draft's reader. */
function written(d: Drawing): { out: ReturnType<typeof exportThreeDm>; file: RawFile } {
  const out = exportThreeDm(d, writer, "millimeters");
  expect(out.bytes, "the writer produced no bytes at all").toBeTruthy();
  const file = raw.File3dm.fromByteArray(out.bytes!);
  expect(file, "⛔⛔ the 3DM library could not parse the archive Draft wrote").not.toBeNull();
  return { out, file: file! };
}

/**
 * One layer out of the archive, found by NAME.
 *
 * ⚠ **By name rather than by position, because the position is not the claim.**
 * A `Drawing` opens holding layer "0", so a layer the test adds is never index
 * 0, and an assertion that reads index 0 would be checking layer "0" while
 * appearing to check the interesting one.
 */
function layerNamed(file: RawFile, name: string): RawLayer {
  const table = file.layers();
  for (let i = 0; i < table.count; i++) {
    const l = table.get(i);
    if (l.name === name) return l;
  }
  throw new Error(`no layer named "${name}" in the archive — it holds ${namesIn(file).join(", ")}`);
}

const namesIn = (file: RawFile): string[] => {
  const table = file.layers();
  return Array.from({ length: table.count }, (_, i) => table.get(i).name);
};

/** A drawing holding exactly this layer, plus the "0" every `Drawing` opens with. */
function withLayer(patch: Partial<Layer> & { name?: string }): Drawing {
  const name = patch.name ?? "Walls";
  const d = new Drawing("d", "layers");
  d.addLayer({ ...makeLayer(name), ...patch, id: name, name });
  d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), name));
  return d;
}

// ---------------------------------------------------------------------------

describe("⚠⚠ the instrument, before anything is measured with it", () => {
  /**
   * ⚠⚠ **A READOUT THAT CANNOT TELL TWO LAYERS APART WOULD REPORT EVERY CLAIM
   * IN THIS FILE AS A PASS.**
   *
   * Three layers, no two alike in colour or in either flag, written in one
   * archive and read back by name. **A `layerNamed` that ignored its argument,
   * or a writer that applied the last layer's properties to all of them, fails
   * here and nowhere else** — every other test in this file writes one
   * interesting layer and would be satisfied by either mistake.
   */
  it("⚠⚠ INSTRUMENT — three layers come back three different ways, found by name", () => {
    const d = new Drawing("d", "instrument");
    d.addLayer({ ...makeLayer("Red", "#ff0000"), locked: true });
    d.addLayer({ ...makeLayer("Green", "#00ff00"), on: false });
    d.addLayer(makeLayer("Blue", "#0000ff"));
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Red"));
    const { file } = written(d);

    expect(namesIn(file), "all three reached the table, beside layer 0").toEqual([
      "0",
      "Red",
      "Green",
      "Blue",
    ]);
    const red = layerNamed(file, "Red");
    const green = layerNamed(file, "Green");
    const blue = layerNamed(file, "Blue");
    expect([red.color, green.color, blue.color]).toEqual([
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 0, g: 255, b: 0, a: 255 },
      { r: 0, g: 0, b: 255, a: 255 },
    ]);
    expect([red.visible, green.visible, blue.visible], "only Green is off").toEqual([
      true,
      false,
      true,
    ]);
    expect([red.locked, green.locked, blue.locked], "only Red is locked").toEqual([
      true,
      false,
      false,
    ]);
  }, 60_000);

  /**
   * ⛔⛔ **TEETH — `a: 255` IS LOAD-BEARING, AND OMITTING IT WRITES A FULLY
   * TRANSPARENT LAYER WITH NO ERROR ANYWHERE.**
   *
   * This builds two layers through the LIBRARY, not through Draft: one with
   * `{r, g, b}` and one with `{r, g, b, a: 255}`, and puts both through a real
   * archive. **Measured: the first reads back `a: 0` and the second `a: 255`.**
   *
   * ⚠ So `colorOf`'s alpha is not decoration, and a maintainer tidying it away
   * as "obviously the default" would ship layers the 3DM authoring application
   * draws as nothing. The hand-written `ThreeDmWriteLayer.color` declares `a`
   * REQUIRED for the same reason — and that declaration is the half `tsc` can
   * hold, which is exactly the half that was wrong about `appendLine`.
   */
  it("⛔⛔ TEETH — a Layer colour written without `a` comes back fully transparent", () => {
    const f = new raw.File3dm();
    const bare = new raw.Layer();
    bare.name = "Bare";
    bare.color = { r: 10, g: 20, b: 30 };
    f.layers().add(bare);
    const opaque = new raw.Layer();
    opaque.name = "Opaque";
    opaque.color = { r: 10, g: 20, b: 30, a: 255 };
    f.layers().add(opaque);

    const back = raw.File3dm.fromByteArray(new Uint8Array(f.toByteArray()))!;
    expect(layerNamed(back, "Bare").color, "the alpha the library defaults to is ZERO").toEqual({
      r: 10,
      g: 20,
      b: 30,
      a: 0,
    });
    expect(layerNamed(back, "Opaque").color).toEqual({ r: 10, g: 20, b: 30, a: 255 });
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⛔⛔ layer colour", () => {
  /**
   * ⚠ Every spelling `parseColor` accepts, checked against the archive rather
   * than against `parseColor` — the writer could parse correctly and then write
   * the components in the wrong order, and a test against the parser would not
   * see it. `#0000ff` and `#ff0000` are transposes of each other, so a swapped
   * r and b fails here.
   */
  it("carries every colour spelling Draft accepts, component for component", () => {
    const cases: [string, { r: number; g: number; b: number; a: number }][] = [
      ["#ff0000", { r: 255, g: 0, b: 0, a: 255 }],
      ["#00ff00", { r: 0, g: 255, b: 0, a: 255 }],
      ["#0000ff", { r: 0, g: 0, b: 255, a: 255 }],
      ["#123456", { r: 18, g: 52, b: 86, a: 255 }],
      // ⚠ Three digits expand by doubling each: #abc is #aabbcc, not #0abc.
      ["#abc", { r: 170, g: 187, b: 204, a: 255 }],
      ["magenta", { r: 255, g: 0, b: 255, a: 255 }],
    ];
    for (const [color, want] of cases) {
      const { out, file } = written(withLayer({ color }));
      expect(layerNamed(file, "Walls").color, `layer colour ${color}`).toEqual(want);
      expect(out.approximated.get("layerColor"), `${color} is not a loss`).toBeUndefined();
    }
  }, 120_000);

  /**
   * ⚠⚠ **`ByBackground` GOES OUT BLACK AND IS NOT COUNTED, AND THAT IS A
   * DECISION RATHER THAN AN OVERSIGHT.**
   *
   * §7.3's `BY_BACKGROUND` means *whatever reads against what is behind it*; it
   * is already resolved to `#000000` for the plot, and the 3DM authoring
   * application's viewport is white. **Layer 0 carries it in every drawing that
   * was ever made**, so counting it would put a loss line on every single
   * export and teach a drafter to skip the channel — the failure this writer's
   * own Z note names.
   *
   * ⚠ The assertion is on layer "0", which is the layer that actually has it.
   */
  it("⚠⚠ ByBackground resolves to black and is NOT counted as a loss", () => {
    const d = new Drawing("d", "bybackground");
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "0"));
    expect(d.layer("0")!.color, "the premise: layer 0 really carries it").toBe(BY_BACKGROUND);
    const { out, file } = written(d);
    expect(layerNamed(file, "0").color).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    expect(out.approximated.get("layerColor")).toBeUndefined();
  }, 60_000);

  /**
   * ⚠ **A colour the drafter CHOSE and this writer cannot name also goes out
   * black — and that one IS counted**, which is the whole distinction the
   * `ByBackground` case above turns on. Without this pair, "not counted" would
   * be indistinguishable from "never counted".
   */
  it("⚠ a colour Draft cannot parse goes out black and IS counted", () => {
    for (const color of ["rgba(1, 2, 3, 0.5)", "hsl(210 50% 40%)", "rebeccapurple"]) {
      const { out, file } = written(withLayer({ color }));
      expect(layerNamed(file, "Walls").color, color).toEqual({ r: 0, g: 0, b: 0, a: 255 });
      expect(out.approximated.get("layerColor"), `${color} must be reported`).toBe(1);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------

describe("⛔⛔ visibility — two Draft flags onto the 3DM format's one", () => {
  /**
   * ⚠⚠ **THE WHOLE MATRIX, BECAUSE THE MAPPING IS `on && !frozen` AND THREE
   * PLAUSIBLE ALTERNATIVES EACH SATISFY SOME OF IT.**
   *
   * §7.1: `on: false` hides and stays in extents; `frozen: true` hides and also
   * leaves extents and regeneration. **Both hide**, and the 3DM `visible` means
   * only *hidden or not*. Writing `on` alone would open a frozen layer
   * **visible** in the 3DM authoring application — the one outcome the drafter
   * took an action to prevent; writing `!frozen` alone loses the off case;
   * writing `on || !frozen` loses both.
   *
   * ⚠ Each wrong answer fails a DIFFERENT row here, so a failure says which.
   */
  it("⚠⚠ on × frozen — all four, and each wrong mapping fails a different row", () => {
    const rows: [boolean, boolean, boolean][] = [
      // on, frozen, expected `visible`
      [true, false, true],
      [false, false, false],
      [true, true, false],
      [false, true, false],
    ];
    for (const [on, frozen, visible] of rows) {
      const { file } = written(withLayer({ on, frozen }));
      expect(layerNamed(file, "Walls").visible, `on=${on} frozen=${frozen}`).toBe(visible);
    }
  }, 120_000);

  /**
   * ⚠⚠ **THE COST OF THAT MAPPING, STATED AS A COUNT.**
   *
   * Off and frozen are the same bit in the archive, so a frozen layer cannot
   * come back knowing it was frozen. The bit is right and the DISTINCTION is
   * gone — a loss §13.2 says must be named where it is observable, which is
   * here. **Counted for `frozen` and NOT for `on`**, because `on` is written
   * exactly and owes nothing.
   */
  it("⚠⚠ `frozen` is counted and `on` is not — the loss is the distinction", () => {
    expect(exportThreeDm(withLayer({ frozen: true }), writer, "millimeters").approximated.get("layerFrozen")).toBe(
      1,
    );
    expect(
      exportThreeDm(withLayer({ on: false }), writer, "millimeters").approximated.get("layerFrozen"),
      "an off layer maps exactly, so nothing is owed",
    ).toBeUndefined();
  }, 60_000);

  it("locked travels, both ways round", () => {
    expect(layerNamed(written(withLayer({ locked: true })).file, "Walls").locked).toBe(true);
    expect(layerNamed(written(withLayer({ locked: false })).file, "Walls").locked).toBe(false);
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⚠⚠ §7.1's hierarchy, which does not travel — so it is resolved first", () => {
  /**
   * ⚠⚠ **A CHILD OF AN OFF PARENT MUST NOT ARRIVE VISIBLE.**
   *
   * 3DM has `parentLayerId` and this writer sets nothing into it, so the tree
   * is flattened whatever happens. The question is only whether the flags that
   * survive are the layer's OWN — which would open a hidden child visible in
   * the 3DM authoring application — or §7.1's resolved ones. `layerState`
   * resolves them the way the canvas does.
   *
   * ⚠ The child's own flags say `on: true, locked: false` in every row here, so
   * a writer reading `layer.on` directly passes nothing.
   */
  it("⚠⚠ a child of an off, locked or frozen parent inherits the parent's answer", () => {
    for (const [patch, visible, locked] of [
      [{ on: false }, false, false],
      [{ frozen: true }, false, false],
      [{ locked: true }, true, true],
    ] as const) {
      const d = new Drawing("d", "nested");
      d.addLayer({ ...makeLayer("Parent"), ...patch });
      d.addLayer({ ...makeLayer("Child"), parent: "Parent" });
      d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Child"));
      const { file } = written(d);
      const child = layerNamed(file, "Child");
      expect(child.visible, `child under parent ${JSON.stringify(patch)}`).toBe(visible);
      expect(child.locked, `child under parent ${JSON.stringify(patch)}`).toBe(locked);
    }
  }, 120_000);

  /**
   * ⚠ **The nesting itself is still lost, and it is COUNTED rather than
   * silent** — along with lineweight, linetype and the plot flag, which 3DM
   * has fields for (`plotWeight`, `linetypeIndex`) and this writer does not
   * fill. One line for the four, because they are one decision.
   *
   * ⚠⚠ **Counted only for a layer that has MOVED one off its default.** A
   * `plotWeight` asserted on every layer would be Draft telling the 3DM
   * authoring application a lineweight nobody chose, and a loss line on every
   * export is a loss line nobody reads.
   */
  it("⚠ lineweight, linetype, plot and nesting are counted — but only when set", () => {
    expect(
      exportThreeDm(withLayer({}), writer, "millimeters").approximated.get("layerSettings"),
      "a default layer owes nothing",
    ).toBeUndefined();
    for (const patch of [
      { lineweight: 1.4 },
      { linetype: "Dashed" },
      { plot: false },
      { parent: "0" },
    ]) {
      expect(
        exportThreeDm(withLayer(patch), writer, "millimeters").approximated.get("layerSettings"),
        `${JSON.stringify(patch)} must be reported`,
      ).toBe(1);
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⛔ an entity whose layer the drawing does not list", () => {
  /**
   * ⛔ **THE GEOMETRY IS KEPT AND THE MISFILING IS NAMED, which is the decision
   * rather than the only option.**
   *
   * Refusing the entity was the alternative, and it trades a misfiled line for a
   * missing one — the trade this writer already declines for a degenerate bulge
   * (*a missing edge is worse than a chord*). Layer "0" is Draft's own fallback
   * and is what `threeDmImport.ts` uses reading an out-of-range `layerIndex`,
   * so the two halves agree about where an unattributed object lives.
   */
  it("⛔ is written, lands on layer 0, and is COUNTED", () => {
    const d = new Drawing("d", "ghost");
    d.addLayer(makeLayer("A"));
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Ghost"));
    d.add(makeLine("e2" as EntityId, pt(2, 2), pt(3, 3), "AlsoGhost"));
    d.add(makeLine("e3" as EntityId, pt(4, 4), pt(5, 5), "A"));
    const { out, file } = written(d);
    expect(out.objects, "all three are written").toBe(3);
    expect(out.skipped.size, "nothing is refused").toBe(0);
    expect(out.approximated.get("layerMissing"), "two of them are counted, not one").toBe(2);

    const names = namesIn(file);
    const objects = file.objects();
    const landed = Array.from({ length: objects.count }, (_, i) =>
      names[objects.get(i).attributes()!.layerIndex],
    );
    expect(landed, "the two ghosts went to layer 0 BY NAME, the third to A").toEqual(["0", "0", "A"]);
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⛔⛔ a PolyCurve comes home as the polyline it is", () => {
  /**
   * ⚠ Five shapes rather than one, because the bulge's SIGN and the segment
   * order are the two things a plausible implementation gets backwards, and a
   * single symmetric fixture cannot see either. Each expected vertex list is
   * the one that went IN.
   */
  it("⛔⛔ bulges survive Draft → 3DM → Draft, sign and order", () => {
    const quarter = Math.tan(Math.PI / 8);
    const cases: { name: string; verts: PolyVertexLiteral[]; closed: boolean }[] = [
      {
        name: "rounded rectangle — four straight runs, two fillets, opposite signs",
        verts: [
          { ...pt(0, 0), bulge: 0 },
          { ...pt(10, 0), bulge: quarter },
          { ...pt(12, 2), bulge: 0 },
          { ...pt(12, 8), bulge: -quarter },
          { ...pt(10, 10), bulge: 0 },
          { ...pt(0, 10), bulge: 0 },
        ],
        closed: true,
      },
      {
        name: "a slot — two semicircles, bulge exactly ±1",
        verts: [
          { ...pt(0, 0), bulge: 0 },
          { ...pt(20, 0), bulge: -1 },
          { ...pt(20, 6), bulge: 0 },
          { ...pt(0, 6), bulge: -1 },
        ],
        closed: true,
      },
      {
        name: "an OPEN run ending on a bulge",
        verts: [
          { ...pt(0, 0), bulge: 0 },
          { ...pt(10, 0), bulge: 0.5 },
          { ...pt(14, 6), bulge: 0 },
        ],
        closed: false,
      },
      {
        name: "an open run STARTING on a bulge",
        verts: [
          { ...pt(0, 0), bulge: -0.75 },
          { ...pt(8, 3), bulge: 0 },
          { ...pt(8, 12), bulge: 0 },
        ],
        closed: false,
      },
      {
        name: "past a half turn, both ways",
        verts: [
          { ...pt(0, 0), bulge: 2.5 },
          { ...pt(10, 0), bulge: 0 },
          { ...pt(10, 10), bulge: -2.5 },
          { ...pt(0, 10), bulge: 0 },
        ],
        closed: true,
      },
    ];

    for (const { name, verts, closed } of cases) {
      const d = new Drawing("d", "polycurve");
      d.add(makePolyline("e1" as EntityId, verts, closed, "0"));
      const out = exportThreeDm(d, writer, "millimeters");
      const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
      expect(back.entities, name).toHaveLength(1);
      const e = back.entities[0]!;
      expect(e.type, `${name}: a polyline went out`).toBe("polyline");
      if (e.type !== "polyline") continue;
      expect(e.closed, name).toBe(closed);
      expect(e.vertices.length, `${name}: vertex count`).toBe(verts.length);
      e.vertices.forEach((v, i) => {
        expect(v.x, `${name} · vertex ${i} x`).toBeCloseTo(verts[i]!.x, 9);
        expect(v.y, `${name} · vertex ${i} y`).toBeCloseTo(verts[i]!.y, 9);
        expect(v.bulge ?? 0, `${name} · vertex ${i} bulge`).toBeCloseTo(verts[i]!.bulge, 10);
      });
    }
  }, 120_000);

  /**
   * ⚠⚠ **AND THE RECOVERED BULGES DESCRIBE THE SAME CURVE, not merely the same
   * numbers.** The vertex assertions above compare against the values that went
   * in; this evaluates §5.2's `bulgeToArc` on what came BACK and asks whether
   * those arcs pass through the points the original's arcs do. A bulge recovered
   * with the wrong sign has the same magnitude and a mirrored arc, and only this
   * would see it.
   */
  it("⚠⚠ the arcs the recovered bulges describe are the ORIGINAL arcs", () => {
    const quarter = Math.tan(Math.PI / 8);
    const verts: PolyVertexLiteral[] = [
      { ...pt(0, 0), bulge: 0 },
      { ...pt(10, 0), bulge: quarter },
      { ...pt(12, 2), bulge: 0 },
      { ...pt(12, 8), bulge: -quarter },
      { ...pt(10, 10), bulge: 0 },
      { ...pt(0, 10), bulge: 0 },
    ];
    const d = new Drawing("d", "arcs");
    d.add(makePolyline("e1" as EntityId, verts, true, "0"));
    const back = importThreeDm(exportThreeDm(d, writer, "millimeters").bytes!, ids(), reader, "", "unitless");
    const e = back.entities[0]!;
    if (e.type !== "polyline") throw new Error(`expected a polyline, got ${e.type}`);

    let worst = 0;
    for (let i = 0; i < verts.length; i++) {
      const bulge = verts[i]!.bulge;
      if (!bulge) continue;
      const a = verts[i]!;
      const b = verts[(i + 1) % verts.length]!;
      const truth = bulgeToArc(a, b, bulge)!;
      const got = bulgeToArc(e.vertices[i]!, e.vertices[(i + 1) % e.vertices.length]!, e.vertices[i]!.bulge!)!;
      for (let k = 0; k <= 64; k++) {
        const p = arcPointAt(truth, k / 64);
        const q = arcPointAt(got, k / 64);
        worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
      }
    }
    // ⚠ A mirrored fillet on this shape is 1.17 units away at its midpoint, so
    // the margin between a pass and the failure mode is nine orders of magnitude
    // rather than a tolerance nudged until it passed.
    expect(worst, `worst arc deviation ${worst.toExponential(3)}`).toBeLessThan(1e-9);
  }, 60_000);
});

// ---------------------------------------------------------------------------

describe("⚠⚠ what the PolyCurve branch REFUSES, and why refusing costs nothing", () => {
  /**
   * ⚠⚠ **A SEGMENT THAT IS NEITHER LINE NOR ARC FALLS THROUGH TO NURBS, WHICH
   * REPRESENTS IT EXACTLY.**
   *
   * Built through the library — `appendCurve` of a degree-3 `NurbsCurve` — so
   * the archive genuinely holds a `PolyCurve` Draft's writer would never make.
   * **Measured: its two segments report `isLinear=false, isArc=false`**, so the
   * branch declines and the whole curve is read as a spline. Straightening that
   * segment, or dropping it, would be the failure this refusal exists to avoid:
   * a shape that draws plausibly and is not the drafter's.
   *
   * ⚠ The geometry is then checked against `bsplinePointAt`, so "fell through"
   * is not being mistaken for "came back wrong".
   */
  it("⚠⚠ a PolyCurve holding a NURBS segment becomes a spline, exactly", () => {
    const f = new raw.File3dm();
    const pc = new raw.PolyCurve();
    expect(pc.appendLine(new raw.Line([0, 0, 0], [10, 0, 0])), "the line segment").toBe(true);
    const nurbs = raw.NurbsCurve.create(false, 3, [
      [10, 0, 0],
      [12, 4, 0],
      [14, -2, 0],
      [16, 3, 0],
    ])!;
    expect(pc.appendCurve(nurbs), "the segment nothing can name as a bulge").toBe(true);
    f.objects().addCurve(pc, null);

    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    expect(back.entities).toHaveLength(1);
    const e = back.entities[0]!;
    expect(e.type, "declined by the polyline branch, taken by the NURBS one").toBe("spline");
    if (e.type !== "spline" || !e.nurbs) return;
    // The curve is still THERE: sampled against Draft's own b-spline evaluation
    // of what came back, versus the library's evaluation of what is in the file.
    const g = raw.File3dm.fromByteArray(new Uint8Array(f.toByteArray()))!.objects().get(0).geometry()!;
    const d0 = g.domain!;
    let worst = 0;
    const lo = e.nurbs.knots[e.nurbs.degree]!;
    const hi = e.nurbs.knots[e.nurbs.knots.length - 1 - e.nurbs.degree]!;
    for (let i = 0; i <= 200; i++) {
      const t = i / 200;
      const p = g.pointAt!(d0[0]! + (d0[1]! - d0[0]!) * t);
      const q = bsplinePointAt(e.nurbs, lo + (hi - lo) * t);
      worst = Math.max(worst, Math.hypot(p[0]! - q.x, p[1]! - q.y));
    }
    expect(worst, `the fallback kept the curve: ${worst.toExponential(3)}`).toBeLessThan(1e-6);
  }, 60_000);

  /**
   * ⚠⚠ **A WHOLE CIRCLE AS ONE SEGMENT IS REFUSED, AND THE MEASUREMENT THAT
   * SETTLED IT IS NOT THE ONE EXPECTED.**
   *
   * A bulge is `tan(sweep/4)` and a full turn has no finite one, so such a
   * segment cannot be a Draft span. **Measured building it: `appendArc` of a 2π
   * arc succeeds AND THE 3DM LIBRARY MOVES THE PREVIOUS SEGMENT'S ENDPOINT** — the line
   * from `(0,0)` to `(10,0)` comes back out of `explode()` ending at `(13,0)`,
   * the circle's own start, because `PolyCurve` closes gaps by moving what is
   * already there. So the archive's arc segment reports `pointAtStart` equal to
   * `pointAtEnd`, and it is that coincidence the branch tests — a property of
   * the geometry rather than of how it was built.
   *
   * ⚠ Without the guard, three points two of which coincide name no circle and
   * `bulgeFrom3Points` answers 0: **the circle would collapse into a zero-length
   * straight span, silently**, and the polyline would close over a hole.
   */
  it("⚠⚠ a full-circle segment is refused rather than collapsed to a zero-length span", () => {
    const f = new raw.File3dm();
    const pc = new raw.PolyCurve();
    pc.appendLine(new raw.Line([0, 0, 0], [10, 0, 0]));
    expect(
      pc.appendArc(new raw.Arc(new raw.Circle([10, 0, 0], 3), Math.PI * 2)),
      "the premise: the 3DM library accepts a whole circle as a PolyCurve segment",
    ).toBe(true);
    f.objects().addCurve(pc, null);
    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    expect(back.entities).toHaveLength(1);
    expect(back.entities[0]!.type, "a segment whose ends coincide must not become a bulge").toBe(
      "spline",
    );
  }, 60_000);

  /**
   * ⚠⚠ **AND A NEARLY-CLOSED ARC IS CARRIED, WHICH IS WHERE THE GUARD'S EDGE
   * ACTUALLY IS — MEASURED, NOT ARGUED.**
   *
   * The pair matters: a refusal that fired on anything *near* a full turn would
   * quietly demote every large fillet to a NURBS curve, and the test above
   * cannot tell that apart from a guard that is correctly tight.
   *
   * ⚠ **Measured on an arc closing to within 1e-7: the bulge comes back as
   * −2.4e+8**, which looks alarming and is simply what `tan(sweep/4)` is near a
   * whole turn — the same number DXF would hold. Reconstructed through §5.2's
   * `bulgeToArc`, the centre lands at `(7.000000075, 1.6e-7)` and the radius at
   * `5.999999925` against a true `(7, 0)` and `6`: **7.5e-8, which is the gap
   * the fixture was built with rather than anything this branch did.**
   */
  it("⚠⚠ a NEARLY closed arc is carried — the huge bulge is right, not a failure", () => {
    const f = new raw.File3dm();
    const pc = new raw.PolyCurve();
    // ⚠ A straight run FIRST, and it is not decoration: a `PolyCurve` of one arc
    // answers `isArc()` and is taken by the arc branch long before this one —
    // measured, the first version of this fixture came back as an `arc` entity.
    pc.appendLine(new raw.Line([13, -8, 0], [13, 0, 0]));
    const near = raw.Arc.createFromPoints([13, 0, 0], [1, 0, 0], [13, 1e-7, 0]);
    expect(near, "the near-closed arc built").not.toBeNull();
    pc.appendArc(near!);
    f.objects().addCurve(pc, null);

    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    const e = back.entities[0]!;
    expect(e.type, "a near-full turn is still a bulged span").toBe("polyline");
    if (e.type !== "polyline") return;
    expect(Math.abs(e.vertices[1]!.bulge ?? 0), "tan(sweep/4) near a whole turn").toBeGreaterThan(
      1e6,
    );
    const arc = bulgeToArc(e.vertices[1]!, e.vertices[2]!, e.vertices[1]!.bulge!)!;
    expect(arc.center.x, "centre x").toBeCloseTo(7, 6);
    expect(arc.center.y, "centre y").toBeCloseTo(0, 6);
    expect(arc.radius, "radius").toBeCloseTo(6, 6);
  }, 60_000);

  /**
   * ⚠ **A `PolyCurve` OF NOTHING BUT LINES NEVER REACHES THE NEW BRANCH**, and
   * that is why it sits after `isPolyline`. Measured: such a curve answers
   * `isPolyline() === true` and `tryGetPolyline()` with its points, so the older
   * branch takes it and hands back zero bulges — unchanged by this work.
   */
  it("⚠ an all-straight PolyCurve is still taken by the isPolyline branch", () => {
    const f = new raw.File3dm();
    const pc = new raw.PolyCurve();
    pc.appendLine(new raw.Line([0, 0, 0], [10, 0, 0]));
    pc.appendLine(new raw.Line([10, 0, 0], [10, 8, 0]));
    f.objects().addCurve(pc, null);
    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    const e = back.entities[0]!;
    expect(e.type).toBe("polyline");
    if (e.type !== "polyline") return;
    expect(e.vertices.map((v) => [v.x, v.y, v.bulge ?? 0])).toEqual([
      [0, 0, 0],
      [10, 0, 0],
      [10, 8, 0],
    ]);
  }, 60_000);

  /**
   * ⚠⚠ **NESTING IS FLATTENED, AND `explode()` DOES NOT DO IT.** Measured: a
   * `PolyCurve` holding a `PolyCurve` explodes to two segments, the first of
   * which still answers `explode`. So the walk recurses, and the depth cap is
   * what stops a malformed archive hanging the reader — `layer.ts:MAX_DEPTH`'s
   * bargain, for the same reason.
   */
  it("⚠⚠ a NESTED PolyCurve is flattened, segment order intact", () => {
    const f = new raw.File3dm();
    const inner = new raw.PolyCurve();
    inner.appendLine(new raw.Line([0, 0, 0], [10, 0, 0]));
    // ⚠ The quarter-arc from (10,0) to (12,2) has centre (10,2) and radius 2, so
    // its midpoint is at −45°: (10 + √2, 2 − √2). Written out because the first
    // version of this line had it at (12 − √2, ·) and built a DIFFERENT arc,
    // which `curveOf` then declined — reading as "nesting is broken".
    inner.appendArc(
      raw.Arc.createFromPoints([10, 0, 0], [10 + Math.SQRT2, 2 - Math.SQRT2, 0], [12, 2, 0])!,
    );
    const outer = new raw.PolyCurve();
    outer.appendCurve(inner);
    outer.appendLine(new raw.Line([12, 2, 0], [12, 10, 0]));
    f.objects().addCurve(outer, null);

    const back = importThreeDm(new Uint8Array(f.toByteArray()), ids(), reader, "", "unitless");
    const e = back.entities[0]!;
    expect(e.type, "three segments, one entity").toBe("polyline");
    if (e.type !== "polyline") return;
    expect(e.vertices).toHaveLength(4);
    expect(e.vertices.map((v) => [round(v.x), round(v.y)])).toEqual([
      [0, 0],
      [10, 0],
      [12, 2],
      [12, 10],
    ]);
    expect(e.vertices[1]!.bulge, "the middle span kept its arc").toBeCloseTo(
      Math.tan(Math.PI / 8),
      9,
    );
    expect([e.vertices[0]!.bulge ?? 0, e.vertices[2]!.bulge ?? 0]).toEqual([0, 0]);
  }, 60_000);
});

// ---------------------------------------------------------------------------

/**
 * ⚠⚠ **A LOSS THAT IS COUNTED AND NEVER RENDERED IS STILL SILENT.**
 *
 * `saveFormats.ts` maps each reason code to a sentence and **drops any reason it
 * does not recognise** — `if (key) ctx.echo(...)`. So adding a `note(...)` to
 * the writer without adding the key produces a number nobody ever sees, which is
 * exactly the shape of the defect this whole round is about.
 *
 * ⚠ The reasons are read out of the writer's SOURCE rather than listed here,
 * because a hand-written list is the thing that goes stale. Two lists of the
 * same length are not a check; this one is derived from the only list that
 * matters.
 *
 * ⚠⚠ **THE WRITER EMITS THEM IN TWO SHAPES, AND THE FIRST VERSION OF THIS TEST
 * SAW ONLY ONE.** Four reasons — `splineFit`, `splineNurbs`, `ellipseArc`,
 * `polylineBulge` — never appear next to `result.approximated` at all: they are
 * the last argument to `asPolyline`, which notes them through a VARIABLE. A
 * regex for `note(result.approximated, "…")` found five of nine and would have
 * reported a clean sweep over a set missing the interesting half.
 *
 * ⚠ **The residual hole is named rather than hidden**: a THIRD way of emitting a
 * reason would be invisible to both patterns. The exact-set assertion below is
 * what catches it in practice — a new reason that neither regex sees leaves the
 * set short, and the set is compared for equality rather than containment.
 */
describe("⚠⚠ every reason the writer counts has a sentence a drafter reads", () => {
  it("⚠⚠ no `approximated` reason is missing from saveFormats.ts", () => {
    const writerSource = readFileSync(
      new URL("./threeDmExport.ts", import.meta.url),
      "utf8",
    ) as string;
    const consumerSource = readFileSync(
      new URL("../commands/file/saveFormats.ts", import.meta.url),
      "utf8",
    ) as string;
    // ⚠ Comments first. Every reason code is quoted in prose somewhere in this
    // writer's headers, and a scan that reads them counts documentation as code.
    const code = writerSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    const reasons = new Set([
      ...[...code.matchAll(/note\(\s*result\.approximated\s*,\s*"([A-Za-z]+)"\s*\)/g)].map(
        (m) => m[1]!,
      ),
      // ⚠ Single-line by inspection — every `asPolyline` call in this writer fits
      // on one — and a regex over source is single-line until proven otherwise.
      ...[...code.matchAll(/asPolyline\([^\n]*?"([A-Za-z]+)"\s*\)/g)].map((m) => m[1]!),
    ]);

    /**
     * ⚠⚠ **EXACT, not `toContain`.** This is the extractor's proof and the
     * staleness guard in one: a reason added to the writer that neither pattern
     * can see leaves the set short and fails here, and a reason removed leaves
     * it long. A containment assertion would pass over both.
     */
    expect([...reasons].sort(), "the codes `exportThreeDm` can emit").toEqual([
      "ellipseArc",
      "layerColor",
      "layerFrozen",
      "layerMaterialMissing",
      "layerMissing",
      "layerSettings",
      "materialMissing",
      "polylineBulge",
      "solidMesh",
      "splineFit",
      "splineNurbs",
      "surfaceMesh",
    ]);

    const missing = [...reasons].filter(
      (r) => !consumerSource.includes(`  ${r}: "export.threeDm.`),
    );
    expect(
      missing,
      "these reasons are counted by the writer and rendered by nothing, so the drafter " +
        "is never told. Add each to THREE_DM_LOSS or THREE_DM_LAYER_LOSS in saveFormats.ts.",
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

/**
 * ⛔ **FIXED IN 0.6.7 — this was the pin of the READER's half.**
 *
 * The writer carried layer colour, visibility and lock while the reader handed
 * back NAMES, and the merge built each layer with `makeLayer(name)` — white, on
 * and unlocked. `ThreeDmImportResult.layers` is `Layer[]` now; this is the same
 * fixture asserting the layer comes home whole, and `threeDmLayerProps.test.ts`
 * holds the rest.
 */
describe("⛔ the READER carries what the writer carries", () => {
  it("⛔ a coloured, hidden, locked layer comes back coloured, hidden and locked", () => {
    const d = new Drawing("d", "readerloss");
    d.addLayer({ ...makeLayer("Walls", "#ff0000"), on: false, locked: true });
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 1), "Walls"));
    const out = exportThreeDm(d, writer, "millimeters");
    // The archive HAS all three — proved above, and re-proved here so this pin
    // cannot pass because the writer regressed.
    const walls = layerNamed(raw.File3dm.fromByteArray(out.bytes!)!, "Walls");
    expect([walls.color, walls.visible, walls.locked]).toEqual([
      { r: 255, g: 0, b: 0, a: 255 },
      false,
      true,
    ]);

    const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
    expect(back.layers.map((l) => [l.id, l.color, l.on, l.locked])).toEqual([
      ["0", "ByBackground", true, false],
      ["Walls", "#ff0000", false, true],
    ]);
  }, 60_000);
});

// ---------------------------------------------------------------------------

/** A polyline vertex as these fixtures spell one. */
type PolyVertexLiteral = Point & { bulge: number };

/** ⚠ Rounds away the library's last-bit wobble, which is 4e-16 here. */
const round = (n: number): number => Math.round(n * 1e9) / 1e9;
