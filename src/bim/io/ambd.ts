/**
 * `.ambd` serialization (plan.md B9).
 *
 * **NEW in Build**, and it sits beside Draft's vendored `.amdr` reader rather than
 * replacing it — ⚠ `spec.md` §17.1 lists `.amdr` as crossing **both** directions, so
 * Draft's format is one of Build's interop formats and `io/amdr.ts` is load-bearing
 * here. Renaming it to `.ambd` would have deleted the Draft seam (§18.1).
 *
 * **Rust owns the SQLite schema; TypeScript owns parameters as opaque JSON** (B9).
 * Elements, types, levels and grids are real tables so partial loads stay possible, and
 * nothing in Rust parses a parameter — adding a parameter kind is a frontend change
 * with no matching Rust struct to keep in sync.
 *
 * ⚠ **EMITTED GEOMETRY IS NOT PERSISTED, and that is a decision rather than an
 * omission.** Invariant 11 says regeneration is deterministic — the same model
 * regenerates to the same geometry, byte for byte — so writing emitted entities into
 * the file would store a second copy of something already implied, and the two would
 * disagree the day a solver is fixed. What IS persisted is authored geometry: whatever
 * `DETACH` (§3.5) produced, and whatever was drawn in a drafting view (§13.5). Those
 * have no element to regenerate them, so losing them would lose work.
 */

import { z } from "zod";
import {
  ElementSchema,
  ElementTypeSchema,
  GridSchema,
  IssueMuteSchema,
  JoinOverrideSchema,
  LevelSchema,
  AnnotationSchema,
  SheetSchema,
  RevisionSchema,
  RevisionCloudSchema,
  TitleblockSchema,
  PhaseSchema,
  QuantityLinkSchema,
  DesignOptionSetSchema,
  ProjectParameterDefSchema,
  CustomFamilyDefSchema,
  CustomViewTemplateSchema,
  FederatedLinkSchema,
  AreaProgramTargetSchema,
  BimWorksetSchema,
  ViewFilterSchema,
  ViewSchema,
  ProjectInfoSchema,
  lenientRows,
} from "../element/schema";
import { ElementModel, emptyProjectInfo, type ProjectInfo } from "../element/model";
import type { Element } from "../element/element";
import type { ElementType } from "../element/elementType";
import type { Grid } from "../element/datum/grid";
import type { Level } from "../element/datum/level";
import type { IssueMute } from "../element/issue";
import type { JoinStyle } from "../element/join/joinWalls";
import type { View, ViewFilter, CustomViewTemplate } from "../views/view";
import type { Sheet, Titleblock } from "../views/sheet";
import type { Annotation } from "../views/annotation";
import type { Phase } from "../element/phase";
import type { DesignOptionSet } from "../element/designOption";
import type { ProjectParameterDef } from "../element/projectParam";
import type { CustomFamilyDef } from "../element/customFamily";
import type { FederatedLink } from "../element/federation";
import type { AreaProgramTarget } from "../views/areaPlan";
import type { BimWorkset } from "../element/workset";
import type { QuantityLink } from "../element/quantityLink";
import type { Revision, RevisionCloud } from "../views/revision";
import {
  SpecDocumentSchema,
  type SpecDocument,
} from "./amspec";
import { IdMinter } from "../element/ids";
import { defaultLevels } from "../element/datum/level";

/**
 * `.ambd` schema version.
 *
 * ⚠ Bumped when a change would make an old and a new build disagree about what a row
 * MEANS — never for a parameter value, which is passed through untouched. Same
 * discipline as the family's two vendored wire schemas.
 */
export const AMBD_SCHEMA_VERSION = 1;

export const ModelDocumentSchema = z.object({
  version: z.number().int(),
  name: z.string(),
  /** B14: the client prefix this model's ids were minted under, and its high-water mark. */
  clientPrefix: z.string(),
  idSequence: z.number().int().nonnegative(),
  project: ProjectInfoSchema.optional().catch(undefined),
  levels: lenientRows(LevelSchema),
  grids: lenientRows(GridSchema),
  types: lenientRows(ElementTypeSchema),
  elements: lenientRows(ElementSchema),
  /** The authored half of §0.6 (B17). */
  mutes: lenientRows(IssueMuteSchema),
  /** §4.3's per-junction join overrides — authored, like a mute. */
  joins: lenientRows(JoinOverrideSchema).default([]),
  /**
   * §11's views and §11.3's filters — authored, and the third thing in this file that is.
   *
   * ⚠ **`.default([])` so a file written before views existed still opens**, which is the
   * same forward-compatibility discipline `joins` took. A model saved yesterday has no
   * opinion about views, and reading silence as "no views" is correct; reading it as a
   * failure would refuse to open a building over a feature it predates.
   */
  views: lenientRows(ViewSchema).default([]),
  filters: lenientRows(ViewFilterSchema).default([]),
  /** Which view was open. Null is the honest default — see `ElementModel.activeView`. */
  activeViewId: z.string().nullable().default(null),
  /** §13's view-owned annotation (B8) — authored, and defaulted for older files. */
  annotations: lenientRows(AnnotationSchema).default([]),
  /** §12.4's revisions and clouds — defaulted, so a file written before slice 5 still opens. */
  revisions: lenientRows(RevisionSchema).default([]),
  clouds: lenientRows(RevisionCloudSchema).default([]),
  /** §12's sheets and titleblock types — authored, and defaulted for files that predate them. */
  sheets: lenientRows(SheetSchema).default([]),
  titleblocks: lenientRows(TitleblockSchema).default([]),
  /**
   * §15.1's phases — authored, and **missing entirely until 2026-07-31**, so every model saved
   * since Phase 4 reopened with none. ⚠ `.default([])` is doing real work here rather than being
   * boilerplate: every `.ambd` written before today genuinely has no `phases` key, and those files
   * must still open — with the elements' own phase parameters intact but naming nothing, which is
   * the state they were already in. ⚠ §15.1's phase FILTERS are deliberately absent — see
   * `PhaseSchema`'s note; they are derived defaults, not authored state.
   */
  phases: lenientRows(PhaseSchema).default([]),
  /** §18.3's quantity links — authored, and defaulted for files that predate them. */
  quantityLinks: lenientRows(QuantityLinkSchema).default([]),
  /** Track 1 Phase 4 design option sets — optional and defaulted for backward compatibility. */
  designOptionSets: lenientRows(DesignOptionSetSchema).default([]),
  /** BIM 3.0 Phase A project & shared parameters — optional and defaulted. */
  projectParameters: lenientRows(ProjectParameterDefSchema).default([]),
  /** BIM 3.0 Phase C custom `.amfam` families — optional and defaulted. */
  customFamilies: lenientRows(CustomFamilyDefSchema).default([]),
  /** BIM 3.0 Phase C custom reusable View Templates — optional and defaulted. */
  viewTemplates: lenientRows(CustomViewTemplateSchema).default([]),
  /** BIM 3.0 Phase D linked federated models — optional and defaulted. */
  federatedLinks: lenientRows(FederatedLinkSchema).default([]),
  /** BIM 3.0 Phase D area program targets — optional and defaulted. */
  areaProgramTargets: lenientRows(AreaProgramTargetSchema).default([]),
  /** Wave 4 worksets & zone ownership — optional and defaulted. */
  worksets: lenientRows(BimWorksetSchema).default([]),
  /** Optional `.amspec` Project Specification linked to this model. */
  spec: SpecDocumentSchema.nullable().optional().catch(null),
});

/**
 * The document shape, stated in the DOMAIN's types rather than inferred from the schema.
 *
 * ⚠ **Deliberately not `z.infer<typeof ModelDocumentSchema>`, and the reason is a real
 * bug it prevents rather than a preference.** zod infers mutable arrays (`string[]`),
 * while the model's types are `readonly` where nothing should be reassigned — so an
 * inferred DTO makes `toDocument` fail to typecheck against the very model it is
 * serializing, and the tempting fix is to strip `readonly` off the model. This way round,
 * the schema stays a *gate* (its output is assignable here, because mutable satisfies
 * readonly) and the model stays the source of truth.
 */
export interface ModelDocumentDto {
  version: number;
  name: string;
  clientPrefix: string;
  idSequence: number;
  project?: ProjectInfo;
  levels: (Level | null)[];
  grids: (Grid | null)[];
  types: (ElementType | null)[];
  elements: (Element | null)[];
  mutes: (IssueMute | null)[];
  joins: ({ key: string; style: JoinStyle } | null)[];
  views: (View | null)[];
  filters: (ViewFilter | null)[];
  activeViewId: string | null;
  annotations: (Annotation | null)[];
  revisions: (Revision | null)[];
  clouds: (RevisionCloud | null)[];
  sheets: (Sheet | null)[];
  titleblocks: (Titleblock | null)[];
  phases: (Phase | null)[];
  quantityLinks: (QuantityLink | null)[];
  designOptionSets?: (DesignOptionSet | null)[];
  projectParameters?: (ProjectParameterDef | null)[];
  customFamilies?: (CustomFamilyDef | null)[];
  viewTemplates?: (CustomViewTemplate | null)[];
  federatedLinks?: (FederatedLink | null)[];
  areaProgramTargets?: (AreaProgramTarget | null)[];
  worksets?: (BimWorkset | null)[];
  spec?: SpecDocument | null;
}

/** What a read dropped, so it can be reported rather than discovered (invariant 10). */
export interface ReadDrops {
  levels: number;
  grids: number;
  types: number;
  elements: number;
  mutes: number;
  joins: number;
  views: number;
  filters: number;
  annotations: number;
  revisions: number;
  clouds: number;
  sheets: number;
  titleblocks: number;
  phases: number;
  quantityLinks: number;
  /** Elements the model itself refused, with the reason — a dropped row is not always malformed. */
  refused: { id: string; reason: string }[];
}

export function noDrops(): ReadDrops {
  return { levels: 0, grids: 0, types: 0, elements: 0, mutes: 0, joins: 0, views: 0, filters: 0, annotations: 0, revisions: 0, clouds: 0, sheets: 0, titleblocks: 0, phases: 0, quantityLinks: 0, refused: [] };
}

export function totalDrops(d: ReadDrops): number {
  return (
    d.levels +
    d.grids +
    d.types +
    d.elements +
    d.mutes +
    d.joins +
    d.views +
    d.filters +
    d.annotations +
    d.revisions +
    d.clouds +
    d.sheets +
    d.titleblocks +
    d.phases +
    d.quantityLinks +
    d.refused.length
  );
}

/**
 * The message a lossy read owes the user (§0.6's `lossyExport` kind, invariant 10).
 *
 * ⚠ **Reported with a count, never silently dropped.** A model that quietly lost its
 * openings is how a practice stops trusting the tool exactly once.
 */
export function dropReport(d: ReadDrops): string | null {
  if (!totalDrops(d)) return null;
  const parts: string[] = [];
  for (const [key, n] of [
    ["levels", d.levels],
    ["grids", d.grids],
    ["types", d.types],
    ["elements", d.elements],
    ["mutes", d.mutes],
    ["join overrides", d.joins],
    ["views", d.views],
    ["view filters", d.filters],
    ["annotations", d.annotations],
    ["revisions", d.revisions],
    ["revision clouds", d.clouds],
    ["sheets", d.sheets],
    ["titleblocks", d.titleblocks],
  ] as const) {
    if (n) parts.push(`${n} ${key}`);
  }
  for (const r of d.refused) parts.push(`${r.id} (${r.reason})`);
  return `This model did not open completely — dropped: ${parts.join(", ")}.`;
}

/** A brand-new model: two levels, no grids, no elements. §8's Phase 0 exit gate. */
export function emptyModelDocument(name: string, clientPrefix: string): ModelDocumentDto {
  const minter = new IdMinter(clientPrefix);
  const levels = defaultLevels(() => minter.next());
  return {
    version: AMBD_SCHEMA_VERSION,
    name,
    clientPrefix,
    idSequence: minter.sequence,
    project: emptyProjectInfo(),
    levels,
    grids: [],
    types: [],
    elements: [],
    mutes: [],
    joins: [],
    views: [],
    filters: [],
    activeViewId: null,
    annotations: [],
    revisions: [],
    clouds: [],
    sheets: [],
    titleblocks: [],
    phases: [],
    quantityLinks: [],
  };
}

/** The model as a DTO. Deterministic ordering throughout — invariant 11. */
export function toDocument(model: ElementModel, name: string): ModelDocumentDto {
  return {
    version: AMBD_SCHEMA_VERSION,
    name,
    clientPrefix: model.minter.prefix,
    idSequence: model.minter.sequence,
    project: model.project,
    levels: model.levels(),
    grids: model.grids(),
    types: model.types() as ElementType[],
    elements: model.elements() as Element[],
    mutes: [...model.allMutes()],
    joins: model.allJoinOverrides(),
    views: model.views(),
    filters: model.filters(),
    activeViewId: model.activeView()?.id ?? null,
    annotations: model.annotations(),
    revisions: model.revisions(),
    clouds: model.clouds(),
    sheets: model.sheets(),
    titleblocks: model.titleblocks(),
    phases: model.phases(),
    quantityLinks: model.quantityLinks(),
    ...(model.designOptionSets().length > 0 ? { designOptionSets: model.designOptionSets() } : {}),
    ...(model.projectParameters().length > 0 ? { projectParameters: model.projectParameters() } : {}),
    ...(model.customFamilies().length > 0 ? { customFamilies: model.customFamilies() } : {}),
    ...(model.viewTemplates().length > 0 ? { viewTemplates: model.viewTemplates() } : {}),
    ...(model.federatedLinks().length > 0 ? { federatedLinks: model.federatedLinks() } : {}),
    ...(model.areaProgramTargets().length > 0 ? { areaProgramTargets: model.areaProgramTargets() } : {}),
    ...(model.worksets().length > 0 ? { worksets: model.worksets() } : {}),
    ...(model.spec() ? { spec: model.spec() } : {}),
  };
}

/**
 * A DTO back into a model, with what was dropped.
 *
 * ⚠ **Elements are added in dependency order — types, then datums, then hosts before
 * the things they host.** `ElementModel.addElement` refuses an element whose host does
 * not exist yet (invariant 4), so a naive single pass would refuse every door in the
 * file depending on row order. Two passes, and anything still refused on the second is
 * a genuine refusal and is reported.
 */
export function fromDocument(doc: ModelDocumentDto): { model: ElementModel; drops: ReadDrops } {
  const drops = noDrops();

  const levels = keep(doc.levels, drops, "levels") as Level[];
  const grids = keep(doc.grids, drops, "grids") as Grid[];
  const types = keep(doc.types, drops, "types") as ElementType[];
  const elements = keep(doc.elements, drops, "elements") as Element[];
  const mutes = keep(doc.mutes, drops, "mutes") as IssueMute[];
  const joins = keep(doc.joins ?? [], drops, "joins") as { key: string; style: JoinStyle }[];

  const minter = new IdMinter(safePrefix(doc.clientPrefix), doc.idSequence);
  const model = new ElementModel(minter);
  model.project = (doc.project as ProjectInfo | undefined) ?? emptyProjectInfo();

  for (const l of levels) model.addLevel(l);
  for (const g of grids) model.addGrid(g);
  for (const t of types) model.addType(t);

  // Two passes: an element hosted by another element needs its host present first, and
  // the file's row order carries no such guarantee.
  let pending = elements;
  for (let pass = 0; pass < 2 && pending.length; pass += 1) {
    const still: Element[] = [];
    for (const e of pending) {
      const refusal = model.addElement(e);
      if (refusal) still.push(e);
    }
    if (still.length === pending.length) break; // no progress — the rest are genuine refusals
    pending = still;
  }
  for (const e of pending) {
    drops.refused.push({ id: e.id, reason: model.addElement(e) ?? "refused" });
  }

  model.setMutes(mutes);
  model.setJoinOverrides(joins);
  for (const v of keep(doc.views ?? [], drops, "views") as View[]) model.addView(v);
  for (const f of keep(doc.filters ?? [], drops, "filters") as ViewFilter[]) model.addFilter(f);
  // ⚠ Set AFTER the views exist — `setActiveView` refuses an id it cannot find, which is what
  // stops a file naming a deleted view from leaving the drawing pointing at nothing.
  model.setActiveView(doc.activeViewId ?? null);
  for (const t of keep(doc.titleblocks ?? [], drops, "titleblocks") as Titleblock[]) {
    model.addTitleblock(t);
  }
  for (const sh of keep(doc.sheets ?? [], drops, "sheets") as Sheet[]) model.addSheet(sh);
  for (const a of keep(doc.annotations ?? [], drops, "annotations") as Annotation[]) {
    model.addAnnotation(a);
  }
  // ⚠ Revisions BEFORE clouds — a cloud cites a revision, and reading one whose revision has
  // not arrived yet would make `revisionsOnSheet` quietly skip it.
  for (const r of keep(doc.revisions ?? [], drops, "revisions") as Revision[]) model.addRevision(r);
  for (const c of keep(doc.clouds ?? [], drops, "clouds") as RevisionCloud[]) model.addCloud(c);
  // ⚠ `addPhase` REFUSES a duplicate NAME (§15.1, and §18.3's reason: a name is the unit of
  // exchange with Manage). A file cannot normally contain two, but one hand-edited or merged
  // could — and a silently skipped phase would leave elements pointing at nothing, which is the
  // very defect this row exists to fix. So the refusal is reported rather than swallowed.
  for (const ph of keep(doc.phases ?? [], drops, "phases") as Phase[]) {
    const refusal = model.addPhase(ph);
    if (refusal) drops.refused.push({ id: ph.id, reason: refusal });
  }
  // ⚠ AFTER the elements, and the order matters for the same reason phases do: a link names
  // elements, and `addQuantityLink` refuses one that stands for nothing. Reported, not swallowed —
  // a link silently dropped is a Manage row that stops being refreshed with nothing saying so.
  for (const l of keep(doc.quantityLinks ?? [], drops, "quantityLinks") as QuantityLink[]) {
    const refusal = model.addQuantityLink(l);
    if (refusal) drops.refused.push({ id: l.id, reason: refusal });
  }
  for (const ds of doc.designOptionSets ?? []) {
    if (ds) model.addDesignOptionSet(ds);
  }
  for (const pp of doc.projectParameters ?? []) {
    if (pp) model.addProjectParameter(pp);
  }
  for (const cf of doc.customFamilies ?? []) {
    if (cf) model.addCustomFamily(cf);
  }
  for (const vt of doc.viewTemplates ?? []) {
    if (vt) model.addViewTemplate(vt);
  }
  for (const fl of doc.federatedLinks ?? []) {
    if (fl) model.addFederatedLink(fl);
  }
  for (const at of doc.areaProgramTargets ?? []) {
    if (at) model.addAreaProgramTarget(at);
  }
  for (const ws of doc.worksets ?? []) {
    if (ws) model.addWorkset(ws);
  }
  if (doc.spec) model.setSpec(doc.spec);
  minter.observe(model.allIds());
  return { model, drops };
}

function keep<T>(rows: readonly (T | null)[], drops: ReadDrops, key: keyof ReadDrops): T[] {
  const out: T[] = [];
  let dropped = 0;
  for (const r of rows) {
    if (r === null) dropped += 1;
    else out.push(r);
  }
  if (dropped && typeof drops[key] === "number") {
    (drops[key] as number) = (drops[key] as number) + dropped;
  }
  return out;
}

/**
 * A prefix a file claims, made safe.
 *
 * ⚠ `IdMinter` throws on a bad prefix — deliberately, because a bad prefix reaching the
 * minter would put it in every id in the model. But a *file* with a bad prefix must
 * still open: throwing here would lose a building over a field nothing draws. So it is
 * replaced and the model reopens; the ids already in the file keep whatever they had,
 * because invariant 7 says ids are never reminted.
 */
function safePrefix(prefix: string): string {
  return /^[a-z0-9]{2,8}$/.test(prefix) ? prefix : "recov";
}
