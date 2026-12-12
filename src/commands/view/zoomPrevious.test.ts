import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../../engine/scene/entity";
import { MODEL_SPACE, PAPER_SIZES, makeViewportFields } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { zoomCommand } from "./zoom";
import { bus } from "../../ipc/bus";
import { open2dPane, resetCurrentView } from "../../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import {
  historyKey,
  resetViewHistories,
  viewHistoryFor,
  viewportView,
  type SavedView,
} from "../../engine/viewport/viewHistory";

/**
 * ZOOM Previous (spec.md §2.2) — the ruling of 2026-10-03.
 *
 * MEASURED before it existed: `ZOOM`, `P` answered *"Requires a numeric
 * value."* — and there was nothing for it to stand on, because the 2D pane kept
 * no view history.
 *
 * The pane FEEDS the history (`DrawingView`'s `applyView`, which no test
 * mounts); these drive the COMMAND against a history fed by hand, exactly as the
 * pane would feed it, and `engine/viewport/viewHistory.test.ts` pins what a
 * note means.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const log: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function zoom(session: CommandSession, answer: string) {
  const running = session.run(zoomCommand);
  await settle();
  session.submitText(answer);
  await settle();
  await running;
}

const view = (x: number, halfHeight = 10): SavedView => ({
  kind: "pane",
  centre: { x, y: 0 },
  halfHeight,
});

let shown: { centre: { x: number; y: number }; halfHeight: number }[] = [];
let others = 0;
let offs: (() => void)[] = [];
let close2d = () => {};

beforeEach(() => {
  resetCurrentView();
  resetViewHistories();
  shown = [];
  others = 0;
  offs = [
    bus.on("view:showView", (v) => shown.push(v)),
    bus.on("view:zoomBy", () => others++),
    bus.on("view:fitBounds", () => others++),
    bus.on("view:setZoom", () => others++),
    bus.on("view:command", () => others++),
  ];
  close2d = open2dPane("d1");
});
afterEach(() => {
  offs.forEach((f) => f());
  close2d();
  resetLanguageSource();
  resetViewHistories();
});

describe("ZOOM Previous", () => {
  it("is offered, and `P` reaches it — no shortcut needed, nothing else starts with P", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("/Previous/");
    session.cancel();
    await running;

    viewHistoryFor("d1").note(MODEL_SPACE, view(1), view(2));
    await zoom(harness().session, "P");
    expect(shown).toEqual([{ centre: { x: 1, y: 0 }, halfHeight: 10 }]);
  });

  it("walks BACK, newest first, and itself records nothing", async () => {
    const h = viewHistoryFor("d1");
    h.note(MODEL_SPACE, view(1), view(2));
    h.note(MODEL_SPACE, view(2, 5), view(3));
    h.note(MODEL_SPACE, view(3, 2), view(4));
    const { session, log } = harness();
    await zoom(session, "P");
    await zoom(session, "PREVIOUS");
    await zoom(session, "p");
    expect(shown.map((v) => [v.centre.x, v.halfHeight])).toEqual([
      [3, 2],
      [2, 5],
      [1, 10],
    ]);
    // ⚠ Previous pushed nothing: after three steps the stack is EMPTY. A
    // Previous that recorded would leave the views it left behind.
    expect(h.depth(MODEL_SPACE)).toBe(0);
    expect(others).toBe(0);
    expect(log.filter((l) => l.kind === "error")).toEqual([]);
  });

  it("⛔ with nothing to go back to, it says so — and moves nothing", async () => {
    const { session, log } = harness();
    await zoom(session, "P");
    expect(shown).toEqual([]);
    expect(others).toBe(0);
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.noPrevious"), kind: "info" });
  });

  it("a SHEET goes back through its own views, never the model's", async () => {
    const { drawing, session, log } = harness();
    viewHistoryFor("d1").note(MODEL_SPACE, view(1), view(2));
    const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(layout.id);
    await zoom(session, "P");
    expect(shown).toEqual([]);
    expect(log[log.length - 1].text).toBe(t("zoom.refuse.noPrevious"));

    viewHistoryFor("d1").note(historyKey(layout.id, null), view(7), view(8));
    await zoom(session, "P");
    expect(shown).toEqual([{ centre: { x: 7, y: 0 }, halfHeight: 10 }]);
    // The model's view is still there for when the drafter goes back to it.
    expect(viewHistoryFor("d1").depth(MODEL_SPACE)).toBe(1);
  });

  describe("through an activated viewport", () => {
    function sheetWithViewport(locked: boolean) {
      const ctx = harness();
      const { drawing } = ctx;
      const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
      drawing.setActiveSpace(layout.id);
      const v: ViewportEntity = {
        id: drawing.nextId(),
        layerId: drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeViewportFields(pt(10, 8), 10, 6, { target: pt(0, 0), scale: 1 / 48 }),
        locked,
      };
      drawing.add(v);
      expect(drawing.activateViewport(v.id)).toBe(true);
      return { ...ctx, layout, v };
    }

    it("restores the WINDOW's own view on the entity — exact, and no pane event", async () => {
      const { drawing, session, layout, v } = sheetWithViewport(false);
      const before = viewportView(v);
      drawing.setViewportWindow(v.id, pt(50, 60), 1 / 96);
      viewHistoryFor("d1").note(
        historyKey(layout.id, v.id),
        before,
        viewportView(drawing.activeViewportEntity()!),
      );
      await zoom(session, "P");
      const now = drawing.activeViewportEntity()!;
      expect(now.target).toEqual({ x: 0, y: 0 });
      expect(now.scale).toBe(1 / 48);
      expect(shown).toEqual([]);
    });

    it("⚠ inside a LOCKED window it is the SHEET's history — the sheet is what a zoom moved there", async () => {
      const { session, layout } = sheetWithViewport(true);
      viewHistoryFor("d1").note(historyKey(layout.id, null), view(7), view(8));
      await zoom(session, "P");
      expect(shown).toEqual([{ centre: { x: 7, y: 0 }, halfHeight: 10 }]);
    });

    it("the sheet's own history is not the window's", async () => {
      const { session, layout, log } = sheetWithViewport(false);
      viewHistoryFor("d1").note(historyKey(layout.id, null), view(7), view(8));
      await zoom(session, "P");
      expect(shown).toEqual([]);
      expect(log[log.length - 1].text).toBe(t("zoom.refuse.noPrevious"));
    });
  });

  it("⚠⚠ French: the refusal is French, and `P` is still what the parser reads", async () => {
    setLanguageSource(() => "fr-FR");
    const { session, log } = harness();
    await zoom(session, "P");
    expect(log[log.length - 1].text).toBe(t("zoom.refuse.noPrevious"));
    expect(t("zoom.refuse.noPrevious")).toMatch(/^Aucune vue/);
  });
});
