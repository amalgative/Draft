/**
 * Interactive 2D BIM Detail Overlay drawing commands & pure overlay helpers.
 *
 * Lets drafters sketch view-owned `detailLine`, `filledRegion`, `insulation`,
 * `breakLine`, and `calloutNote` overlays directly on any 2D BIM view (plan,
 * reflected ceiling plan, section, elevation, or callout) with live `GhostBuffer`
 * previews, without altering the 3D model or inflating `COMMAND_REGISTER.json`.
 */

import { t } from "../../i18n/t";
import type { Point } from "../../engine/viewport/camera";
import type { CommandDef } from "../../commands/types";
import type { ElementModel } from "../element/model";
import type {
  DetailOverlayAnnotation,
  DetailOverlayKind,
  DetailOverlayPattern,
} from "../views/annotation";
import { finishBimSync, requireBimState } from "./bimContext";

function detailKindLabel(kind: DetailOverlayKind): string {
  switch (kind) {
    case "detailLine":
      return t("bim.detail.kind.detailLine");
    case "filledRegion":
      return t("bim.detail.kind.filledRegion");
    case "insulation":
      return t("bim.detail.kind.insulation");
    case "breakLine":
      return t("bim.detail.kind.breakLine");
    case "calloutNote":
      return t("bim.detail.kind.calloutNote");
  }
}

/** Generate batt insulation zigzag vertices between `p0` and `p1` (matches `annotate.ts`). */
export function insulationZigzagPoints(
  p0: Point,
  p1: Point,
  widthMm: number,
): Point[] {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-3) return [p0, p1];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const width = Math.max(10, widthMm);
  const halfW = width * 0.5;
  const pitch = Math.max(width * 0.45, len / 40);
  const steps = Math.max(4, Math.min(80, Math.round(len / pitch)));
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const tPos = (len * i) / steps;
    const side = i % 2 === 0 ? -1 : 1;
    pts.push({
      x: p0.x + ux * tPos + nx * halfW * side,
      y: p0.y + uy * tPos + ny * halfW * side,
    });
  }
  return pts;
}

/** Generate break-line jog vertices between `p0` and `p1` (matches `annotate.ts`). */
export function breakLinePreviewPoints(
  p0: Point,
  p1: Point,
  jogHalfOverride?: number,
): Point[] {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-3) return [p0, p1];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const midX = (p0.x + p1.x) * 0.5;
  const midY = (p0.y + p1.y) * 0.5;
  const jogHalf = jogHalfOverride ?? Math.min(len * 0.14, Math.max(80, len * 0.08));
  const amp = jogHalf * 1.4;
  return [
    { x: p0.x, y: p0.y },
    { x: midX - ux * jogHalf, y: midY - uy * jogHalf },
    { x: midX - ux * (jogHalf * 0.35) + nx * amp, y: midY - uy * (jogHalf * 0.35) + ny * amp },
    { x: midX + ux * (jogHalf * 0.35) - nx * amp, y: midY + uy * (jogHalf * 0.35) - ny * amp },
    { x: midX + ux * jogHalf, y: midY + uy * jogHalf },
    { x: p1.x, y: p1.y },
  ];
}

/** Pure helper: append a new view-owned `DetailOverlayAnnotation` to `model`. */
export function createDetailOverlayInView(
  model: ElementModel,
  viewId: string,
  detailKind: DetailOverlayKind,
  points: readonly Point[],
  opts?: {
    readonly widthMm?: number;
    readonly pattern?: DetailOverlayPattern;
    readonly color?: string;
    readonly label?: string;
  },
): DetailOverlayAnnotation {
  const overlay: DetailOverlayAnnotation = {
    kind: "detail",
    id: model.mint(),
    viewId,
    detailKind,
    points: points.map((p) => ({ x: p.x, y: p.y })),
    ...(opts?.widthMm !== undefined ? { widthMm: opts.widthMm } : {}),
    ...(opts?.pattern !== undefined ? { pattern: opts.pattern } : {}),
    ...(opts?.color !== undefined ? { color: opts.color } : {}),
    ...(opts?.label !== undefined ? { label: opts.label } : {}),
  };
  model.addAnnotation(overlay);
  return overlay;
}

/** Pure helper: update editable properties on an existing `DetailOverlayAnnotation`. */
export function updateDetailOverlay(
  model: ElementModel,
  overlayId: string,
  patch: Partial<Pick<DetailOverlayAnnotation, "label" | "widthMm" | "pattern" | "color" | "points">>,
): DetailOverlayAnnotation | null {
  const existing = model.annotation(overlayId);
  if (!existing || existing.kind !== "detail") return null;
  const updated: DetailOverlayAnnotation = {
    ...existing,
    ...(patch.points !== undefined ? { points: patch.points.map((p) => ({ x: p.x, y: p.y })) } : {}),
    ...(patch.label !== undefined ? { label: patch.label } : {}),
    ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm } : {}),
    ...(patch.pattern !== undefined ? { pattern: patch.pattern } : {}),
    ...(patch.color !== undefined ? { color: patch.color } : {}),
  };
  model.addAnnotation(updated);
  return updated;
}

/**
 * Build an ephemeral `CommandDef` for interactively placing a 2D detail overlay
 * via `session.run(...)` with live `GhostBuffer` previews.
 */
export function makeDetailOverlayCommand(
  detailKind: DetailOverlayKind,
  defaults?: {
    readonly widthMm?: number;
    readonly pattern?: DetailOverlayPattern;
    readonly color?: string;
    readonly label?: string;
  },
): CommandDef {
  return {
    id: ["bim.detail.draw", detailKind].join("."),
    title: detailKindLabel(detailKind),
    aliases: [],
    docKinds: ["ambd"],
    async run(ctx) {
      const state = requireBimState(ctx);
      if (!state) return;
      const view = state.model.activeView();
      if (!view || view.type === "threeD" || view.type === "schedule") {
        ctx.echo(t("bim.dim.needPlan"), "error");
        return;
      }

      const widthMm = Math.max(10, defaults?.widthMm ?? 120);
      const pattern: DetailOverlayPattern = defaults?.pattern ?? "hatch";
      let pts: Point[] = [];
      let label: string | undefined;

      if (detailKind === "detailLine") {
        const start = await ctx.getPoint({ prompt: t("bim.detail.promptStart") });
        if (start.kind !== "point") return;
        pts = [start.point];
        while (true) {
          const prev = pts[pts.length - 1]!;
          const next = await ctx.getPoint({
            prompt: t("bim.detail.promptNext"),
            basePoint: prev,
            keywords: ["Done"],
            emptyKeyword: "Done",
            onPreview: (p, ghost) => {
              ghost.polyline([...pts, p], false);
            },
          });
          if (next.kind === "point") {
            pts.push(next.point);
            continue;
          }
          break;
        }
        if (pts.length < 2) return;
      } else if (detailKind === "filledRegion") {
        const c1 = await ctx.getPoint({ prompt: t("bim.detail.promptCorner1") });
        if (c1.kind !== "point") return;
        const c2 = await ctx.getPoint({
          prompt: t("bim.detail.promptCorner2"),
          basePoint: c1.point,
          onPreview: (p, ghost) => {
            ghost.polyline(
              [
                { x: c1.point.x, y: c1.point.y },
                { x: p.x, y: c1.point.y },
                { x: p.x, y: p.y },
                { x: c1.point.x, y: p.y },
              ],
              true,
            );
          },
        });
        if (c2.kind !== "point") return;
        pts = [c1.point, c2.point];
      } else if (detailKind === "insulation") {
        const p1 = await ctx.getPoint({ prompt: t("bim.detail.promptStart") });
        if (p1.kind !== "point") return;
        const p2 = await ctx.getPoint({
          prompt: t("bim.detail.promptEnd"),
          basePoint: p1.point,
          onPreview: (p, ghost) => {
            ghost.polyline(insulationZigzagPoints(p1.point, p, widthMm), false);
          },
        });
        if (p2.kind !== "point") return;
        pts = [p1.point, p2.point];
      } else if (detailKind === "breakLine") {
        const p1 = await ctx.getPoint({ prompt: t("bim.detail.promptStart") });
        if (p1.kind !== "point") return;
        const p2 = await ctx.getPoint({
          prompt: t("bim.detail.promptEnd"),
          basePoint: p1.point,
          onPreview: (p, ghost) => {
            ghost.polyline(breakLinePreviewPoints(p1.point, p), false);
          },
        });
        if (p2.kind !== "point") return;
        pts = [p1.point, p2.point];
      } else if (detailKind === "calloutNote") {
        const p1 = await ctx.getPoint({ prompt: t("bim.detail.promptLeaderStart") });
        if (p1.kind !== "point") return;
        const p2 = await ctx.getPoint({
          prompt: t("bim.detail.promptLeaderEnd"),
          basePoint: p1.point,
          onPreview: (p, ghost) => {
            ghost.line(p1.point, p);
          },
        });
        if (p2.kind !== "point") return;
        const noteRes = await ctx.getString({
          prompt: t("bim.detail.promptNoteText"),
          defaultValue: defaults?.label || t("bim.detail.defaultNote"),
        });
        if (noteRes.kind !== "string") return;
        pts = [p1.point, p2.point];
        label = noteRes.value.trim() || t("bim.detail.defaultNote");
      }

      createDetailOverlayInView(state.model, view.id, detailKind, pts, {
        ...(detailKind === "insulation" ? { widthMm } : {}),
        ...(detailKind === "filledRegion" ? { pattern } : {}),
        ...(defaults?.color ? { color: defaults.color } : {}),
        ...(detailKind === "calloutNote" ? { label } : {}),
      });
      finishBimSync(ctx, state, "DetailOverlay");
      ctx.echo(t("bim.detail.added", { kind: detailKindLabel(detailKind) }));
    },
  };
}
