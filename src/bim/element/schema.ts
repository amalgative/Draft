/**
 * zod schemas for the element model (Phase 0's deliverable, plan.md §8).
 *
 * **NEW in Build.** These validate what crosses the IPC bridge and what comes back out
 * of a `.ambd` file. They are deliberately separate from the TypeScript types: the
 * types say what the model IS, these say what a *file* is allowed to contain, and the
 * two diverge the moment a file written by an older build is opened.
 *
 * ⚠ **Forward compatibility is a per-ROW concern, inherited from Draft's `.amdr`
 * lesson** (`io/amdr.ts`): a malformed row is dropped and COUNTED, never allowed to
 * fail the whole parse. A `.ambd` with one grid whose `bubbleStart` a newer build wrote
 * as a string must not refuse to open a building.
 */

import { z } from "zod";
import { CATEGORIES } from "./category";
import { PARAMETER_KINDS } from "./parameter";
import { ISSUE_KINDS, type IssueKind, type IssueMute } from "./issue";
import type { Element } from "./element";
import type { ElementType } from "./elementType";
import type { Grid } from "./datum/grid";
import type { Level } from "./datum/level";
import {
  DEFAULT_CUT_POCHE,
  DETAIL_LEVELS,
  ELEVATION_DIRECTIONS,
  FILTER_OPERATORS,
  POCHE_STYLES,
  ROOM_COLOR_SCHEMES,
  VIEW_ORIENTATIONS,
  VIEW_TYPES,
  type CustomViewTemplate,
  type View,
  type ViewFilter,
} from "../views/view";
import type { FederatedLink } from "./federation";
import type { BimWorkset } from "./workset";
import { AREA_PLAN_POLICIES, type AreaProgramTarget } from "../views/areaPlan";
import {
  FAMILY_CONNECTOR_KINDS,
  type CustomFamilyDef,
} from "./customFamily";
import { FAMILY_DISCIPLINES } from "./family";
import {
  SHEET_SIZES,
  TITLEBLOCK_FIELDS,
  type Sheet,
  type SheetSize,
  type Titleblock,
  type Viewport,
} from "../views/sheet";
import type {
  AnnotationText,
  DetailOverlayAnnotation,
  Dimension,
  Tag,
} from "../views/annotation";
import {
  DETAIL_OVERLAY_KINDS,
  DETAIL_OVERLAY_PATTERNS,
  SPOT_KINDS,
  TAG_SHAPES,
} from "../views/annotation";
import type { Revision, RevisionCloud } from "../views/revision";
import { BOUNDARY_RULES, DEFAULT_BOUNDARY_RULE } from "./room";
import { DEFAULT_STAIR_RULE_SET, STAIR_RULE_SET_IDS } from "./stair";
import type { ProjectInfo } from "./model";
import type { Phase } from "./phase";
import { LINK_MEASURES, type QuantityLink } from "./quantityLink";
import { AREA_BASES } from "./quantity";

/**
 * Sheet size names as a tuple zod can build an enum from.
 *
 * ⚠ **Typed as `SheetSize`, not widened to `string`** — the same cast `ISSUE_KIND_VALUES`
 * makes just below, and for the same reason: `z.enum` over `string[]` infers `string`, which
 * would let the schema validate a size nothing can draw *and* make the persistence guard pass
 * vacuously. Derived from `SHEET_SIZES` rather than written out, so a new size is validated
 * the moment it is declared.
 */
const SHEET_SIZE_NAMES = Object.keys(SHEET_SIZES) as [SheetSize, ...SheetSize[]];

/**
 * An array whose malformed ROWS are dropped rather than failing the document.
 *
 * ⚠ **`.catch(null)` per row, not `.catch([])` on the array**, and the difference is
 * the whole point: catching at the array level throws away every row because one was
 * bad, converting a small loss into a large silent one. The nulls are filtered by the
 * reader, which COUNTS them — a drop nobody is told about is the failure this guards.
 *
 * Copied in shape, not in code, from `io/amdr.ts`'s `lenientRows`. ⚠ Kept separate on
 * purpose: that one is VENDORED and must not gain a Build-shaped caller.
 */
export const lenientRows = <T extends z.ZodTypeAny>(row: T) => z.array(row.nullable().catch(null));

export const CategorySchema = z.enum(CATEGORIES);
export const ParameterKindSchema = z.enum(PARAMETER_KINDS);
export const ParameterBindingSchema = z.enum(["type", "instance"]);

export const ParameterValueSchema = z.union([z.number(), z.string(), z.boolean(), z.null()]);
export const ParametersSchema = z.record(z.string(), ParameterValueSchema);

export const ParameterDefSchema = z.object({
  name: z.string().min(1),
  kind: ParameterKindSchema,
  binding: ParameterBindingSchema,
  choices: z.array(z.string()).optional(),
  formula: z.string().optional(),
});

export const ProjectParamKindSchema = z.enum([
  "text",
  "number",
  "length",
  "area",
  "yesNo",
  "choice",
]);

export const ProjectParameterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: ProjectParamKindSchema,
  binding: ParameterBindingSchema,
  categories: z.array(CategorySchema).min(1),
  choices: z.array(z.string()).optional(),
  defaultValue: ParameterValueSchema.optional(),
  group: z.string().optional(),
});

export const LevelSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  elevation: z.number().finite(),
  story: z.boolean(),
  generatesPlan: z.boolean(),
});

const PointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

export const GridSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  sequence: z.enum(["letter", "number"]),
  start: PointSchema,
  end: PointSchema,
  bubbleStart: z.boolean(),
  bubbleEnd: z.boolean(),
  bottomLevelId: z.string().nullable(),
  topLevelId: z.string().nullable(),
});

export const ElementTypeSchema = z.object({
  id: z.string().min(1),
  category: CategorySchema,
  name: z.string(),
  parameters: z.array(ParameterDefSchema),
  values: ParametersSchema,
  members: z.array(z.string()).optional(),
});

export const HostRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("level"), id: z.string().min(1) }),
  z.object({ kind: z.literal("grid"), id: z.string().min(1) }),
  z.object({ kind: z.literal("element"), id: z.string().min(1) }),
  z.object({ kind: z.literal("referencePlane"), id: z.string().min(1) }),
]);

/**
 * An element's own geometry — its location line or boundary (spec.md §4.1, §6.1).
 *
 * ⚠ **This schema was MISSING and its absence lost every building.** `ElementSchema`
 * declared no `location`, and a zod object strips what it does not declare — so
 * `model.load` parsed a saved model into elements with no location line, `emitWall`
 * refused each one with *"has no location line to build from"*, and the drawing came
 * back empty. Phase 0's exit gate (*"a level and a grid exist, save and reopen"*) stayed
 * green because a level and a grid are not elements and do not pass through here.
 *
 * ⚠ **The round-trip test went green by vacuum**, which is the reusable half: it built a
 * wall and a door carrying no `location`, so the field that was dropped was never present
 * to be dropped. Same shape as `alias15.test.ts` parsing an alias table that did not
 * exist (`ENGINE_FORK.md` §4). **A round-trip test is only as strong as the richest
 * object it round-trips**, so `ambd.test.ts` now regenerates after reopening and asserts
 * geometry comes out — asserting the field survives would have been weaker, because it
 * checks the thing I already knew to look for.
 */
export const ElementCurveSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("line"), start: PointSchema, end: PointSchema }),
  z.object({
    kind: z.literal("arc"),
    center: PointSchema,
    radius: z.number().finite(),
    startAngle: z.number().finite(),
    endAngle: z.number().finite(),
  }),
  z.object({ kind: z.literal("boundary"), points: z.array(PointSchema) }),
  // §7.3's open sketched path. ⚠ A new member of this union is a new PERSISTED shape, and the
  // type-level guard below cannot see inside a discriminated union — it checks `Element`'s keys,
  // and `location` is one key whichever member it holds. So this row is the only thing standing
  // between an open path and a railing that reopens as a straight line between its two ends.
  z.object({ kind: z.literal("polyline"), points: z.array(PointSchema) }),
]);

export const ElementSchema = z.object({
  id: z.string().min(1),
  category: CategorySchema,
  typeId: z.string().min(1),
  host: HostRefSchema,
  level: z.string().min(1),
  /**
   * Absent for an element positioned entirely by its host — a door's position along its
   * wall is a parameter, because it genuinely is a number (`element.ts`).
   *
   * ⚠ **Optional, not defaulted.** An element with no location and an element whose
   * location failed to parse must not become the same thing: the first is a door, the
   * second is a wall that has lost its line, and a default would make the wall look like
   * a door to everything downstream.
   */
  location: ElementCurveSchema.optional(),
  parameters: ParametersSchema,
  derivedFrom: z.string().optional(),
  /**
   * §3.6's live link to a mass face. Persisted, because a model that reopened with its
   * walls no longer following the mass they were made from would have quietly turned a
   * design method back into a sketch.
   *
   * ⚠ Separate from `derivedFrom` — see `element.ts`'s table. Detaching clears this and
   * leaves that, and a file has to be able to hold both states.
   */
  massAssociation: z
    .object({
      massId: z.string().min(1),
      faceIndex: z.number().int().nonnegative(),
      faceCount: z.number().int().positive(),
    })
    .optional(),
  /**
   * §1.7's assembly membership. ⚠ **The PLACEMENT is persisted with it**, because re-deriving it
   * from a part's geometry would read back an answer the first direct edit to any part makes
   * wrong — and surviving that is the whole reason the field exists.
   */
  assembly: z
    .object({
      typeId: z.string().min(1),
      instanceId: z.string().min(1),
      at: PointSchema,
      rotation: z.number().finite(),
    })
    .optional(),
});

/**
 * A mute — **the only part of §0.6 that is persisted** (B17).
 *
 * ⚠ There is deliberately no `IssueSchema`. An issue is derived and recomputed; a
 * schema for one would be a schema for something no file may contain, and its
 * existence would invite someone to write it out.
 */
/**
 * The kinds, as a tuple zod can build an enum from.
 *
 * ⚠ **Typed as `IssueKind`, not widened to `string`**, and the cast is doing real work:
 * `z.enum` over `string[]` would validate a mute whose kind nothing routes, and §0.6's
 * whole point is that every kind has a surface. Derived from `ISSUE_KINDS` rather than
 * written out, so a new kind is validated the moment it is declared.
 */
const ISSUE_KIND_VALUES = Object.keys(ISSUE_KINDS) as [IssueKind, ...IssueKind[]];

export const IssueMuteSchema = z.object({
  kind: z.enum(ISSUE_KIND_VALUES),
  subject: z.string().nullable(),
  note: z.string().optional(),
});

export const SharedCoordinatesSchema = z.object({
  projectBasePoint: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
  }),
  surveyPoint: z.object({
    easting: z.number().finite(),
    northing: z.number().finite(),
    elevation: z.number().finite(),
  }),
  trueNorthDeg: z.number().finite(),
  crsName: z.string().optional(),
  geodeticDatum: z.string().optional(),
  verticalDatum: z.string().optional(),
  mapScale: z.number().finite().positive().optional(),
});

export const WorksetZoneBoundsSchema = z.object({
  minX: z.number().finite(),
  minY: z.number().finite(),
  maxX: z.number().finite(),
  maxY: z.number().finite(),
});

export const BimWorksetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  discipline: z.enum(["architecture", "structure", "mep", "interiors", "site", "sheets", "coordination"]),
  owner: z.string(),
  color: z.string().min(1),
  levelIds: z.array(z.string()),
  zone: WorksetZoneBoundsSchema.optional(),
  elementIds: z.array(z.string()),
  lockedBy: z.string().optional(),
});

export const FederatedLinkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  format: z.enum(["ambd", "ifc"]),
  sourcePath: z.string(),
  discipline: z.enum(["architecture", "structural", "mep", "site", "other"]),
  visible: z.boolean(),
  halftone: z.boolean(),
  loaded: z.boolean(),
  offsetX: z.number().finite(),
  offsetY: z.number().finite(),
  offsetZ: z.number().finite(),
  rotationDeg: z.number().finite(),
});

export const AreaProgramTargetSchema = z.object({
  id: z.string().min(1),
  department: z.string().min(1),
  policy: z.enum(AREA_PLAN_POLICIES),
  targetAreaM2: z.number().finite().nonnegative(),
});

export const ProjectInfoSchema = z.object({
  name: z.string(),
  number: z.string(),
  status: z.string(),
  clientName: z.string(),
  projectAddress: z.string(),
  siteAddress: z.string(),
  issueDate: z.string(),
  drawnBy: z.string(),
  checkedBy: z.string(),
  /**
   * §9.1's room boundary rule.
   *
   * ⚠ **Defaulted, so a file written before rooms existed still opens** — and defaulted to the
   * SAME constant the model uses, not a literal repeated here. Two defaults would mean a
   * reopened project measured its rooms differently from the one that saved it.
   */
  boundaryRule: z.enum(BOUNDARY_RULES).default(DEFAULT_BOUNDARY_RULE),
  /**
   * §7.1's stair rule set.
   *
   * ⚠ **Defaulted to the same constant the model uses**, for `boundaryRule`'s reason: two
   * defaults would mean a reopened project checking its stairs against a different code from
   * the one that saved it — and every message would name that different code confidently.
   */
  stairRuleSet: z.enum(STAIR_RULE_SET_IDS).default(DEFAULT_STAIR_RULE_SET),
  cutPocheDefault: z.enum(POCHE_STYLES).default(DEFAULT_CUT_POCHE),
  sharedCoordinates: SharedCoordinatesSchema.optional(),
  custom: z.record(z.string(), z.string()),
});

/**
 * A §4.3 join override — the second authored thing in the file, after an issue mute.
 *
 * ⚠ **The junction KEY is stored, not the junction.** A junction is derived (it is recomputed
 * from the walls on every regeneration), so persisting one would store a fact that goes stale
 * the moment a wall moves. The key names the two walls and which ends meet, which is exactly as
 * durable as the walls themselves — and if one is deleted, the override simply never matches
 * again.
 */
export const JoinOverrideSchema = z.object({
  key: z.string().min(1),
  style: z.enum(["mitre", "butt", "none"]),
});

/**
 * §11's views and §11.3's named filters.
 *
 * ⚠ **A view is persisted because it is AUTHORED** — a saved question about this building,
 * which §11.7's project browser lists and a drafter expects to reopen. ⚠ **What it resolves
 * TO is not persisted**, because that is derived (B7): storing it would be the copy §11.1
 * forbids, and it would go stale the moment an element moved.
 */
export const FilterOperatorSchema = z.enum(FILTER_OPERATORS);

export const ViewFilterRuleSchema = z.object({
  parameter: z.string().min(1),
  operator: FilterOperatorSchema,
  value: z.union([z.string(), z.number(), z.boolean()]),
});

export const ViewFilterSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  categories: z.array(CategorySchema),
  typeIds: z.array(z.string()),
  parameter: z
    .object({
      name: z.string().min(1),
      equals: z.union([z.string(), z.number(), z.boolean()]),
    })
    .optional(),
  rules: z.array(ViewFilterRuleSchema).optional(),
  matchMode: z.enum(["all", "any"]).optional(),
  hide: z.boolean(),
});

export const GraphicOverrideSchema = z.object({
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("category"), category: CategorySchema }),
    z.object({ kind: z.literal("filter"), filterId: z.string().min(1) }),
  ]),
  lineWeight: z.number().finite().optional(),
  lineColor: z.string().optional(),
  linetype: z.string().optional(),
  halftone: z.boolean().optional(),
  transparency: z.number().finite().optional(),
  hidden: z.boolean().optional(),
});

export const ViewSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  type: z.enum(VIEW_TYPES),
  level: z.string().optional(),
  sectionCut: z
    .object({
      start: PointSchema,
      end: PointSchema,
      depth: z.number().finite().positive().optional(),
      flip: z.boolean().optional(),
    })
    .optional(),
  elevationDirection: z.enum(ELEVATION_DIRECTIONS).optional(),
  detailLevel: z.enum(DETAIL_LEVELS),
  scale: z.number().finite().positive(),
  filterIds: z.array(z.string()),
  overrides: z.array(GraphicOverrideSchema),
  showMasses: z.boolean(),
  // §15.1's phase and phase filter. ⚠ Optional, and absent means the view has no opinion about
  // time — which is what makes a pre-phases file reopen unchanged rather than needing a default
  // phase invented for it at load.
  phaseId: z.string().optional(),
  phaseFilterId: z.string().optional(),
  /**
   * §14.1's schedule definition. ⚠ **Persisted, because it is AUTHORED** — the columns somebody
   * chose, the grouping and the totals are a drawing, not a derivation. The ROWS are not here
   * and must never be: §14.1's *"there is only one place the value lives"* is the element.
   */
  schedule: z
    .object({
      category: CategorySchema,
      fields: z.array(z.object({ key: z.string().min(1), heading: z.string().optional() })),
      sortBy: z.array(z.string()),
      groupBy: z.string().optional(),
      totals: z.array(z.string()),
      itemize: z.boolean(),
    })
    .optional(),
  viewRange: z
    .object({
      topMm: z.number().finite(),
      cutPlaneMm: z.number().finite(),
      bottomMm: z.number().finite(),
      viewDepthMm: z.number().finite(),
    })
    .optional(),
  underlayLevelId: z.string().optional(),
  pocheStyle: z.enum(POCHE_STYLES).optional(),
  roomColorScheme: z.enum(ROOM_COLOR_SCHEMES).optional(),
  cropBox: z
    .object({
      minX: z.number().finite(),
      minY: z.number().finite(),
      maxX: z.number().finite(),
      maxY: z.number().finite(),
    })
    .optional(),
  parentViewId: z.string().min(1).optional(),
  roomId: z.string().min(1).optional(),
  interiorOrigin: PointSchema.optional(),
  designOptionOverrides: z.record(z.string(), z.string()).optional(),
  orientation: z.enum(VIEW_ORIENTATIONS).optional(),
});

export const DesignOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export const DesignOptionSetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  primaryOptionId: z.string().min(1),
  options: z.array(DesignOptionSchema),
});

/**
 * §13's annotation.
 *
 * ⚠ **A dimension stores element REFERENCES, never coordinates** — see `annotation.ts`. A
 * persisted point would give a dimension that reads 4500 after the wall became 5000, which is
 * a drawing that says something false.
 */
const ElementReferenceSchema = z.union([
  z.object({
    elementId: z.string().min(1),
    at: z.enum(["start", "end", "centre", "faceLeft", "faceRight"]),
  }),
  z.object({
    gridId: z.string().min(1),
    at: z.enum(["start", "end", "mid"]),
  }),
]);

export const AnnotationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("dimension"),
    id: z.string().min(1),
    viewId: z.string().min(1),
    from: ElementReferenceSchema,
    to: ElementReferenceSchema,
    offsetMm: z.number().finite(),
    textOverride: z.string().optional(),
    chainId: z.string().optional(),
    equalize: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("tag"),
    id: z.string().min(1),
    viewId: z.string().min(1),
    elementId: z.string().min(1),
    parameter: z.string().min(1),
    offsetMm: z.object({ x: z.number().finite(), y: z.number().finite() }),
    shape: z.enum(TAG_SHAPES).optional(),
  }),
  z.object({
    kind: z.literal("text"),
    id: z.string().min(1),
    viewId: z.string().min(1),
    at: z.object({ x: z.number().finite(), y: z.number().finite() }),
    content: z.string(),
    heightMm: z.number().finite().positive(),
  }),
  z.object({
    kind: z.literal("spot"),
    id: z.string().min(1),
    viewId: z.string().min(1),
    spotKind: z.enum(SPOT_KINDS),
    at: z.object({ x: z.number().finite(), y: z.number().finite() }),
    elementId: z.string().min(1).optional(),
    offsetMm: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  }),
  z.object({
    kind: z.literal("detail"),
    id: z.string().min(1),
    viewId: z.string().min(1),
    detailKind: z.enum(DETAIL_OVERLAY_KINDS),
    points: z.array(PointSchema).min(2),
    widthMm: z.number().finite().positive().optional(),
    pattern: z.enum(DETAIL_OVERLAY_PATTERNS).optional(),
    color: z.string().optional(),
    label: z.string().optional(),
  }),
]);

export const FamilySymbolicPrimitiveSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("line"),
    x1: z.number().finite(),
    y1: z.number().finite(),
    x2: z.number().finite(),
    y2: z.number().finite(),
  }),
  z.object({
    kind: z.literal("rect"),
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite().positive(),
    depth: z.number().finite().positive(),
  }),
  z.object({
    kind: z.literal("circle"),
    cx: z.number().finite(),
    cy: z.number().finite(),
    radius: z.number().finite().positive(),
  }),
]);

export const FamilySolidPrimitiveSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("box"),
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
    width: z.number().finite().positive(),
    depth: z.number().finite().positive(),
    height: z.number().finite().positive(),
  }),
  z.object({
    kind: z.literal("cylinder"),
    cx: z.number().finite(),
    cy: z.number().finite(),
    z: z.number().finite(),
    radius: z.number().finite().positive(),
    height: z.number().finite().positive(),
  }),
  z.object({
    kind: z.literal("extrusion"),
    z: z.number().finite(),
    height: z.number().finite().positive(),
    loop: z.array(PointSchema).min(3),
  }),
]);

export const FamilyConnectorDefSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(FAMILY_CONNECTOR_KINDS),
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  diameterMm: z.number().finite().positive().optional(),
});

export const CustomFamilyTypeVariantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  widthMm: z.number().finite().positive(),
  depthMm: z.number().finite().positive(),
  heightMm: z.number().finite().positive(),
  elevationOffsetMm: z.number().finite().optional(),
  specCode: z.string().optional(),
});

export const CustomFamilyDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  discipline: z.enum(FAMILY_DISCIPLINES),
  widthMm: z.number().finite().positive(),
  depthMm: z.number().finite().positive(),
  heightMm: z.number().finite().positive(),
  elevationOffsetMm: z.number().finite(),
  ifcClass: z.string().optional(),
  specCode: z.string().optional(),
  symbolic2D: z.array(FamilySymbolicPrimitiveSchema),
  solids3D: z.array(FamilySolidPrimitiveSchema),
  connectors: z.array(FamilyConnectorDefSchema).optional(),
  types: z.array(CustomFamilyTypeVariantSchema).optional(),
  formulas: z.record(z.string(), z.string()).optional(),
});

export const CustomViewTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  scale: z.number().finite().positive(),
  detailLevel: z.enum(DETAIL_LEVELS),
  pocheStyle: z.enum(POCHE_STYLES),
  viewRange: z
    .object({
      topMm: z.number().finite(),
      cutPlaneMm: z.number().finite(),
      bottomMm: z.number().finite(),
      viewDepthMm: z.number().finite(),
    })
    .optional(),
  showMasses: z.boolean(),
  filterIds: z.array(z.string()),
  overrides: z.array(GraphicOverrideSchema),
});

/** §12's sheets, viewports and titleblocks. */
export const ViewportSchema = z.object({
  id: z.string().min(1),
  viewId: z.string().min(1),
  at: z.object({ x: z.number().finite(), y: z.number().finite() }),
  widthMm: z.number().finite().positive().optional(),
  heightMm: z.number().finite().positive().optional(),
  renderedImageDataUrl: z.string().optional(),
  renderedLabel: z.string().optional(),
  renderedCropMode: z.enum(["fill", "fit"]).optional(),
  showTitle: z.boolean(),
});

export const TitleblockSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  size: z.enum(SHEET_SIZE_NAMES),
  fields: z.array(z.enum(TITLEBLOCK_FIELDS)),
});

export const SheetSchema = z.object({
  id: z.string().min(1),
  number: z.string(),
  name: z.string(),
  titleblockId: z.string().optional(),
  orientation: z.enum(["landscape", "portrait"]).optional(),
  viewports: z.array(ViewportSchema),
});

/**
 * §15.1's phase — **AUTHORED, and therefore persisted.**
 *
 * ⚠⚠ **This was MISSING until 2026-07-31 and phases did not survive a save**, which is the
 * `Element.location` failure a third time: modelled, commanded, drawn — and absent from the
 * document, so `ElementModel.phasesById` came back empty on every reopen. ⚠ Worse than merely
 * empty: an element's phase assignment lives in its PARAMETERS and does persist, so a reopened
 * model carried elements pointing at phase ids that no longer existed — §15.1's three plans
 * collapsing into one, with nothing saying why.
 *
 * ⚠⚠ **§15.1's phase FILTERS are deliberately NOT here, and that is B17's split rather than an
 * omission.** The four §15.1 names are seeded by `ElementModel`'s constructor with stable ids and
 * nothing authors a fifth or edits one's rules — so they are DERIVED, and persisting them would
 * freeze today's defaults into every old file, so that correcting a shipped filter would silently
 * not reach the drawings that already use it. **The day a practice can edit one (§15.1's graphics
 * are defaults a practice changes), a filter becomes authored and must be persisted the same
 * day.** That is the trigger, written down rather than left to be rediscovered.
 */
export const PhaseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  order: z.number().finite(),
});

/**
 * §18.3's quantity link — **AUTHORED, and persisted from its first day.**
 *
 * ⚠⚠ **It stores which elements and what to measure, and NEVER the number.** The value is
 * re-measured from the model on every read (`io/quantityLink.ts`), because §18.3's promise is that
 * the link is live — and a stored quantity is the one stale copy in this family that would reach
 * somebody's price. A `value` field here would look like a harmless cache and would be the bug.
 *
 * ⚠ `basis` is optional in the SHAPE and conditionally required in the RULE: §14.3 gives three
 * bases to a measured quantity and none to a count. `linkRefusal` carries that, because a shape
 * check cannot say "required for three of four values" without burying the clause in a `.refine`.
 */
export const QuantityLinkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  elementIds: z.array(z.string().min(1)),
  measure: z.enum(LINK_MEASURES),
  basis: z.enum(AREA_BASES).optional(),
});

/** §12.4's project-level revision record. */
export const RevisionSchema = z.object({
  id: z.string().min(1),
  number: z.string(),
  date: z.string(),
  description: z.string(),
  issuedBy: z.string(),
  issued: z.boolean(),
});

/** §12.4's revision cloud — view-owned (B8), citing one revision. */
export const RevisionCloudSchema = z.object({
  id: z.string().min(1),
  viewId: z.string().min(1),
  revisionId: z.string().min(1),
  from: PointSchema,
  to: PointSchema,
});

// ---------------------------------------------------------------------------
// ⚠ The guard against a field that is modelled but not persisted
// ---------------------------------------------------------------------------
//
// **This exists because `Element.location` was modelled and not persisted, and it lost
// every building.** A zod object strips what it does not declare, so a field added to a
// model type and forgotten here does not fail — it *silently stops surviving a save*, and
// the next reader sees a well-formed model that has quietly lost something.
//
// ⚠ **A runtime test could not hold this**, which is why it is a type. Any fixture-based
// check only round-trips the fields whoever wrote the fixture thought of — which is
// exactly how the original round-trip test passed while walls were losing their lines.
// `keyof` is derived from the type itself, so it cannot go stale.
//
// ⚠ **It lives in `src/`, not in a test file, on purpose**: `CLAUDE.md` records that
// `tsconfig.test.json` sees only test files and their imports, so a guard placed in a test
// would be checked by `npm test` and skipped by `npm run typecheck`. Here, both see it.
//
// **When this fails**, the fix is to add the field to the schema above — not to widen the
// type below. Widening it restores the silence this was written to break.
//
// ⚠ **It belongs on a PERSISTENCE schema, not on a WIRE schema, and the difference is not a
// detail.** `.ambd` is meant to hold everything the model is, so a field it does not declare
// is a field that is lost. The family's vendored wire schemas are the opposite by design —
// `protocol/markup.ts` and `sheet.ts` validate the invariants and `.passthrough()` the
// type-specific payload, which is what lets a server route a markup it has never heard of.
// Applying this guard there would fail on exactly the fields passthrough exists to carry.
// Recorded because "copy this everywhere" was the obvious next thought and it is wrong.

/** Keys a model type declares that its schema does not. Must be `never`. */
type Unpersisted<Model, Schema> = Exclude<keyof Model, keyof Schema>;

/** Compiles only while nothing is modelled-but-unpersisted. */
type NothingUnpersisted<Model, Schema> = Unpersisted<Model, Schema> extends never ? true : never;

const _elementIsFullyPersisted: NothingUnpersisted<Element, z.infer<typeof ElementSchema>> = true;
const _typeIsFullyPersisted: NothingUnpersisted<
  ElementType,
  z.infer<typeof ElementTypeSchema>
> = true;
const _levelIsFullyPersisted: NothingUnpersisted<Level, z.infer<typeof LevelSchema>> = true;
const _gridIsFullyPersisted: NothingUnpersisted<Grid, z.infer<typeof GridSchema>> = true;
const _muteIsFullyPersisted: NothingUnpersisted<IssueMute, z.infer<typeof IssueMuteSchema>> = true;
const _viewIsFullyPersisted: NothingUnpersisted<View, z.infer<typeof ViewSchema>> = true;
const _filterIsFullyPersisted: NothingUnpersisted<
  ViewFilter,
  z.infer<typeof ViewFilterSchema>
> = true;
const _dimensionIsFullyPersisted: NothingUnpersisted<
  Dimension,
  Extract<z.infer<typeof AnnotationSchema>, { kind: "dimension" }>
> = true;
const _tagIsFullyPersisted: NothingUnpersisted<
  Tag,
  Extract<z.infer<typeof AnnotationSchema>, { kind: "tag" }>
> = true;
const _textIsFullyPersisted: NothingUnpersisted<
  AnnotationText,
  Extract<z.infer<typeof AnnotationSchema>, { kind: "text" }>
> = true;
const _detailOverlayIsFullyPersisted: NothingUnpersisted<
  DetailOverlayAnnotation,
  Extract<z.infer<typeof AnnotationSchema>, { kind: "detail" }>
> = true;
const _sheetIsFullyPersisted: NothingUnpersisted<Sheet, z.infer<typeof SheetSchema>> = true;
const _revisionIsFullyPersisted: NothingUnpersisted<Revision, z.infer<typeof RevisionSchema>> =
  true;
const _cloudIsFullyPersisted: NothingUnpersisted<
  RevisionCloud,
  z.infer<typeof RevisionCloudSchema>
> = true;
const _viewportIsFullyPersisted: NothingUnpersisted<
  Viewport,
  z.infer<typeof ViewportSchema>
> = true;
const _titleblockIsFullyPersisted: NothingUnpersisted<
  Titleblock,
  z.infer<typeof TitleblockSchema>
> = true;
/**
 * ⚠ **`ProjectInfo` had NO GUARD until 2026-07-31, and it is the shape most exposed to this
 * failure.** Fifteen persisted shapes were guarded and the project record — §1.8's one-per-model
 * bag of loose scalars, the shape a new field is *most casually* added to — was not. Found while
 * adding §7.1's `stairRuleSet` to it: the field would have been modelled, defaulted, chosen by a
 * command, and silently absent from every reopened file, with each stair then checked against
 * whichever code the default happened to be. **Exactly the `Element.location` defect that lost
 * every saved building on 2026-07-30**, in the one place the fix had not been applied.
 */
const _projectIsFullyPersisted: NothingUnpersisted<
  ProjectInfo,
  z.infer<typeof ProjectInfoSchema>
> = true;
/**
 * ⚠ **And the seventeenth shape, added the day its absence was found.** A guard cannot fire on a
 * schema that does not exist — `Phase` had no schema at all, so there was nothing for
 * `NothingUnpersisted` to check. **The guard protects a persisted shape from losing a FIELD; it
 * cannot protect the model from losing a whole COLLECTION**, and that is the gap `ambd.test.ts`'s
 * new round-trip covers instead.
 */
const _phaseIsFullyPersisted: NothingUnpersisted<Phase, z.infer<typeof PhaseSchema>> = true;
/**
 * ⚠ **Guarded on the day it was written**, rather than added to the list later — which is the
 * habit `FAMILY_LOG.md` asks for after `ProjectInfo` went fifteen shapes without one. A link that
 * silently lost its `basis` on save would reopen as a centre-line quantity wearing a finish-face
 * label, and cross the boundary into a price.
 */
const _quantityLinkIsFullyPersisted: NothingUnpersisted<
  QuantityLink,
  z.infer<typeof QuantityLinkSchema>
> = true;
const _customFamilyIsFullyPersisted: NothingUnpersisted<
  CustomFamilyDef,
  z.infer<typeof CustomFamilyDefSchema>
> = true;
const _customViewTemplateIsFullyPersisted: NothingUnpersisted<
  CustomViewTemplate,
  z.infer<typeof CustomViewTemplateSchema>
> = true;
const _federatedLinkIsFullyPersisted: NothingUnpersisted<
  FederatedLink,
  z.infer<typeof FederatedLinkSchema>
> = true;
const _areaProgramTargetIsFullyPersisted: NothingUnpersisted<
  AreaProgramTarget,
  z.infer<typeof AreaProgramTargetSchema>
> = true;
const _bimWorksetIsFullyPersisted: NothingUnpersisted<
  BimWorkset,
  z.infer<typeof BimWorksetSchema>
> = true;

// Referenced so the declarations are not dead code to a linter, and so a future reader
// sees they are assertions rather than unused constants.
export const PERSISTENCE_GUARDS = [
  _elementIsFullyPersisted,
  _typeIsFullyPersisted,
  _levelIsFullyPersisted,
  _gridIsFullyPersisted,
  _muteIsFullyPersisted,
  _viewIsFullyPersisted,
  _filterIsFullyPersisted,
  _dimensionIsFullyPersisted,
  _tagIsFullyPersisted,
  _textIsFullyPersisted,
  _detailOverlayIsFullyPersisted,
  _sheetIsFullyPersisted,
  _revisionIsFullyPersisted,
  _cloudIsFullyPersisted,
  _viewportIsFullyPersisted,
  _titleblockIsFullyPersisted,
  _projectIsFullyPersisted,
  _phaseIsFullyPersisted,
  _quantityLinkIsFullyPersisted,
  _customFamilyIsFullyPersisted,
  _customViewTemplateIsFullyPersisted,
  _federatedLinkIsFullyPersisted,
  _areaProgramTargetIsFullyPersisted,
  _bimWorksetIsFullyPersisted,
] as const;
