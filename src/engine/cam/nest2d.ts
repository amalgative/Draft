/**
 * Deterministic 2D sheet bin-packer using multi-heuristic guillotine search
 * (4 part sort orders × Best-Short-Side-Fit / Best-Area-Fit × 2 split axes, with
 * free-rectangle pruning) and optional 90-degree rotation.
 */

export type GrainLockMode = "free" | "0" | "90" | "180";

export interface NestPart {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minY: number;
  readonly area?: number;
  readonly quantity?: number;
  readonly grainLock?: GrainLockMode;
}

export interface NestOptions {
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  readonly spacing: number;
  readonly margin: number;
  readonly allowRotate90?: boolean;
}

export interface NestPlacement {
  readonly id: string;
  readonly sheetIndex: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotate90: boolean;
}

export interface NestSheetStat {
  readonly sheetIndex: number;
  readonly partCount: number;
  readonly utilization: number;
}

export interface NestResult {
  readonly placements: readonly NestPlacement[];
  readonly sheetCount: number;
  readonly utilization: number;
  readonly unplaced: readonly string[];
  readonly sheetStats?: readonly NestSheetStat[];
}

interface FreeRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type OrderRule = "maxSide" | "area" | "height" | "width";
type FitRule = "bssf" | "baf";

function orderParts(parts: readonly NestPart[], rule: OrderRule): NestPart[] {
  return [...parts].sort((a, b) => {
    let diff = 0;
    if (rule === "area") {
      diff = b.width * b.height - a.width * a.height;
    } else if (rule === "height") {
      diff = b.height - a.height;
    } else if (rule === "width") {
      diff = b.width - a.width;
    } else {
      diff = Math.max(b.width, b.height) - Math.max(a.width, a.height);
    }
    if (Math.abs(diff) > 1e-9) return diff;
    const areaDiff = b.width * b.height - a.width * a.height;
    if (Math.abs(areaDiff) > 1e-9) return areaDiff;
    return a.id.localeCompare(b.id);
  });
}

function pruneFreeRects(rects: FreeRect[]): FreeRect[] {
  const out: FreeRect[] = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i]!;
    if (a.w <= 1e-6 || a.h <= 1e-6) continue;
    let contained = false;
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const b = rects[j]!;
      if (
        a.x >= b.x - 1e-7 &&
        a.y >= b.y - 1e-7 &&
        a.x + a.w <= b.x + b.w + 1e-7 &&
        a.y + a.h <= b.y + b.h + 1e-7 &&
        !(Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.y - b.y) < 1e-7 && Math.abs(a.w - b.w) < 1e-7 && Math.abs(a.h - b.h) < 1e-7 && i < j)
      ) {
        contained = true;
        break;
      }
    }
    if (!contained) out.push(a);
  }
  return out;
}

function packOnce(
  parts: readonly NestPart[],
  opts: NestOptions,
  paddedSheetW: number,
  paddedSheetH: number,
  orderRule: OrderRule,
  fitRule: FitRule,
): NestResult {
  const margin = Math.max(0, opts.margin);
  const spacing = Math.max(0, opts.spacing);
  const allowRotate90 = opts.allowRotate90 !== false;
  const ordered = orderParts(parts, orderRule);

  const sheets: FreeRect[][] = [];
  const placements: NestPlacement[] = [];
  const unplaced: string[] = [];
  let usedArea = 0;

  const fitsUsable = (w: number, h: number): boolean =>
    w + spacing <= paddedSheetW + 1e-6 && h + spacing <= paddedSheetH + 1e-6;

  for (const part of ordered) {
    if (
      !Number.isFinite(part.width) ||
      !Number.isFinite(part.height) ||
      part.width <= 0 ||
      part.height <= 0
    ) {
      unplaced.push(part.id);
      continue;
    }

    const grain = part.grainLock ?? "free";
    const candidates: readonly { readonly w: number; readonly h: number; readonly rot: boolean }[] =
      grain === "90"
        ? [{ w: part.height, h: part.width, rot: true }]
        : grain === "0" || grain === "180"
          ? [{ w: part.width, h: part.height, rot: false }]
          : allowRotate90 && Math.abs(part.width - part.height) > 1e-9
            ? [
                { w: part.width, h: part.height, rot: false },
                { w: part.height, h: part.width, rot: true },
              ]
            : [{ w: part.width, h: part.height, rot: false }];

    if (!candidates.some((c) => fitsUsable(c.w, c.h))) {
      unplaced.push(part.id);
      continue;
    }

    let bestChoice: {
      sheetIndex: number;
      rectIndex: number;
      rect: FreeRect;
      w: number;
      h: number;
      rot: boolean;
      primary: number;
      secondary: number;
    } | null = null;

    const scanSheet = (sheetIndex: number, free: readonly FreeRect[]) => {
      for (let ri = 0; ri < free.length; ri++) {
        const r = free[ri]!;
        for (const c of candidates) {
          const fw = c.w + spacing;
          const fh = c.h + spacing;
          if (fw <= r.w + 1e-6 && fh <= r.h + 1e-6) {
            const remW = Math.max(0, r.w - fw);
            const remH = Math.max(0, r.h - fh);
            const shortSide = Math.min(remW, remH);
            const longSide = Math.max(remW, remH);
            const areaFit = r.w * r.h - fw * fh;
            const primary = fitRule === "baf" ? areaFit : shortSide;
            const secondary = fitRule === "baf" ? shortSide : longSide;
            if (
              !bestChoice ||
              primary < bestChoice.primary - 1e-9 ||
              (Math.abs(primary - bestChoice.primary) <= 1e-9 && secondary < bestChoice.secondary)
            ) {
              bestChoice = {
                sheetIndex,
                rectIndex: ri,
                rect: r,
                w: c.w,
                h: c.h,
                rot: c.rot,
                primary,
                secondary,
              };
            }
          }
        }
      }
    };

    for (let si = 0; si < sheets.length; si++) {
      scanSheet(si, sheets[si]!);
      if (bestChoice) break;
    }

    if (!bestChoice) {
      sheets.push([{ x: 0, y: 0, w: paddedSheetW, h: paddedSheetH }]);
      scanSheet(sheets.length - 1, sheets[sheets.length - 1]!);
    }

    const chosen = bestChoice!;
    const freeList = sheets[chosen.sheetIndex]!;
    freeList.splice(chosen.rectIndex, 1);

    const fw = chosen.w + spacing;
    const fh = chosen.h + spacing;
    const remRight = chosen.rect.w - fw;
    const remTop = chosen.rect.h - fh;
    if (remRight > remTop) {
      if (remTop > 1e-6) freeList.push({ x: chosen.rect.x, y: chosen.rect.y + fh, w: fw, h: remTop });
      if (remRight > 1e-6) freeList.push({ x: chosen.rect.x + fw, y: chosen.rect.y, w: remRight, h: chosen.rect.h });
    } else {
      if (remRight > 1e-6) freeList.push({ x: chosen.rect.x + fw, y: chosen.rect.y, w: remRight, h: fh });
      if (remTop > 1e-6) freeList.push({ x: chosen.rect.x, y: chosen.rect.y + fh, w: chosen.rect.w, h: remTop });
    }
    sheets[chosen.sheetIndex] = pruneFreeRects(freeList);

    placements.push({
      id: part.id,
      sheetIndex: chosen.sheetIndex,
      x: margin + chosen.rect.x,
      y: margin + chosen.rect.y,
      width: chosen.w,
      height: chosen.h,
      rotate90: chosen.rot,
    });
    usedArea += part.area ?? part.width * part.height;
  }

  const sheetCount = sheets.length;
  const sheetArea = opts.sheetWidth * opts.sheetHeight;
  const totalSheetArea = sheetCount * sheetArea;
  const utilization = totalSheetArea > 0 ? (usedArea / totalSheetArea) * 100 : 0;
  const sheetStats: NestSheetStat[] = [];
  for (let si = 0; si < sheetCount; si++) {
    const onSheet = placements.filter((pl) => pl.sheetIndex === si);
    const sUsed = onSheet.reduce((acc, pl) => acc + pl.width * pl.height, 0);
    sheetStats.push({
      sheetIndex: si,
      partCount: onSheet.length,
      utilization: sheetArea > 0 ? sUsed / sheetArea : 0,
    });
  }
  return { placements, sheetCount, utilization, unplaced, sheetStats };
}

/** Nest rectangular part bounds onto one or more sheets using best deterministic multi-heuristic result. */
export function nestParts2d(parts: readonly NestPart[], opts: NestOptions): NestResult {
  const expanded: NestPart[] = [];
  for (const p of parts) {
    const qty = p.quantity !== undefined && Number.isFinite(p.quantity) ? Math.max(1, Math.round(p.quantity)) : 1;
    if (qty === 1) {
      expanded.push(p);
    } else {
      for (let q = 1; q <= qty; q++) {
        expanded.push({ ...p, id: `${p.id}#${q}`, quantity: 1 });
      }
    }
  }
  const sheetW = opts.sheetWidth;
  const sheetH = opts.sheetHeight;
  const margin = Math.max(0, opts.margin);
  const spacing = Math.max(0, opts.spacing);
  const usableW = sheetW - 2 * margin;
  const usableH = sheetH - 2 * margin;
  if (
    !Number.isFinite(usableW) ||
    !Number.isFinite(usableH) ||
    usableW <= 1e-6 ||
    usableH <= 1e-6
  ) {
    return {
      placements: [],
      sheetCount: 0,
      utilization: 0,
      unplaced: expanded.map((p) => p.id),
      sheetStats: [],
    };
  }

  const paddedSheetW = usableW + spacing;
  const paddedSheetH = usableH + spacing;
  const orderRules: readonly OrderRule[] = ["maxSide", "area", "height", "width"];
  const fitRules: readonly FitRule[] = ["bssf", "baf"];

  let best: NestResult | null = null;
  for (const orderRule of orderRules) {
    for (const fitRule of fitRules) {
      const candidate = packOnce(expanded, opts, paddedSheetW, paddedSheetH, orderRule, fitRule);
      if (
        !best ||
        candidate.unplaced.length < best.unplaced.length ||
        (candidate.unplaced.length === best.unplaced.length && candidate.sheetCount < best.sheetCount) ||
        (candidate.unplaced.length === best.unplaced.length &&
          candidate.sheetCount === best.sheetCount &&
          candidate.utilization > best.utilization + 1e-9)
      ) {
        best = candidate;
      }
    }
  }
  return best!;
}
