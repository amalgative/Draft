import { describe, expect, test } from "vitest";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeText } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **§8.2's FIELDS ARE A LOSS IN A CLASS OF THEIR OWN, and the sentence has
 * to fire because nothing else can tell the drafter.**
 *
 * The words go out CORRECT — `content` holds the last evaluated value, so a
 * recipient sees exactly what the drafter saw. **What does not go out is that
 * they were ever fields.** Every other `degraded.*` describes something the
 * receiving program cannot REPRESENT; this describes something Draft chose not
 * to WRITE, and that is what makes it unrecoverable: the drafter keeps their
 * field, the recipient gets a caption, and *a Draft that re-imports its own
 * export has lost it permanently.*
 */
const titleBlock = (withField: boolean): Drawing => {
  const d = new Drawing("d1", "D");
  const t = makeText(d.nextId(), pt(0, 0), "Drawn 2026-09-07", 2.5, d.activeLayer);
  d.add(withField ? { ...t, fields: [{ from: 6, to: 16, kind: "date" as const }] } : t);
  return d;
};

describe("§8.2: the DXF writer says that fields go out as plain text", () => {
  test("⚠⚠ the sentence fires when a text carries a field", () => {
    const { report } = exportDxf(titleBlock(true));
    expect(
      report.degraded.some((m) => /field/i.test(m)),
      "a drafter is told nothing about a loss they cannot see",
    ).toBe(true);
  });

  /**
   * ⚠ **The negative half, and it is not decoration.** A sentence that fires on
   * every drawing is one a drafter learns to skip, and then it is not there for
   * the drawing that really did carry a field.
   */
  test("⚠ and it does NOT fire on the same text without one", () => {
    expect(exportDxf(titleBlock(false)).report.degraded.some((m) => /field/i.test(m))).toBe(false);
  });

  /**
   * ⚠⚠ **THE WORDS THEMSELVES MUST STILL BE RIGHT.** The whole argument for
   * this being a degradation rather than a corruption is that the recipient sees
   * what the drafter saw — so the evaluated text has to reach group code 1.
   * *If this ever failed, the sentence above would be describing the wrong loss.*
   */
  test("⚠⚠ the evaluated text is still written, which is what makes it a DEGRADATION", () => {
    const { text } = exportDxf(titleBlock(true));
    expect(text).toContain("Drawn 2026-09-07");
  });
});
