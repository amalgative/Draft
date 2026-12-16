/**
 * Deterministic 2D sheet bin-packer (Guillotine best-short-side-fit with optional
 * 90-degree rotation) for nesting laser/router cut parts inside rectangular
 * sheets with configurable margins and inter-part spacing.
 */

export interface NestPart {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minY: number;
  readonly area?: number;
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

export interface NestResult {
  readonly placements: readonly NestPlacement[];
  readonly sheetCount: number;
  readonly utilization: number;
  readonly unplaced: readonly string[];
}

interface FreeRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Nest rectangular part bounds onto one or more sheets. */
export function nestParts2d(parts: readonly NestPart[], opts: NestOptions): NestResult {
  const sheetW = opts.sheetWidth;
  const sheetH = opts.sheetHeight;
  const margin = Math.max(0, opts.margin);
  const spacing = Math.max(0, opts.spacing);
  const allowRotate90 = opts.allowRotate90 !== false;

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
      unplaced: parts.map((p) => p.id),
    };
  }

  const ordered = [...parts].sort((a, b) => {
    const maxDiff = Math.max(b.width, b.height) - Math.max(a.width, a.height);
    if (Math.abs(maxDiff) > 1e-9) return maxDiff;
    return b.width * b.height - a.width * a.height;
  });

  // Pad usable space and each part by `spacing` so neighboring parts keep an
  // exact `spacing` clearance without wasting `spacing` against sheet margins.
  const paddedSheetW = usableW + spacing;
  const paddedSheetH = usableH + spacing;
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

    const candidates: readonly { readonly w: number; readonly h: number; readonly rot: boolean }[] =
      allowRotate90 && Math.abs(part.width - part.height) > 1e-9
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
      shortSide: number;
      longSide: number;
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
            if (
              !bestChoice ||
              shortSide < bestChoice.shortSide - 1e-9 ||
              (Math.abs(shortSide - bestChoice.shortSide) <= 1e-9 && longSide < bestChoice.longSide)
            ) {
              bestChoice = {
                sheetIndex,
                rectIndex: ri,
                rect: r,
                w: c.w,
                h: c.h,
                rot: c.rot,
                shortSide,
                longSide,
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
    // Guillotine split choosing the split axis that yields the larger remaining strip.
    if (remRight > remTop) {
      if (remTop > 1e-6) {
        freeList.push({ x: chosen.rect.x, y: chosen.rect.y + fh, w: fw, h: remTop });
      }
      if (remRight > 1e-6) {
        freeList.push({
          x: chosen.rect.x + fw,
          y: chosen.rect.y,
          w: remRight,
          h: chosen.rect.h,
        });
      }
    } else {
      if (remRight > 1e-6) {
        freeList.push({ x: chosen.rect.x + fw, y: chosen.rect.y, w: remRight, h: fh });
      }
      if (remTop > 1e-6) {
        freeList.push({
          x: chosen.rect.x,
          y: chosen.rect.y + fh,
          w: chosen.rect.w,
          h: remTop,
        });
      }
    }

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
  const totalSheetArea = sheetCount * sheetW * sheetH;
  const utilization = totalSheetArea > 0 ? (usedArea / totalSheetArea) * 100 : 0;
  return { placements, sheetCount, utilization, unplaced };
}
