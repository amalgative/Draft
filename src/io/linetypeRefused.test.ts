import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf, undefinedLinetypesUsed } from "./dxfImport";
import { t, tPlural } from "../i18n/t";
import { BY_LAYER, BY_BLOCK, type EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **§7.2 — A DRAWING'S OWN LINETYPES DRAW SOLID, AND NOW THE DRAFTER IS
 * TOLD.** The drawing behaves as it did; the change is the refusal being
 * reachable.
 *
 * ⚠⚠ **Option B — import the dashes, drop the label — was refused on
 * 2026-09-10 and this file is part of the record.** All five drawing-local
 * linetypes in `6200-004 GUEST ROOM` are COMPLEX, writing `GAS`, `FO`, `E`,
 * `8"S`, `6"W` along themselves. Importing `GAS_LINE`'s `[0.5, -0.2, -0.25]`
 * without its label draws a gas line and a sewer line identically and labels
 * neither — **plausible output rather than obviously wrong output**, which
 * screenshots fine and reads as the feature working.
 *
 * ⚠ The honest payoff of the rejected full table, recorded so it is not
 * re-proposed on an inflated number: **one linetype in the corpus** —
 * `basement_v1.dxf`'s `ACAD_ISO07W100`.
 */

const CORPUS = corpusPath();

/**
 * ⚠⚠ **THE SYNTHETIC HALF, which does NOT skip** — it covers the shared rule
 * both importers reach through, so the logic never drops out of a corpus-less
 * run.
 */
describe("⛔ undefinedLinetypesUsed — the rule both readers share", () => {
  it("⛔⛔ INHERITANCE is not a linetype", () => {
    // ⚠ Counting these would report every entity in every drawing as naming
    // something Draft lacks.
    expect(undefinedLinetypesUsed([], [{ linetype: BY_LAYER }, { linetype: BY_BLOCK }])).toEqual([]);
  });

  it("⚠ a name Draft HAS is not reported", () => {
    expect(undefinedLinetypesUsed([{ linetype: "Hidden2" }], [{ linetype: "Continuous" }])).toEqual([]);
  });

  it("⛔ an xref-qualified name resolves to its base and is not reported", () => {
    // ⚠ `linetypeByName` falls back past the bar; 246 of one drawing's layers
    // are qualified, and reporting them would drown the real ones.
    expect(undefinedLinetypesUsed([{ linetype: "X-4000-001 MASONRY|HIDDEN2" }], [])).toEqual([]);
  });

  it("⛔⛔ a genuinely unknown name IS reported, once, however it is spelled", () => {
    expect(
      undefinedLinetypesUsed([{ linetype: "GAS_LINE" }, { linetype: "gas_line" }], [{ linetype: "GAS_LINE" }]),
    ).toEqual(["gas_line"]);
  });

  /**
   * ⛔⛔ **MODEL SPACE IS NOT THE DRAWING, and a mutant proved this arm was
   * unexercised.** Deleting the `blocks`/`layouts` traversal from the counter
   * changed nothing against the corpus — all five of its drawing-local
   * linetypes are named by LAYERS, which are a drawing-wide table, so the
   * entity arms never fired.
   *
   * ⚠ A hand-written file is the only way to reach it: the entity naming
   * `GAS_LINE` here is inside a BLOCK, never in model space, and a counter that
   * only walks `entities` reports 0.
   */
  it("⛔⛔ an unknown linetype on an entity INSIDE A BLOCK is counted", () => {
    const dxf = [
      "0", "SECTION", "2", "BLOCKS",
      "0", "BLOCK", "8", "0", "2", "B1", "70", "0", "10", "0", "20", "0", "30", "0",
      "0", "LINE", "8", "0", "6", "GAS_LINE",
      "10", "0", "20", "0", "30", "0", "11", "1", "21", "1", "31", "0",
      "0", "ENDBLK", "8", "0",
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
      "0", "INSERT", "8", "0", "2", "B1", "10", "0", "20", "0", "30", "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    let k = 0;
    const r = importDxf(dxf, () => `bk${++k}` as EntityId) as unknown as {
      linetypeUndefined: number;
      linetypeComplex: number;
    };
    // ⚠ SIMPLE, not complex: this file defines no LTYPE record for the name, and
    // claiming "contains text" about a record nobody saw would be inventing.
    expect({ u: r.linetypeUndefined, c: r.linetypeComplex }).toEqual({ u: 1, c: 0 });
  });

  /**
   * ⚠⚠ **THE STRING, in the app's own renderer rather than as a source
   * literal.** `8"S` is an inch mark inside a double-quoted catalogue entry;
   * asserting the source would prove nothing about what a drafter reads.
   */
  it("⛔ the complex-linetype sentence renders its inch mark and its promise", () => {
    const one = tPlural("fileImport.echo.linetypeComplex", 1);
    expect(one).toContain('8"S');
    expect(one, "the deliberate-withholding clause is what stops Option B").toContain("withheld deliberately");
    expect(one).toContain("1");
    const many = tPlural("fileImport.echo.linetypeComplex", 4);
    expect(many).toContain("4");
    // ⚠ The two forms must actually differ, or the plural is decorative.
    expect(many).not.toBe(one.replace("1", "4"));
  });

  it("⚠ the undefined-linetype sentence puts the DRAWING in the subject", () => {
    const s = tPlural("fileImport.echo.linetypeUndefined", 2);
    expect(s.startsWith("This drawing defines")).toBe(true);
    expect(s, "a drafter must be told the lines are all there").toContain("every line is there");
    void t;
  });
});

withPrivate([CORPUS]).describe("⛔⛔ what the corpus actually names", { timeout: 240_000 }, () => {
  let n = 0;
  /**
   * ⚠⚠ **THE COUNTS ARE NAMED, not asserted non-zero.** A reader that stopped
   * resolving linetypes would make these numbers go UP and look like more
   * honesty; a reader that stopped reading layers would make them go to zero
   * and look like a clean drawing. Both fail here saying which.
   */
  const CASES = [
    { dxf: "basement_v1.dxf", dwg: "basement.dwg", undefinedDxf: 1, complexDxf: 0, undefinedDwg: 1 },
    { dxf: realName("6200-004 GUEST ROOM.dxf"), dwg: realName("6200-004 GUEST ROOM.dwg"), undefinedDxf: 0, complexDxf: 5, undefinedDwg: 5 },
    { dxf: "Amalagtive_template.dxf", dwg: "Amalagtive_template.dwt", undefinedDxf: 0, complexDxf: 0, undefinedDwg: 0 },
  ];

  for (const C of CASES) {
    withPrivate([CORPUS + C.dxf, CORPUS + C.dwg]).describe(C.dxf, () => {
      it("⛔ the DXF splits them: simple, and text-bearing", () => {
        const r = importDxf(readFileSync(CORPUS + C.dxf, "utf8") as string, () => `x${++n}` as EntityId) as unknown as {
          linetypeUndefined: number;
          linetypeComplex: number;
        };
        expect({ undefined: r.linetypeUndefined, complex: r.linetypeComplex }).toEqual({
          undefined: C.undefinedDxf,
          complex: C.complexDxf,
        });
      });

      /**
       * ⛔⛔ **THE DWG REPORTS THE SAME TOTAL AND CANNOT SPLIT IT**, and that is
       * this READER rather than the format: §20.4.56 carries the element types
       * and the table walk reads only the LTYPE record's name. **Asserted as an
       * equality against the DXF twin's total** so that the day the DWG side
       * learns to split, this case fails and asks to be rewritten.
       */
      it("⛔⛔ the DWG twin names the same number, unsplit", () => {
        const d = importDwg(readFileSync(CORPUS + C.dwg) as Uint8Array, () => `d${++n}` as EntityId) as unknown as {
          linetypeUndefined: number;
        };
        expect(d.linetypeUndefined).toBe(C.undefinedDwg);
        expect(d.linetypeUndefined, "the two formats disagree about the same drawing").toBe(
          C.undefinedDxf + C.complexDxf,
        );
      });
    });
  }

  /**
   * ⛔⛔ **THE CONTROL FOR THE WHOLE FILE.** Two of the three drawings report
   * zero, and a counter wired to a constant `0` would pass both of them. This
   * fails unless some drawing in the corpus actually exercises each branch.
   */
  it("⚠⚠ the corpus exercises BOTH branches, or these cases prove nothing", () => {
    expect(CASES.some((c) => c.undefinedDxf > 0), "no drawing names a simple undefined linetype").toBe(true);
    expect(CASES.some((c) => c.complexDxf > 0), "no drawing names a text-bearing linetype").toBe(true);
  });
});
