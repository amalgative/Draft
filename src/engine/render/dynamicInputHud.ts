import type { Point } from "../geometry/vec";
import { formatLength, type UnitSettings } from "../units/units";

/**
 * Format the Dynamic Input (F12) cursor HUD text in the current UCS coordinates.
 * When a command or hot grip provides a base point, shows polar `distance  angle°`
 * from that base point; otherwise shows `x, y`.
 */
export function formatDynamicInputHud(opts: {
  pointUcs: Point;
  basePointUcs: Point | null;
  units: UnitSettings;
}): string {
  const { pointUcs, basePointUcs, units } = opts;
  if (basePointUcs) {
    const dx = pointUcs.x - basePointUcs.x;
    const dy = pointUcs.y - basePointUcs.y;
    const len = Math.hypot(dx, dy);
    const deg = (((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360;
    return [formatLength(len, units), "  ", deg.toFixed(1), "°"].join("");
  }
  return [formatLength(pointUcs.x, units), ", ", formatLength(pointUcs.y, units)].join("");
}

/** Draw the compact Dynamic Input HUD pill near the screen cursor, clamped to canvas bounds. */
export function drawDynamicInputHud(
  ctx: CanvasRenderingContext2D,
  screenAt: { x: number; y: number },
  text: string,
  canvasSize: { w: number; h: number },
  palette: { bg: string; border: string; fg: string },
): void {
  if (!text) return;
  ctx.save();
  ctx.font = "11px ui-monospace, monospace";
  const padX = 7;
  const pillH = 20;
  const pillW = Math.ceil(ctx.measureText(text).width) + padX * 2;
  const maxX = Math.max(6, canvasSize.w - pillW - 6);
  const maxY = Math.max(6, canvasSize.h - pillH - 6);
  const x = Math.max(6, Math.min(maxX, screenAt.x + 16));
  const y = Math.max(6, Math.min(maxY, screenAt.y + 18));

  ctx.fillStyle = palette.bg;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.fg;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + pillH / 2 + 0.5);
  ctx.restore();
}
