import { reportGraphEffects } from "./nodeCommands";
import { t, tPlural } from "../../i18n/t";
import { graphEdit } from "../../engine/commands/graphCommands";
import { joinPickedIds, pickedIds } from "../../engine/graph/nodeTypes";
import type { NodeGraph, NodeInstance } from "../../engine/graph/nodeGraph";
import type { CommandContext, CommandDef } from "../types";
import type { Drawing } from "../../engine/scene/drawing";

/**
 * §17's `pick` node, assigned from the DRAWING end (asked 2026-09-02: can an
 * object be assigned to a node through its properties?).
 *
 * ⚠⚠ **One command for three answers — an existing node, a new one, or none —
 * because they are one QUESTION.** "Which node reads these objects?" has those
 * three answers and a drafter chooses between them in one breath. Three commands
 * would make the Properties row a chooser that dispatches to a different command
 * per option, which is the shape §17.7 spent five commands avoiding for the
 * opposite reason: those five are five different THINGS, and these are one thing
 * with three answers. `LAYER`'s own `Set`/`New`/`Off` is the precedent.
 *
 * ⚠⚠ **It REFUSES a generated object, at the door.** `pick` refuses one at
 * evaluation as well, and both are needed rather than one: evaluation's refusal
 * is what catches an id that arrived through a text graph or a loaded file, and
 * this one is what stops a drafter creating the state at all — a refusal at
 * recompute time would wipe every generated entity in the drawing to explain a
 * mistake made by selecting two things and pressing a button.
 *
 * ⚠ **The Properties row is a DOOR onto this**, not a second implementation —
 * `GraphRail`'s rule and §11.1's. The row preselects the target and runs the
 * command, so the undo step, the refusals and the recompute are the ones a typed
 * `NODEPICK` gets.
 */

/**
 * The node a surface has already chosen — §3.4's noun-verb rule, `preselectBlock`'s
 * shape.
 *
 * ⚠ CONSUMED on read, so a preselection made for one click cannot fire on some
 * unrelated later `NODEPICK` typed at the prompt.
 */
let preselectedTarget: string | null = null;

/** Make a new pick node for the selection. */
export const NEW_PICK_NODE = "";
/**
 * Detach the selection from every pick node.
 *
 * ⚠ A leading space, so it can never collide with a node id — ids are
 * `[A-Za-z_][A-Za-z0-9_]*` in `graphText`'s notation and always will be, because
 * that is what a name has to be to appear on the left of an `=`.
 */
export const NO_PICK_NODE = " none";

export function preselectPickTarget(target: string): void {
  preselectedTarget = target;
}

const takePreselection = (): string | null => {
  const v = preselectedTarget;
  preselectedTarget = null;
  return v;
};

/** Every `pick` node in this graph, in graph order. */
export const pickNodes = (graph: NodeGraph): readonly NodeInstance[] =>
  graph.nodes.filter((n) => n.type === "pick");

/**
 * Which `pick` node reads EVERY one of these entities, or null.
 *
 * ⚠ Every one, not any: a row saying "n2" over a selection where only half the
 * objects are in `n2` would be a claim about the selection that is not true of
 * it — the rule the Properties panel's group name already follows.
 */
export function pickNodeHolding(
  graph: NodeGraph,
  ids: readonly string[],
): NodeInstance | null {
  if (!ids.length) return null;
  return (
    pickNodes(graph).find((n) => {
      const held = new Set(pickedIds(n.params.ids));
      return ids.every((id) => held.has(id));
    }) ?? null
  );
}

const nextPickId = (g: NodeGraph): string => {
  let n = g.nodes.length + 1;
  while (g.nodes.some((x) => x.id === `n${n}`)) n++;
  return `n${n}`;
};

/** The graph with `ids` assigned to `target`, or detached from every pick node. */
export function assignedGraph(
  graph: NodeGraph,
  ids: readonly string[],
  target: string,
): { graph: NodeGraph; id: string } {
  if (target === NO_PICK_NODE) {
    const gone = new Set(ids);
    return {
      graph: {
        nodes: graph.nodes.map((n) =>
          n.type === "pick"
            ? {
                ...n,
                params: {
                  ...n.params,
                  ids: joinPickedIds(pickedIds(n.params.ids).filter((x) => !gone.has(x))),
                },
              }
            : n,
        ),
        wires: graph.wires,
      },
      id: NO_PICK_NODE,
    };
  }

  if (target === NEW_PICK_NODE) {
    const id = nextPickId(graph);
    const node: NodeInstance = { id, type: "pick", params: { ids: joinPickedIds(ids) } };
    return { graph: { nodes: [...graph.nodes, node], wires: graph.wires }, id };
  }

  /**
   * ⚠ **REPLACES what the node reads rather than adding to it**, which is what
   * "assign these objects to that node" says and what keeps the operation
   * reversible: an appending version would have no way to remove one object
   * short of editing the text, and a drafter who assigned the wrong thing twice
   * would be left with a node reading four objects they never chose together.
   */
  return {
    graph: {
      nodes: graph.nodes.map((n) =>
        n.id === target ? { ...n, params: { ...n.params, ids: joinPickedIds(ids) } } : n,
      ),
      wires: graph.wires,
    },
    id: target,
  };
}

/** §17.3's stamp, read back — the objects a `pick` node may not read. */
const generated = (drawing: Drawing, ids: readonly string[]): string[] =>
  ids.filter((id) => drawing.get(id)?.generatedBy !== undefined);

async function assign(ctx: CommandContext): Promise<void> {
  const graph = ctx.drawing.nodeGraph();
  const existing = pickNodes(graph);
  const preselected = takePreselection();

  const sel = await ctx.getSelection({
    prompt: t("nodePick.prompt.select"),
    useExisting: true,
  });
  if (sel.kind !== "selection") return;
  const ids = sel.ids;

  const made = generated(ctx.drawing, ids);
  if (made.length) {
    ctx.echo(tPlural("nodePick.refuse.generated", made.length, { ids: made.join(", ") }), "error");
    return;
  }

  let target = preselected;
  if (target === null) {
    const res = await ctx.getString({
      prompt: existing.length
        ? t("nodePick.prompt.target", { nodes: existing.map((n) => n.id).join("/") })
        : t("nodePick.prompt.targetNone"),
      keywords: ["New", "None"],
      defaultValue: "New",
    });
    if (res.kind === "cancelled") return;
    if (res.kind === "keyword") {
      target = res.keyword === "None" ? NO_PICK_NODE : NEW_PICK_NODE;
    } else {
      const typed = res.value.trim();
      // ⚠ An empty answer is the DEFAULT, and `defaultValue` comes back as a
      // string rather than as the keyword it names.
      if (!typed || typed.toLowerCase() === "new") target = NEW_PICK_NODE;
      else if (typed.toLowerCase() === "none") target = NO_PICK_NODE;
      else if (!existing.some((n) => n.id === typed)) {
        ctx.echo(t("nodePick.refuse.notPick", { id: typed }), "error");
        return;
      } else target = typed;
    }
  } else if (
    target !== NEW_PICK_NODE &&
    target !== NO_PICK_NODE &&
    !existing.some((n) => n.id === target)
  ) {
    // ⚠ A preselection is answered by a surface reading the graph it renders,
    // and the drafter may have deleted the node between that render and the
    // click. Checked here rather than trusted, because the alternative is
    // writing an id into a node that no longer exists.
    ctx.echo(t("nodePick.refuse.notPick", { id: target }), "error");
    return;
  }

  if (target === NO_PICK_NODE && !existing.length) {
    ctx.echo(t("nodePick.refuse.noneToDetach"), "error");
    return;
  }

  const next = assignedGraph(graph, ids, target);
  const detaching = target === NO_PICK_NODE;
  const r = graphEdit(
    ctx.drawing,
    next.graph,
    // ⚠ The undo label written INLINE, which is every peer command's shape here
    // — see `NODEDISCONNECT` and `NODEMOVE` directly above. It is English and
    // unkeyed like all ~280 of them; `i18n.tail.test.ts` is where that debt is
    // tracked, and adding a keyed one here would freeze a translation into the
    // undo stack at the moment of the action.
    detaching ? "Detach from pick" : `Pick into ${next.id}`,
    next.id,
  );
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return;
  }
  ctx.history.execute(r.command);
  reportGraphEffects(ctx, r);
  // ⚠ Two calls rather than one echo of a ternary. `echoInventory` detects an
  // unkeyed echo by CALL FORM, and a ternary between two `tPlural`s reads to it
  // as an expression it cannot see the key in — it reported this file, which is
  // the guard being right about a shape rather than wrong about the strings.
  if (detaching) ctx.echo(tPlural("nodePick.echo.detached", ids.length));
  else ctx.echo(tPlural("nodePick.echo.assigned", ids.length, { id: next.id }));
}

export const nodePickCommand: CommandDef = {
  id: "graph.nodePick",
  title: "Node Pick",
  aliases: ["nodepick"],
  run: async (ctx) => void (await assign(ctx)),
};
