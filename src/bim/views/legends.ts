/**
 * Auto-Generated Door/Window & Wall Assembly Legends (Track 1 Phase 3).
 *
 * Pure geometry emitters returning standard Draft entities tagged with
 * `legend:openings` and `legend:walls` so legends stay decoupled from the engine.
 */

import { t } from "../../i18n/t";
import { makeLine, makeText, type Entity } from "../../engine/scene/entity";
import type { ElementModel } from "../element/model";
import { HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../element/opening";
import { readLayers } from "../element/wallType";

export const OPENING_LEGEND_OWNER = "legend:openings";
export const WALL_LEGEND_OWNER = "legend:walls";

const EMIT_LAYER = "0";

export interface OpeningLegendRow {
  readonly typeId: string;
  readonly category: "door" | "window";
  readonly name: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly count: number;
}

export function collectOpeningLegendRows(model: ElementModel): OpeningLegendRow[] {
  const counts = new Map<string, number>();
  for (const el of model.elements()) {
    if (el.category !== "door" && el.category !== "window") continue;
    counts.set(el.typeId, (counts.get(el.typeId) ?? 0) + 1);
  }
  const rows: OpeningLegendRow[] = [];
  for (const typ of model.types()) {
    if (typ.category !== "door" && typ.category !== "window") continue;
    const count = counts.get(typ.id) ?? 0;
    if (count === 0) continue;
    const widthMm = Number(typ.values[WIDTH_PARAMETER] ?? 900);
    const heightMm = Number(typ.values[HEIGHT_PARAMETER] ?? (typ.category === "window" ? 1200 : 2100));
    rows.push({
      typeId: typ.id,
      category: typ.category,
      name: typ.name,
      widthMm: Number.isFinite(widthMm) ? widthMm : 900,
      heightMm: Number.isFinite(heightMm) ? heightMm : 2100,
      count,
    });
  }
  return rows.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** Emit a graphical Door & Window Elevation Legend anchored at `(originX, originY)`. */
export function emitDoorWindowLegend(
  model: ElementModel,
  origin: { readonly x: number; readonly y: number },
  textHeight = 160,
): Entity[] {
  const rows = collectOpeningLegendRows(model);
  if (rows.length === 0) return [];
  const out: Entity[] = [];
  const padX = textHeight * 1.4;
  let cursorX = origin.x;
  const baselineY = origin.y;

  out.push({
    ...makeText("leg:open:title", { x: origin.x, y: origin.y + 2600 }, t("bim.legend.openingTitle"), textHeight * 1.25, EMIT_LAYER),
    generatedBy: OPENING_LEGEND_OWNER,
  } as Entity);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const w = Math.max(400, r.widthMm);
    const h = Math.max(400, r.heightMm);
    const y0 = r.category === "window" ? baselineY + 900 : baselineY;
    const p0 = { x: cursorX, y: y0 };
    const p1 = { x: cursorX + w, y: y0 };
    const p2 = { x: cursorX + w, y: y0 + h };
    const p3 = { x: cursorX, y: y0 + h };
    const id = `leg:open:${i}`;
    out.push({ ...makeLine(`${id}:0`, p0, p1, EMIT_LAYER), generatedBy: OPENING_LEGEND_OWNER } as Entity);
    out.push({ ...makeLine(`${id}:1`, p1, p2, EMIT_LAYER), generatedBy: OPENING_LEGEND_OWNER } as Entity);
    out.push({ ...makeLine(`${id}:2`, p2, p3, EMIT_LAYER), generatedBy: OPENING_LEGEND_OWNER } as Entity);
    out.push({ ...makeLine(`${id}:3`, p3, p0, EMIT_LAYER), generatedBy: OPENING_LEGEND_OWNER } as Entity);
    if (r.category === "window") {
      out.push({
        ...makeLine(`${id}:m`, { x: cursorX + w / 2, y: y0 }, { x: cursorX + w / 2, y: y0 + h }, EMIT_LAYER),
        generatedBy: OPENING_LEGEND_OWNER,
      } as Entity);
    } else {
      out.push({
        ...makeLine(`${id}:s`, p0, p2, EMIT_LAYER),
        linetype: "DASHED",
        generatedBy: OPENING_LEGEND_OWNER,
      } as Entity);
    }
    const label = r.name + " (" + Math.round(r.widthMm) + "×" + Math.round(r.heightMm) + ") ×" + r.count;
    out.push({
      ...makeText(`${id}:lbl`, { x: cursorX + w / 2, y: baselineY - textHeight * 1.4 }, label, textHeight * 0.75, EMIT_LAYER, {
        hAlign: "center",
        vAlign: "top",
      }),
      generatedBy: OPENING_LEGEND_OWNER,
    } as Entity);
    cursorX += w + Math.max(600, padX * 2.5);
  }
  return out;
}

export interface WallLegendRow {
  readonly typeId: string;
  readonly name: string;
  readonly totalThicknessMm: number;
  readonly layers: readonly { readonly material: string; readonly thickness: number; readonly fn: string }[];
}

export function collectWallLegendRows(model: ElementModel): WallLegendRow[] {
  const used = new Set(model.elementsOfCategory("wall").map((w) => w.typeId));
  const rows: WallLegendRow[] = [];
  for (const typ of model.types()) {
    if (typ.category !== "wall") continue;
    if (used.size > 0 && !used.has(typ.id)) continue;
    const rawLayers = readLayers(typ.values["layers"]).layers;
    const fallbackT = Number(typ.values["thickness"] ?? 200);
    const layers =
      rawLayers.length > 0
        ? rawLayers.map((l) => ({ material: l.material, thickness: l.thickness, fn: l.function }))
        : [{ material: typ.name, thickness: Number.isFinite(fallbackT) ? fallbackT : 200, fn: "structure" }];
    const totalThicknessMm = layers.reduce((acc, l) => acc + l.thickness, 0);
    rows.push({ typeId: typ.id, name: typ.name, totalThicknessMm, layers });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Emit a graphical Wall Assembly Legend anchored at `(originX, originY)`. */
export function emitWallAssemblyLegend(
  model: ElementModel,
  origin: { readonly x: number; readonly y: number },
  textHeight = 160,
): Entity[] {
  const rows = collectWallLegendRows(model);
  if (rows.length === 0) return [];
  const out: Entity[] = [];
  const rowStep = Math.max(900, textHeight * 5.2);
  const sampleW = 1400;
  let y = origin.y;

  out.push({
    ...makeText("leg:wall:title", { x: origin.x, y: y + textHeight * 2.2 }, t("bim.legend.wallTitle"), textHeight * 1.25, EMIT_LAYER),
    generatedBy: WALL_LEGEND_OWNER,
  } as Entity);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const id = `leg:wall:${i}`;
    let curY = y;
    for (let j = 0; j < r.layers.length; j++) {
      const layer = r.layers[j]!;
      const h = Math.max(40, layer.thickness);
      out.push({
        ...makeLine(`${id}:l${j}:b`, { x: origin.x, y: curY }, { x: origin.x + sampleW, y: curY }, EMIT_LAYER),
        generatedBy: WALL_LEGEND_OWNER,
      } as Entity);
      curY += h;
    }
    out.push({
      ...makeLine(`${id}:top`, { x: origin.x, y: curY }, { x: origin.x + sampleW, y: curY }, EMIT_LAYER),
      generatedBy: WALL_LEGEND_OWNER,
    } as Entity);
    out.push({
      ...makeLine(`${id}:L`, { x: origin.x, y }, { x: origin.x, y: curY }, EMIT_LAYER),
      generatedBy: WALL_LEGEND_OWNER,
    } as Entity);
    out.push({
      ...makeLine(`${id}:R`, { x: origin.x + sampleW, y }, { x: origin.x + sampleW, y: curY }, EMIT_LAYER),
      generatedBy: WALL_LEGEND_OWNER,
    } as Entity);
    const layerSummary = r.layers.map((l) => Math.round(l.thickness) + "mm " + l.material).join(" / ");
    out.push({
      ...makeText(
        `${id}:lbl`,
        { x: origin.x + sampleW + textHeight * 1.5, y: y + (curY - y) / 2 },
        r.name + " (" + Math.round(r.totalThicknessMm) + " mm) — " + layerSummary,
        textHeight * 0.75,
        EMIT_LAYER,
        { hAlign: "left", vAlign: "middle" },
      ),
      generatedBy: WALL_LEGEND_OWNER,
    } as Entity);
    y -= rowStep + r.totalThicknessMm;
  }
  return out;
}
