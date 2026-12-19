/**
 * Pure Room Color-Fill scheme & legend builder (no DOM / React).
 * Assigns deterministic architectural pastel fills by room name, department, or area band,
 * and emits Draft Hatch + Text legend entities tagged with `legend:roomScheme`.
 */

import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type Entity,
  type HatchEntity,
} from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import type { RoomGeometry } from "../element/room";
import type { RoomColorScheme } from "./view";

export const ROOM_LEGEND_OWNER = "legend:roomScheme";

export const ROOM_SCHEME_PALETTE: readonly string[] = [
  "#bae6fd", // soft sky
  "#bbf7d0", // sage mint
  "#fde68a", // warm sand
  "#fecaca", // muted blush
  "#ddd6fe", // pale lavender
  "#fed7aa", // apricot
  "#a7f3d0", // seafoam
  "#fbcfe8", // dusty rose
  "#c7d2fe", // periwinkle
  "#e2e8f0", // cool mist
];

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function roomSchemeKey(
  room: Element,
  areaMm2: number | null,
  scheme: Exclude<RoomColorScheme, "none">,
): string {
  if (scheme === "byName") {
    const name = String(room.parameters.name ?? "").trim();
    return name || "Unassigned";
  }
  if (scheme === "byDepartment") {
    const dept = String(room.parameters.department ?? "").trim();
    return dept || "General";
  }
  // byArea: clean m² buckets
  const areaM2 = areaMm2 !== null && areaMm2 > 0 ? areaMm2 / 1e6 : 0;
  if (areaM2 < 10) return "< 10 m²";
  if (areaM2 < 25) return "10–25 m²";
  if (areaM2 < 50) return "25–50 m²";
  if (areaM2 < 100) return "50–100 m²";
  return "100+ m²";
}

export function resolveRoomFillColor(
  room: Element,
  areaMm2: number | null,
  scheme: RoomColorScheme,
): string | null {
  if (scheme === "none") return null;
  const key = roomSchemeKey(room, areaMm2, scheme);
  if (scheme === "byArea") {
    const idx =
      key === "< 10 m²"
        ? 0
        : key === "10–25 m²"
          ? 1
          : key === "25–50 m²"
            ? 2
            : key === "50–100 m²"
              ? 3
              : 4;
    return ROOM_SCHEME_PALETTE[idx]!;
  }
  return ROOM_SCHEME_PALETTE[hashString(key.toLowerCase()) % ROOM_SCHEME_PALETTE.length]!;
}

export interface RoomLegendEntry {
  readonly label: string;
  readonly color: string;
  readonly count: number;
  readonly totalAreaM2: number;
}

export function collectRoomLegendEntries(
  model: ElementModel,
  roomsById: ReadonlyMap<string, RoomGeometry>,
  scheme: RoomColorScheme,
): RoomLegendEntry[] {
  if (scheme === "none") return [];
  const map = new Map<string, { color: string; count: number; areaM2: number }>();
  for (const room of model.elementsOfCategory("room")) {
    const geom = roomsById.get(room.id);
    const areaMm2 = geom?.area ?? null;
    const label = roomSchemeKey(room, areaMm2, scheme);
    const color = resolveRoomFillColor(room, areaMm2, scheme) ?? ROOM_SCHEME_PALETTE[0]!;
    const cur = map.get(label) ?? { color, count: 0, areaM2: 0 };
    cur.count += 1;
    if (areaMm2 && areaMm2 > 0) cur.areaM2 += areaMm2 / 1e6;
    map.set(label, cur);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, v]) => ({
      label,
      color: v.color,
      count: v.count,
      totalAreaM2: Math.round(v.areaM2 * 10) / 10,
    }));
}

export function buildRoomLegendEntities(
  entries: readonly RoomLegendEntry[],
  anchor: { readonly x: number; readonly y: number },
  textHeight: number,
  layerId: string,
  title = "ROOM LEGEND",
): Entity[] {
  if (entries.length === 0) return [];
  const entities: Entity[] = [];
  const rowH = textHeight * 2.1;
  const swatchW = textHeight * 2.4;
  const swatchH = textHeight * 1.3;

  entities.push({
    ...makeText("roomlegend:title", { x: anchor.x, y: anchor.y }, title, textHeight * 1.15, layerId),
    generatedBy: ROOM_LEGEND_OWNER,
  });

  entries.forEach((entry, idx) => {
    const yTop = anchor.y - (idx + 1) * rowH;
    const y0 = yTop - swatchH * 0.5;
    const y1 = yTop + swatchH * 0.5;
    const loop = [
      { x: anchor.x, y: y0 },
      { x: anchor.x + swatchW, y: y0 },
      { x: anchor.x + swatchW, y: y1 },
      { x: anchor.x, y: y1 },
    ];
    const hatch: HatchEntity = {
      id: `roomlegend:sw:${idx}`,
      layerId,
      ...DEFAULT_APPEARANCE,
      color: entry.color,
      transparency: 0.45,
      ...makeHatchFields(
        [],
        [loop.map((p) => ({ x: p.x, y: p.y, bulge: 0 }))],
        { patternName: "SOLID", solidColor: entry.color },
      ),
      generatedBy: ROOM_LEGEND_OWNER,
    };
    entities.push(hatch);
    for (let j = 0; j < 4; j++) {
      entities.push({
        ...makeLine(`roomlegend:box:${idx}:${j}`, loop[j]!, loop[(j + 1) % 4]!, layerId),
        generatedBy: ROOM_LEGEND_OWNER,
      });
    }
    const summary = [
      entry.label,
      " (" + String(entry.count),
      " · ",
      String(entry.totalAreaM2),
      " m²)",
    ].join("");
    entities.push({
      ...makeText(
        `roomlegend:txt:${idx}`,
        { x: anchor.x + swatchW + textHeight * 0.7, y: yTop },
        summary,
        textHeight,
        layerId,
        { vAlign: "middle" },
      ),
      generatedBy: ROOM_LEGEND_OWNER,
    });
  });

  return entities;
}
