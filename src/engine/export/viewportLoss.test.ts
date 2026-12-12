import { describe, expect, it } from "vitest";
import { importDxf } from "../../io/dxfImport";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ **`dxfExport.degraded.viewports` WAS ABOUT TO BE DELETED AS DEAD. IT IS
 * NOT DEAD.**
 *
 * I recorded it twice — in a commit message and in the handoff — as unreachable:
 * *"raised inside `writeEntity`, which model space and block definitions are the
 * only routes to, and viewports can only exist on a layout."* Both halves are
 * true and the conclusion is wrong.
 *
 * ⚠⚠ **A `VIEWPORT` record without group `67` lands in MODEL SPACE.** The
 * importer routes paper-space entities by that flag, and a record that omits it
 * falls to the model-space collection like anything else — so the export walks
 * it, reaches `case "viewport"`, and reports the loss. Measured, not argued: the
 * fixture below produces `modelspace=[viewport]` and the degradation set
 * contains the sentence.
 *
 * ⚠ **Nor is that an exotic input.** `dxfImport` already says elsewhere that
 * *"writers disagree about 66 and a value that reached the file must not be lost
 * to a missing flag"* — the same disagreement, one group code over.
 *
 * ⛔ **The lesson is about the method, not the key.** "No test exercises it" and
 * "nothing can reach it" are different claims, and I stated the second having
 * only checked the first. **One fixture settled in a minute what two rounds of
 * reading got wrong.**
 */

const withViewport = (): string =>
  [
    "0", "SECTION", "2", "ENTITIES",
    "0", "VIEWPORT",
    "8", "0",
    "10", "5.0", "20", "5.0", "30", "0.0",
    // ⚠ Width and height, then a DIFFERENT view centre and view height — a
    // window looking somewhere other than at itself, so `paperSpaceOwnView`
    // does not discard it as the paper's own record.
    "40", "4.0", "41", "3.0",
    "12", "100.0", "22", "100.0",
    "45", "1.5",
    // ⚠ NO group 67. That is the whole fixture: the flag's absence is what puts
    // this in model space, and what makes the loss report reachable.
    "0", "ENDSEC", "0", "EOF",
  ].join("\n");

function imported(): Drawing {
  let n = 0;
  const res = importDxf(withViewport(), () => `v${n++}`);
  const d = new Drawing("d", "probe");
  d.addMany(res.entities);
  return d;
}

describe("⛔ a viewport CAN reach model space, and its loss is reported", () => {
  it("⚠⚠ the fixture really puts a viewport in model space — the control", () => {
    // Without this the case below could pass by exporting an empty drawing and
    // finding no viewport to complain about, which is how "unreachable" was
    // concluded in the first place.
    const d = imported();
    expect([...d.modelSpace().all()].map((e) => e.type)).toEqual(["viewport"]);
  });

  it.each(["R12", "R2000"] as const)("⛔⛔ %s reports the viewport as lost", (version) => {
    const { report } = exportDxf(imported(), version);
    const said = [...report.degraded].join(" | ");
    expect(
      said.toLowerCase().includes("viewport"),
      `nothing said a viewport was dropped — the drafter's window vanished silently: ${said}`,
    ).toBe(true);
  });

  /**
   * ⚠ And the entity itself does NOT reach the file: the report exists because
   * the geometry does not. A VIEWPORT record in the output would mean the loss
   * sentence is a lie.
   */
  it("⚠ and no VIEWPORT record is written", () => {
    const { text } = exportDxf(imported(), "R2000");
    expect(text).not.toContain("\nVIEWPORT\n");
  });

  /**
   * ⚠⚠ **The control that makes the others mean something**: an ordinary drawing
   * must NOT claim a viewport was lost. A report that fires on everything is one
   * a drafter learns to skip.
   *
   * ⛔ **It holds real geometry, and the first version did not.** An EMPTY
   * drawing was the control, and a mutant that raised the viewport loss on every
   * LINE survived it — there were no lines to fire on. *A fixture that cannot
   * distinguish passes for the wrong reason.* With a line and a circle in it,
   * that mutant dies.
   */
  it("⚠ a drawing of ORDINARY geometry says nothing about viewports", () => {
    const d = new Drawing("e", "ordinary");
    d.add(makeLine("l", pt(0, 0), pt(10, 10), "0"));
    d.add(makeCircle("c", pt(5, 5), 2, "0"));
    expect([...d.modelSpace().all()].length, "the control drew nothing").toBe(2);
    const { report } = exportDxf(d, "R2000");
    expect([...report.degraded].join(" | ").toLowerCase()).not.toContain("viewport");
  });
});
