import type { Point } from "../geometry/vec";
import { DEFAULT_APPEARANCE, makeLine, makePolyline, makeText, type Entity } from "./entity";
import type { Drawing } from "./drawing";
import type { SpaceId } from "./layout";
import type { Command } from "../commands/history";
import { historyFor } from "../commands/historyFor";
import { t } from "../../i18n/t";

export const TITLEBLOCK_GENERATED_BY = "titleblock:sheet";
export const REVISION_STAMP_GENERATED_BY = "sheet:revisionStamp";
export const WATERMARK_GENERATED_BY = "sheet:watermark";

export type TitleblockLayout = "right" | "bottom";

export interface TitleblockRevisionRow {
  readonly number: string;
  readonly date: string;
  readonly description: string;
  readonly issuedBy?: string;
}

export interface TitleblockConfig {
  readonly layout: TitleblockLayout;
  readonly paperWidth: number;
  readonly paperHeight: number;
  readonly margin?: number;
  readonly projectName: string;
  readonly projectNumber: string;
  readonly sheetNumber: string;
  readonly sheetTitle: string;
  readonly clientName: string;
  readonly scale: string;
  readonly drawnBy: string;
  readonly issueDate: string;
  readonly showRevisionSchedule?: boolean;
  readonly revisions?: readonly TitleblockRevisionRow[];
  readonly showZoneGrid?: boolean;
  readonly showNorthArrow?: boolean;
  readonly showScaleBar?: boolean;
  readonly firmLogoText?: string;
}

export interface TitleblockSegment {
  readonly a: Point;
  readonly b: Point;
}

export interface TitleblockTextItem {
  readonly at: Point;
  readonly content: string;
  readonly height: number;
  readonly bold?: boolean;
  readonly wrapWidth?: number;
}

export interface TitleblockGeometry {
  readonly outerRect: readonly Point[];
  readonly segments: readonly TitleblockSegment[];
  readonly texts: readonly TitleblockTextItem[];
}

export function titleblockGeometry(config: TitleblockConfig): TitleblockGeometry {
  const w = Math.max(1, config.paperWidth);
  const h = Math.max(1, config.paperHeight);
  const minDim = Math.min(w, h);
  const margin = Math.max(0.05, Math.min(config.margin ?? minDim * 0.025, minDim * 0.15));

  const left = margin;
  const bottom = margin;
  const right = w - margin;
  const top = h - margin;
  const innerW = Math.max(0.5, right - left);
  const innerH = Math.max(0.5, top - bottom);

  const outerRect: Point[] = [
    { x: left, y: bottom },
    { x: right, y: bottom },
    { x: right, y: top },
    { x: left, y: top },
  ];

  const segments: TitleblockSegment[] = [];
  const texts: TitleblockTextItem[] = [];

  const titleH = Math.max(0.08, Math.min(minDim * 0.022, innerH * 0.05));
  const bodyH = titleH * 0.72;
  const metaH = titleH * 0.58;

  const showRevs = Boolean(config.showRevisionSchedule) || (config.revisions?.length ?? 0) > 0;
  const revRows = (config.revisions ?? []).slice(-5);

  const pushRevTable = (x0: number, yTop: number, tblW: number, tblH: number) => {
    const rowCount = 6; // 1 header + up to 5 revision rows
    const rowH = tblH / rowCount;
    const revH = Math.max(metaH * 0.65, rowH * 0.42);
    const col1 = x0 + tblW * 0.16;
    const col2 = x0 + tblW * 0.42;
    const yBot = yTop - tblH;
    segments.push({ a: { x: x0, y: yTop }, b: { x: x0 + tblW, y: yTop } });
    segments.push({ a: { x: x0, y: yBot }, b: { x: x0 + tblW, y: yBot } });
    segments.push({ a: { x: x0, y: yBot }, b: { x: x0, y: yTop } });
    segments.push({ a: { x: x0 + tblW, y: yBot }, b: { x: x0 + tblW, y: yTop } });
    segments.push({ a: { x: col1, y: yBot }, b: { x: col1, y: yTop } });
    segments.push({ a: { x: col2, y: yBot }, b: { x: col2, y: yTop } });
    for (let r = 1; r < rowCount; r++) {
      const yr = yTop - rowH * r;
      segments.push({ a: { x: x0, y: yr }, b: { x: x0 + tblW, y: yr } });
    }
    const pad = tblW * 0.02;
    const hdrY = yTop - rowH * 0.5;
    texts.push({ at: { x: x0 + pad, y: hdrY }, content: "REV", height: revH, bold: true });
    texts.push({ at: { x: col1 + pad, y: hdrY }, content: "DATE", height: revH, bold: true });
    texts.push({ at: { x: col2 + pad, y: hdrY }, content: "DESCRIPTION", height: revH, bold: true });
    revRows.forEach((row, i) => {
      const ry = yTop - rowH * (i + 1.5);
      texts.push({ at: { x: x0 + pad, y: ry }, content: row.number, height: revH });
      texts.push({ at: { x: col1 + pad, y: ry }, content: row.date, height: revH });
      texts.push({
        at: { x: col2 + pad, y: ry },
        content: row.description,
        height: revH,
        wrapWidth: Math.max(1, x0 + tblW - col2 - pad * 2),
      });
    });
  };

  if (config.layout === "right") {
    const stripW = Math.min(innerW * 0.22, Math.max(innerW * 0.14, minDim * 0.18));
    const sx = right - stripW;
    const padX = stripW * 0.06;

    // Strip inner left border
    segments.push({ a: { x: sx, y: bottom }, b: { x: sx, y: top } });

    // Row splits measured downward from top
    const fractions = showRevs ? [0.18, 0.34, 0.54, 0.68, 0.80, 0.90] : [0.22, 0.44, 0.64, 0.78, 0.90];
    for (const f of fractions) {
      const y = top - innerH * f;
      segments.push({ a: { x: sx, y }, b: { x: right, y } });
    }

    const pushRow = (yTopFrac: number, yBotFrac: number, val: string, hTxt: number, bold = false) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      const yMid = top - innerH * ((yTopFrac + yBotFrac) * 0.5);
      texts.push({
        at: { x: sx + padX, y: yMid },
        content: trimmed,
        height: hTxt,
        bold,
        wrapWidth: Math.max(1, stripW - padX * 2),
      });
    };

    if (showRevs) {
      pushRow(0.0, 0.18, config.projectName, titleH, true);
      pushRow(0.18, 0.34, config.clientName, bodyH);
      pushRevTable(sx, top - innerH * 0.34, stripW, innerH * 0.20);
      pushRow(0.54, 0.68, config.sheetTitle, bodyH, true);
      pushRow(
        0.68,
        0.80,
        [config.projectNumber, config.scale].filter((v) => v.trim()).join("  ·  "),
        metaH,
      );
      pushRow(
        0.80,
        0.90,
        [config.drawnBy, config.issueDate].filter((v) => v.trim()).join("  ·  "),
        metaH,
      );
      pushRow(0.90, 1.0, config.sheetNumber, titleH * 1.15, true);
    } else {
      pushRow(0.0, 0.22, config.projectName, titleH, true);
      pushRow(0.22, 0.44, config.clientName, bodyH);
      pushRow(0.44, 0.64, config.sheetTitle, bodyH, true);
      pushRow(
        0.64,
        0.78,
        [config.projectNumber, config.scale].filter((v) => v.trim()).join("  ·  "),
        metaH,
      );
      pushRow(
        0.78,
        0.9,
        [config.drawnBy, config.issueDate].filter((v) => v.trim()).join("  ·  "),
        metaH,
      );
      pushRow(0.9, 1.0, config.sheetNumber, titleH * 1.15, true);
    }

    if (config.firmLogoText?.trim()) {
      const boxW = Math.min(stripW - padX * 2, minDim * 0.09);
      const boxH = Math.min(innerH * 0.08, boxW * 0.6);
      const lx = right - padX - boxW;
      const ly = top - innerH * 0.02 - boxH;
      segments.push(
        { a: { x: lx, y: ly }, b: { x: lx + boxW, y: ly } },
        { a: { x: lx + boxW, y: ly }, b: { x: lx + boxW, y: ly + boxH } },
        { a: { x: lx + boxW, y: ly + boxH }, b: { x: lx, y: ly + boxH } },
        { a: { x: lx, y: ly + boxH }, b: { x: lx, y: ly } },
      );
      texts.push({
        at: { x: lx + boxW * 0.14, y: ly + boxH * 0.35 },
        content: config.firmLogoText.trim().slice(0, 12),
        height: Math.max(metaH, boxH * 0.42),
        bold: true,
        wrapWidth: Math.max(1, boxW * 0.8),
      });
    }
  } else {
    const stripH = Math.min(innerH * 0.22, Math.max(innerH * 0.14, minDim * 0.15));
    const sy = bottom + stripH;
    const padX = innerW * 0.012;

    // Strip inner top border
    segments.push({ a: { x: left, y: sy }, b: { x: right, y: sy } });

    const colFracs = [0.30, 0.55, 0.78, 0.90];
    for (const f of colFracs) {
      const x = left + innerW * f;
      segments.push({ a: { x, y: bottom }, b: { x, y: sy } });
    }
    const midY = bottom + stripH * 0.5;
    segments.push({ a: { x: left + innerW * 0.55, y: midY }, b: { x: left + innerW * 0.90, y: midY } });

    const pushCol = (f0: number, f1: number, yCenter: number, val: string, hTxt: number, bold = false) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      const colW = innerW * (f1 - f0);
      texts.push({
        at: { x: left + innerW * f0 + padX, y: yCenter },
        content: trimmed,
        height: hTxt,
        bold,
        wrapWidth: Math.max(1, colW - padX * 2),
      });
    };

    pushCol(0.0, 0.30, midY, config.projectName, titleH, true);
    pushCol(0.30, 0.55, midY, [config.sheetTitle, config.clientName].filter((s) => s.trim()).join(" — "), bodyH, true);
    pushCol(0.55, 0.78, bottom + stripH * 0.74, config.projectNumber, metaH);
    pushCol(0.55, 0.78, bottom + stripH * 0.26, config.scale, metaH);
    pushCol(0.78, 0.90, bottom + stripH * 0.74, config.drawnBy, metaH);
    pushCol(0.78, 0.90, bottom + stripH * 0.26, config.issueDate, metaH);
    pushCol(0.90, 1.0, midY, config.sheetNumber, titleH * 1.15, true);

    if (showRevs) {
      const tblW = Math.min(innerW * 0.36, 180);
      const tblH = Math.min(innerH * 0.22, stripH * 1.15);
      pushRevTable(right - tblW, sy + tblH, tblW, tblH);
    }
  }

  // Border Zone Grid (A-D / 1-6)
  if (config.showZoneGrid) {
    const band = Math.max(metaH * 1.35, minDim * 0.018);
    const zLeft = Math.max(0.05, left - band);
    const zRight = Math.min(w - 0.05, right + band);
    const zBot = Math.max(0.05, bottom - band);
    const zTop = Math.min(h - 0.05, top + band);
    // Outer zone grid frame
    segments.push({ a: { x: zLeft, y: zBot }, b: { x: zRight, y: zBot } });
    segments.push({ a: { x: zRight, y: zBot }, b: { x: zRight, y: zTop } });
    segments.push({ a: { x: zRight, y: zTop }, b: { x: zLeft, y: zTop } });
    segments.push({ a: { x: zLeft, y: zTop }, b: { x: zLeft, y: zBot } });
    const cols = 6;
    const rows = 4;
    const zH = Math.max(0.08, Math.min(metaH * 0.85, band * 0.65));
    for (let c = 1; c < cols; c++) {
      const x = left + (innerW * c) / cols;
      segments.push({ a: { x, y: top }, b: { x, y: zTop } });
      segments.push({ a: { x, y: zBot }, b: { x, y: bottom } });
    }
    for (let c = 0; c < cols; c++) {
      const cx = left + (innerW * (c + 0.5)) / cols;
      const lbl = String(c + 1);
      texts.push({ at: { x: cx, y: (top + zTop) * 0.5 }, content: lbl, height: zH, bold: true });
      texts.push({ at: { x: cx, y: (zBot + bottom) * 0.5 }, content: lbl, height: zH, bold: true });
    }
    for (let r = 1; r < rows; r++) {
      const y = bottom + (innerH * r) / rows;
      segments.push({ a: { x: zLeft, y }, b: { x: left, y } });
      segments.push({ a: { x: right, y }, b: { x: zRight, y } });
    }
    const rowLetters = ["D", "C", "B", "A"];
    for (let r = 0; r < rows; r++) {
      const ry = bottom + (innerH * (r + 0.5)) / rows;
      const lbl = rowLetters[r] ?? String(r + 1);
      texts.push({ at: { x: (zLeft + left) * 0.5, y: ry }, content: lbl, height: zH, bold: true });
      texts.push({ at: { x: (right + zRight) * 0.5, y: ry }, content: lbl, height: zH, bold: true });
    }
  }

  // Vector North Arrow stamp (placed neatly above bottom-left or top-left of titleblock strip)
  if (config.showNorthArrow) {
    const r = Math.max(metaH * 1.1, minDim * 0.022);
    const cx = config.layout === "right" ? right - Math.min(innerW * 0.22, Math.max(innerW * 0.14, minDim * 0.18)) - r * 2.2 : left + r * 2.0;
    const cy = config.layout === "right" ? bottom + r * 2.0 : bottom + Math.min(innerH * 0.22, Math.max(innerH * 0.14, minDim * 0.15)) + r * 2.0;
    const segs = 16;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      segments.push({
        a: { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) },
        b: { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) },
      });
    }
    // Arrowhead pointing straight up (+Y)
    segments.push({ a: { x: cx, y: cy - r * 0.85 }, b: { x: cx, y: cy + r * 0.95 } });
    segments.push({ a: { x: cx, y: cy + r * 0.95 }, b: { x: cx - r * 0.38, y: cy - r * 0.25 } });
    segments.push({ a: { x: cx, y: cy + r * 0.95 }, b: { x: cx + r * 0.38, y: cy - r * 0.25 } });
    segments.push({ a: { x: cx - r * 0.38, y: cy - r * 0.25 }, b: { x: cx + r * 0.38, y: cy - r * 0.25 } });
    texts.push({ at: { x: cx - r * 0.25, y: cy + r * 1.4 }, content: "N", height: Math.max(metaH * 0.9, r * 0.55), bold: true });
  }

  // Alternating 4-segment Graphic Scale Bar stamp
  if (config.showScaleBar) {
    const barW = Math.min(innerW * 0.22, Math.max(minDim * 0.16, 40));
    const barH = Math.max(metaH * 0.48, minDim * 0.008);
    const x0 = config.layout === "right" ? left + barH * 2.5 : left + barW * 0.35;
    const y0 = config.layout === "right" ? bottom + barH * 2.5 : bottom + Math.min(innerH * 0.22, Math.max(innerH * 0.14, minDim * 0.15)) + barH * 2.2;
    const parts = 4;
    const segW = barW / parts;
    // Outer bar box & dividers
    segments.push({ a: { x: x0, y: y0 }, b: { x: x0 + barW, y: y0 } });
    segments.push({ a: { x: x0, y: y0 + barH }, b: { x: x0 + barW, y: y0 + barH } });
    for (let i = 0; i <= parts; i++) {
      const xi = x0 + segW * i;
      segments.push({ a: { x: xi, y: y0 }, b: { x: xi, y: y0 + barH * 1.3 } });
    }
    // Diagonal hatch lines across alternating segments (0 and 2)
    for (const sIdx of [0, 2]) {
      const sx = x0 + segW * sIdx;
      for (let d = 0.2; d <= 0.85; d += 0.2) {
        segments.push({
          a: { x: sx + segW * d, y: y0 },
          b: { x: sx + segW * d, y: y0 + barH },
        });
      }
      segments.push({ a: { x: sx, y: y0 + barH * 0.5 }, b: { x: sx + segW, y: y0 + barH * 0.5 } });
    }
    const lblH = Math.max(metaH * 0.7, barH * 0.9);
    const scaleLbl = config.scale.trim() || "1:1";
    texts.push({ at: { x: x0, y: y0 + barH * 2.1 }, content: scaleLbl, height: lblH, bold: true });
    texts.push({ at: { x: x0, y: y0 - lblH * 0.8 }, content: "0", height: lblH * 0.8 });
    texts.push({ at: { x: x0 + barW * 0.5, y: y0 - lblH * 0.8 }, content: "2", height: lblH * 0.8 });
    texts.push({ at: { x: x0 + barW, y: y0 - lblH * 0.8 }, content: "4", height: lblH * 0.8 });
  }

  return { outerRect, segments, texts };
}

export function buildTitleblockEntities(
  config: TitleblockConfig,
  layerId: string,
  idPrefix = "tb",
): Entity[] {
  const geom = titleblockGeometry(config);
  const tag = (e: Entity): Entity => ({
    ...e,
    generatedBy: TITLEBLOCK_GENERATED_BY,
  });

  const out: Entity[] = [];
  out.push(
    tag(
      makePolyline(
        `${idPrefix}:border`,
        geom.outerRect.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        true,
        layerId,
      ),
    ),
  );
  geom.segments.forEach((seg, idx) => {
    out.push(tag(makeLine(`${idPrefix}:seg:${idx}`, seg.a, seg.b, layerId)));
  });
  geom.texts.forEach((txt, idx) => {
    out.push(
      tag(
        makeText(`${idPrefix}:txt:${idx}`, txt.at, txt.content, txt.height, layerId, {
          vAlign: "middle",
          hAlign: "left",
          ...(txt.wrapWidth !== undefined ? { wrapWidth: txt.wrapWidth } : {}),
        }),
      ),
    );
  });
  return out;
}

/** Build a titleblock-aligned revision issue stamp near the bottom-right corner of a sheet. */
export function buildRevisionStampEntities(
  paperWidth: number,
  paperHeight: number,
  revCode: string,
  issueDate: string,
  note: string,
  layerId: string,
  idPrefix = "revstamp",
): Entity[] {
  const w = Math.max(10, paperWidth);
  const h = Math.max(10, paperHeight);
  const minDim = Math.min(w, h);
  const margin = Math.max(0.5, minDim * 0.025);
  const boxW = Math.min(w * 0.24, Math.max(minDim * 0.16, 48));
  const boxH = Math.min(h * 0.09, Math.max(minDim * 0.055, 16));
  const x1 = w - margin;
  const x0 = x1 - boxW;
  const y0 = margin + boxH * 0.2;
  const y1 = y0 + boxH;
  const lineH = Math.max(1.2, boxH * 0.24);
  const label = [revCode.trim() || "REV", issueDate.trim()].filter(Boolean).join(" · ");
  const sub = note.trim();
  const tag = (e: Entity): Entity => ({
    ...e,
    ...DEFAULT_APPEARANCE,
    color: "#ef4444",
    generatedBy: REVISION_STAMP_GENERATED_BY,
  });
  const out: Entity[] = [
    tag(
      makePolyline(
        `${idPrefix}:box`,
        [
          { x: x0, y: y0, bulge: 0 },
          { x: x1, y: y0, bulge: 0 },
          { x: x1, y: y1, bulge: 0 },
          { x: x0, y: y1, bulge: 0 },
        ],
        true,
        layerId,
      ),
    ),
    tag(
      makeText(
        `${idPrefix}:hdr`,
        { x: x0 + boxW * 0.06, y: y1 - boxH * 0.34 },
        label,
        lineH,
        layerId,
        { vAlign: "middle", hAlign: "left" },
      ),
    ),
  ];
  if (sub) {
    out.push(
      tag(
        makeText(
          `${idPrefix}:note`,
          { x: x0 + boxW * 0.06, y: y0 + boxH * 0.28 },
          sub,
          lineH * 0.8,
          layerId,
          { vAlign: "middle", hAlign: "left", wrapWidth: Math.max(1, boxW * 0.88) },
        ),
      ),
    );
  }
  return out;
}

interface LayoutBatchDelta {
  readonly spaceId: SpaceId;
  readonly prev: readonly Entity[];
  readonly next: readonly Entity[];
}

class BatchLayoutsEntitiesCommand implements Command {
  readonly label: string;
  constructor(
    private readonly drawing: Drawing,
    private readonly deltas: readonly LayoutBatchDelta[],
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

/** Apply a titleblock configuration to every sheet layout in a single undoable command. */
export function applyTitleblockToAllLayouts(
  drawing: Drawing,
  baseCfg: TitleblockConfig,
  layerId: string,
): number {
  const layouts = drawing.layouts();
  if (layouts.length === 0) return 0;
  const deltas: LayoutBatchDelta[] = layouts.map((layout) => {
    const prev = [...layout.space.all()].filter((e) => e.generatedBy === TITLEBLOCK_GENERATED_BY);
    const next = buildTitleblockEntities(
      {
        ...baseCfg,
        paperWidth: layout.paper.width,
        paperHeight: layout.paper.height,
        sheetNumber: layout.name,
        sheetTitle: layout.name,
      },
      layerId,
      `tb:${layout.id}`,
    );
    return { spaceId: layout.id, prev, next };
  });
  historyFor(drawing).execute(
    new BatchLayoutsEntitiesCommand(drawing, deltas, t("sheetPanel.batch.applyTbAll")),
  );
  return deltas.length;
}

/** Stamp a revision issue badge onto every sheet layout in a single undoable command. */
export function stampRevisionOnAllLayouts(
  drawing: Drawing,
  revCode: string,
  issueDate: string,
  note: string,
  layerId: string,
): number {
  const layouts = drawing.layouts();
  if (layouts.length === 0) return 0;
  const deltas: LayoutBatchDelta[] = layouts.map((layout) => {
    const prev = [...layout.space.all()].filter((e) => e.generatedBy === REVISION_STAMP_GENERATED_BY);
    const next = buildRevisionStampEntities(
      layout.paper.width,
      layout.paper.height,
      revCode,
      issueDate,
      note,
      layerId,
      `revstamp:${layout.id}`,
    );
    return { spaceId: layout.id, prev, next };
  });
  historyFor(drawing).execute(
    new BatchLayoutsEntitiesCommand(drawing, deltas, t("sheetPanel.batch.stampAll")),
  );
  return deltas.length;
}

/** Build a diagonal sheet watermark entity (e.g. PRELIMINARY / FOR PERMIT). */
export function buildWatermarkEntities(
  paperWidth: number,
  paperHeight: number,
  text: string,
  layerId: string,
  idPrefix = "wm",
): Entity[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const minDim = Math.min(paperWidth, paperHeight);
  const h = Math.max(0.4, minDim * 0.065);
  const cx = paperWidth * 0.22;
  const cy = paperHeight * 0.34;
  return [
    {
      ...makeText([idPrefix, "text"].join(":"), { x: cx, y: cy }, trimmed, h, layerId, { rotation: Math.PI / 6 }),
      ...DEFAULT_APPEARANCE,
      color: "#94a3b8",
      generatedBy: WATERMARK_GENERATED_BY,
    },
  ];
}

/** Apply (or clear when blank) a diagonal watermark across every sheet layout undoably. */
export function applyWatermarkToAllLayouts(
  drawing: Drawing,
  text: string,
  layerId: string,
): number {
  const layouts = drawing.layouts();
  if (layouts.length === 0) return 0;
  const deltas: LayoutBatchDelta[] = layouts.map((layout) => {
    const prev = [...layout.space.all()].filter((e) => e.generatedBy === WATERMARK_GENERATED_BY);
    const next = buildWatermarkEntities(
      layout.paper.width,
      layout.paper.height,
      text,
      layerId,
      ["wm", layout.id].join(":"),
    );
    return { spaceId: layout.id, prev, next };
  });
  historyFor(drawing).execute(
    new BatchLayoutsEntitiesCommand(drawing, deltas, t("sheetPanel.batch.watermarkApply")),
  );
  return deltas.length;
}
