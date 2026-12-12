import type { Command } from "./history";
import type { Drawing } from "../scene/drawing";
import type { SystemDefinition } from "../system/systemDefinition";
import type { Entity } from "../scene/entity";
import type { NodeGraph } from "../graph/nodeGraph";
import { evaluateGraph, type EvalRefusal } from "../graph/evaluate";
import { drivenGraph } from "../system/systemParameters";
import { generatedEntities } from "./graphCommands";

/**
 * One undoable change to a `.amsys` system definition's RECORD.
 *
 * ⚠⚠ **The ordinary undo stack, and that is the spec's own rule** — §2.1:
 * *"Ordinary undo stack. Ordinary save."*, and §10 prohibits *"a second undo
 * stack for system editing"*. So a record change is a `Command` on the
 * drawing's own history like a layer rename, holding the record before and
 * after rather than a diff nobody can invert (the record is replaced whole —
 * `Drawing.setSystem`).
 *
 * ⚠ **No `versionDelta`, and that is a known gap, not an oversight.** §18's log
 * records entities and the name tables (`TableKind`); a system record is
 * neither, and teaching the log, the merge and VRESTORE a seventh table is its
 * own piece of work. `GraphEditCommand` is in the same position for §17's graph.
 * Until then UNDO reaches a record change and `VERSIONS` does not.
 */
export class SystemEditCommand implements Command {
  constructor(
    private readonly drawing: Drawing,
    private readonly before: SystemDefinition | null,
    private readonly after: SystemDefinition | null,
    /**
     * ⚠ CANONICAL ENGLISH, like every undo label — it goes into the version
     * log's vocabulary and a file other people open (`Command.label`).
     */
    readonly label: string,
  ) {}

  do(): void {
    this.drawing.setSystem(this.after);
  }

  undo(): void {
    this.drawing.setSystem(this.before);
  }
}

/**
 * **One flex — a system's current values changed, and the geometry they drive
 * regenerated — as ONE undoable step** (*System Definition Spec* §3.3: *"Editing
 * a value regenerates the geometry immediately"*).
 *
 * ⚠⚠ **The record, the graph and the entities move together, for
 * `GraphEditCommand`'s reason.** Undoing the value without the geometry it made
 * would leave a system whose panel says 1200 and whose rectangle is 900 — a
 * state nothing else can produce and nothing knows how to repair. §17.5's
 * bargain holds: before/after entity sets, so replay cannot drift.
 *
 * ⚠ The GRAPH is swapped too because a driven input's value is written into it
 * (`drivenGraph`), so the node editor shows the number the geometry was made
 * with — and an undo must put that number back with the rest.
 *
 * ⚠ No `versionDelta`, `SystemEditCommand`'s known gap and `GraphEditCommand`'s:
 * UNDO reaches a flex and `VERSIONS` does not.
 */
export class SystemFlexCommand implements Command {
  constructor(
    private readonly drawing: Drawing,
    private readonly before: SystemDefinition,
    private readonly after: SystemDefinition,
    private readonly graphBefore: NodeGraph,
    private readonly graphAfter: NodeGraph,
    private readonly removed: readonly Entity[],
    private readonly added: readonly Entity[],
    /** ⚠ CANONICAL ENGLISH (`Command.label`). */
    readonly label: string,
  ) {}

  do(): void {
    this.drawing.setSystem(this.after);
    this.drawing.setNodeGraph(this.graphAfter);
    if (this.removed.length) this.drawing.remove(this.removed.map((e) => e.id));
    if (this.added.length) this.drawing.addMany(this.added);
  }

  undo(): void {
    this.drawing.setSystem(this.before);
    this.drawing.setNodeGraph(this.graphBefore);
    if (this.added.length) this.drawing.remove(this.added.map((e) => e.id));
    if (this.removed.length) this.drawing.addMany(this.removed);
  }
}

/**
 * Build the step that moves a system to the record `after` — its new current
 * values — regenerating what its graph makes. Or the refusal, when the graph
 * cannot run at those values, and then NOTHING changes: a value that would not
 * regenerate is refused at the gesture, and the drafter keeps the system they had.
 *
 * ⚠⚠ **The ONE door every flex goes through** — `FLEX` at the command line, the
 * Parameters panel's value field, and anything that drives either. §3.3:
 * *"Nothing here is reachable only by clicking"*; a panel with its own path
 * would be the second implementation that rule exists to forbid.
 *
 * ⚠ A system with no graph changes only its record: there is nothing to
 * regenerate, and a parameter feeding only formulas is still a value to keep.
 */
export function flexEdit(
  drawing: Drawing,
  /** The record as it stands — the caller has asked `drawing.system` already. */
  before: SystemDefinition,
  after: SystemDefinition,
  label: string,
): { command: SystemFlexCommand; truncated: readonly string[] } | { refusal: EvalRefusal } {
  const graphBefore = drawing.nodeGraph();
  if (!graphBefore.nodes.length) {
    return {
      command: new SystemFlexCommand(drawing, before, after, graphBefore, graphBefore, [], [], label),
      truncated: [],
    };
  }
  const graphAfter = drivenGraph(graphBefore, after);
  const result = evaluateGraph(graphAfter, {
    nextId: () => drawing.nextId(),
    layerId: drawing.activeLayer,
    lookup: (id) => drawing.get(id),
    definition: (id) => drawing.block(id),
  });
  if (result.refusal) return { refusal: result.refusal };
  return {
    command: new SystemFlexCommand(
      drawing,
      before,
      after,
      graphBefore,
      graphAfter,
      generatedEntities(drawing),
      result.entities,
      label,
    ),
    truncated: result.truncated,
  };
}
