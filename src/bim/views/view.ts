/**
 * Views (spec.md §11, plan.md B7) — **Phase 3's foundation.**
 *
 * **NEW in Build.** `plan.md` §8 calls Phase 3 *"the phase that makes this a BIM tool rather
 * than a modeller"*, and this is the mechanism the whole phase hangs off.
 *
 * > **B7: a view is a QUERY plus an override set, never a saved camera and never a copy of
 * > geometry.** Plans, sections, elevations, 3D views, detail views and schedules are one
 * > mechanism with different extents.
 *
 * ⚠ **NO VIEW CONTAINS GEOMETRY, and that is structural here rather than a promise** (§11.1).
 * There is no entity, no point and no cached bound anywhere in this file. A view holds the
 * four things §11.1 lists — an extent, a filter, overrides, a detail level — and every one of
 * them is a *question about the model*. `query.ts` answers it. That is the entire value
 * proposition of a BIM tool: one wall appears in six drawings and remains one wall.
 *
 * ⚠ **The moment a view caches what it resolved to, it is a copy and copies go stale** —
 * which is precisely what a drawing set exists to prevent.
 *
 * ⚠ **What this slice does NOT build**, stated so nobody reads a ✅ as the phase: sheets,
 * titleblocks, viewports, revisions, §13's view-owned annotation, and the plot. Sections,
 * elevations, callouts, legends and schedules are `[not built]` in `VIEW_TYPES` rather than
 * absent, so the gap is a value you can see. `plan.md` §8's exit gate — *an issuable
 * permit-set drawing* — is not met by this slice and is not claimed to be.
 */

import { t } from "../../i18n/t";
import type { Category } from "../element/category";
import type { LevelId, TypeId } from "../element/ids";
import type { ScheduleDefinition } from "./schedule";

/** §11.2's view types. */
export const VIEW_TYPES = [
  "plan",
  /** ⚠ Declared, not built — see the header. A value nobody can select is a visible gap. */
  "reflectedCeilingPlan",
  "section",
  "elevation",
  "callout",
  "threeD",
  "draftingView",
  "legend",
  "schedule",
] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

/** The view types this slice can actually resolve. The rest refuse by name. */
export const BUILT_VIEW_TYPES: ReadonlySet<ViewType> = new Set<ViewType>([
  "plan",
  "reflectedCeilingPlan",
  "section",
  "elevation",
  "callout",
  "threeD",
  // §14.1's schedule, as of Phase 5. ⚠ It resolves through the SAME `resolveView` as a plan —
  // its extent is a category rather than a level, and `schedule.ts` turns the answer into rows.
  "schedule",
]);

export interface ViewCropBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export const POCHE_STYLES = ["none", "solid", "hatch"] as const;
export type PocheStyle = (typeof POCHE_STYLES)[number];

export const ROOM_COLOR_SCHEMES = ["none", "byName", "byDepartment", "byArea"] as const;
export type RoomColorScheme = (typeof ROOM_COLOR_SCHEMES)[number];

/** Default project-level cut pochè (opt-in for legacy/headless models; user projects set firm default). */
export const DEFAULT_CUT_POCHE: PocheStyle = "none";

/** Horizontal cut range relative to a plan or RCP view's level elevation (mm). */
export interface ViewRange {
  topMm: number;
  cutPlaneMm: number;
  bottomMm: number;
  viewDepthMm: number;
}

export const DEFAULT_PLAN_VIEW_RANGE: ViewRange = {
  topMm: 2400,
  cutPlaneMm: 1200,
  bottomMm: 0,
  viewDepthMm: -1200,
};

export const DEFAULT_RCP_VIEW_RANGE: ViewRange = {
  topMm: 3200,
  cutPlaneMm: 1200,
  bottomMm: 1200,
  viewDepthMm: 3600,
};

export const BIM_VIEW_TEMPLATE_IDS = [
  "schematicPoche",
  "permitPlan",
  "detailedPlan",
  "rcp",
  "structuralPlan",
] as const;
export type BimViewTemplateId = (typeof BIM_VIEW_TEMPLATE_IDS)[number];

export interface BimViewTemplate {
  readonly id: BimViewTemplateId;
  readonly scale: number;
  readonly detailLevel: DetailLevel;
  readonly pocheStyle: PocheStyle;
  readonly viewRange: ViewRange;
  readonly showMasses: boolean;
}

export const BIM_VIEW_TEMPLATES: Record<BimViewTemplateId, BimViewTemplate> = {
  schematicPoche: {
    id: "schematicPoche",
    scale: 200,
    detailLevel: "coarse",
    pocheStyle: "solid",
    viewRange: { ...DEFAULT_PLAN_VIEW_RANGE },
    showMasses: false,
  },
  permitPlan: {
    id: "permitPlan",
    scale: 100,
    detailLevel: "medium",
    pocheStyle: "hatch",
    viewRange: { ...DEFAULT_PLAN_VIEW_RANGE },
    showMasses: false,
  },
  detailedPlan: {
    id: "detailedPlan",
    scale: 20,
    detailLevel: "fine",
    pocheStyle: "hatch",
    viewRange: { ...DEFAULT_PLAN_VIEW_RANGE },
    showMasses: false,
  },
  rcp: {
    id: "rcp",
    scale: 100,
    detailLevel: "medium",
    pocheStyle: "solid",
    viewRange: { ...DEFAULT_RCP_VIEW_RANGE },
    showMasses: false,
  },
  structuralPlan: {
    id: "structuralPlan",
    scale: 100,
    detailLevel: "coarse",
    pocheStyle: "solid",
    viewRange: { topMm: 3600, cutPlaneMm: 1200, bottomMm: -600, viewDepthMm: -1800 },
    showMasses: false,
  },
};

/** Resolve active cut pochè using precedence: print/publish override > view override > project default. */
export function resolveViewPocheStyle(
  view: Pick<View, "pocheStyle"> | null | undefined,
  projectDefault: PocheStyle,
  printOverride?: PocheStyle,
): PocheStyle {
  return printOverride ?? view?.pocheStyle ?? projectDefault;
}

/** Apply a reusable BIM view template onto a mutable view in place. */
export function applyViewTemplate(view: View, templateId: BimViewTemplateId): void {
  const tpl = BIM_VIEW_TEMPLATES[templateId];
  view.scale = tpl.scale;
  view.detailLevel = tpl.detailLevel;
  view.pocheStyle = tpl.pocheStyle;
  view.viewRange = { ...tpl.viewRange };
  view.showMasses = tpl.showMasses;
}

export const ELEVATION_DIRECTIONS = ["north", "south", "east", "west"] as const;
export type ElevationDirection = (typeof ELEVATION_DIRECTIONS)[number];

export const VIEW_ORIENTATIONS = ["projectNorth", "trueNorth"] as const;
export type ViewOrientation = (typeof VIEW_ORIENTATIONS)[number];

export interface SectionCut {
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
  readonly depth?: number;
  readonly flip?: boolean;
}

/**
 * §11.5's detail level.
 *
 * > *"A wall at coarse is two lines; at fine it is its layers. This is what lets a 1:100
 * > general arrangement and a 1:20 enlargement share one model without either looking wrong."*
 *
 * ⚠ **A property of the VIEW, which is why `keymap.md` refuses to give it a function key.**
 * That file's §"F4 is deliberately unassigned" says it out loud: detail level is saved with
 * the view and affects what plots, so a chord that silently changed what a sheet will print is
 * a footgun. It belongs in the view's properties and the status bar.
 */
export const DETAIL_LEVELS = ["coarse", "medium", "fine"] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

/**
 * §11.3's filter — *"show or hide elements by category, type, parameter value, phase or
 * level"*.
 *
 * ⚠ **Named and reusable across views, because §11.3 says so and gives the reason:** *"a
 * filter written twice will eventually be written differently."* So a view references a filter
 * by id rather than carrying its own copy.
 *
 * ⚠ **An EMPTY filter shows everything.** The alternative — empty means nothing — would make
 * a newly created view blank, and a drafter would reasonably conclude the model was empty.
 */
export const FILTER_OPERATORS = [
  "equals",
  "notEquals",
  "contains",
  "gt",
  "gte",
  "lt",
  "lte",
] as const;
export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export interface ViewFilterRule {
  readonly parameter: string;
  readonly operator: FilterOperator;
  readonly value: string | number | boolean;
}

/** User-authored reusable View Template (BIM 3.0 Phase C). */
export interface CustomViewTemplate {
  readonly id: string;
  readonly name: string;
  readonly scale: number;
  readonly detailLevel: DetailLevel;
  readonly pocheStyle: PocheStyle;
  readonly viewRange?: ViewRange;
  readonly showMasses: boolean;
  readonly filterIds: readonly string[];
  readonly overrides: readonly GraphicOverride[];
}

export function captureViewTemplate(
  id: string,
  name: string,
  view: View,
  projectPocheDefault: PocheStyle,
): CustomViewTemplate {
  return {
    id,
    name: name.trim() || id,
    scale: view.scale,
    detailLevel: view.detailLevel,
    pocheStyle: view.pocheStyle ?? projectPocheDefault,
    ...(view.viewRange ? { viewRange: { ...view.viewRange } } : {}),
    showMasses: view.showMasses,
    filterIds: [...view.filterIds],
    overrides: view.overrides.map((o) => ({
      ...o,
      target: { ...o.target },
    })),
  };
}

export function applyCustomViewTemplate(view: View, tpl: CustomViewTemplate): void {
  view.scale = tpl.scale;
  view.detailLevel = tpl.detailLevel;
  view.pocheStyle = tpl.pocheStyle;
  if (tpl.viewRange) view.viewRange = { ...tpl.viewRange };
  view.showMasses = tpl.showMasses;
  view.filterIds = [...tpl.filterIds];
  view.overrides = tpl.overrides.map((o) => ({
    ...o,
    target: { ...o.target },
  }));
}

export function applyTemplateToViews(
  views: readonly View[],
  tpl: CustomViewTemplate,
  targetIds?: ReadonlySet<string>,
): number {
  let count = 0;
  for (const v of views) {
    const match = targetIds
      ? targetIds.has(v.id)
      : v.type === "plan" || v.type === "reflectedCeilingPlan";
    if (!match) continue;
    applyCustomViewTemplate(v, tpl);
    count += 1;
  }
  return count;
}

export interface ViewFilter {
  readonly id: string;
  name: string;
  /** Show only these categories. Empty means "no opinion", not "none". */
  categories: Category[];
  /** Show only these types. Empty means no opinion. */
  typeIds: TypeId[];
  /**
   * A parameter that must equal this value. §11.3's *"a fire-strategy plan is a plan with a
   * filter on a fire-rating parameter"*.
   */
  parameter?: { name: string; equals: string | number | boolean };
  /** Rule-based conditions evaluated against instance, type, virtual, and project parameters. */
  rules?: ViewFilterRule[];
  /** Match all rules (default) or any rule. */
  matchMode?: "all" | "any";
  /** ⚠ Inverts the whole test — §11.4 lists "whether the element is visible at all". */
  hide: boolean;
}

/** §11.4's graphic overrides — how the shown elements are drawn in THIS view. */
export interface GraphicOverride {
  /** By category, or by a named filter (§11.4: "by category or by filter"). */
  readonly target: { kind: "category"; category: Category } | { kind: "filter"; filterId: string };
  lineWeight?: number;
  lineColor?: string;
  linetype?: string;
  /** §11.4's halftone — the one a drafter reaches for on an existing building. */
  halftone?: boolean;
  transparency?: number;
  /** Hide entirely in this view. */
  hidden?: boolean;
}

/**
 * A view (§11.1).
 *
 * ⚠ **`level` is the extent for a plan and MUST NOT become a camera.** §11.2's plan is *"a
 * horizontal cut at a level, with a view range"*; the view range itself is not built in this
 * slice and is named in `ROADMAP.md` rather than faked with a default that would silently
 * decide what a plan shows above and below its cut plane.
 */
export interface View {
  readonly id: string;
  name: string;
  readonly type: ViewType;
  /** For a plan: the level it cuts. Absent for a 3D view, which cuts nothing. */
  level?: LevelId;
  /** Optional horizontal cutting line for a `section` view. */
  sectionCut?: SectionCut;
  /** Optional cardinal facing direction for an `elevation` view (default `"south"`). */
  elevationDirection?: ElevationDirection;
  detailLevel: DetailLevel;
  /**
   * The view's scale, as the DENOMINATOR: 1:100 is `100` (§12.1).
   *
   * ⚠ **On the view, not on the viewport** — §12.1 says so, and §13.1 gives the reason:
   * annotation is sized in **paper units**, so a 2.5 mm label is 2.5 mm on the sheet whatever
   * the scale. A view placed at two scales would need its annotation at two sizes at once.
   *
   * ⚠ **A denominator rather than a ratio object**, because that is the number every
   * conversion actually uses: `model = paper × scale`. A `{numerator, denominator}` pair would
   * be two fields where one is used, and the numerator is 1 in every architectural scale.
   */
  scale: number;
  /** Filter ids, applied in order. §11.3 keeps the definitions project-level. */
  filterIds: string[];
  overrides: GraphicOverride[];
  /**
   * §3.6's rule, as a per-view default rather than a hard-coded one: *"masses are hidden by
   * default in plans, sections and elevations and shown by default in 3D views."*
   *
   * ⚠ **Stored on the view rather than computed from its type**, because it is a default a
   * drafter must be able to override — §3.6's whole point is that *"a mass may stay in the
   * model, and often should"*. Computing it would make the rule unarguable, which is the
   * difference between a default and a restriction.
   */
  showMasses: boolean;
  /**
   * §15.1's *"every view has a phase and a phase filter"*.
   *
   * ⚠ **Both optional, and absent means NO OPINION ABOUT TIME** — the view shows what it would
   * have shown before phases existed. That is what makes a model with no phases behave exactly
   * as it did, which `element/phase.ts` argues at length: the alternative turns adding your first
   * phase into a migration, and a drafter whose plans blank concludes the tool is broken.
   *
   * ⚠ **The phase is the MOMENT the view is read from; the filter is how each status is drawn.**
   * §15.1 needs both and neither substitutes for the other: two demolition plans at different
   * phases of a staged refurbishment share a filter and differ only in the moment.
   */
  phaseId?: string;
  phaseFilterId?: string;
  /**
   * §14.1's schedule definition — present only on a `schedule` view.
   *
   * ⚠ **On the VIEW rather than in a table of its own**, which is §14.1's own first sentence:
   * *"same mechanism (§11.1): an extent, a filter, and a display definition."* A schedule
   * inherits §11.3's filters, §11.7's browser and §12.1's placement on a sheet for free, and a
   * parallel object would be a second place that decides which elements something shows.
   */
  schedule?: ScheduleDefinition;
  /** Optional horizontal view range (mm relative to `level.elevation`) for plan/RCP true level cut. */
  viewRange?: ViewRange;
  /** Optional Trace & Reference underlay level displayed translucent beneath this plan/RCP. */
  underlayLevelId?: LevelId;
  /** Optional per-view cut pochè override; undefined inherits `ProjectInfo.cutPocheDefault`. */
  pocheStyle?: PocheStyle;
  /** Optional room color-fill scheme for plan views. */
  roomColorScheme?: RoomColorScheme;
  /** Optional plan-space crop rectangle for `callout` (or cropped plan) views. */
  cropBox?: ViewCropBox;
  /** Optional parent view ID hosting a callout marker referencing this view. */
  parentViewId?: string;
  /** Optional room element ID for an interior room elevation view. */
  roomId?: string;
  /** Optional plan-space origin for a 4-way interior elevation marker hub. */
  interiorOrigin?: { readonly x: number; readonly y: number };
  /** Optional per-view design-option overrides (`optionSetId -> optionId`). */
  designOptionOverrides?: Record<string, string>;
  /** Optional north orientation (`projectNorth` default vs `trueNorth` from shared coordinates). */
  orientation?: ViewOrientation;
}

/** A new view of a type, with §11's defaults. */
export function makeView(id: string, name: string, type: ViewType, level?: LevelId): View {
  return {
    id,
    name,
    type,
    level,
    // ⚠ `medium` rather than `fine`: `fine` is what the emitter did before views existed, so
    // defaulting to it would mean creating a view changed nothing and the feature would look
    // broken. `medium` is also what a general-arrangement plan actually wants.
    detailLevel: type === "threeD" || type === "callout" ? "fine" : "medium",
    // 1:100 — the general-arrangement scale an architectural plan is drawn at, and what §11.5's
    // "medium" default is calibrated for. Callout defaults to 1:20 enlargement.
    scale: type === "callout" ? 20 : 100,
    filterIds: [],
    overrides: [],
    showMasses: type === "threeD",
    ...(type === "reflectedCeilingPlan" ? { viewRange: { ...DEFAULT_RCP_VIEW_RANGE } } : {}),
  };
}

/** Views in a stable order — deterministic, invariant 11. */
export function sortedViews(views: readonly View[]): View[] {
  return [...views].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

/** Why this view cannot be resolved yet, or null. */
export function viewRefusal(view: View): string | null {
  if (!BUILT_VIEW_TYPES.has(view.type)) {
    return (
      `A ${view.type} view is specified and not built — this slice resolves ` +
      `plans and 3D views. It draws nothing rather than drawing a plan and calling it a section.`
    );
  }
  if ((view.type === "plan" || view.type === "reflectedCeilingPlan") && !view.level) {
    return `A plan cuts a level and "${view.name}" names none`;
  }
  if (view.type === "callout") {
    if (!view.level) {
      return t("bim.view.refuseCalloutLevel", { name: view.name });
    }
    if (!view.cropBox) {
      return t("bim.view.refuseCalloutCrop", { name: view.name });
    }
  }
  // ⚠ A schedule with no definition has no EXTENT — §14.1's extent is the category, so a
  // schedule that names none is not a schedule of anything. Refused by name rather than
  // resolving to every element in the model, which would read as a working schedule.
  if (view.type === "schedule" && !view.schedule) {
    return `A schedule is OF a category and "${view.name}" names none`;
  }
  return null;
}

/**
 * How a scale reads on a drawing (§12.1's view title, §12.2's titleblock field).
 *
 * ⚠ **Composed, never stored.** A stored label would be a second copy of the number and would
 * disagree with it the first time somebody changed the scale — §12.2's "typed twice" applied
 * to the one field a titleblock is most often wrong about.
 */
export function scaleLabel(view: Pick<View, "scale">): string {
  return `1 : ${Math.round(view.scale)}`;
}

/**
 * A length in PAPER millimetres, converted to model units at a view's scale (§13.1).
 *
 * > *"All annotation is sized in paper units — a 2.5 mm text height is 2.5 mm on the sheet at
 * > every view scale."*
 *
 * ⚠ **This is the one conversion, and everything annotative goes through it.** Two call sites
 * doing `size * scale` by hand is how a grid bubble and a dimension end up different sizes on
 * the same sheet.
 */
export function paperToModel(paperMm: number, view: Pick<View, "scale">): number {
  return paperMm * view.scale;
}
