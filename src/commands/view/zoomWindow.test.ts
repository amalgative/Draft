import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { zoomCommand } from "./zoom";
import { bus } from "../../ipc/bus";
import { open2dPane, resetCurrentView } from "../../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { CATALOG } from "../../i18n/catalog";
import type { Bounds } from "../../engine/viewport/camera";

/**
 * ZOOM Window at the command line (spec.md §2.2) — requested 2026-09-24: ZOOM
 * Window should be an option.
 *
 * MEASURED before this existed: `ZOOM`, `W` answered *"Requires a numeric
 * value."* — the most used ZOOM option in this family of tools was refused.
 *
 * Driven headlessly: the command PUBLISHES a window and the 2D pane fits it, so
 * what the command decided is what `view:zoomWindow` carries. The fit itself is
 * `engine/viewport/zoomWindow.test.ts`.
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

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

let windows: Bounds[] = [];
let zooms: number[] = [];
let offs: (() => void)[] = [];
let close2d = () => {};

beforeEach(() => {
  resetCurrentView();
  windows = [];
  zooms = [];
  offs = [
    bus.on("view:zoomWindow", (b) => windows.push(b)),
    bus.on("view:setZoom", (s) => zooms.push(s)),
  ];
  close2d = open2dPane("d1");
});
afterEach(() => {
  offs.forEach((f) => f());
  close2d();
  resetLanguageSource();
});

describe("ZOOM Window", () => {
  it("offers Window in the bracket list, and W reaches it", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.keywords).toContain("Window");
    expect(session.prompt).toContain("[All/Center/Extents/In/Out/Previous/Window/Object]");
    await drive(session, ["W"]);
    expect(session.prompt).toBe(`${t("prompt.firstCorner")}: `);
    await drive(session, ["10,20", "50,40"]);
    await running;
    expect(windows).toEqual([{ minX: 10, minY: 20, maxX: 50, maxY: 40 }]);
  });

  it("typed corners in any order, and relative to the first", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["w", "50,40", "@-40,-20"]);
    await running;
    expect(windows).toEqual([{ minX: 10, minY: 20, maxX: 50, maxY: 40 }]);
  });

  it("the second prompt shows a rubber-band rectangle from the first corner", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["W", "0,0"]);
    session.pointerMove({ x: 30, y: 12 });
    // A closed outline rather than §3.1's marquee `rect`: this is geometry the
    // command is showing, so it reaches the 3D pane's `paths()` as well.
    const { lines } = session.ghost.paths(0.01);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual([
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 12 },
      { x: 0, y: 12 },
      { x: 0, y: 0 },
    ]);
    session.cancel();
    await running;
    expect(windows).toEqual([]);
  });

  it("⚠ a PICK at the first prompt starts a window — the classic bare corner", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    // The pane runs its snap pipeline only for a prompt a click ANSWERS — so
    // this is what makes object snaps reach the first corner.
    expect(session.pickIsAnswer).toBe(true);
    session.pointerPick({ x: -5, y: 8 }, null);
    await settle();
    expect(session.prompt).toBe(`${t("prompt.oppositeCorner")}: `);
    expect(session.pickIsAnswer).toBe(true);
    session.pointerPick({ x: 15, y: -2 }, null);
    await running;
    expect(windows).toEqual([{ minX: -5, minY: -2, maxX: 15, maxY: 8 }]);
  });

  it("⚠ a TYPED coordinate at the first prompt is a corner too", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["3,4", "9,1"]);
    await running;
    expect(windows).toEqual([{ minX: 3, minY: 1, maxX: 9, maxY: 4 }]);
  });

  it("a bare number is still a scale factor — the corner did not take that away", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await drive(session, ["2.5"]);
    await running;
    expect(zooms).toEqual([2.5]);
    expect(windows).toEqual([]);
  });

  it("⛔ a window with no area is refused with a sentence, and the view is left alone", async () => {
    for (const script of [
      ["W", "5,5", "5,5"],
      ["W", "0,3", "10,3"],
      ["2,0", "2,10"],
    ]) {
      const { session, log } = harness();
      const running = session.run(zoomCommand);
      await drive(session, script);
      await running;
      expect(windows).toEqual([]);
      expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.noArea"), kind: "error" });
    }
  });

  it("works in a SHEET: the corners are paper units and go out as typed", async () => {
    const { drawing, session } = harness();
    const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(layout.id);
    const running = session.run(zoomCommand);
    await drive(session, ["W", "1,1", "13,9"]);
    await running;
    expect(windows).toEqual([{ minX: 1, minY: 1, maxX: 13, maxY: 9 }]);
  });

  it("⚠⚠ French: the prompt is French, the keyword stays canonical, and W still works", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("[All/Center/Extents/In/Out/Previous/Window/Object]");
    expect(session.prompt).toContain(t("zoom.prompt.cornerOrScale"));
    expect(t("zoom.prompt.cornerOrScale")).not.toBe(CATALOG["zoom.prompt.cornerOrScale"]);
    await drive(session, ["W", "0,0", "4,2"]);
    await running;
    expect(windows).toEqual([{ minX: 0, minY: 0, maxX: 4, maxY: 2 }]);
  });

  it("⛔ with no 2D pane showing this drawing, ZOOM refuses rather than doing nothing", async () => {
    close2d();
    const { session, log } = harness();
    const refusal = await session.run(zoomCommand);
    expect(refusal).toBe("unavailable");
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.no2dPane"), kind: "error" });
    expect(session.pendingKind).toBeNull();
  });

  it("a 2D pane for ANOTHER drawing does not count", async () => {
    close2d();
    const other = open2dPane("someone-else");
    try {
      const { session } = harness();
      expect(await session.run(zoomCommand)).toBe("unavailable");
    } finally {
      other();
    }
  });
});
