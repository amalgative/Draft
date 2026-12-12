import { beforeEach, describe, expect, it, vi } from "vitest";

/** Where the chooser WOULD have sent it, and where the bytes actually went. */
const CHOOSER_ANSWER = "/tmp/plots/derived-by-the-chooser.pdf";
let chooserRaised = 0;
const wrote: string[] = [];

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSavePdf: vi.fn(async () => {
      chooserRaised++;
      return CHOOSER_ANSWER;
    }),
    writeFileBytes: vi.fn(async (path: string) => void wrote.push(path)),
  };
});

import { writePlot } from "./writePlot";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";

/**
 * ⛔⛔ **THE LAST HOP OF EXPORT'S PDF ROW, and the one no bus event can see.**
 *
 * `exportDialog.test.ts` drives EXPORT into `plotCommand` and reads the
 * `plot:preview` event, so it proves the path REACHES the dialog. **It stops
 * one call short of the thing that matters** — that `writePlot` then writes
 * there rather than raising a save chooser of its own. Deleting the
 * `options.outPath ??` in `writePlot` leaves every case in that file green
 * while the drafter meets a second dialog and *the name they typed is not the
 * name they got*.
 *
 * ⚠⚠ **The chooser is mocked to ANSWER, not to throw**, deliberately. A mock
 * that threw would prove only that the branch was skipped; one that answers a
 * DIFFERENT path proves which of the two answers the writer used — and a
 * regression looks like a plot that succeeded, to a file nobody asked for.
 *
 * ## ⛔⛔ THE ONE HOP NOTHING HERE REACHES, stated rather than implied
 *
 * **`PlotPreview.tsx`'s Plot button.** The path crosses five hops from EXPORT to
 * the file — the slot, `plotCommand`, the `plot:preview` event, the component's
 * prop, and the `writePlot` call inside its click handler — and **four of them
 * are mutation-proved**: E1 here, E2, E3 and E5 in `exportDialog.test.ts`, each
 * KILLED. The fifth is `...(outPath ? { outPath } : {})` in the handler, and
 * **deleting it kills nothing.** Measured, 2026-09-09.
 *
 * ⚠⚠ **The reason is a MISSING INSTRUMENT, not a decision.** This repository has
 * no `jsdom`, no `happy-dom` and no testing-library — only `react-dom`, whose
 * `renderToStaticMarkup` renders markup and cannot fire a click. **So no test in
 * this repository can execute any event handler in any component**, and that is
 * far larger than this line. It is written down here because this is where it
 * was measured and because *a guard's stated limits are a claim*: if a render
 * harness ever lands, this paragraph is the work item.
 *
 * ⚠ What stands behind the unreached line meanwhile: it has no branch of its own
 * beyond the presence check, the value arriving at the component is proved to be
 * the drafter's, and the function it is handed to is proved to honour it. That
 * is three of three neighbours, not a promise about the line itself.
 */

function sheet(): { drawing: Drawing; layout: ReturnType<Drawing["addLayout"]> } {
  const drawing = new Drawing("d", "Plan");
  drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(100, 50), drawing.activeLayer));
  const layout = drawing.addLayout("Sheet 1", { width: 420, height: 297 });
  return { drawing, layout };
}

beforeEach(() => {
  chooserRaised = 0;
  wrote.length = 0;
});

describe("⛔⛔ a path the caller already asked for is the path written", () => {
  it("⚠⚠ THE CONTROL: with no path given, the chooser IS raised", async () => {
    /**
     * Without this, a `writePlot` that never chose at all would satisfy the case
     * below while removing the save dialog from every plot in the program —
     * typing PLOT would silently write somewhere derived, which is the opposite
     * defect and the worse one.
     */
    const { drawing, layout } = sheet();
    const r = await writePlot(drawing, layout, {});
    expect(chooserRaised, "PLOT stopped asking where to put the file").toBe(1);
    expect(r.ok, `the plot failed: ${r.message ?? ""}`).toBe(true);
    expect(wrote).toEqual([CHOOSER_ANSWER]);
  });

  it("⛔⛔ with a path given, the chooser is NOT raised and the bytes go there", async () => {
    const { drawing, layout } = sheet();
    const r = await writePlot(drawing, layout, { outPath: "/tmp/plots/Chosen by the drafter.pdf" });
    expect(
      chooserRaised,
      "a second save dialog — the drafter already named this file in EXPORT",
    ).toBe(0);
    expect(r.ok, `the plot failed: ${r.message ?? ""}`).toBe(true);
    expect(
      wrote,
      "the plot was written where the CHOOSER said, not where the drafter typed",
    ).toEqual(["/tmp/plots/Chosen by the drafter.pdf"]);
  });

  /**
   * ⚠ An empty string is not a path. `??` would accept one — it only guards
   * `null` and `undefined` — so this pins which operator is correct here, and it
   * would fail against `||` being "tidied" to `??` or the reverse.
   */
  it("⚠ an empty path falls back to the chooser rather than writing to \"\"", async () => {
    const { drawing, layout } = sheet();
    await writePlot(drawing, layout, { outPath: "" });
    expect(wrote, "an empty string was used as a filename").toEqual([CHOOSER_ANSWER]);
  });
});
