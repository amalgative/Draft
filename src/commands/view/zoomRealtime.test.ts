import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { zoomCommand } from "./zoom";
import { bus } from "../../ipc/bus";
import { open2dPane, resetCurrentView } from "../../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { setReplay } from "../replayState";
import { realtimeRunning } from "../../engine/viewport/realtimeZoom";

/**
 * ZOOM's REAL-TIME mode (spec.md §2.2) — the ruling of 2026-10-03: Enter at
 * ZOOM's first prompt, then drag; Enter keeps the view and Esc goes back.
 *
 * MEASURED before it existed: Enter at that prompt CANCELLED ZOOM — the value
 * prompt had no default, so an empty answer fell through to `cancel()`.
 *
 * The command's half is driven here: it opens the mode, holds a prompt, and
 * says how the mode ended. The pane's half — the drag and the restore — is
 * `engine/viewport/realtimeZoom.test.ts`, and the mounted pane's drag in
 * `ui/pointerReliability.test.tsx`.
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

let phases: string[] = [];
let others = 0;
let offs: (() => void)[] = [];
let close2d = () => {};

beforeEach(() => {
  resetCurrentView();
  phases = [];
  others = 0;
  offs = [
    bus.on("view:realtime", (p) => phases.push(p)),
    ...(["view:zoomBy", "view:fitBounds", "view:setZoom", "view:command", "view:showView"] as const).map(
      (e) => bus.on(e, () => others++),
    ),
  ];
  close2d = open2dPane("d1");
});
afterEach(() => {
  offs.forEach((f) => f());
  close2d();
  resetLanguageSource();
  setReplay(null);
});

describe("Enter at ZOOM's first prompt is REAL-TIME", () => {
  it("the prompt says so, as the conventional `<real time>` does", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("<real time>");
    session.cancel();
    await running;
  });

  it("Enter starts the mode and holds a prompt; Enter again KEEPS the view", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("");
    await settle();
    expect(phases).toEqual(["start"]);
    expect(session.prompt).toContain(t("zoom.prompt.realtime"));
    expect(session.isBusy).toBe(true);
    session.submitText("");
    await running;
    expect(phases).toEqual(["start", "keep"]);
    expect(session.pendingKind).toBeNull();
    expect(others).toBe(0);
  });

  it("the drawing reads as RUNNING real-time exactly while the prompt is up", async () => {
    // ⚠ What a pane that missed the end event checks itself against
    // (`realtimeRunning`, mounted in `pointerReliability.test.tsx`). Per
    // DRAWING, and released by Enter and by Esc alike.
    for (const end of ["keep", "cancel"] as const) {
      const { session, drawing } = harness();
      const running = session.run(zoomCommand);
      await settle();
      expect(realtimeRunning(drawing.id), "not before the mode").toBe(false);
      session.submitText("");
      await settle();
      expect(realtimeRunning(drawing.id)).toBe(true);
      expect(realtimeRunning("some-other-drawing")).toBe(false);
      if (end === "keep") session.submitText("");
      else session.cancel();
      await running;
      expect(realtimeRunning(drawing.id), end).toBe(false);
    }
  });

  it("Esc ends it GOING BACK — the pane restores the start view", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("");
    await settle();
    session.cancel();
    await running;
    expect(phases).toEqual(["start", "cancel"]);
  });

  it("anything typed ends it as Enter does, and is not run", async () => {
    const { session, drawing } = harness();
    const before = drawing.count;
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("");
    await settle();
    session.submitText("LINE");
    await running;
    expect(phases).toEqual(["start", "keep"]);
    expect(session.pendingKind).toBeNull();
    expect(drawing.count).toBe(before);
  });

  it("⚠⚠ under a MACRO replay, Enter keeps its old meaning — ZOOM ends, no mode", async () => {
    // A recorded `ZOOM` + Enter cancelled ZOOM before real-time existed, and a
    // macro replays typed lines; a mode would swallow the macro's next line.
    setReplay({ abort: false, name: "m" });
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("");
    await running;
    expect(phases).toEqual([]);
    expect(session.pendingKind).toBeNull();
    expect(others).toBe(0);
  });

  it("⛔ ONLY the first prompt: Enter at ZOOM Center's magnification still cancels", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("C");
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("");
    await running;
    expect(phases).toEqual([]);
    expect(others).toBe(0);
  });

  it("the old keywords are unchanged by it — `E` is still Extents, not an empty answer", async () => {
    const { session, drawing } = harness();
    drawing.add({ id: "a", type: "point", at: { x: 1, y: 1 }, layerId: "0" } as never);
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("E");
    await running;
    expect(phases).toEqual([]);
    expect(others).toBe(1);
  });

  it("⚠⚠ French: the prompts are French, and Enter is still Enter", async () => {
    setLanguageSource(() => "fr-FR");
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain("<temps réel>");
    session.submitText("");
    await settle();
    expect(session.prompt).toContain(t("zoom.prompt.realtime"));
    expect(t("zoom.prompt.realtime")).toMatch(/^Faites glisser/);
    session.submitText("");
    await running;
    expect(phases).toEqual(["start", "keep"]);
  });
});
