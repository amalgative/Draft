import { describe, expect, it } from "vitest";
import { drawText } from "./textRenderer";
import { defaultTextStyles } from "../scene/textStyle";
import { makeText } from "../scene/entity";
import type { CameraState } from "../viewport/camera";

/**
 * §8.2's BACKGROUND MASK, pinned with a recording canvas.
 *
 * "MText and dimension text may draw a solid fill behind themselves, matching
 * the viewport background, so geometry passing behind stays readable."
 *
 * Everything here is invisible to the command tests, which only ever assert the
 * FLAG. The flag being set says nothing about whether a rectangle is painted,
 * where, in what colour, or — the one that would turn the feature into a bug —
 * in what ORDER relative to the glyphs. A mutation sweep found this gap by
 * deleting the padding and having every existing test still pass.
 */
type Rect = { x: number; y: number; w: number; h: number; fill: string };

function recordingContext(): {
  ctx: CanvasRenderingContext2D;
  rects: Rect[];
  ops: string[];
} {
  const rects: Rect[] = [];
  const ops: string[] = [];
  const record =
    (op: string) =>
    (..._args: unknown[]) =>
      void ops.push(op);
  const ctx = {
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    rotate: record("rotate"),
    scale: record("scale"),
    transform: record("transform"),
    setLineDash: record("setLineDash"),
    fillText: record("fillText"),
    fillRect: (x: number, y: number, w: number, h: number) => {
      ops.push("fillRect");
      rects.push({ x, y, w, h, fill: ctx.fillStyle as string });
    },
    // One unit of width per character, so the expected box is arithmetic rather
    // than whatever the host's font metrics happen to be.
    measureText: (s: string) => ({ width: s.length }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
  return { ctx, rects, ops };
}

const cam: CameraState = { scale: 10, offsetX: 0, offsetY: 0 };
const style = defaultTextStyles()[0];

/** Draw one text and hand back what the canvas was asked to do. */
function render(opts: { background?: boolean; canvas?: string } = {}) {
  const { ctx, rects, ops } = recordingContext();
  const e = makeText("t1", { x: 0, y: 0 }, "ROOM 1", 3, "0", {
    ...(opts.background ? { background: true } : {}),
  });
  drawText(ctx, cam, e, style, "#ffffff", opts.canvas);
  return { rects, ops };
}

describe("when a mask is painted at all", () => {
  it("is NOT painted for text that never asked for one", () => {
    expect(render({ canvas: "#14161a" }).rects).toHaveLength(0);
  });

  it("is NOT painted when the caller has no background colour to match", () => {
    // §8.2 says the fill matches "the viewport background". A caller that cannot
    // say what that is gets no mask rather than a guessed one — a mask in the
    // wrong colour is a solid block over the drawing.
    expect(render({ background: true }).rects).toHaveLength(0);
  });

  it("is painted once, in the colour it was given", () => {
    const { rects } = render({ background: true, canvas: "#14161a" });
    expect(rects).toHaveLength(1);
    expect(rects[0].fill).toBe("#14161a");
  });
});

describe("where the mask goes", () => {
  it("is painted BEFORE the glyphs, or it would hide them", () => {
    // The whole feature inverted by one statement moving four lines down.
    const { ops } = render({ background: true, canvas: "#14161a" });
    expect(ops.indexOf("fillRect")).toBeLessThan(ops.indexOf("fillText"));
  });

  it("covers the glyphs with room to spare on every side", () => {
    // 6 characters at 1 unit each, 3 drawing units tall at scale 10 = 30px, so
    // the unpadded box is x 0..6 and y -30..7.5. Every bound below is STRICT:
    // a mask flush with the ink draws attention to the thing it was meant to
    // hide, and an unpadded mask passes every non-strict form of this test.
    const [r] = render({ background: true, canvas: "#14161a" }).rects;
    expect(r.x).toBeLessThan(0);
    expect(r.x + r.w).toBeGreaterThan(6);
    expect(r.y).toBeLessThan(-30);
    expect(r.y + r.h).toBeGreaterThan(7.5);
  });

  it("grows with the TEXT, not with the zoom, so it never pinches", () => {
    // The padding is a fraction of the line height, which is itself scale ×
    // height — so doubling either doubles the gap and the mask keeps looking
    // the same. A fixed pixel pad would vanish at high zoom.
    const gap = (scale: number) => {
      const { ctx, rects } = recordingContext();
      const e = makeText("t1", { x: 0, y: 0 }, "ROOM 1", 3, "0", { background: true });
      drawText(ctx, { ...cam, scale }, e, style, "#ffffff", "#14161a");
      return -rects[0].x;
    };
    expect(gap(20)).toBeCloseTo(gap(10) * 2, 9);
  });
});
