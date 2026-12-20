/**
 * A view resolved against the model (spec.md §11.1, §11.3, §11.4 · plan.md B7).
 *
 * **NEW in Build.** This is the half of B7 that makes *"a view is a QUERY"* true rather than
 * asserted: it takes a view and the model and answers **which elements this view shows, and
 * how each is drawn here**.
 *
 * ⚠ **It returns an ANSWER, never a stored result.** Nothing here caches, and the caller is
 * expected to ask again after any change. §11.1: *"changing the model changes every view at
 * once"* — which is only true while the answer is recomputed, and stops being true the first
 * time somebody memoises it for a frame rate. If this ever needs to be fast, the fix is a
 * dirty-subgraph pass (`plan.md` §4.3 step 2), not a cache here.
 */

import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import { DEFAULT_RCP_VIEW_RANGE, type GraphicOverride, type View, type ViewCropBox, type ViewFilter, type ViewFilterRule } from "./view";
import { levelAbove } from "../element/datum/level";
import { isElementVisibleInOptions } from "../element/designOption";
import { phaseStatusOf, type PhaseStatus } from "../element/phase";
import { resolveProjectParamValue } from "../element/projectParam";
import { ruleFor } from "./phaseFilter";

/** How an element sits relative to a plan or RCP view's horizontal cut range. */
export type ElementCutRole = "cut" | "projection" | "beyond" | "overhead" | "underlay";

const CUT_CATEGORIES = new Set(["wall", "curtainWall", "column", "door", "window", "opening"]);
const OVERHEAD_CATEGORIES = new Set(["beam", "beamSystem", "roof", "ceiling"]);
const RCP_SKIP_CATEGORIES = new Set(["floor", "foundation", "room"]);

function elementBounds2d(
  model: ElementModel,
  element: Element,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const loc = element.location;
  if (loc) {
    if (loc.kind === "line") {
      return {
        minX: Math.min(loc.start.x, loc.end.x),
        minY: Math.min(loc.start.y, loc.end.y),
        maxX: Math.max(loc.start.x, loc.end.x),
        maxY: Math.max(loc.start.y, loc.end.y),
      };
    }
    if (loc.kind === "arc") {
      return {
        minX: loc.center.x - loc.radius,
        minY: loc.center.y - loc.radius,
        maxX: loc.center.x + loc.radius,
        maxY: loc.center.y + loc.radius,
      };
    }
    if (loc.kind === "boundary" && loc.points.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of loc.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, minY, maxX, maxY };
    }
  }
  if (element.host.kind === "element") {
    const host = model.element(element.host.id);
    if (host) return elementBounds2d(model, host);
  }
  return null;
}

function boxesIntersect(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: ViewCropBox,
): boolean {
  const bMinX = Math.min(b.minX, b.maxX);
  const bMaxX = Math.max(b.minX, b.maxX);
  const bMinY = Math.min(b.minY, b.maxY);
  const bMaxY = Math.max(b.minY, b.maxY);
  return a.maxX >= bMinX && a.minX <= bMaxX && a.maxY >= bMinY && a.minY <= bMaxY;
}

const numParam = (model: ElementModel, element: Element, name: string, fallback: number): number => {
  const inst = element.parameters[name];
  if (typeof inst === "number" && Number.isFinite(inst)) return inst;
  const typ = model.type(element.typeId)?.values[name];
  if (typeof typ === "number" && Number.isFinite(typ)) return typ;
  return fallback;
};

/** Compute an element's approximate world-space vertical interval [minZ, maxZ] in mm. */
export function elementZRange(
  model: ElementModel,
  element: Element,
): { minZ: number; maxZ: number } | null {
  const level = model.level(element.level);
  if (!level) return null;
  const z0 = level.elevation;
  const next = levelAbove(model.levels(), level.elevation);
  const storeyH = next && next.elevation > z0 ? next.elevation - z0 : 3000;

  switch (element.category) {
    case "wall":
    case "curtainWall":
    case "column": {
      const baseOff = numParam(model, element, "baseOffset", 0);
      const height = numParam(model, element, "height", storeyH);
      return { minZ: z0 + baseOff, maxZ: z0 + baseOff + Math.max(0, height) };
    }
    case "door": {
      const sill = numParam(model, element, "sillHeight", 0);
      const height = numParam(model, element, "height", 2100);
      return { minZ: z0 + sill, maxZ: z0 + sill + Math.max(0, height) };
    }
    case "window": {
      const sill = numParam(model, element, "sillHeight", 900);
      const height = numParam(model, element, "height", 1200);
      return { minZ: z0 + sill, maxZ: z0 + sill + Math.max(0, height) };
    }
    case "opening": {
      const sill = numParam(model, element, "sillHeight", 0);
      const height = numParam(model, element, "height", 2100);
      return { minZ: z0 + sill, maxZ: z0 + sill + Math.max(0, height) };
    }
    case "floor":
    case "foundation": {
      const thickness = numParam(model, element, "thickness", 200);
      return { minZ: z0 - Math.max(0, thickness), maxZ: z0 };
    }
    case "ceiling": {
      const offset = numParam(model, element, "offset", Math.min(storeyH - 300, 2600));
      const thickness = numParam(model, element, "thickness", 50);
      return { minZ: z0 + offset, maxZ: z0 + offset + Math.max(0, thickness) };
    }
    case "beam": {
      const offset = numParam(model, element, "offset", -250);
      const depth = numParam(model, element, "depth", 300);
      return { minZ: z0 + offset - Math.max(0, depth), maxZ: z0 + offset };
    }
    case "roof": {
      const baseOff = numParam(model, element, "baseOffset", storeyH);
      const ridgeH = numParam(model, element, "ridgeHeight", 1200);
      return { minZ: z0 + baseOff, maxZ: z0 + baseOff + Math.max(0, ridgeH) };
    }
    default:
      return { minZ: z0, maxZ: z0 + storeyH };
  }
}

const roleDefaultGraphics = (role: ElementCutRole): ResolvedGraphics => {
  switch (role) {
    case "cut":
      return { lineWeight: 0.35 };
    case "beyond":
      return { halftone: true, lineWeight: 0.13, lineColor: "#7a8494" };
    case "overhead":
      return { linetype: "DASHED", lineWeight: 0.15, lineColor: "#94a3b8" };
    case "underlay":
      return { halftone: true, lineWeight: 0.09, lineColor: "#64748b", transparency: 0.55 };
    case "projection":
    default:
      return {};
  }
};

/** How one element is drawn in one view — §11.4's overrides, resolved. */
export interface ResolvedGraphics {
  readonly lineWeight?: number;
  readonly lineColor?: string;
  readonly linetype?: string;
  readonly halftone?: boolean;
  readonly transparency?: number;
}

/** What a view shows, and how. */
export interface ViewContents {
  readonly elements: Element[];
  /** Per element id, the graphics this view imposes. Absent means "as the model draws it". */
  readonly graphics: Map<string, ResolvedGraphics>;
  /** Per element id, how it relates to a plan/RCP cut range or Trace Underlay. */
  readonly cutRoles: Map<string, ElementCutRole>;
  /** Why nothing came back, when the view itself cannot be resolved (§11.2). */
  readonly refusal: string | null;
}

/**
 * Whether one filter admits an element (§11.3).
 *
 * ⚠ **An empty clause is "no opinion", not "nothing".** A filter naming no categories does not
 * hide every category — otherwise a half-written filter would blank the drawing and read as a
 * broken model rather than an unfinished filter.
 */
function parseRuleNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const m = v.trim().match(/^-?\d+(?:\.\d+)?/);
    if (m) {
      const n = Number(m[0]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function resolveRuleParam(
  element: Element,
  paramName: string,
  model?: ElementModel,
): unknown {
  if (paramName === "category") return element.category;
  if (paramName === "typeName") return model?.type(element.typeId)?.name ?? "";
  if (paramName === "levelName") return model?.level(element.level)?.name ?? "";
  if (paramName in element.parameters && element.parameters[paramName] !== undefined) {
    return element.parameters[paramName];
  }
  const typeVal = model?.type(element.typeId)?.values[paramName];
  if (typeVal !== undefined) return typeVal;
  if (model) {
    const projDef = model
      .projectParametersForCategory(element.category)
      .find((d) => d.name === paramName || d.id === paramName);
    if (projDef) return resolveProjectParamValue(model, element, projDef);
  }
  return undefined;
}

function evalFilterRule(
  rule: ViewFilterRule,
  element: Element,
  model?: ElementModel,
): boolean {
  const actual = resolveRuleParam(element, rule.parameter, model);
  if (actual === undefined || actual === null) {
    return rule.operator === "notEquals";
  }
  switch (rule.operator) {
    case "equals":
      return actual === rule.value || String(actual) === String(rule.value);
    case "notEquals":
      return actual !== rule.value && String(actual) !== String(rule.value);
    case "contains":
      return String(actual).toLowerCase().includes(String(rule.value).toLowerCase());
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const a = parseRuleNumber(actual);
      const b = parseRuleNumber(rule.value);
      if (a === null || b === null) return false;
      if (rule.operator === "gt") return a > b;
      if (rule.operator === "gte") return a >= b;
      if (rule.operator === "lt") return a < b;
      return a <= b;
    }
  }
}

export function filterAdmits(
  filter: ViewFilter,
  element: Element,
  model?: ElementModel,
): boolean {
  const byCategory = !filter.categories.length || filter.categories.includes(element.category);
  const byType = !filter.typeIds.length || filter.typeIds.includes(element.typeId);
  let byParameter = true;
  if (filter.parameter) {
    const value = element.parameters[filter.parameter.name];
    byParameter = value === filter.parameter.equals;
  }
  let byRules = true;
  if (filter.rules && filter.rules.length > 0) {
    byRules =
      filter.matchMode === "any"
        ? filter.rules.some((r) => evalFilterRule(r, element, model))
        : filter.rules.every((r) => evalFilterRule(r, element, model));
  }
  const matches = byCategory && byType && byParameter && byRules;
  // §11.4's "whether the element is visible at all", expressed on the filter itself.
  return filter.hide ? !matches : matches;
}

/**
 * Resolve a view against the model (§11.1).
 *
 * The order is §11.1's own: **extent, then filter, then overrides**. It matters — an override
 * on an element the extent excluded is not a contradiction to resolve, it is an override with
 * nothing to apply to, and applying it first would make a hidden element's colour meaningful.
 */
export function resolveView(
  model: ElementModel,
  view: View,
  filters: readonly ViewFilter[],
  refusal: string | null,
): ViewContents {
  if (refusal) return { elements: [], graphics: new Map(), cutRoles: new Map(), refusal };

  const byId = new Map(filters.map((f) => [f.id, f]));
  const active = view.filterIds.map((id) => byId.get(id)).filter((f): f is ViewFilter => !!f);

  // §15.1's phase, resolved once. ⚠ **Both the view's phase AND its filter must be present and
  // must resolve** — a view naming a phase that was deleted has no moment to be read from, and
  // guessing one (the earliest? the latest?) would put a different building on the drawing
  // depending on which guess. No phase means no opinion about time, which is the pre-phases
  // behaviour and is what `element/phase.ts` argues for at length.
  const viewPhase = view.phaseId ? model.phase(view.phaseId) : undefined;
  const phaseFilter = view.phaseFilterId ? model.phaseFilter(view.phaseFilterId) : undefined;
  const phaseOf = (element: Element): PhaseStatus | null =>
    viewPhase ? phaseStatusOf(element, viewPhase, (id) => model.phaseOrder(id)) : null;

  const viewLevel = view.level ? model.level(view.level) : undefined;
  const cutRoles = new Map<string, ElementCutRole>();
  const elements = model.elements().filter((element) => {
    // 1. EXTENT. A plan/RCP/callout cuts a level with optional View Range, Crop Box & Trace Underlay.
    if ((view.type === "plan" || view.type === "callout") && view.level) {
      if (view.type === "callout" && view.cropBox) {
        const b = elementBounds2d(model, element);
        if (b && !boxesIntersect(b, view.cropBox)) return false;
      }
      let role: ElementCutRole | null = null;
      if (view.viewRange && viewLevel) {
        const zRange = elementZRange(model, element);
        if (zRange) {
          const z0 = viewLevel.elevation;
          const zTop = z0 + view.viewRange.topMm;
          const zCut = z0 + view.viewRange.cutPlaneMm;
          const zBot = z0 + view.viewRange.bottomMm;
          const zDepth = z0 + view.viewRange.viewDepthMm;
          if (zRange.minZ <= zCut && zRange.maxZ >= zCut) {
            role = "cut";
          } else if (zRange.maxZ < zCut && zRange.maxZ >= zBot) {
            role = "projection";
          } else if (zRange.maxZ < zBot && zRange.maxZ >= zDepth) {
            role = "beyond";
          } else if (
            OVERHEAD_CATEGORIES.has(element.category) &&
            zRange.minZ > zCut &&
            zRange.minZ <= zTop
          ) {
            role = "overhead";
          }
        }
      } else if (element.level === view.level) {
        role = CUT_CATEGORIES.has(element.category) ? "cut" : "projection";
      }

      if (role === null && view.underlayLevelId && view.underlayLevelId !== view.level && element.level === view.underlayLevelId) {
        role = "underlay";
      }
      if (role === null) return false;
      cutRoles.set(element.id, role);
    } else if (view.type === "reflectedCeilingPlan" && view.level) {
      let role: ElementCutRole | null = null;
      if (viewLevel && !RCP_SKIP_CATEGORIES.has(element.category)) {
        const r = view.viewRange ?? DEFAULT_RCP_VIEW_RANGE;
        const z0 = viewLevel.elevation;
        const zCut = z0 + r.cutPlaneMm;
        const zUpper = z0 + Math.max(r.topMm, r.viewDepthMm);
        const zRange = elementZRange(model, element);
        if (zRange) {
          if (zRange.minZ <= zCut && zRange.maxZ >= zCut && CUT_CATEGORIES.has(element.category)) {
            role = "cut";
          } else if (zRange.maxZ > zCut && zRange.minZ <= zUpper) {
            role = OVERHEAD_CATEGORIES.has(element.category) ? "projection" : "projection";
          }
        }
      }
      if (role === null && view.underlayLevelId && view.underlayLevelId !== view.level && element.level === view.underlayLevelId) {
        role = "underlay";
      }
      if (role === null) return false;
      cutRoles.set(element.id, role);
    }

    // §14.1: **a schedule's extent IS its category.** Honoured here rather than in
    // `scheduleRows` so that the row set and `view.contents` are the same answer — a schedule
    // whose extent lived in the table builder would report one thing to an agent and show
    // another on the sheet.
    if (view.type === "schedule" && view.schedule && element.category !== view.schedule.category) {
      return false;
    }

    // §3.6's mass default, per view rather than hard-coded — see `View.showMasses`.
    if (element.category === "mass" && !view.showMasses) return false;

    // 1b. PHASE (§15.1), which is part of the EXTENT rather than a filter — it decides whether
    // the element is there at all at this moment, before any question about how it is drawn.
    if (viewPhase) {
      const status = phaseOf(element);
      // ⚠ `null` is the fifth answer: not yet built, or already gone. Neither is one of §15.1's
      // four statuses, and no phase filter can bring it back — a filter says how a thing that
      // EXISTS is drawn, not whether the building had it.
      if (status === null) return false;
      if (phaseFilter && !ruleFor(phaseFilter, status).shown) return false;
    }

    // 1c. DESIGN OPTIONS (Track 1 Phase 4).
    const optionSets = model.designOptionSets();
    if (optionSets.length > 0) {
      const activeBySet = new Map<string, string>();
      for (const s of optionSets) {
        const act = model.activeDesignOption(s.id);
        if (act) activeBySet.set(s.id, act);
      }
      if (!isElementVisibleInOptions(element, optionSets, activeBySet, view.designOptionOverrides)) {
        return false;
      }
    }

    // 2. FILTER (§11.3). Every active filter must admit it.
    return active.every((f) => filterAdmits(f, element, model));
  });

  // 3. OVERRIDES (§11.4). ⚠ Later entries win, so a filter-targeted override can refine a
  // category-wide one — which is the case §11.4 is for: halftone the existing building, then
  // pick one wall type back out of it.
  const graphics = new Map<string, ResolvedGraphics>();
  const visible: Element[] = [];
  for (const element of elements) {
    const role = cutRoles.get(element.id);
    let g: ResolvedGraphics =
      role && (view.viewRange || role === "underlay" || view.type === "reflectedCeilingPlan")
        ? { ...roleDefaultGraphics(role) }
        : {};
    let hidden = false;
    // §15.1's *"each with its own graphic override"*, applied FIRST so an explicit §11.4
    // override can refine it. ⚠ **The order is the decision**: a phase filter is a project-wide
    // convention and a view override is what this drawing says, so the drawing wins. Reversed,
    // a drafter's deliberate change would be silently undone by the house style.
    if (viewPhase && phaseFilter) {
      const status = phaseOf(element);
      const o = status ? ruleFor(phaseFilter, status).override : undefined;
      if (o) {
        g = {
          ...(o.lineWeight !== undefined ? { lineWeight: o.lineWeight } : {}),
          ...(o.lineColor !== undefined ? { lineColor: o.lineColor } : {}),
          ...(o.linetype !== undefined ? { linetype: o.linetype } : {}),
          ...(o.halftone !== undefined ? { halftone: o.halftone } : {}),
          ...(o.transparency !== undefined ? { transparency: o.transparency } : {}),
        };
      }
    }
    for (const o of view.overrides) {
      if (!overrideTargets(o, element, byId, model)) continue;
      if (o.hidden) hidden = true;
      g = {
        ...g,
        ...(o.lineWeight !== undefined ? { lineWeight: o.lineWeight } : {}),
        ...(o.lineColor !== undefined ? { lineColor: o.lineColor } : {}),
        ...(o.linetype !== undefined ? { linetype: o.linetype } : {}),
        ...(o.halftone !== undefined ? { halftone: o.halftone } : {}),
        ...(o.transparency !== undefined ? { transparency: o.transparency } : {}),
      };
    }
    if (hidden) continue;
    visible.push(element);
    if (Object.keys(g).length) graphics.set(element.id, g);
  }

  return { elements: visible, graphics, cutRoles, refusal: null };
}

function overrideTargets(
  o: GraphicOverride,
  element: Element,
  filters: Map<string, ViewFilter>,
  model?: ElementModel,
): boolean {
  if (o.target.kind === "category") return o.target.category === element.category;
  const f = filters.get(o.target.filterId);
  return f ? filterAdmits(f, element, model) : false;
}

/**
 * §11.4's overrides, applied to the ENTITIES an element emitted.
 *
 * ⚠⚠ **Added 2026-07-31, and it closes a gap that had been ✅ in `ROADMAP.md` since Phase 3.**
 * `resolveView` has computed `graphics` since the view mechanism landed and **nothing that draws
 * ever read it** — `sync.ts` took `contents.elements` and ignored `contents.graphics`, so
 * halftoning the existing building, or giving one wall type a heavier line, changed the answer to
 * `view.resolve` and changed nothing on screen. The capability was real and nothing consumed it.
 *
 * **Found while building §15.1's phases**, which specify *"each with its own graphic override"* —
 * so a demolition plan would have differed from a proposed plan only in what was hidden. It is
 * the same shape as a floor's layer stack being ✅ while every floor drew the fallback, and it was
 * found the same way: by asking what would have to be true for the next feature to mean anything.
 *
 * ⚠ **Applied to the ENTITIES, not to the element** (B2). An element is not geometry; what a view
 * draws differently is the linework it emitted. The match is `generatedBy`, which is the opaque
 * key `solve.ts` already stamps — so nothing in `engine/` learns that a view has opinions.
 *
 * ⚠ **`halftone` and `transparency` are NOT applied, and that is recorded rather than faked.**
 * `EntityBase` carries `color`, `lineweight` and `linetype` and has no field for either. Halftone
 * is conventionally a blend toward the background, so expressing it as a colour means choosing a
 * palette — a rendering decision this seam is not entitled to make. §11.4 lists both and they are
 * gaps in `ROADMAP.md`, not silent no-ops.
 */
export function applyViewGraphics<T extends { generatedBy?: string }>(
  entities: readonly T[],
  graphics: ReadonlyMap<string, ResolvedGraphics>,
): T[] {
  if (!graphics.size) return [...entities];
  return entities.map((entity) => {
    const key = entity.generatedBy;
    if (!key || !key.startsWith("element:")) return entity;
    const g = graphics.get(key.slice("element:".length));
    if (!g) return entity;
    return {
      ...entity,
      ...(g.lineColor !== undefined
        ? { color: g.lineColor }
        : g.halftone
          ? { color: "#7a8494" }
          : {}),
      ...(g.lineWeight !== undefined ? { lineweight: g.lineWeight } : {}),
      ...(g.linetype !== undefined ? { linetype: g.linetype } : {}),
      ...(g.transparency !== undefined ? { transparency: g.transparency } : {}),
    };
  });
}
