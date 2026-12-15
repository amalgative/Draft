import { describe, expect, it, vi } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import type { CameraState } from "../viewport/camera";
import { computeConstraintBadges, drawConstraints, type ConstraintRenderStyle } from "./constraintRenderer";
import { frameSystem, WIDTH } from "../system/__fixtures__/frameSystem";

const LAYER = "layer-0";
const CAM: CameraState = { scale: 10, offsetX: 400, offsetY: 300 };
const STYLE: ConstraintRenderStyle = {
  bg: "#1e222a",
  border: "#384152",
  text: "#e6e8ec",
  accent: "#00a2ff",
  redundant: "#e5a93b",
  conflict: "#ef5350",
};

function mockCtx() {
  const texts: { text: string; x: number; y: number; fillStyle: string }[] = [];
  const ctx = {
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    lineWidth: 1,
    fillStyle: "",
    strokeStyle: "",
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    measureText: vi.fn((s: string) => ({ width: s.length * 6 })),
    fillText: vi.fn(function (this: { fillStyle: string }, text: string, x: number, y: number) {
      texts.push({ text, x, y, fillStyle: this.fillStyle });
    }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, raw: ctx };
}

describe("2D constraint badge renderer", () => {
  it("returns empty and performs zero draws when the drawing has no constraints", () => {
    const d = new Drawing("d", "Test");
    expect(computeConstraintBadges(d)).toEqual([]);
    const { ctx, raw } = mockCtx();
    drawConstraints(ctx, CAM, d, STYLE);
    expect(raw.save).not.toHaveBeenCalled();
  });

  it("computes anchors, labels, and statuses for geometric and dimensional constraints", () => {
    const d = new Drawing("d", "Test");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, LAYER));
    d.add(makeLine("l2", { x: 0, y: 0 }, { x: 0, y: 6 }, LAYER));
    d.add(makeCircle("c1", { x: 20, y: 0 }, 5, LAYER));
    d.setConstraints([
      { id: "gc1", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "gc2", kind: "perpendicular", lineA: "l1", lineB: "l2" },
      { id: "dc1", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10 },
      { id: "dc2", kind: "angle", lineA: "l1", lineB: "l2", value: Math.PI / 2 },
      { id: "dc3", kind: "radius", entityId: "c1", value: 5 },
    ]);

    const badges = computeConstraintBadges(d);
    expect(badges).toHaveLength(5);
    expect(badges[0]).toMatchObject({ id: "gc1", label: "H", x: 5, y: 0, status: "ok" });
    expect(badges[1]).toMatchObject({ id: "gc2", label: "⊥", x: 2.5, y: 1.5, status: "ok" });
    expect(badges[2]).toMatchObject({ id: "dc1", label: "d=10", x: 5, y: 0, status: "ok" });
    expect(badges[3]).toMatchObject({ id: "dc2", label: "∠=90°", x: 2.5, y: 1.5 });
    expect(badges[4]!.label).toBe("R=5");
    expect(badges[4]!.x).toBeCloseTo(20 + 5 * Math.SQRT1_2, 6);
    expect(badges[4]!.y).toBeCloseTo(5 * Math.SQRT1_2, 6);
  });

  it("prefixes dimensional labels with system parameter names when linked", () => {
    const d = new Drawing("d", "Test");
    d.setSystem(frameSystem([{ ...WIDTH, value: 12 }]));
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 12, y: 0 }, LAYER));
    d.setConstraints([
      {
        id: "dc1",
        kind: "distance",
        a: { entityId: "l1", part: "start" },
        b: { entityId: "l1", part: "end" },
        value: 12,
        parameterId: WIDTH.id,
      },
    ]);
    const badges = computeConstraintBadges(d);
    expect(badges[0]!.label).toBe("Width=12");
  });

  it("offsets coincident constraint badges horizontally and tints conflicting constraints", () => {
    const d = new Drawing("d", "Test");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, LAYER));
    d.setConstraints([
      { id: "gc1", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "dc1", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10 },
      { id: "dc2", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 25 },
    ]);

    const { ctx, texts } = mockCtx();
    drawConstraints(ctx, CAM, d, STYLE);
    expect(texts.map((t) => t.text)).toEqual(["H", "d=10", "d=25"]);
    // All three share world anchor (5, 0), so each successive badge shifts right in screen X
    expect(texts[1]!.x).toBeGreaterThan(texts[0]!.x + 15);
    expect(texts[2]!.x).toBeGreaterThan(texts[1]!.x + 15);
    // Conflicting constraints pick up the conflict color
    const badges = computeConstraintBadges(d);
    expect(badges.some((b) => b.status === "conflict")).toBe(true);
    expect(texts.some((t) => t.fillStyle === STYLE.conflict)).toBe(true);
  });
});
