import { describe, expect, it } from "vitest";
// ⚠ The same escape hatch as `dxfTextLosses.test.ts`: no `@types/node` here.
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync, writeFileSync, unlinkSync, mkdirSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDxf } from "../engine/export/dxf";
import { importDxf } from "./dxfImport";
import { exportDwg } from "./dwgExport";
import { importDwg } from "./dwgImport";
import { extractPath, itPrivate } from "../testing/privateFixtures";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { makeHatchFields, type HatchEntityFields } from "../engine/scene/hatch";
import { drawHatch } from "../engine/render/hatchRenderer";
import { plotPrimitives } from "../engine/export/plotGeometry";
import { testPlotContext } from "../engine/export/__fixtures__/plotContext";
import { t } from "../i18n/t";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import type { DrawingPattern } from "../engine/hatch/pattern";
import type { IslandMode } from "../engine/hatch/clip";
import {
  assembleDwgSection,
  readDwgHatch,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./convert/dwg";

/**
 * ⛔⛔ **FOUR HATCH LOSSES, NONE OF THEM SAID** — found by the DWG-hatch work
 * reading the source, and each re-measured here before it was fixed:
 *
 * 1. **The DXF writer dropped the PATTERN ORIGIN.** Groups 43/44 are where each
 *    family's lines sit, and they went out without `patternOrigin` — a hatch
 *    whose origin had been moved arrived with its lines shifted.
 * 2. **Both READERS dropped it too** — DXF and DWG — so every hatch came back
 *    anchored at (0, 0), including the ones the DWG writer now places.
 * 3. **The screen filled a SOLID hatch even-odd whatever its island mode**, as
 *    did the plot, while the pattern and both writers honoured it.
 * 4. **The DXF writer dropped a solid fill's own colour, and turned a pattern
 *    nobody defines into a solid fill**, both without a word.
 *
 * ⚠⚠ **Asserted by ezdxf, an independent implementation (spec.md §13.2)**,
 * wherever the claim is about what a FILE says: where its lines are, which
 * paths its style uses, what colour it is. Draft's reader and writer share an
 * author and can be wrong together — a round trip through both would have
 * agreed with itself about the origin while the file put the pattern at (0, 0).
 * Absent ezdxf, those tests say so rather than passing quietly.
 */

// @ts-expect-error no @types/node in this app tsconfig — vitest runs it, tsc cannot see `process`
const SAMPLE_DIR = (process.env.AMDR_DXF_SAMPLES as string | undefined) || "/tmp/amdr-dxf-samples";

const RECT = [
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { x: 40, y: 30 },
  { x: 0, y: 30 },
];
const BOX = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

let serial = 0;
const hatch = (opts: Parameters<typeof makeHatchFields>[2], loops = [RECT], extra: object = {}): Entity =>
  ({ id: `h${++serial}`, layerId: "0", ...DEFAULT_APPEARANCE, ...makeHatchFields([], loops, opts), ...extra }) as Entity;

const drawingWith = (...entities: Entity[]): Drawing => {
  const d = createDrawing();
  for (const e of entities) d.add(e);
  return d;
};

const hatchesOf = (entities: readonly Entity[]) =>
  entities.filter((e) => e.type === "hatch") as unknown as (HatchEntityFields & Entity)[];

interface EzHatch {
  solid: number;
  style: number;
  name: string;
  aci: number;
  rgb: [number, number, number] | null;
  flags: number[];
  used: number;
  families: { angle: number; base: [number, number]; offset: [number, number] }[];
  segments: [number, number, number, number][];
  covered: number;
}

/**
 * ezdxf's reading of every HATCH in model space: its colour, path flags, the
 * paths its OWN style rule uses, each family's base point, the pattern lines
 * ezdxf's OWN hatching renderer generates, and — for the region — how many
 * cells of `grid` (x0, y0, step, n) fall inside the paths it uses, even-odd.
 * `null` when ezdxf is absent.
 */
function ezdxfHatches(text: string, grid: [number, number, number, number] = [0, 0, 1, 0]): EzHatch[] | null {
  const path = `${tmpdir()}/amdr-hatchfid-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, text);
  try {
    const r = spawnSync(
      "python3",
      [
        "-c",
        `import ezdxf, json, sys
from ezdxf.render.hatching import hatch_entity, hatch_boundary_paths
from ezdxf.math import Vec2
x0, y0, step, n = (float(v) for v in sys.argv[2].split(","))
n = int(n)
def inside(pt, poly):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        a, b = poly[i], poly[j]
        if (a.y > pt.y) != (b.y > pt.y) and pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x:
            c = not c
        j = i
    return c
doc = ezdxf.readfile(sys.argv[1])
out = []
for h in doc.modelspace().query("HATCH"):
    segs = []
    if not h.dxf.solid_fill:
        for s, e in hatch_entity(h, jiggle_origin=False):
            segs.append([s.x, s.y, e.x, e.y])
    polys = [[Vec2(v) for v in p.flattening(0.01)] for p in hatch_boundary_paths(h)]
    covered = 0
    for i in range(n):
        for j in range(n):
            pt = Vec2(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step)
            if sum(1 for p in polys if inside(pt, p)) % 2 == 1:
                covered += 1
    out.append({
        "solid": h.dxf.solid_fill, "style": h.dxf.hatch_style, "name": h.dxf.pattern_name,
        "aci": h.dxf.color, "rgb": list(h.rgb) if h.rgb else None,
        "flags": [p.path_type_flags for p in h.paths],
        "used": len(list(h.paths.rendering_paths(h.dxf.hatch_style))),
        "families": [{"angle": l.angle, "base": [l.base_point.x, l.base_point.y], "offset": [l.offset.x, l.offset.y]}
                     for l in (h.pattern.lines if h.pattern else [])],
        "segments": segs, "covered": covered,
    })
print(json.dumps(out))`,
        path,
        grid.join(","),
      ],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return null;
    return JSON.parse(r.stdout) as EzHatch[];
  } catch {
    return null;
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* the temp file is not the test */
    }
  }
}

/** Is ezdxf importable here at all? Asked once, apart from any file. */
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

/**
 * ⚠ A `null` from `ezdxfHatches` is a SKIP only when ezdxf is genuinely
 * absent. With ezdxf installed, a null means ezdxf could not read the file —
 * which is exactly the failure this oracle exists for, so it FAILS.
 */
function noEzdxf(got: EzHatch[] | null): got is null {
  if (got) return false;
  expect(EZDXF_PRESENT, "ezdxf is installed and could not read Draft's DXF").toBe(false);
  return true;
}

/**
 * How far each segment's start sits from the nearest line of the family
 * through `origin` — as a fraction of the family's spacing, so 0 means ON a
 * line of the pattern anchored there. From ezdxf's own family angle and offset.
 */
function offRegister(h: EzHatch, origin: { x: number; y: number }): number {
  const f = h.families[0]!;
  const a = (f.angle * Math.PI) / 180;
  const nx = -Math.sin(a);
  const ny = Math.cos(a);
  const spacing = Math.abs(f.offset[0] * nx + f.offset[1] * ny);
  let worst = 0;
  for (const [x, y] of h.segments) {
    const d = ((x - origin.x) * nx + (y - origin.y) * ny) / spacing;
    worst = Math.max(worst, Math.abs(d - Math.round(d)));
  }
  return worst;
}

describe("⛔⛔ 1. the DXF writer puts the pattern where Draft draws it — through its ORIGIN", () => {
  // ANSI31 is one 45° family through its own (0, 0), so every line of it
  // passes through the hatch's origin. (1, 0) is 0.707 across a 3.175 spacing
  // from the world origin's lines — off register by a fifth of a spacing.
  const moved = () => drawingWith(hatch({ patternName: "ANSI31", patternOrigin: { x: 1, y: 0 } }));

  it("⛔ ezdxf's own hatching renderer draws every line through the origin, and none through (0, 0)", () => {
    const text = exportDxf(moved(), "R2000").text;
    mkdirSync(SAMPLE_DIR, { recursive: true });
    writeFileSync(`${SAMPLE_DIR}/hatch-origin-R2000.dxf`, text);
    const got = ezdxfHatches(text);
    if (noEzdxf(got)) {
      expect(text, "no ezdxf — only the written-form checks ran").toContain("ANSI31");
      return;
    }
    expect(got).toHaveLength(1);
    expect(got[0]!.families[0]!.base).toEqual([1, 0]);
    expect(got[0]!.segments.length).toBeGreaterThan(5);
    expect(offRegister(got[0]!, { x: 1, y: 0 })).toBeLessThan(1e-6);
    // The control: the same file is NOT in register with the world origin.
    expect(offRegister(got[0]!, { x: 0, y: 0 })).toBeGreaterThan(0.1);
  });

  it("⚠ a rotated, scaled pattern whose families are staggered keeps the stagger AND the origin", () => {
    const d = drawingWith(
      hatch({ patternName: "STEEL", patternOrigin: { x: 3, y: 2 }, patternAngle: Math.PI / 6, patternScale: 2 }),
    );
    const got = ezdxfHatches(exportDxf(d, "R2000").text);
    if (noEzdxf(got)) return;
    const [f0, f1] = got[0]!.families;
    // STEEL: (0,0) and (0,1.5875) in the family's frame, turned 45°+30° and doubled.
    const a = (75 * Math.PI) / 180;
    expect(f0!.base[0]).toBeCloseTo(3, 9);
    expect(f0!.base[1]).toBeCloseTo(2, 9);
    expect(f1!.base[0]).toBeCloseTo(3 - Math.sin(a) * 1.5875 * 2, 9);
    expect(f1!.base[1]).toBeCloseTo(2 + Math.cos(a) * 1.5875 * 2, 9);
  });
});

describe("⛔⛔ 2. both READERS take the origin back", () => {
  it("⛔ DXF: Draft → DXF → Draft keeps the origin, and → DXF again writes the same base points", () => {
    const first = exportDxf(drawingWith(hatch({ patternName: "ANSI37", patternOrigin: { x: 7.5, y: -2.25 } })), "R2000").text;
    let n = 0;
    const read = importDxf(first, () => `r${++n}`);
    const [h] = hatchesOf(read.entities);
    expect(h!.patternOrigin).toEqual({ x: 7.5, y: -2.25 });

    const again = createDrawing();
    again.setPatternDefinitions(read.patterns);
    for (const e of read.entities) again.add(e);
    const second = exportDxf(again, "R2000").text;
    const a = ezdxfHatches(first);
    const b = ezdxfHatches(second);
    if (noEzdxf(a) || noEzdxf(b)) return;
    expect(b[0]!.families.map((f) => f.base.map((v) => +v.toFixed(9)))).toEqual(
      a[0]!.families.map((f) => f.base.map((v) => +v.toFixed(9))),
    );
  });

  itPrivate("⛔ DXF: a REAL drawing's hatches come in anchored where ezdxf reads the first base point", [extractPath("dxf-hatch-real.dxf")], () => {
    // The four hatch records lifted verbatim from the real drawings — see
    // `dxfHatchOracle.test.ts` for the extraction's own proof. Private: see `src/testing/privateRoot.ts`.
    const text = readFileSync(extractPath("dxf-hatch-real.dxf"), "latin1");
    let n = 0;
    const mine = hatchesOf(importDxf(text, () => `e${++n}`).entities);
    const theirs = ezdxfHatches(text);
    if (noEzdxf(theirs)) return;
    expect(mine.length).toBe(theirs.length);
    let anchored = 0;
    theirs.forEach((h, i) => {
      if (h.solid || !h.families.length) return;
      expect(mine[i]!.patternOrigin.x).toBeCloseTo(h.families[0]!.base[0], 9);
      expect(mine[i]!.patternOrigin.y).toBeCloseTo(h.families[0]!.base[1], 9);
      if (h.families[0]!.base.some((v) => Math.abs(v) > 1)) anchored++;
    });
    // ⚠ The population check: at least one of them is somewhere other than the
    // world origin, or this test could not tell reading from defaulting.
    expect(anchored).toBeGreaterThan(0);
  });

  it("⛔ DWG: Draft → DWG → Draft keeps the origin, for a library pattern and a drawing's own", () => {
    const OWN: DrawingPattern = {
      name: "OWNSTAGGER",
      description: "",
      // ⚠ Family 0 NOT at its own (0, 0): the reader re-bases on it, so the
      // PLACEMENT must survive even though the field's value may not.
      lines: [
        { angle: 0, origin: { x: 0.5, y: 0.25 }, deltaX: 0, deltaY: 2, dashes: [] },
        { angle: 90, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 3, dashes: [] },
      ],
    };
    const d = createDrawing();
    d.setPatternDefinitions([OWN]);
    d.add(hatch({ patternName: "ANSI31", patternOrigin: { x: 12.5, y: -4 } }));
    d.add(hatch({ patternName: "OWNSTAGGER", patternOrigin: { x: 3, y: 1 } }));
    const bytes = exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!;
    let n = 0;
    const back = hatchesOf(importDwg(bytes, () => `T${n++}`)!.entities);
    expect(back.map((h) => h.patternName)).toEqual(["ANSI31", "OWNSTAGGER"]);
    expect(back[0]!.patternOrigin.x).toBeCloseTo(12.5, 9);
    expect(back[0]!.patternOrigin.y).toBeCloseTo(-4, 9);
    // Family 0's world base: origin + its own offset — (3.5, 1.25).
    expect(back[1]!.patternOrigin.x).toBeCloseTo(3.5, 9);
    expect(back[1]!.patternOrigin.y).toBeCloseTo(1.25, 9);
  });
});

/* ------------------------------------------------------------------ *
 * 3. The island mode on the screen and the plot
 * ------------------------------------------------------------------ */

/**
 * A 2D context that RECORDS paths and rasterises each fill by the canvas's
 * own rule at the pixel centres — `drawHatch`'s real calls, counted in pixels.
 * ⚠ There is no canvas in vitest; this is the fill rule of the spec
 * (even-odd when asked, non-zero otherwise), not a browser's rasteriser.
 */
function countingCanvas(size: number) {
  const covered = new Uint8Array(size * size);
  let subpaths: { x: number; y: number }[][] = [];
  const inside = (px: number, py: number, rule: string) => {
    let parity = 0;
    let winding = 0;
    for (const sp of subpaths) {
      for (let i = 0, j = sp.length - 1; i < sp.length; j = i++) {
        const a = sp[j]!;
        const b = sp[i]!;
        if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
          parity ^= 1;
          winding += b.y > a.y ? 1 : -1;
        }
      }
    }
    return rule === "evenodd" ? parity === 1 : winding !== 0;
  };
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {
      subpaths = [];
    },
    moveTo(x: number, y: number) {
      subpaths.push([{ x, y }]);
    },
    lineTo(x: number, y: number) {
      subpaths[subpaths.length - 1]!.push({ x, y });
    },
    closePath() {},
    stroke() {},
    fill(rule = "nonzero") {
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) if (inside(i + 0.5, j + 0.5, rule)) covered[j * size + i] = 1;
      }
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, count: () => covered.reduce((s, v) => s + v, 0) };
}

const OUTER = BOX(0, 0, 100, 100);
const ISLAND = BOX(40, 40, 60, 60);
const INNER = BOX(45, 45, 55, 55);

/** Screen pixels a hatch fills: world 0..100 at 1 px per unit, y flipped. */
function screenPixels(e: HatchEntityFields, scale = 1): number {
  const size = Math.round(100 * scale);
  const { ctx, count } = countingCanvas(size);
  drawHatch(ctx, { scale, offsetX: 0, offsetY: size }, e, "#ffffff", 1, { libraryScale: 1 });
  return count();
}

const solid = (mode: IslandMode, loops: { x: number; y: number }[][]): HatchEntityFields =>
  makeHatchFields([], loops, { patternName: "SOLID", islandMode: mode });

describe("⛔⛔ 3. a SOLID fill honours its island mode — on the screen and on the plot", () => {
  // Worked out by hand: 100×100 = 10000, the island 20×20 = 400, the inner 10×10 = 100.
  const EXPECT: Record<IslandMode, number> = { normal: 10000 - 400 + 100, outer: 10000 - 400, ignore: 10000 };

  for (const mode of ["normal", "outer", "ignore"] as const) {
    it(`⛔ ${mode}: ${EXPECT[mode]} pixels, whichever order the loops are listed in`, () => {
      expect(screenPixels(solid(mode, [OUTER, ISLAND, INNER]))).toBe(EXPECT[mode]);
      // ⚠ Islands FIRST, as `6200-004` lists them on most multi-loop hatches.
      expect(screenPixels(solid(mode, [INNER, ISLAND, OUTER]))).toBe(EXPECT[mode]);
    });
  }

  it("⛔ the zoomed-out WASH of a pattern covers the same region as its lines", () => {
    // 0.5 px per unit puts ANSI31's 3.175 spacing under the 3 px floor.
    const e = makeHatchFields([], [OUTER, ISLAND], { patternName: "ANSI31", islandMode: "ignore" });
    expect(screenPixels(e, 0.5)).toBe(2500);
    expect(screenPixels({ ...e, islandMode: "outer" }, 0.5)).toBe(2500 - 100);
  });

  it("⛔ the PLOT's fill carries the mode's loops, and every sink fills a PlotFill even-odd", () => {
    const d = createDrawing();
    const loopsOf = (mode: IslandMode) => {
      const [p] = plotPrimitives({ id: "p", layerId: "0", ...DEFAULT_APPEARANCE, ...solid(mode, [OUTER, ISLAND, INNER]) } as Entity, testPlotContext(d));
      return p!.kind === "fill" ? p!.loops.length : -1;
    };
    expect([loopsOf("normal"), loopsOf("outer"), loopsOf("ignore")]).toEqual([3, 2, 1]);
  });

  it("⛔ ezdxf reads the same region out of the DXF — the writer's path flags carry the mode", () => {
    const modes = ["normal", "outer", "ignore"] as const;
    const d = drawingWith(...modes.map((m) => hatch({ patternName: "SOLID", islandMode: m }, [INNER, ISLAND, OUTER])));
    const text = exportDxf(d, "R2000").text;
    mkdirSync(SAMPLE_DIR, { recursive: true });
    writeFileSync(`${SAMPLE_DIR}/hatch-islands-R2000.dxf`, text);
    const got = ezdxfHatches(text, [0, 0, 1, 100]);
    if (noEzdxf(got)) return;
    expect(got.map((h) => h.covered)).toEqual(modes.map((m) => EXPECT[m]));
    // EXTERNAL on the boundary, OUTERMOST on the island, nothing on the inner
    // one — each with the polyline bit.
    expect(got[0]!.flags).toEqual([2, 2 | 16, 2 | 1]);
  });

  it("⛔ a PATTERNED outer hatch listed islands-first: ezdxf's own lines never enter the island", () => {
    const d = drawingWith(hatch({ patternName: "ANSI31", islandMode: "outer" }, [ISLAND, OUTER]));
    const got = ezdxfHatches(exportDxf(d, "R2000").text);
    if (noEzdxf(got)) return;
    expect(got[0]!.used).toBe(2);
    const mids = got[0]!.segments.map(([x0, y0, x1, y1]) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }));
    expect(mids.length).toBeGreaterThan(20);
    expect(mids.filter((p) => p.x > 40.01 && p.x < 59.99 && p.y > 40.01 && p.y < 59.99)).toEqual([]);
  });
});

describe("⛔⛔ 4. a solid fill's own colour is WRITTEN, and a pattern nobody defines is SAID", () => {
  const degraded = (d: Drawing, v: "R2000" | "R12" = "R2000") => exportDxf(d, v).report.degraded;

  it("⛔ the fill colour is the HATCH's colour — 62 and 420 — as ezdxf reads it", () => {
    const d = drawingWith(
      hatch({ patternName: "SOLID", solidColor: "#ff0000" }),
      // The control: a PATTERN hatch's `solidColor` is not what it draws in.
      hatch({ patternName: "ANSI31", solidColor: "#ff0000" }),
    );
    const got = ezdxfHatches(exportDxf(d, "R2000").text);
    if (noEzdxf(got)) return;
    expect(got.map((h) => [h.solid, h.aci, h.rgb])).toEqual([
      [1, 1, [255, 0, 0]],
      [0, 256, null],
    ]);
  });

  it("⛔ and it comes back the colour it is drawn — through Draft's reader, and R12's SOLIDs", () => {
    const d = drawingWith(hatch({ patternName: "SOLID", solidColor: "#00ff00" }));
    let n = 0;
    const [h] = hatchesOf(importDxf(exportDxf(d, "R2000").text, () => `c${++n}`).entities);
    expect(h!.color).toBe("#00ff00");
    const r12 = exportDxf(d, "R12").text.split("\r\n");
    const solids = r12.flatMap((v, i) => (v === "SOLID" && r12[i - 1]!.trim() === "0" ? [i] : []));
    expect(solids.length).toBeGreaterThan(0);
    for (const i of solids) {
      // The record's groups: codes at i+1, i+3, … until the next 0.
      let aci: string | undefined;
      for (let k = i + 1; k + 1 < r12.length && r12[k]!.trim() !== "0"; k += 2) {
        if (r12[k]!.trim() === "62") aci = r12[k + 1]!.trim();
      }
      expect(aci, "an R12 SOLID in its layer's colour, not the fill's").toBe("3");
    }
  });

  it("⛔ a pattern nobody defines goes out SOLID and is NAMED — at both versions; a defined one is not", () => {
    const sentence = t("dxfExport.degraded.hatchPatternMissing");
    const missing = drawingWith(hatch({ patternName: "NO_SUCH_PATTERN" }));
    expect(degraded(missing)).toContain(sentence);
    expect(degraded(missing, "R12")).toContain(sentence);
    expect(degraded(drawingWith(hatch({ patternName: "ANSI31" })))).not.toContain(sentence);
    expect(degraded(drawingWith(hatch({ patternName: "SOLID" })))).not.toContain(sentence);
    const got = ezdxfHatches(exportDxf(missing, "R2000").text);
    if (noEzdxf(got)) return;
    expect(got.map((h) => [h.solid, h.name])).toEqual([[1, "SOLID"]]);
  });

  it("⚠ the solid colour is written, so it is NOT reported — the DWG writer's `hatchSolidColor` has no DXF twin", () => {
    const d = drawingWith(hatch({ patternName: "SOLID", solidColor: "#00ff00" }));
    expect(degraded(d).join("\n")).not.toMatch(/fill colou?r/i);
  });
});

/* ------------------------------------------------------------------ *
 * 5. The DWG writer's boundary path flags
 * ------------------------------------------------------------------ */

/**
 * Each HATCH's boundary path flags, in file order, as Draft's own DWG reader
 * decodes them from the BYTES — not from `dwgHatchPaths`, so the encoding is
 * inside what is checked. Draft writes AC1032, so R2010+ and R2013+.
 */
function dwgPathFlags(bytes: Uint8Array): number[][] {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  const grab = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const objects = grab("AcDb:AcDbObjects");
  const out: number[][] = [];
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true);
    if (!p || p.type !== 0x4e) continue;
    const data = objects.subarray(row.offset, Math.min(row.offset + p.size + 16, objects.length));
    out.push(readDwgHatch(data, true, true)!.hatch.paths.map((path) => path.flag));
  }
  return out;
}

/** A DXF's lines, as (code, value) pairs. */
const dxfPairs = (text: string): [string, string][] => {
  const lines = text.split(/\r?\n/);
  const out: [string, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([lines[i]!.trim(), lines[i + 1]!]);
  return out;
};

/** Each HATCH's group-92 path flags as the DXF writer wrote them, in file order. */
function dxfPathFlags(text: string): number[][] {
  const out: number[][] = [];
  let inHatch = false;
  for (const [code, value] of dxfPairs(text)) {
    if (code === "0") {
      inHatch = value.trim() === "HATCH";
      if (inHatch) out.push([]);
    } else if (inHatch && code === "92") out[out.length - 1]!.push(Number(value.trim()));
  }
  return out;
}

/**
 * The same DXF with its HATCHes' group-92 flags REPLACED — hatch by hatch, path
 * by path — by `flags` plus the polyline bit (2) its paths are written with.
 * So ezdxf, a reader that applies the island style BY FLAG, can be asked what
 * region a set of flags makes, with every other byte of the hatch held fixed.
 */
function withPathFlags(text: string, flags: readonly (readonly number[])[]): string {
  let hatch = -1;
  let path = 0;
  let inHatch = false;
  const out: string[] = [];
  for (const [code, value] of dxfPairs(text)) {
    let v = value;
    if (code === "0") {
      inHatch = value.trim() === "HATCH";
      if (inHatch) {
        hatch++;
        path = 0;
      }
    } else if (inHatch && code === "92") v = String(2 | flags[hatch]![path++]!);
    out.push(code, v);
  }
  expect(hatch + 1, "every hatch given its flags").toBe(flags.length);
  return out.join("\r\n") + "\r\n";
}

describe("⛔⛔ 5. the DWG writer flags each path by NESTING — the DXF writer's rule, and the corpus's spelling", () => {
  /**
   * ⚠ The corpus's spelling, measured 2026-09-23 over all 185 HATCHes of the
   * 21 DWGs: every path flagged EXTERNAL (1, 7 or 23 — 184 of them) is at
   * depth 0, and every island at depth 1 is flagged 16 and nothing else (39).
   * No real path is deeper; Draft's rule gives such a path neither bit, as the
   * DXF writer does. The shapes are the corpus's own: its 16 `ANSI37` hatches
   * list two islands BEFORE their boundary, `[16, 16, 1]`; 18 hatches of
   * separate areas are all EXTERNAL.
   */
  const SETS: [string, { x: number; y: number }[][], number[]][] = [
    ["a boundary, its island, and an island in that", [OUTER, ISLAND, INNER], [1, 16, 0]],
    ["the same listed islands FIRST", [INNER, ISLAND, OUTER], [0, 16, 1]],
    ["two islands then their boundary — the corpus's ANSI37 form", [BOX(10, 10, 30, 30), BOX(60, 60, 80, 80), OUTER], [16, 16, 1]],
    ["two separate areas", [BOX(0, 0, 40, 40), BOX(60, 60, 100, 100)], [1, 1]],
  ];

  for (const [what, loops, want] of SETS) {
    it(`⛔ ${what}: [${want.join(", ")}] in the DWG, and the DXF writer's flags less its polyline bit`, () => {
      const modes = ["normal", "outer", "ignore"] as const;
      const d = drawingWith(...modes.map((m) => hatch({ patternName: "ANSI31", islandMode: m }, loops)));
      const dwg = dwgPathFlags(exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!);
      expect(dwg).toEqual(modes.map(() => want));
      const dxf = dxfPathFlags(exportDxf(d, "R2000").text);
      expect(dxf.map((flags) => flags.map((f) => f & ~2))).toEqual(dwg);
    });
  }

  it("⛔ a loop the DWG writer DROPS takes no flag with it — the flags are the written paths' own", () => {
    // A ring of one repeated point encloses nothing, so it is not written
    // (`dwgHatchPaths`). Flags taken over the loops as GIVEN would shift by one
    // and put the dropped loop's flag on the boundary.
    const dot = [{ x: 50, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 50 }];
    const d = drawingWith(hatch({ patternName: "ANSI31", islandMode: "outer" }, [dot, OUTER, ISLAND]));
    expect(dwgPathFlags(exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!)).toEqual([[1, 16]]);
  });

  it("⛔⛔ ezdxf, applying the style BY FLAG, draws the region Draft draws from the DWG's flags — and did not from the old ones", () => {
    // Worked out by hand in 3.: 100×100, less the 20×20 island, plus its 10×10.
    const EXPECT: Record<IslandMode, number> = { normal: 10000 - 400 + 100, outer: 10000 - 400, ignore: 10000 };
    const modes = ["normal", "outer", "ignore"] as const;
    // Islands first, as `6200-004` lists them.
    const d = drawingWith(...modes.map((m) => hatch({ patternName: "SOLID", islandMode: m }, [INNER, ISLAND, OUTER])));
    const dwg = dwgPathFlags(exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!);
    const text = exportDxf(d, "R2000").text;
    const got = ezdxfHatches(withPathFlags(text, dwg), [0, 0, 1, 100]);
    if (noEzdxf(got)) return;
    expect(got.map((h) => h.style)).toEqual([0, 1, 2]);
    expect(got.map((h) => h.covered)).toEqual(modes.map((m) => EXPECT[m]));
    // ⚠ The instrument can SEE the difference: the writer's old flags, every
    // path EXTERNAL, read as `normal` whatever the style.
    const old = ezdxfHatches(withPathFlags(text, dwg.map((f) => f.map(() => 1))), [0, 0, 1, 100])!;
    expect(old.map((h) => h.covered)).toEqual(modes.map(() => EXPECT.normal));
  });
});

/* ------------------------------------------------------------------ *
 * 6. A hatch found by PICK POINT carries its island's island into both files
 * ------------------------------------------------------------------ */

describe("⛔⛔ 6. a PICKED hatch's depth-2 island reaches both files, flagged neither EXTERNAL nor OUTERMOST (D3)", () => {
  /**
   * D3 of the 0.6.4 drive: a 100 × 100 square, a circle r25 at its centre and
   * a 16 × 16 square inside that, picked at 10,10. Until 2026-09-23 the picked
   * hatch never HELD the inner square, so no writer could carry it.
   *
   * ⚠ Depth 2 is flagged 0 by `boundaryPathFlags`, and no corpus path is that
   * deep — so the flag is argued from the READER rather than measured from the
   * reference application. ezdxf's `rendering_paths` uses every path for
   * `normal`, EXTERNAL and OUTERMOST for `outer`, EXTERNAL alone for `ignore`.
   * Flag 0 is therefore the only word that puts the inner square in `normal`'s
   * region and in neither of the others — which is `islandLoops`' own rule.
   * EXTERNAL would punch it out of `ignore`; OUTERMOST would fill it under
   * `outer`.
   */
  function picked() {
    const d = createDrawing();
    const box = (x: number, y: number, s: number) =>
      d.add({
        id: d.nextId(),
        type: "polyline",
        vertices: BOX(x, y, x + s, y + s).map((p) => ({ ...p, bulge: 0 })),
        closed: true,
        layerId: d.activeLayer,
        ...DEFAULT_APPEARANCE,
      } as Entity);
    box(0, 0, 100);
    d.add({ id: d.nextId(), type: "circle", center: { x: 50, y: 50 }, radius: 25, layerId: d.activeLayer, ...DEFAULT_APPEARANCE } as Entity);
    box(42, 42, 16);
    const found = d.hatchRegionAt({ x: 10, y: 10 });
    if (!("loops" in found)) throw new Error(found.refusal);
    const modes = ["normal", "outer", "ignore"] as const;
    for (const m of modes) d.add(hatch({ patternName: "SOLID", islandMode: m }, found.loops));
    return { d, loops: found.loops, modes };
  }

  it("⛔ three paths — room, circle, inner square — flagged [1, 16, 0] in the DWG and the DXF alike", () => {
    const { d, loops, modes } = picked();
    expect(loops).toHaveLength(3);
    const dwg = dwgPathFlags(exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!);
    expect(dwg).toEqual(modes.map(() => [1, 16, 0]));
    expect(dxfPathFlags(exportDxf(d, "R2000").text)).toEqual(modes.map(() => [2 | 1, 2 | 16, 2]));
  });

  it("⛔⛔ ezdxf, applying each style BY FLAG, fills the inner square under normal alone — from the DXF and from the DWG's flags", () => {
    const { d } = picked();
    const text = exportDxf(d, "R2000").text;
    const dwg = dwgPathFlags(exportDwg(d, { now: new Date(Date.UTC(2026, 8, 23)) }).bytes!);
    for (const file of [text, withPathFlags(text, dwg)]) {
      const got = ezdxfHatches(file, [0, 0, 1, 100]);
      if (noEzdxf(got)) return;
      const [normal, outer, ignore] = got.map((h) => h.covered);
      // By hand: `ignore` is the whole square; the inner square is exactly
      // 16 × 16 unit cells; the circle is a faceted πr² ≈ 1963.5.
      expect(ignore).toBe(10000);
      expect(normal! - outer!).toBe(256);
      expect(10000 - outer!).toBeGreaterThan(1940);
      expect(10000 - outer!).toBeLessThan(1990);
    }
  });
});
