import { afterEach, describe, expect, it } from "vitest";
import {
  VIEW_HISTORY_LIMIT,
  WHEEL_SETTLE_MS,
  ViewHistory,
  forgetViewHistory,
  historyKey,
  historyKeyFor,
  paneCamera,
  paneView,
  resetViewHistories,
  sameView,
  viewHistoryFor,
  viewportView,
  type SavedView,
} from "./viewHistory";
import { zoomAt, type CameraState } from "./camera";

/**
 * ZOOM Previous's history (spec.md §2.2). Pure, because the pane that feeds it
 * is mounted by no test — what the pane does is call `note` once per change and
 * `previous` never; what that MEANS is pinned here.
 */

/** A pane view whose centre is (i, 0) — distinct per i, so order is visible. */
const at = (i: number): SavedView => ({ kind: "pane", centre: { x: i, y: 0 }, halfHeight: 10 });

afterEach(() => resetViewHistories());

describe("one change, one entry", () => {
  it("records the view BEFORE each change, and walks back newest first", () => {
    const h = new ViewHistory();
    h.note("M", at(0), at(1));
    h.note("M", at(1), at(2));
    h.note("M", at(2), at(3));
    expect(h.previous("M")).toEqual(at(2));
    expect(h.previous("M")).toEqual(at(1));
    expect(h.previous("M")).toEqual(at(0));
    expect(h.previous("M")).toBeNull();
  });

  it(`keeps ${VIEW_HISTORY_LIMIT}, as other CAD programs do, and the OLDEST falls off`, () => {
    expect(VIEW_HISTORY_LIMIT).toBe(10);
    const h = new ViewHistory();
    for (let i = 0; i < 15; i++) h.note("M", at(i), at(i + 1));
    expect(h.depth("M")).toBe(10);
    const back: number[] = [];
    for (let s = h.previous("M"); s; s = h.previous("M")) back.push((s as { centre: { x: number } }).centre.x);
    expect(back).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5]);
  });

  it("⛔ a change that changed NOTHING is not recorded — `ZOOM P` would seem to do nothing", () => {
    const h = new ViewHistory();
    expect(h.note("M", at(1), at(1))).toBe(false);
    expect(h.depth("M")).toBe(0);
    // ⚠ Exact: a view a hair away IS a change.
    expect(h.note("M", at(1), at(1 + 1e-12))).toBe(true);
  });

  it("each space and each viewport keeps its OWN stack", () => {
    const h = new ViewHistory();
    const model = historyKey("model", null);
    const sheet = historyKey("L1", null);
    const vp = historyKey("L1", "v7");
    h.note(model, at(1), at(2));
    h.note(sheet, at(3), at(4));
    h.note(vp, viewportView({ id: "v7", target: { x: 0, y: 0 }, scale: 1 / 48 }), viewportView({ id: "v7", target: { x: 0, y: 0 }, scale: 1 / 96 }));
    expect(h.previous(sheet)).toEqual(at(3));
    expect(h.previous(sheet)).toBeNull();
    expect(h.previous(model)).toEqual(at(1));
    expect(h.previous(vp)).toEqual({ kind: "viewport", id: "v7", target: { x: 0, y: 0 }, scale: 1 / 48 });
  });
});

describe("⚠ a run of wheel notches is ONE change", () => {
  const wheel = (now: number) => ({ id: "wheel", now, idleMs: WHEEL_SETTLE_MS });

  it("notches inside the settle time record only the view the spin STARTED from", () => {
    const h = new ViewHistory();
    expect(h.note("M", at(0), at(1), wheel(1000))).toBe(true);
    expect(h.note("M", at(1), at(2), wheel(1030))).toBe(false);
    expect(h.note("M", at(2), at(3), wheel(1060))).toBe(false);
    // Measured from the LAST notch, not the first: a long spin is still one.
    expect(h.note("M", at(3), at(4), wheel(1060 + WHEEL_SETTLE_MS))).toBe(false);
    expect(h.depth("M")).toBe(1);
    expect(h.previous("M")).toEqual(at(0));
  });

  it("a rest LONGER than the settle time starts a new change", () => {
    const h = new ViewHistory();
    h.note("M", at(0), at(1), wheel(1000));
    h.note("M", at(1), at(2), wheel(1000 + WHEEL_SETTLE_MS + 1));
    expect(h.depth("M")).toBe(2);
    expect(h.previous("M")).toEqual(at(1));
  });

  it("a ZOOM option between two notches ends the run", () => {
    const h = new ViewHistory();
    h.note("M", at(0), at(1), wheel(1000));
    h.note("M", at(1), at(2));
    h.note("M", at(2), at(3), wheel(1010));
    expect(h.depth("M")).toBe(3);
  });

  it("`previous` ends the run, so the next notch records the view it restored", () => {
    const h = new ViewHistory();
    h.note("M", at(0), at(1), wheel(1000));
    h.note("M", at(1), at(2), wheel(1010));
    expect(h.previous("M")).toEqual(at(0));
    expect(h.note("M", at(0), at(5), wheel(1020))).toBe(true);
    expect(h.previous("M")).toEqual(at(0));
  });

  it("a drag is a run with no idle limit, ended by `endRun` on release", () => {
    const h = new ViewHistory();
    const drag = (now: number) => ({ id: "pan1", now, idleMs: Infinity });
    h.note("M", at(0), at(1), drag(0));
    h.note("M", at(1), at(2), drag(60_000));
    expect(h.depth("M")).toBe(1);
    h.endRun();
    h.note("M", at(2), at(3), drag(60_001));
    expect(h.depth("M")).toBe(2);
  });

  it("a different gesture, or a different stack, is a new change", () => {
    const h = new ViewHistory();
    h.note("M", at(0), at(1), wheel(1000));
    h.note("M", at(1), at(2), { id: "pan1", now: 1001, idleMs: Infinity });
    h.note("L1", at(7), at(8), { id: "pan1", now: 1002, idleMs: Infinity });
    expect(h.depth("M")).toBe(2);
    expect(h.depth("L1")).toBe(1);
  });
});

describe("the keys", () => {
  it("an activated, UNLOCKED viewport is its own stack; a LOCKED one is the sheet's", () => {
    const d = (vp: { id: string; locked: boolean } | null) => ({
      activeSpace: "L1",
      activeViewportEntity: () => vp,
    });
    expect(historyKeyFor(d(null))).toBe(historyKey("L1", null));
    expect(historyKeyFor(d({ id: "v7", locked: false }))).toBe(historyKey("L1", "v7"));
    // The pane moves the SHEET inside a locked window, so that is what changed.
    expect(historyKeyFor(d({ id: "v7", locked: true }))).toBe(historyKey("L1", null));
  });

  it("a sheet's name cannot collide with another sheet's viewport", () => {
    expect(historyKey("a|b", null)).not.toBe(historyKey("a", "b"));
    expect(historyKey("a", "b")).not.toBe(historyKey("a", null));
  });
});

describe("the two forms of a view", () => {
  it("a pane view survives a round trip through its camera", () => {
    const cam: CameraState = zoomAt({ scale: 3, offsetX: 120, offsetY: 80 }, 40, 30, 1.7);
    const v = paneView(cam, 800, 600);
    const back = paneCamera(v as Extract<SavedView, { kind: "pane" }>, 800, 600);
    expect(back.scale).toBeCloseTo(cam.scale, 12);
    expect(back.offsetX).toBeCloseTo(cam.offsetX, 9);
    expect(back.offsetY).toBeCloseTo(cam.offsetY, 9);
  });

  it("a pane view is what it SHOWS, so a resized pane shows the same height again", () => {
    const v = paneView({ scale: 2, offsetX: 400, offsetY: 300 }, 800, 600);
    expect(v).toEqual({ kind: "pane", centre: { x: 0, y: 0 }, halfHeight: 150 });
    const taller = paneCamera(v as Extract<SavedView, { kind: "pane" }>, 800, 1200);
    expect(taller.scale).toBe(4);
  });

  it("a viewport view is the entity's own fields, copied", () => {
    const target = { x: 3, y: 4 };
    const v = viewportView({ id: "v1", target, scale: 0.25 });
    target.x = 99;
    expect(v).toEqual({ kind: "viewport", id: "v1", target: { x: 3, y: 4 }, scale: 0.25 });
  });

  it("the two forms are never the same view", () => {
    expect(sameView(at(0), viewportView({ id: "v", target: { x: 0, y: 0 }, scale: 10 }))).toBe(false);
  });
});

describe("one history per drawing", () => {
  it("is created on first use and kept, and OPEN's new contents forget it", () => {
    const a = viewHistoryFor("d1");
    a.note("M", at(0), at(1));
    expect(viewHistoryFor("d1")).toBe(a);
    expect(viewHistoryFor("d2").depth("M")).toBe(0);
    forgetViewHistory("d1");
    expect(viewHistoryFor("d1").depth("M")).toBe(0);
  });
});
