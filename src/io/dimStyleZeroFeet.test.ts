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
import { dimNumberFormatFor } from "./dwgExportDimensions";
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
 * ⛔⛔ **A DIMENSION STYLE'S ZERO FEET THROUGH DXF AND DWG** (fix/105).
 *
 * `DIMZIN`'s low two bits: 1 shows zero feet and zero inches (Draft's default,
 * `0'-6"`), 3 suppresses zero feet (`6"`) — every feet-and-inches style in
 * the corpus. Draft writes 3 for `showZeroFeet: false`, per style and in
 * `DSTYLE`, and reads 3 back as it — where until fix/105 the corpus's styles
 * all reported `DIMZIN` lost.
 *
 * ⚠ Zero INCHES (`DIMZIN` 0 and 2 suppress them) is not held: the corpus uses
 * neither, and they stay `DIMZIN` lost.
 */
type Dim = DimensionEntityFields & Entity;
const ARCH: UnitSettings = { ...DEFAULT_UNITS, lengthType: "architectural" };
const ENG: UnitSettings = { ...DEFAULT_UNITS, lengthType: "engineering", decimalPlaces: 2 };
const [STD] = defaultDimStyles() as [DimStyle];

function drawing() {
  const d = createDrawing();
  d.setDimStyles([...d.dimStyles(), { ...STD, id: "nz", name: "NoZero", showZeroFeet: false }]);
  let k = 0;
  const add = (styleId: string, overrides?: DimOverrides) => {
    const f = makeDimensionFields("aligned", { x: 0, y: k * 10 }, { x: 6, y: k * 10 }, { x: 3, y: k * 10 + 3 }, { styleId });
    d.add({ id: `d${k++}`, layerId: "0", ...DEFAULT_APPEARANCE, ...f, ...(overrides ? { overrides } : {}), measurement: measureDimension(f) } as Entity);
  };
  add("Standard");
  add("nz");
  add("Standard", { showZeroFeet: false });
  add("nz", { showZeroFeet: true });
  return d;
}

const DRAWING = drawing();
const OVERRIDES = [...DRAWING.modelSpace().ordered()].map((e) => (e as Dim).overrides ?? null);
let n = 0;
const nextId = () => `z${++n}`;
const dims = (entities: readonly Entity[]) => entities.filter((e) => e.type === "dimension") as Dim[];
const zero = (styles: readonly DimStyle[]) => Object.fromEntries(styles.map((s) => [s.name, s.showZeroFeet]));
const WANT = { Standard: true, NoZero: false };
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔ the number format", () => {
  it("⛔ zero feet off is DIMZIN 3 in a feet-and-inches drawing; on (and absent) is 1, as always", () => {
    expect(dimNumberFormatFor(4, 0, "feet-and-inches", false).DIMZIN).toBe(3);
    expect(dimNumberFormatFor(3, 0, "feet-and-inches", false).DIMZIN).toBe(3);
    expect(dimNumberFormatFor(4, 0, "feet-and-inches", true).DIMZIN).toBe(1);
    expect(dimNumberFormatFor(4, 0).DIMZIN).toBe(1);
    // ⚠ Nothing else moves: inches only and drawings with no feet.
    expect(dimNumberFormatFor(4, 0, "inches", false)).toEqual(dimNumberFormatFor(4, 0, "inches"));
    expect(dimNumberFormatFor(2, 0, undefined, false)).toEqual(dimNumberFormatFor(2, 0));
  });
});

describe("⛔ the reader", () => {
  const FEET = { DIMLUNIT: 4, DIMFRAC: 2, DIMATFIT: 1, DIMTOFL: 1 };
  const read = (vars: Record<string, number | string>, LUNITS = 4) => dimStyleFromAcad("x", "x", vars, { LUNITS });

  it("⛔ the corpus's DIMZIN 3: zero feet off, and nothing lost", () => {
    const r = read({ ...FEET, DIMZIN: 3 });
    expect([r.style.showZeroFeet, [...r.lost]]).toEqual([false, []]);
    expect(read({ ...FEET, DIMLUNIT: 3, DIMFRAC: 0, DIMZIN: 3 }, 3).style.showZeroFeet).toBe(false);
  });

  it("⚠ DIMZIN 1 is on; 0 and 2 hold their FEET half and keep DIMZIN lost — zero inches is not held", () => {
    expect([read({ ...FEET, DIMZIN: 1 }).style.showZeroFeet, [...read({ ...FEET, DIMZIN: 1 }).lost]]).toEqual([true, []]);
    expect([read({ ...FEET, DIMZIN: 0 }).style.showZeroFeet, read({ ...FEET, DIMZIN: 0 }).lost.has("DIMZIN")]).toEqual([false, true]);
    expect([read({ ...FEET, DIMZIN: 2 }).style.showZeroFeet, read({ ...FEET, DIMZIN: 2 }).lost.has("DIMZIN")]).toEqual([true, true]);
  });

  it("⚠ a DECIMAL style's DIMZIN is not zero feet — the corpus's untouched Standard keeps the default", () => {
    const r = read({ DIMLUNIT: 2, DIMZIN: 0, DIMATFIT: 1, DIMTOFL: 1 });
    expect(r.style.showZeroFeet).toBe(true);
    expect(read({ ...FEET, DIMZIN: 3 }, 2).style.showZeroFeet, "a decimal drawing").toBe(true);
  });

  it("⛔ a dimension's own DSTYLE DIMZIN 3 is one override", () => {
    const r = dimOverridesFromAcad({ ...FEET, DIMZIN: 1 }, { DIMZIN: 3 }, { LUNITS: 4 });
    expect([r.overrides, [...r.lost]]).toEqual([{ showZeroFeet: false }, []]);
  });
});

describe("⛔⛔ round trips: every style's toggle and every override come back, nothing lost", () => {
  for (const [name, units] of [["architectural", ARCH], ["engineering", ENG]] as const) {
    it(`⛔ DXF R2000, ${name}`, () => {
      const back = importDxf(exportDxf(DRAWING, "R2000", "inches", units).text, nextId);
      expect(zero(back.dimStyles)).toEqual(WANT);
      expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
      expect([...back.dimStyleLosses]).toEqual([]);
    });
    it(`⛔ DWG AC1032, ${name}`, () => {
      const back = importDwg(exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 30)), units }).bytes!, nextId)!;
      expect(zero(back.dimStyles)).toEqual(WANT);
      expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
      expect([...back.dimStyleLosses]).toEqual([]);
    });
  }

  it("⛔ ezdxf: NoZero is DIMZIN 3, Standard 1, and each DSTYLE says the change", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-dimstyle-zerofeet-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(DRAWING, "R2000", "inches", ARCH).text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as {
        audit: number;
        dimstyles: Record<string, { dimzin: number; dimlunit: number }>;
        dimensions: { style: string; override: Record<string, unknown> }[];
      };
      expect(ez.audit).toBe(0);
      expect([ez.dimstyles.Standard!.dimzin, ez.dimstyles.NoZero!.dimzin, ez.dimstyles.NoZero!.dimlunit]).toEqual([1, 3, 4]);
      expect(ez.dimensions).toEqual([
        { style: "Standard", override: {} },
        { style: "NoZero", override: {} },
        { style: "Standard", override: { dimzin: 3 } },
        { style: "NoZero", override: { dimzin: 1 } },
      ]);
    } finally {
      unlinkSync(path);
    }
  });
});

/**
 * ⛔ **The reference application's own files**: every feet-and-inches style in
 * the corpus is `DIMZIN` 3 — through both doors they now read with zero feet
 * off, and the inch and decimal styles keep the default.
 */
const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

itPrivate(
  "⛔ the corpus's feet-and-inches styles read with zero feet off, through the DWG and the DXF alike",
  TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)]),
  () => {
    for (const [dwgName, dxfName] of TWINS) {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      expect(a.dimStyles, dwgName).toEqual(b.dimStyles);
      const feet = b.dimStyles.filter((s) => / Dim( 11x17)?$/.test(s.name));
      expect(feet.length, dxfName).toBeGreaterThan(0);
      for (const s of feet) expect([s.name, s.footInchForm, s.showZeroFeet]).toEqual([s.name, "feet-and-inches", false]);
      for (const s of b.dimStyles.filter((x) => !/ Dim( 11x17)?$/.test(x.name))) expect([s.name, s.showZeroFeet]).toEqual([s.name, true]);
    }
  },
  120_000,
);
