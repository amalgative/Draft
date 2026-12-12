import { describe, expect, it } from "vitest";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { t } from "../../i18n/t";
import { unitName, type BaseUnit } from "../units/units";

/**
 * ⛔⛔ **`$INSUNITS` WAS THE LITERAL `0`, AND `0` MEANS UNITLESS.**
 *
 * Every DXF Draft has ever written declared no drawing unit. A drawing authored
 * in millimetres left as a file that says nothing about millimetres, so a
 * recipient inserting it as a block gets it at whatever scale their own drawing
 * assumes — and the drafter was never told.
 *
 * ## ⚠⚠ Why nothing caught it
 *
 * **Draft's own importer maps `0` back to `unitless`** (`dxfImport.ts`'s
 * `insUnits`), so the round trip agreed with itself perfectly: the writer never
 * emitted the field and the reader had nothing to disagree with. That is
 * `a-round-trip-compared-to-itself` exactly, and it is why every assertion below
 * reads the HEADER Draft wrote rather than what Draft reads back.
 *
 * ## The oracle
 *
 * The six codes were checked against **ezdxf 1.4.4** — `ezdxf.units` gives
 * `IN 1`, `FT 2`, `MM 4`, `CM 5`, `M 6`, and `ezdxf.new("R12")` prints
 * *"Drawing units ($INSUNITS) are not exported for DXF R12"*, which is the
 * independent half of the version gate asserted below. Nothing in this
 * repository computed the table; `insUnits` on the import side is Draft's own
 * reading and would have been Draft agreeing with itself a second time.
 */

/** DXF as the stream of (code, value) pairs it is. */
function pairs(text: string): { code: number; value: string }[] {
  const lines = text.split(/\r\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  const out: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    out.push({ code: Number(lines[i]), value: lines[i + 1] });
  }
  return out;
}

/**
 * The value of one `$`-named HEADER variable, or `undefined` when the file
 * carries none.
 *
 * ⚠ Read as the pair FOLLOWING the `9`, never as "the first code 70 in the
 * header" — `dxfImport.ts` records that shortcut reading two real files
 * correctly by coincidence and a third one wrongly.
 */
function headerVar(text: string, name: string): number | undefined {
  const all = pairs(text);
  for (let i = 0; i + 1 < all.length; i++) {
    if (all[i].code !== 9 || all[i].value.trim().toUpperCase() !== name) continue;
    return Number(all[i + 1].value);
  }
  return undefined;
}

const drawn = (): Drawing => {
  const d = new Drawing("d1", "D");
  d.add(makeLine("a", pt(0, 0), pt(10, 0), d.activeLayer));
  return d;
};

/** ezdxf 1.4.4's `ezdxf.units`, which is where this table comes from. */
const EZDXF: Record<BaseUnit, number> = {
  unitless: 0,
  inches: 1,
  feet: 2,
  millimeters: 4,
  centimeters: 5,
  meters: 6,
};

describe("⛔ the drawing's unit reaches the file", () => {
  for (const unit of Object.keys(EZDXF) as BaseUnit[]) {
    it(`⚠ ${unit} is written as $INSUNITS ${EZDXF[unit]}`, () => {
      expect(headerVar(exportDxf(drawn(), "R2000", unit).text, "$INSUNITS")).toBe(EZDXF[unit]);
    });
  }

  /**
   * ⚠⚠ **The half that pins the DEFECT rather than the fix.** Every case above
   * passes on a writer that hardcodes the drafter's own unit, and every one but
   * `unitless` passes on a writer that hardcoded `4`. What cannot survive either
   * is the codes being DISTINCT and in the right order, asserted as a set.
   */
  it("⛔⛔ six units give six different codes, not one constant", () => {
    const codes = (Object.keys(EZDXF) as BaseUnit[]).map(
      (u) => headerVar(exportDxf(drawn(), "R2000", u).text, "$INSUNITS"),
    );
    expect(new Set(codes).size, `the writer answered ${codes.join(", ")}`).toBe(6);
  });

  /**
   * ⚠ The default, and it is the one a caller gets by forgetting. It must be
   * the HONEST code rather than a guess at the drafter's unit — a `Drawing` does
   * not carry one, so `unitless` is what a bare fixture truthfully is.
   */
  it("a caller that names no unit gets unitless, and is TOLD", () => {
    const out = exportDxf(drawn(), "R2000");
    expect(headerVar(out.text, "$INSUNITS")).toBe(0);
    expect(out.report.degraded).toContain(t("dxfExport.degraded.unitless"));
  });

  /**
   * ⚠⚠ R12 has no `$INSUNITS` at all — it arrived with R13 — so writing one
   * would be a lie about the version, exactly as group 370 would be. ezdxf says
   * the same thing in its own words when asked to write R12.
   */
  it("⚠ R12 carries no $INSUNITS whatever the unit", () => {
    expect(headerVar(exportDxf(drawn(), "R12", "millimeters").text, "$INSUNITS")).toBeUndefined();
    expect(headerVar(exportDxf(drawn(), "R12", "unitless").text, "$INSUNITS")).toBeUndefined();
  });
});

/**
 * §13.2: a loss is reported where it is observable. There are exactly two here,
 * and the gate on each is that the loss HAPPENED — the lineweight note's rule.
 */
describe("⛔ the unit that did not travel is reported", () => {
  const notes = (version: "R12" | "R2000", unit: BaseUnit) =>
    exportDxf(drawn(), version, unit).report.degraded;

  it("R2000 + a real unit loses nothing and says nothing", () => {
    for (const unit of ["inches", "feet", "millimeters", "centimeters", "meters"] as const) {
      expect(notes("R2000", unit), `${unit} was reported as lost when it was written`).toEqual([]);
    }
  });

  it("⛔ R2000 + no unit writes 0 and SAYS it is unitless", () => {
    expect(notes("R2000", "unitless")).toEqual([t("dxfExport.degraded.unitless")]);
  });

  it("⛔ R12 + a real unit names the unit that did not travel", () => {
    for (const unit of ["inches", "millimeters", "meters"] as const) {
      expect(notes("R12", unit)).toEqual([
        t("dxfExport.degraded.unitsR12", { unit: unitName(unit) }),
      ]);
      // The unit is NAMED, not merely counted: a drafter reading it has to know
      // which fact about their drawing did not leave.
      expect(notes("R12", unit)[0]).toContain(unitName(unit));
    }
  });

  /**
   * ⚠⚠ **The gate, and the arm that would make this a warning on every R12
   * export.** A drawing that declares no unit loses none, and R12 has no field
   * to lose it from — so there is nothing to say, and saying it anyway is how a
   * report a drafter reads becomes one they skip.
   */
  it("⚠ R12 + no unit says NOTHING — there was nothing to lose", () => {
    expect(notes("R12", "unitless")).toEqual([]);
  });

  /** Neither note is ever both, which a single reason-parameter key invites. */
  it("the two notes are never reported together", () => {
    for (const version of ["R12", "R2000"] as const) {
      for (const unit of Object.keys(EZDXF) as BaseUnit[]) {
        expect(notes(version, unit).length).toBeLessThanOrEqual(1);
      }
    }
  });
});
