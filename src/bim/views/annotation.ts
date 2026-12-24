/**
 * View-owned annotation (spec.md §13, plan.md B8) — **Phase 3, slice 3.**
 *
 * **NEW in Build.** This is the half of Phase 3's gate that slice 2 could not reach: *"an
 * issuable permit-set drawing… **dimensioned and tagged**"*.
 *
 * > **B8: annotation is view-owned; geometry is model-owned.** A dimension lives in exactly
 * > one view and measures model elements through the §3.10 graph.
 *
 * ⚠ **`viewId` is a required field, which is what makes "exactly one view" structural.** An
 * annotation with a list of views, or with none, is a different product: §13's whole claim is
 * that the same wall dimensioned in a plan and in a section is *two* dimensions, correctly,
 * each following the wall.
 *
 * ⚠ **A dimension measures an ELEMENT, never a point** (§13.2: *"a dimension to a wall face
 * follows the wall"*). It stores which element and which end; the points are resolved from the
 * model on every regeneration. Storing coordinates would produce a dimension that reads 4500
 * after the wall became 5000 — a drawing that says something false, which is §0.6's definition
 * of an Error and the worst thing a drawing set can contain.
 *
 * ⚠ **Everything here is sized through `paperToModel`** (§13.1). One seam, so a tag and a grid
 * bubble cannot end up different sizes on the same sheet.
 *
 * ⚠ **What slice 3 does NOT build:** §13.6's keynotes (they need a shared, project-level
 * list), §13.5's detail components and drafted linework, leaders, spot elevations and
 * coordinates, and §13.2's *"editing a dimension's value moves the element"* — which is a
 * modelling gesture rather than an annotation, and the one §13.2 calls *"the one people reach
 * for most"*. All are in `ROADMAP.md` rather than silently absent.
 */

import type { Point } from "../../engine/viewport/camera";
import type { Category } from "../element/category";
import { columnAt } from "../element/column";
import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import { resolveElementKeynote, resolveElementSpecItem } from "../element/specLink";
import { LAYERS_PARAMETER, readLayers, totalThickness } from "../element/wallType";
import {
  SLAB_SLOPE_PARAMETER,
  evaluateSlabOffsetAt,
  readSlabSlope,
  slabSlopeGrade,
} from "../element/slabSlope";
import { roofSlope } from "../element/roof";
import type { View } from "./view";

export const TAG_SHAPES = ["plain", "auto", "pill", "hexagon", "circle", "diamond", "box"] as const;
export type TagShape = (typeof TAG_SHAPES)[number];

export function defaultTagShapeForCategory(category: Category): Exclude<TagShape, "auto"> {
  switch (category) {
    case "door":
      return "pill";
    case "window":
      return "hexagon";
    case "room":
      return "box";
    case "wall":
      return "diamond";
    case "column":
      return "circle";
    default:
      return "plain";
  }
}

export function resolveWallThicknessMm(model: ElementModel, wall: Element): number {
  const typeVals = model.type(wall.typeId)?.values;
  const layerVal = wall.parameters[LAYERS_PARAMETER] ?? typeVals?.[LAYERS_PARAMETER];
  if (layerVal !== undefined) {
    const parsed = readLayers(layerVal);
    if (parsed.layers.length > 0) {
      const sum = totalThickness(parsed.layers);
      if (Number.isFinite(sum) && sum > 0) return sum;
    }
  }
  const instT = wall.parameters["thickness"];
  if (typeof instT === "number" && Number.isFinite(instT) && instT > 0) return instT;
  const typeT = typeVals?.["thickness"];
  if (typeof typeT === "number" && Number.isFinite(typeT) && typeT > 0) return typeT;
  return 200;
}

/**
 * Which part of an element a dimension measures.
 *
 * Supports wall ends, centres, outer wall faces (`faceLeft`/`faceRight`), and grid lines.
 */
export type ElementReference =
  | { readonly elementId: string; readonly at: "start" | "end" | "centre" | "faceLeft" | "faceRight" }
  | { readonly gridId: string; readonly at: "start" | "end" | "mid" };

/** §13.2's dimension: two element references and where the dimension line sits. */
export interface Dimension {
  readonly kind: "dimension";
  readonly id: string;
  /** ⚠ B8: exactly one view, structurally. */
  readonly viewId: string;
  from: ElementReference;
  to: ElementReference;
  /**
   * How far the dimension line sits off the measured baseline, in **paper millimetres**.
   *
   * ⚠ Paper, not model (§13.1) — a dimension 10 mm off the wall is 10 mm off it on the sheet
   * at 1:50 and at 1:200, which is the only offset a drafter can reason about.
   */
  offsetMm: number;
  /**
   * §13.2's text override — *"a prefix, a suffix or a replacement"*.
   *
   * ⚠ **An overridden dimension is visibly MARKED**, because §13.2 calls one that says
   * something other than what it measures *"the single most dangerous object in a drawing
   * set"*. `isOverridden` is what a renderer marks on.
   */
  textOverride?: string;
  /** Optional chain group id for multi-segment and EQ chains. */
  chainId?: string;
  /** When true, displays `EQ` and distributes chain members evenly. */
  equalize?: boolean;
}

/** §13.3's tag: reads a parameter off the element it points at. */
export interface Tag {
  readonly kind: "tag";
  readonly id: string;
  readonly viewId: string;
  readonly elementId: string;
  /**
   * Which parameter to read.
   *
   * ⚠ **Read, never stored** (§13.3: *"the content is read from the element, and nothing is
   * typed"*). A tag holding the value would be the second source of truth §13.3's last clause
   * forbids: *"an untagged element in a schedule and a tagged one must not disagree, which they
   * cannot, because both read the same parameter."*
   */
  parameter: string;
  /** Offset from the element's position, in paper millimetres. */
  offsetMm: { x: number; y: number };
  /** Optional frame shape for the tag (`auto` picks by element category). */
  shape?: TagShape;
}

/** §13.4's plain text — the only annotation that is not about an element. */
export interface AnnotationText {
  readonly kind: "text";
  readonly id: string;
  readonly viewId: string;
  at: Point;
  content: string;
  /** Text height in PAPER millimetres (§13.1). 2.5 mm is the drafting default. */
  heightMm: number;
}

export const SPOT_KINDS = ["elevation", "coordinate", "slope"] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];

export const DETAIL_OVERLAY_KINDS = [
  "detailLine",
  "filledRegion",
  "insulation",
  "breakLine",
  "calloutNote",
] as const;
export type DetailOverlayKind = (typeof DETAIL_OVERLAY_KINDS)[number];

export const DETAIL_OVERLAY_PATTERNS = ["solid", "hatch", "mask"] as const;
export type DetailOverlayPattern = (typeof DETAIL_OVERLAY_PATTERNS)[number];

/** View-owned 2D drafting overlay pinned to a BIM view without polluting the 3D model. */
export interface DetailOverlayAnnotation {
  readonly kind: "detail";
  readonly id: string;
  readonly viewId: string;
  readonly detailKind: DetailOverlayKind;
  readonly points: readonly Point[];
  readonly widthMm?: number;
  readonly pattern?: DetailOverlayPattern;
  readonly color?: string;
  readonly label?: string;
}

/** Auto-updating Spot Elevation, Spot Coordinate, or Spot Slope annotation (BIM 3.0 Phase C). */
export interface SpotAnnotation {
  readonly kind: "spot";
  readonly id: string;
  readonly viewId: string;
  readonly spotKind: SpotKind;
  at: Point;
  elementId?: string;
  offsetMm?: { x: number; y: number };
}

export type Annotation =
  | Dimension
  | Tag
  | AnnotationText
  | SpotAnnotation
  | DetailOverlayAnnotation;

/** Compute the live formatted text for a spot annotation against the current model state. */
export function resolveSpotText(
  model: ElementModel,
  spot: SpotAnnotation,
  view: View,
): string {
  if (spot.spotKind === "coordinate") {
    return ["E", String(Math.round(spot.at.x)), "/", "N", String(Math.round(spot.at.y)), "mm"].join(" ");
  }

  const el = spot.elementId ? model.element(spot.elementId) : undefined;
  if (spot.spotKind === "slope") {
    if (el?.category === "floor") {
      const spec = readSlabSlope(el.parameters[SLAB_SLOPE_PARAMETER] ?? null);
      if (spec?.kind === "arrow") {
        return `${slabSlopeGrade(spec).percent.toFixed(1)}%`;
      }
    }
    if (el?.category === "roof") {
      const pct = Math.tan(roofSlope(model, el)) * 100;
      return `${pct.toFixed(1)}%`;
    }
    return "0.0%";
  }

  // "elevation"
  let z = 0;
  if (el) {
    const levelZ = model.level(el.level)?.elevation ?? 0;
    z = levelZ;
    if (el.category === "floor" && el.location?.kind === "boundary") {
      const spec = readSlabSlope(el.parameters[SLAB_SLOPE_PARAMETER] ?? null);
      if (spec) {
        z = levelZ + evaluateSlabOffsetAt(spec, spot.at, el.location.points);
      }
    } else if (typeof el.parameters["elevationOffset"] === "number") {
      z = levelZ + el.parameters["elevationOffset"];
    }
  } else if (view.level) {
    z = model.level(view.level)?.elevation ?? 0;
  }
  const rounded = Math.round(z);
  const sign = rounded > 0 ? "+" : "";
  return ["EL", sign + String(rounded), "mm"].join(" ");
}

/** Annotations in a stable order — deterministic, invariant 11. */
export function sortedAnnotations(items: readonly Annotation[]): Annotation[] {
  return [...items].sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/**
 * Where an element reference resolves to, or null if it no longer can.
 *
 * ⚠ **Null is the interesting answer.** §13.2: *"a dimension whose reference is deleted is
 * reported and marked in the view, not silently deleted and not left pointing at nothing.
 * Both alternatives lose information the drafter needs."* The caller turns null into §0.6's
 * `orphanedDimension` **Warning** — a kind that has existed in `issue.ts` since Phase 1 with
 * nothing raising it.
 */
export function resolveReference(model: ElementModel, ref: ElementReference): Point | null {
  if ("gridId" in ref) {
    const grid = model.grid(ref.gridId);
    if (!grid) return null;
    if (ref.at === "start") return { ...grid.start };
    if (ref.at === "end") return { ...grid.end };
    return { x: (grid.start.x + grid.end.x) / 2, y: (grid.start.y + grid.end.y) / 2 };
  }
  const element = model.element(ref.elementId);
  if (!element) return null;
  if (element.category === "column") {
    const placed = columnAt(model, element);
    return "at" in placed ? { ...placed.at } : null;
  }
  const loc = element.location;
  if (loc?.kind === "line") {
    if (ref.at === "start") return { ...loc.start };
    if (ref.at === "end") return { ...loc.end };
    const mid = { x: (loc.start.x + loc.end.x) / 2, y: (loc.start.y + loc.end.y) / 2 };
    if (ref.at === "faceLeft" || ref.at === "faceRight") {
      const dx = loc.end.x - loc.start.x;
      const dy = loc.end.y - loc.start.y;
      const len = Math.hypot(dx, dy);
      if (len <= 1e-6) return mid;
      const halfThick = resolveWallThicknessMm(model, element) / 2;
      const sign = ref.at === "faceLeft" ? 1 : -1;
      const nx = (-dy / len) * sign;
      const ny = (dx / len) * sign;
      return { x: mid.x + nx * halfThick, y: mid.y + ny * halfThick };
    }
    return mid;
  }
  // An element positioned entirely by its host — a door's centre along its wall (§5.1).
  return hostedCentre(model, element);
}

function hostedCentre(model: ElementModel, element: Element): Point | null {
  if (element.host.kind !== "element") return null;
  const host = model.element(element.host.id);
  const loc = host?.location;
  if (!loc || loc.kind !== "line") return null;
  const length = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
  if (length <= 0) return null;
  const raw = element.parameters["distance"];
  const along = typeof raw === "number" && Number.isFinite(raw) ? raw : length / 2;
  const t = Math.max(0, Math.min(1, along / length));
  return {
    x: loc.start.x + (loc.end.x - loc.start.x) * t,
    y: loc.start.y + (loc.end.y - loc.start.y) * t,
  };
}

/**
 * What a tag displays (§13.3).
 *
 * ⚠ **Reads the instance first, then the type** — §1.2's split, so a tag on a door shows that
 * door's mark and that door type's width. Returns null when the element is gone, which the
 * caller reports exactly as it reports an orphaned dimension.
 */
export function tagContent(model: ElementModel, tag: Tag): string | null {
  const element = model.element(tag.elementId);
  if (!element) return null;
  if (tag.parameter === "keynote") return resolveElementKeynote(model, element);
  if (tag.parameter === "specCode") return resolveElementSpecItem(model, element)?.code ?? "";
  if (tag.parameter === "specTitle") return resolveElementSpecItem(model, element)?.title ?? "";
  const instance = element.parameters[tag.parameter];
  if (instance !== undefined && instance !== null) return String(instance);
  const type = model.type(element.typeId)?.values[tag.parameter];
  if (type !== undefined && type !== null) return String(type);
  // ⚠ An empty string rather than the parameter's NAME. A tag reading "width" where a width
  // should be is a drawing that looks annotated and says nothing — §1.8's blank-field problem
  // in a different place. The caller reports it.
  return "";
}

/**
 * Whether a dimension's text says something other than what it measures (§13.2).
 *
 * ⚠ **A renderer must mark this**, and it is a function rather than a field so it cannot get
 * out of step with the override it describes.
 */
export function isOverridden(dim: Dimension): boolean {
  return dim.textOverride !== undefined && dim.textOverride !== "";
}
