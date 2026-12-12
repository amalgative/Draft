import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { layoutCommand } from "./layoutCommands";

/**
 * `LAYOUT Fit` — §14 gap 4's **scale-to-fit**, resolved as something other than
 * what the phrase suggests.
 *
 * ⚠ **`plotCommand` refuses to plot model space**, on the grounds that a plot is
 * a SHEET: it has a size, a scale, a border and a title block, and model space
 * has none. The conventional answer to the same wish is a fit-to-page approximation
 * whose scale is whatever the paper made it — a drawing nobody can measure. §14
 * listed the gap and §13.1a listed the refusal, and they had been staring at each
 * other.
 *
 * ⚠ **The wish is not "plot model space" — it is "give me a printable sheet
 * without doing three commands first"**, and that is satisfiable without breaking
 * the principle. The scale that comes out is EXACT and is reported, which is the
 * whole difference from an approximation.
 */

function harness() {
  const drawing = new Drawing("d1", "D");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[]) {
  const running = session.run(layoutCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

/** The one viewport on the one sheet. */
function theViewport(drawing: Drawing): ViewportEntity {
  const layout = drawing.layouts()[0];
  const vps = [...layout.space.all()].filter((e) => e.type === "viewport");
  expect(vps).toHaveLength(1);
  return vps[0] as ViewportEntity;
}

describe("LAYOUT Fit makes a real sheet, fitted", () => {
  it("creates a layout with ONE viewport scaled to the model", async () => {
    const { drawing, session } = harness();
    // 200 × 100 of model. ARCH-D is 36 × 24, margin a tenth of the short side
    // (2.4), so the window is 31.2 × 19.2 and width is the binding axis:
    // 31.2 / 200 = 0.156.
    drawing.add(makeLine("l", pt(0, 0), pt(200, 100), "0"));
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    const vp = theViewport(drawing);
    expect(vp.scale).toBeCloseTo(31.2 / 200, 9);
  });

  it("is bound by the HEIGHT when the drawing is tall", async () => {
    // ⚠ Two axes, and a fixture bound by width alone could not tell "fit" from
    // "fit the width". 100 × 400: 19.2 / 400 = 0.048 beats 31.2 / 100.
    const { drawing, session } = harness();
    drawing.add(makeLine("l", pt(0, 0), pt(100, 400), "0"));
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    expect(theViewport(drawing).scale).toBeCloseTo(19.2 / 400, 9);
  });

  it("centres the window on the SHEET and aims it at the model's middle", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("l", pt(100, 50), pt(300, 150), "0"));
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    const vp = theViewport(drawing);
    expect([vp.center.x, vp.center.y]).toEqual([18, 12]);
    expect([vp.target.x, vp.target.y]).toEqual([200, 100]);
  });

  it("leaves a margin proportional to the SHEET, not a fixed length", async () => {
    // ⚠ The command must behave the same on an ARCH-D in inches and an ISO A3 in
    // millimetres. A fixed 10-unit border is a thumbnail on one and invisible on
    // the other, and a fixture using only one paper size could not see it.
    const { drawing, session } = harness();
    drawing.add(makeLine("l", pt(0, 0), pt(100, 100), "0"));
    await run(session, ["Fit", "Sheet1", "ISO_A3"]);
    /**
     * ⛔⛔ **THIS COMPUTED ITS EXPECTATION FROM THE RAW MILLIMETRES** — `420 x
     * 297` — on a harness drawing measured in INCHES, and so pinned the defect
     * it was written to guard against. Choosing ISO_A3 used to make a sheet 420
     * INCHES wide; the sheet is now A3 converted into the drawing's units.
     *
     * ⚠ The comment above still holds, but for a better reason than it did. The
     * command behaves the same on both papers because the paper is CONVERTED,
     * not merely because the margin is a fraction — the fraction was covering
     * for the conversion that was missing.
     *
     * ⚠ Restated by hand rather than through `paperSizeIn`: A3 is 420 x 297 mm
     * and there are 25.4 mm to the inch. Calling the converter here would only
     * prove the code agrees with itself.
     */
    const a3 = { width: 420 / 25.4, height: 297 / 25.4 };
    const margin = Math.min(a3.width, a3.height) * 0.1;
    expect(theViewport(drawing).width).toBeCloseTo(a3.width - margin * 2, 9);
  });

  it("REPORTS the scale, which is the whole difference from an approximation", async () => {
    const { session, log } = harnessWithLine();
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    expect(log.join("\n")).toMatch(/fitted to the drawing at 1:/);
    expect(log.join("\n")).toMatch(/VPSCALE/);
  });

  it("makes the new sheet current", async () => {
    const { drawing, session } = harnessWithLine();
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    expect(drawing.activeSpace).toBe(drawing.layouts()[0].id);
  });
});

describe("LAYOUT Fit refuses what it cannot answer", () => {
  it("refuses an EMPTY model rather than inventing a scale", async () => {
    // ⚠ "Fit" is a question about the drawing's size, and an empty drawing has no
    // answer. A 1:1 sheet of nothing would look like the command worked.
    const { drawing, session, log } = harness();
    await run(session, ["Fit"]);
    expect(drawing.layouts()).toHaveLength(0);
    expect(log.join("\n")).toMatch(/Nothing to fit/);
    expect(log.join("\n")).toMatch(/LAYOUT New/);
  });

  it("still fits a drawing with no extent in ONE axis", async () => {
    // ⚠ A single horizontal line has no height, and dividing by it would give
    // Infinity. Whichever axis is real decides.
    const { drawing, session } = harness();
    drawing.add(makeLine("l", pt(0, 0), pt(200, 0), "0"));
    await run(session, ["Fit", "Sheet1", "ARCH-D"]);
    expect(theViewport(drawing).scale).toBeCloseTo(31.2 / 200, 9);
  });
});

function harnessWithLine() {
  const h = harness();
  h.drawing.add(makeLine("l", pt(0, 0), pt(200, 100), "0"));
  return h;
}
