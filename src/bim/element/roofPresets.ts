import { normalisedBoundary } from "./floor";
import type { Element } from "./element";
import type { ElementModel } from "./model";
import {
  EDGE_SLOPES_PARAMETER,
  resolveRoof,
  SLOPE_PARAMETER,
  writeEdgeSlopes,
} from "./roof";
import {
  DEFAULT_TRIM_DEPTH,
  DEFAULT_TRIM_THICKNESS,
  DEPTH_PARAMETER,
  TRIM_EDGE_PARAMETER,
  TRIM_KIND_PARAMETER,
  TRIM_LABELS,
  TRIM_THICKNESS_PARAMETER,
  type TrimKind,
} from "./roof/trim";
import { ATTACHED_ROOF_PARAMETER } from "./wallType";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";

export const ROOF_PRESETS = ["hip", "gable", "shed", "flat"] as const;
export type RoofPreset = (typeof ROOF_PRESETS)[number];

/** Drainage pitch (~1.15°) so flat roofs resolve cleanly without skeleton conflicts. */
export const FLAT_DRAINAGE_PITCH_RAD = 0.02;

function edgeLengths(points: readonly { x: number; y: number }[]): number[] {
  const ring = normalisedBoundary(points);
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(q.x - p.x, q.y - p.y);
  });
}

/**
 * Apply a hip, gable, shed, or flat roof preset to a footprint roof element.
 * Returns false if the element is not a valid footprint roof.
 */
export function applyRoofPreset(
  model: ElementModel,
  roof: Element,
  preset: RoofPreset,
  pitchDeg?: number,
): boolean {
  if (roof.category !== "roof" || roof.location?.kind !== "boundary") return false;
  const lengths = edgeLengths(roof.location.points);
  if (lengths.length < 3) return false;

  const deg =
    typeof pitchDeg === "number" && Number.isFinite(pitchDeg) && pitchDeg > 0 && pitchDeg < 85
      ? pitchDeg
      : preset === "shed"
        ? 15
        : 30;
  const pitchRad = (deg * Math.PI) / 180;
  const type = model.type(roof.typeId);

  if (preset === "hip") {
    if (type) type.values[SLOPE_PARAMETER] = pitchRad;
    roof.parameters = {
      ...roof.parameters,
      [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes(lengths.map(() => null)),
    };
    return true;
  }

  if (preset === "flat") {
    if (type) type.values[SLOPE_PARAMETER] = FLAT_DRAINAGE_PITCH_RAD;
    roof.parameters = {
      ...roof.parameters,
      [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes(lengths.map(() => FLAT_DRAINAGE_PITCH_RAD)),
    };
    return true;
  }

  if (preset === "gable") {
    const indexed = lengths.map((len, idx) => ({ idx, len })).sort((a, b) => a.len - b.len);
    const gableIndices = new Set<number>([indexed[0]!.idx]);
    if (lengths.length >= 4) {
      gableIndices.add(indexed[1]!.idx);
    }
    const slopes = lengths.map((_, idx) => (gableIndices.has(idx) ? 0 : pitchRad));
    if (type) type.values[SLOPE_PARAMETER] = pitchRad;
    roof.parameters = {
      ...roof.parameters,
      [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes(slopes),
    };
    return true;
  }

  // shed: slope the single longest edge; gable the remaining edges
  let longestIdx = 0;
  for (let i = 1; i < lengths.length; i++) {
    if (lengths[i]! > lengths[longestIdx]!) longestIdx = i;
  }
  const slopes = lengths.map((_, idx) => (idx === longestIdx ? pitchRad : 0));
  if (type) type.values[SLOPE_PARAMETER] = pitchRad;
  roof.parameters = {
    ...roof.parameters,
    [EDGE_SLOPES_PARAMETER]: writeEdgeSlopes(slopes),
  };
  return true;
}

/** Attach one or more wall elements to a roof so their tops follow the roof planes. */
export function attachWallsToRoof(
  model: ElementModel,
  wallIds: readonly string[],
  roofId: string,
): number {
  const roof = model.element(roofId);
  if (!roof || roof.category !== "roof") return 0;
  let updated = 0;
  for (const id of wallIds) {
    const el = model.element(id);
    if (!el || el.category !== "wall") continue;
    el.parameters = { ...el.parameters, [ATTACHED_ROOF_PARAMETER]: roofId };
    updated += 1;
  }
  return updated;
}

/** Detach one or more wall elements from any attached roof. */
export function detachWallsFromRoof(
  model: ElementModel,
  wallIds: readonly string[],
): number {
  let updated = 0;
  for (const id of wallIds) {
    const el = model.element(id);
    if (!el || el.category !== "wall") continue;
    if (!(ATTACHED_ROOF_PARAMETER in el.parameters)) continue;
    const next = { ...el.parameters };
    delete next[ATTACHED_ROOF_PARAMETER];
    el.parameters = next;
    updated += 1;
  }
  return updated;
}

/**
 * Add hosted `roofTrim` elements (fascia, soffit, or gutter) along every eave
 * edge of a footprint roof that does not already carry that trim kind.
 */
export function addRoofTrimAllEdges(
  model: ElementModel,
  roof: Element,
  kind: TrimKind,
): number {
  if (roof.category !== "roof" || roof.location?.kind !== "boundary") return 0;
  const solved = resolveRoof(model, roof);
  if ("refusal" in solved) return 0;
  const edgeCount = solved.eaves.length;
  if (edgeCount === 0) return 0;

  const existingEdges = new Set<number>();
  for (const el of model.elementsOfCategory("roofTrim")) {
    if (el.host.kind !== "element" || el.host.id !== roof.id) continue;
    const ty = model.type(el.typeId);
    if (ty?.values[TRIM_KIND_PARAMETER] !== kind) continue;
    const edgeIdx = el.parameters[TRIM_EDGE_PARAMETER];
    if (typeof edgeIdx === "number" && Number.isFinite(edgeIdx)) {
      existingEdges.add(Math.round(edgeIdx));
    }
  }

  const defaultDepth = kind === "soffit" ? 450 : kind === "gutter" ? 150 : DEFAULT_TRIM_DEPTH;
  const defaultThickness = kind === "gutter" ? 3 : DEFAULT_TRIM_THICKNESS;
  const typeId = ensureDefaultElementTypeFromModel(
    model,
    "roofTrim",
    `${TRIM_LABELS[kind]} ${defaultDepth}`,
    [],
    {
      [TRIM_KIND_PARAMETER]: kind,
      [DEPTH_PARAMETER]: defaultDepth,
      [TRIM_THICKNESS_PARAMETER]: defaultThickness,
    },
  );

  let added = 0;
  for (let i = 0; i < edgeCount; i++) {
    if (existingEdges.has(i)) continue;
    const trim: Element = {
      id: model.mint(),
      category: "roofTrim",
      typeId,
      host: { kind: "element", id: roof.id },
      level: roof.level,
      parameters: { [TRIM_EDGE_PARAMETER]: i },
    };
    const refusal = model.addElement(trim);
    if (!refusal) added += 1;
  }
  return added;
}
