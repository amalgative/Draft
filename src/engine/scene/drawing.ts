import { DEFAULT_CURRENT_HATCH, hatchLoops, type CurrentHatch } from "./hatch";
import {
  DEFAULT_CURRENT_DIM_STYLE,
  DEFAULT_CURRENT_TEXT_STYLE,
  sameDimOverrides,
  type CurrentDimStyle,
  type CurrentTextStyle,
} from "./currentText";
import { AUTOMATIC_KINDS, refreshFields, type FieldContext } from "./textFields";
import { t } from "../../i18n/t";
import type { Bounds, Point } from "../viewport/camera";
import {
  entityBounds,
  textBounds,
  textHitTest,
  formatHandle,
  isAuthorTag,
  mintAuthorTag,
  parseScopedHandle,
  hitTest,
  intersectsBox,
  isOnWorldPlane,
  parseHandle,
  type Entity,
  type EntityId,
  solidFacesOf,
  type SolidEntity,
  type ArrayEntity,
  type ViewportEntity,
  BY_LAYER,
  type Inherited,
} from "./entity";
import { lassoBounds, lassoCatches, type LassoMode } from "./lasso";
import type { SelectionWindow } from "./selectionWindow";
import type { SystemDefinition } from "../system/systemDefinition";
import { drivenGraph, resolvedValues } from "../system/systemParameters";
import { solveConstraints } from "../constraints/solver";
import type { Constraint2D, DragTarget, SolveResult } from "../constraints/types";
import { isAutoUpdateAssocViewsEnabled, refreshAssocViews } from "../render3d/assocViews";
import { arrayItems, arrayPlacements, refusedPlacements } from "./arrayEntity";
import { rotateEntity, translateEntity } from "../geometry/transform";
import { allocateDrawingRangeId } from "../version/idRange";
import { DEFAULT_TEXT_STYLE_ID, defaultTextStyles, type TextStyle } from "./textStyle";
import { DEFAULT_DIM_STYLE_ID, defaultDimStyles, type DimStyle } from "./dimStyle";
import {
  DEFAULT_TABLE_STYLE_ID,
  defaultTableStyles,
  scaledTableStyle,
  type TableStyle,
} from "./tableStyle";
import { tableDrawnHeights, tableParts } from "./tableGeometry";
import { DependencyGraph } from "../deps/graph";
import { onConstructionPlane, UcsState, type Ucs } from "./ucs";
import {
  annotationFactor,
  atScale,
  isAnnotative,
  scaleOffsetAt,
  supportsScale,
} from "./annotative";
import { asAuthored, projectToPlan } from "./project";
import { resolveDimStyle, scaledDimStyle } from "./dimStyle";
import { ViewState, type SavedView } from "./namedView";
/**
 * ⚠ **The PORTABLE plot model, imported the way `plotCanvas` imports the
 * camera.** A named page setup is portable DATA and Draft is only its storage;
 * redeclaring the record here would make `setups()` mean two different things
 * the day either side gained a field.
 */
import {
  defaultSetup,
  findSetup,
  markDefault,
  withSavedSetup,
  type PlotSettings,
  type PlotSetup,
  type PlotWindow,
} from "../../ui/common/plotDialogModel";
import { dimensionSources } from "./dimension";
import type { BlockDefinition, BlockDefinitionId, ParamValue } from "./block";
import { BlockTable } from "./blockTable";
import { emptyGraph, type NodeGraph } from "../graph/nodeGraph";
import { graphReads } from "../graph/nodeTypes";
import { evaluateGraph } from "../graph/evaluate";
import { StyleTable } from "./styleTable";
import type { DrawingPattern } from "../hatch/pattern";
import {
  blockRefBounds,
  blockRefHitTest,
  blockRefIntersectsBox,
  flattenBlockRef,
} from "./blockGeometry";
import type { ImageDefinition } from "./image";
import { cloneMaterial, type Material } from "./material";
import { boundaryAtPoint, boundaryEdges, resolveLoops, type PickBoundary } from "../hatch/boundary";
import { EntitySpace, type SpaceHooks } from "./entitySpace";
import {
  isPlanViewport,
  Layout,
  MODEL_SPACE,
  defaultSheetIn,
  isDefaultSheetPaper,
  type PaperSize,
  type SpaceId,
} from "./layout";
import type { BaseUnit } from "../units/units";
import { monochromeTable, type PenTable } from "./plotStyle";
import { dimensionDrawnBounds, recomputeDimension } from "../dimension/associativity";
import { pathOf } from "./sweep";
import { toLocal } from "./solid";
import { rederivedFromSources } from "./rederive";
import { closeLoop, regionPick } from "./region";
import { EMPTY_FILTER, passesFilter, type SelectionFilter } from "./selectionFilter";
import { groupNames, membersOf, withGroupMembers } from "./group";
import { evaluateBoolean, evaluateSlice } from "./boolean";
import {
  DEFAULT_LAYER_ID,
  defaultLayers,
  layerDeleteRefusal,
  layerSelectable,
  layerVisible,
  type Layer,
  type LayerId,
} from "./layer";

/**
 * One open drawing: its entities, layers, selection, and spatial index.
 *
 * Held as a plain object OUTSIDE React (plan.md §5). The render loop and every
 * pointer-move query read it directly; React subscribes only to be told
 * something changed. Entities live in an id-keyed Map, not an array, so replace
 * and delete are O(1) — the editor's array-with-map/filter approach is O(n) per
 * mutation and does not survive CAD entity counts.
 *
 * Mutation here is deliberately low-level and NOT undoable. Everything a user
 * does goes through a Command (plan.md §3.3) which calls these; nothing else may.
 */
/**
 * §2.3's grid limits: a rectangle in world coordinates, and whether it is in
 * force.
 *
 * Kept as ONE nullable object rather than a rectangle plus a separate flag, so
 * the three states a drafter can be in are the three the type can hold: never
 * set, set and confining, set and switched off. A flag beside a nullable
 * rectangle would add "on, with no rectangle", which means nothing.
 */
export interface GridLimits extends Bounds {
  on: boolean;
}

/** What OPEN rebuilt that no save has written yet, by repair (`Drawing.rebuiltOnOpenByKind`). */
export interface RebuiltOnOpen {
  /** Filleted solids saved out of place (`filletRepair.ts`). */
  fillets: number;
  /** Solids an earlier build stood upright from an outline on a tilted plane (`profileSolidRepair.ts`). */
  profileSolids: number;
  /** REVOLVEs an earlier build flipped end for end along their axis, and their fillets (`profileSolidRepair.ts`). */
  revolves: number;
}

export class Drawing {
  readonly id: string;
  name: string;

  /**
   * The file this drawing was read from or last written to.
   *
   * ⚠⚠ **An accessor, because a plain field TELLS NOBODY.** A tab shows which
   * file it is looking at, and assigning a bare property cannot re-render it —
   * so a drawing opened from `stair core.amdr` kept a tab labelled `Drawing1`
   * until something unrelated happened to repaint. **Found by driving the tab
   * strip**, which is the first surface that ever displayed this live.
   *
   * ⚠ **`repaint`, not `notify`**: naming the file a drawing already came from
   * is not an edit to it, and marking it modified here would undo the very fix
   * `markSaved` below exists for.
   */
  get filePath(): string | null {
    return this.filePathValue;
  }

  set filePath(path: string | null) {
    if (path === this.filePathValue) return;
    this.filePathValue = path;
    this.repaint();
  }

  private filePathValue: string | null = null;

  /**
   * **What to call this document when no file names it.**
   *
   * ⛔⛔ **"No save target" and "no identity" became different things on
   * 2026-09-10.** A document opened at a historical version deliberately does
   * NOT own its path — owning it let a plain `SAVE` silently revert the file —
   * and `documentLabel` fell back to `name`, so the tab, the window title, the
   * close guard and **the quit guard's unsaved list** all started calling it
   * `Drawing5`. ⚠ *The entire job of that guard is to let a drafter identify
   * what they are about to lose*, so naming the wrong thing degrades a
   * data-loss guard rather than a label.
   *
   * ⚠ **Session-level, like `filePath`, and deliberately NOT serialised.** It
   * says what this TAB is looking at, not what the drawing is; writing it into
   * the file would make an ordinary later open inherit "at version one".
   * `adoptFrom` clears it for the same reason.
   *
   * ⚠ **An accessor with `repaint`, for `filePath`'s reason one block up**: a
   * plain field tells nobody, and the tab strip is the surface that displays it.
   */
  get displayName(): string | null {
    return this.displayNameValue;
  }

  set displayName(label: string | null) {
    if (label === this.displayNameValue) return;
    this.displayNameValue = label;
    this.repaint();
  }

  private displayNameValue: string | null = null;

  /**
   * Model space, and one space per layout (spec.md §9).
   *
   * Every storage and query method below delegates to the ACTIVE space, so a
   * command written for model space works unchanged on a sheet — which is the
   * point: drawing a title block is the same LINE command.
   */
  /**
   * Model space. Its index measures entities THROUGH `displayed`, so an
   * annotative label's box is the size it draws at (spec.md §8.8) — otherwise a
   * 2.5 mm label at 1:50 would index as 2.5 units and be unclickable over most
   * of what a drafter can see.
   */
  private readonly model = new EntitySpace((e) => this.drawnBounds(this.displayed(e)));
  /** The `node:` keys currently registered in `deps` — see `registerGraphDependencies`. */
  private graphNodeKeys: string[] = [];
  private readonly layoutsById = new Map<string, Layout>();
  /** §7.5c's image definitions, by id. See `imageDef`. */
  private readonly imageDefsById = new Map<string, ImageDefinition>();
  /** Imported MATERIALS, by id, in arrival order. See `materials`. */
  private readonly materialsById = new Map<string, Material>();
  /** Mints layout ids. Per drawing, so a loaded file's ids are not perturbed. */
  private layoutSeq = 0;
  private activeSpaceId: SpaceId = MODEL_SPACE;
  /**
   * §9's SPACE ACTIVATION: the viewport model space is being edited THROUGH.
   *
   * The one case where what is DISPLAYED and what is EDITED are different
   * spaces — "commands and coordinates operate on the model while the sheet
   * stays visible". `activeSpaceId` stays the layout, so the renderer, MVIEW,
   * PLOT and everything else that asks which sheet is current gets the same
   * answer it always did; `current` alone diverges.
   *
   * Transient, like the selection and §16.11's source edit: not saved, not
   * undoable. A drawing reopened is on its sheet in paper space.
   */
  private activeViewportId: EntityId | null = null;
  private layersById = new Map<LayerId, Layer>();
  /**
   * Hatch pattern definitions this drawing carries, keyed by lower-cased name.
   *
   * ⛔⛔ **NOT a `StyleTable`, and not for tidiness.** `StyleTable` guarantees a
   * fallback so geometry naming a missing style still renders; a hatch naming a
   * missing pattern must fall through to a SOLID fill instead, and that
   * behaviour is load-bearing — *"a blank region reads as 'no hatch here',
   * which is a different drawing"*. A table that cannot return undefined would
   * hand back the wrong pattern rather than let that branch run.
   *
   * ⚠ Per-DRAWING and never a module-level map. `linetypeByName`'s docblock
   * scoped exactly this on 2026-09-10 and the reason transfers unchanged:
   * **Draft is multi-document**, so a module-level table would resolve one
   * drawing's pattern inside another that never defined it, and the answer
   * would depend on which file was opened last.
   */
  private patternDefs = new Map<string, DrawingPattern>();

  private readonly textStyleTable = new StyleTable<TextStyle>(
    DEFAULT_TEXT_STYLE_ID,
    defaultTextStyles,
  );
  private readonly dimStyleTable = new StyleTable<DimStyle>(
    DEFAULT_DIM_STYLE_ID,
    defaultDimStyles,
  );
  private readonly tableStyleTable = new StyleTable<TableStyle>(
    DEFAULT_TABLE_STYLE_ID,
    defaultTableStyles,
  );
  private readonly blockTable = new BlockTable();
  /**
   * Plot style tables, by name (spec.md §13.1b).
   *
   * NOT a `StyleTable`: that guarantees a fallback so geometry naming a missing
   * style still renders, which is exactly wrong here. A layout naming a table
   * that has gone must plot AS THE DRAWING LOOKS, not through some substitute
   * table that would silently change every colour on the sheet.
   */
  private plotStyleTablesByName = new Map<string, PenTable>();

  /**
   * The drawing's DEFAULT pen table — what a sheet plots through when neither
   * it nor its preset names one (added 2026-10-06).
   *
   * ⚠ A NAME, like a sheet's: a default naming a table that has gone plots AS
   * DRAWN, for the reason the map above gives. ⚠ Absent on every drawing made
   * before 2026-10-06, which is "no default" — what they always had.
   */
  private defaultPlotStyleTableName: string | undefined = undefined;

  /**
   * The associativity graph (plan.md §3.10). Rebuilt from the entities, never
   * persisted — cross-references live on the entities themselves as ids (§3.11).
   */
  private readonly deps = new DependencyGraph();

  /**
   * How a dimension's measurement becomes a string.
   *
   * Injected because formatting is a UNITS concern (spec.md §8.1) held in
   * application state, and the scene must not reach into the UI store — that
   * coupling is what keeps the engine headless and testable (plan.md §3.2).
   *
   * `kind` matters: an angular dimension measures RADIANS, and running that
   * through the length formatter prints `1.5708` where the drawing should read
   * `90.00°`.
   */
  formatMeasurement: (
    value: number,
    style: DimStyle,
    kind: "length" | "angle",
  ) => string = (v) => String(v);
  private activeLayerId: LayerId = DEFAULT_LAYER_ID;
  /**
   * The Z new geometry is created at (spec.md §16.8's ELEV).
   *
   * Drawing state, not application state, by exact analogy with `activeLayer`:
   * it is a property of what is being drawn, it belongs in the file, and a
   * command must be able to read it without reaching into the UI store
   * (plan.md §3.2).
   *
   * ⚠⚠ **"It belongs in the file" was a CLAIM here from the day this was
   * written and the writer ignored it until 2026-09-10.** A drafter's current
   * elevation did not survive a save. **The sentence is load-bearing now rather
   * than aspirational** — `amdr.ts` writes it and `adoptFrom` carries it — and
   * it is said this way because *a sentence nobody re-checked* is the shape that
   * let it stay false for so long.
   */
  private currentElevationValue = 0;
  /**
   * The depth new geometry is swept to (spec.md §16.8's ELEV). Drawing state
   * for the same reason as the elevation beside it.
   */
  private currentThicknessValue = 0;
  /**
   * §7.1's appearance for NEW geometry — the conventional CECOLOR / CELTYPE /
   * CELWEIGHT.
   *
   * Draft had none of these: every entity was created ByLayer and the only way
   * to give one its own colour was to draw it and then change it. That is a
   * defensible position for a layer-disciplined office and a surprising one for
   * everybody else, and §11.6's properties bar names all three as things it
   * shows.
   *
   * DRAWING state rather than settings, beside `currentElevation` and for the
   * same reason: it changes what the next command MAKES, so it belongs to the
   * thing being made rather than to the machine. ByLayer is the default, so a
   * drawing that never touches them is unchanged in every file it writes.
   *
   * ⚠⚠ **That last sentence stayed true through 2026-09-10, and it constrained
   * how these are written**: `serialize` emits each only when it DIFFERS from
   * the default, so an untouched drawing still produces the bytes it always did.
   * **Writing them unconditionally would have falsified a promise already made
   * here.**
   *
   * ⛔ Like `currentElevation`, these were described as belonging in the file
   * for months while the writer ignored them. **True from 2026-09-10**, in the
   * DTO, the reader and `adoptFrom`.
   *
   * ⚠ `currentLineweight` is the one that needed a union in the schema:
   * `Inherited<number>` makes its DEFAULT a string, and `"ByLayer"` is a legal
   * colour and a legal linetype but not a legal number.
   */
  private currentColorValue: Inherited<string> = BY_LAYER;
  private currentLinetypeValue: string = BY_LAYER;
  private currentLineweightValue: Inherited<number> = BY_LAYER;
  /**
   * The plot style NEW objects are given — the conventional CPLOTSTYLE (spec.md
   * §11.6c, §13.1b), added 2026-10-07 for the quick bar's plot-style control.
   *
   * ⚠ A NAME, resolved against whichever named table a sheet plots through,
   * exactly as `Entity.plotStyle` is — and `BY_LAYER` means "stamp nothing", so
   * a new object carries no field and takes its layer's style, which is what
   * every object did before this existed. A name no table holds falls through
   * to the layer's, `findPlotStyle`'s existing rule.
   *
   * ⚠ Stamped in `stamp.ts` beside the three above, on their rule: only onto
   * an object whose own `plotStyle` is still absent.
   */
  private currentPlotStyleValue: string = BY_LAYER;
  /**
   * ⛔⛔ **What `HATCH` uses when the drafter accepts its defaults** — the
   * conventional `HPNAME` / `HPSCALE` / `HPISLANDMODE`.
   *
   * ⚠⚠ **The prompts have been promising this since they were written.**
   * `hatchCommand` asks `t("hatch.prompt.patternName", { current: "ANSI31" })`
   * and the other two the same way — **a `{current}` placeholder fed a hardcoded
   * literal, saying the same word every time.** This makes the word true rather
   * than inventing a concept.
   *
   * ⚠ `patternAngle` is deliberately NOT here: nothing sets it at creation —
   * `HATCHEDIT`'s own header records that it *"was set by NOTHING at all"* — so
   * a current angle would be a default no command could put there.
   */
  private currentHatchValue: CurrentHatch = { ...DEFAULT_CURRENT_HATCH };
  private currentTextStyleValue: CurrentTextStyle = { ...DEFAULT_CURRENT_TEXT_STYLE };
  private currentDimStyleValue: CurrentDimStyle = { ...DEFAULT_CURRENT_DIM_STYLE };
  private dirty = false;
  /** See `rebuiltOnOpen`. Not serialized: it is about this session's copy, not the drawing. */
  private rebuiltUnsaved: RebuiltOnOpen = { fillets: 0, profileSolids: 0, revolves: 0 };
  /**
   * How many changes `notify` has seen — a counter, never persisted.
   *
   * ⚠⚠ **`dirty` cannot answer "has it changed SINCE the last recovery copy?"**
   * It says whether the drawing differs from its FILE, and stays true through
   * every later edit — so the autosave scheduler (`recovery/autosave.ts`) would
   * either rewrite an unchanged copy every interval or never rewrite a changed
   * one. It remembers this number at each write and compares.
   *
   * ⚠ Counted in `notify`, the same door `dirty` is set at, so the two cannot
   * disagree about what a change is: a selection repaint moves neither.
   */
  private edits = 0;
  /**
   * Handle high-water mark. Monotonic, never reused, and PERSISTED with the
   * drawing (plan.md §3.11) — on load it is restored past every id in the file
   * so a newly drawn entity can never collide with an existing one.
   */
  private handleSeq = 0;

  private readonly listeners = new Set<() => void>();

  constructor(id: string, name: string) {
    this.id = id;
    this.name = name;
    for (const l of defaultLayers()) this.layersById.set(l.id, l);
    // Monochrome ships seeded because there is no table EDITOR yet (§14 gap 8),
    // and "issue this drawing in black" is the case plot styles exist for. A
    // feature reachable only by hand-editing a file is not shipped.
    const mono = monochromeTable();
    this.plotStyleTablesByName.set(mono.name, mono);
    // §16.4's table is the drawing's state, so a change to it is a change to the
    // drawing as far as anything WATCHING is concerned. Without this the Views
    // panel goes stale the moment `VIEW Save` runs from the command line.
    this.views.onChange = () => this.notify();
  }

  // --- identity -----------------------------------------------------------

  /** Mint the next stable entity id. */
  /**
   * The space commands currently operate on.
   *
   * ⚠ Not the same question as "which space is DISPLAYED" — see
   * `activeViewportId`. With a viewport activated (§9) this is model space while
   * the pane still draws the sheet, which is what makes editing the model
   * through a window mean anything.
   */
  private get current(): EntitySpace {
    if (this.activeViewportId !== null) return this.model;
    return this.displaySpace;
  }

  /** The space the pane DRAWS: model, or the current layout's sheet. */
  private get displaySpace(): EntitySpace {
    if (this.activeSpaceId === MODEL_SPACE) return this.model;
    return this.layoutsById.get(this.activeSpaceId)?.space ?? this.model;
  }

  /** Drawing-wide predicates the spaces need but must not own. */
  private get hooks(): SpaceHooks {
    return {
      selectable: (e) => this.selectable(e),
      visible: (e) => this.visible(e),
      hits: (e, p, tol) => this.hits(e, p, tol),
      touches: (e, box) => this.touches(e, box),
    };
  }

  /**
   * This drawing's AUTHOR TAG, or `""` for an unscoped drawing (`plan.md` 7.1a).
   *
   * ⚠ **Empty by default, and that is the whole of the compatibility story.** An
   * unscoped drawing mints exactly the ids it always did, so every existing file,
   * every existing test and every single-author session is untouched. A tag is
   * set when the drawing may be edited by more than one author — which is when
   * `spec.md` §18's merge needs to know who minted a handle.
   */
  private authorTag = "";

  /**
   * Scope this drawing's future ids to an author.
   *
   * ⚠ **It does not renumber what is already there**, and must not: an id is a
   * reference, held by the associativity graph (§3.10), by generated geometry's
   * `generatedBy` (§17), by groups, by viewport overrides and by every undo step
   * on the stack. Rewriting them would be a migration, and §18.2 is explicit that
   * handles minted before the fix stay ambiguous. **What this changes is the
   * NEXT id, which is the only one a collision can still be prevented for.**
   */
  setAuthorTag(tag: string): void {
    if (tag !== "" && !isAuthorTag(tag)) {
      throw new Error(t("drawing.validate.authorTag", { tag }));
    }
    this.authorTag = tag;
  }

  /** The tag future ids carry, or `""`. */
  get author(): string {
    return this.authorTag;
  }

  nextId(): EntityId {
    const ranged = allocateDrawingRangeId(this, formatHandle);
    if (ranged !== null) return ranged;
    const seq = formatHandle(++this.handleSeq);
    return this.authorTag ? `${this.authorTag}-${seq}` : seq;
  }

  /** The current high-water mark, for serialization. */
  get handleWatermark(): number {
    return this.handleSeq;
  }

  /**
   * Restore the high-water mark on load. Takes the max of the stored value and
   * every id actually present, so a file whose stored mark is stale or missing
   * (hand-edited, or written by a buggy build) still cannot produce collisions.
   */
  restoreHandles(stored: number): void {
    let max = Number.isSafeInteger(stored) && stored > 0 ? stored : 0;
    for (const space of this.spaces()) {
      for (const e of space.all()) {
        // ⚠ **Every sequence counts, whoever minted it.** An id from another
        // author is not this drawing's to continue, but the mark has to clear it
        // anyway: an unscoped id minted later at the same number would collide
        // with it, and "their handle" and "no handle" are the same string.
        const n = parseScopedHandle(e.id);
        if (n !== null && n > max) max = n;
      }
    }
    for (const id of [] as string[]) {
      const n = parseHandle(id);
      if (n !== null && n > max) max = n;
    }
    this.handleSeq = max;
  }

  // --- observation --------------------------------------------------------

  /** Subscribe to any change. Used by views to schedule a repaint. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.dirty = true;
    this.edits++;
    this.listeners.forEach((l) => l());
  }

  /**
   * Tell the views to repaint WITHOUT marking the drawing modified.
   *
   * ⚠⚠ **`notify` was answering two different questions with one flag**, and the
   * cost was real: `modified` means "the bytes a save would write have changed",
   * and SELECTION is not one of those bytes — `serialize` does not persist it.
   * So merely CLICKING an object marked the drawing unsaved, and `OPEN` then
   * refused with "This drawing has unsaved changes" over a drawing nobody had
   * edited. It was invisible until tabs put a dirty dot on screen, which is how
   * it was finally found.
   *
   * ⚠ **The test is what `serialize` writes**, not intuition: anything that
   * cannot change the file cannot change `modified`. That rule is checked by
   * `dirtyMeansSaved.test.ts` rather than left to each caller to remember.
   */
  private repaint(): void {
    this.listeners.forEach((l) => l());
  }

  /** Has the drawing changed since the last save? */
  get modified(): boolean {
    return this.dirty;
  }

  /**
   * Filleted solids OPEN rebuilt (`rebuildOldFillets`) that no save has written
   * yet — the reason a drawing nobody has edited is `modified`.
   *
   * ⚠⚠ **Modified ON PURPOSE** (the cost was accepted, 2026-10-03). The rule
   * `dirtyMeansSaved.test.ts` keeps is *"a change to the bytes a save would
   * write"*, and this is one: the file holds the misplaced bodies and memory
   * holds the rebuilt ones. Left clean, the repair would be redone on every
   * OPEN and written by none, and the file would go on carrying the defect to
   * every reader that is not this build. Kept so the save prompts can SAY why
   * (`unsavedBecause`), since "unsaved changes" on a drawing just opened reads
   * as a defect. Cleared by `markSaved`, which is when the file catches up.
   */
  get rebuiltOnOpen(): number {
    const r = this.rebuiltUnsaved;
    return r.fillets + r.profileSolids + r.revolves;
  }

  /**
   * The same, by what was rebuilt — each repair has its own sentence at the
   * save questions (`unsavedBecause`). ⚠ ONE mechanism for every repair OPEN
   * makes, not one per repair: a second flag would be a second thing
   * `markSaved` had to remember to clear.
   */
  get rebuiltOnOpenByKind(): Readonly<RebuiltOnOpen> {
    return this.rebuiltUnsaved;
  }

  /**
   * OPEN rebuilt solids an earlier build saved wrongly: modified, and says why.
   * `profileSolids` are fix/066-tilted-followups' (`profileSolidRepair.ts`).
   */
  noteRebuiltOnOpen(fillets: number, profileSolids = 0, revolves = 0): void {
    const pos = (n: number) => (n > 0 ? n : 0);
    const next = { fillets: pos(fillets), profileSolids: pos(profileSolids), revolves: pos(revolves) };
    if (!(next.fillets + next.profileSolids + next.revolves > 0)) return;
    this.rebuiltUnsaved = next;
    this.notify();
  }

  /** Changes seen so far — see `edits`. Only ever compared, never shown. */
  get editCount(): number {
    return this.edits;
  }

  /**
   * ⚠⚠ **It REPAINTS, because clearing the flag is a visible change.** Nothing
   * displayed `modified` until multi-document put a dirty dot on a tab, so a
   * silent `markSaved` had never cost anything — and then a freshly opened
   * drawing kept its dot, which blocked that tab's own close button. The flag
   * moved and no view was told.
   */
  markSaved(): void {
    this.rebuiltUnsaved = { fillets: 0, profileSolids: 0, revolves: 0 };
    if (!this.dirty) return;
    this.dirty = false;
    this.repaint();
  }

  // --- entities -----------------------------------------------------------

  get count(): number {
    return this.current.count;
  }

  /**
   * How many objects the whole DRAWING holds, across model space and every sheet.
   *
   * ⚠ **`count` is the ACTIVE space's, and that is right for everything that asks
   * during drafting** — a selection, a status readout, a command reporting what it
   * just did all mean "here". It is wrong for anything describing the DOCUMENT,
   * and OPEN was doing exactly that: a drawing saved while a sheet was current
   * reopened saying *"1 object(s)"* of a three-object drawing, because the sheet
   * it restored held one. The number was only ever right by accident, when the
   * space being counted happened to be the model.
   */
  get totalCount(): number {
    return this.spaces().reduce((n, space) => n + space.count, 0);
  }

  all(): IterableIterator<Entity> {
    return this.current.all();
  }

  /**
   * The edit space's entities in PAINT ORDER (`drawOrder.ts`).
   *
   * ⚠ The counterpart of `all()`, and the one anything deciding what covers what
   * must use — `all()` is storage order, which is not the drawing's order once
   * anything has been erased and restored.
   */
  ordered(): Entity[] {
    return this.current.ordered();
  }

  /**
   * Look up by id, WHEREVER IT LIVES.
   *
   * The edit space first, because that is the common case and a Map lookup is
   * the cheap path; then every other space. Ids are drawing-wide unique
   * (`nextId`), so "wherever it lives" cannot be ambiguous.
   *
   * The cross-space part is what lets a viewport in a layout resolve the model
   * geometry it shows, and an associativity recompute reach across the boundary
   * — a dimension on a sheet may measure something in the model.
   *
   * ⚠ **This was `current ?? model`, and §9's space activation broke it in a way
   * that was invisible until it was driven.** With a viewport activated the edit
   * space IS model space, so a SHEET entity — the viewport itself, most
   * obviously — was unreachable by id. `ModifyEntitiesCommand` asks `get` whether
   * an entity exists to decide between `replace` and `add`, so editing the active
   * viewport from the Layers panel ADDED a second copy of it into the model and
   * left the sheet's untouched. Same shape as the `replace` defect a few commits
   * ago, arriving through a different door: **when the edit space can differ from
   * where a thing lives, every "which space" shortcut is a bug waiting.**
   */
  get(id: EntityId): Entity | undefined {
    return this.current.get(id) ?? this.locate(id)?.entity;
  }

  /**
   * Fill in state an entity derives from tables this module owns, before it is
   * indexed.
   *
   * A block reference's bounds live in the definition table, which the headless
   * entity module cannot see — so without this an entity arrives with an empty
   * cache, gets indexed as a POINT at its insertion point, and is then
   * unselectable anywhere else and invisible to ZOOM EXTENTS. The recompute pass
   * only reaches DEPENDENTS of a change, and a newly added entity is the change
   * itself, so it needs its own initialisation here.
   */
  private derive(e: Entity): Entity {
    if (e.type === "blockref") {
      const bounds = blockRefBounds(e, (id) => this.blockTable.get(id), (part) => this.drawnBounds(part));
      return { ...e, cachedBounds: bounds ?? undefined };
    }
    if (e.type === "array") {
      // Same reason as a block reference: the recompute pass only reaches
      // DEPENDENTS of a change, and a newly added array is the change itself.
      return this.rederiveArray(e);
    }
    if (e.type === "dimension") {
      // ⚠ **Same reason again, and §8.11's leader is what exposed it.** A
      // dimension's drawn extents — its text, its arrows, its extension
      // overshoot — are cached by the associativity pass, which only reaches
      // DEPENDENTS of a change; a freshly placed one is the change itself, so
      // until something else moved it its bounds were only the measured POINTS.
      //
      // For every other dimension type that is nearly right, because the text
      // sits between the origins. A LEADER's note sits past the end of the
      // landing, entirely outside them — so ZOOM Extents cut it off and a
      // window selection drawn round the note missed it. Found by driving.
      const next = recomputeDimension(
        e,
        (target) => this.get(target),
        (d) => this.dimStyleFor(d),
        this.formatMeasurement,
        (id) => this.textStyle(id),
      );
      return next ?? e;
    }
    if (e.type === "hatch") {
      // Same reason as a block reference: the pass only reaches DEPENDENTS of a
      // change, and a newly added hatch is the change itself.
      return this.recomputeHatch(e);
    }
    if (e.type === "table") {
      // Same reason once more, and §8.12 names it: a row's DRAWN height is the
      // greater of what it was given and what its wrapped text needs, and what
      // the text needs depends on the table STYLE — which lives in a table only
      // this class can see. Without this an edited cell would be measured by the
      // renderer and by nothing else, so `entityBounds` and `hitTest` would go on
      // reporting the height before the text grew.
      return { ...e, drawnHeights: tableDrawnHeights(e, this.tableStyle(e.styleId), this.textStyleOf) };
    }
    return e;
  }

  /**
   * Re-run §7.6's pick-point search for a hatch that was made with one.
   *
   * The boundary of a pick-point hatch belongs to no single entity, so it cannot
   * be looked up — it has to be FOUND again, from whatever encloses the stored
   * click now. That is what makes such a hatch follow a room whose walls moved,
   * and it is why the click is stored rather than only the loops.
   *
   * A search that now finds nothing KEEPS the previous loops, which is the rule
   * `resolveLoops` already follows for a deleted boundary and for the same
   * reason: a hatch that silently vanishes destroys work, and the drafter can
   * still see it and erase it.
   */
  /**
   * A hatch's loops, re-derived — §7.6's associativity, for both halves of it.
   *
   * ONE function, called from `derive` (a hatch that has just been added or
   * edited) and from `propagate` (a hatch whose boundary moved). They were two
   * before the pick-point boundary existed and it did not matter; the moment a
   * hatch could be found rather than looked up, one of them knew how and the
   * other did not.
   */
  private recomputeHatch(e: Extract<Entity, { type: "hatch" }>): Entity {
    if (e.pickPoint) return this.rederivePickHatch(e);
    if (!e.boundaryIds.length) return e;
    return { ...e, loops: resolveLoops(e.boundaryIds, (id) => this.get(id), e.loops) };
  }

  private rederivePickHatch(e: Extract<Entity, { type: "hatch" }>): Entity {
    const found = this.hatchRegionAt(e.pickPoint!, e.id);
    // ⚠ Through `hatchLoops`, because §7.6a's "a mask has no islands" is a rule
    // about what a hatch HOLDS, not about how one is created. This pass ran the
    // region search again and handed the islands back, so a mask stayed right
    // only until something near it moved.
    return "loops" in found ? { ...e, loops: [...hatchLoops(found.loops, e.mask)] } : e;
  }

  /**
   * §7.6's pick-point search as a HATCH reads it: the region's loops AND every
   * face nested inside its islands, at any depth — outer first, as ever.
   *
   * ⛔⛔ **ONE function for both hatch consumers** — HATCH creating one and
   * `rederivePickHatch` re-finding one — for the reason `regionAt` gives: two
   * copies of one question are how one learns the answer and the other does not.
   * Until 2026-09-23 both read `regionAt`'s region alone, so a `Normal` hatch
   * picked in a room left an island's island blank (D3 of the 0.6.4 drive).
   *
   * ⚠ Which of these loops a hatch FILLS is not decided here. Its island style
   * does that by nesting depth, in `islandLoops` — the rule that was already
   * right for a hatch whose boundaries were SELECTED.
   */
  hatchRegionAt(pick: Point, excludeId?: EntityId): PickBoundary {
    const found = this.regionAt(pick, excludeId);
    if (!("loops" in found)) return found;
    return { loops: [...found.loops, ...found.nested], nested: [] };
  }

  /**
   * §7.6's pick-point search, run against whatever the drawing shows now.
   *
   * ONE function for both of its consumers — a pick-point HATCH and §16.11's
   * region PRESSPULL — because "which visible edges enclose this click" is a
   * fact about the drawing and not about what is asking. That is not a
   * generalisation made on principle: a second copy of exactly this is the
   * defect the hatch's own `derive`/`propagate` pair had, where one of the two
   * learned about pick points and the other did not.
   *
   * The caller excludes ITSELF. For a hatch that is belt and braces — a hatch
   * has no stroked path, so it contributes no edges either way — but for a
   * region solid it is load-bearing: its plan outline lies exactly on the walls
   * it was found from, and one that has since been MOVED would otherwise bring
   * its own outline back into the search as a wall that is not there.
   */
  regionAt(pick: Point, excludeId?: EntityId): ReturnType<typeof boundaryAtPoint> {
    const edges = boundaryEdges(
      [...this.current.all()].filter((x) => x.id !== excludeId && this.visible(x)),
      undefined,
      this.hatchConstructionValue,
    );
    return boundaryAtPoint(edges, pick, this.gapToleranceValue);
  }

  /**
   * What a thing found by pick point has to WATCH — §7.6's hatch and §16.11's
   * region solid alike.
   *
   * The dependency of a pick-point boundary is an AREA rather than a list of
   * objects, because its boundary belongs to no single entity and anything
   * overlapping the area can change what the search finds. Over-broad on
   * purpose: recomputing when it need not have costs nothing, and missing a
   * trigger leaves a fill, or a storey of massing, standing against a wall that
   * has gone.
   *
   * Here rather than in either command, because both need the same answer and a
   * second copy of it would go stale the day one of them learned something.
   *
   * **Excluding hatches cannot change an answer** and is here to avoid needless
   * work: a hatch has no stroked path, so one changing can never change a
   * search. It was checked for more than that — whether it prevents a
   * solid → hatch → solid cycle — and it does not, because these lists are
   * computed once at creation and neither order of making the two closes a loop.
   */
  regionSources(loops: readonly { x: number; y: number }[][]): EntityId[] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const l of loops) {
      for (const p of l) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    return this.queryVisible({ minX, minY, maxX, maxY })
      .filter((e) => e.type !== "hatch")
      .map((e) => e.id);
  }

  /**
   * HPGAPTOL (spec.md §7.6) — how far apart boundary lines may be and still
   * close a loop.
   *
   * Drawing state rather than a preference, by the same argument ANNOALLVISIBLE
   * follows: it changes what a hatch RESOLVES to, and therefore what a sheet
   * plots as. Zero is the default and means the lines must actually meet, which
   * is the only value that cannot silently hatch a region nobody drew.
   */
  private gapToleranceValue = 0;

  /**
   * HPXLINE (spec.md §5.9) — do construction lines bound a hatch?
   *
   * Drawing state rather than a preference, by exactly the argument HPGAPTOL
   * above follows: it changes what a hatch RESOLVES to, and therefore what a
   * sheet plots as.
   *
   * ⚠⚠ **Off by default, which is NOT the more correct answer.** §7.6's own rule
   * is that everything visible contributes, and other CAD programs do treat an
   * xline as a boundary. It is off because construction lines are SCAFFOLDING,
   * and switching it on under a drafter mid-drawing would silently cut every
   * hatched region at every stray xline. Ruled 2026-09-17, on the
   * ground that this changes what EXISTING drawings do.
   *
   * ⚠ The same effect without the setting is what drafters already do: keep
   * construction lines on their own layer and freeze it. `regionAt` filters by
   * `visible`, so a frozen layer's xlines are gone either way.
   */
  private hatchConstructionValue = false;

  get hatchConstruction(): boolean {
    return this.hatchConstructionValue;
  }

  set hatchConstruction(v: boolean) {
    if (v === this.hatchConstructionValue) return;
    this.hatchConstructionValue = v;
    this.notify();
  }

  get gapTolerance(): number {
    return this.gapToleranceValue;
  }

  set gapTolerance(v: number) {
    if (!Number.isFinite(v) || v < 0 || v === this.gapToleranceValue) return;
    this.gapToleranceValue = v;
    this.notify();
  }

  add(e: Entity): void {
    const derived = this.derive(e);
    this.current.put(derived);
    this.registerDependencies(derived);
    this.propagate([derived.id]);
    this.notify();
  }

  /**
   * Put entities into a NAMED space rather than the active one (§9).
   *
   * ⚠⚠ **Restoring needs this and `addMany` cannot give it.** `addMany` writes to
   * whatever space is on screen, so a title block erased from a sheet and restored
   * while the model was current came back in the middle of the building. A restore
   * knows where each entity came from — the version log records it — and this is the
   * only way to honour that.
   *
   * ⚠ **Falls back to the ACTIVE space when the id names no layout**, rather than
   * silently dropping the geometry. A sheet can be deleted after the step that drew
   * on it was recorded, and losing the entities would be worse than putting them
   * somewhere the drafter can see and move.
   */
  addManyTo(spaceId: SpaceId, es: readonly Entity[]): void {
    const target =
      spaceId === MODEL_SPACE ? this.model : (this.layoutsById.get(spaceId)?.space ?? this.current);
    this.markCreated(es.filter((e) => this.get(e.id) === undefined).map((e) => e.id));
    // ⚠ Both passes, for the reason on `addMany`: a dimension derived before the
    // geometry it measures has arrived loses its refs permanently.
    for (const raw of es) target.put(raw);
    for (const raw of es) {
      const e = this.derive(raw);
      target.put(e);
      this.registerDependencies(e);
    }
    if (es.length) {
      this.propagate(es.map((e) => e.id));
      this.notify();
    }
  }

  /**
   * Erase by id WHEREVER the entity lives, not only in the active space.
   *
   * ⚠ `remove` deliberately looks in the current space and the model only — an
   * ERASE takes ids from a selection in the space the drafter is looking at, and
   * widening it would let a command erase something it never selected. A RESTORE is
   * the other case: it holds ids from the log and must reach the sheet they are on.
   */
  removeAnywhere(ids: readonly EntityId[]): void {
    let changed = false;
    let modelChanged = false;
    for (const id of ids) {
      const found = this.locate(id);
      if (!found) continue;
      if (found.entity.type === "solid" || found.entity.type === "surface") modelChanged = true;
      found.space.remove([id]);
      this.deps.remove(id);
      changed = true;
    }
    if (changed) {
      this.propagate(ids, modelChanged);
      this.notify();
    }
  }

  /**
   * ⚠⚠⚠ **TWO PASSES, AND ONE PASS SILENTLY DE-ASSOCIATED DIMENSIONS ON OPEN.**
   *
   * `derive()` recomputes a dimension, and `recomputeDimension` detaches a ref
   * it cannot resolve — *"the measured geometry is gone: detach this end and
   * keep the last point"*. That is right for an ERASE and wrong for a batch,
   * where the geometry is not gone, it is **later in the array**. The function
   * cannot tell the two apart; the caller can.
   *
   * ⚠⚠ **It was reachable through a normal command and a save.** The writer
   * stores entities in PAINT ORDER on purpose — `amdr.ts` says the array *is*
   * the arrival half of the draw order — and paint order has nothing to do with
   * dependency order. `SENDTOBACK` on a dimension puts it first, so:
   *
   *     SENDTOBACK the dimension -> save -> open
   *       -> ref1 and ref2 are undefined, the graph has no edge,
   *          and moving the wall leaves the dimension behind, forever, silently.
   *
   * Measured through `serialize`/`deserialize`: with the line first the
   * dimension follows a move (10 -> 350); with the dimension first it does not
   * (10 -> 10) and its refs are gone.
   *
   * So: **everything into the space FIRST, then derive.** By the time a
   * dimension is recomputed, every entity in the batch can be found. This is
   * what makes a batch add order-INDEPENDENT, which is the invariant
   * `deps/determinism.test.ts` guards.
   *
   * ⚠ Single `add()` is deliberately NOT changed: one entity arriving alone
   * whose referent is absent really is a missing referent, and detaching is the
   * right answer there.
   */
  addMany(es: readonly Entity[]): void {
    if (es.length === 0) return;
    const existingIds = new Set<EntityId>();
    const createdIds: EntityId[] = [];
    for (let i = 0; i < es.length; i++) {
      const id = es[i]!.id;
      if (this.current.has(id)) existingIds.add(id);
      else createdIds.push(id);
    }
    this.markCreated(createdIds);
    for (let i = 0; i < es.length; i++) this.current.putUnindexed(es[i]!);
    const derived: Entity[] = new Array(es.length);
    for (let i = 0; i < es.length; i++) {
      const e = this.derive(es[i]!);
      this.current.putUnindexed(e);
      derived[i] = e;
      this.registerDependencies(e);
    }
    this.current.indexBatch(derived, existingIds);
    this.propagate(es.map((e) => e.id));
    this.notify();
  }

  private lastCreatedIds: EntityId[] = [];

  /**
   * What §3.4's **Last** selects: the most recently created objects.
   *
   * A LIST rather than a single id, because one command routinely makes several
   * — EXTRUDE over a window of profiles, an ARRAY, a FLATSHOT's linework — and a
   * drafter who types `L` after one of those means the thing they just made, not
   * whichever of its pieces happened to be put last.
   *
   * Recorded on the way IN rather than reconstructed afterwards, because the
   * drawing is an id-keyed map with no insertion order to ask about. Consumed
   * sources are filtered at the point of use, not here: what was created is a
   * fact, and whether it is reachable is `selectable`'s business.
   */
  get lastCreated(): EntityId[] {
    return this.lastCreatedIds.filter((id) => this.get(id) !== undefined);
  }

  /**
   * Record what a commit created.
   *
   * Called by the COMMAND layer with the whole batch, not by `add` per entity:
   * a modify commits its `after` set one at a time through the same door, so a
   * per-call hook would leave Last meaning whichever piece happened to be
   * written last rather than the thing the drafter just made.
   *
   * "Created" means "was not in the drawing a moment ago" — `put` is used for
   * adding and replacing alike, and without that distinction MOVE would make
   * Last mean the object that was moved.
   */
  markCreated(ids: readonly EntityId[]): void {
    if (ids.length) this.lastCreatedIds = [...ids];
  }

  /** Replace an entity's geometry. The index MUST be updated with it. */
  replace(raw: Entity): void {
    const e = this.derive(raw);
    // Replace it WHEREVER IT LIVES: an associativity recompute triggered from a
    // layout may reach an entity in model space.
    //
    // ⚠ Searched rather than guessed at. This was `current.has(id) ? current :
    // model`, which is the same answer in every case but one — and §9's space
    // activation is that case. With a viewport activated `current` IS model
    // space, so re-aiming or turning off the window a drafter is editing
    // through would have MOVED it out of the sheet and into the model, where it
    // would then draw a window inside the window it was showing. Found by a
    // test, and it would have been near-impossible to attribute on screen.
    const space = this.locate(e.id)?.space ?? this.model;
    space.put(e);
    this.registerDependencies(e);
    this.propagate([e.id]);
    this.notify();
  }

  /** Replace a batch of entities atomically and propagate dependencies once. */
  replaceMany(es: readonly Entity[]): void {
    if (es.length === 0) return;
    const ids: EntityId[] = [];
    for (const raw of es) {
      const e = this.derive(raw);
      const space = this.locate(e.id)?.space ?? this.model;
      space.put(e);
      this.registerDependencies(e);
      ids.push(e.id);
    }
    this.propagate(ids);
    this.notify();
  }

  remove(ids: readonly EntityId[]): void {
    let changed = false;
    let modelChanged = false;
    for (const id of ids) {
      const existing = this.get(id);
      if (!this.current.remove([id]) && !this.model.remove([id])) continue;
      if (existing && (existing.type === "solid" || existing.type === "surface")) {
        modelChanged = true;
      }
      this.deps.remove(id);
      changed = true;
    }
    if (changed) {
      // Dimensions that measured the erased geometry detach and keep their last
      // value, rather than vanishing with it.
      this.propagate(ids, modelChanged);
      this.notify();
    }
  }

  // --- associativity (plan.md §3.10) --------------------------------------

  /**
   * Graph node id for a block definition.
   *
   * Definitions are not entities, so they need their own namespace in the shared
   * graph — without the prefix a definition and an entity with the same id would
   * be one node, and editing either would invalidate the other.
   */
  private static blockNode(id: BlockDefinitionId): string {
    return `block:${id}`;
  }

  /** Declare what an entity reads, so a change to that geometry reaches it. */
  private registerDependencies(e: Entity): void {
    if (e.type === "dimension") this.deps.setDependencies(e.id, dimensionSources(e));
    else if (e.type === "hatch") this.deps.setDependencies(e.id, e.boundaryIds);
    else if (e.type === "blockref")
      this.deps.setDependencies(e.id, [Drawing.blockNode(e.definitionId)]);
    // An array depends on its sources, and a PATH array on its path as well —
    // two edges from one node, exactly as a sweep declares. §6.10's "editing a
    // parameter regenerates immediately" and "a source edit lets the user modify
    // the base geometry and have every instance follow" are both this one line.
    else if (e.type === "array")
      this.deps.setDependencies(
        e.id,
        e.params.kind === "path" ? [...e.sourceIds, e.params.pathId] : [...e.sourceIds],
      );
    // An extrusion depends on its profile exactly as a dimension depends on the
    // geometry it measures (spec.md §16.11, plan.md §3.10). Not a fourth
    // observer mechanism — the same graph, the same pass.
    else if (e.type === "solid" && e.primitive.kind === "sweep")
      // TWO edges from one node, which is where the graph's generality starts
      // paying: editing either the profile or the path reaches the solid through
      // the same pass, with no second mechanism.
      this.deps.setDependencies(e.id, [e.primitive.profileId, e.primitive.pathId]);
    else if (e.type === "solid" && e.primitive.kind === "boolean")
      // A boolean depends on its operands exactly as an extrusion depends on its
      // profile — the fourth kind of geometry to use the graph, and still no new
      // mechanism. Editing an operand through source edit regenerates the result
      // (§16.12), and this line is the whole of what makes that true.
      this.deps.setDependencies(e.id, e.primitive.operandIds);
    else if (e.type === "solid" && e.primitive.kind === "loft")
      // As MANY edges as it has sections, and this line is the whole of what a
      // loft needed from the graph — which is the argument for having built one
      // general graph rather than a per-feature observer for each of dimensions,
      // hatches and solids.
      this.deps.setDependencies(e.id, e.primitive.sections.map((s) => s.id));
    // §16.11's region extrusion depends on a REGION rather than on an object,
    // exactly as §7.6's pick-point hatch does and for the same reason: its
    // boundary belongs to no single entity, so anything overlapping the area it
    // covers can change what the search finds.
    else if (e.type === "solid" && e.primitive.kind === "extrusion" && e.primitive.region)
      this.deps.setDependencies(e.id, [...e.primitive.region.sourceIds]);
    else if (
      e.type === "solid" &&
      (e.primitive.kind === "extrusion" || e.primitive.kind === "revolution")
    )
      this.deps.setDependencies(e.id, [e.primitive.profileId]);
    // ⚠⚠ A FILLET depends on its source exactly as a boolean on its operands —
    // the source is consumed, not erased, "so the fillet can be regenerated from
    // it", and until 2026-10-20 nothing here said so: SOURCE opened the box for
    // editing and the rounded body never heard about the edit (spec §16.13a).
    // ⚠ A CHAMFER too, since 2026-10-20 (decided: §16.13b). Its edges are the
    // kernel's NAMES for the source's edges (`s2|top`), and a source edit that
    // adds or removes a side renumbers them — so the edge is here, and what
    // stops a regenerate moving the bevel to another edge is the record of the
    // source's faces it reads (`chamferAgain`), not the graph.
    else if (e.type === "solid" && (e.primitive.kind === "fillet" || e.primitive.kind === "chamfer"))
      this.deps.setDependencies(e.id, [e.primitive.sourceId]);
    else this.deps.clearDependencies(e.id);
  }

  /**
   * The ENTITY ids this entity reads, per §3.10's graph.
   *
   * Public so §7.8's WBLOCK can take the closure of a selection over the SAME
   * edges everything else follows. It could have walked the entity types itself
   * — an array's sources, a solid's operands — and that would be a second answer
   * to "what does this read", which is exactly what the graph exists to prevent.
   *
   * Block definitions are filtered out because they are not entities; a caller
   * that wants them asks `blockDependenciesOf`. The `block:` prefix is private
   * knowledge and stays here.
   */
  entityDependenciesOf(id: EntityId): EntityId[] {
    return this.deps.dependenciesOf(id).filter((n) => !n.startsWith("block:"));
  }

  /** The block definitions this entity reads — the other half of the above. */
  blockDependenciesOf(id: EntityId): BlockDefinitionId[] {
    return this.deps
      .dependenciesOf(id)
      .filter((n) => n.startsWith("block:"))
      .map((n) => n.slice("block:".length));
  }

  /**
   * Recompute everything derived from the changed ids.
   *
   * Runs INSIDE the mutation rather than being scheduled, so a command that
   * changes geometry sees the dimensions already updated — and so undo needs no
   * bookkeeping of its own: restoring the geometry re-runs this pass and
   * re-derives the annotation from it.
   *
   * Writes go straight to the map and the index rather than back through
   * `replace()`, because `replace()` would propagate again and each dimension
   * would re-enter the pass it is already in.
   */
  private refreshingAssocViews = false;

  private propagate(changed: readonly EntityId[], forceModelChanged = false): void {
    const { order, cycle } = this.deps.invalidate(changed);
    if (cycle.length) {
      // A cycle means annotation measuring annotation. The pass still terminates;
      // saying so beats leaving a drawing that silently stops updating.
      console.warn(t("drawing.refuse.cycle", { ids: cycle.join(", ") }));
    }
    let modelChanged =
      forceModelChanged ||
      changed.some((id) => {
        if (id.startsWith("block:")) return false;
        const cur = this.get(id);
        return cur?.type === "solid" || cur?.type === "surface";
      });
    /**
     * §17.8a — a `pick` node read one of the changed entities.
     *
     * ⚠⚠ **Collected here and run ONCE after the loop, not per node.** A graph
     * is evaluated whole (`evaluateGraph` has no partial mode and §17.2's note
     * says why), so regenerating inside the loop would re-evaluate the entire
     * graph once per picking node and throw away every result but the last.
     */
    let graphReadsChanged = false;
    for (const id of order) {
      if (id.startsWith("node:")) {
        graphReadsChanged = true;
        continue;
      }
      const found = this.locate(id);
      if (!found) continue;
      const { space, entity: e } = found;

      if (e.type === "blockref") {
        // Refresh the cached world bounds the R-tree reads. A reference whose
        // definition changed draws differently, and a stale box makes it select
        // where it used to be rather than where it is.
        const bounds = blockRefBounds(e, (defId) => this.blockTable.get(defId), (part) => this.drawnBounds(part));
        space.put({ ...e, cachedBounds: bounds ?? undefined });
        continue;
      }

      if (e.type === "array") {
        // §6.10's "editing a parameter regenerates immediately", and the same
        // pass that makes a dimension follow what it measures.
        space.put(this.rederiveArray(e));
        continue;
      }

      if (e.type === "hatch") {
        // "Moving or stretching a boundary entity recalculates and re-renders
        // the hatch" (spec.md §7.6) — the same pass, and the same graph, that
        // makes a dimension follow what it measures.
        //
        // Through the SAME function `derive` uses. This branch used to call
        // `resolveLoops` itself, which was a second implementation of "recompute
        // a hatch" — and the moment §7.6's pick-point boundary arrived, one of
        // them knew about it and the other did not, so a pick-point hatch
        // recomputed correctly when it was added and never again.
        space.put(this.recomputeHatch(e));
        continue;
      }

      if (e.type === "solid") {
        modelChanged = true;
        // Editing the profile regenerates the solid (spec.md §16.11). The cache
        // is re-derived in the solid's LOCAL frame, so a solid that has been
        // moved or turned since it was made stays where the user put it instead
        // of snapping back onto its profile.
        //
        // ⚠⚠ A source's coordinates are read in the SOLID's frame
        // (`intoSolidFrame`), not as its plan: a solid on a tilted profile's
        // plane has `at` in the world and the profile's points in that plane.
        // An upright solid reads them as they are, exactly as before.
        // Sweeps, lofts, extrusions and revolutions: the one shared reading
        // (`rederivedFromSources`), which OPEN's repair uses too.
        // ⚠ A FILLET too: rounded again from its source, through the kernel —
        // which is synchronous, unlike a boolean's — at its own radius. And a
        // CHAMFER, bevelled again while its source keeps the same faces.
        if (
          e.primitive.kind === "sweep" ||
          e.primitive.kind === "loft" ||
          e.primitive.kind === "fillet" ||
          e.primitive.kind === "chamfer"
        ) {
          const next = rederivedFromSources(e, (id) => this.get(id));
          if (next) space.put(next);
          continue;
        }
        if (e.primitive.kind === "boolean") {
          // **A boolean re-evaluates through a kernel that had to be LOADED**, and
          // this pass cannot await anything: it runs inside the mutation, which is
          // what lets undo restore geometry and have everything derived re-derive
          // itself with no bookkeeping (plan.md §3.10). So the kernel is asked
          // synchronously and, when it is not resident, the cached mesh stays —
          // the same rule an extrusion follows when its profile has gone.
          //
          // In practice it is always resident by now: the command that makes a
          // boolean awaits the load before it evaluates anything, so a drawing
          // containing one has already paid for it. A file LOADED with booleans
          // in it draws from its cache until the first command needs the kernel,
          // which is why the mesh is cached in the file at all.
          const operands = e.primitive.operandIds.map((id) => this.get(id));
          if (operands.some((o) => !o || o.type !== "solid")) continue;
          const origin = { x: e.at.x, y: e.at.y, z: e.elevation ?? 0 };
          const faces = operands.map((o) => {
            const s = o as SolidEntity;
            return solidFacesOf(s);
          });
          // A SLICE takes a plane where the other three take operands, which is
          // the one place the two have to be told apart. Its plane is stored in
          // this solid's own frame, so a body moved since it was cut re-cuts
          // along the same plane rather than one left behind in world space.
          const outcome =
            e.primitive.op === "slice"
              ? e.primitive.plane
                ? evaluateSlice(faces[0], origin, e.primitive.plane)
                : { kind: "refused" as const, reason: "no cutting plane" }
              : evaluateBoolean(e.primitive.op, faces, origin, e.primitive.targets);
          // Anything but a solid — a refusal, an empty result, a no-op — leaves
          // the last good mesh alone. An edit that makes a boolean impossible
          // should not silently delete the body it produced; the drafter finds
          // out by running the command again, where there is a prompt to say it in.
          if (outcome.kind !== "solid") continue;
          space.put({
            ...e,
            primitive: { ...e.primitive, mesh: outcome.mesh, plan: outcome.plan },
          });
          continue;
        }
        if (e.primitive.kind === "extrusion" && e.primitive.region) {
          // §16.11's bounded area, re-FOUND rather than looked up (spec.md §7.6).
          // This is what makes a massed room follow the wall that moved, and it
          // is the only associativity available to a body whose boundary is not
          // an object.
          const found = this.regionAt(regionPick(e.at, e.rotation, e.primitive.region), e.id);
          // A search that now finds nothing keeps the last good body, which is
          // the rule every operation solid in §16.11 follows when its inputs stop
          // working — and here it is also what a solid MOVED off its plan wants:
          // it stops following, rather than snapping back to the room.
          if (!("loops" in found)) continue;
          space.put({
            ...e,
            primitive: {
              ...e.primitive,
              loop: toLocal(e.at, e.rotation, closeLoop(found.loops[0])),
            },
          });
          continue;
        }
        if (e.primitive.kind !== "extrusion" && e.primitive.kind !== "revolution") continue;
        const next = rederivedFromSources(e, (id) => this.get(id));
        if (next) space.put(next);
        continue;
      }

      if (e.type !== "dimension") continue;
      const next = recomputeDimension(
        e,
        (target) => this.get(target),
        (d) => this.dimStyleFor(d),
        this.formatMeasurement,
        (id) => this.textStyle(id),
      );
      if (!next) continue;
      space.put(next);
      this.deps.setDependencies(next.id, dimensionSources(next));
    }
    if (graphReadsChanged) this.regenerateGraph();
    if (
      modelChanged &&
      isAutoUpdateAssocViewsEnabled() &&
      !this.refreshingAssocViews &&
      this.blockTable.all().some((b) => b.assocView !== undefined)
    ) {
      this.refreshingAssocViews = true;
      try {
        refreshAssocViews(this);
      } finally {
        this.refreshingAssocViews = false;
      }
    }
  }

  /**
   * Re-run the graph because something it READS changed (spec.md §17.8a).
   *
   * ⚠⚠ **This is what makes the graph's output DERIVED rather than only
   * recorded, and it is why undo needs no bookkeeping.** Undoing a MOVE puts the
   * line back, which propagates, which arrives here — so the geometry that
   * depended on the line follows it in both directions with nothing storing the
   * fact. That is §3.10's own bargain, applied one level up: a dimension follows
   * what it measures the same way, and neither records the result.
   *
   * ⚠⚠ **A REFUSAL leaves the existing geometry exactly where it is.** That is
   * the extrusion and boolean rule directly above — *"the cached mesh stays"* —
   * and it matters most for the common case, which is erasing a picked object:
   * the alternative is that erasing one line silently empties everything the
   * graph drew, with no drafter-facing message available from inside a mutation.
   * The refusal is reported properly at the next graph edit, where there IS
   * somebody to tell. Undoing the erase brings it all back.
   *
   * ⚠⚠ **Writes go straight to the SPACE, never through `remove`/`addMany`, and
   * that IS the re-entrancy guard** — those call `propagate`, which would
   * re-enter the pass this is called from. It is the same rule the branches
   * above follow with `space.put`.
   *
   * ⚠ **A `regeneratingGraph` flag stood here as a second guard and has been
   * removed.** A mutant deleting it killed nothing, and reading the path showed
   * why: everything this touches — `nextId`, `get`, `derive`, `EntitySpace` —
   * is non-mutating, so the flag could not be reached. A second mechanism whose
   * comment implies it is load-bearing is worse than none, because the next
   * person to route this through `addMany` would believe they were covered.
   */
  private regenerateGraph(): void {
    // ⚠ A system's bound inputs from its RECORD, as `graphEdit` writes them —
    // `drivenGraph`. The stored graph already carries them after any edit; a
    // file whose graph and record disagree is drawn at the record's values.
    const result = evaluateGraph(drivenGraph(this.graph, this.systemValue), {
      nextId: () => this.nextId(),
      layerId: this.activeLayer,
      lookup: (id) => this.get(id),
    });
    if (result.refusal) {
      console.warn(t(result.refusal.key, result.refusal.params));
      return;
    }
    // ⚠ MODEL space on both halves. `generatedEntities` reads the model, so a
    // regeneration that looked anywhere else would leave the old geometry behind
    // and add a second copy beside it.
    for (const e of [...this.model.all()]) {
      if (e.generatedBy?.startsWith("node:")) this.model.remove([e.id]);
    }
    for (const e of result.entities) this.model.put(this.derive(e));
  }

  /**
   * Recompute every dimension — after a style edit, a units change, or a load,
   * where the trigger is not a geometry change and so has no id to propagate from.
   */
  recomputeAllDimensions(): void {
    let changed = false;
    for (const space of this.spaces()) {
      for (const e of [...space.all()]) {
        if (e.type !== "dimension") continue;
        const next = recomputeDimension(
          e,
          (target) => this.get(target),
          (d) => this.dimStyleFor(d),
          this.formatMeasurement,
          (id) => this.textStyle(id),
        );
        if (!next) continue;
        space.put(next);
        this.deps.setDependencies(next.id, dimensionSources(next));
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  /**
   * Re-evaluate §8.2's FIELDS across every space — what OPEN and `UPDATEFIELD` do.
   *
   * ⚠⚠ **`automaticOnly` IS THE TRIGGER RULE, and it is the whole reason this
   * takes a flag rather than always doing everything.** On OPEN it is true, so
   * the filename and sheet fields catch up and **DATE deliberately does not**
   * (`AUTOMATIC_KINDS` carries the argument). On `UPDATEFIELD` it is false and
   * every kind is re-read, because the drafter asked.
   *
   * ⛔ **NOTHING ELSE MAY CALL THIS.** Not save, not plot, not package — *a
   * field that changes between the drafter checking a sheet and the plotter
   * printing it makes those two drawings differ by design.* A `PACKAGE` hook
   * would be the same defect with the evidence archived.
   *
   * ⚠ The clock is a parameter for `textFields.ts`'s reason: a function that
   * reads the wall clock cannot be tested for what it renders on a Tuesday.
   * Everything else it needs — the file path, the sheet names and their order —
   * the drawing already holds, and taking them from anywhere else would let a
   * field disagree with the title bar.
   *
   * @returns whether any field's text actually changed.
   */
  refreshAllFields(now: Date, automaticOnly: boolean): boolean {
    const { after } = this.fieldRefreshes(now, automaticOnly);
    // ⚠ `locate` rather than `current`: a refreshed field may sit on any sheet,
    // and putting it into the active space would MOVE it out of its own layout.
    for (const e of after) this.locate(e.id)?.space.put(e);
    if (after.length) this.notify();
    return after.length > 0;
  }

  /**
   * The same computation, WITHOUT applying it — what `UPDATEFIELD` needs.
   *
   * ⚠⚠ **`refreshAllFields` writes straight into the spaces and is therefore
   * NOT undoable, which is right for OPEN and wrong for a command.** Opening a
   * drawing has no history to pollute; a drafter who runs `UPDATEFIELD` on a
   * live drawing and dislikes the result must be able to press Ctrl-Z. So the
   * command takes these pairs through `ctx.modify` instead, and the two callers
   * share the rule rather than each deciding which fields move.
   */
  /**
   * What a field on the CURRENT space resolves against — what `FIELD` needs to
   * evaluate the value it is about to place.
   *
   * ⚠⚠ **The same rule `fieldRefreshes` uses, not a second copy of it.** Two
   * places deriving "which sheet is this on" will eventually disagree, and the
   * disagreement would show as a field that reads one thing when placed and
   * another when refreshed — *the hardest kind to notice, because both values
   * are plausible and nothing is ever wrong at the moment you look.*
   */
  currentFieldContext(now: Date): FieldContext {
    const layouts = [...this.layoutsById.values()];
    const i = this.activeSpaceId === MODEL_SPACE ? 0 : this.layoutIndex(this.activeSpaceId) + 1;
    return this.fieldContextAt(now, i === 0 ? null : (layouts[i - 1] ?? null), i);
  }

  /**
   * ⚠ `index` is the position in `spaces()` — model space is 0 — so the SHEET
   * NUMBER is that index unchanged, 1-based over layouts. The off-by-one is
   * absorbed here, in the one place that knows the ordering, rather than at
   * each call site.
   */
  private fieldContextAt(now: Date, layout: Layout | null, index: number): FieldContext {
    return {
      now,
      filePath: this.filePath,
      sheetName: layout ? layout.name : null,
      sheetNumber: layout ? index : null,
    };
  }

  fieldRefreshes(now: Date, automaticOnly: boolean): { before: Entity[]; after: Entity[] } {
    const only = automaticOnly ? AUTOMATIC_KINDS : undefined;
    const layouts = [...this.layoutsById.values()];
    const before: Entity[] = [];
    const after: Entity[] = [];
    for (const [i, space] of this.spaces().entries()) {
      // `spaces()` is model first, then layouts in tab order — so index 0 is
      // model space, where a sheet field has no answer and must show UNRESOLVED
      // rather than borrow the first sheet's name.
      const ctx = this.fieldContextAt(now, i === 0 ? null : (layouts[i - 1] ?? null), i);
      for (const e of [...space.all()]) {
        if (e.type !== "text") continue;
        if (!e.fields?.length) continue;
        const next = refreshFields(e, ctx, only);
        // `refreshFields` returns the SAME OBJECT when nothing moved, so this
        // is an identity check rather than a comparison, and a drawing full of
        // dates opened with `automaticOnly` writes nothing at all.
        if (next === e) continue;
        before.push(e);
        after.push(next);
      }
    }
    return { before, after };
  }

  /** Every space in the drawing: model first, then each layout's. */
  private spaces(): EntitySpace[] {
    return [this.model, ...[...this.layoutsById.values()].map((l) => l.space)];
  }

  /**
   * Every space's top-level entities, each with the id of the space that holds
   * it: model first, then each sheet in tab order.
   *
   * ⚠⚠ **`all()` is the ACTIVE space, and a command that must act on the whole
   * drawing uses this.** Several did not (2026-09-23): renaming a layer or a style migrated only
   * the tab on screen and left every other space pointing at a name that no
   * longer existed; `XREF Detach` removed one space's references, could then not
   * delete the definition, and said it had detached it. Every fixture was built
   * with `new Drawing(…)`, whose active space is the model, so `all()` and the
   * whole drawing agreed and none of it showed.
   *
   * ⚠ The SPACE comes with the entities because a command that writes them back
   * has to put each where it was: `addMany` writes to whatever is on screen, and
   * that is how a sheet's geometry lands in the model.
   *
   * ⚠ Top level only. A block definition's contents are not in any space.
   */
  entitiesBySpace(): { space: SpaceId; entities: Entity[] }[] {
    return [
      { space: MODEL_SPACE, entities: [...this.model.all()] },
      ...[...this.layoutsById.values()].map((l) => ({ space: l.id as SpaceId, entities: [...l.space.all()] })),
    ];
  }

  /** Every top-level entity in the drawing, in every space — `entitiesBySpace`, flattened. */
  everyEntity(): Entity[] {
    return this.entitiesBySpace().flatMap((s) => s.entities);
  }

  /** Which space holds `id`, and the entity itself. */
  /**
   * Which space holds an entity — a layout id, `MODEL_SPACE`, or null if nothing does.
   *
   * ⚠ **The public half of `locate`, and it exists because a second copy of that walk
   * was about to be written in `applyIncoming`.** A peer's edit to an entity this
   * drawing already holds must leave it in the space it is in: an incoming delta says
   * where the command RAN on the sender, and no command in this application moves an
   * entity between spaces, so treating that as a destination would relocate geometry
   * nobody asked to move.
   */
  spaceOf(id: EntityId): SpaceId | null {
    if (this.model.get(id)) return MODEL_SPACE;
    for (const [layoutId, layout] of this.layoutsById) {
      if (layout.space.get(id)) return layoutId;
    }
    return null;
  }

  private locate(id: EntityId): { space: EntitySpace; entity: Entity } | null {
    for (const space of this.spaces()) {
      const entity = space.get(id);
      if (entity) return { space, entity };
    }
    return null;
  }

  // --- layouts and spaces (spec.md §9) ------------------------------------

  /** Which space is current: model, or a layout id. */
  get activeSpace(): SpaceId {
    return this.activeSpaceId;
  }

  layouts(): Layout[] {
    return [...this.layoutsById.values()];
  }

  layout(id: string): Layout | undefined {
    return this.layoutsById.get(id);
  }

  layoutByName(name: string): Layout | undefined {
    const target = name.trim().toLowerCase();
    return [...this.layoutsById.values()].find((l) => l.name.toLowerCase() === target);
  }

  /**
   * Add a sheet, or return the one that already has this name.
   *
   * ⚠⚠ **The id used to be `layout:${name}`, and that is the "name IS the id"
   * trap §7.1 pays for in layers — arrived at somewhere it is avoidable**, since
   * `Layout` has carried a separate `id` field all along. It cost nothing while
   * sheets could not be RENAMED. The moment they can, it costs this: rename
   * "Sheet 1" to "Cover", and `nextSheetName` hands back "Sheet 1" as free —
   * which it is, as a NAME — while the derived id `layout:Sheet 1` is still
   * Cover's. The `+` would then silently switch to Cover instead of adding a
   * sheet, which is the exact failure `nextSheetName`'s own comment was written
   * to prevent, coming back through the other door.
   *
   * ⚠ **The collision check is on the NAME now**, which is what it was always
   * trying to express. `id` is an internal handle, minted here and never derived
   * from anything a drafter can edit.
   *
   * @param id Only for the LOADER, which restores the id the file recorded.
   *   `activeSpace` is persisted as a layout id, so a reader that minted fresh
   *   ones would open every saved drawing in model space.
   */
  addLayout(name: string, paper: PaperSize, id?: string): Layout {
    const existing = this.layoutByName(name);
    if (existing) return existing;
    /**
     * ⚠⚠ **ADDING A SHEET USED TO BE ABLE TO DESTROY ONE.** `layoutSeq` counts
     * sheets minted in THIS session, and a loaded drawing's ids come from its
     * file — so after a reopen the counter is behind the ids in the drawing, and
     * `layout:${++layoutSeq}` hands back an id another sheet already holds.
     * `layoutsById.set` then overwrote it: the sheet, its paper size, its
     * viewports and everything drawn on it, gone with no message, outside undo.
     * Observed by driving — open a drawing with two sheets, add a third, and the
     * second is replaced by it.
     *
     * ⚠ **The guard is here rather than at the callers**, because `setLayouts`
     * had already written its own copy of exactly this rule ("an id already in
     * use belongs to a different sheet and stealing it would merge two") and a
     * second place to know it is how the two drift. A supplied id that is taken
     * is treated the same way: a damaged file gets a fresh sheet, not a merged
     * one.
     */
    const layout = new Layout(this.freeLayoutId(id), name, paper, (e) => this.drawnBounds(e));
    this.layoutsById.set(layout.id, layout);
    this.notify();
    return layout;
  }

  /**
   * `id` if nothing holds it, otherwise the next minted id that is free.
   *
   * ⚠ **Advances `layoutSeq` past what is already there rather than resetting
   * it**, so the counter self-heals on the first sheet added after a load and
   * every later one is minted straight into a free slot.
   */
  private freeLayoutId(id?: string): string {
    if (id && !this.layoutsById.has(id)) return id;
    let candidate = `layout:${++this.layoutSeq}`;
    while (this.layoutsById.has(candidate)) candidate = `layout:${++this.layoutSeq}`;
    return candidate;
  }

  /** Where this sheet sits in the tab order — what a delete has to remember. */
  layoutIndex(id: string): number {
    return [...this.layoutsById.keys()].indexOf(id);
  }

  /** Move an existing sheet to `toIndex` in tab order (clamped). */
  reorderLayout(id: string, toIndex: number): boolean {
    const entries = [...this.layoutsById.entries()];
    const fromIdx = entries.findIndex(([k]) => k === id);
    if (fromIdx < 0) return false;
    const clamped = Math.max(0, Math.min(entries.length - 1, Math.round(toIndex)));
    if (clamped === fromIdx) return false;
    const [item] = entries.splice(fromIdx, 1);
    entries.splice(clamped, 0, item!);
    this.layoutsById.clear();
    for (const [k, v] of entries) this.layoutsById.set(k, v);
    this.notify();
    return true;
  }

  /**
   * Put a DELETED sheet back, with its geometry — what undoing a delete does.
   *
   * The `Layout` instance itself, not a copy: it owns its `EntitySpace`, so
   * keeping the object is what makes every viewport, title block and annotation
   * on the sheet come back with it. Rebuilding one from a name and a paper size
   * would restore an empty page and call it an undo.
   *
   * ⚠ **`at` puts it back in its own PLACE in the tab strip**, and driving is
   * what asked for it: a `Map` keeps insertion order, so a plain re-insert always
   * lands the sheet last. Delete the first of three and undo, and the tabs come
   * back in a different order than they went — a small wrongness, and exactly the
   * kind that makes a drafter distrust undo on the operation where trusting it
   * matters most. Out of range or absent appends, which is what an undo of the
   * most recent delete usually means anyway.
   */
  restoreLayout(layout: Layout, at?: number): void {
    const rest = [...this.layoutsById.entries()];
    this.layoutsById.clear();
    const index = at !== undefined && at >= 0 && at <= rest.length ? at : rest.length;
    for (const [k, v] of rest.slice(0, index)) this.layoutsById.set(k, v);
    this.layoutsById.set(layout.id, layout);
    for (const [k, v] of rest.slice(index)) this.layoutsById.set(k, v);
    this.notify();
  }

  /** Rename a sheet. A LABEL — the id does not move, so nothing else has to. */
  /**
   * Rebuild the layout table from a restore's rows (§9, §18.3).
   *
   * ⚠⚠ **A surviving sheet keeps its `Layout` INSTANCE, and that is the whole
   * difficulty.** A `Layout` owns its `EntitySpace`, so rebuilding one from a name
   * and a paper size restores a BLANK PAGE and calls it a restore —
   * `layoutCommands.ts` says the same thing about undo, in its own words, and this
   * is that rule for the version log. So a row whose sheet still exists updates the
   * instance in place; only a row naming a sheet that is GONE constructs one.
   *
   * ⚠ **A reconstructed sheet is empty, and that is honest rather than lossy.** Its
   * geometry is entities, and entities are the ENTITY half of the same restore step —
   * they arrive through `addManyTo` with the space the log recorded. The table half
   * carries what a sheet IS; the entity half carries what is on it.
   *
   * ⚠ **Keyed by NAME**, which is §18.3's rule for every named table: two drafters
   * who both add a sheet called "Plan" have added one sheet. A layout's `id` is a
   * per-drawing handle and two drawings' handles mean nothing to each other.
   */
  setLayouts(
    rows: readonly {
      id?: string;
      name: string;
      paper: PaperSize;
      plotStyleTable?: string;
      /**
       * ⚠ How the sheet ISSUES — the named setup it points at, and its own
       * unnamed "Apply to Layout" answers (decided 2026-08-12). Both travel with
       * §18's layout row now; without them a restored drawing gets the page
       * setup LIBRARY back while every sheet still issues under whatever it
       * issued under locally, which looks restored and is not.
       */
      pageSetup?: string;
      settings?: PlotSettings;
    }[],
  ): void {
    const wanted = new Map(rows.map((r) => [r.name.trim().toLowerCase(), r]));
    for (const existing of [...this.layoutsById.values()]) {
      const key = existing.name.trim().toLowerCase();
      const row = wanted.get(key);
      if (!row) {
        this.deleteLayout(existing.id);
        continue;
      }
      // In place: the instance, and therefore the sheet's contents, survive.
      existing.paper = { ...row.paper };
      if (row.plotStyleTable === undefined) delete existing.plotStyleTable;
      else existing.plotStyleTable = row.plotStyleTable;
      // ⚠ ABSENT MEANS CLEARED, exactly as `plotStyleTable` above. A sheet
      // restored to a version where it issued under no setup must stop issuing
      // under one — leaving the local pointer in place would be a restore that
      // silently kept a choice the version did not contain.
      if (row.pageSetup === undefined) delete existing.pageSetup;
      else existing.pageSetup = row.pageSetup;
      if (row.settings === undefined) delete existing.settings;
      else existing.settings = { ...row.settings };
      wanted.delete(key);
    }
    for (const row of wanted.values()) {
      /**
       * ⚠ **The recorded id is reused when nothing else holds it.** Entity deltas
       * name the space they happened in by a layout id (§9), so a sheet restored
       * under a fresh `layout:N` leaves its own geometry unable to find it and comes
       * back as a blank page. Guarded, because an id already in use belongs to a
       * different sheet and stealing it would merge two.
       */
      const keep = row.id && !this.layoutsById.has(row.id) ? row.id : undefined;
      const made = this.addLayout(row.name, row.paper, keep);
      if (row.plotStyleTable !== undefined) made.plotStyleTable = row.plotStyleTable;
      if (row.pageSetup !== undefined) made.pageSetup = row.pageSetup;
      if (row.settings !== undefined) made.settings = { ...row.settings };
    }
    this.notify();
  }

  renameLayout(id: string, name: string): boolean {
    const layout = this.layoutsById.get(id);
    if (!layout) return false;
    layout.name = name;
    this.notify();
    return true;
  }

  /**
   * Change a sheet's paper size — §9's PAGESETUP.
   *
   * ⚠ **A METHOD RATHER THAN `layout.paper = …`, for the reason `gridLimits` is a
   * setter**: the renderer and the plotter both read this, and the file records
   * it, so a write that did not `notify()` would leave the sheet drawn at its old
   * size and the drawing looking unmodified. `Layout` is a plain class a caller
   * already holds a reference to, so the only place the call can be made
   * unavoidable is here.
   *
   * ⚠ **The sheet's GEOMETRY is deliberately untouched** (§9): a title block is
   * something the drafter drew, and shifting it to follow the new edge would be a
   * modification nobody asked for. What falls off the page is reported by the
   * command instead.
   */
  setLayoutPaper(id: string, paper: PaperSize): boolean {
    const layout = this.layoutsById.get(id);
    if (!layout) return false;
    layout.paper = { ...paper };
    this.notify();
    return true;
  }

  /**
   * Attach a plot style table to a sheet, or take it off (§13.1b).
   *
   * ⚠ A method rather than a bare field write, so the sheet REDRAWS: `notify`
   * is what tells the preview and the panels, and a table attached without it
   * changed every colour on the paper and nothing on the screen.
   */
  setLayoutPlotStyle(id: string, table: string | undefined): boolean {
    const layout = this.layoutsById.get(id);
    if (!layout) return false;
    layout.plotStyleTable = table;
    this.notify();
    return true;
  }

  /**
   * How a sheet ISSUES — its named setup and its own settings, set together.
   *
   * ⚠ One method rather than two fields, because they are one fact: a sheet
   * showing a name while carrying departed settings is two answers to "how does
   * this issue". See `SetLayoutPageSetupCommand`.
   */
  setLayoutIssue(id: string, pageSetup: string | undefined, settings: PlotSettings | undefined): boolean {
    const layout = this.layoutsById.get(id);
    if (!layout) return false;
    layout.pageSetup = pageSetup;
    layout.settings = settings ? { ...settings } : undefined;
    this.notify();
    return true;
  }

  deleteLayout(id: string): boolean {
    const removed = this.layoutsById.delete(id);
    if (!removed) return false;
    // Falling back to model space rather than to another layout: model space is
    // the one space that always exists, so it is the only safe landing place.
    if (this.activeSpaceId === id) {
      this.activeSpaceId = MODEL_SPACE;
      // The sheet's viewports went with it (§9's activation).
      this.activeViewportId = null;
    }
    this.notify();
    return true;
  }

  /**
   * Switch the current space.
   *
   * Returns false for an unknown layout rather than silently landing in model
   * space — a command that thinks it is drawing on a sheet and is actually
   * drawing in the model produces a mess that is hard to attribute.
   */
  setActiveSpace(id: SpaceId): boolean {
    if (id !== MODEL_SPACE && !this.layoutsById.has(id)) return false;
    if (this.activeSpaceId === id) return true;
    this.activeSpaceId = id;
    // Leaving the sheet leaves the window in it. A viewport activated on one
    // layout while another is current would be an edit space belonging to a
    // sheet nobody is looking at (§9).
    this.activeViewportId = null;
    this.notify();
    return true;
  }

  // --- space activation (spec.md §9) --------------------------------------

  /**
   * The viewport model space is being edited through, or null in paper space.
   *
   * §9: "double-clicking inside a viewport activates model space THROUGH that
   * viewport — commands and coordinates operate on the model while the sheet
   * stays visible and locked."
   */
  get activeViewport(): EntityId | null {
    return this.activeViewportId;
  }

  /** That viewport as an entity, resolved in the sheet it lives on. */
  activeViewportEntity(): ViewportEntity | null {
    if (this.activeViewportId === null) return null;
    const e = this.displaySpace.get(this.activeViewportId);
    // Resolved on READ rather than cached, and filtered the way `selected` is:
    // the entity can be erased or turned off while it is active, and an
    // activation pointing at nothing would leave the pane picking in a window
    // that is no longer there.
    return e?.type === "viewport" && e.on ? e : null;
  }

  /**
   * Activate model space through a viewport (spec.md §9).
   *
   * Refuses anything that is not a plain PLAN viewport on the CURRENT sheet, and
   * the refusals are the interesting half:
   *
   * - **A DIRECTED viewport cannot be activated.** §9 settles it rather than this
   *   method: "a directed viewport draws LINEWORK, not entities". There is nothing
   *   in that window to pick — a projected wall is a path, not the wall — and a
   *   click in it is a point in the view's own frame, which no 2D camera can turn
   *   back into a model coordinate. `isPlanViewport` is the predicate, and this is
   *   its fifth caller.
   * - **A viewport that is OFF** draws its border and no model, so activating it
   *   would put the drafter's crosshair in an empty box.
   *
   * Returns false rather than throwing; the callers turn that into a sentence
   * that names the fix.
   */
  activateViewport(id: EntityId): boolean {
    if (this.activeSpaceId === MODEL_SPACE) return false;
    const e = this.displaySpace.get(id);
    if (!e || e.type !== "viewport" || !e.on || !isPlanViewport(e)) return false;
    if (this.activeViewportId === id) return true;
    this.activeViewportId = id;
    this.notify();
    return true;
  }

  /** Back to paper space (§9's double-click outside, and PSPACE). */
  deactivateViewport(): void {
    if (this.activeViewportId === null) return;
    this.activeViewportId = null;
    this.notify();
  }

  /** Model space, for a viewport to look into from a layout. */
  modelSpace(): EntitySpace {
    return this.model;
  }

  // --- block definitions (spec.md §7.4) -----------------------------------

  blocks(): BlockDefinition[] {
    return this.blockTable.all();
  }

  block(id: BlockDefinitionId): BlockDefinition | undefined {
    return this.blockTable.get(id);
  }

  blockByName(name: string): BlockDefinition | undefined {
    return this.blockTable.byName(name);
  }

  /** Add or replace a definition. False when it would create a cycle (§7.4). */
  setBlock(def: BlockDefinition): boolean {
    if (!this.blockTable.set(def)) return false;
    this.deps.setDependencies(
      Drawing.blockNode(def.id),
      this.blockTable.dependenciesOf(def).map((id) => Drawing.blockNode(id)),
    );
    // Every reference to it, and to anything nesting it, redraws.
    this.propagate([Drawing.blockNode(def.id)]);
    this.notify();
    return true;
  }

  /**
   * §7.5c's IMAGE DEFINITIONS — one per file, however many placements use it.
   *
   * ⚠⚠ **A SEPARATE TABLE, and the alternative was to reuse `blockTable`.** An
   * xref is already *"a definition carrying a path"* — `isXref` is literally
   * `d.source !== undefined` — so the shape is proven here. But a
   * `BlockDefinition` holds ENTITIES and an `ImageDefinition` holds a pixel
   * count, and putting one in the other is the bucket mistake this codebase has
   * paid for: a field collecting what it was never about.
   *
   * ⚠ **Shared, which is the whole reason it exists.** Two `IMAGE`s of one file
   * are one definition and two placements — reading them as two would work
   * perfectly and silently double the memory and the reloads, with nothing to
   * report it.
   */
  imageDef(id: string): ImageDefinition | undefined {
    return this.imageDefsById.get(id);
  }

  imageDefs(): ImageDefinition[] {
    return [...this.imageDefsById.values()];
  }

  /**
   * Add or replace one.
   *
   * ⚠ No cycle check, unlike `setBlock`: an image definition holds a path and a
   * pixel size and cannot contain anything, so there is no graph to be
   * self-referential in.
   */
  setImageDef(def: ImageDefinition): void {
    this.imageDefsById.set(def.id, { ...def, size: { ...def.size } });
    this.notify();
  }

  /**
   * Replace the whole table — `adoptFrom`'s door.
   *
   * ⚠ A REPLACE, not a merge, for `adoptFrom`'s own reason: it replaces the
   * drawing's entire contents, and a definition left over from what was here
   * before would be a picture the opened file never had.
   */
  setImageDefs(defs: readonly ImageDefinition[]): void {
    this.imageDefsById.clear();
    for (const def of defs) this.imageDefsById.set(def.id, { ...def, size: { ...def.size } });
    this.notify();
  }

  /**
   * The MATERIAL TABLE — kept, not drawn (`material.ts`, `docs/internal/MATERIALS_SCOPE.md` §6).
   *
   * ⚠⚠ **A TABLE, not a fifth appearance scalar** — the scope's §3.1. A material
   * is a named object with its own identity, like a layer or a text style, and
   * entities NAME one by id. **Arrival order is kept** because a 3DM addresses
   * materials by INDEX, and a writer that reordered them would still be exact
   * while making every file Draft re-exports differ from its source for nothing.
   *
   * ⚠ Unreferenced materials are kept too. A model whose objects Draft cannot
   * read yet (every Brep in `v6_rhino_logo.3dm`) still carries its materials, and
   * this is the only moment they are in reach.
   */
  materials(): Material[] {
    return [...this.materialsById.values()];
  }

  material(id: string): Material | undefined {
    return this.materialsById.get(id);
  }

  /**
   * Add, or replace one with the same id — which is what re-importing the same
   * model does, since a 3DM material keeps its file's UUID as its id.
   */
  setMaterial(m: Material): void {
    this.materialsById.set(m.id, cloneMaterial(m));
    this.notify();
  }

  /** Replace the whole table — the loader's and `adoptFrom`'s door. */
  setMaterials(list: readonly Material[]): void {
    this.materialsById.clear();
    for (const m of list) this.materialsById.set(m.id, cloneMaterial(m));
    this.notify();
  }

  /**
   * Add one at a POSITION in the table — how undoing a delete puts a material
   * back where it was (`docs/internal/MATERIALS_SCOPE.md` §9).
   *
   * ⚠ Position matters for the table's own reason above: a 3DM addresses
   * materials by index, so an undo that re-appended would leave the drawing
   * re-exporting in a different order from the one it was in a moment before.
   * An index past the end appends.
   */
  insertMaterial(m: Material, index: number): void {
    const list = [...this.materialsById.values()].filter((x) => x.id !== m.id);
    list.splice(Math.max(0, Math.min(index, list.length)), 0, m);
    this.materialsById.clear();
    for (const x of list) this.materialsById.set(x.id, x === m ? cloneMaterial(m) : x);
    this.notify();
  }

  /**
   * Remove one, returning where it stood (-1 when there was none).
   *
   * ⚠ **No usage check HERE.** The rule — refuse while objects name it — is
   * `materialDeleteRefusal`'s, which the panel asks before it ever builds a
   * command, the way `layerDeleteRefusal` serves the Layers panel. This is the
   * mechanism; an undo that restores a table must be able to call it too.
   */
  deleteMaterial(id: string): number {
    const index = [...this.materialsById.keys()].indexOf(id);
    if (index < 0) return -1;
    this.materialsById.delete(id);
    this.notify();
    return index;
  }

  /**
   * How many objects NAME each material — model, every sheet, and inside every
   * block definition.
   *
   * ⚠⚠ **Block contents count, unlike `layerUsage`.** A layer that only a block's
   * geometry sits on can be deleted because the geometry falls back to layer 0;
   * a material has no such fallback, and deleting one a definition's geometry
   * names would leave that geometry pointing at nothing — which 3DM export then
   * reports as `materialMissing` on every insertion. So "in use" has to see
   * inside the definitions.
   */
  materialUsage(): Map<string, number> {
    const counts = new Map<string, number>();
    const count = (e: Entity) => {
      if (e.material !== undefined) counts.set(e.material, (counts.get(e.material) ?? 0) + 1);
    };
    for (const space of this.spaces()) for (const e of space.all()) count(e);
    for (const b of this.blocks()) for (const e of b.entities) count(e);
    return counts;
  }

  blockUsage(): Map<BlockDefinitionId, number> {
    return this.blockTable.usage(
      this.spaces().flatMap((space) => [...space.all()]),
    );
  }

  deleteBlock(id: BlockDefinitionId): boolean {
    // Refusing to delete a definition still in use keeps every reference
    // renderable; an orphaned reference would draw nothing with no way to say why.
    if ((this.blockUsage().get(id) ?? 0) > 0) return false;
    const removed = this.blockTable.delete(id);
    if (removed) {
      this.deps.remove(Drawing.blockNode(id));
      this.notify();
    }
    return removed;
  }

  setBlocks(defs: readonly BlockDefinition[]): void {
    this.blockTable.reset(defs);
    for (const def of defs) {
      this.deps.setDependencies(
        Drawing.blockNode(def.id),
        this.blockTable.dependenciesOf(def).map((id) => Drawing.blockNode(id)),
      );
    }
    this.notify();
  }

  // --- named page setups --------------------------------------------------

  /**
   * §13.1a's named PAGE SETUPS, saved in the drawing (added 2026-08-12).
   *
   * ⚠⚠ **The record is the PORTABLE one**, imported from the shared plot model
   * rather than redeclared here. Draft is the storage and the Editor will be
   * something else, but a setup that meant different fields in the two would
   * make the shared dialog's `setups()` a lie the day either changed.
   *
   * ⚠ A list rather than a map, because the ORDER is the drafter's: they put
   * "Issue set" at the top because it is the one they reach for.
   */
  private pageSetupList: PlotSetup[] = [];

  pageSetups(): readonly PlotSetup[] {
    return this.pageSetupList;
  }

  setPageSetups(setups: readonly PlotSetup[]): void {
    this.pageSetupList = [...setups];
    this.notify();
  }

  /**
   * Add, or replace the one of that name — ⚠ case-insensitively, as the model matches.
   *
   * ⚠⚠ **Replacing keeps the DEFAULT flag** unless the incoming record says
   * otherwise (decided 2026-10-06): the dialog's "save over" writes the answers on
   * screen, which never include whether this is the default, and saving over
   * the default preset must not quietly leave the drawing with none. Clearing
   * it is `setDefaultPageSetup`'s job.
   *
   * ⚠ A setup that ARRIVES flagged takes the flag off every other row, so the
   * library never holds two defaults by this route.
   */
  savePageSetup(setup: PlotSetup): void {
    this.pageSetupList = withSavedSetup(this.pageSetupList, setup);
    this.notify();
  }

  /**
   * The DEFAULT preset — what a new sheet issues under and the dialog opens on
   * (added 2026-10-06). ⚠ The first flagged row in list order: see
   * `PlotSetup.default` for why two can arrive and how that is answered.
   */
  defaultPageSetup(): PlotSetup | undefined {
    return defaultSetup(this.pageSetupList);
  }

  /**
   * Make the setup called `name` the default — or none, for undefined.
   *
   * ⚠ Every other row loses its flag in the same write. Returns false and
   * changes nothing for a name the library does not hold: a default naming
   * nothing would be a drawing that SAYS it has a default and does not.
   */
  setDefaultPageSetup(name: string | undefined): boolean {
    if (name !== undefined && !findSetup(this.pageSetupList, name)) return false;
    this.pageSetupList = markDefault(this.pageSetupList, name);
    this.notify();
    return true;
  }

  /**
   * Forget a setup, and ⚠ **let go of every sheet that pointed at it**.
   *
   * A layout naming a setup that no longer exists is a sheet that silently
   * plots on the drawing's defaults while its properties still say otherwise —
   * the kind of dangling name nobody looks for until a set comes out wrong.
   */
  deletePageSetup(name: string): void {
    const target = name.trim().toLowerCase();
    this.pageSetupList = this.pageSetupList.filter((s) => s.name.toLowerCase() !== target);
    for (const layout of this.layouts()) {
      if (layout.pageSetup?.toLowerCase() === target) layout.pageSetup = undefined;
    }
    this.notify();
  }

  // --- plot style tables (spec.md §13.1b) ---------------------------------

  plotStyleTableNames(): string[] {
    return [...this.plotStyleTablesByName.keys()];
  }

  /**
   * Every pen table — NAMED and COLOUR-DEPENDENT in one list (decided
   * 2026-10-06), because they share one namespace: a sheet names a table and
   * gets exactly one, of exactly one kind. `isColorTable` tells them apart.
   */
  plotStyleTables(): PenTable[] {
    return [...this.plotStyleTablesByName.values()];
  }

  /** Undefined when the name is unknown — see the field's note on why. */
  plotStyleTable(name: string | undefined): PenTable | undefined {
    return name === undefined ? undefined : this.plotStyleTablesByName.get(name);
  }

  setPlotStyleTables(tables: readonly PenTable[]): void {
    this.plotStyleTablesByName = new Map(tables.map((tbl) => [tbl.name, tbl]));
    this.notify();
  }

  addPlotStyleTable(table: PenTable): void {
    this.plotStyleTablesByName.set(table.name, table);
    this.notify();
  }

  /** The drawing's DEFAULT pen table's NAME, or undefined. See the field. */
  get defaultPlotStyleTable(): string | undefined {
    return this.defaultPlotStyleTableName;
  }

  /**
   * Set the drawing's default pen table, or clear it with undefined.
   *
   * ⚠ A method so the sheet REDRAWS and the file is marked changed: the
   * default changes what reaches paper on every sheet that names no table.
   * ⚠ It does NOT check the name exists. OPEN and `adoptFrom` set it beside the
   * tables in either order, and a name with no table plots AS DRAWN. The
   * command a drafter uses refuses an unknown name itself.
   */
  setDefaultPlotStyleTable(name: string | undefined): void {
    this.defaultPlotStyleTableName = name;
    this.notify();
  }

  // --- dimension styles ---------------------------------------------------

  dimStyles(): DimStyle[] {
    return this.dimStyleTable.all();
  }

  dimStyle(id: string): DimStyle {
    return this.dimStyleTable.get(id);
  }

  setDimStyles(styles: readonly DimStyle[]): void {
    this.dimStyleTable.reset(styles);
    this.recomputeAllDimensions();
    this.notify();
  }

  addDimStyle(style: DimStyle): void {
    if (this.dimStyleTable.add(style)) this.notify();
  }

  updateDimStyle(id: string, patch: Partial<Omit<DimStyle, "id">>): void {
    if (!this.dimStyleTable.update(id, patch)) return;
    // Editing a style re-renders every dimension referencing it (spec.md §8.3).
    this.recomputeAllDimensions();
    this.notify();
  }

  deleteDimStyle(id: string): void {
    if (this.dimStyleTable.delete(id)) this.recomputeAllDimensions();
  }

  // --- table styles (spec.md §8.12) ---------------------------------------

  tableStyles(): TableStyle[] {
    return this.tableStyleTable.all();
  }

  tableStyle(id: string): TableStyle {
    return this.tableStyleTable.get(id);
  }

  setTableStyles(styles: readonly TableStyle[]): void {
    this.tableStyleTable.reset(styles);
    this.recomputeAllTables();
    this.notify();
  }

  addTableStyle(style: TableStyle): void {
    if (this.tableStyleTable.add(style)) this.notify();
  }

  updateTableStyle(id: string, patch: Partial<Omit<TableStyle, "id">>): void {
    if (!this.tableStyleTable.update(id, patch)) return;
    // §8.12: "editing the style updates every table using it" — and for a table
    // that is a claim about GEOMETRY, not only about ink. A bigger tier height
    // makes rows taller, so every table has to be re-derived or the grid would
    // be drawn at one size and picked at another.
    this.recomputeAllTables();
    this.notify();
  }

  deleteTableStyle(id: string): void {
    if (this.tableStyleTable.delete(id)) this.recomputeAllTables();
  }

  /**
   * Re-derive every table's cached row heights.
   *
   * The shape `recomputeAllDimensions` has, and reached for the same way: a
   * style edit is not a change to any one entity, so the dependency graph has
   * nothing to propagate from and the tables have to be walked.
   */
  recomputeAllTables(): void {
    for (const space of this.spaces()) {
      for (const e of space.all()) {
        if (e.type !== "table") continue;
        const next = tableDrawnHeights(e, this.tableStyle(e.styleId), this.textStyleOf);
        const same =
          next === e.drawnHeights ||
          (!!next &&
            !!e.drawnHeights &&
            next.length === e.drawnHeights.length &&
            next.every((h, i) => h === e.drawnHeights![i]));
        if (!same) space.put({ ...e, drawnHeights: next });
      }
    }
  }

  /**
   * Replace this drawing's entire contents with another's.
   *
   * Used by OPEN so views, the command session and the dock panel keep their
   * existing reference to this instance instead of every holder needing to be
   * re-pointed at a new object.
   *
   * ⚠⚠ **THIS LIST MUST MATCH `serialize`'s, AND NOTHING BUT A TEST HOLDS THEM
   * TOGETHER.** `deserialize` builds a correct `Drawing`; this pours it into the
   * live one, and a field the reader restores perfectly and this method skips is
   * lost on every OPEN with the whole suite green — because every test of loading
   * asserts on the reader's output, which is the OTHER instance. It skipped seven
   * things that way: every layout, every named view and UCS, the plot style
   * tables, the grid limits, the annotation scale and §18.2's author tag.
   * `adoptFromCoverage.test.ts` compares the two lists by round-tripping a
   * populated drawing through both; add a field to `serialize` and it fails here.
   *
   * ⛔ **That gate reaches only as far as its fixture, and it missed an eighth:
   * the image definitions** (2026-09-23). `openCarriesEveryField.test.ts`
   * enumerates THIS CLASS'S FIELDS instead, so a new field fails there until it
   * is declared carried or not — and a carried one fails until this method
   * carries it.
   */
  adoptFrom(other: Drawing): void {
    for (const space of this.spaces()) space.clear();
    this.layoutsById.clear();
    this.activeSpaceId = MODEL_SPACE;
    this.deps.clear();
    this.name = other.name;
    // ⚠ Adopting new contents discards the old tab identity: a drawing that was
    // "ver at one" is not that any more once different bytes are in it. The
    // caller sets a fresh one if this open deserves it.
    this.displayName = null;
    this.setLayers(other.layers());
    this.setTextStyles(other.textStyles());
    // ⚠⚠ Beside the style tables because this is the seam that has dropped a
    // table before — `adoptFrom` once lost far more than the author tag on
    // OPEN. A pattern definition that survives `deserialize` and is dropped
    // here renders as a solid blob with both sides of the round trip agreeing.
    this.setPatternDefinitions(other.patternDefinitions());
    // ⚠ The material table, beside the other tables — THIS is the seam that
    // has dropped a table before. A material that survives `deserialize` and is
    // dropped here is gone on every OPEN with both halves of a round trip agreeing.
    this.setMaterials(other.materials());
    /**
     * ⛔⛔ **§7.5c's image definitions — and before 2026-09-23 this line did not
     * exist**, so OPEN lost every one: the file held the table, `deserialize`
     * restored it, and every picture in the opened drawing drew as its empty
     * placeholder frame, with nothing said. The first SAVE then wrote an empty
     * table and the loss was on disk. `adoptFromCoverage.test.ts` was green
     * throughout because its fixture held no image — a gate reaches exactly as
     * far as its fixture — which is why `openCarriesEveryField.test.ts` now
     * enumerates THIS CLASS'S OWN FIELDS instead of a fixture's.
     */
    this.setImageDefs(other.imageDefs());
    this.setDimStyles(other.dimStyles());
    this.setTableStyles(other.tableStyles());
    this.deps.clear();
    this.setBlocks(other.blocks());
    this.setPlotStyleTables(other.plotStyleTables());
    // ⚠ Beside the tables and UNCONDITIONALLY (decided 2026-10-06): opening a
    // drawing with no default pen table into a tab whose drawing had one must
    // not keep the old one — the same rule `systemValue` states below.
    this.setDefaultPlotStyleTable(other.defaultPlotStyleTable);
    // §17's graph. ⚠ Here because the list above must match `serialize`'s and
    // NOTHING BUT A TEST holds them together — which is this method's own
    // warning, and the reason §18.2's author tag was lost on every OPEN with the
    // whole suite green. A graph left behind here would be the same defect: the
    // file would hold it, the drawing would open without it, and the first edit
    // would author geometry from an empty graph.
    this.setNodeGraph(other.nodeGraph());
    /**
     * ⛔ The `.amsys` record — beside the graph because this is the seam that
     * has dropped things before. A record `deserialize` restores and this skips
     * would open a system definition as a plain DRAWING, and the next SAVE would
     * write it without the record: the kind lost on disk with both halves of a
     * round trip agreeing. ⚠ Assigned UNCONDITIONALLY, so opening a drawing into
     * a tab that held a system cannot leave the old record behind.
     */
    this.systemValue = other.system;
    this.constraintList = [...other.constraints()];
    // Before the layouts below, which name these by string.
    this.setPageSetups(other.pageSetups());

    /**
     * ⚠ **`modelSpace()`, NEVER `all()`** — which reads the ACTIVE space, so a
     * drawing saved while a sheet was current handed over that SHEET's contents
     * and they landed here as the model. The drafter opened their building and
     * got their title block, with the model gone. `serialize` reads
     * `modelSpace()` for exactly this reason; this is the same question.
     */
    this.addManyTo(MODEL_SPACE, [...other.modelSpace().all()]);
    for (const layout of other.layouts()) {
      // The file's own id, for the reason `addLayout`'s `id` parameter exists:
      // `activeSpace` and every entity delta name a space by layout id.
      const made = this.addLayout(layout.name, layout.paper, layout.id);
      if (layout.plotStyleTable !== undefined) made.plotStyleTable = layout.plotStyleTable;
      // ⚠ Beside `plotStyleTable` deliberately: both name something the DRAWING
      // holds, and a name that survives `deserialize` and is dropped here is a
      // sheet that quietly issues on the defaults with nothing to blame.
      if (layout.pageSetup !== undefined) made.pageSetup = layout.pageSetup;
      // ⚠ Beside it for the same reason, and this is the one that WINS when
      // both are set — a sheet arriving without its own settings would issue
      // under a named setup the drafter had deliberately departed from.
      if (layout.settings !== undefined) made.settings = { ...layout.settings };
      this.addManyTo(made.id, [...layout.space.all()]);
    }

    this.setActiveLayer(other.activeLayer);
    /**
     * ⛔⛔ **THE CURRENT-* FAMILY IS ADOPTED, and before 2026-09-10 none of it
     * was — because none of it was in the file either.**
     *
     * They are drawing state by the same argument as `activeLayer` directly
     * above: a property of what is being drawn, saved with it, and **OPEN should
     * restore what the drafter had.** ⚠ Without this the reader would parse all
     * six and `adoptFrom` would throw them away — *a field read and never
     * applied*, which is exactly how the author tag was lost on OPEN.
     *
     * ⚠⚠ **`displayName` is cleared four lines up and that is NOT a precedent
     * against this.** A display name is about the TAB; these are about the
     * DRAWING. Adopted contents are not the old tab's identity, but they ARE the
     * new drawing's state.
     */
    this.currentElevation = other.currentElevation;
    this.currentThickness = other.currentThickness;
    this.currentColor = other.currentColor;
    this.currentLinetype = other.currentLinetype;
    this.currentLineweight = other.currentLineweight;
    this.currentPlotStyle = other.currentPlotStyle;
    this.currentHatch = other.currentHatch;
    // ⚠⚠ Beside `currentHatch` because this is the seam `adoptFrom` has
    // dropped things at before — it once lost far more than the author tag on
    // OPEN. A value that survives `deserialize` and is dropped HERE is a value
    // nobody can find the bug in, because both sides of a round trip agree.
    this.currentTextStyle = other.currentTextStyle;
    this.currentDimStyle = other.currentDimStyle;
    this.annotationScale = other.annotationScale;
    // ⚠ Beside `annotationScale` deliberately: both are per-drawing scale facts,
    // and THIS is the seam that has lost one before — a value that survives
    // `deserialize` and is dropped here is a value nobody can find the bug in.
    this.ltscale = other.ltscale;
    // ⚠ Beside `ltscale` because it is the same kind of fact and the same seam:
    // a per-drawing scale multiplier that `adoptFrom` has lost a sibling of.
    this.patternUnitScale = other.patternUnitScale;
    // ⚠ HPGAPTOL, HPXLINE and ANNOALLVISIBLE, in the file since 2026-09-23 —
    // and assigned UNCONDITIONALLY, so a file without them resets a live drawing
    // that had them set rather than letting the previous tab's values leak in.
    this.gapTolerance = other.gapTolerance;
    this.hatchConstruction = other.hatchConstruction;
    this.annoAllVisible = other.annoAllVisible;
    this.gridLimits = other.gridLimits ? { ...other.gridLimits } : null;
    this.ucs.load(other.ucs.snapshot());
    this.views.load(other.views.snapshot());
    // Before the handles, matching `deserialize`: the tag is what the next id is
    // SPELLED with, and `restoreHandles` only moves the counter.
    this.setAuthorTag(other.author);
    this.restoreHandles(other.handleWatermark);
    // Last: the sheet it names has to exist by now.
    this.setActiveSpace(other.activeSpace);
    /**
     * ⚠⚠ **The saved view, and the request to LOOK at it** (added 2026-10-02).
     * Assigned UNCONDITIONALLY, like the settings above, so a file without one
     * cannot leave the previous contents' view behind for the new ones.
     *
     * ⚠ The count is bumped AFTER `setActiveSpace` and before the `notify`, so
     * a pane that frames on it sees the space this drawing reopens on — the
     * saved view applies only to the space it was taken on.
     */
    this.savedView = other.savedView;
    // ⚠ Unconditional for `savedView`'s reason: a file without one must not
    // leave the previous contents' last plot window behind.
    this.lastPlotWindowValue = other.lastPlotWindow;
    this.aiCloudConsentValue = other.aiCloudConsent;
    this.openingCount++;
    this.notify();
  }

  // --- the .amsys record --------------------------------------------------

  /**
   * **What makes this drawing a `.amsys` SYSTEM DEFINITION** (*Draft — System
   * Definition Spec* §2), or null for an ordinary drawing.
   *
   * ⚠⚠ **The KIND of a document is its CONTENT, not its file name.** A system
   * definition is a drawing — §2.1: *"opens in an ordinary Draft window.
   * Ordinary undo stack. Ordinary save."* — that carries this record, and
   * everything that asks "is this a system?" asks here. The extension only
   * decides whether OPEN may make the file the save target (`becomesSaveTarget`),
   * so a renamed file is opened rather than refused, and is never overwritten
   * under a name that says the wrong kind.
   *
   * ⚠ Replaced WHOLE, like the node graph, so an undoable edit holds a before
   * and an after rather than a diff nobody can invert.
   */
  private systemValue: SystemDefinition | null = null;

  get system(): SystemDefinition | null {
    return this.systemValue;
  }

  /**
   * Replace the record — NEWSYSTEM, or one half of an undoable edit.
   *
   * ⚠ `notify`, not `repaint`: the record is in the file, so changing it is an
   * edit by `dirtyMeansSaved`'s rule.
   */
  setSystem(def: SystemDefinition | null): void {
    this.systemValue = def;
    this.notify();
  }

  // --- 2D geometric & dimensional constraints -----------------------------

  private constraintList: Constraint2D[] = [];

  constraints(): readonly Constraint2D[] {
    return this.constraintList;
  }

  setConstraints(list: readonly Constraint2D[]): void {
    this.constraintList = [...list];
    this.notify();
  }

  solveConstraintsNow(opts?: {
    paramValues?: Readonly<Record<string, ParamValue>>;
    drag?: DragTarget;
  }): SolveResult {
    const paramValues =
      opts?.paramValues ?? (this.systemValue ? resolvedValues(this.systemValue) : undefined);
    return solveConstraints(this.constraintList, (id) => this.get(id), {
      paramValues,
      drag: opts?.drag,
    });
  }

  // --- layers -------------------------------------------------------------

  layers(): Layer[] {
    return [...this.layersById.values()];
  }

  /**
   * §17's NODE GRAPH — the authored structure, not the geometry it makes.
   *
   * ⚠⚠ **This is NOT a second dependency graph** (§17.1). What lives here is
   * which nodes exist and what they are wired to; evaluation order and dirt
   * propagation belong to §3.10's graph, which already namespaces `block:` ids
   * and takes `node:` on the same terms.
   *
   * ⚠ Replaced WHOLE, exactly as the layer table below is, and for the same
   * reason: a graph edit is one undoable step (§17.5), so the step holds the
   * before and after structures rather than a diff nobody can invert.
   *
   * ⚠ The entities a graph makes are ordinary entities in the drawing (§17.3) —
   * they are not stored here, and this object is empty in a drawing that has
   * never had a node in it.
   */
  private graph: NodeGraph = emptyGraph();

  nodeGraph(): NodeGraph {
    return this.graph;
  }

  /** Replace the whole graph — a load, or one half of an undoable graph edit. */
  setNodeGraph(graph: NodeGraph): void {
    this.graph = graph;
    this.registerGraphDependencies();
    this.notify();
  }

  /**
   * §17's nodes as readers in §3.10's graph — what makes a `pick` FOLLOW its
   * object (spec.md §17.8a).
   *
   * ⚠⚠ **The node keys registered last time are cleared by name**, not by
   * sweeping the graph for `node:` prefixes. A node deleted from the graph has
   * to lose its edges or the entity it used to read goes on triggering a
   * regeneration forever — and the set of keys the graph HAD is the only thing
   * that knows which those were.
   *
   * ⚠ Called from `setNodeGraph` and nowhere else, so a load, an undo and a
   * graph edit all register through one door. Registering at the command layer
   * instead would leave `adoptFrom` — the OPEN path — with a graph whose picks
   * were inert, and the failure would be a drawing that stops following after
   * being saved and reopened.
   */
  private registerGraphDependencies(): void {
    for (const key of this.graphNodeKeys) this.deps.clearDependencies(key);
    this.graphNodeKeys = [];
    for (const { node, ids } of graphReads(this.graph)) {
      this.graphNodeKeys.push(node);
      this.deps.setDependencies(node, [...ids]);
    }
  }

  /** Replace the whole layer table (load, or an undoable layer command). */
  setLayers(layers: readonly Layer[]): void {
    this.layersById = new Map(layers.map((l) => [l.id, l]));
    if (!this.layersById.has(this.activeLayerId)) {
      this.activeLayerId = layers[0]?.id ?? DEFAULT_LAYER_ID;
    }
    this.notify();
  }

  layer(id: LayerId): Layer | undefined {
    return this.layersById.get(id);
  }

  /** Add a layer. Ignored if the id is already taken. */
  addLayer(l: Layer): void {
    if (this.layersById.has(l.id)) return;
    this.layersById.set(l.id, l);
    this.notify();
  }

  /** Patch a layer in place. */
  updateLayer(id: LayerId, patch: Partial<Omit<Layer, "id">>): void {
    const existing = this.layersById.get(id);
    if (!existing) return;
    const next: Record<string, unknown> = { ...existing, ...patch };
    /**
     * ⚠ A key patched to `undefined` is REMOVED, not kept holding `undefined`.
     * The optional fields are sparse — absent means the default — and clearing
     * one (`material` back to `Global`, or an undo restoring "had none") must
     * leave the layer exactly as one that never had it: a key holding
     * `undefined` reads as a field to `Object.keys`, to a deep compare, and to
     * the version log's row, which then records a change nobody can see.
     */
    for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
    this.layersById.set(id, next as unknown as Layer);
    // Appearance resolves through the layer at draw time, so changing one here is
    // all that is needed to restyle every entity on it.
    this.notify();
  }

  /**
   * Remove a layer. Returns why it could not be removed, or null on success.
   *
   * A layer holding entities or currently active cannot be deleted (spec.md §7.1)
   * — silently orphaning geometry onto a missing layer would leave it unresolvable
   * and effectively invisible.
   */
  deleteLayer(id: LayerId): string | null {
    // ⚠ **The rules moved to `layerDeleteRefusal` and this asks them.** They were
    // written out here AND, differently, in `LAYER Delete`'s own probe — which
    // carried a fifth rule this copy did not, so THIS METHOD WOULD DELETE LAYER 0
    // whenever it was empty and not current. Reachable from anything that was not
    // the LAYER command; nothing had asked, so nothing failed.
    const refusal = layerDeleteRefusal(this, id);
    if (refusal) return refusal;
    this.layersById.delete(id);
    this.notify();
    return null;
  }

  // --- text styles --------------------------------------------------------

  /** The hatch pattern definitions this drawing carries, in insertion order. */
  patternDefinitions(): DrawingPattern[] {
    return [...this.patternDefs.values()];
  }

  /**
   * A pattern THIS drawing defines, or undefined.
   *
   * ⚠ Deliberately does not consult the shipped library: a caller has to decide
   * which wins, and the ruling is that **the drawing's own copy wins for
   * rendering** — it is what was drawn — with any difference reported rather
   * than merged. A lookup that quietly folded the two together would make that
   * ruling unexpressible.
   */
  patternDefinition(name: string): DrawingPattern | undefined {
    return this.patternDefs.get(name.trim().toLowerCase());
  }

  /** ⚠ First wins: a file that defines one name twice is reporting a problem. */
  setPatternDefinitions(defs: readonly DrawingPattern[]): void {
    this.patternDefs = new Map();
    for (const d of defs) {
      const key = d.name.trim().toLowerCase();
      if (!this.patternDefs.has(key)) this.patternDefs.set(key, d);
    }
    this.notify();
  }

  textStyles(): TextStyle[] {
    return this.textStyleTable.all();
  }

  textStyle(id: string): TextStyle {
    return this.textStyleTable.get(id);
  }

  /** `textStyle`, bound — the lookup a table's walk measures its cells with. */
  readonly textStyleOf = (id: string): TextStyle => this.textStyle(id);

  setTextStyles(styles: readonly TextStyle[]): void {
    this.textStyleTable.reset(styles);
    this.reindexForTextStyles();
    this.notify();
  }

  addTextStyle(style: TextStyle): void {
    if (this.textStyleTable.add(style)) this.notify();
  }

  deleteTextStyle(id: string): void {
    if (!this.textStyleTable.delete(id)) return;
    this.reindexForTextStyles();
    this.notify();
  }

  updateTextStyle(id: string, patch: Partial<Omit<TextStyle, "id">>): void {
    if (!this.textStyleTable.update(id, patch)) return;
    this.reindexForTextStyles();
    this.notify();
  }

  /**
   * Re-bound everything whose extent a TEXT STYLE decides, after the table
   * changed.
   *
   * ⚠ A text's extent is measured in its style now (`drawnBounds`) — a wider
   * width factor, a bold face — so editing the style moves the extent of every
   * text that uses it, and the index has to hear about it the way it hears
   * about an annotation scale (`reindexAnnotative`). Texts and tables are
   * re-put, references re-derive their cached box, and dimensions re-run, since
   * each caches the box of its number. Every one of them, rather than only
   * those naming the edited style: a reference's parts and a table's tiers name
   * styles this pass would have to walk to find, and a style edit is rare.
   */
  private reindexForTextStyles(): void {
    for (const space of this.spaces()) {
      for (const e of [...space.all()]) {
        if (e.type === "text" || e.type === "table") space.put(e);
        else if (e.type === "blockref" || e.type === "array") space.put(this.derive(e));
      }
    }
    this.recomputeAllDimensions();
  }

  /** Entity count per layer id — for the panel and for delete checks. */
  layerUsage(): Map<LayerId, number> {
    const counts = new Map<LayerId, number>();
    for (const space of this.spaces()) {
      for (const e of space.all()) {
        counts.set(e.layerId, (counts.get(e.layerId) ?? 0) + 1);
      }
    }
    return counts;
  }

  /**
   * The frame a drafter types and draws in (spec.md §16.3).
   *
   * Alongside `activeLayer` and `currentElevation` because it is the same kind
   * of thing: a property of what is being drawn NEXT, not of the drawing. Every
   * conversion through it is the identity while it is World, which is the state
   * a 2D drawing never leaves.
   */
  readonly ucs = new UcsState();

  /**
   * Saved ways of looking at the drawing (spec.md §16.4).
   *
   * Alongside the UCS because it is the same kind of table — user-named records
   * that travel with the file — and NOT alongside `currentElevation`, because a
   * view is not a property of what is drawn next. Nothing in the engine reads
   * it; the panes do, through the VIEW command.
   */
  /**
   * §16.4's named views. Wired to `notify` in the constructor, so a panel
   * showing them re-reads when a command saves or deletes one.
   */
  readonly views = new ViewState();

  /** Make `next` the current UCS and tell everything that reads it. */
  setUcs(next: Ucs): void {
    this.ucs.set(next);
    this.notify();
  }

  /**
   * §16.3's Dynamic UCS: borrow a hovered face's frame, or give it back.
   *
   * ⚠ **Notifies only when the frame actually CHANGES.** The pane calls this on
   * every pointer move during a point prompt; a notify per move would repaint
   * the application sixty times a second, and no notify at all leaves the
   * status-bar readout reporting world coordinates for a click that lands on a
   * wall. A notify per FACE TRANSITION is both correct and cheap.
   */
  setTemporaryUcs(next: Ucs | null): void {
    if (this.ucs.setTemporary(next)) this.notify();
  }

  /**
   * The current annotation scale — §8.8's CANNOSCALE.
   *
   * Paper units per model unit, the same convention §9's viewports use, so one
   * formula sizes an annotative entity whether it is being seen in model space
   * or through a viewport and no code has to know which it was handed.
   *
   * Alongside `activeLayer` and `currentElevation` because it is the same kind
   * of thing — a property of how the drawing is being WORKED ON — and it travels
   * with the file, because a drawing detailed at 1:50 must reopen at 1:50 or
   * every annotative label is the wrong size until someone notices.
   */
  get annotationScale(): number {
    return this.annotationScaleValue;
  }

  set annotationScale(scale: number) {
    if (!(scale > 0) || scale === this.annotationScaleValue) return;
    this.annotationScaleValue = scale;
    // Annotative entities are a different SIZE now, so their boxes are stale.
    // Reindexed rather than left: a stale box is a label you can see and cannot
    // click, which reads as broken selection rather than as a scale change.
    this.reindexAnnotative();
    this.notify();
  }

  private annotationScaleValue = 1;

  /**
   * The multiplier that puts the SHIPPED pattern table into this drawing's own
   * space — `ltscale`'s mirror, and stored for `ltscale`'s reason.
   *
   * ⛔⛔ **The library is authored in MILLIMETRES and coordinates are
   * unit-agnostic**, so `ANSI31`'s 3.175 was 3.175 INCHES on an inch drawing —
   * 25.4x the reference application's spacing, on every hatch in every one of
   * the real files.
   *
   * ⚠⚠ **Stored rather than derived at render, and that distinction is the whole
   * ruling.** Units here are a DISPLAY setting (spec §3.1: *"storage is
   * unit-agnostic"*), so computing this at paint time would mean a drafter
   * changing their readout silently changed their geometry. It is computed from
   * the unit ONCE — at template creation, at import, or on read from a file's
   * own persisted units — exactly as `d.ltscale = ltscaleFor(t)` is.
   *
   * ⚠ **Only the SHIPPED table needs it.** A pattern the drawing carries itself
   * is already in the drawing's space, because that is what the file it came
   * from stated — which is what `ResolvedPattern.source` exists to distinguish.
   *
   * ⚠ Defaults to 1, which is both the millimetre answer and exactly the
   * behaviour before this existed, so a file with no value opens unchanged until
   * its units say otherwise.
   */
  get patternUnitScale(): number {
    return this.patternUnitScaleValue;
  }

  set patternUnitScale(scale: number) {
    // ⚠ `!(scale > 0)` rather than `<= 0`, so NaN is refused too — ltscale's
    // guard, and for its reason: a zero or absent multiplier makes every hatch
    // a single stripe, which reads as a rendering fault rather than a bad value.
    if (!(scale > 0) || scale === this.patternUnitScaleValue) return;
    this.patternUnitScaleValue = scale;
    this.notify();
  }

  private patternUnitScaleValue = 1;

  /**
   * §7.2's LTSCALE — the global multiplier on every linetype's dash pattern.
   *
   * ⚠⚠ **ON THE DRAWING, NOT IN SETTINGS, and this was a real defect rather than
   * a tidy-up.** A pattern is stated in DRAWING units — `Dashed` is `[0.5,
   * -0.25]`, so half an inch on a drawing measured in inches. That is correct on
   * a bracket and invisible on a building: measured in the preview, a 400-foot
   * span zoomed to fit gives 0.09 px per unit, and `Continuous`, `Dashed`,
   * `Center` and `Dot` all painted byte-identically — `dashArrayFor`'s degenerate
   * rule falling back to solid, exactly as written.
   *
   * ⚠ **So the multiplier belongs to the drawing, because the units do.** Held in
   * `DraftingSettings` it was one value shared by every file a drafter opened:
   * a metric part opened after an architectural plan silently kept the plan's 48
   * and drew its hidden edges as one long dash. Conventional CAD programs store
   * LTSCALE in the drawing for this reason, so a drafter's expectation transfers
   * too.
   *
   * ⚠ **No `reindex`, unlike `annotationScale`.** A dash pattern changes what a
   * line LOOKS like and not where it is, so nothing's bounds move — repainting is
   * the whole of the work.
   */
  get ltscale(): number {
    return this.ltscaleValue;
  }

  set ltscale(scale: number) {
    if (!(scale > 0) || scale === this.ltscaleValue) return;
    this.ltscaleValue = scale;
    this.notify();
  }

  private ltscaleValue = 1;

  /**
   * §2.3's GRID LIMITS — the rectangle the visual grid is confined to.
   *
   * ⚠ **ON THE DRAWING, NOT IN SETTINGS, and that is the decision.** Every other
   * grid field — spacing, major frequency, snap interval, isometric — lives in
   * `DraftingSettings` because each is a PREFERENCE that travels with the
   * drafter: a 500 mm grid is a way of working and means the same thing in every
   * file. A limits rectangle is the opposite. It is two points in THIS drawing's
   * world coordinates, and the sentence it stands for is "this site is 60 m by
   * 40 m". Held globally it would follow the drafter into the next drawing and
   * confine its grid to a boundary belonging to a different building.
   *
   * The same argument §16.3 makes for the UCS, which is per-drawing and saved
   * for exactly this reason: the frame travels with the drawing.
   *
   * `null` means never set. A rectangle with `on: false` means set and turned
   * off, which is a third state worth having — a drafter toggling the confinement
   * to see the surrounding grid must not lose the boundary they typed.
   *
   * ⚠ **A GETTER/SETTER RATHER THAN A PLAIN FIELD, and it is not ceremony.** A
   * plain field would change nothing on screen until something else happened to
   * repaint, and would leave the file looking unmodified after a real edit — the
   * same shape as §2.3's isometric grid not repainting, which cost a full drive
   * to find last time. `notify()` is what both of those need, and the only way to
   * be sure it is called is for there to be no way to assign without it.
   *
   * No `reindex` here, unlike `annotationScale`: limits confine what is DRAWN and
   * change no entity's size or box, so nothing is stale.
   */
  get gridLimits(): GridLimits | null {
    return this.gridLimitsValue;
  }

  set gridLimits(next: GridLimits | null) {
    this.gridLimitsValue = next;
    this.notify();
  }

  private gridLimitsValue: GridLimits | null = null;

  /**
   * **The 2D view this drawing reopens at** (decided 2026-10-02: reopen the
   * saved view, as other CAD programs do) — or null, and a reopened drawing
   * frames its extents instead (`openingFor`).
   *
   * Written by the 2D pane as the drafter moves the camera, read by `serialize`
   * when the drawing is saved, and put back by OPEN, the recent list and crash
   * recovery — all three through `adoptFrom`.
   *
   * ⚠⚠ **NEITHER `notify` NOR `repaint`, and that is the whole contract.** It is
   * in the file, so `dirtyMeansSaved.test.ts`'s rule — *a change to the bytes
   * dirties* — would have it notify; the ruling is the exception, stated
   * there: **a drawing that was only looked at must not ask to be saved.** A pan
   * is not an edit, so it is not undoable either, and nothing on screen reads
   * this field to need a repaint. The view rides along with the NEXT save the
   * drafter makes for their own reasons, which is what other CAD programs do too.
   *
   * ⚠ Copied on the way in and out, so a caller holding the object cannot move
   * the drawing's view by editing it.
   */
  get savedView(): SavedView | null {
    const v = this.savedViewValue;
    return v ? { space: v.space, centre: { ...v.centre }, halfHeight: v.halfHeight } : null;
  }

  set savedView(next: SavedView | null) {
    this.savedViewValue = next
      ? { space: next.space, centre: { x: next.centre.x, y: next.centre.y }, halfHeight: next.halfHeight }
      : null;
  }

  private savedViewValue: SavedView | null = null;

  /**
   * **The last WINDOW plotted from model space** — a rectangle in MODEL units,
   * or null (requested 2026-10-06: print from a window selected on screen, with
   * the option to go back to the last one; and ruled that it is saved IN THE
   * DRAWING).
   *
   * ⚠⚠ **A SETTING, not an edit — so it is NOT undoable**, like `savedView`
   * above: U after a plot must undo the drafter's last change to the drawing,
   * not the rectangle they plotted, and a plot that pushed an undo step would
   * make "undo my move" take two presses.
   *
   * ⚠⚠ **But unlike `savedView` it DOES mark the drawing modified.** That
   * exception was the ruling about LOOKING (a pan must not ask to be saved);
   * nobody ruled it for this, so the file's own rule holds — *a change to the
   * bytes dirties* (`dirtyMeansSaved.test.ts`). Picking a plot window is a thing
   * the drafter did, and a "Last window" lost because the close prompt never
   * asked would be the setting silently not being saved in the drawing.
   *
   * ⚠ Copied on the way in and out, and NORMALISED on the way in — two picked
   * corners arrive in whatever order the hand dragged them.
   */
  get lastPlotWindow(): PlotWindow | null {
    const w = this.lastPlotWindowValue;
    return w ? { ...w } : null;
  }

  set lastPlotWindow(next: PlotWindow | null) {
    this.lastPlotWindowValue = next
      ? {
          minX: Math.min(next.minX, next.maxX),
          minY: Math.min(next.minY, next.maxY),
          maxX: Math.max(next.minX, next.maxX),
          maxY: Math.max(next.minY, next.maxY),
        }
      : null;
    this.notify();
  }

  private lastPlotWindowValue: PlotWindow | null = null;

  /**
   * Per-drawing consent for sending drawing geometry/context to a cloud AI
   * assistant provider (`plan.md` §7.3). Persisted inside `.amdr` because
   * confidentiality belongs to the drawing rather than the machine.
   */
  get aiCloudConsent(): boolean {
    return this.aiCloudConsentValue;
  }

  setAiCloudConsent(enabled: boolean): void {
    const next = enabled === true;
    if (this.aiCloudConsentValue === next) return;
    this.aiCloudConsentValue = next;
    this.notify();
  }

  private aiCloudConsentValue = false;

  /**
   * **How many times this drawing has been handed new contents to be LOOKED AT
   * afresh** — bumped by `adoptFrom`, which is OPEN's, the recent list's and
   * crash recovery's one seam.
   *
   * ⚠ A counter rather than an event because the 2D pane may not exist yet:
   * OPEN mints the tab BEFORE reading the file, and the pane can mount before
   * or after the contents arrive. A pane compares this with the last value it
   * framed (`OpeningView.refresh`), so either order frames the drawing once.
   */
  get openings(): number {
    return this.openingCount;
  }

  private openingCount = 0;

  /**
   * ANNOALLVISIBLE (spec.md §8.8) — show annotative entities at scales they do
   * not support.
   *
   * TRUE by default, and the conventional default too, for a reason worth keeping: with
   * it off, an annotative label that has not been given the current scale simply
   * is not there, and "where did my text go" is a far worse first experience
   * than a label that is momentarily the wrong size. It is drawing state rather
   * than a UI preference — it changes what a PLOT contains — so it lives here
   * and travels with the file, exactly as `annotationScale` does.
   */
  private annoAllVisibleValue = true;

  get annoAllVisible(): boolean {
    return this.annoAllVisibleValue;
  }

  set annoAllVisible(on: boolean) {
    if (on === this.annoAllVisibleValue) return;
    this.annoAllVisibleValue = on;
    this.notify();
  }

  /**
   * ANNOAUTOSCALE (spec.md §8.8) — add the new scale to selected annotative
   * objects when the annotation scale changes.
   *
   * A SESSION setting rather than drawing state, and the difference from
   * ANNOALLVISIBLE above is the point: this one changes nothing about what the
   * drawing contains or plots as, it changes what the next CANNOSCALE will DO.
   * A drawing that reopened with it on would silently start editing entities the
   * moment someone changed scale.
   */
  annoAutoScale = false;

  /**
   * Rebuild the index entries and derived caches of everything annotative.
   *
   * Only the annotative ones: a drawing with none pays nothing for the feature,
   * which is the same rule the sparse flag follows.
   */
  private reindexAnnotative(): void {
    for (const space of this.spaces()) {
      for (const e of [...space.all()]) if (isAnnotative(e)) space.put(e);
    }
    this.recomputeAllDimensions();
  }

  /**
   * The entity as it appears in the 2D pane right now — annotative sizes
   * resolved at the current annotation scale (§8.8), and geometry off the world
   * plane resolved to its plan PROJECTION (§16.1).
   *
   * Everything that asks the drawing about an entity's geometry goes through
   * here, so what is drawn, what is bounded and what is clicked cannot disagree.
   * A viewport resolves at ITS OWN scale instead, which is the whole point of
   * the feature and is why this takes the scale rather than assuming one.
   *
   * **The order is scale first, then project**, and it is not arbitrary: §8.8's
   * factor is a size in the entity's own plane — an annotative label is 2.5 mm
   * on the sheet measured on the surface it is written on — so it has to be
   * applied before the plane is left. Projecting first would scale a
   * foreshortened shape and give a label that changes size as its plane tilts.
   */
  displayed(e: Entity, scale = this.annotationScaleValue): Entity {
    /**
     * ⚠⚠ **§8.8's PER-SCALE POSITION APPLIES HERE**, which is the seam §8.8's own
     * note names. The spatial index is built as `entityBounds(this.displayed(e))`
     * and `plotSheet` calls this too, **so bounds, picking, the screen and the
     * PAPER all follow a nudge for free** — a feature right on screen and wrong
     * on paper would be worse than none, and this is why it cannot be.
     *
     * ⚠ **The DXF exporter does NOT come through here**, measured — so a nudge is
     * dropped on export unless the writer carries it deliberately. That is a
     * §13.2 loss the exporter can SEE, and it owes a sentence.
     *
     * ⚠ After `atScale`, not before: the offset is a MODEL-space delta a drafter
     * dragged, not a paper length, so it must not be multiplied by the annotation
     * factor.
     */
    const shown = projectToPlan(atScale(asAuthored(e), scale));
    const nudge = scaleOffsetAt(shown, scale);
    return nudge ? translateEntity(shown, nudge.dx, nudge.dy) : shown;
  }

  /** A dimension's style, resolved and sized for the scale it is seen at. */
  dimStyleFor(e: Extract<Entity, { type: "dimension" }>, scale = this.annotationScaleValue) {
    // ⚠ The dimension's TYPE reaches the resolver now, which is what makes
    // §8.3's sub-styles apply at all — the one caller that knows it.
    const resolved = resolveDimStyle(this.dimStyle(e.styleId), e.overrides, e.dimType);
    return e.annotative === true ? scaledDimStyle(resolved, annotationFactor(scale)) : resolved;
  }

  /**
   * The style a TABLE draws through — scaled when it is annotative (§8.8, §8.12).
   *
   * `dimStyleFor`'s shape exactly, and for the reason that one gives: half of a
   * table's paper lengths live in the style, so an annotative one has to be
   * resolved through a scaled copy rather than scaled on the entity.
   */
  tableStyleFor(e: Extract<Entity, { type: "table" }>, scale = this.annotationScaleValue) {
    const resolved = this.tableStyle(e.styleId);
    return e.annotative === true ? scaledTableStyle(resolved, annotationFactor(scale)) : resolved;
  }

  /** The Z new geometry is created at (spec.md §16.8). */
  get currentElevation(): number {
    return this.currentElevationValue;
  }

  set currentElevation(z: number) {
    if (!Number.isFinite(z) || z === this.currentElevationValue) return;
    this.currentElevationValue = z;
    this.notify();
  }

  /** The depth new geometry is swept to (spec.md §16.8). */
  get currentThickness(): number {
    return this.currentThicknessValue;
  }

  get currentColor(): Inherited<string> {
    return this.currentColorValue;
  }

  set currentColor(v: Inherited<string>) {
    if (v === this.currentColorValue) return;
    this.currentColorValue = v;
    this.notify();
  }

  get currentLinetype(): string {
    return this.currentLinetypeValue;
  }

  set currentLinetype(v: string) {
    if (v === this.currentLinetypeValue) return;
    this.currentLinetypeValue = v;
    this.notify();
  }

  get currentLineweight(): Inherited<number> {
    return this.currentLineweightValue;
  }

  set currentLineweight(v: Inherited<number>) {
    if (v === this.currentLineweightValue) return;
    this.currentLineweightValue = v;
    this.notify();
  }

  get currentPlotStyle(): string {
    return this.currentPlotStyleValue;
  }

  set currentPlotStyle(v: string) {
    if (v === this.currentPlotStyleValue) return;
    this.currentPlotStyleValue = v;
    this.notify();
  }

  get currentHatch(): CurrentHatch {
    // ⚠ A copy: the caller holding a reference could edit drawing state without
    // `notify()` ever running, and the canvas would be a repaint behind.
    return { ...this.currentHatchValue };
  }

  set currentHatch(v: CurrentHatch) {
    const next = { ...v };
    if (
      next.patternName === this.currentHatchValue.patternName &&
      next.patternScale === this.currentHatchValue.patternScale &&
      next.islandMode === this.currentHatchValue.islandMode
    ) {
      return;
    }
    this.currentHatchValue = next;
    this.notify();
  }

  get currentTextStyle(): CurrentTextStyle {
    // ⚠ A copy, for `currentHatch`'s reason: a caller holding the reference
    // could edit drawing state without `notify()` ever running.
    return { ...this.currentTextStyleValue };
  }

  set currentTextStyle(v: CurrentTextStyle) {
    const next = { ...v };
    const now = this.currentTextStyleValue;
    if (
      next.styleId === now.styleId &&
      next.height === now.height &&
      next.hAlign === now.hAlign &&
      next.vAlign === now.vAlign &&
      next.bold === now.bold &&
      next.italic === now.italic &&
      next.underline === now.underline &&
      next.font === now.font &&
      next.widthFactor === now.widthFactor &&
      next.oblique === now.oblique
    ) {
      return;
    }
    this.currentTextStyleValue = next;
    this.notify();
  }

  get currentDimStyle(): CurrentDimStyle {
    // ⚠ The overrides copied too, for the copy's own reason: a caller editing
    //   the returned object must not reach drawing state past `notify()`.
    const v = this.currentDimStyleValue;
    return v.overrides ? { styleId: v.styleId, overrides: { ...v.overrides } } : { styleId: v.styleId };
  }

  set currentDimStyle(v: CurrentDimStyle) {
    const next: CurrentDimStyle = v.overrides ? { styleId: v.styleId, overrides: { ...v.overrides } } : { styleId: v.styleId };
    const now = this.currentDimStyleValue;
    if (next.styleId === now.styleId && sameDimOverrides(next.overrides, now.overrides)) return;
    this.currentDimStyleValue = next;
    this.notify();
  }

  set currentThickness(value: number) {
    if (!Number.isFinite(value) || value === this.currentThicknessValue) return;
    this.currentThicknessValue = value;
    this.notify();
  }

  /**
   * Does anything in the drawing sit off the WCS XY plane?
   *
   * Drives the status bar's Z readout (§16.1): a purely 2D drawing must not grow
   * a permanent `0.0000` that means nothing.
   */
  hasElevatedGeometry(): boolean {
    for (const space of this.spaces()) {
      for (const e of space.all()) {
        if (e.elevation !== undefined && e.elevation !== 0) return true;
        // Thickness lifts geometry off the plane just as surely as elevation
        // does — a wall drawn at z=0 still reaches upward.
        if (e.thickness !== undefined && e.thickness !== 0) return true;
        // A TILTED entity leaves the plan even at elevation zero (§16.1): a
        // vertical line through the origin has a Z that varies along it, and a
        // readout without one would describe it as a point.
        if (e.normal !== undefined && !isOnWorldPlane(e)) return true;
      }
    }
    return false;
  }

  get activeLayer(): LayerId {
    return this.activeLayerId;
  }

  setActiveLayer(id: LayerId): void {
    if (!this.layersById.has(id)) return;
    this.activeLayerId = id;
    this.notify();
  }

  /**
   * The solid whose sources are open for editing, if any (spec.md §16.11).
   *
   * Drawing state rather than application state, by the same argument as
   * `activeLayer` and `currentElevation`: it is a property of what is being
   * edited, and a command must be able to read it without reaching into the UI
   * store (`plan.md` §3.2). It is deliberately NOT saved and NOT undoable — it
   * is a mode, like which layer is current, and a drafter who undoes a change
   * made inside it should stay inside it.
   */
  private sourceEditId: EntityId | null = null;

  get sourceEdit(): EntityId | null {
    return this.sourceEditId;
  }

  /**
   * §3.3's adjustable selection criteria.
   *
   * Drawing state rather than application state, by the same argument as
   * `activeLayer` above: it names LAYERS and COLOURS of this drawing, so it
   * cannot outlive it — a filter set on one drawing would admit nothing in the
   * next. NOT saved and NOT undoable, exactly as the selection and the source
   * edit are: it is a mode.
   */
  private filter: SelectionFilter = EMPTY_FILTER;

  get selectionFilter(): SelectionFilter {
    return this.filter;
  }

  setSelectionFilter(f: SelectionFilter): void {
    this.filter = f;
    // ⚠ The current SELECTION is deliberately left alone (§3.3). It is a noun
    // the drafter already made, and re-filtering it retroactively would delete
    // work in response to a setting. The filter governs the next pick.
    this.notify();
  }

  /**
   * §7.7's group selection, ON by default.
   *
   * Drawing state rather than application state, by the same argument as the
   * filter above: a command must be able to read it without reaching into the UI
   * store (`plan.md` §3.2). NOT saved and NOT undoable either — a drawing
   * reopens with group selection on, which is the state that makes a group mean
   * anything.
   */
  private groupSelect = true;

  get groupSelection(): boolean {
    return this.groupSelect;
  }

  setGroupSelection(on: boolean): void {
    this.groupSelect = on;
    this.notify();
  }

  /**
   * A selection expanded to whole groups (spec.md §7.7).
   *
   * Applied in `setSelection`/`addToSelection`/`removeFromSelection` below, so
   * every route in gets it — a click, a marquee, QSELECT, the 3D pane — and
   * exported so the SESSION can apply it as it accumulates picks: a command is
   * handed the ids the session collected, not the drawing's set, and expanding
   * in only one of the two places is how the two would disagree about what a
   * pick selected.
   *
   * Idempotent, which is what makes applying it twice on that path harmless.
   */
  withGroups(ids: Iterable<EntityId>): EntityId[] {
    if (!this.groupSelect) return [...ids];
    return withGroupMembers(
      ids,
      (id) => this.get(id),
      // The CURRENT space only. A group cannot span spaces — it is made from a
      // selection, and a selection belongs to one space — but a selection
      // carrying ids from another space would be a set the space cannot draw.
      () => this.current.all(),
      // §3.3's absolute rules, per member: a group spanning a locked or frozen
      // layer arrives PARTIAL (§7.7). `selected` filters the same way on read,
      // and that is NOT enough on its own — the session hands a COMMAND the ids
      // it collected rather than the drawing's set, so a locked member added
      // here would reach MOVE having never been highlighted.
      (e) => this.selectable(e) && this.visible(e),
    );
  }

  /** The objects in a named group, in the current space (spec.md §7.7). */
  groupMembers(name: string): Entity[] {
    return membersOf(this.current.all(), name);
  }

  /** Every group name in use in the current space, as spelled. */
  groupsInUse(): string[] {
    return groupNames(this.current.all());
  }

  /**
   * Would a selection admit this entity?
   *
   * SEPARATE from `selectable` on purpose. `selectable` answers "is this part of
   * the drawing a click can reach at all", which TRIM, FILLET and the snap
   * engine all ask; this answers "does the drafter currently want it in a
   * selection". A filter excluding circles must not stop TRIM cutting against
   * one.
   */
  admits(e: Entity): boolean {
    return passesFilter(e, this.filter);
  }

  /**
   * Open a solid's sources for editing, or close whatever is open.
   *
   * Returns the ids that became editable, so a command can say what it opened —
   * and an empty result is how it says the solid had no sources, which is the
   * answer for every §16.10 primitive.
   */
  openSourceEdit(id: EntityId | null): EntityId[] {
    this.sourceEditId = id;
    this.notify();
    return id ? this.consumedSourcesOf([id]) : [];
  }

  /** Is this entity a source of whatever is open for editing? */
  private inSourceEdit(e: Entity): boolean {
    return e.consumedBy !== undefined && e.consumedBy === this.sourceEditId;
  }

  /**
   * Is this entity currently drawn?
   *
   * A CONSUMED profile is not (spec.md §16.11). It is still in the drawing, and
   * still the thing its solid regenerates from, but drawing it would put a
   * duplicate outline at the base of every extrusion.
   *
   * UNLESS its solid is open for source edit, which is the state §16.11 says the
   * profile is "reached through". The solid stays drawn beside it, so the body
   * visibly re-forms as the outline is dragged — which is the whole point of
   * having built the association rather than baking the geometry.
   */
  visible(e: Entity): boolean {
    return this.visibleAt(e, this.annotationScaleValue);
  }

  /**
   * Is this entity visible when seen at `scale` (spec.md §8.8)?
   *
   * The scale is an argument because §9's viewports each see the model at their
   * OWN — the same reason `displayed` takes one — and ANNOALLVISIBLE turns that
   * into a visibility question: "an annotative entity is hidden entirely in a
   * viewport whose scale it does not support". Model space asks with the
   * drawing's current annotation scale, which is what `visible` above is.
   */
  visibleAt(e: Entity, scale: number): boolean {
    if (this.inSourceEdit(e)) return true;
    if (e.consumedBy) return false;
    // ⚠⚠ DXF's group 60, set on the entity itself. See `Entity.hidden`.
    if (e.hidden) return false;
    const l = this.layersById.get(e.layerId);
    // ⚠ The LOOKUP is what makes §7.1's hierarchy apply — without it this
    // resolves the layer alone and a frozen parent hides nothing.
    if (l && !layerVisible(l, (id) => this.layersById.get(id))) return false;
    // ANNOALLVISIBLE ON — the default — shows an annotative entity whatever its
    // list says, which is what a drafter wants while they are still deciding
    // which scales a label belongs at. OFF is the sheet-ready state.
    return this.annoAllVisibleValue || supportsScale(e, scale);
  }

  /**
   * Does this entity offer GRIPS in the 2D pane (spec.md §16.1, §6.11)?
   *
   * Only when its plane is the one the drafter is working on. §16.1 states the
   * rule and the reason: the pane is a fixed top view, so a circle on a vertical
   * plane projects to a line and its grips project on top of each other — a drag
   * with no unambiguous meaning is worse than no drag. It is §16.5's "grips stay
   * 2D, the 3D pane gets a gizmo" reaching the 2D pane rather than a new rule.
   *
   * **And nothing offers grips while the construction plane itself is tilted**,
   * which is a narrower statement than §16.1 makes and is honest about where the
   * work stopped: a grip drag is a plan gesture, and turning one into an edit of
   * in-plane coordinates is the transform half of `plan.md` 4.10(b). Refusing is
   * what §6.11 would want anyway — a grip that moved geometry by the wrong
   * amount is worse than a grip that is not there.
   */
  grippable(e: Entity): boolean {
    // ⚠⚠ ONE CLAUSE NOW. A grip is offered on exactly the geometry the modify
    // commands accept — `onConstructionPlane`, shared with `requireSamePlane`,
    // so a grip can never be offered where a command would then refuse.
    //
    // ⛔ The `!isTiltedUcs` clause that used to sit here was lifted on
    // 2026-08-31, and the estimate that kept it is worth recording because it
    // was WRONG TWICE. First I costed the predicate (one line) and called the
    // feature ~2h. Then, having found the pipeline, I called it a day or more on
    // the grounds that "snaps, Ortho and Polar resolve in PLAN space against a
    // construction-plane base, so the frame is wrong however the choke points
    // are fixed". **That is precisely the contract `constrain` is built to**:
    // it takes a construction-plane base, projects it on the way in, and its
    // `out()` returns `planeToPlan(...)` — a plan point. The pipeline was
    // already right and I had read it as broken.
    //
    // What was actually missing was one conversion at each of the two choke
    // points (`previewGrip`, `commitGrip`) and two projections for DRAWING the
    // ghost. On the world plane every one of those is the identity, which is why
    // grips had always worked and why nothing pointed at the gap.
    return onConstructionPlane(e, this.ucs.current);
  }

  /**
   * Is this entity currently pickable? Locked layers render but never select.
   *
   * A consumed profile is unpickable for a different reason from a locked layer:
   * it is not part of the drawing's visible content at all, so a click landing
   * on it would select something the user cannot see.
   */
  selectable(e: Entity): boolean {
    if (this.inSourceEdit(e)) return true;
    if (e.consumedBy) return false;
    /**
     * ⚠⚠ **Unselectable BECAUSE it is undrawn, which is not the same as gone.**
     * A click cannot land on something not on screen, and a rubber band that
     * grabbed it would select what the drafter cannot see — the defect the
     * `consumedBy` line above records.
     *
     * ⚠ It stays IN the drawing, in the saved file and in the export with its
     * flag. **There is no unhide command yet**, so this must never become a way
     * to lose geometry.
     */
    if (e.hidden) return false;
    const l = this.layersById.get(e.layerId);
    return l ? layerSelectable(l, (id) => this.layersById.get(id)) : true;
  }

  /**
   * The consumed sources of these entities — a solid's profile, and later an
   * array's base geometry (§6.10).
   *
   * MOVE, ROTATE, SCALE and MIRROR use it to carry a profile along with the
   * solid made from it. Without that the two drift apart on the first transform:
   * the solid moves, the next regenerate reads a profile that did not, and the
   * solid springs back to where its source still is.
   */
  consumedSourcesOf(ids: Iterable<EntityId>): EntityId[] {
    const wanted = new Set(ids);
    const out: EntityId[] = [];
    for (const space of this.spaces()) {
      for (const e of space.all()) {
        if (e.consumedBy && wanted.has(e.consumedBy) && !wanted.has(e.id)) out.push(e.id);
      }
    }
    return out;
  }

  // --- selection ----------------------------------------------------------

  // Selection belongs to the SPACE, not the drawing: switching to a layout must
  // not leave model entities selected and about to be moved by the next command.
  get selected(): ReadonlySet<EntityId> {
    // Filtered to what is still SELECTABLE, not merely to what is still there.
    // An entity can stop being selectable without being removed — EXTRUDE
    // consumes its profile — and a selection left pointing at one hands the next
    // command a set it must refuse, which reads as "MOVE is broken" rather than
    // as "that object became part of a solid". Filtered on READ so every route
    // in gets it: a typed ALL, a dragged marquee, a restored undo.
    const live = this.current.selected;
    let stale = false;
    for (const id of live) {
      const e = this.get(id);
      if (!e || !this.selectable(e)) {
        stale = true;
        break;
      }
    }
    if (!stale) return live;
    const kept = new Set<EntityId>();
    for (const id of live) {
      const e = this.get(id);
      if (e && this.selectable(e)) kept.add(id);
    }
    return kept;
  }

  // ⚠ All three expand to whole GROUPS (spec.md §7.7). Removal expands too, and
  // has to: shift-clicking one member of a group a moment after clicking it
  // would otherwise leave the other five selected and about to be moved.
  // ⚠ `repaint`, not `notify`: a selection is not persisted, so changing one
  // cannot change the file. See `repaint`'s own note for what that cost.
  /**
   * The windows the current selection was SWEPT with, when it was (§6.6) — what
   * a noun-verb STRETCH reads. Empty for a selection made any other way; see
   * `EntitySpace`'s own note for when it is kept and when it is dropped.
   */
  get selectionWindows(): readonly SelectionWindow[] {
    return this.current.selectionWindows;
  }

  setSelection(ids: Iterable<EntityId>, windows?: readonly SelectionWindow[]): void {
    this.current.setSelection(this.withGroups(ids), windows);
    this.repaint();
  }

  addToSelection(ids: Iterable<EntityId>, windows?: readonly SelectionWindow[]): void {
    this.current.addToSelection(this.withGroups(ids), windows);
    this.repaint();
  }

  removeFromSelection(ids: Iterable<EntityId>): void {
    this.current.removeFromSelection(this.withGroups(ids));
    this.repaint();
  }

  clearSelection(): void {
    if (this.current.clearSelection()) this.repaint();
  }

  // --- queries ------------------------------------------------------------

  /**
   * Entities whose bounds intersect `b`, for render culling. Returns visible
   * entities only; broad-phase, so callers doing exact work must narrow further.
   */
  queryVisible(b: Bounds): Entity[] {
    return this.current.queryVisible(this.hooks, b);
  }

  /** Broad-phase cull against MODEL space specifically — what a viewport shows. */
  queryModelVisible(b: Bounds): Entity[] {
    return this.model.queryVisible(this.hooks, b);
  }

  /**
   * Broad-phase cull against the space the pane DRAWS (spec.md §9).
   *
   * The same answer as `queryVisible` everywhere except inside an activated
   * viewport, and that exception is the whole point: the sheet has to keep
   * drawing its title block and its windows while the commands are editing the
   * model. A renderer reading the EDIT space would make "activate" mean "hide
   * the sheet", which is the opposite of what §9 asks for.
   */
  queryDisplayVisible(b: Bounds): Entity[] {
    return this.displaySpace.queryVisible(this.hooks, b);
  }

  /**
   * Re-aim a viewport's window: its model-space target and its plot scale
   * (spec.md §9).
   *
   * ⚠ **Not undoable, and that is deliberate.** This is what a pan or a zoom
   * INSIDE an activated viewport does, and pan and zoom are not undoable
   * anywhere else in the program either — a wheel notch per undo step would bury
   * the drafting behind the navigating. What makes it safe to leave off the
   * stack is §9's other sentence: a LOCKED viewport refuses, which is the whole
   * reason VPLOCK exists, and until this method there was no gesture for it to
   * protect against.
   *
   * Written into the space the viewport LIVES in rather than through `replace`,
   * because with a viewport activated `current` is model space and `replace`
   * would move the window into the model.
   */
  setViewportWindow(id: EntityId, target: Point, scale: number): boolean {
    if (!(scale > 0)) return false;
    const space = this.displaySpace;
    const e = space.get(id);
    if (!e || e.type !== "viewport" || e.locked) return false;
    space.put({ ...e, target: { x: target.x, y: target.y }, scale });
    this.notify();
    return true;
  }

  /**
   * Topmost selectable entity within `tol` world units of `p` — a direct pick
   * (spec.md §3.1). `tol` comes from the screen-space pickbox mapped through the
   * camera, so the pick feel is constant at any zoom.
   */
  pick(p: Point, tol: number, skip?: ReadonlySet<EntityId>): Entity | null {
    return this.current.pick(this.hooks, p, tol, skip);
  }

  /**
   * Would a pick at `p` with tolerance `tol` find THIS entity, geometrically?
   *
   * `pick`'s own narrow phase for one entity — blocks and arrays refined
   * against what they draw, annotative sizes resolved — and nothing else: no
   * visibility, lock or filter, which `pick` has already applied to whatever is
   * being asked about. For §3.2's cycling (`overlapsExactlyAt`), which must ask
   * the picker's question rather than a second geometric one of its own.
   */
  hitsAt(entity: Entity, p: Point, tol: number): boolean {
    return this.hits(entity, p, tol);
  }

  /**
   * Narrow-phase hit test.
   *
   * A block reference is refined against the geometry it actually draws, which
   * `hitTest` cannot do — it has no definition table. Without this an L-shaped
   * block swallows every click inside its extents, including ones aimed at
   * whatever sits in its empty corner.
   */
  private hits(entity: Entity, p: Point, tol: number): boolean {
    // Resolved FIRST, so a 2.5 mm annotative label picks over the area it draws
    // over rather than over a 2.5-unit box nobody can see (§8.8).
    const e = this.displayed(entity);
    return this.hitsDrawn(e, p, tol);
  }

  /**
   * The narrow phase on an entity already resolved for display — and on the
   * PARTS of a reference or an array, which are resolved by their walks.
   *
   * ⚠ A text is hit in its OWN style (`textHitTest`): clicking any letter it
   * draws selects it, overflow included, and how wide a letter draws is the
   * style's to say — the same measure its extent is taken with.
   */
  private hitsDrawn(e: Entity, p: Point, tol: number): boolean {
    if (e.type === "blockref") {
      return blockRefHitTest(e, (id) => this.blockTable.get(id), p, tol, (part, q, t) =>
        this.hitsDrawn(part, q, t),
      );
    }
    if (e.type === "array") {
      // Refined against the ITEMS, and it matters more here than for a block:
      // an array's box is mostly empty, so a bounds-level hit would make a 10 by
      // 10 grid of small objects swallow every click in the rectangle round it.
      return this.arrayItems(e).some((item) => this.hitsDrawn(item, p, tol));
    }
    if (e.type === "text") return textHitTest(e, p, tol, this.textStyle(e.styleId));
    return hitTest(e, p, tol);
  }

  /** The crossing-selection counterpart, refined for the same reason. */
  private touches(entity: Entity, box: Bounds): boolean {
    const e = this.displayed(entity);
    if (e.type === "blockref") {
      return blockRefIntersectsBox(e, (id) => this.blockTable.get(id), box);
    }
    if (e.type === "array") {
      return this.arrayItems(e).some((item) => intersectsBox(item, box));
    }
    if (e.type === "text" || e.type === "table") {
      // Bounds-level, as `intersectsBox` is for both — but against the extent
      // they DRAW, in their own styles (`drawnBounds`), which is what the index
      // found them by. `intersectsBox` can see neither style, so a crossing over
      // a wide style's glyphs, or a cell word run out of its table, missed.
      const b = this.drawnBounds(e);
      return !(b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY);
    }
    return intersectsBox(e, box);
  }

  /** Window selection: fully enclosed only (spec.md §3.1). */
  pickWindow(box: Bounds): Entity[] {
    return this.current.pickWindow(this.hooks, box);
  }

  /** Crossing selection: enclosed OR touched (spec.md §3.1). */
  pickCrossing(box: Bounds): Entity[] {
    return this.current.pickCrossing(this.hooks, box);
  }

  /**
   * Re-derive an array's placements and its bounds cache.
   *
   * **A refusal keeps the last good placements**, which is the rule every
   * operation solid follows when its inputs stop working: a source shrunk until
   * a measured path array fits nothing should leave the array as it was, not
   * empty it mid-drag. The drafter finds out by running the command again, where
   * there is a prompt to say it in.
   *
   * The base point is re-derived from the SOURCES, so an array whose source was
   * moved through source edit follows it. That is a different thing from deriving
   * it on every read, which would let a source merely getting wider slide a whole
   * polar ring outward.
   */
  private rederiveArray(e: ArrayEntity): ArrayEntity {
    const sources = e.sourceIds
      .map((id) => this.get(id))
      .filter((s): s is Entity => s !== undefined);
    if (!sources.length) return e;

    const at = boundsCentre(sources.map((s) => entityBounds(s)));
    const path =
      e.params.kind === "path"
        ? (() => {
            const route = pathOf(this.get(e.params.pathId));
            return route ? { stations: route.points, closed: route.closed } : null;
          })()
        : null;
    const made = arrayPlacements(e.params, at, path);
    const placements = refusedPlacements(made) ? e.placements : made;
    const next: ArrayEntity = { ...e, at, placements };
    return { ...next, cachedBounds: itemsBounds(this.arrayItems(next), (item) => this.drawnBounds(item)) };
  }

  /**
   * An ARRAY's items as real geometry — every source at every placement.
   *
   * Here rather than on the entity because it needs the drawing: an array holds
   * its sources by id, exactly as a block reference holds its definition, and
   * this is the walk that resolves them. The results are TRANSIENT — never in the
   * entity table, never in the spatial index, never selectable.
   */
  /**
   * The parts a COMPOSITE entity draws as, or `null` if it is not one.
   *
   * ⚠⚠ **Written for the 3D pane, which drew neither.** `worldPathsOf` sends
   * everything but a solid through `flatten`, and `flatten` answers `[]` for a
   * composite — deliberately, because it means PRIMITIVE GEOMETRY. The 2D
   * renderer expands these before it strokes them (`entityRenderer.ts`); the 3D
   * pane passed raw entities, so **a block reference and an array drew nothing
   * at all.**
   *
   * ⚠ **`blockref` and `array` ONLY, and the omissions are a decision.** `text`,
   * `dimension`, `hatch`, `table`, `underlay` and `viewport` also flatten to
   * `[]`, and a wireframe view may legitimately not show annotation — **that is
   * a design question and not this defect.** Returning `null` for them says "not
   * a composite I expand", which is different from "has no geometry", and the
   * next reader cannot tell those apart from the code without this sentence.
   *
   * ⚠ It lives on `Drawing` because both expansions need lookups this holds —
   * `flattenBlockRef` a block table, `arrayItems` an entity table and a
   * transform — and `render3d` importing `Drawing` would be a cycle.
   *
   * ⚠⚠ **A block's parts on an OFF or FROZEN layer are not among them** — §7.1's
   * table, asked per part exactly as `entityRenderer.ts` asks it. The pane's
   * `drawing.visible` filter asks the REFERENCE's layer and nobody asked the
   * parts', so a door whose swing sat on a frozen layer lost the swing in plan
   * and kept it, shaded, in 3D. A layer-0 part is on the reference's layer by
   * now (`flattenBlockRef`), so layer 0's own state no longer hides it. The
   * pane's picking reads this too, so a hidden part cannot be clicked either —
   * what is drawn and what is picked stay one set. See `blockPartColours` for
   * the coloured path, which must agree.
   */
  parts3d(e: Entity): Entity[] | null {
    if (e.type === "blockref") {
      const lookup = (id: LayerId) => this.layersById.get(id);
      return flattenBlockRef(e, (id: BlockDefinitionId) => this.block(id)).filter((part) => {
        const l = lookup(part.layerId);
        return !l || layerVisible(l, lookup);
      });
    }
    if (e.type === "array") return this.arrayItems(e);
    return null;
  }

  arrayItems(e: ArrayEntity): Entity[] {
    return arrayItems(
      e,
      (id) => this.get(id),
      (source, offset, turn, about) => {
        const moved = translateEntity(source, offset.x, offset.y);
        if (!turn) return moved;
        // Turned about the item's OWN placed position, not about the array's
        // base point: a polar array's items each face the centre, and turning
        // them about a shared origin would swing them off their placements.
        return rotateEntity(moved, { x: about.x + offset.x, y: about.y + offset.y }, turn);
      },
    );
  }

  /**
   * §3.4's WPolygon, CPolygon and Fence: what an arbitrary path catches.
   *
   * Narrowed by the path's BOUNDING BOX first, so the R-tree still does the work
   * it does for a rectangular window and only the survivors pay for the polygon
   * test. A fence that runs the length of a drawing is no more expensive than a
   * window over the same span.
   */
  pickLasso(path: readonly Point[], mode: LassoMode, tolerance = 0.01): Entity[] {
    if (path.length < (mode === "fence" ? 2 : 3)) return [];
    const box = lassoBounds(path);
    const out: Entity[] = [];
    for (const e of this.current.pickCrossing(this.hooks, box)) {
      if (lassoCatches(e, path, mode, tolerance)) out.push(e);
    }
    return out;
  }

  /**
   * An entity's extent as it is DRAWN — with the tables only the drawing can
   * see, which `entityBounds` cannot.
   *
   * ⛔⛔ **ZOOM Extents and a plot's Fit framed a box text by its BOX, and a word
   * wider than its box draws past it** (found by driving, 2026-10-07: `ABC` in
   * a 160-pixel box, cut at `AB` on the saved PDF). The extent of everything
   * that draws a string is now the string's laid-out glyphs (`textExtent.ts`),
   * measured in the style it is set in:
   *
   * - **text** — its own text style: width factor, oblique, bold, family;
   * - **table** — its outline AND every cell's text, in the cell's style: a word
   *   longer than its column runs out of the side of the table, and a row sized
   *   by the row-height estimate can be shorter than what its text wraps to;
   * - **dimension** — its cached drawn box when it has one; one inside a block
   *   has none (the placing walk drops it), and is measured here instead, so a
   *   block's extent holds the number it draws;
   * - **block reference / array** — their cached boxes, which `derive` builds
   *   from their parts through this same function.
   *
   * ⚠ The argument is taken AS GIVEN: callers pass `displayed(e)` where the
   * annotation scale applies (model space, `extents`), as they always have.
   */
  drawnBounds(e: Entity): Bounds {
    switch (e.type) {
      case "text":
        return textBounds(e, this.textStyle(e.styleId));
      case "table": {
        let b = entityBounds(e);
        for (const cell of tableParts(e, this.tableStyleFor(e), this.textStyleOf).texts) {
          b = unionBounds(b, textBounds(cell, this.textStyle(cell.styleId)));
        }
        return b;
      }
      case "dimension": {
        if (e.cachedBounds) return entityBounds(e);
        const drawn = dimensionDrawnBounds(e, this.dimStyleFor(e), this.formatMeasurement, (id) =>
          this.textStyle(id),
        );
        return drawn ? unionBounds(entityBounds(e), drawn) : entityBounds(e);
      }
      default:
        return entityBounds(e);
    }
  }

  /**
   * Bounding box of all visible geometry, for ZOOM EXTENTS. Frozen layers are
   * excluded but layers that are merely Off still count (spec.md §7.1).
   */
  extents(): Bounds | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let any = false;
    for (const e of this.current.all()) {
      const l = this.layersById.get(e.layerId);
      if (l?.frozen) continue;
      // §5.9: construction lines are EXCLUDED. An infinite line has no extent to
      // zoom to, and everything derived from these bounds — the pick tolerance
      // among them — would become infinite with it.
      if (e.type === "xline") continue;
      // Sized as it is SEEN (§8.8), so ZOOM EXTENTS frames an annotative label
      // at the size it draws rather than at its paper size — and bounded by
      // what it DRAWS (`drawnBounds`), so a note overflowing its column is in it.
      const b = this.drawnBounds(this.displayed(e));
      /**
       * ⛔⛔ **THE `xline` CHECK ABOVE IS KEYED TO THE TOP-LEVEL TYPE, AND A
       * BLOCK LAUNDERS AN INFINITE ENTITY STRAIGHT PAST IT.**
       *
       * Measured on a real drawing: a block named `Basement` holding **9
       * XLINEs**, referenced three times. Each `blockref`'s bounds include its
       * expanded children, so `e.type === "xline"` never fires and the
       * infinities arrive here anyway:
       *
       * ```
       * extents()   { minX: -914.56, minY: NaN, maxX: NaN, maxY: NaN }
       * fitBounds   { scale: 1e-6 (shown as "0x"), offsetX: NaN, offsetY: NaN }
       * ```
       *
       * **ZOOM EXTENTS emptied the drawing and no amount of zooming or panning
       * brought it back.** §5.9's argument was right and its GUARD only covered
       * the case where the construction line is its own entity.
       *
       * ⚠ Tested for FINITENESS rather than for a list of types, deliberately.
       * A type list has to be revisited for `ray`, for a block inside a block,
       * and for whatever arrives next; "this entity claims to occupy an
       * unbounded region, so it cannot contribute to a box" needs revisiting
       * for nothing.
       */
      // ⚠ See `usableBounds`: finiteness alone let a misread 5.2e173 through
      // and blanked a real drawing.
      if (!usableBounds(b)) continue;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
      any = true;
    }
    /**
     * ⚠ **On a SHEET the paper is part of the extents**, and it is the only part
     * that is always there.
     *
     * §9's sheet is drawn at a known size around the origin, so ZOOM EXTENTS on a
     * layout should frame the page — with the drawing on it when there is one, and
     * on its own when there is not. Without this, clicking a brand-new sheet's tab
     * ran an extents that found NOTHING to frame, left the camera on the model's
     * and showed a page half off the side of the pane. Found by driving §9's tabs.
     *
     * ⚠ **It does not apply in MODEL space**, where there is no paper — and not
     * through an activated viewport either, because there `current` is the model
     * and §9's whole point is that commands mean the model.
     */
    const layout = this.layoutsById.get(this.activeSpaceId as string);
    if (layout && this.activeViewportId === null) {
      minX = Math.min(minX, 0);
      minY = Math.min(minY, 0);
      maxX = Math.max(maxX, layout.paper.width);
      maxY = Math.max(maxY, layout.paper.height);
      any = true;
    }
    return any ? { minX, minY, maxX, maxY } : null;
  }

  /**
   * The entities `extents()` had to leave out because their bounds are not
   * coordinates — §13.2's rule that a loss is reported where it is observable.
   *
   * ⚠⚠ **A SEPARATE PASS over the SAME predicate, deliberately.** `extents()`
   * is called on every pick and by nine other callers; threading a report
   * through its return would change all of them for a case that is empty on
   * every well-formed drawing. What must not differ is WHICH entities, and that
   * is why both ask `usableBounds` rather than each testing the rule.
   *
   * ⚠ Ids rather than a count, so a caller can say *which* object if it ever
   * wants to. `ZOOM Extents` says how many, because on a file this happens to
   * it is rarely one and a drafter cannot act on an id.
   */
  implausible(): EntityId[] {
    const out: EntityId[] = [];
    for (const e of this.current.all()) {
      const l = this.layersById.get(e.layerId);
      if (l?.frozen || e.type === "xline") continue;
      if (!usableBounds(this.drawnBounds(this.displayed(e)))) out.push(e.id);
    }
    return out;
  }
}

/**
 * The largest coordinate magnitude that can belong to a real drawing.
 *
 * ⚠⚠ **A JUDGEMENT, and labelled one because it is not a measurement.** What IS
 * measured sits either side of it: `vec.ts` exercises `lineLine` and
 * `closestOnSegment` at 1e3 through **1e12** and holds to one ulp across all
 * nine orders, so 1e12 is a coordinate this project treats as legitimate. And
 * past **2^53 (9.0e15)** consecutive integers stop being representable as
 * doubles, so a coordinate beyond it cannot name a distinct position in any unit
 * a drafter uses. 1e15 sits under that and three orders above the largest
 * exercised drawing — a billion kilometres, expressed in millimetres.
 *
 * ⚠ It is deliberately NOT `samePointAt`'s 4.5e6 representability floor. That
 * says where a flat tolerance stops being expressible, and `vec.ts` is explicit
 * that drawings legitimately run past it; this says where a number stops being a
 * coordinate at all. **Two different questions, and using the tighter one here
 * would refuse real drawings.**
 */
export const COORD_LIMIT = 1e15;

/**
 * Can this box contribute to an extents?
 *
 * ⛔⛔ **THE FINITENESS TEST WAS NOT ENOUGH, and a real file proved it.** Three
 * `blockref`s in the real `6200-004 GUEST ROOM.dwg` carry a misread insertion Y of
 * **-5.2e173** — which IS finite, sails through a `Number.isFinite` guard, and
 * makes the drawing's box 10^173 tall. `fitBounds` on that puts every real
 * object below a pixel: **the canvas comes up empty and no amount of zooming or
 * panning brings it back.** Reported 2026-09-09.
 *
 * ⚠⚠ That is the SAME failure the `xline` guard above was written for, and the
 * same sentence describes both. The fix chosen then tested for finiteness
 * *"because an entity claiming to occupy an unbounded region cannot contribute
 * to a box"* — right, and an entity claiming a merely ASTRONOMICAL region cannot
 * either, for exactly the reason the note gives.
 *
 * ⚠ Shared with {@link Drawing.implausible} so the box and the report cannot
 * disagree about which entities were left out — two predicates for one rule is
 * how a message comes to name a different set from the one that was excluded.
 */
export function usableBounds(b: Bounds): boolean {
  return (
    Number.isFinite(b.minX) &&
    Number.isFinite(b.minY) &&
    Number.isFinite(b.maxX) &&
    Number.isFinite(b.maxY) &&
    Math.abs(b.minX) <= COORD_LIMIT &&
    Math.abs(b.minY) <= COORD_LIMIT &&
    Math.abs(b.maxX) <= COORD_LIMIT &&
    Math.abs(b.maxY) <= COORD_LIMIT
  );
}

/**
 * ⚠ **Two sequences, not one** (DRIVE 10-19). Every document needs an id that is
 * never reused; only an UNTITLED one needs a `DrawingN`. They were one counter,
 * so a document that was never going to be called `DrawingN` — an IMPORT's tab,
 * named after its file, or one closed because the import failed — still used up
 * a number: Drawing1, two IMPORTs and a failed one, and NEW opened `Drawing5`.
 *
 * ⛔ And there is no registry of drawings here any more. A `drawings` map was
 * written by every `createDrawing` and read by nothing, and never pruned, so a
 * closed tab's drawing — a failed IMPORT's among them — stayed in it for the
 * session. The open documents are `state/documents.ts`'s, and only there.
 */
let documentSeq = 0;
let untitledSeq = 0;

/**
 * Create a new empty document's drawing, named like the conventional Drawing1
 * — or, given a `name`, named that and taking no number (see `untitledSeq`).
 *
 * `formatMeasurement` is injected by the shell, which owns the unit settings —
 * see the field's own note on why the engine does not read them itself.
 */
export function createDrawing(
  formatMeasurement?: (value: number, style: DimStyle, kind: "length" | "angle") => string,
  /**
   * §11.9's SHELL document — a drawing the window binds to when none is open.
   *
   * ⚠⚠ **It must not take a NUMBER**, and shipping without this made the first
   * drawing a drafter created `Drawing2`. The shell builds through the same
   * factory as a real document — which is what makes every panel work unchanged
   * — and the sequence counted it. Found by driving; nothing else can see a
   * name.
   *
   * ⚠ It gets `d0` / an empty name rather than a number of its own. The id is
   * outside the sequence so it can never collide, and the name is empty because
   * it has no surface: anywhere one appeared would be a bug, and a blank is what
   * would show it.
   */
  scaffolding = false,
  /**
   * The name a document has from the start, when it is going to be called after
   * something other than a number: the file an IMPORT or OPEN reads, a block
   * being edited. ⛔ Such a document takes NO number from `untitledSeq`.
   */
  name?: string,
  /**
   * The units the new drawing will be drawn in, which its first sheet is sized
   * for — see `freshDrawing`. The shell passes the session's, which is what a
   * new document takes on when it becomes active (`state/documents.ts`).
   */
  sheetUnit?: BaseUnit,
): Drawing {
  if (scaffolding) {
    const shell = new Drawing("d0", "");
    if (formatMeasurement) shell.formatMeasurement = formatMeasurement;
    return shell;
  }
  const id = `d${++documentSeq}`;
  return freshDrawing(id, name ?? `Drawing${++untitledSeq}`, formatMeasurement, sheetUnit);
}

/**
 * What a new DOCUMENT starts as — its identity scope and its first sheet —
 * without an id or a number from `createDrawing`'s sequences. `createDrawing`
 * is this plus those; a drawing that is built to be WRITTEN somewhere, never
 * opened, is this alone.
 *
 * ⛔ **The shipped templates are built here, not through `createDrawing`**
 * (DRIVE 10-19: the first drawing of a brand-new profile was `Drawing9`). Every
 * start builds the four templates once to hash them, and a first start builds
 * them again to write them; through `createDrawing` that took eight numbers, so
 * NEW opened `Drawing9` on a first start and `Drawing5` on every later one, and
 * left the eight registered as open drawings nobody could see. The shell
 * document's `Drawing2` (`scaffolding` above) was the same defect at one.
 */
export function freshDrawing(
  id: string,
  name: string,
  formatMeasurement?: (value: number, style: DimStyle, kind: "length" | "angle") => string,
  /**
   * ⚠ Inches when not said: the app's `DEFAULT_UNITS`, and what every fixture
   * built through here has always had. The shell says (`App.buildDocument`).
   */
  sheetUnit: BaseUnit = "inches",
): Drawing {
  const d = new Drawing(id, name);
  if (formatMeasurement) d.formatMeasurement = formatMeasurement;
  /**
   * ⚠⚠ **A NEW DOCUMENT IS SCOPED BEFORE ITS FIRST ID IS MINTED** — `spec.md`
   * §18.2's *"identity is the thing to fix FIRST"*, at the only moment that is
   * literally true of a drawing.
   *
   * Before this, a tag arrived at SHARE and `setAuthorTag` says outright that it
   * "does not renumber what is already there" — correct, and it means that in the
   * ordinary flow, where both drafters draw before they share, *everything* is
   * already there. Both minted unscoped `1`, `2`, `3`; a merge is keyed on the id;
   * one drafter's lines silently became the other's. See `mintAuthorTag`.
   *
   * ⚠ **HERE and not in the constructor**, for the reason the sheet below is here:
   * `new Drawing` builds the STRUCTURE and is what the file loader and every
   * fixture use. A loaded drawing's tag is the one in its file (`amdr.ts`), and a
   * fixture that wants a bare `"1"` is entitled to one.
   */
  d.setAuthorTag(mintAuthorTag());
  /**
   * ⚠ **A NEW DOCUMENT STARTS WITH A SHEET**, and this is the right seam for it.
   *
   * §13.1a plots a LAYOUT and refuses model space — a plot is a sheet, with a
   * size and a scale — so `PLOT` in a drawing with no layouts had nothing to do
   * and refused, naming `LAYOUT` as the fix. That refusal is correct and it is
   * still a dead end: the commonest thing a drafter wants to do with a fresh
   * drawing is print it, and other CAD programs hide the same rule by shipping
   * Layout1 and Layout2 with every new file, so nobody ever meets it.
   *
   * ⚠ **HERE rather than in the constructor**, and the distinction is the design:
   * `new Drawing` builds the STRUCTURE — it is what every test and the file
   * loader use, and a sheet appearing in a loaded `.amdr` or in a fixture would
   * be geometry nobody authored. `createDrawing` mints a new DOCUMENT, which is
   * the only place "what a drafter starts with" means anything.
   *
   * ⚠ **And it is not a MODIFICATION.** `addLayout` notifies, which sets the
   * dirty flag — so a drawing that had only just been created would prompt to
   * save on close. `markSaved` puts that back: nothing here is a change the
   * drafter made.
   */
  /**
   * ⛔⛔ **IN THE DRAWING'S UNITS** (DRIVE nd1). This added ARCH-D's raw `.size`
   * under a note that *"conversion belongs where a paper is CHOSEN"* — and for
   * a new document nothing ever chose one, so a millimetre drawing started on a
   * 36 × 24 mm sheet that PUBLISH wrote as a 102 × 68 pt page. A new drawing's
   * units are known when it is made (the session's, which it takes on when it
   * becomes active); NEW, which chooses other units AFTER the document exists,
   * re-sizes it with `sizeStarterSheet`.
   */
  d.addLayout("Sheet 1", defaultSheetIn(sheetUnit));
  d.markSaved();
  return d;
}

/**
 * Size a new document's STARTER sheet for `base` — what NEW does once the units
 * the drafter chose are applied, since the document existed before they were.
 *
 * ⚠ **Only the untouched starter**: the drawing's one sheet, empty, with no
 * setup of its own and the default paper in SOME unit. Anything else is a sheet
 * somebody chose — a template's, a file's — and is left exactly as it is.
 *
 * ⚠ It writes the layout directly, as `freshDrawing` does: there is nothing to
 * undo TO in a document that is still being made, and the caller marks it saved.
 */
export function sizeStarterSheet(d: Drawing, base: BaseUnit): void {
  const layouts = d.layouts();
  if (layouts.length !== 1) return;
  const sheet = layouts[0]!;
  if (sheet.space.count > 0 || sheet.pageSetup !== undefined || sheet.settings !== undefined) return;
  if (!isDefaultSheetPaper(sheet.paper)) return;
  d.setLayoutPaper(sheet.id, defaultSheetIn(base));
}

/** The centre of several boxes' union — an array's base point. */
function boundsCentre(all: readonly Bounds[]): Point {
  const minX = Math.min(...all.map((b) => b.minX));
  const maxX = Math.max(...all.map((b) => b.maxX));
  const minY = Math.min(...all.map((b) => b.minY));
  const maxY = Math.max(...all.map((b) => b.maxY));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/** The box round a set of entities, or undefined when there are none. */
function itemsBounds(
  items: readonly Entity[],
  boundsOf: (e: Entity) => Bounds = entityBounds,
): Bounds | undefined {
  if (!items.length) return undefined;
  const all = items.map((i) => boundsOf(i));
  return {
    minX: Math.min(...all.map((b) => b.minX)),
    minY: Math.min(...all.map((b) => b.minY)),
    maxX: Math.max(...all.map((b) => b.maxX)),
    maxY: Math.max(...all.map((b) => b.maxY)),
  };
}

/** The box round two boxes. */
function unionBounds(a: Bounds, b: Bounds): Bounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}
