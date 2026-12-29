/**
 * The element model (plan.md §4, §5).
 *
 * **NEW in Build, and it is the layer B2 is about.** It sits ABOVE Draft's entity
 * model, never instead of it: this class holds elements, types and datums, and nothing
 * in `engine/` ever holds a reference to it.
 *
 * ⚠ **The dependency rule, enforced by which direction the imports run** (plan.md §5):
 * `element` depends on `geometry`; `geometry` never learns elements exist. If a file
 * under `engine/` ever needs to import from here, the seam has moved and B2 is broken.
 *
 * ⚠ **This class does not emit geometry yet, and that is Phase 0 being honest rather
 * than incomplete.** Emission needs `generatedBy` on Draft's `EntityBase`, which
 * `spec.md` §17.3 specifies in Draft and **Draft has not built** — see
 * `ENGINE_FORK.md` §5.1's correction. Phase 1 is where that lands, and it lands in
 * Draft first (`ENGINE_FORK.md` §6).
 */

import {
  AMSPEC_FORMAT,
  AMSPEC_SCHEMA_VERSION,
  cloneSpecDocument,
  normalizeSpecDocument,
  type SpecDocument,
  type SpecItem,
  type SpecItemStatus,
} from "../io/amspec";
import { type Category, ELEMENT_HOSTED } from "./category";
import { sortedPhases, type Phase, type PhaseId } from "./phase";
import { DESIGN_OPTION_PARAMETER, type DesignOption, type DesignOptionSet } from "./designOption";
import type { ProjectParameterDef } from "./projectParam";
import type { CustomFamilyDef } from "./customFamily";
import type { CustomViewTemplate } from "../views/view";
import type { SharedCoordinates } from "./coordinates";
import type { FederatedLink } from "./federation";
import type { BimWorkset } from "./workset";
import type { AreaProgramTarget } from "../views/areaPlan";
import { defaultPhaseFilters, type PhaseFilter } from "../views/phaseFilter";
import { linkRefusal, type QuantityLink } from "./quantityLink";
import type { Element, HostRef } from "./element";
import { hostDeletionReport, hostedBy, sortedElements } from "./element";
import { type ElementType, isAssembly } from "./elementType";
import { type Grid, sortedGrids } from "./datum/grid";
import { type Level, sortedByElevation } from "./datum/level";
import type { IssueMute } from "./issue";
import type { JoinStyle } from "./join/joinWalls";
import { IdMinter, type ElementId, type GridId, type LevelId, type TypeId } from "./ids";
import { DEFAULT_CUT_POCHE, sortedViews, type PocheStyle, type View, type ViewFilter } from "../views/view";
import { sortedSheets, type Sheet, type Titleblock } from "../views/sheet";
import { sortedAnnotations, type Annotation } from "../views/annotation";
import { DEFAULT_BOUNDARY_RULE, type BoundaryRule } from "./room";
import { DEFAULT_STAIR_RULE_SET, type StairRuleSetId } from "./stair";
import {
  revisionRefusal,
  sortedRevisions,
  type Revision,
  type RevisionCloud,
} from "../views/revision";

/** Project-level information (spec.md §1.8) — one record per model. */
export interface ProjectInfo {
  name: string;
  number: string;
  status: string;
  clientName: string;
  projectAddress: string;
  siteAddress: string;
  issueDate: string;
  drawnBy: string;
  checkedBy: string;
  /**
   * §9.1's room boundary rule — **finish face, wall centre or core face.**
   *
   * ⚠ **PROJECT-WIDE, and §9.1 says why in its own margin note:** *"area schedules and lease
   * documents depend on it and a mixed model is unmeasurable."* A per-room override would look
   * like flexibility right up to the moment two rooms on one schedule were measured
   * differently. It lives here for that reason and nowhere else.
   */
  boundaryRule: BoundaryRule;
  /**
   * §7.1's stair rule set — which code every stair in this project is checked against.
   *
   * ⚠ **PROJECT-WIDE for `boundaryRule`'s reason, one storey up**: a model whose stairs were
   * checked against different codes is a model nobody can defend, and a stair marked compliant
   * against the wrong jurisdiction is worse than one nobody checked (§7.1). Every warning names
   * the set, so what was checked is always on the message.
   */
  stairRuleSet: StairRuleSetId;
  /** Project-wide default cut pochè style for plans/RCPs (overridable per view and at print time). */
  cutPocheDefault: PocheStyle;
  /** Shared georeferencing coordinates / True North (BIM 3.0 Phase D). */
  sharedCoordinates?: SharedCoordinates;
  /** Custom project parameters (§1.3, at project scope). */
  custom: Record<string, string>;
}

/**
 * The model's authored state at a moment, for undo (§5.4).
 *
 * ⚠ **Authored only — nothing derived.** No issues (B17), no junctions (§4.3), no emitted
 * geometry (invariant 11). All three are recomputed from what is here, so snapshotting them
 * would store a second copy that disagrees with the first the day a solver is fixed.
 */
export interface ModelSnapshot {
  readonly levels: [LevelId, Level][];
  readonly grids: [GridId, Grid][];
  readonly types: [TypeId, ElementType][];
  readonly elements: [ElementId, Element][];
  readonly mutes: IssueMute[];
  readonly joinOverrides: [string, JoinStyle][];
  readonly views: [string, View][];
  readonly annotations: [string, Annotation][];
  readonly revisions: [string, Revision][];
  readonly clouds: [string, RevisionCloud][];
  readonly sheets: [string, Sheet][];
  readonly titleblocks: [string, Titleblock][];
  readonly filters: [string, ViewFilter][];
  /** §15.1's phases and phase filters — AUTHORED state, so undo must restore them. */
  readonly phases: [PhaseId, Phase][];
  readonly phaseFilters: [string, PhaseFilter][];
  readonly designOptionSets?: [string, DesignOptionSet][];
  readonly activeDesignOptions?: [string, string][];
  readonly projectParameters?: [string, ProjectParameterDef][];
  readonly customFamilies?: [string, CustomFamilyDef][];
  readonly viewTemplates?: [string, CustomViewTemplate][];
  readonly federatedLinks?: [string, FederatedLink][];
  readonly areaProgramTargets?: [string, AreaProgramTarget][];
  readonly worksets?: [string, BimWorkset][];
  readonly activeViewId: string | null;
  readonly project: ProjectInfo;
  readonly spec: SpecDocument | null;
  /** ⚠ Recorded for diagnostics only — `restore` never winds the counter back (invariant 7). */
  readonly sequence: number;
}

export function emptyProjectInfo(): ProjectInfo {
  return {
    name: "",
    number: "",
    status: "",
    clientName: "",
    projectAddress: "",
    siteAddress: "",
    issueDate: "",
    drawnBy: "",
    checkedBy: "",
    boundaryRule: DEFAULT_BOUNDARY_RULE,
    stairRuleSet: DEFAULT_STAIR_RULE_SET,
    cutPocheDefault: DEFAULT_CUT_POCHE,
    custom: {},
  };
}

/**
 * The model.
 *
 * Mutation is synchronous throughout, which is inherited rather than chosen: Draft's
 * §3.10 invalidation pass runs *inside* the mutation and cannot await (plan.md §4.3),
 * and that constraint is what makes undo need no bookkeeping. A solve that had to
 * await would force every consumer to learn a stale state.
 */
export class ElementModel {
  private readonly levelsById = new Map<LevelId, Level>();
  private readonly gridsById = new Map<GridId, Grid>();
  private readonly typesById = new Map<TypeId, ElementType>();
  private readonly elementsById = new Map<ElementId, Element>();
  private mutes: IssueMute[] = [];
  private specDoc: SpecDocument | null = null;
  /**
   * §4.3's per-junction join overrides, keyed by `junctionKey`.
   *
   * ⚠ **Authored data, like a mute** (B17's split) — a junction is *derived*, recomputed from
   * the walls every regeneration, but a drafter's decision about one is not. §4.3 is blunt
   * about why this has to persist: *"there is always a condition the rule gets wrong, and a
   * user who cannot override it will draw a fake line over the top of it forever."*
   *
   * ⚠ **Keyed by junction, not by wall pair.** Two walls can meet more than once — a short
   * return that touches the same wall at both ends — and a wall-pair key would apply one
   * decision to both junctions.
   */
  private joinOverrides = new Map<string, JoinStyle>();
  /**
   * §11's views and §11.3's named filters.
   *
   * ⚠ **They live on the MODEL, not beside it**, because §11.7's project browser lists them
   * and `.ambd` has to hold them — a view is a saved question about this building. ⚠ What a
   * view holds is still only the question (B7): `views/view.ts` has no geometry in it.
   */
  private readonly viewsById = new Map<string, View>();
  private readonly filtersById = new Map<string, ViewFilter>();
  /**
   * §15.1's phases — **project-wide, like a level**, because §15.1 says *"named and ordered
   * project-wide"* and because the names are shared vocabulary with Manage (§18.3).
   *
   * ⚠ **Empty by default, and a model with no phases behaves exactly as it did before phases
   * existed.** Inventing a default phase would be guessing at a name §15.1 does not give, and
   * would turn a setting into a migration.
   */
  private readonly phasesById = new Map<PhaseId, Phase>();
  /** §18.3's quantity links — AUTHORED (which elements a cost row stands for is a decision). */
  private readonly linksById = new Map<string, QuantityLink>();
  private readonly phaseFiltersById = new Map<string, PhaseFilter>();
  private readonly designOptionSetsById = new Map<string, DesignOptionSet>();
  private readonly activeOptionBySet = new Map<string, string>();
  private readonly projectParametersById = new Map<string, ProjectParameterDef>();
  private readonly customFamiliesById = new Map<string, CustomFamilyDef>();
  private readonly viewTemplatesById = new Map<string, CustomViewTemplate>();
  private readonly federatedLinksById = new Map<string, FederatedLink>();
  private readonly areaProgramTargetsById = new Map<string, AreaProgramTarget>();
  private readonly worksetsById = new Map<string, BimWorkset>();
  /**
   * Which view the drawing is currently showing.
   *
   * ⚠ **Null means "the whole model at full detail"**, which is what Build did before views
   * existed and is what an unopened file shows. Defaulting to the first view would silently
   * decide which drawing a session starts on.
   */
  private activeViewId: string | null = null;
  /**
   * §13's view-owned annotation (B8).
   *
   * ⚠ **Model-level storage, view-level OWNERSHIP.** Each annotation carries its `viewId`, so
   * "exactly one view" is a single field rather than a rule somebody has to enforce — and
   * deleting a view takes its annotation with it.
   */
  private readonly annotationsById = new Map<string, Annotation>();

  /**
   * §12.4's revisions — **project-level**, unlike the clouds that cite them.
   *
   * ⚠ A revision stored per sheet would be several records of one fact, free to disagree
   * about their own date.
   */
  private readonly revisionsById = new Map<string, Revision>();

  /** §12.4's clouds — **view-owned** (B8), each citing one revision. */
  private readonly cloudsById = new Map<string, RevisionCloud>();
  /** §12's sheets and §12.2's titleblock types. */
  private readonly sheetsById = new Map<string, Sheet>();
  private readonly titleblocksById = new Map<string, Titleblock>();

  project: ProjectInfo = emptyProjectInfo();

  constructor(readonly minter: IdMinter) {
    // ⚠ **§15.1's four filters are seeded, and the PHASES are NOT.** The asymmetry is the
    // decision: a filter is a way of READING a phase and the four here are the ones §15.1 names
    // by example, so shipping them makes a demolition plan reachable rather than theoretical. A
    // *phase* is the practice's own vocabulary — shared with Manage (§18.3) — and inventing one
    // would put a name on the wire that nobody chose.
    for (const f of defaultPhaseFilters()) this.phaseFiltersById.set(f.id, f);
  }

  // ---- datums ----------------------------------------------------------------

  addLevel(level: Level): void {
    this.levelsById.set(level.id, level);
  }
  updateLevelElevation(id: LevelId, elevation: number): { previousElevation: number; newElevation: number } | null {
    const cur = this.levelsById.get(id);
    if (!cur || !Number.isFinite(elevation)) return null;
    const prev = cur.elevation;
    this.levelsById.set(id, { ...cur, elevation });
    return { previousElevation: prev, newElevation: elevation };
  }
  updateLevel(
    id: LevelId,
    patch: Partial<Pick<Level, "name" | "elevation" | "story" | "generatesPlan">>,
  ): Level | null {
    const cur = this.levelsById.get(id);
    if (!cur) return null;
    const nextName = patch.name !== undefined ? patch.name.trim() : cur.name;
    if (!nextName) return null;
    if (
      nextName.toLowerCase() !== cur.name.toLowerCase() &&
      [...this.levelsById.values()].some((l) => l.id !== id && l.name.toLowerCase() === nextName.toLowerCase())
    ) {
      return null;
    }
    const nextElev = patch.elevation !== undefined ? patch.elevation : cur.elevation;
    if (!Number.isFinite(nextElev)) return null;
    const updated: Level = {
      ...cur,
      name: nextName,
      elevation: nextElev,
      story: patch.story ?? cur.story,
      generatesPlan: patch.generatesPlan ?? cur.generatesPlan,
    };
    this.levelsById.set(id, updated);
    return updated;
  }
  level(id: LevelId): Level | undefined {
    return this.levelsById.get(id);
  }
  levels(): Level[] {
    return sortedByElevation([...this.levelsById.values()]);
  }
  /** Delete a level when no element references it and at least one level remains. */
  deleteLevel(id: LevelId): boolean {
    if (!this.levelsById.has(id) || this.levelsById.size <= 1) return false;
    for (const el of this.elementsById.values()) {
      if (el.level === id) return false;
      if (el.host.kind === "level" && el.host.id === id) return false;
    }
    this.levelsById.delete(id);
    return true;
  }
  addGrid(grid: Grid): void {
    this.gridsById.set(grid.id, grid);
  }
  grid(id: GridId): Grid | undefined {
    return this.gridsById.get(id);
  }
  grids(): Grid[] {
    return sortedGrids([...this.gridsById.values()]);
  }
  /** Rename a grid while keeping names unique (case-insensitive). */
  updateGrid(id: GridId, patch: Partial<Pick<Grid, "name">>): Grid | null {
    const cur = this.gridsById.get(id);
    if (!cur) return null;
    const nextName = patch.name !== undefined ? patch.name.trim() : cur.name;
    if (!nextName) return null;
    if (
      nextName.toLowerCase() !== cur.name.toLowerCase() &&
      [...this.gridsById.values()].some((g) => g.id !== id && g.name.toLowerCase() === nextName.toLowerCase())
    ) {
      return null;
    }
    const updated: Grid = { ...cur, name: nextName };
    this.gridsById.set(id, updated);
    return updated;
  }
  /** Delete a grid when no element is hosted on it. */
  deleteGrid(id: GridId): boolean {
    if (!this.gridsById.has(id)) return false;
    for (const el of this.elementsById.values()) {
      if (el.host.kind === "grid" && el.host.id === id) return false;
    }
    this.gridsById.delete(id);
    return true;
  }

  // ---- types -----------------------------------------------------------------

  addType(type: ElementType): void {
    this.typesById.set(type.id, type);
  }
  type(id: TypeId): ElementType | undefined {
    return this.typesById.get(id);
  }
  types(): ElementType[] {
    return [...this.typesById.values()].sort(
      (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
    );
  }

  /** How many instances a type has. §1.2's confirmation is composed from this. */
  instanceCount(id: TypeId): number {
    let n = 0;
    for (const e of this.elementsById.values()) if (e.typeId === id) n += 1;
    return n;
  }

  /** Delete an unused type. Refuses (returns false) if any element still references it. */
  deleteType(id: TypeId): boolean {
    if (!this.typesById.has(id)) return false;
    if (this.instanceCount(id) > 0) return false;
    this.typesById.delete(id);
    return true;
  }

  // ---- elements --------------------------------------------------------------

  /**
   * Add an element, or refuse with a reason.
   *
   * ⚠ **A refusal is a message with a reason** (invariant 8), and doubly so here: an
   * agent and a schedule both consume refusals, and neither can see that nothing
   * happened. So this returns the reason rather than throwing or returning false.
   */
  addElement(element: Element): string | null {
    const refusal = this.refuseElement(element);
    if (refusal) return refusal;
    this.elementsById.set(element.id, element);
    return null;
  }

  element(id: ElementId): Element | undefined {
    return this.elementsById.get(id);
  }
  elements(): Element[] {
    return sortedElements([...this.elementsById.values()]);
  }
  elementsOnLevel(id: LevelId): Element[] {
    return this.elements().filter((e) => e.level === id);
  }
  elementsOfCategory(category: Category): Element[] {
    return this.elements().filter((e) => e.category === category);
  }

  /**
   * Why this element may not be added, or null.
   *
   * Every rule here is a spec clause, not a defensive check:
   * - its type must exist, and must agree about the category (§1.2 — a type never spans categories)
   * - its level must exist (invariant 4 — nothing floats)
   * - its host must exist and be of a legal kind for its category (§1.5, §5.1)
   * - ⚠ an assembly member may not host outside its assembly (§1.7)
   */
  private refuseElement(element: Element): string | null {
    const type = this.typesById.get(element.typeId);
    if (!type) return `No type "${element.typeId}" — an element is always an instance of one`;
    if (type.category !== element.category) {
      return `Type "${type.name}" is a ${type.category}, not a ${element.category}`;
    }
    if (!this.levelsById.has(element.level)) {
      return `No level "${element.level}" — every element sits on one`;
    }
    const isShaft =
      element.category === "opening" &&
      (element.parameters.shaft === true || type.values.shaft === true);
    const hostRefusal = this.refuseHost(element.category, element.host, isShaft);
    if (hostRefusal) return hostRefusal;
    return this.refuseAssemblyHosting(element);
  }

  private refuseHost(category: Category, host: HostRef, isShaft = false): string | null {
    switch (host.kind) {
      case "level":
        if (!this.levelsById.has(host.id)) return `No level "${host.id}" to host on`;
        break;
      case "grid":
        if (!this.gridsById.has(host.id)) return `No grid "${host.id}" to host on`;
        break;
      case "element":
        if (!this.elementsById.has(host.id)) return `No element "${host.id}" to host in`;
        break;
      case "referencePlane":
        // Reference planes (§2.3) are not Phase 0. Accepted rather than refused so a
        // Phase 1 command need not special-case its way around a Phase 0 gap.
        break;
    }
    if (
      ELEMENT_HOSTED.has(category) &&
      host.kind !== "element" &&
      !(isShaft && host.kind === "level")
    ) {
      return `A ${category} is hosted by an element, not by a ${host.kind}`;
    }
    return null;
  }

  /**
   * ⚠ **§1.7's rule: an element inside an assembly may not host on something outside
   * it.**
   *
   * Otherwise placing the assembly twice creates two instances whose host exists once,
   * and the second placement is a thing that cannot be positioned. The failure appears
   * at the fortieth placement of a bathroom pod, not the second, which is why it is
   * checked at the point of adding rather than at the point of placing.
   */
  private refuseAssemblyHosting(element: Element): string | null {
    const owner = this.assemblyContaining(element.id);
    if (!owner) return null;
    if (element.host.kind !== "element") {
      return (
        `"${element.id}" is part of assembly "${owner.name}", so it must host on another ` +
        `member of that assembly — not on a ${element.host.kind}`
      );
    }
    if (!owner.members?.includes(element.host.id)) {
      return (
        `"${element.id}" is part of assembly "${owner.name}" and would host on ` +
        `"${element.host.id}", which is outside it. Placing the assembly twice would ` +
        `need that host twice`
      );
    }
    return null;
  }

  /** The assembly type whose members include `id`, if any. */
  assemblyContaining(id: ElementId): ElementType | undefined {
    for (const t of this.typesById.values()) {
      if (isAssembly(t) && t.members?.includes(id)) return t;
    }
    return undefined;
  }

  /**
   * Delete an element and everything it hosts, reporting the count (spec.md §5.4).
   *
   * Returns the report, or null when nothing was hosted. ⚠ The report is an **Event**
   * (§0.6): shown at the moment, not filed, because the model is correct afterwards and
   * undo is the remedy.
   */
  deleteElement(id: ElementId): { deleted: ElementId[]; report: string | null } {
    const start = this.elementsById.get(id);
    if (!start) return { deleted: [], report: null };

    // Transitive: a wall's door may itself host something.
    const deleted: ElementId[] = [];
    const stack = [id];
    while (stack.length) {
      const current = stack.pop()!;
      if (deleted.includes(current)) continue;
      deleted.push(current);
      for (const child of hostedBy([...this.elementsById.values()], current)) {
        stack.push(child.id);
      }
    }
    const hosted = deleted.slice(1).map((d) => this.elementsById.get(d)!);
    for (const d of deleted) this.elementsById.delete(d);
    return { deleted, report: hostDeletionReport(hosted) };
  }

  // ---- views (§11, B7) --------------------------------------------------------

  addView(view: View): void {
    this.viewsById.set(view.id, view);
  }
  view(id: string): View | undefined {
    return this.viewsById.get(id);
  }
  views(): View[] {
    return sortedViews([...this.viewsById.values()]);
  }
  deleteView(id: string): boolean {
    // ⚠ The lock reaches the container (§12.4). Checked HERE as well as in the command, so the
    // conductor path cannot walk around it — invariant 9 means an agent reaches this too.
    if (this.viewDeletionRefusal(id)) return false;
    if (this.activeViewId === id) this.activeViewId = null;
    // ⚠ **Annotation dies with its view** (B8). A dimension whose view is gone is not
    // orphaned, it is meaningless — there is no drawing for it to live in. §13.2's orphan
    // report is for a deleted ELEMENT, which is a different loss and has a different remedy.
    for (const a of this.annotations(id)) this.annotationsById.delete(a.id);
    // Clouds die with their view for the same reason annotation does — and only unissued ones
    // can be here at all, because the refusal above already turned back the rest.
    for (const c of this.clouds(id)) this.cloudsById.delete(c.id);
    return this.viewsById.delete(id);
  }

  addPhase(phase: Phase): string | null {
    if ([...this.phasesById.values()].some((p) => p.name.toLowerCase() === phase.name.toLowerCase())) {
      // ⚠ Names are the unit of exchange with Manage (§18.3), so two phases sharing one would
      // make "the same phase" ambiguous across the boundary, not merely confusing here.
      return `There is already a phase named "${phase.name}"`;
    }
    this.phasesById.set(phase.id, phase);
    return null;
  }
  phase(id: PhaseId): Phase | undefined {
    return this.phasesById.get(id);
  }
  phases(): Phase[] {
    return sortedPhases([...this.phasesById.values()]);
  }
  /** A phase's place in the sequence, or undefined if it names none (§15.1). */
  phaseOrder(id: PhaseId): number | undefined {
    return this.phasesById.get(id)?.order;
  }
  /**
   * §18.3's quantity link.
   *
   * ⚠ **Refuses by NAME as well as by shape**, because the name is what a Manage row shows: two
   * links called "Blockwork" would produce two rows nobody could tell apart, and the row is where
   * the ambiguity would be discovered rather than here.
   */
  addQuantityLink(link: QuantityLink): string | null {
    const refusal = linkRefusal(link);
    if (refusal) return refusal;
    if ([...this.linksById.values()].some((l) => l.id !== link.id && l.name.toLowerCase() === link.name.toLowerCase())) {
      return `There is already a quantity link named "${link.name}"`;
    }
    this.linksById.set(link.id, link);
    return null;
  }
  quantityLink(id: string): QuantityLink | undefined {
    return this.linksById.get(id);
  }
  /** ⚠ Sorted by id — invariant 11, and it is what makes an export byte-stable. */
  quantityLinks(): QuantityLink[] {
    return [...this.linksById.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  removeQuantityLink(id: string): boolean {
    return this.linksById.delete(id);
  }

  addPhaseFilter(filter: PhaseFilter): void {
    this.phaseFiltersById.set(filter.id, filter);
  }

  // ---- project & shared parameters (BIM 3.0 Phase A) -------------------------

  projectParameters(): ProjectParameterDef[] {
    return [...this.projectParametersById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  projectParameter(id: string): ProjectParameterDef | undefined {
    return this.projectParametersById.get(id);
  }
  projectParameterByName(name: string): ProjectParameterDef | undefined {
    const q = name.trim().toLowerCase();
    for (const def of this.projectParametersById.values()) {
      if (def.name.toLowerCase() === q) return def;
    }
    return undefined;
  }
  projectParametersForCategory(category: Category): ProjectParameterDef[] {
    return this.projectParameters().filter((def) => def.categories.includes(category));
  }
  addProjectParameter(def: ProjectParameterDef): void {
    this.projectParametersById.set(def.id, structuredClone(def));
  }
  removeProjectParameter(id: string): boolean {
    return this.projectParametersById.delete(id);
  }

  // ---- design options (Track 1 Phase 4) --------------------------------------

  designOptionSets(): DesignOptionSet[] {
    return [...this.designOptionSetsById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  designOptionSet(id: string): DesignOptionSet | undefined {
    return this.designOptionSetsById.get(id);
  }
  addDesignOptionSet(set: DesignOptionSet): void {
    this.designOptionSetsById.set(set.id, structuredClone(set));
    if (!this.activeOptionBySet.has(set.id) && set.primaryOptionId) {
      this.activeOptionBySet.set(set.id, set.primaryOptionId);
    }
  }
  addDesignOption(setId: string, option: DesignOption): boolean {
    const set = this.designOptionSetsById.get(setId);
    if (!set) return false;
    if (set.options.some((o) => o.id === option.id)) return false;
    set.options.push({ ...option });
    if (!set.primaryOptionId) set.primaryOptionId = option.id;
    return true;
  }
  setPrimaryDesignOption(setId: string, optionId: string): boolean {
    const set = this.designOptionSetsById.get(setId);
    if (!set || !set.options.some((o) => o.id === optionId)) return false;
    set.primaryOptionId = optionId;
    return true;
  }
  activeDesignOption(setId: string): string | undefined {
    const set = this.designOptionSetsById.get(setId);
    if (!set) return undefined;
    return this.activeOptionBySet.get(setId) ?? set.primaryOptionId;
  }
  setActiveDesignOption(setId: string, optionId: string): boolean {
    const set = this.designOptionSetsById.get(setId);
    if (!set || !set.options.some((o) => o.id === optionId)) return false;
    this.activeOptionBySet.set(setId, optionId);
    return true;
  }
  /** Accept the primary option: promote its elements to Main Model, delete non-primary option elements, remove set. */
  acceptPrimaryDesignOption(setId: string): { promoted: number; removed: number } | null {
    const set = this.designOptionSetsById.get(setId);
    if (!set) return null;
    const optionIds = new Set(set.options.map((o) => o.id));
    let promoted = 0;
    let removed = 0;
    for (const el of this.elements()) {
      const optId = el.parameters[DESIGN_OPTION_PARAMETER];
      if (typeof optId !== "string" || !optionIds.has(optId)) continue;
      if (optId === set.primaryOptionId) {
        const next = { ...el.parameters };
        delete next[DESIGN_OPTION_PARAMETER];
        el.parameters = next;
        promoted += 1;
      } else {
        const res = this.deleteElement(el.id);
        removed += res.deleted.length;
      }
    }
    this.designOptionSetsById.delete(setId);
    this.activeOptionBySet.delete(setId);
    for (const v of this.viewsById.values()) {
      if (v.designOptionOverrides && setId in v.designOptionOverrides) {
        const next = { ...v.designOptionOverrides };
        delete next[setId];
        v.designOptionOverrides = Object.keys(next).length ? next : undefined;
      }
    }
    return { promoted, removed };
  }
  phaseFilter(id: string): PhaseFilter | undefined {
    return this.phaseFiltersById.get(id);
  }
  phaseFilters(): PhaseFilter[] {
    return [...this.phaseFiltersById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  addFilter(filter: ViewFilter): void {
    this.filtersById.set(filter.id, filter);
  }
  filter(id: string): ViewFilter | undefined {
    return this.filtersById.get(id);
  }
  filters(): ViewFilter[] {
    return [...this.filtersById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The view the drawing shows, or null for the whole model at full detail. */
  activeView(): View | null {
    return this.activeViewId ? (this.viewsById.get(this.activeViewId) ?? null) : null;
  }
  /**
   * The level a new element lands on (§2.1, §11.2) — **the ACTIVE VIEW's, when it has one.**
   *
   * ⚠⚠ **Derived, not a second piece of state, and §11.2 is why:** *a plan is a horizontal cut at
   * a level.* The view you are working in already names the level, so an `activeLevel` field
   * beside `activeView` would be a second answer to one question — and the two would disagree the
   * first time somebody switched view. §2.1's own reasoning points the same way: a level
   * *"generates a plan view when created… a level nobody can draw on is a line in an elevation."*
   *
   * ⚠ **Falls back to the LOWEST level**, which is what every element command did unconditionally
   * until 2026-07-31 — so a model with no active view behaves exactly as it did. That was a real
   * defect (there was no way to put a wall on the first floor) and this is the fix; keeping the
   * fallback is what stops it being a behaviour change for anybody who has not opened a view.
   *
   * ⚠ A 3D view names no level and correctly falls through — you are not "on" a storey in one.
   */
  activeLevel(): Level | undefined {
    const view = this.activeView();
    if (view?.level) {
      const named = this.level(view.level);
      if (named) return named;
    }
    return this.levels()[0];
  }

  setActiveView(id: string | null): void {
    this.activeViewId = id && this.viewsById.has(id) ? id : null;
  }

  // ---- annotation (§13, B8) ---------------------------------------------------

  addAnnotation(a: Annotation): void {
    this.annotationsById.set(a.id, a);
  }
  annotation(id: string): Annotation | undefined {
    return this.annotationsById.get(id);
  }
  annotations(viewId?: string): Annotation[] {
    const all = sortedAnnotations([...this.annotationsById.values()]);
    return viewId ? all.filter((a) => a.viewId === viewId) : all;
  }
  deleteAnnotation(id: string): boolean {
    return this.annotationsById.delete(id);
  }

  // ---- revisions and their clouds (§12.4) --------------------------------------

  addRevision(rev: Revision): void {
    this.revisionsById.set(rev.id, rev);
  }
  revision(id: string): Revision | undefined {
    return this.revisionsById.get(id);
  }
  revisions(): Revision[] {
    return sortedRevisions([...this.revisionsById.values()]);
  }
  /** The newest revision that is still open, or undefined — what a new cloud cites. */
  openRevision(): Revision | undefined {
    return [...this.revisions()].reverse().find((r) => !r.issued);
  }
  /**
   * §12.4's *"issuing a revision locks it"*.
   *
   * ⚠ **Returns a reason, and refuses to re-issue.** Issuing twice would silently move the
   * issue date of a set somebody has already received.
   */
  issueRevision(id: string): string | null {
    const rev = this.revisionsById.get(id);
    if (!rev) return `There is no revision "${id}".`;
    if (rev.issued) return `Revision ${rev.number} is already issued.`;
    this.revisionsById.set(id, { ...rev, issued: true });
    return null;
  }

  addCloud(cloud: RevisionCloud): void {
    this.cloudsById.set(cloud.id, cloud);
  }
  cloud(id: string): RevisionCloud | undefined {
    return this.cloudsById.get(id);
  }
  clouds(viewId?: string): RevisionCloud[] {
    const all = [...this.cloudsById.values()].sort((a, b) => a.id.localeCompare(b.id));
    return viewId ? all.filter((c) => c.viewId === viewId) : all;
  }
  /**
   * Delete a cloud — ⚠ **refused once its revision is issued** (§12.4).
   *
   * A cloud that can be removed after issue makes the set undefendable in exactly the way
   * §12.4 names: the received drawing says a thing changed, and the model no longer does.
   */
  deleteCloud(id: string): string | null {
    const cloud = this.cloudsById.get(id);
    if (!cloud) return `There is no such cloud.`;
    const refusal = revisionRefusal(this.revisionsById.get(cloud.revisionId), "erasing a cloud");
    if (refusal) return refusal;
    this.cloudsById.delete(id);
    return null;
  }

  /**
   * Why this view cannot be deleted, or null (§12.4).
   *
   * ⚠ **Deleting a view would destroy the clouds in it**, so an issued cloud makes the view
   * undeletable too. The lock has to reach the container or it is not a lock — this is the
   * coupling that is easy to miss, because nothing about "delete a view" looks like a
   * revision operation.
   */
  viewDeletionRefusal(id: string): string | null {
    for (const c of this.clouds(id)) {
      const rev = this.revisionsById.get(c.revisionId);
      if (rev?.issued) {
        return (
          `This view carries a revision cloud on issued revision ${rev.number}, ` +
          `which cannot be destroyed.`
        );
      }
    }
    return null;
  }

  // ---- sheets (§12) -----------------------------------------------------------

  addSheet(sheet: Sheet): void {
    this.sheetsById.set(sheet.id, sheet);
  }
  sheet(id: string): Sheet | undefined {
    return this.sheetsById.get(id);
  }
  sheets(): Sheet[] {
    return sortedSheets([...this.sheetsById.values()]);
  }
  deleteSheet(id: string): boolean {
    return this.sheetsById.delete(id);
  }

  addTitleblock(tb: Titleblock): void {
    this.titleblocksById.set(tb.id, tb);
  }
  titleblock(id: string): Titleblock | undefined {
    return this.titleblocksById.get(id);
  }
  titleblocks(): Titleblock[] {
    return [...this.titleblocksById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---- custom .amfam families & reusable view templates (BIM 3.0 Phase C) ----

  addCustomFamily(def: CustomFamilyDef): void {
    this.customFamiliesById.set(def.id, structuredClone(def));
  }
  removeCustomFamily(id: string): boolean {
    return this.customFamiliesById.delete(id);
  }
  customFamily(id: string): CustomFamilyDef | undefined {
    return this.customFamiliesById.get(id);
  }
  customFamilies(): CustomFamilyDef[] {
    return [...this.customFamiliesById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  addViewTemplate(tpl: CustomViewTemplate): void {
    this.viewTemplatesById.set(tpl.id, structuredClone(tpl));
  }
  removeViewTemplate(id: string): boolean {
    return this.viewTemplatesById.delete(id);
  }
  viewTemplate(id: string): CustomViewTemplate | undefined {
    return this.viewTemplatesById.get(id);
  }
  viewTemplates(): CustomViewTemplate[] {
    return [...this.viewTemplatesById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---- federated links & area program targets (BIM 3.0 Phase D) -------------

  addFederatedLink(link: FederatedLink): void {
    this.federatedLinksById.set(link.id, structuredClone(link));
  }
  updateFederatedLink(id: string, patch: Partial<Omit<FederatedLink, "id">>): boolean {
    const existing = this.federatedLinksById.get(id);
    if (!existing) return false;
    this.federatedLinksById.set(id, { ...existing, ...patch });
    return true;
  }
  removeFederatedLink(id: string): boolean {
    return this.federatedLinksById.delete(id);
  }
  federatedLink(id: string): FederatedLink | undefined {
    return this.federatedLinksById.get(id);
  }
  federatedLinks(): FederatedLink[] {
    return [...this.federatedLinksById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---- Worksets / zone ownership -------------------------------------------

  addWorkset(workset: BimWorkset): void {
    this.worksetsById.set(workset.id, structuredClone(workset));
  }

  updateWorkset(id: string, patch: Partial<Omit<BimWorkset, "id">>): void {
    const existing = this.worksetsById.get(id);
    if (!existing) return;
    this.worksetsById.set(id, structuredClone({ ...existing, ...patch }));
  }

  removeWorkset(id: string): boolean {
    return this.worksetsById.delete(id);
  }

  workset(id: string): BimWorkset | undefined {
    return this.worksetsById.get(id);
  }

  worksets(): BimWorkset[] {
    return [...this.worksetsById.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  checkoutWorkset(id: string, user: string): boolean {
    const existing = this.worksetsById.get(id);
    const trimmed = user.trim();
    if (!existing || !trimmed) return false;
    if (existing.lockedBy && existing.lockedBy.toLowerCase() !== trimmed.toLowerCase()) return false;
    this.worksetsById.set(id, { ...existing, lockedBy: trimmed });
    return true;
  }

  releaseWorkset(id: string): boolean {
    const existing = this.worksetsById.get(id);
    if (!existing) return false;
    const { lockedBy: _drop, ...rest } = existing;
    this.worksetsById.set(id, rest);
    return true;
  }

  addAreaProgramTarget(target: AreaProgramTarget): void {
    this.areaProgramTargetsById.set(target.id, structuredClone(target));
  }
  removeAreaProgramTarget(id: string): boolean {
    return this.areaProgramTargetsById.delete(id);
  }
  areaProgramTargets(): AreaProgramTarget[] {
    return [...this.areaProgramTargetsById.values()].sort((a, b) =>
      a.department.localeCompare(b.department),
    );
  }

  // ---- issue mutes (the authored half of §0.6 — B17) --------------------------

  addMute(mute: IssueMute): void {
    if (this.mutes.some((m) => m.kind === mute.kind && m.subject === mute.subject)) return;
    this.mutes.push(mute);
  }

  /**
   * Un-mute.
   *
   * ⚠ **Removing a MUTE is not removing an issue** — the issue was never stored, so this only
   * lets it be counted again. §0.6's register cannot be emptied by hand, and this is the one
   * operation that looks like it might be.
   */
  removeMute(target: { kind: IssueMute["kind"]; subject: string | null }): void {
    this.mutes = this.mutes.filter(
      (m) => !(m.kind === target.kind && m.subject === target.subject),
    );
  }
  allMutes(): readonly IssueMute[] {
    return this.mutes;
  }
  setMutes(mutes: readonly IssueMute[]): void {
    this.mutes = [...mutes];
  }

  // ---- join overrides (§4.3) --------------------------------------------------

  setJoinOverride(key: string, style: JoinStyle): void {
    // `mitre` is the default, so recording it would persist a decision indistinguishable from
    // never having made one — and it would survive a change to what the default IS.
    if (style === "mitre") this.joinOverrides.delete(key);
    else this.joinOverrides.set(key, style);
  }

  clearJoinOverride(key: string): void {
    this.joinOverrides.delete(key);
  }

  joinOverride(key: string): JoinStyle | undefined {
    return this.joinOverrides.get(key);
  }

  /** Every override, sorted — deterministic for the file and for a diff (invariant 11). */
  allJoinOverrides(): { key: string; style: JoinStyle }[] {
    return [...this.joinOverrides.entries()]
      .map(([key, style]) => ({ key, style }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  setJoinOverrides(entries: readonly { key: string; style: JoinStyle }[]): void {
    this.joinOverrides = new Map(entries.map((e) => [e.key, e.style]));
  }

  // ---- specification (.amspec) -----------------------------------------------

  /** Return the project's `.amspec` specification document, or `null` if none is attached. */
  spec(): SpecDocument | null {
    return this.specDoc ? cloneSpecDocument(this.specDoc) : null;
  }

  /** Replace (or clear) the project's `.amspec` specification document. */
  setSpec(doc: SpecDocument | null): void {
    this.specDoc = doc ? normalizeSpecDocument(doc) : null;
  }

  /** Look up a specification item by stable ID. */
  specItem(id: string): SpecItem | undefined {
    return this.specDoc?.items.find((item) => item.id === id);
  }

  /** Look up a specification item by classification code (e.g. `"09 29 00"`). */
  specItemByCode(code: string): SpecItem | undefined {
    const clean = code.trim().toLowerCase();
    return this.specDoc?.items.find((item) => item.code.trim().toLowerCase() === clean);
  }

  /** Insert or update a specification item, creating a project `.amspec` container if needed. */
  upsertSpecItem(item: SpecItem): void {
    const base: SpecDocument = this.specDoc ?? {
      format: AMSPEC_FORMAT,
      schemaVersion: AMSPEC_SCHEMA_VERSION,
      classification: "csi-masterformat",
      project: { name: this.project.name, number: this.project.number },
      items: [],
    };
    const nextItems = base.items.filter((x) => x.id !== item.id);
    nextItems.push(item);
    this.specDoc = normalizeSpecDocument({ ...base, items: nextItems });
  }

  /** Non-destructively set a specification item's status (`active` / `excluded` / `superseded`). */
  setSpecItemStatus(id: string, status: SpecItemStatus): boolean {
    if (!this.specDoc) return false;
    let found = false;
    const nextItems = this.specDoc.items.map((item) => {
      if (item.id !== id) return item;
      found = true;
      return { ...item, status };
    });
    if (!found) return false;
    this.specDoc = normalizeSpecDocument({ ...this.specDoc, items: nextItems });
    return true;
  }

  // ---- undo (plan.md §4.3, spec.md §5.4) --------------------------------------

  /**
   * The model's whole authored state, deep-copied.
   *
   * ⚠ **This exists because UNDO WAS A LIE, and the lie was invisible.** Element commands
   * mutate this model directly and then call `syncEmitted`, which pushes only an
   * `ModifyEntitiesCommand` — so ⌘Z removed the *drawing* and left the *model*. It looked
   * correct: the wall vanished. Then the next regeneration — the next wall, door, mass push
   * or join override — put it straight back, because the element had never gone.
   *
   * ⚠ **`spec.md` §5.4 promises the opposite in as many words**: *"Undo restores both.
   * Nothing is orphaned and nothing is silently dropped."*
   *
   * ⚠ **A snapshot rather than an inverse operation, deliberately.** A regeneration is a
   * whole-model solve — joins re-mitre, mass associations re-resolve, openings re-cut — so
   * "the inverse of drawing a wall" is not the deletion of a wall; it is whatever the solver
   * produced before. `plan.md` §4.3 already accepted full regeneration as the honest
   * approach and said to measure before optimising, and this is the same trade one level up.
   */
  snapshot(): ModelSnapshot {
    return {
      levels: structuredClone([...this.levelsById.entries()]),
      grids: structuredClone([...this.gridsById.entries()]),
      types: structuredClone([...this.typesById.entries()]),
      elements: structuredClone([...this.elementsById.entries()]),
      mutes: structuredClone(this.mutes),
      joinOverrides: structuredClone([...this.joinOverrides.entries()]),
      // ⚠ Views and filters are AUTHORED state and belong in the snapshot: creating a view is
      // an edit, and an undo that left it behind would be the same lie the entity-only undo
      // was. The ACTIVE view is here too — undoing "create a view" must not leave the drawing
      // showing a view that no longer exists.
      views: structuredClone([...this.viewsById.entries()]),
      annotations: structuredClone([...this.annotationsById.entries()]),
      revisions: structuredClone([...this.revisionsById.entries()]),
      clouds: structuredClone([...this.cloudsById.entries()]),
      sheets: structuredClone([...this.sheetsById.entries()]),
      titleblocks: structuredClone([...this.titleblocksById.entries()]),
      filters: structuredClone([...this.filtersById.entries()]),
      phases: structuredClone([...this.phasesById.entries()]),
      phaseFilters: structuredClone([...this.phaseFiltersById.entries()]),
      designOptionSets: structuredClone([...this.designOptionSetsById.entries()]),
      activeDesignOptions: structuredClone([...this.activeOptionBySet.entries()]),
      projectParameters: structuredClone([...this.projectParametersById.entries()]),
      customFamilies: structuredClone([...this.customFamiliesById.entries()]),
      viewTemplates: structuredClone([...this.viewTemplatesById.entries()]),
      federatedLinks: structuredClone([...this.federatedLinksById.entries()]),
      areaProgramTargets: structuredClone([...this.areaProgramTargetsById.entries()]),
      worksets: structuredClone([...this.worksetsById.entries()]),
      activeViewId: this.activeViewId,
      project: structuredClone(this.project),
      spec: this.specDoc ? cloneSpecDocument(this.specDoc) : null,
      sequence: this.minter.sequence,
    };
  }

  /**
   * Put the model back to a snapshot, IN PLACE.
   *
   * ⚠ **In place rather than by replacing the instance**, because `modelStore`'s `model()` is
   * called afresh everywhere but nothing guarantees a component has not captured it for the
   * length of a gesture. Mutating the maps keeps every existing reference correct, which is
   * the difference between an undo that works and one that works except during a drag.
   *
   * ⚠ **The id counter is NOT wound back**, and that is invariant 7. Undoing a wall must not
   * make the next wall reuse its id: ids are referenced by views, schedules, sheets, an IFC
   * `GlobalId` mapping and rows in Manage (B14), and a reused id after any of those exist is
   * a corrupted drawing set rather than a merge problem.
   *
   * ⚠ **AN ISSUED REVISION IS NOT UN-ISSUED EITHER, for the same class of reason** (§12.4).
   * `Ctrl+Z` is a document operation; issuing is a fact about the world — a set left the
   * office. §12.4: *"a revision that can be edited after issue makes the whole set
   * undefendable, which is the one thing a drawing set exists to be"*, and an undo stack is
   * still editing it. The rest of the revision (its date, its description) restores normally;
   * only the LOCK is monotonic, which is the smallest exception that keeps the promise.
   */
  restore(snap: ModelSnapshot): void {
    this.levelsById.clear();
    for (const [k, v] of snap.levels) this.levelsById.set(k, v);
    this.gridsById.clear();
    for (const [k, v] of snap.grids) this.gridsById.set(k, v);
    this.typesById.clear();
    for (const [k, v] of snap.types) this.typesById.set(k, v);
    this.elementsById.clear();
    for (const [k, v] of snap.elements) this.elementsById.set(k, v);
    this.mutes = structuredClone(snap.mutes);
    this.joinOverrides = new Map(structuredClone(snap.joinOverrides));
    this.viewsById.clear();
    for (const [k, v] of structuredClone(snap.views)) this.viewsById.set(k, v);
    this.annotationsById.clear();
    for (const [k, v] of structuredClone(snap.annotations)) this.annotationsById.set(k, v);
    // ⚠ Captured BEFORE the clear — see the note above. An issue survives an undo.
    const issuedNow = new Set(
      [...this.revisionsById.values()].filter((r) => r.issued).map((r) => r.id),
    );
    this.revisionsById.clear();
    for (const [k, v] of structuredClone(snap.revisions ?? [])) {
      this.revisionsById.set(k, issuedNow.has(k) ? { ...v, issued: true } : v);
    }
    this.cloudsById.clear();
    for (const [k, v] of structuredClone(snap.clouds ?? [])) this.cloudsById.set(k, v);
    this.sheetsById.clear();
    for (const [k, v] of structuredClone(snap.sheets)) this.sheetsById.set(k, v);
    this.titleblocksById.clear();
    for (const [k, v] of structuredClone(snap.titleblocks)) this.titleblocksById.set(k, v);
    this.filtersById.clear();
    for (const [k, v] of structuredClone(snap.filters)) this.filtersById.set(k, v);
    // ⚠ Restored like views and filters, and for their reason: creating a phase is an edit, and
    // an undo that left it behind would be the same lie the entity-only undo was.
    this.phasesById.clear();
    for (const [k, v] of structuredClone(snap.phases ?? [])) this.phasesById.set(k, v);
    this.phaseFiltersById.clear();
    for (const [k, v] of structuredClone(snap.phaseFilters ?? [])) this.phaseFiltersById.set(k, v);
    this.designOptionSetsById.clear();
    for (const [k, v] of structuredClone(snap.designOptionSets ?? [])) {
      this.designOptionSetsById.set(k, v);
    }
    this.activeOptionBySet.clear();
    for (const [k, v] of structuredClone(snap.activeDesignOptions ?? [])) {
      this.activeOptionBySet.set(k, v);
    }
    this.projectParametersById.clear();
    for (const [k, v] of structuredClone(snap.projectParameters ?? [])) {
      this.projectParametersById.set(k, v);
    }
    this.customFamiliesById.clear();
    for (const [k, v] of structuredClone(snap.customFamilies ?? [])) {
      this.customFamiliesById.set(k, v);
    }
    this.viewTemplatesById.clear();
    for (const [k, v] of structuredClone(snap.viewTemplates ?? [])) {
      this.viewTemplatesById.set(k, v);
    }
    this.federatedLinksById.clear();
    for (const [k, v] of structuredClone(snap.federatedLinks ?? [])) {
      this.federatedLinksById.set(k, v);
    }
    this.areaProgramTargetsById.clear();
    for (const [k, v] of structuredClone(snap.areaProgramTargets ?? [])) {
      this.areaProgramTargetsById.set(k, v);
    }
    this.worksetsById.clear();
    for (const [k, v] of structuredClone(snap.worksets ?? [])) {
      this.worksetsById.set(k, v);
    }
    this.activeViewId = snap.activeViewId;
    this.project = structuredClone(snap.project);
    this.specDoc = snap.spec ? cloneSpecDocument(snap.spec) : null;
  }

  // ---- ids -------------------------------------------------------------------

  /** Mint an id and raise the high-water mark. */
  mint(): string {
    return this.minter.next();
  }

  /** Every id in the model, for `IdMinter.observe` on load (invariant 7). */
  allIds(): string[] {
    return [
      ...this.levelsById.keys(),
      ...this.gridsById.keys(),
      ...this.typesById.keys(),
      ...this.elementsById.keys(),
      ...this.viewsById.keys(),
      ...this.filtersById.keys(),
      ...this.annotationsById.keys(),
      ...this.revisionsById.keys(),
      ...this.cloudsById.keys(),
      ...this.sheetsById.keys(),
      ...this.titleblocksById.keys(),
      ...this.designOptionSetsById.keys(),
      ...this.projectParametersById.keys(),
      ...this.customFamiliesById.keys(),
      ...this.viewTemplatesById.keys(),
      ...this.federatedLinksById.keys(),
      ...this.areaProgramTargetsById.keys(),
      ...this.worksetsById.keys(),
    ];
  }
}
