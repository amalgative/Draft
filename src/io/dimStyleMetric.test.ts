import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { exportDwg } from "./dwgExport";
import { dwgDimStyleValues } from "./dwgExportDimensions";
import { dimOverridesFromAcad, dimStyleFromAcad } from "./dimStyleImport";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../engine/scene/dimStyle";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { DEFAULT_UNITS, type UnitSettings } from "../engine/units/units";
import { corpusPath, itPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A METRIC STYLE'S OWN UNIT THROUGH DXF AND DWG** (fix/105).
 *
 * The format's per-style mechanism is `DIMLFAC`, the linear factor: Draft
 * writes the factor from the drawing's unit to the style's — 0.1 for
 * centimetres in a millimetre drawing — per style and in `DSTYLE`, and reads
 * 0.1, 0.001, 10, 1000 … in a METRIC drawing (`$INSUNITS` 4, 5, 6) back as the
 * matching unit. Any other factor, and any factor but 1 in a drawing that is
 * not metric, stays reported lost, as it always was.
 *
 * ⚠ The corpus has no metric drawing — all its files are inches — so the
 * reference twins cannot speak to this; their `DIMLFAC` -12 (a layout-only
 * factor, in inch drawings) is pinned below as still lost.
 */
type Dim = DimensionEntityFields & Entity;
const MM: UnitSettings = { ...DEFAULT_UNITS, lengthType: "decimal", baseUnit: "millimeters", decimalPlaces: 1 };
const [STD] = defaultDimStyles() as [DimStyle];

function drawing() {
  const d = createDrawing();
  d.setDimStyles([
    ...d.dimStyles(),
    { ...STD, id: "cm", name: "Cm", metricUnit: "centimeters" },
    { ...STD, id: "m", name: "M", metricUnit: "meters", suffix: " m" },
  ]);
  let k = 0;
  const add = (styleId: string, overrides?: DimOverrides) => {
    const f = makeDimensionFields("aligned", { x: 0, y: k * 100 }, { x: 1200, y: k * 100 }, { x: 600, y: k * 100 + 30 }, { styleId });
    d.add({ id: `d${k++}`, layerId: "0", ...DEFAULT_APPEARANCE, ...f, ...(overrides ? { overrides } : {}), measurement: measureDimension(f) } as Entity);
  };
  add("Standard");
  add("cm");
  add("Standard", { metricUnit: "meters" });
  add("cm", { metricUnit: null });
  return d;
}

const DRAWING = drawing();
const OVERRIDES = [...DRAWING.modelSpace().ordered()].map((e) => (e as Dim).overrides ?? null);
let n = 0;
const nextId = () => `m${++n}`;
const dims = (entities: readonly Entity[]) => entities.filter((e) => e.type === "dimension") as Dim[];
const units = (styles: readonly DimStyle[]) => Object.fromEntries(styles.map((s) => [s.name, [s.metricUnit, s.suffix]]));
const WANT = { Standard: [null, ""], Cm: ["centimeters", ""], M: ["meters", " m"] };
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔ the writer: DIMLFAC is the factor to the style's unit", () => {
  it("⛔ 0.1 and 0.001 in a millimeter drawing; 1 for the drawing's own and in any drawing that is not metric", () => {
    const lfac = (style: DimStyle, u: UnitSettings) => dwgDimStyleValues(style, u).values.DIMLFAC;
    expect(lfac({ ...STD, metricUnit: "centimeters" }, MM)).toBeCloseTo(0.1, 12);
    expect(lfac({ ...STD, metricUnit: "meters" }, MM)).toBeCloseTo(0.001, 12);
    expect(lfac({ ...STD, metricUnit: "millimeters" }, { ...MM, baseUnit: "meters" })).toBeCloseTo(1000, 9);
    expect(lfac(STD, MM)).toBe(1);
    expect(lfac({ ...STD, metricUnit: "centimeters" }, DEFAULT_UNITS)).toBe(1);
    // ⚠ No unit symbol is invented: the post is the style's own.
    expect(dwgDimStyleValues({ ...STD, metricUnit: "centimeters" }, MM).post).toBe("");
  });
});

describe("⛔ the reader", () => {
  const BASE = { DIMATFIT: 1, DIMTOFL: 1 };
  const read = (vars: Record<string, number | string>, INSUNITS?: "millimeters" | "inches" | "meters") =>
    dimStyleFromAcad("x", "x", { ...BASE, ...vars }, INSUNITS ? { INSUNITS } : {});

  it("⛔ in a millimeter drawing: 0.1 is centimeters, 0.001 meters, 1 the drawing's own — nothing lost", () => {
    expect([read({ DIMLFAC: 0.1 }, "millimeters").style.metricUnit, [...read({ DIMLFAC: 0.1 }, "millimeters").lost]]).toEqual(["centimeters", []]);
    expect(read({ DIMLFAC: 0.001 }, "millimeters").style.metricUnit).toBe("meters");
    expect(read({ DIMLFAC: 1000 }, "meters").style.metricUnit).toBe("millimeters");
    expect([read({}, "millimeters").style.metricUnit, [...read({}, "millimeters").lost]]).toEqual([null, []]);
  });

  it("⚠ any other factor, or a drawing that is not metric (or says no unit), keeps DIMLFAC lost", () => {
    for (const r of [read({ DIMLFAC: 0.5 }, "millimeters"), read({ DIMLFAC: 0.1 }, "inches"), read({ DIMLFAC: 0.1 })]) {
      expect([r.style.metricUnit, r.lost.has("DIMLFAC")]).toEqual([null, true]);
    }
  });

  it("⛔ a dimension's own DSTYLE DIMLFAC is one override — and back to 1 over a cm style is null", () => {
    const d = { INSUNITS: "millimeters" as const };
    expect(dimOverridesFromAcad(BASE, { DIMLFAC: 0.001 }, d).overrides).toEqual({ metricUnit: "meters" });
    expect(dimOverridesFromAcad({ ...BASE, DIMLFAC: 0.1 }, { DIMLFAC: 1 }, d).overrides).toEqual({ metricUnit: null });
  });
});

describe("⛔⛔ round trips in a millimeter drawing: every style's unit and every override, nothing lost", () => {
  it("⛔ DXF R2000", () => {
    const back = importDxf(exportDxf(DRAWING, "R2000", "millimeters", MM).text, nextId);
    expect(units(back.dimStyles)).toEqual(WANT);
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
    expect([...back.dimStyleLosses]).toEqual([]);
  });

  it("⛔ DWG AC1032", () => {
    const back = importDwg(exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 30)), unit: "millimeters", units: MM }).bytes!, nextId)!;
    expect(units(back.dimStyles)).toEqual(WANT);
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
    expect([...back.dimStyleLosses]).toEqual([]);
  });

  it("⛔ ezdxf: Cm is DIMLFAC 0.1, M 0.001 with its own post, Standard 1; each DSTYLE says the change", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-dimstyle-metric-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(DRAWING, "R2000", "millimeters", MM).text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as {
        audit: number;
        dimstyles: Record<string, { dimlfac: number; dimpost: string }>;
        dimensions: { style: string; override: Record<string, unknown> }[];
      };
      expect(ez.audit).toBe(0);
      const pick = (s: { dimlfac: number; dimpost: string }) => [s.dimlfac, s.dimpost];
      expect([pick(ez.dimstyles.Standard!), pick(ez.dimstyles.Cm!), pick(ez.dimstyles.M!)]).toEqual([[1, ""], [0.1, ""], [0.001, " m"]]);
      expect(ez.dimensions).toEqual([
        { style: "Standard", override: {} },
        { style: "Cm", override: {} },
        { style: "Standard", override: { dimlfac: 0.001 } },
        { style: "Cm", override: { dimlfac: 1 } },
      ]);
    } finally {
      unlinkSync(path);
    }
  });
});

/**
 * ⚠ **The corpus is all inches**: no reference twin is metric. Its
 * feet-and-inches styles' `DIMLFAC` -12 (negative: a factor for layout
 * viewports only) is in an INCH drawing and stays lost through both doors.
 */
itPrivate(
  "⚠ the corpus's DIMLFAC -12, in inch drawings, is still reported lost through the DWG and the DXF alike",
  [corpusPath("basement.dwg"), corpusPath("basement_v1.dxf")],
  () => {
    const a = importDwg(new Uint8Array(readFileSync(corpusPath("basement.dwg"))), nextId)!;
    const b = importDxf(readFileSync(corpusPath("basement_v1.dxf"), "latin1") as string, nextId);
    expect(a.dimStyles).toEqual(b.dimStyles);
    expect(b.dimStyleLosses.get("DIMLFAC")).toBeGreaterThan(0);
    expect(a.dimStyleLosses.get("DIMLFAC")).toBe(b.dimStyleLosses.get("DIMLFAC"));
    for (const s of b.dimStyles) expect([s.name, s.metricUnit]).toEqual([s.name, null]);
  },
  120_000,
);
