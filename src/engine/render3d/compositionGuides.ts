import type { AspectFrame, CompositionGuide } from "./lightingRig";

export interface GuideRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface GuideSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

function aspectRatioOf(frame: AspectFrame): number | null {
  switch (frame) {
    case "16:9":
      return 16 / 9;
    case "4:3":
      return 4 / 3;
    case "1:1":
      return 1;
    case "21:9":
      return 21 / 9;
    case "viewport":
    default:
      return null;
  }
}

/** Compute the centered crop rectangle fitting `aspect` inside a `(w, h)` viewport. */
export function computeAspectCropRect(w: number, h: number, aspect: AspectFrame): GuideRect {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const target = aspectRatioOf(aspect);
  if (!target || safeW <= 0 || safeH <= 0) {
    return { x: 0, y: 0, w: safeW, h: safeH };
  }
  const current = safeW / safeH;
  if (current > target) {
    const cropW = safeH * target;
    return { x: (safeW - cropW) / 2, y: 0, w: cropW, h: safeH };
  }
  const cropH = safeW / target;
  return { x: 0, y: (safeH - cropH) / 2, w: safeW, h: cropH };
}

/** Generate hairline composition guide segments inside `rect`. */
export function compositionGuideSegments(
  rect: GuideRect,
  guide: CompositionGuide,
): readonly GuideSegment[] {
  if (guide === "none" || rect.w <= 0 || rect.h <= 0) return [];
  const splits = guide === "thirds" ? [1 / 3, 2 / 3] : [0.382, 0.618];
  const out: GuideSegment[] = [];
  for (const s of splits) {
    const vx = rect.x + rect.w * s;
    const hy = rect.y + rect.h * s;
    out.push({ x1: vx, y1: rect.y, x2: vx, y2: rect.y + rect.h });
    out.push({ x1: rect.x, y1: hy, x2: rect.x + rect.w, y2: hy });
  }
  return out;
}
