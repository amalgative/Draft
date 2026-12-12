import { describe, expect, test } from "vitest";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { STANDARD_LINETYPES, linetypeByName, patternLength } from "../scene/linetype";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ **EVERY DASHED LINE DRAFT EXPORTED ARRIVED SOLID, AND THE LTYPE TABLE
 * SAID SO EXPLICITLY.**
 *
 * The writer emitted `73, 0` / `40, 0` for every linetype, under the note
 * *"Pattern elements are not carried: the receiving program substitutes its own
 * definition for a standard name, which is what a drafter wants."*
 *
 * ⚠⚠ **`73, 0` is not an omission — it is a DEFINITION THAT SAYS SOLID.** The
 * record is complete and valid and states zero dash elements, so a reader
 * honouring the file's own table draws it continuous. Nothing dangles for a
 * receiving program to notice.
 *
 * ⚠⚠ **And it applied to every name, not the exotic ones.** Measured with
 * `ezdxf` 1.4.4 over a Draft export at R12 and R2000: `CONTINUOUS`, `HIDDEN`
 * and `GAS_LINE` all returned `dashes=[]`. **The justification was not a rule
 * that outgrew its class — it was never right for any member of it.** Draft has
 * known `HIDDEN`'s pattern for as long as it has had linetypes.
 *
 * ⚠ *The instrument was proved before the negative was believed.* The same
 * ezdxf call pointed at the real `basement_v1.dxf` returns
 * `HIDDEN [0.25, -0.125]`, `CENTER [1.25, -0.25, 0.25, -0.25]` — and those are
 * `STANDARD_LINETYPES`' own values, byte for byte. A reader returning no dashes
 * for everything is exactly what a broken reader returns.
 *
 * ## What this file can and cannot say
 *
 * ⚠ It asserts the GROUPS Draft writes. It cannot open the reference application. The
 * claim that a conforming reader honours the file's table rather than substituting from
 * `acad.lin` is measured against `ezdxf` — one independent implementation — and is
 * REASONED for the reference application. **Writing the true pattern is correct under
 * both outcomes**: if the reference application honours the table this fixes it there
 * too, and if it substitutes, the file is still wrong for every reader that does not.
 */

const LINE_LAYERS = ["Hidden", "Center", "Dot", "Dashed", "Phantom2", "GAS_LINE"] as const;

const drawingWith = (linetypes: readonly string[]): Drawing => {
  const d = new Drawing("d", "D");
  let n = 0;
  for (const lt of linetypes) {
    const id = `L${++n}`;
    d.addLayer({
      id, name: id, color: "#ffffff", lineweight: 0.25, linetype: lt,
      on: true, frozen: false, locked: false, plot: true,
    } as never);
    d.add(makeLine(`e${n}` as never, pt(0, n), pt(10, n), id));
  }
  return d;
};

/** The `49` values and the written `40` of one LTYPE record. */
const recordOf = (text: string, name: string): { dashes: number[]; total: number | null } => {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // ⚠ Found by walking to the `2 <name>` INSIDE the LTYPE table rather than by
  // searching the whole file: `GAS_LINE` also appears as a LAYER's group 6, and
  // a looser scan reads the layer record's neighbours as dashes.
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i] !== "0" || lines[i + 1] !== "LTYPE") continue;
    let name2 = "";
    let total: number | null = null;
    const dashes: number[] = [];
    for (let j = i + 2; j + 1 < lines.length; j += 2) {
      const code = lines[j];
      const value = lines[j + 1]!;
      if (code === "0") break;
      if (code === "2" && !name2) name2 = value;
      if (code === "40" && total === null) total = Number(value);
      if (code === "49") dashes.push(Number(value));
    }
    if (name2.toUpperCase() === name.toUpperCase()) return { dashes, total };
  }
  return { dashes: [], total: null };
};

const dashesOf = (text: string, name: string): number[] => recordOf(text, name).dashes;

describe("⛔⛔ the LTYPE table carries its dashes", () => {
  for (const version of ["R12", "R2000"] as const) {
    describe(version, () => {
      const text = exportDxf(drawingWith(LINE_LAYERS) as never, version).text;

      test("⛔⛔ a standard linetype is written with the pattern Draft holds", () => {
        expect(dashesOf(text, "HIDDEN")).toEqual(linetypeByName("Hidden")!.pattern);
        expect(dashesOf(text, "CENTER")).toEqual(linetypeByName("Center")!.pattern);
        // ⚠ A DOT is a ZERO-length element, and a writer that treats the pattern
        // as truthy numbers drops it — leaving a gap-only linetype.
        expect(dashesOf(text, "DOT")).toEqual([0, -0.25]);
      });

      /**
       * ⛔⛔ **THE CONTROL, and it is the assertion the old writer would have
       * passed.** Every case above compares against a pattern; a writer emitting
       * nothing compares `[]` to `[]` for CONTINUOUS and looks fine. This says
       * the table is not uniformly empty.
       */
      test("⚠⚠ and the table is not uniformly empty, which is how it shipped", () => {
        const all = LINE_LAYERS.map((n) => dashesOf(text, n.toUpperCase()));
        expect(all.filter((p) => p.length > 0).length, "no linetype carries any dash").toBeGreaterThan(3);
      });

      /**
       * ⚠ `40` is the sum of the magnitudes — a total that disagrees with its
       * own elements is the shape a reader trusts over the elements.
       */
      test("⚠ the WRITTEN total agrees with the elements it precedes", () => {
        /**
         * ⚠⚠ **This read the `49`s and summed them, never opening the written
         * `40` — so a mutant setting `40` to zero SURVIVED.** *A property test
         * that computes its expectation from the same groups it is checking has
         * tested its own arithmetic.* The written total is read now, and the
         * elements are the independent side.
         */
        let checked = 0;
        for (const l of STANDARD_LINETYPES) {
          const { dashes, total } = recordOf(text, l.name.toUpperCase());
          if (!dashes.length) continue;
          checked++;
          expect(total, `${l.name} wrote no group 40 at all`).not.toBeNull();
          expect(total!, `${l.name}'s written total disagrees with its own dashes`).toBeCloseTo(
            patternLength(dashes),
            12,
          );
          // ⚠ And against Draft's own constant, so a writer that scaled both
          // halves consistently is still caught.
          expect(total!, `${l.name}'s total is not the pattern Draft holds`).toBeCloseTo(patternLength(l.pattern), 12);
        }
        expect(checked, "no patterned linetype was examined").toBeGreaterThan(3);
      });

      /**
       * ⛔ **A linetype Draft has no definition for still writes an empty
       * pattern, and that is the honest answer rather than the universal one.**
       * `GAS_LINE` is refused on IMPORT so its dashes are never carried without
       * its label; the writer therefore has nothing, and inventing something
       * here would reintroduce exactly what the import refuses.
       */
      test("⛔ a drawing-local name writes no dashes, because Draft has none", () => {
        expect(dashesOf(text, "GAS_LINE")).toEqual([]);
        expect(dashesOf(text, "CONTINUOUS")).toEqual([]);
      });

      /**
       * ⛔⛔ **AND THE RECIPIENT IS TOLD.** The drafter who exports may not be
       * the drafter who imported — a drawing carrying `GAS_LINE` is imported
       * once, saved as `.amdr`, and exported months later by somebody for whom
       * no import echo ever fired.
       *
       * ⚠ The sentence is about the FILE and its reader, not about the screen.
       * *If it would be equally true as an import message it is the wrong
       * sentence*, and the import already has its own.
       */
      test("⛔⛔ a name with no pattern is REPORTED, about whoever opens the file", () => {
        const report = exportDxf(drawingWith(LINE_LAYERS) as never, version).report;
        const note = report.degraded.find((m) => /draw solid for whoever opens/.test(m));
        expect(note, "the file will draw a linetype solid and says nothing").toBeDefined();
        // ⚠ ONE name is unwritable in this fixture — `GAS_LINE`. A message that
        // counted every linetype would also match the regex above.
        expect(note).toContain("1 linetype");
      });

      /**
       * ⛔⛔ **THE CONTROL, and without it a report that always fires passes.**
       * An ordinary drawing — every linetype one Draft holds — must say nothing
       * at all. A warning on every export is one a drafter learns to skip, and
       * then the one that is true goes with it.
       */
      test("⚠⚠ and an ordinary drawing is told nothing about linetypes", () => {
        const ordinary = exportDxf(drawingWith(["Hidden", "Center", "Continuous"]) as never, version).report;
        expect(ordinary.degraded.filter((m) => /linetype/i.test(m))).toEqual([]);
      });

      /**
       * ⚠⚠ **`74` is R13-and-later only.** Omitting it there is a malformed
       * record; writing it at R12 is a group the format does not have. Counted
       * against the dashes rather than merely "present", so a writer emitting
       * one per RECORD instead of one per ELEMENT fails.
       */
      test(`⚠ the element-type group is written ${version === "R12" ? "never" : "once per dash"}`, () => {
        const lines = text.split(/\r?\n/).map((l) => l.trim());
        let c74 = 0;
        let c49 = 0;
        for (let i = 0; i + 1 < lines.length; i += 2) {
          if (lines[i] === "74") c74++;
          if (lines[i] === "49") c49++;
        }
        expect(c49, "no dash was written at all").toBeGreaterThan(3);
        expect(c74).toBe(version === "R12" ? 0 : c49);
      });
    });
  }
});
