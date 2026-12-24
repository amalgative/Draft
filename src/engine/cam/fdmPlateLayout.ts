/**
 * Multi-part FDM build-plate layout packer with per-object print overrides (pure engine module).
 */

export interface FdmPlateObjectSpec {
  readonly id: string;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly layerHeightMm?: number;
  readonly infillPct?: number;
}

export interface PlacedFdmPlateObject extends FdmPlateObjectSpec {
  readonly xMm: number;
  readonly yMm: number;
  readonly fitsBed: boolean;
}

export interface FdmPlateLayoutResult {
  readonly items: readonly PlacedFdmPlateObject[];
  readonly allFit: boolean;
  readonly usedWidthMm: number;
  readonly usedDepthMm: number;
}

/** Shelf-pack multiple 3D print parts onto a build plate centered on `(bedX/2, bedY/2)`. */
export function packFdmBuildPlate(
  parts: readonly FdmPlateObjectSpec[],
  bed: { readonly bedX: number; readonly bedY: number; readonly bedZ: number },
  gapMm = 8,
): FdmPlateLayoutResult {
  const sorted = [...parts].sort((a, b) => b.depthMm - a.depthMm || b.widthMm - a.widthMm);
  const placed: PlacedFdmPlateObject[] = [];

  let cursorX = gapMm;
  let cursorY = gapMm;
  let rowHeight = 0;
  let maxX = 0;
  let maxY = 0;
  let allFit = true;

  for (const part of sorted) {
    const w = Math.max(1, part.widthMm);
    const d = Math.max(1, part.depthMm);
    const h = Math.max(0.2, part.heightMm);

    if (cursorX + w + gapMm > bed.bedX && cursorX > gapMm) {
      cursorX = gapMm;
      cursorY += rowHeight + gapMm;
      rowHeight = 0;
    }

    const fitsBed =
      cursorX + w <= bed.bedX - gapMm + 1e-3 &&
      cursorY + d <= bed.bedY - gapMm + 1e-3 &&
      h <= bed.bedZ + 1e-3;
    if (!fitsBed) allFit = false;

    placed.push({
      ...part,
      xMm: Math.round((cursorX + w / 2) * 10) / 10,
      yMm: Math.round((cursorY + d / 2) * 10) / 10,
      fitsBed,
    });

    cursorX += w + gapMm;
    rowHeight = Math.max(rowHeight, d);
    maxX = Math.max(maxX, cursorX);
    maxY = Math.max(maxY, cursorY + rowHeight + gapMm);
  }

  return {
    items: placed,
    allFit,
    usedWidthMm: Math.round(maxX * 10) / 10,
    usedDepthMm: Math.round(maxY * 10) / 10,
  };
}
