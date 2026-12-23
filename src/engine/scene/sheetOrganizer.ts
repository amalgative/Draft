import type { Drawing } from "./drawing";
import { makeCircle, makeLine, makeText, type Entity, type ViewportEntity } from "./entity";
import { formatScale, type Layout, type PaperSize, type SpaceId } from "./layout";
import type { Command } from "../commands/history";
import { historyFor } from "../commands/historyFor";
import { t } from "../../i18n/t";

export const SHEET_INDEX_GENERATED_BY = "sheet:index";

export function vpTitleGeneratedBy(vpId: string): string {
  return `sheet:vptitle:${vpId}`;
}

export interface BatchRenumberEntry {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/**
 * Plan deterministic sheet renumbering (e.g. prefix `"A"`, start `101`, pad `0` -> `A101`, `A102`, ...).
 */
export function planBatchRenumber(
  layouts: readonly Layout[],
  prefix: string,
  startNumber: number,
  padWidth = 0,
): readonly BatchRenumberEntry[] {
  const safePrefix = prefix.trim();
  const base = Number.isFinite(startNumber) ? Math.max(0, Math.round(startNumber)) : 1;
  const pad = Math.max(0, Math.round(padWidth));
  return layouts.map((layout, idx) => {
    const num = String(base + idx);
    const formatted = pad > 0 ? num.padStart(pad, "0") : num;
    return {
      id: layout.id,
      from: layout.name,
      to: `${safePrefix}${formatted}`,
    };
  });
}

export interface SheetIndexOptions {
  readonly originX?: number;
  readonly originY?: number;
  readonly width?: number;
  readonly rowHeight?: number;
  readonly idPrefix?: string;
}

/**
 * Build a crisp `SHEET # | TITLE | SCALE | PAPER` index table tagged with
 * `generatedBy: SHEET_INDEX_GENERATED_BY` inside the sheet's upper-left printable area.
 */
export function buildSheetIndexEntities(
  layouts: readonly Layout[],
  paper: PaperSize,
  layerId: string,
  opts: SheetIndexOptions = {},
): Entity[] {
  const minDim = Math.min(paper.width, paper.height);
  const margin = Math.max(0.5, minDim * 0.04);
  const x0 = opts.originX ?? margin;
  const yTop = opts.originY ?? paper.height - margin;
  const tableW = opts.width ?? Math.min(paper.width * 0.52, Math.max(80, minDim * 0.65));
  const rowH = opts.rowHeight ?? Math.max(2.5, minDim * 0.024);
  const txtH = rowH * 0.42;
  const pad = tableW * 0.02;
  const idPrefix = opts.idPrefix ?? "sheetidx";

  const colFracs = [0.0, 0.24, 0.60, 0.80, 1.0];
  const totalRows = Math.max(1, layouts.length) + 1;
  const tableH = totalRows * rowH;
  const yBot = yTop - tableH;

  const tag = (e: Entity): Entity => ({
    ...e,
    generatedBy: SHEET_INDEX_GENERATED_BY,
  });

  const out: Entity[] = [];
  // Horizontal rules
  for (let r = 0; r <= totalRows; r++) {
    const yr = yTop - r * rowH;
    out.push(tag(makeLine(`${idPrefix}:h:${r}`, { x: x0, y: yr }, { x: x0 + tableW, y: yr }, layerId)));
  }
  // Vertical column dividers
  colFracs.forEach((f, c) => {
    const xc = x0 + tableW * f;
    out.push(tag(makeLine(`${idPrefix}:v:${c}`, { x: xc, y: yBot }, { x: xc, y: yTop }, layerId)));
  });

  // Header row
  const headers = ["SHEET #", "TITLE", "SCALE", "PAPER"];
  const hdrY = yTop - rowH * 0.5;
  headers.forEach((h, c) => {
    out.push(
      tag(
        makeText(`${idPrefix}:hdr:${c}`, { x: x0 + tableW * colFracs[c]! + pad, y: hdrY }, h, txtH, layerId, {
          vAlign: "middle",
          hAlign: "left",
        }),
      ),
    );
  });

  // Data rows
  layouts.forEach((l, i) => {
    const ry = yTop - rowH * (i + 1.5);
    const vps = [...l.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
    const uniqueScales = new Set(vps.map((v) => formatScale(v.scale)));
    const scaleText =
      uniqueScales.size === 0 ? "-" : uniqueScales.size === 1 ? [...uniqueScales][0]! : "VAR";
    const paperText = `${Math.round(l.paper.width)}x${Math.round(l.paper.height)}`;
    const cells = [l.name, l.name, scaleText, paperText];
    cells.forEach((val, c) => {
      out.push(
        tag(
          makeText(`${idPrefix}:r:${i}:${c}`, { x: x0 + tableW * colFracs[c]! + pad, y: ry }, val, txtH * 0.9, layerId, {
            vAlign: "middle",
            hAlign: "left",
          }),
        ),
      );
    });
  });

  return out;
}

/**
 * Build a circular detail bubble, horizontal divider, view title, and formatted scale
 * directly beneath a paper-space viewport's bottom edge.
 */
export function buildViewportTitleEntities(
  vp: ViewportEntity,
  index: number,
  title: string,
  scaleText: string,
  layerId: string,
): Entity[] {
  const gen = vpTitleGeneratedBy(vp.id);
  const tag = (e: Entity): Entity => ({ ...e, generatedBy: gen });
  const r = Math.max(0.18, Math.min(vp.height * 0.08, vp.width * 0.06, 6));
  const leftX = vp.center.x - vp.width / 2;
  const botY = vp.center.y - vp.height / 2;
  const cy = botY - r * 1.9;
  const cx = leftX + r;
  const ruleStartX = cx + r;
  const ruleEndX = leftX + Math.min(vp.width, Math.max(r * 10, vp.width * 0.65));
  const titleH = r * 0.72;
  const scaleH = r * 0.54;
  const prefix = `vptitle:${vp.id}`;

  return [
    tag(makeCircle(`${prefix}:bubble`, { x: cx, y: cy }, r, layerId)),
    tag(
      makeText(`${prefix}:num`, { x: cx, y: cy }, String(index), r * 0.78, layerId, {
        hAlign: "center",
        vAlign: "middle",
      }),
    ),
    tag(makeLine(`${prefix}:rule`, { x: ruleStartX, y: cy }, { x: ruleEndX, y: cy }, layerId)),
    tag(
      makeText(`${prefix}:title`, { x: ruleStartX + r * 0.35, y: cy + titleH * 0.75 }, title, titleH, layerId, {
        hAlign: "left",
        vAlign: "middle",
      }),
    ),
    tag(
      makeText(`${prefix}:scale`, { x: ruleStartX + r * 0.35, y: cy - scaleH * 0.9 }, scaleText, scaleH, layerId, {
        hAlign: "left",
        vAlign: "middle",
      }),
    ),
  ];
}

export interface Rect2D {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface PaperSnapGuide {
  readonly axis: "x" | "y";
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

export interface PaperSnapResult {
  readonly dx: number;
  readonly dy: number;
  readonly guides: readonly PaperSnapGuide[];
}

/**
 * LayOut-style paper-space alignment/snap solver for viewport edges & centers
 * against printable sheet margins and sibling viewports.
 */
export function computePaperSnapGuides(
  moving: Rect2D,
  peers: readonly Rect2D[],
  printable: Rect2D,
  threshold: number,
): PaperSnapResult {
  const safeT = Math.max(0, threshold);
  const movX = [moving.minX, (moving.minX + moving.maxX) * 0.5, moving.maxX];
  const movY = [moving.minY, (moving.minY + moving.maxY) * 0.5, moving.maxY];

  const targets = [printable, ...peers];

  let bestDx = 0;
  let bestAbsX = safeT + 1e-9;
  let guideX: PaperSnapGuide | null = null;

  let bestDy = 0;
  let bestAbsY = safeT + 1e-9;
  let guideY: PaperSnapGuide | null = null;

  for (const tgt of targets) {
    const tgtX = [tgt.minX, (tgt.minX + tgt.maxX) * 0.5, tgt.maxX];
    for (const mx of movX) {
      for (const tx of tgtX) {
        const delta = tx - mx;
        const abs = Math.abs(delta);
        if (abs <= safeT && abs < bestAbsX) {
          bestAbsX = abs;
          bestDx = delta;
          guideX = {
            axis: "x",
            at: tx,
            from: Math.min(moving.minY, tgt.minY),
            to: Math.max(moving.maxY, tgt.maxY),
          };
        }
      }
    }

    const tgtY = [tgt.minY, (tgt.minY + tgt.maxY) * 0.5, tgt.maxY];
    for (const my of movY) {
      for (const ty of tgtY) {
        const delta = ty - my;
        const abs = Math.abs(delta);
        if (abs <= safeT && abs < bestAbsY) {
          bestAbsY = abs;
          bestDy = delta;
          guideY = {
            axis: "y",
            at: ty,
            from: Math.min(moving.minX, tgt.minX),
            to: Math.max(moving.maxX, tgt.maxX),
          };
        }
      }
    }
  }

  const guides: PaperSnapGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { dx: bestDx, dy: bestDy, guides };
}

class SyncSheetIndexesCommand implements Command {
  readonly label: string;
  constructor(
    private readonly drawing: Drawing,
    private readonly deltas: readonly { readonly spaceId: SpaceId; readonly prev: readonly Entity[]; readonly next: readonly Entity[] }[],
    label: string,
  ) {
    this.label = label;
  }
  do(): void {
    for (const d of this.deltas) {
      const sp = this.drawing.layout(d.spaceId)?.space;
      if (sp && d.prev.length > 0) sp.remove(d.prev.map((e) => e.id));
      if (d.next.length > 0) this.drawing.addManyTo(d.spaceId, d.next);
    }
  }
  undo(): void {
    for (const d of this.deltas) {
      const sp = this.drawing.layout(d.spaceId)?.space;
      if (sp && d.next.length > 0) sp.remove(d.next.map((e) => e.id));
      if (d.prev.length > 0) this.drawing.addManyTo(d.spaceId, d.prev);
    }
  }
}

/**
 * Refresh every existing Sheet Index table across all layouts (or insert one on the
 * active layout if none exists yet) in a single undoable command.
 */
export function syncSheetIndexOnAllLayouts(drawing: Drawing): { readonly updatedLayouts: number } {
  const layouts = drawing.layouts();
  if (layouts.length === 0) return { updatedLayouts: 0 };

  const targets = layouts.filter((l) =>
    [...l.space.all()].some((e) => e.generatedBy === SHEET_INDEX_GENERATED_BY),
  );
  const chosen = targets.length > 0
    ? targets
    : [drawing.layout(drawing.activeSpace) ?? layouts[0]!];

  const deltas = chosen.map((layout) => {
    const prev = [...layout.space.all()].filter((e) => e.generatedBy === SHEET_INDEX_GENERATED_BY);
    const next = buildSheetIndexEntities(layouts, layout.paper, drawing.activeLayer, {
      idPrefix: ["sheetidx", layout.id].join(":"),
    });
    return { spaceId: layout.id, prev, next };
  });

  historyFor(drawing).execute(
    new SyncSheetIndexesCommand(drawing, deltas, t("sheetPanel.org.syncIndex")),
  );
  return { updatedLayouts: deltas.length };
}
