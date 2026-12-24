/**
 * Regeneration → the drawing (plan.md §4.3, B2).
 *
 * **NEW in Build.** `solve.ts` says what geometry the model *should* produce; this puts it
 * in the drawing and takes out what is no longer produced.
 *
 * ⚠ **A regeneration is ONE undo step, and it has to be**, because a wall is emitted
 * together with its neighbours: drawing a wall changes the geometry of every wall it joins
 * (§4.3). If the new wall and its neighbours' re-mitred faces were separate steps, one ⌘Z
 * would leave a corner solved against a wall that no longer exists.
 *
 * ⚠ **It writes through `ModifyEntitiesCommand` rather than `ctx.modify`, deliberately.**
 * Draft's §17.4 guard refuses edits to generated geometry — and this is *the generator*,
 * which is the one thing entitled to author its own output. Exactly the same exemption
 * `DETACH` needs, for the mirror-image reason. ⚠ **Nothing else in Build may take this
 * route**: if a second caller appears here, the question to ask is whether it is really a
 * generator, and the answer is almost certainly no.
 *
 * ⚠ **Detached geometry is left alone.** `DETACH` (§3.5) clears `generatedBy`, so a detached
 * face is invisible to the reconcile below and survives every later regeneration — which is
 * what makes detaching a way *out* rather than a delay.
 */

import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import type { Command } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import type { Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { elementOfEmitted } from "./solve";
import { BimRegenCache, type RegenCacheTelemetry } from "./regenCache";
import { applyViewGraphics, resolveView, type ResolvedGraphics } from "../views/query";
import { resolveScheduleColouring } from "../views/scheduleColour";
import {
  ensureBimState,
  notifyBimState,
  type BimDocumentState,
} from "../state/bimDocumentStore";
import { resolveViewPocheStyle, viewRefusal } from "../views/view";
import { annotateView } from "../views/annotate";
import { CD_MARKERS_OWNER, emitCdPlanMarkers } from "../views/cdMarkers";
import { projectBimSectionOrElevation } from "../views/sectionView";
import { ensureBimMaterialsOnDrawing, scheduleStatusMaterialId } from "./materials";
import { syncSlabBoundariesFromWalls } from "./pickWallsBoundary";
import { NOT_IN_DOCUMENT, type ColourStatus } from "../io/scheduleStatus";
import { setIssues } from "./issues";
import { GRAPH_NS } from "./ids";
import type { Issue } from "./issue";
import type { ElementModel, ModelSnapshot } from "./model";

/** What a sync did, for the command line and for §0.6. */
export interface SyncResult {
  added: number;
  changed: number;
  removed: number;
  /** One-time messages for the command line — see `RegenResult`'s note on the two channels. */
  reports: { elementId: string; reason: string }[];
  /** The standing issues this regeneration found, already published to the live set. */
  issues: Issue[];
}

/**
 * Every entity in the drawing that BUILD generated.
 *
 * ⚠ **Every namespace Build owns, not just `element:`.** Grids emit under `grid:` (§2.2), and a
 * reconcile that only looked for `element:` would leave a deleted grid's line in the drawing
 * for ever — the geometry would outlive its datum with nothing able to remove it.
 *
 * ⚠ It deliberately does NOT match `node:` or `block:`: those are Draft's own namespaces
 * (`spec.md` §17.1), and reconciling them here would delete another generator's output.
 */
function existingEmitted(drawing: Drawing): Entity[] {
  const mine = Object.values(GRAPH_NS).map((ns) => `${ns}:`);
  return [...drawing.modelSpace().all()].filter(
    (e) =>
      e.generatedBy !== undefined &&
      (e.generatedBy === CD_MARKERS_OWNER || mine.some((prefix) => e.generatedBy!.startsWith(prefix))),
  );
}

const regenCaches = new WeakMap<ElementModel, BimRegenCache>();

function regenCacheFor(model: ElementModel): BimRegenCache {
  let c = regenCaches.get(model);
  if (!c) {
    c = new BimRegenCache();
    regenCaches.set(model, c);
  }
  return c;
}

export function clearBimRegenCache(model: ElementModel): void {
  regenCaches.get(model)?.clear();
  regenCaches.delete(model);
}

/** Read lightweight telemetry for a model's incremental BIM regeneration cache. */
export function getBimRegenCacheStats(model: ElementModel): RegenCacheTelemetry {
  return regenCacheFor(model).telemetry();
}

/**
 * Bring the drawing in line with what the model produces.
 *
 * ⚠ **`ModifyEntitiesCommand` handles all three cases in one step**, and that is not a
 * coincidence — its `swap` already removes anything in `before` that `after` does not
 * mention, and adds anything new. Draft built that for its own array and solid regeneration,
 * which is the same problem: *re-derive a set of entities from a definition.* Reaching for
 * three separate commands here would have been three undo steps for one regeneration.
 */
/**
 * The view's graphics with §18.3's schedule colouring merged over them, or `null` when no
 * document is loaded.
 *
 * ⚠ Returns `null` rather than an empty map for "not colouring", so the caller can keep the
 * view's own map by identity instead of copying it on every regeneration — this runs on
 * every edit.
 */
function scheduleGraphics(
  state: BimDocumentState,
  model: ElementModel,
  viewGraphics: Map<string, ResolvedGraphics> | null,
): { graphics: Map<string, ResolvedGraphics>; statuses: Map<string, ColourStatus> } | null {
  const document = state.scheduleStatus;
  if (!document) return null;
  const colouring = resolveScheduleColouring(model, document, {
    date: state.scrubDate ?? undefined,
    colourUnknown: state.colourUnknown,
  });
  // ⚠ A document with no date colours NOTHING — `resolveScheduleColouring` returns an empty
  // map rather than choosing a moment. Returning null here keeps the view's own graphics
  // untouched in that case, instead of wiping them with an empty override set.
  if (colouring.graphics.size === 0) return null;
  const merged = new Map(viewGraphics ?? []);
  // ⚠ The schedule's colour replaces only the LINE COLOUR, so a view's line weight, linetype,
  // halftone and transparency survive underneath it. Overwriting the whole entry would make
  // enabling the colouring silently reset four other properties the view deliberately set.
  for (const [id, g] of colouring.graphics) merged.set(id, { ...merged.get(id), ...g });
  return { graphics: merged, statuses: colouring.statuses };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

export function syncEmitted(
  drawing: Drawing,
  model: ElementModel,
  label = "Regenerate",
  /**
   * Extra entities to remove in the SAME history entry (spec.md §5.4, §6.1).
   *
   * ⚠ **Exists for exactly one caller: ERASE on a mixed selection.** A drafter who selects a
   * detached line and a wall face and presses Delete must get **one** ⌘Z back, not two — and
   * without this the plain line would go through `ctx.erase` (one entry) and the wall through
   * a regeneration (another), so a single undo would restore half of what was deleted.
   *
   * ⚠ **NOT a general "remove these" hook.** These are entities the *caller* owns — plain
   * geometry, nothing `generatedBy` an element. Emitted geometry is removed by the model no
   * longer producing it, which is the whole point of the reconcile above; passing an emitted
   * entity here would delete it from the drawing while the model still emitted it, and the
   * next regeneration would put it back.
   */
  alsoRemove: readonly Entity[] = [],
): SyncResult {
  const state = ensureBimState(drawing, model);
  syncSlabBoundariesFromWalls(model);
  const before = existingEmitted(drawing);
  // ⚠ Captured BEFORE `regenerate`, because §3.6's mass associations write to the model
  // during the solve — so a snapshot taken afterwards would already include them and undo
  // would stop one step short.
  const beforeModel = state.lastSnapshot;
  // §11: the drawing shows the ACTIVE VIEW, or the whole model at full detail when there is
  // none. ⚠ The view is resolved here rather than inside `regenerate`, because `solve.ts` must
  // not learn what a filter is — it takes the ANSWER (which ids, what detail), never the
  // question. B7 with the dependency running the right way.
  const active = model.activeView();
  const contents = active
    ? resolveView(model, active, model.filters(), viewRefusal(active))
    : null;
  const isProjected2d =
    active !== null &&
    (active.type === "section" || active.type === "elevation") &&
    contents !== null &&
    !contents.refusal;

  const effectivePoche =
    active && (active.type === "plan" || active.type === "reflectedCeilingPlan" || active.type === "callout")
      ? resolveViewPocheStyle(active, model.project.cutPocheDefault)
      : "none";

  const regen = regenCacheFor(model).regenerateWithCache(
    model,
    active && contents && !contents.refusal
      ? {
          detailLevel: active.detailLevel,
          scale: active.scale,
          visible: new Set(contents.elements.map((e) => e.id)),
          cutRoles: contents.cutRoles,
          pocheStyle: effectivePoche,
          roomColorScheme: active.roomColorScheme,
        }
      : undefined,
  );
  const { issues, reports } = regen;
  const baseEntities = isProjected2d
    ? projectBimSectionOrElevation(
        model,
        active!,
        new Set(contents!.elements.map((e) => e.id)),
      )
    : regen.entities;
  const sched = scheduleGraphics(state, model, contents?.graphics ?? null);
  const rawAfter = isProjected2d
    ? baseEntities
    : contents && !contents.refusal
      ? applyViewGraphics(baseEntities, sched?.graphics ?? contents.graphics)
      : sched
        ? applyViewGraphics(baseEntities, sched.graphics)
        : baseEntities;
  const after =
    !isProjected2d && sched && sched.statuses.size > 0
      ? rawAfter.map((ent) => {
          if (ent.type !== "solid") return ent;
          const owner = elementOfEmitted(ent);
          const status = owner ? sched.statuses.get(owner) : undefined;
          if (!status || (status === NOT_IN_DOCUMENT && !state.colourUnknown)) return ent;
          const matId = scheduleStatusMaterialId(status);
          return matId ? ({ ...ent, material: matId } as Entity) : ent;
        })
      : rawAfter;

  // §13's annotation, emitted under the ACTIVE VIEW ONLY (B8). A dimension in a plan does not
  // appear in the 3D view — that is not a filter, it is what "view-owned" means.
  if (active && contents && !contents.refusal) {
    const annotated = annotateView(model, active);
    after.push(...annotated.entities);
    issues.push(...annotated.issues);
    const markers = emitCdPlanMarkers(model, active);
    after.push(...markers);
  }

  // ⚠ **Published on every regeneration, replacing the previous set** — B17's "derived, like a
  // view". A fixed join disappears because it is not recomputed, not because anything removed it.
  state.issues = [...issues];
  setIssues(issues);

  const beforeById = new Map(before.map((e) => [e.id, e]));
  const afterById = new Map(after.map((e) => [e.id, e]));

  let changed = 0;
  for (const [id, next] of afterById) {
    const prev = beforeById.get(id);
    if (prev && !deepEqual(prev, next)) changed += 1;
  }
  const added = [...afterById.keys()].filter((id) => !beforeById.has(id)).length;
  const removed = [...beforeById.keys()].filter((id) => !afterById.has(id)).length;

  const usedBimMaterials = new Set<string>();
  for (const ent of after) {
    if (ent.material) usedBimMaterials.add(ent.material);
  }
  ensureBimMaterialsOnDrawing(drawing, usedBimMaterials);

  const afterModel = model.snapshot();
  if (added || changed || removed || alsoRemove.length || beforeModel !== null) {
    historyFor(drawing).execute(
      new RegenerateCommand(
        drawing,
        // The caller's own entities ride along in the same swap: present before, absent after.
        [...before, ...alsoRemove],
        after,
        model,
        beforeModel,
        afterModel,
        label,
      ),
    );
  }
  state.lastSnapshot = afterModel;
  notifyBimState(drawing);
  return { added, changed, removed: removed + alsoRemove.length, reports, issues };
}

/**
 * Re-base the undo baseline onto `model` on `drawing` — call whenever the MODEL IS REPLACED.
 */
export function resetSyncBaseline(drawing?: Drawing, model?: ElementModel): void {
  if (!drawing) return;
  const state = ensureBimState(drawing, model);
  state.lastSnapshot = (model ?? state.model).snapshot();
}

/**
 * One regeneration as ONE undo step — the drawing **and** the model together.
 *
 * ⚠ **This is the fix for an undo that was a lie.** `ModifyEntitiesCommand` alone reverted the
 * *drawing* and left the *model*, so ⌘Z looked right and the next regeneration put the wall
 * back. §5.4 promises *"Undo restores both"*; before this, neither ⌘Z nor that sentence was
 * true of any element.
 *
 * ⚠ **One entry, not two.** A mixed change — a wall drawn beside a line erased — must not take
 * two ⌘Z, and `sync.ts`'s header already says why for the geometry alone: a partial undo leaves
 * a corner mitred against a wall that no longer exists. The model half has the same hazard and
 * a worse consequence.
 */
class RegenerateCommand implements Command {
  private readonly entities: ModifyEntitiesCommand;
  /**
   * Whether `do()` has run once already — i.e. whether this is a REDO.
   *
   * ⚠ **On the first run the model is ALREADY in the after state**, because `syncEmitted`
   * snapshotted it a line earlier. Restoring it there is not merely redundant: `restore()`
   * deep-clones, so it **replaces every element object in the model** and silently detaches
   * any reference a caller was still holding. A command that did
   * `const wall = model.element(id); syncEmitted(...); wall.parameters.x = 1` would then be
   * writing into an object the model had already discarded — an edit that vanishes, which B3
   * calls worse than a refusal.
   *
   * ⚠ **Found by a test that mutated a wall after syncing and watched the dimension keep
   * reading the old length.** It looked like a dimension bug and was an identity bug one layer
   * down. Redo still restores, because there the model genuinely is in the *before* state.
   */
  private applied = false;

  constructor(
    drawing: Drawing,
    before: Entity[],
    after: Entity[],
    private readonly model: ElementModel,
    private readonly beforeModel: ModelSnapshot | null,
    private readonly afterModel: ModelSnapshot,
    readonly label: string,
  ) {
    this.entities = new ModifyEntitiesCommand(drawing, before, after, label);
  }

  do(): void {
    this.entities.do();
    // ⚠ Restoring on REDO matters as much as on undo: a redo that put the geometry back
    // without the elements would leave a drawing whose next regeneration erased it again.
    // ⚠ But NOT on the first run — see `applied`. The model is already here, and restoring
    // would swap every element for a clone and detach the caller's references.
    if (this.applied) this.model.restore(this.afterModel);
    this.applied = true;
  }

  undo(): void {
    this.entities.undo();
    // ⚠ Null means this was the first regeneration of a freshly opened model, so there is no
    // earlier state to go back to. The entities are removed and the model is left alone —
    // which is correct, because the elements it holds are the ones the file arrived with.
    if (this.beforeModel) this.model.restore(this.beforeModel);
  }
}
