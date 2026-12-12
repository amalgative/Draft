import { describe, expect, it } from "vitest";
import { RealtimeDrag, realtimeEnd, realtimeFactor } from "./realtimeZoom";
import { historyKey, historyKeyFor, viewNow, type SavedView } from "./viewHistory";

/**
 * ZOOM's real-time mode (spec.md §2.2): the drag → factor mapping and how the
 * mode ends. The pane applies these; it is mounted by no test.
 */

describe("realtimeFactor — half the pane's height doubles", () => {
  it("UP zooms in and DOWN zooms out, by a doubling per half pane", () => {
    expect(realtimeFactor(-300, 600)).toBe(2);
    expect(realtimeFactor(300, 600)).toBe(0.5);
    expect(realtimeFactor(-600, 600)).toBe(4);
    expect(realtimeFactor(0, 600)).toBe(1);
  });

  it("a drag down and back up is EXACTLY no zoom — the reason it is exponential", () => {
    expect(realtimeFactor(137, 600) * realtimeFactor(-137, 600)).toBe(1);
  });

  it("never reaches zero or flips sign, however far down the drag goes", () => {
    const f = realtimeFactor(10_000, 600);
    expect(f).toBeGreaterThan(0);
    expect(f).toBeLessThan(1e-9);
  });

  it("⛔ no NaN reaches the camera: a pane with no height, or no distance, is no zoom", () => {
    expect(realtimeFactor(50, 0)).toBe(1);
    expect(realtimeFactor(50, Number.NaN)).toBe(1);
    expect(realtimeFactor(Number.NaN, 600)).toBe(1);
  });
});

describe("RealtimeDrag — steps that compose to the whole distance", () => {
  it("each step is the ratio on top of what the drag already applied", () => {
    const d = new RealtimeDrag(400, 600);
    const steps = [370, 340, 250, 100].map((y) => d.step(y));
    const total = steps.reduce((a, b) => a * b, 1);
    expect(total).toBeCloseTo(realtimeFactor(100 - 400, 600), 12);
    expect(steps[0]).toBeCloseTo(realtimeFactor(-30, 600), 12);
  });

  it("returning to where the press began undoes the drag", () => {
    const d = new RealtimeDrag(400, 600);
    const a = d.step(200);
    const b = d.step(400);
    expect(a * b).toBeCloseTo(1, 12);
    expect(d.step(400)).toBe(1);
  });
});

describe("realtimeEnd — Enter keeps, Esc goes back", () => {
  const at = (x: number): SavedView => ({ kind: "pane", centre: { x, y: 0 }, halfHeight: 5 });
  const M = historyKey("model", null);

  it("Enter records the whole session as ONE change, from where it started", () => {
    expect(realtimeEnd({ key: M, view: at(1) }, { key: M, view: at(9) }, true)).toEqual({
      restore: null,
      record: { key: M, before: at(1), after: at(9) },
    });
  });

  it("Esc restores the start, and records nothing", () => {
    expect(realtimeEnd({ key: M, view: at(1) }, { key: M, view: at(9) }, false)).toEqual({
      restore: at(1),
      record: null,
    });
  });

  it("Esc with nothing moved restores nothing", () => {
    expect(realtimeEnd({ key: M, view: at(1) }, { key: M, view: at(1) }, false)).toEqual({
      restore: null,
      record: null,
    });
  });

  it("⚠ left alone when the drafter is no longer in the same space or window", () => {
    const S = historyKey("L1", null);
    for (const keep of [true, false]) {
      expect(realtimeEnd({ key: M, view: at(1) }, { key: S, view: at(9) }, keep)).toEqual({
        restore: null,
        record: null,
      });
    }
  });
});

describe("viewNow — the view on screen, under the key a change would go to", () => {
  const cam = { scale: 2, offsetX: 400, offsetY: 300 };
  const vp = (locked: boolean) => ({ id: "v7", locked, target: { x: 3, y: 4 }, scale: 0.5 });
  const d = (v: ReturnType<typeof vp> | null) => ({ activeSpace: "L1", activeViewportEntity: () => v });

  it("the activated window's own fields, under its own key", () => {
    expect(viewNow(d(vp(false)), cam, 800, 600)).toEqual({
      key: historyKey("L1", "v7"),
      view: { kind: "viewport", id: "v7", target: { x: 3, y: 4 }, scale: 0.5 },
    });
  });

  it("the pane's camera otherwise — and inside a LOCKED window, which moves the sheet", () => {
    for (const v of [null, vp(true)]) {
      const now = viewNow(d(v), cam, 800, 600);
      expect(now).toEqual({
        key: historyKey("L1", null),
        view: { kind: "pane", centre: { x: 0, y: 0 }, halfHeight: 150 },
      });
      // ⚠ One rule with `historyKeyFor`, so the key and the view agree.
      expect(now.key).toBe(historyKeyFor(d(v)));
    }
  });
});
