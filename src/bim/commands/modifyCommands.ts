/**
 * Interactive canvas BIM Modify commands:
 * - `bim.trim` (`BIMTRIM` / `WTRIM`): trim/extend two straight walls to a clean corner join
 * - `bim.split` (`BIMSPLIT` / `WSPLIT`): split straight or arc wall at picked point, re-hosting openings
 * - `bim.align` (`BIMALIGN` / `BALIGN`): align wall/slab/member to reference wall or structural grid
 * - `bim.match` (`BIMMATCH` / `BMATCH`): eyedropper copying type & parameters across same-category elements
 * - `bim.offset` (`BIMOFFSET` / `WOFFSET`): parallel offset copy of a wall to picked side
 * - `bim.mirror` (`BIMMIRROR` / `BMIRROR`): mirror BIM elements & re-host openings across picked axis
 */

import { t } from "../../i18n/t";
import type { Point } from "../../engine/geometry/vec";
import type { CommandDef } from "../../commands/types";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import { elementOfEmitted } from "../element/solve";
import {
  alignBimElement,
  matchBimProperties,
  mirrorBimElements,
  offsetBimWall,
  splitWallAtPoint,
  trimWallsToCorner,
} from "../element/directEdit";
import { getBimToolOptions, updateBimToolOptions } from "../state/placementOptions";
import { finishBimSync, requireBimState } from "./bimContext";

function distPointToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const s = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + s * dx), p.y - (a.y + s * dy));
}

function nearestWall(model: ElementModel, p: Point, excludeId?: string): Element | null {
  let best: Element | null = null;
  let bestD = Infinity;
  for (const w of model.elementsOfCategory("wall")) {
    if (w.id === excludeId || !w.location) continue;
    let d = Infinity;
    if (w.location.kind === "line") {
      d = distPointToSeg(p, w.location.start, w.location.end);
    } else if (w.location.kind === "arc") {
      d = Math.abs(Math.hypot(p.x - w.location.center.x, p.y - w.location.center.y) - w.location.radius);
    }
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return bestD <= 1500 ? best : null;
}

function nearestReferenceId(model: ElementModel, p: Point): string | null {
  let bestId: string | null = null;
  let bestD = Infinity;
  for (const w of model.elementsOfCategory("wall")) {
    if (w.location?.kind !== "line") continue;
    const d = distPointToSeg(p, w.location.start, w.location.end);
    if (d < bestD) {
      bestD = d;
      bestId = w.id;
    }
  }
  for (const g of model.grids()) {
    const d = distPointToSeg(p, g.start, g.end);
    if (d < bestD) {
      bestD = d;
      bestId = g.id;
    }
  }
  return bestD <= 1500 ? bestId : null;
}

function nearestAlignableElement(model: ElementModel, p: Point, excludeId: string): Element | null {
  let best: Element | null = null;
  let bestD = Infinity;
  for (const el of model.elements()) {
    if (el.id === excludeId || !el.location) continue;
    let d = Infinity;
    if (el.location.kind === "line") {
      d = distPointToSeg(p, el.location.start, el.location.end);
    } else if (el.location.kind === "boundary" || el.location.kind === "polyline") {
      for (const pt of el.location.points) {
        const dp = Math.hypot(p.x - pt.x, p.y - pt.y);
        if (dp < d) d = dp;
      }
    }
    if (d < bestD) {
      bestD = d;
      best = el;
    }
  }
  return bestD <= 2000 ? best : null;
}

function selectedElementIdsFromDrawing(
  ctx: Parameters<CommandDef["run"]>[0],
  ids: readonly string[],
): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const ent = ctx.drawing.get(id);
    const owner = ent ? elementOfEmitted(ent) : null;
    if (owner) out.add(owner);
  }
  return [...out];
}

export const bimTrimCommand: CommandDef = {
  id: "bim.trim",
  title: "Trim / Extend Walls",
  aliases: ["bimtrim", "wtrim"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const p1 = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickFirstWall") });
    if (p1.kind !== "point") return;
    const w1 = nearestWall(state.model, p1.point);
    if (!w1) {
      ctx.echo(t("bim.modify.refuse.noWallNearPoint"), "error");
      return;
    }

    const p2 = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickSecondWall") });
    if (p2.kind !== "point") return;
    const w2 = nearestWall(state.model, p2.point, w1.id);
    if (!w2) {
      ctx.echo(t("bim.modify.refuse.noWallNearPoint"), "error");
      return;
    }

    const res = trimWallsToCorner(state.model, w1.id, w2.id);
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.trimFailed"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.trim.title"));
    ctx.echo(t("bim.modify.echo.trimmed"));
  },
};

export const bimSplitCommand: CommandDef = {
  id: "bim.split",
  title: "Split Wall",
  aliases: ["bimsplit", "wsplit"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const p = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickSplitPoint") });
    if (p.kind !== "point") return;
    const w = nearestWall(state.model, p.point);
    if (!w) {
      ctx.echo(t("bim.modify.refuse.noWallNearPoint"), "error");
      return;
    }

    const res = splitWallAtPoint(state.model, w.id, p.point);
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.splitFailed"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.split.title"));
    ctx.echo(t("bim.modify.echo.split", { moved: String(res.movedOpenings) }));
  },
};

export const bimAlignCommand: CommandDef = {
  id: "bim.align",
  title: "Align BIM Element",
  aliases: ["bimalign", "balign"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const pRef = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickAlignRef") });
    if (pRef.kind !== "point") return;
    const refId = nearestReferenceId(state.model, pRef.point);
    if (!refId) {
      ctx.echo(t("bim.modify.refuse.noRefNearPoint"), "error");
      return;
    }

    const pTarget = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickAlignTarget") });
    if (pTarget.kind !== "point") return;
    const target = nearestAlignableElement(state.model, pTarget.point, refId);
    if (!target) {
      ctx.echo(t("bim.modify.refuse.noElementNearPoint"), "error");
      return;
    }

    const res = alignBimElement(state.model, target.id, refId);
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.alignFailed"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.align.title"));
    ctx.echo(t("bim.modify.echo.aligned"));
  },
};

export const bimMatchCommand: CommandDef = {
  id: "bim.match",
  title: "Match BIM Properties",
  aliases: ["bimmatch", "bmatch"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const srcSel = await ctx.getSelection({
      prompt: t("bim.modify.prompt.pickMatchSource"),
      useExisting: false,
    });
    if (srcSel.kind !== "selection") return;
    const srcIds = selectedElementIdsFromDrawing(ctx, srcSel.ids);
    if (srcIds.length === 0) {
      ctx.echo(t("bim.modify.refuse.noElementNearPoint"), "error");
      return;
    }

    const tgtSel = await ctx.getSelection({
      prompt: t("bim.modify.prompt.pickMatchTargets"),
      useExisting: false,
    });
    if (tgtSel.kind !== "selection") return;
    const tgtIds = selectedElementIdsFromDrawing(ctx, tgtSel.ids);
    const res = matchBimProperties(state.model, srcIds[0]!, tgtIds);
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.matchFailed"), "error");
      return;
    }
    if (res.updated > 0) finishBimSync(ctx, state, t("cmd.bim.match.title"));
    ctx.echo(t("bim.modify.echo.matched", { count: String(res.updated) }));
  },
};

export const bimOffsetCommand: CommandDef = {
  id: "bim.offset",
  title: "Offset Wall",
  aliases: ["bimoffset", "woffset"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const pWall = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickWallToOffset") });
    if (pWall.kind !== "point") return;
    const w = nearestWall(state.model, pWall.point);
    if (!w) {
      ctx.echo(t("bim.modify.refuse.noWallNearPoint"), "error");
      return;
    }

    const distRes = await ctx.getValue({
      prompt: t("bim.modify.prompt.offsetDistance"),
      defaultValue: getBimToolOptions(ctx.drawing.id).offsetDistanceMm,
    });
    if (distRes.kind !== "value" || Math.abs(distRes.value) < 10) return;
    updateBimToolOptions({ offsetDistanceMm: Math.abs(distRes.value) }, ctx.drawing.id);

    const side = await ctx.getPoint({ prompt: t("bim.modify.prompt.pickOffsetSide") });
    if (side.kind !== "point") return;

    const res = offsetBimWall(state.model, w.id, distRes.value, side.point);
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.offsetFailed"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.offset.title"));
    ctx.echo(t("bim.modify.echo.offsetDone", { mm: String(Math.round(Math.abs(distRes.value))) }));
  },
};

export const bimMirrorCommand: CommandDef = {
  id: "bim.mirror",
  title: "Mirror BIM Elements",
  aliases: ["bimmirror", "bmirror"],
  docKinds: ["ambd"],
  async run(ctx) {
    const state = requireBimState(ctx);
    if (!state) return;

    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection") return;
    const elIds = selectedElementIdsFromDrawing(ctx, sel.ids);
    if (elIds.length === 0) {
      ctx.echo(t("bim.modify.refuse.noElementNearPoint"), "error");
      return;
    }

    const a = await ctx.getPoint({ prompt: t("bim.modify.prompt.mirrorAxisStart") });
    if (a.kind !== "point") return;
    const b = await ctx.getPoint({
      prompt: t("bim.modify.prompt.mirrorAxisEnd"),
      basePoint: a.point,
    });
    if (b.kind !== "point") return;

    const res = mirrorBimElements(
      state.model,
      elIds,
      a.point,
      b.point,
      getBimToolOptions(ctx.drawing.id).mirrorCopy,
    );
    if (!res.ok) {
      ctx.echo(t("bim.modify.refuse.mirrorFailed"), "error");
      return;
    }
    finishBimSync(ctx, state, t("cmd.bim.mirror.title"));
    ctx.echo(t("bim.modify.echo.mirrored", { count: String(res.createdIds.length) }));
  },
};
