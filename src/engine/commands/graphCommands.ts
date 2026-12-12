import type { Command } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import { evaluateGraph, type EvalRefusal } from "../graph/evaluate";
import { nodeKey, type NodeGraph } from "../graph/nodeGraph";
import { drivenGraph } from "../system/systemParameters";

/**
 * One undoable graph edit (spec.md §17.5).
 *
 * §4.2's invariant holds without exception: **one command, one undoable step.**
 * §17.5: *"Moving a slider that regenerates four hundred entities is one step,
 * and rolling it back restores four hundred entities."*
 *
 * ⚠⚠ **The graph edit and the geometry it causes are ONE step, and that is the
 * whole reason this class exists rather than two.** Adding a node changes the
 * authored structure AND replaces every entity the graph makes; undoing one
 * without the other would leave a drawing whose geometry does not match its
 * graph — a state nothing else in the application can produce and nothing knows
 * how to repair.
 *
 * ⚠ §17.5 says no new mechanism is needed, and none is: this holds before/after
 * ENTITY SETS, which is what §4.5's stack already stores, plus the two graph
 * structures. Replay re-applies deltas rather than re-running node bodies, so a
 * step cannot drift when a node's meaning changes between sessions.
 */
export class GraphEditCommand implements Command {
  readonly label: string;
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly before: NodeGraph,
    private readonly after: NodeGraph,
    private readonly removed: readonly Entity[],
    private readonly added: readonly Entity[],
    label: string,
    detail?: string,
  ) {
    // ⚠ CANONICAL ENGLISH, like every other label here: it is appended to the
    // version log and written into a file other people open, so a French
    // drafter and an English colleague must see one word for one shared commit.
    this.label = label;
    if (detail !== undefined) this.detail = detail;
  }

  do(): void {
    this.drawing.setNodeGraph(this.after);
    if (this.removed.length) this.drawing.remove(this.removed.map((e) => e.id));
    if (this.added.length) this.drawing.addMany(this.added);
  }

  undo(): void {
    this.drawing.setNodeGraph(this.before);
    if (this.added.length) this.drawing.remove(this.added.map((e) => e.id));
    if (this.removed.length) this.drawing.addMany(this.removed);
  }
}

/**
 * Everything the graph currently has in the drawing — §17.3's `generatedBy`
 * read back.
 *
 * ⚠ By the `node:` NAMESPACE rather than by asking each node what it made. A
 * node that had to remember its own output would be a second record of the same
 * fact, and the one that already exists is on the entity, sparse, and survives
 * a save.
 */
export function generatedEntities(drawing: Drawing): Entity[] {
  return [...drawing.modelSpace().all()].filter((e) => e.generatedBy?.startsWith("node:"));
}

/**
 * Build the step that moves the drawing from its current graph to `next`.
 *
 * ⚠⚠ **Everything the graph made is REPLACED** — decided 2026-09-01. Not
 * reconciled: a generated entity takes a fresh id on every pass, which is
 * affordable exactly because §17.4 refuses editing generated geometry, so
 * nothing should be holding a reference across an evaluation. Reconciling would
 * need a matching rule per node type and would buy an identity nobody may use.
 *
 * Returns the refusal instead when the graph cannot run, so the caller reports it
 * and the drawing is left untouched — no half-applied edit.
 */
export function graphEdit(
  drawing: Drawing,
  next: NodeGraph,
  label: string,
  detail?: string,
):
  | { command: GraphEditCommand; truncated: readonly string[]; undrawn: number }
  | { refusal: EvalRefusal } {
  /**
   * ⚠⚠ **A system's bound inputs are written in BEFORE the graph runs, and the
   * written graph is what is stored** (*System Definition Spec* §3.3,
   * `drivenGraph`). The record is the one source of a driven input's value, so
   * a `NODESET` or a graph-text edit that typed another number there cannot
   * draw a system at a value its parameters do not hold. Storing the written
   * graph keeps the node editor showing the number the geometry was made with.
   * A drawing that is not a system gets `next` back untouched.
   */
  const driven = drivenGraph(next, drawing.system);
  const result = evaluateGraph(driven, {
    nextId: () => drawing.nextId(),
    layerId: drawing.activeLayer,
    // §17's `pick` — what the graph reads out of the drawing it is running in.
    lookup: (id) => drawing.get(id),
    // §17.2's escape from data trees — the definitions a `component` node may instance.
    definition: (id) => drawing.block(id),
  });
  if (result.refusal) return { refusal: result.refusal };
  return {
    command: new GraphEditCommand(
      drawing,
      drawing.nodeGraph(),
      driven,
      generatedEntities(drawing),
      result.entities,
      label,
      detail,
    ),
    truncated: result.truncated,
    /**
     * §17.3's loud empty, passed to the surface so it can SAY so.
     *
     * ⚠⚠ **This is the whole mitigation for the one risk the sink model
     * carries.** In the tool this is modelled on, forgetting to bake is the
     * commonest beginner failure, and its symptom is a graph that looks right
     * and draws nothing. Draft's answer is deliberately NOT an implicit sink —
     * that puts the ambiguity straight back — it is that a graph which computed
     * geometry and committed none reports it, with the count.
     */
    undrawn: result.undrawn,
  };
}

/**
 * §17.6's PROMOTION — a graph becomes a component definition, in one step.
 *
 * ⚠⚠ **MOVE, not copy** (decided 2026-09-01). The graph and the geometry it made
 * LEAVE the drawing and become the definition; a single reference is inserted
 * where the geometry was. That is what "promoted to" reads as, and it is the
 * version that is useful: the drafter's screen looks the same afterwards and the
 * thing is now reusable. Copying would leave two of everything and ask them to
 * erase one by hand.
 *
 * ⚠⚠ **A COMPOSITION, not a fifth copy of the restore machinery.** The entity
 * swap and the block-table row go through `RestoreCommand`, which `BLOCK`,
 * `VRESTORE`, `VMERGE` and the transport already share; all this adds is the
 * graph swap either side of it. Writing the table by hand here is what the note
 * on `BLOCK` warns against — four callers that do the identical thing, and a
 * fifth that drifts the moment any of them learns about another table kind.
 */
export class PromoteComponentCommand implements Command {
  readonly label: string;
  readonly detail?: string;

  constructor(
    private readonly drawing: Drawing,
    private readonly inner: Command,
    private readonly before: NodeGraph,
    private readonly after: NodeGraph,
    label: string,
    detail?: string,
  ) {
    this.label = label;
    if (detail !== undefined) this.detail = detail;
  }

  do(): void {
    /**
     * ⚠ **The order here is SYMMETRY, not a dependency, and it was written down
     * as a dependency first.** The comment said the graph must be emptied before
     * the reference lands "so that nothing regenerates into the space it is about
     * to occupy" — and a mutant that swapped the undo order passed every test,
     * which is how the claim was caught. `Drawing.setNodeGraph` assigns and
     * notifies; it does not evaluate. Nothing regenerates on either side.
     *
     * ⚠⚠ So this is a mirror kept deliberately — do the graph then the entities,
     * undo the entities then the graph — and it becomes LOAD-BEARING the day
     * setting a graph triggers a pass. Reading the order as already meaningful
     * is what would let that day arrive unnoticed.
     */
    this.drawing.setNodeGraph(this.after);
    this.inner.do();
  }

  undo(): void {
    this.inner.undo();
    this.drawing.setNodeGraph(this.before);
  }
}

/** The `node:` key for an id — re-exported so command files need one import. */
export { nodeKey };
