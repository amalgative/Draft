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
import { dimNumberFormatFor, dwgDimStyleValues } from "./dwgExportDimensions";
import { dimOverridesFromAcad, dimStyleFromAcad } from "./dimStyleImport";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles, type DimOverrides, type DimStyle } from "../engine/scene/dimStyle";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { DEFAULT_UNITS, type UnitSettings } from "../engine/units/units";
import { corpusPath, itPrivate } from "../testing/privateFixtures";
import { deserialize, serialize } from "./amdr";

/**
 * ⛔⛔ **A DIMENSION STYLE'S "INCHES ONLY" THROUGH DXF AND DWG** (fix/098).
 *
 * The reference application says inches-only as fractional units (`DIMLUNIT`
 * 5) with the inch mark in the post (`DIMPOST` `"`) — the corpus's own
 * "Dim Inches" styles, under `$LUNITS` 4, are exactly that. So:
 *
 * - the WRITERS write an inches-only style that way (decimal, 2, in an
 *   engineering drawing), and a dimension's own choice as `DSTYLE`;
 * - the READERS take it back as `footInchForm: "inches"` — where until
 *   fix/098 every such style was read as feet and inches and reported
 *   `DIMLUNIT` lost;
 * - a style that is feet and inches writes what it always wrote
 *   (`dimNumberFormatFor`'s rule, unchanged for it).
 *
 * ## The oracles
 *
 * 1. **ezdxf** reads each DIMSTYLE's `DIMLUNIT`, `DIMFRAC`, `DIMZIN`,
 *    `DIMPOST` and each dimension's `DSTYLE` (`tools/ezdxfDimStyleRead.py`).
 * 2. **The reference application's own files** — the corpus's inch styles,
 *    read through both doors.
 */

type Dim = DimensionEntityFields & Entity;
const ARCH: UnitSettings = { ...DEFAULT_UNITS, lengthType: "architectural" };
const ENG: UnitSettings = { ...DEFAULT_UNITS, lengthType: "engineering", decimalPlaces: 2 };
const [STD] = defaultDimStyles() as [DimStyle];

function drawing() {
  const d = createDrawing();
  d.setDimStyles([
    ...d.dimStyles(),
    { ...STD, id: "inches", name: "Inches", footInchForm: "inches" },
    // ⚠ With a prefix AND a suffix of its own, which the inch mark must sit between.
    { ...STD, id: "typ", name: "InchesTyp", footInchForm: "inches", prefix: "R", suffix: " TYP" },
  ]);
  let k = 0;
  const add = (styleId: string, overrides?: DimOverrides) => {
    const f = makeDimensionFields("aligned", { x: 0, y: k * 10 }, { x: 66.5, y: k * 10 }, { x: 33, y: k * 10 + 3 }, { styleId });
    d.add({ id: `d${k++}`, layerId: "0", ...DEFAULT_APPEARANCE, ...f, ...(overrides ? { overrides } : {}), measurement: measureDimension(f) } as Entity);
  };
  add("Standard");
  add("inches");
  add("Standard", { footInchForm: "inches" });
  add("inches", { footInchForm: "feet-and-inches" });
  return d;
}

const DRAWING = drawing();
const OVERRIDES = [...DRAWING.modelSpace().ordered()].map((e) => (e as Dim).overrides ?? null);
let n = 0;
const nextId = () => `i${++n}`;
const dims = (entities: readonly Entity[]) => entities.filter((e) => e.type === "dimension") as Dim[];
const forms = (styles: readonly DimStyle[]) => Object.fromEntries(styles.map((s) => [s.name, [s.footInchForm, s.prefix, s.suffix]]));
const WANT = {
  Standard: ["feet-and-inches", "", ""],
  Inches: ["inches", "", ""],
  InchesTyp: ["inches", "R", " TYP"],
};
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔ the number format, per style", () => {
  it("⛔ inches only: fractional in an architectural drawing, decimal in an engineering one", () => {
    expect(dimNumberFormatFor(4, 0, "inches")).toEqual({ DIMLUNIT: 5, DIMZIN: 0, DIMFRAC: 2, DIMAUNIT: 0 });
    expect(dimNumberFormatFor(3, 0, "inches")).toEqual({ DIMLUNIT: 2, DIMZIN: 0, DIMFRAC: 0, DIMAUNIT: 0 });
  });

  it("⚠ feet and inches — and inches only in a drawing with no feet — write what they always wrote", () => {
    for (const lunits of [1, 2, 3, 4, 5]) {
      expect(dimNumberFormatFor(lunits, 0, "feet-and-inches"), `${lunits}`).toEqual(dimNumberFormatFor(lunits, 0));
    }
    for (const lunits of [1, 2, 5]) expect(dimNumberFormatFor(lunits, 0, "inches"), `${lunits}`).toEqual(dimNumberFormatFor(lunits, 0));
  });

  it("⛔ the inch mark is the post's, before the drafter's own suffix — and only where it prints", () => {
    const post = (style: DimStyle, units: UnitSettings) => dwgDimStyleValues(style, units).post;
    expect(post({ ...STD, footInchForm: "inches" }, ARCH)).toBe(`"`);
    expect(post({ ...STD, footInchForm: "inches", prefix: "R", suffix: " TYP" }, ARCH)).toBe(`R<>" TYP`);
    expect(post({ ...STD, footInchForm: "inches" }, ENG)).toBe(`"`);
    expect(post({ ...STD, footInchForm: "inches" }, DEFAULT_UNITS)).toBe("");
    expect(post(STD, ARCH)).toBe("");
  });
});

describe("⛔ the reader: the reference application's inch style is Draft's inches only", () => {
  // The corpus's own inch styles, variable for variable.
  const CORPUS = { DIMLUNIT: 5, DIMFRAC: 2, DIMZIN: 3, DIMPOST: '"', DIMATFIT: 1, DIMTOFL: 1 };
  const read = (vars: Record<string, number | string>, LUNITS: number) => dimStyleFromAcad("x", "x", vars, { LUNITS });

  it("⛔ DIMLUNIT 5 under an architectural drawing: inches only, the mark taken back, nothing of the number format lost", () => {
    const r = read(CORPUS, 4);
    expect([r.style.footInchForm, r.style.suffix]).toEqual(["inches", ""]);
    expect([...r.lost]).toEqual([]);
  });

  it("⚠ with no inch mark it still reads inches only — and says Draft prints the mark the file did not", () => {
    const r = read({ ...CORPUS, DIMPOST: "" }, 4);
    expect(r.style.footInchForm).toBe("inches");
    expect([...r.lost]).toEqual(["DIMPOST"]);
  });

  it("⚠ engineering: decimal inches are held; fractional ones are inches only with their fractions lost", () => {
    expect(read({ ...CORPUS, DIMLUNIT: 2, DIMZIN: 0 }, 3).style.footInchForm).toBe("inches");
    expect([...read({ ...CORPUS, DIMLUNIT: 2, DIMZIN: 0 }, 3).lost]).toEqual([]);
    // Draft prints an engineering drawing's inches as decimals: the fraction format is the loss.
    const fractional = read({ ...CORPUS, DIMZIN: 0 }, 3);
    expect([fractional.style.footInchForm, [...fractional.lost]]).toEqual(["inches", ["DIMLUNIT", "DIMFRAC"]]);
  });

  it("⚠ unchanged: a decimal style under architectural is feet and inches, DIMLUNIT lost, its post its own", () => {
    const r = read({ DIMLUNIT: 2, DIMPOST: '"', DIMATFIT: 1, DIMTOFL: 1 }, 4);
    expect([r.style.footInchForm, r.style.suffix, r.lost.has("DIMLUNIT")]).toEqual(["feet-and-inches", '"', true]);
  });

  it("⚠ unchanged: a fractional style in a DECIMAL drawing is not inches only — the drawing has no feet", () => {
    const r = read(CORPUS, 2);
    expect([r.style.footInchForm, r.style.suffix, r.lost.has("DIMLUNIT")]).toEqual(["feet-and-inches", '"', true]);
  });

  it("⛔ a dimension's own DSTYLE: inches only over a feet-and-inches style is one override", () => {
    const base = { DIMLUNIT: 4, DIMZIN: 1, DIMFRAC: 2, DIMATFIT: 1, DIMTOFL: 1 };
    const r = dimOverridesFromAcad(base, { DIMLUNIT: 5, DIMZIN: 0, DIMPOST: '"' }, { LUNITS: 4 });
    expect([r.overrides, [...r.lost]]).toEqual([{ footInchForm: "inches" }, []]);
  });
});

describe("⛔⛔ the DXF writer (R2000), architectural", () => {
  const text = exportDxf(DRAWING, "R2000", "inches", ARCH).text;

  it("⛔ every style's choice and affixes come back, every dimension's override comes back, and nothing is lost", () => {
    const back = importDxf(text, nextId);
    expect(forms(back.dimStyles)).toEqual(WANT);
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
    expect([...back.dimStyleLosses]).toEqual([]);
  });

  it("⛔ ezdxf: the inch styles are DIMLUNIT 5 with the mark in DIMPOST; Standard is what it always was; each DSTYLE says the change", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-dimstyle-inches-${Date.now()}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as {
        audit: number;
        dimstyles: Record<string, { dimlunit: number; dimfrac: number; dimzin: number; dimpost: string }>;
        dimensions: { style: string; override: Record<string, unknown> }[];
      };
      expect(ez.audit).toBe(0);
      const pick = (s: (typeof ez.dimstyles)[string]) => [s.dimlunit, s.dimfrac, s.dimzin, s.dimpost];
      expect(pick(ez.dimstyles.Standard!)).toEqual([4, 2, 1, ""]);
      expect(pick(ez.dimstyles.Inches!)).toEqual([5, 2, 0, '"']);
      expect(pick(ez.dimstyles.InchesTyp!)).toEqual([5, 2, 0, 'R<>" TYP']);
      expect(ez.dimensions).toEqual([
        { style: "Standard", override: {} },
        { style: "Inches", override: {} },
        { style: "Standard", override: { dimlunit: 5, dimzin: 0, dimpost: '"' } },
        { style: "Inches", override: { dimlunit: 4, dimzin: 1, dimpost: "" } },
      ]);
    } finally {
      unlinkSync(path);
    }
  });
});

describe("⛔⛔ the DWG writer (AC1032)", () => {
  for (const [name, units] of [["architectural", ARCH], ["engineering", ENG]] as const) {
    it(`⛔ ${name}: every style's choice and every override comes back, nothing lost`, () => {
      const bytes = exportDwg(DRAWING, { now: new Date(Date.UTC(2026, 9, 30)), units }).bytes!;
      const back = importDwg(bytes, nextId)!;
      expect(forms(back.dimStyles)).toEqual(WANT);
      expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
      expect([...back.dimStyleLosses]).toEqual([]);
    });
  }
});

describe("⛔ the DXF writer, engineering", () => {
  it("⛔ decimal inches round-trip with nothing lost", () => {
    const back = importDxf(exportDxf(DRAWING, "R2000", "inches", ENG).text, nextId);
    expect(forms(back.dimStyles)).toEqual(WANT);
    expect(dims(back.entities).map((d) => d.overrides ?? null)).toEqual(OVERRIDES);
    expect([...back.dimStyleLosses]).toEqual([]);
  });
});

/** ⛔ SAVE and OPEN keep it — the style's and a dimension's own. */
describe("⛔ an .amdr keeps the choice, and an old file loads as feet and inches", () => {
  const furnished = () => {
    const d = createDrawing();
    d.setDimStyles([...d.dimStyles(), { ...STD, id: "in", name: "Inches", footInchForm: "inches" }]);
    const f = makeDimensionFields("linear", { x: 0, y: 0 }, { x: 66.5, y: 0 }, { x: 30, y: 5 }, { axis: "horizontal", overrides: { footInchForm: "inches" } });
    d.add({ id: "dm1", layerId: d.activeLayer, ...DEFAULT_APPEARANCE, ...f, measurement: 66.5 } as Entity);
    return d;
  };

  it("⛔ through the real format: both styles' choices and the override come back", () => {
    const dto = JSON.parse(JSON.stringify(serialize(furnished(), ARCH)));
    const { drawing, units } = deserialize(dto, "d2");
    expect(units.lengthType).toBe("architectural");
    expect(drawing.dimStyles().map((s) => [s.id, s.footInchForm])).toEqual([["Standard", "feet-and-inches"], ["in", "inches"]]);
    expect((drawing.get("dm1") as Entity & { overrides?: DimOverrides }).overrides).toEqual({ footInchForm: "inches" });
  });

  it("⚠ a style row written before fix/098 — no field — loads as feet and inches", () => {
    const dto = JSON.parse(JSON.stringify(serialize(furnished(), ARCH)));
    for (const row of dto.dimStyles) delete row.footInchForm;
    const { drawing } = deserialize(dto, "d2");
    expect(drawing.dimStyles().map((s) => s.footInchForm)).toEqual(["feet-and-inches", "feet-and-inches"]);
  });
});

/**
 * ⛔ **The reference application's own files.** Every architectural drawing in
 * the corpus carries inch styles (`DIMLUNIT` 5, `DIMPOST` `"`) beside its
 * feet-and-inches ones; through both doors they now read as inches only.
 */
const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

itPrivate(
  "⛔ the corpus's inch styles read as inches only, through the DWG and the DXF alike",
  TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)]),
  () => {
    for (const [dwgName, dxfName] of TWINS) {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      expect(a.dimStyles, dwgName).toEqual(b.dimStyles);
      const inches = b.dimStyles.filter((s) => s.footInchForm === "inches").map((s) => s.name);
      const named = b.dimStyles.filter((s) => / Inches( |$)/.test(s.name)).map((s) => s.name);
      expect(inches.length, dxfName).toBeGreaterThan(0);
      expect(inches, dxfName).toEqual(named);
      // ⚠ The mark is Draft's to print, not a suffix that would print it twice.
      for (const s of b.dimStyles.filter((x) => x.footInchForm === "inches")) expect(s.suffix, s.name).toBe("");
    }
  },
  120_000,
);
