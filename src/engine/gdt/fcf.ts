import type { Command, History } from "../commands/history";
import { BY_BLOCK, type ArcEntity, type BlockRefEntity, type CircleEntity, type Entity, type LineEntity, type TextEntity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import type { BlockDefinition } from "../scene/block";
import { t } from "../../i18n/t";

/** All 14 ASME Y14.5-2018 geometric characteristic symbols. */
export const GDT_SYMBOLS = [
  "straightness",
  "flatness",
  "circularity",
  "cylindricity",
  "profileLine",
  "profileSurface",
  "angularity",
  "perpendicularity",
  "parallelism",
  "position",
  "concentricity",
  "symmetry",
  "circularRunout",
  "totalRunout",
] as const;

export type GdtSymbol = (typeof GDT_SYMBOLS)[number];

export type MaterialModifier = "M" | "L" | "S";

export interface FcfRow {
  readonly symbol: GdtSymbol;
  readonly diameter?: boolean;
  readonly tolerance: string;
  readonly modifier?: MaterialModifier;
  readonly datum1?: string;
  readonly datum1Mod?: MaterialModifier;
  readonly datum2?: string;
  readonly datum2Mod?: MaterialModifier;
  readonly datum3?: string;
  readonly datum3Mod?: MaterialModifier;
}

export interface FcfSpec {
  readonly rows: readonly FcfRow[];
  readonly height?: number;
}

const DXF_SYMBOL_TO_GDT: Readonly<Record<string, GdtSymbol>> = {
  u: "straightness",
  c: "flatness",
  e: "circularity",
  g: "cylindricity",
  k: "profileLine",
  d: "profileSurface",
  a: "angularity",
  b: "perpendicularity",
  f: "parallelism",
  j: "position",
  r: "concentricity",
  i: "symmetry",
  h: "circularRunout",
  t: "totalRunout",
};

const GDT_TO_DXF_SYMBOL: Readonly<Record<GdtSymbol, string>> = Object.fromEntries(
  Object.entries(DXF_SYMBOL_TO_GDT).map(([code, sym]) => [sym, code]),
) as Record<GdtSymbol, string>;

function makeLine(
  id: string,
  layerId: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): LineEntity {
  return {
    id,
    layerId,
    color: BY_BLOCK,
    lineweight: BY_BLOCK,
    linetype: BY_BLOCK,
    type: "line",
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
  };
}

function makeCircle(
  id: string,
  layerId: string,
  cx: number,
  cy: number,
  radius: number,
): CircleEntity {
  return {
    id,
    layerId,
    color: BY_BLOCK,
    lineweight: BY_BLOCK,
    linetype: BY_BLOCK,
    type: "circle",
    center: { x: cx, y: cy },
    radius,
  };
}

function makeArc(
  id: string,
  layerId: string,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
): ArcEntity {
  return {
    id,
    layerId,
    color: BY_BLOCK,
    lineweight: BY_BLOCK,
    linetype: BY_BLOCK,
    type: "arc",
    center: { x: cx, y: cy },
    radius,
    startAngle,
    endAngle,
  };
}

function makeText(
  id: string,
  layerId: string,
  styleId: string,
  x: number,
  y: number,
  height: number,
  content: string,
): TextEntity {
  return {
    id,
    layerId,
    color: BY_BLOCK,
    lineweight: BY_BLOCK,
    linetype: BY_BLOCK,
    type: "text",
    at: { x, y },
    rotation: 0,
    height,
    content,
    styleId,
    hAlign: "center",
    vAlign: "middle",
  };
}

/**
 * Draw one ASME Y14.5 geometric characteristic symbol as pure vector primitives
 * centered at `(cx, cy)` with nominal box span `s`.
 */
export function drawGdtSymbolPrimitives(
  symbol: GdtSymbol,
  cx: number,
  cy: number,
  s: number,
  layerId: string,
  nextId: () => string,
): Entity[] {
  const r = s * 0.42;
  const line = (dx1: number, dy1: number, dx2: number, dy2: number) =>
    makeLine(nextId(), layerId, cx + dx1, cy + dy1, cx + dx2, cy + dy2);

  switch (symbol) {
    case "straightness":
      return [line(-s * 0.45, 0, s * 0.45, 0)];

    case "flatness": {
      const w = s * 0.34;
      const h = s * 0.28;
      const lean = s * 0.14;
      return [
        line(-w - lean, -h, w - lean, -h),
        line(w - lean, -h, w + lean, h),
        line(w + lean, h, -w + lean, h),
        line(-w + lean, h, -w - lean, -h),
      ];
    }

    case "circularity":
      return [makeCircle(nextId(), layerId, cx, cy, r)];

    case "cylindricity": {
      const cr = s * 0.26;
      const dx = s * 0.32;
      const dy = s * 0.38;
      return [
        makeCircle(nextId(), layerId, cx, cy, cr),
        line(-dx - s * 0.14, -dy, -dx + s * 0.14, dy),
        line(dx - s * 0.14, -dy, dx + s * 0.14, dy),
      ];
    }

    case "profileLine":
      return [makeArc(nextId(), layerId, cx, cy - s * 0.16, s * 0.4, 0, Math.PI)];

    case "profileSurface": {
      const rad = s * 0.4;
      const baseY = -s * 0.18;
      return [
        makeArc(nextId(), layerId, cx, cy + baseY, rad, 0, Math.PI),
        line(-rad, baseY, rad, baseY),
      ];
    }

    case "angularity": {
      const w = s * 0.38;
      const h = s * 0.34;
      return [
        line(-w, -h, w, -h),
        line(-w, -h, w * 0.65, h),
      ];
    }

    case "perpendicularity":
      return [
        line(-s * 0.38, -s * 0.34, s * 0.38, -s * 0.34),
        line(0, -s * 0.34, 0, s * 0.38),
      ];

    case "parallelism": {
      const sep = s * 0.16;
      const lean = s * 0.16;
      const h = s * 0.36;
      return [
        line(-sep - lean, -h, -sep + lean, h),
        line(sep - lean, -h, sep + lean, h),
      ];
    }

    case "position":
      return [
        makeCircle(nextId(), layerId, cx, cy, s * 0.3),
        line(-s * 0.46, 0, s * 0.46, 0),
        line(0, -s * 0.46, 0, s * 0.46),
      ];

    case "concentricity":
      return [
        makeCircle(nextId(), layerId, cx, cy, s * 0.42),
        makeCircle(nextId(), layerId, cx, cy, s * 0.22),
      ];

    case "symmetry":
      return [
        line(-s * 0.22, s * 0.22, s * 0.22, s * 0.22),
        line(-s * 0.44, 0, s * 0.44, 0),
        line(-s * 0.22, -s * 0.22, s * 0.22, -s * 0.22),
      ];

    case "circularRunout": {
      const x1 = -s * 0.28;
      const y1 = -s * 0.32;
      const x2 = s * 0.3;
      const y2 = s * 0.32;
      const barb = s * 0.16;
      return [
        line(x1, y1, x2, y2),
        line(x2, y2, x2 - barb * 1.1, y2 - barb * 0.25),
        line(x2, y2, x2 - barb * 0.25, y2 - barb * 1.15),
      ];
    }

    case "totalRunout": {
      const dy = s * 0.32;
      const off = s * 0.17;
      const x1 = -s * 0.34;
      const x2 = s * 0.14;
      const x3 = -s * 0.04;
      const x4 = s * 0.44;
      const barb = s * 0.15;
      return [
        line(x1, -dy, x2, dy),
        line(x2, dy, x2 - barb, dy - barb * 0.25),
        line(x2, dy, x2 - barb * 0.25, dy - barb),
        line(x3, -dy, x4, dy),
        line(x4, dy, x4 - barb, dy - barb * 0.25),
        line(x4, dy, x4 - barb * 0.25, dy - barb),
        line(x1, -dy, x3 + off * 0.1, -dy),
      ];
    }
  }
}

function appendModifierCircle(
  entities: Entity[],
  cx: number,
  cy: number,
  textH: number,
  mod: MaterialModifier,
  layerId: string,
  styleId: string,
  nextId: () => string,
): void {
  const rad = textH * 0.62;
  entities.push(makeCircle(nextId(), layerId, cx, cy, rad));
  entities.push(makeText(nextId(), layerId, styleId, cx, cy, textH * 0.82, mod));
}

function measureTolCell(row: FcfRow, h: number): number {
  const prefix = row.diameter ? "Ø" : "";
  const label = `${prefix}${row.tolerance}`;
  const modW = row.modifier ? h * 1.55 : 0;
  return Math.max(h * 2.2, label.length * h * 0.72 + modW + h * 0.9);
}

function measureDatumCell(datum: string | undefined, mod: MaterialModifier | undefined, h: number): number {
  if (!datum) return 0;
  const modW = mod ? h * 1.55 : 0;
  return Math.max(h * 2.0, datum.length * h * 0.75 + modW + h * 0.8);
}

export interface FcfDimensions {
  readonly width: number;
  readonly height: number;
}

/** Compute overall width and height of a Feature Control Frame. */
export function measureFcfFrame(spec: FcfSpec): FcfDimensions {
  const h = spec.height ?? 0.125;
  const rowH = h * 2.0;
  const symW = rowH;
  let tolW = 0;
  let d1W = 0;
  let d2W = 0;
  let d3W = 0;
  for (const r of spec.rows) {
    tolW = Math.max(tolW, measureTolCell(r, h));
    d1W = Math.max(d1W, measureDatumCell(r.datum1, r.datum1Mod, h));
    d2W = Math.max(d2W, measureDatumCell(r.datum2, r.datum2Mod, h));
    d3W = Math.max(d3W, measureDatumCell(r.datum3, r.datum3Mod, h));
  }
  return {
    width: symW + tolW + d1W + d2W + d3W,
    height: Math.max(1, spec.rows.length) * rowH,
  };
}

/**
 * Build pure vector border, GD&T symbol primitives, text compartments, and
 * circled material modifiers in block-local coordinates anchored at `(0, 0)`
 * bottom-left.
 */
export function buildFcfBlockEntities(
  spec: FcfSpec,
  nextId: () => string,
  layerId = "0",
  styleId = "Standard",
): Entity[] {
  const rows = spec.rows.length > 0 ? spec.rows : [{ symbol: "position" as const, tolerance: "0.05" }];
  const h = spec.height ?? 0.125;
  const rowH = h * 2.0;
  const symW = rowH;

  let tolW = 0;
  let d1W = 0;
  let d2W = 0;
  let d3W = 0;
  for (const r of rows) {
    tolW = Math.max(tolW, measureTolCell(r, h));
    d1W = Math.max(d1W, measureDatumCell(r.datum1, r.datum1Mod, h));
    d2W = Math.max(d2W, measureDatumCell(r.datum2, r.datum2Mod, h));
    d3W = Math.max(d3W, measureDatumCell(r.datum3, r.datum3Mod, h));
  }

  const totalW = symW + tolW + d1W + d2W + d3W;
  const totalH = rows.length * rowH;
  const out: Entity[] = [];

  // Outer perimeter & horizontal row separators.
  out.push(makeLine(nextId(), layerId, 0, 0, totalW, 0));
  out.push(makeLine(nextId(), layerId, 0, totalH, totalW, totalH));
  out.push(makeLine(nextId(), layerId, 0, 0, 0, totalH));
  out.push(makeLine(nextId(), layerId, totalW, 0, totalW, totalH));
  for (let i = 1; i < rows.length; i++) {
    const y = totalH - i * rowH;
    out.push(makeLine(nextId(), layerId, 0, y, totalW, y));
  }

  // Column divider X boundaries.
  const colEdges: number[] = [symW, symW + tolW];
  if (d1W > 0) colEdges.push(symW + tolW + d1W);
  if (d2W > 0) colEdges.push(symW + tolW + d1W + d2W);
  for (let i = 0; i < colEdges.length; i++) {
    const x = colEdges[i]!;
    if (x < totalW - 1e-6) {
      out.push(makeLine(nextId(), layerId, x, 0, x, totalH));
    }
  }

  // Per-row compartment contents.
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const cy = totalH - (i + 0.5) * rowH;

    // 1. Characteristic symbol
    out.push(
      ...drawGdtSymbolPrimitives(row.symbol, symW * 0.5, cy, h * 1.15, layerId, nextId),
    );

    // 2. Tolerance zone value (+ optional diameter + modifier circle)
    const tolLabel = (row.diameter ? "Ø" : "") + row.tolerance;
    const tolCx = row.modifier ? symW + (tolW - h * 1.45) * 0.5 : symW + tolW * 0.5;
    out.push(makeText(nextId(), layerId, styleId, tolCx, cy, h, tolLabel));
    if (row.modifier) {
      appendModifierCircle(
        out,
        symW + tolW - h * 0.85,
        cy,
        h * 0.85,
        row.modifier,
        layerId,
        styleId,
        nextId,
      );
    }

    // 3..5 Datums
    const datums: { x0: number; w: number; text?: string; mod?: MaterialModifier }[] = [
      { x0: symW + tolW, w: d1W, text: row.datum1, mod: row.datum1Mod },
      { x0: symW + tolW + d1W, w: d2W, text: row.datum2, mod: row.datum2Mod },
      { x0: symW + tolW + d1W + d2W, w: d3W, text: row.datum3, mod: row.datum3Mod },
    ];
    for (const dc of datums) {
      if (dc.w <= 0 || !dc.text) continue;
      const textCx = dc.mod ? dc.x0 + (dc.w - h * 1.45) * 0.5 : dc.x0 + dc.w * 0.5;
      out.push(makeText(nextId(), layerId, styleId, textCx, cy, h, dc.text));
      if (dc.mod) {
        appendModifierCircle(
          out,
          dc.x0 + dc.w - h * 0.85,
          cy,
          h * 0.85,
          dc.mod,
          layerId,
          styleId,
          nextId,
        );
      }
    }
  }

  return out;
}

/** Encode an `FcfSpec` into DXF `AcDbFcf` `%%v` string format. */
export function encodeFcfDxfString(spec: FcfSpec): string {
  const modToken = (m?: MaterialModifier) =>
    m ? `{\\Fgdt;${m.toLowerCase()}}` : "";
  return spec.rows
    .map((r) => {
      const sym = `{\\Fgdt;${GDT_TO_DXF_SYMBOL[r.symbol] ?? "j"}}`;
      const dia = r.diameter ? "{\\Fgdt;n}" : "";
      const tol = `${dia}${r.tolerance}${modToken(r.modifier)}`;
      const parts = [sym, tol];
      if (r.datum1) parts.push(`${r.datum1}${modToken(r.datum1Mod)}`);
      if (r.datum2) parts.push(`${r.datum2}${modToken(r.datum2Mod)}`);
      if (r.datum3) parts.push(`${r.datum3}${modToken(r.datum3Mod)}`);
      return parts.join("%%v");
    })
    .join("\n");
}

function parseDxfCellText(raw: string): { value: string; diameter: boolean; modifier?: MaterialModifier } {
  let diameter = false;
  let modifier: MaterialModifier | undefined;
  const cleaned = raw.replace(/\{\\Fgdt;([a-z])\}/gi, (_, code: string) => {
    const c = code.toLowerCase();
    if (c === "n") diameter = true;
    else if (c === "m") modifier = "M";
    else if (c === "l") modifier = "L";
    else if (c === "s") modifier = "S";
    return "";
  });
  return { value: cleaned.trim(), diameter, modifier };
}

/** Parse a DXF `AcDbFcf` `%%v` string back into an `FcfSpec`. */
export function parseFcfDxfString(raw: string): FcfSpec {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: FcfRow[] = lines.map((line) => {
    const cells = line.split("%%v");
    const symMatch = /\{\\Fgdt;([a-z])\}/i.exec(cells[0] ?? "");
    const symbol: GdtSymbol = (symMatch && DXF_SYMBOL_TO_GDT[symMatch[1]!.toLowerCase()]) || "position";
    const tolParsed = parseDxfCellText(cells[1] ?? "0.05");
    const d1 = cells[2] ? parseDxfCellText(cells[2]) : undefined;
    const d2 = cells[3] ? parseDxfCellText(cells[3]) : undefined;
    const d3 = cells[4] ? parseDxfCellText(cells[4]) : undefined;
    return {
      symbol,
      ...(tolParsed.diameter ? { diameter: true } : {}),
      tolerance: tolParsed.value || "0.05",
      ...(tolParsed.modifier ? { modifier: tolParsed.modifier } : {}),
      ...(d1?.value ? { datum1: d1.value, ...(d1.modifier ? { datum1Mod: d1.modifier } : {}) } : {}),
      ...(d2?.value ? { datum2: d2.value, ...(d2.modifier ? { datum2Mod: d2.modifier } : {}) } : {}),
      ...(d3?.value ? { datum3: d3.value, ...(d3.modifier ? { datum3Mod: d3.modifier } : {}) } : {}),
    };
  });
  return { rows: rows.length ? rows : [{ symbol: "position", tolerance: "0.05" }] };
}

/** Find next free `GDT_FCF_<n>` block definition name in `drawing`. */
export function nextFcfBlockName(drawing: Drawing): string {
  const taken = new Set(drawing.blocks().map((b) => b.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const candidate = `GDT_FCF_${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Create a named `GDT_FCF_<n>` block and insert a `BlockRefEntity` at `at`
 * inside a single undoable command (`label: "Tolerance"`).
 */
export function insertFcfBlock(
  drawing: Drawing,
  spec: FcfSpec,
  at: { x: number; y: number },
  nextId: () => string,
  history?: History,
): { def: BlockDefinition; ref: BlockRefEntity } {
  const name = nextFcfBlockName(drawing);
  const blockId = `block:${name}`;
  const layerId = drawing.activeLayer;
  const styleId = drawing.currentTextStyle.styleId;
  const entities = buildFcfBlockEntities(spec, nextId, "0", styleId);
  const def: BlockDefinition = {
    id: blockId,
    name,
    basePoint: { x: 0, y: 0 },
    entities,
  };
  const ref: BlockRefEntity = {
    id: nextId(),
    layerId,
    color: BY_BLOCK,
    lineweight: BY_BLOCK,
    linetype: BY_BLOCK,
    type: "blockref",
    definitionId: blockId,
    at: { x: at.x, y: at.y },
    rotation: 0,
    scale: { x: 1, y: 1 },
  };

  if (history) {
    const cmd: Command = {
      label: t("cmd.annotate.tolerance.title"),
      do: () => {
        drawing.setBlock(def);
        drawing.add(ref);
      },
      undo: () => {
        drawing.remove([ref.id]);
        drawing.deleteBlock(def.id);
      },
    };
    history.execute(cmd);
  } else {
    drawing.setBlock(def);
    drawing.add(ref);
  }

  return { def, ref };
}
