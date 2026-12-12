import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { MODEL_SPACE, viewportRect, type Layout } from "../../engine/scene/layout";
import { makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { mviewCommand } from "./layoutCommands";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * `MVIEW Fit`, `2`, `3` and `4` — the conventional presets, and the Sheet panel's
 * create menu (decided 2026-10-06). The arrangements themselves are pictured in
 * `viewportArrangement.test.ts`; what is here is the COMMAND: which questions it
 * asks, that every window lands on the sheet fitted to the model, and that a
 * preset is ONE undo step and one version-log entry.
 *
 * ⚠ The sheet is 36 × 24 and the model a 100 × 50 rectangle off the origin, so a
 * window that forgot to look at the model — or a scale that fitted the paper
 * instead — reads differently from the right answer.
 *
 * ⛔⛔ **"Inside the dashed line"** (ruled 2026-10-19): the sheet has NO margins,
 * so `Fit` is the paper less the hardware quarter inch — the dashed line the
 * sheet draws — and no longer the whole 36 × 24, which 2026-10-06's ruling
 * ("no margins means Fit fills the paper") pinned here. The drawing is in
 * INCHES, the settings' default, so the border is 0.25.
 */
function harness() {
  const drawing = new Drawing("d1", "D");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  drawing.add(makeLine("m1", pt(200, 100), pt(300, 150), "0"));
  const layout = drawing.addLayout("Sheet1", { width: 36, height: 24 });
  drawing.setActiveSpace(layout.id);
  historyFor(drawing).clear();
  return { drawing, session, log, layout };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[]): Promise<string[]> {
  const asked: string[] = [];
  const running = session.run(mviewCommand);
  for (const line of script) {
    await settle();
    if (session.pendingPrompt) asked.push(session.pendingPrompt.prompt);
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
  return asked;
}

const viewportsOn = (layout: Layout) =>
  [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");

describe("⛔ MVIEW Fit — one window filling the printable area", () => {
  it("fills the sheet INSIDE its dashed hardware line (it has no margins) and looks at the model's middle", async () => {
    const { session, layout } = harness();
    await run(session, ["Fit"]);
    const [v, ...rest] = viewportsOn(layout);
    expect(rest).toHaveLength(0);
    // ⚠ Was { 0, 0, 36, 24 } — the whole paper — under the 2026-10-06 ruling.
    expect(viewportRect(v!)).toEqual({ minX: 0.25, minY: 0.25, maxX: 35.75, maxY: 23.75 });
    expect(v!.target).toEqual({ x: 250, y: 125 });
    // 35.5 / 100 against 23.5 / 50 — the WIDTH decides, with MVIEW's 0.9 of air.
    expect(v!.scale).toBeCloseTo(0.355 * 0.9, 12);
  });

  it("with margins wider than the hardware border, fills exactly the margins, as before", async () => {
    const { drawing, session, layout } = harness();
    drawing.savePageSetup({
      name: "Issue",
      paperIs: "sheet",
      scaleMode: { kind: "actual" },
      areaId: "sheet",
      monochrome: false,
      default: true,
      margins: { top: 1, right: 0.5, bottom: 3, left: 2 },
    } as never);
    await run(session, ["Fit"]);
    expect(viewportsOn(layout).map(viewportRect)).toEqual([{ minX: 2, minY: 3, maxX: 35.5, maxY: 23 }]);
  });
});

describe("⛔ MVIEW 2 / 3 / 4 — the arrangement, then the area", () => {
  it("2 asks for the arrangement, then the area, and Enter takes Fit", async () => {
    const { session, layout, log } = harness();
    const asked = await run(session, ["2", "Horizontal", ""]);
    expect(asked[1]).toMatch(/viewport arrangement <Vertical>/);
    expect(asked[2]).toMatch(/first corner of the area <Fit>/);
    const rects = viewportsOn(layout).map(viewportRect);
    expect(rects).toEqual([
      { minX: 0.25, minY: 12, maxX: 35.75, maxY: 23.75 },
      { minX: 0.25, minY: 0.25, maxX: 35.75, maxY: 12 },
    ]);
    expect(log.join("\n")).toMatch(/2 viewports created, each fitted to the drawing/);
  });

  it("the default arrangement for 2 is Vertical — side by side", async () => {
    const { session, layout } = harness();
    await run(session, ["2", "", "Fit"]);
    expect(viewportsOn(layout).map((v) => v.center.y)).toEqual([12, 12]);
  });

  it("3 defaults to Right: the large window is the right half", async () => {
    const { session, layout } = harness();
    await run(session, ["3", "", "Fit"]);
    const rects = viewportsOn(layout).map(viewportRect);
    expect(rects).toHaveLength(3);
    expect(rects[1]).toEqual({ minX: 18, minY: 0.25, maxX: 35.75, maxY: 23.75 });
  });

  it("an area picked by two corners is divided instead of the sheet", async () => {
    const { session, layout } = harness();
    await run(session, ["4", "2,2", "22,12"]);
    const rects = viewportsOn(layout).map(viewportRect);
    expect(rects).toEqual([
      { minX: 2, minY: 7, maxX: 12, maxY: 12 },
      { minX: 12, minY: 7, maxX: 22, maxY: 12 },
      { minX: 2, minY: 2, maxX: 12, maxY: 7 },
      { minX: 12, minY: 2, maxX: 22, maxY: 7 },
    ]);
  });

  it("each window is fitted to the model at ITS OWN size", async () => {
    const { session, layout } = harness();
    await run(session, ["3", "Above", "Fit"]);
    const [large, small] = viewportsOn(layout);
    // The large window is 35.5 × 11.75 and a small one 17.75 × 11.75 (inside
    // the quarter-inch line): against the model's 100 × 50 the large one is
    // HEIGHT-bound and the small one WIDTH-bound, so one scale shared by both —
    // or the paper's instead — reads differently.
    // ⚠ `Right` was the first fixture, and both its windows were width-bound
    // at 0.18: a test that could not have told them apart.
    expect(large!.scale).toBeCloseTo((11.75 / 50) * 0.9, 12);
    expect(small!.scale).toBeCloseTo((17.75 / 100) * 0.9, 12);
    for (const v of viewportsOn(layout)) expect(v.target).toEqual({ x: 250, y: 125 });
  });

  it("⛔ refuses a zero-size area and makes nothing", async () => {
    const { session, layout, log } = harness();
    await run(session, ["4", "2,2", "2,9"]);
    expect(viewportsOn(layout)).toHaveLength(0);
    expect(log.join("\n")).toMatch(/non-zero width and height/);
  });

  it("an arrangement that is not one of the words is refused at the prompt", async () => {
    const { session, layout, log } = harness();
    await run(session, ["3", "Sideways"]);
    expect(viewportsOn(layout)).toHaveLength(0);
    expect(log.join("\n")).toMatch(/Horizontal, Vertical, Above, Below, Left, Right/);
  });
});

describe("⛔⛔ a preset is ONE undo step and ONE version-log entry", () => {
  it("four windows, one undo", async () => {
    const { drawing, session, layout } = harness();
    const before = session.versions.length;
    await run(session, ["4", "Fit"]);
    expect(viewportsOn(layout)).toHaveLength(4);
    expect(session.versions.length - before).toBe(1);
    historyFor(drawing).undo();
    expect(viewportsOn(layout)).toHaveLength(0);
    expect(historyFor(drawing).canUndo()).toBe(false);
  });

  it("⚠ the corners path still makes one window — the new keywords ate nothing", async () => {
    const { session, layout } = harness();
    await run(session, ["1,1", "9,7"]);
    expect(viewportsOn(layout).map(viewportRect)).toEqual([{ minX: 1, minY: 1, maxX: 9, maxY: 7 }]);
  });

  it("is refused in model space, as MVIEW always was", async () => {
    const { drawing, session, layout } = harness();
    drawing.setActiveSpace(MODEL_SPACE);
    await run(session, ["Fit"]);
    expect(viewportsOn(layout)).toHaveLength(0);
  });
});
