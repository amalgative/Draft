import type { Point } from "../geometry/vec";
import { makeLine, makePolyline, makeText, type Entity } from "./entity";

export const TITLEBLOCK_GENERATED_BY = "titleblock:sheet";

export type TitleblockLayout = "right" | "bottom";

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

  if (config.layout === "right") {
    const stripW = Math.min(innerW * 0.22, Math.max(innerW * 0.14, minDim * 0.18));
    const sx = right - stripW;
    const padX = stripW * 0.06;

    // Strip inner left border
    segments.push({ a: { x: sx, y: bottom }, b: { x: sx, y: top } });

    // Row splits measured downward from top
    const fractions = [0.22, 0.44, 0.64, 0.78, 0.90];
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
