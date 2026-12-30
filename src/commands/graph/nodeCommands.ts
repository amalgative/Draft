import { t, tPlural } from "../../i18n/t";
import {
  GraphEditCommand,
  PromoteComponentCommand,
  generatedEntities,
  graphEdit,
} from "../../engine/commands/graphCommands";
import { freezeLayout } from "../../ui/graphLayout";
import { parseGraph } from "../../engine/graph/graphText";
import { extractParametricBimSpecs } from "../../engine/graph/bimBake";
import { buildRigFromEntities } from "../../engine/graph/parametricRig";
import { DeleteEntitiesCommand } from "../../engine/commands/entityCommands";
import { getBimCanvasHooks } from "../../state/bimCanvasHooks";
import { bus } from "../../ipc/bus";
import { RestoreCommand } from "../../engine/commands/restoreCommand";
import { tableRowOf } from "../../engine/version/versionLog";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { pt } from "../../engine/geometry/vec";
import {
  connectionRefusal,
  emptyGraph,
  type NodeGraph,
  type NodeInstance,
} from "../../engine/graph/nodeGraph";
import { nodeTypeOf, NODE_TYPES } from "../../engine/graph/nodeTypes";
import { graphParameters } from "../../engine/scene/componentRedeclare";
import { parameterDriving } from "../../engine/system/systemParameters";
import type { CommandContext, CommandDef } from "../types";

/**
 * §17's graph commands — one per editor GESTURE (spec.md §17.7).
 *
 * ⚠⚠ **FIVE commands, not one with keywords, and that reverses a decision made
 * earlier the same day.** The first version was a single `NODE` taking
 * `Add`/`Connect`/`Set`/`Delete`/`List`, on §16.3's precedent that Face and View
 * are OPTIONS of `UCS`. That precedent is real and it is not the one that
 * governs here: §17.7 names these five and gives the reason —
 *
 * > *"Every editor gesture is a registry command (§11.1)… Dragging a wire is one
 * > of them with the arguments filled in by the pointer, exactly as clicking the
 * > canvas answers `getPoint`. Without this the graph would be a large body of
 * > executable behaviour outside the registry, which is the one thing Phase 6 is
 * > protecting."*
 *
 * A keyword is not an id. With one command, "connect two nodes" is not
 * separately typeable, bindable, or reachable by anything driving Draft through
 * the registry — it is a branch inside a prompt sequence. That is precisely the
 * hole §17.7 exists to close, and it is why UCS's shape does not transfer: UCS's
 * options are ways of SAYING one thing, and these are five different things.
 *
 * ⚠ **The miss was mine and it was a reading one.** §17.0 to §17.6 and §17.9 were
 * read before the first version; §17.7 — the section that names the commands —
 * was the one skipped, because its heading said "the node editor" and no editor
 * was being built yet. A section names more than its title.
 *
 * ⚠ `NODEPROMOTE` is §17.6's and arrived WITH component graphs — 2026-09-01 —
 * rather than before them, on the rule §5.7's NODE snap wrote: a command with no
 * behaviour behind it is a defect, not a placeholder.
 *
 * ⚠ `NODELIST` is not in §17.7's list because it is not a gesture — it changes
 * nothing. It is here on `LIST` and `ID`'s precedent, and because until the
 * editor lands it is the only way to see what a graph holds.
 */

const gestureCommand = (
  id: string,
  title: string,
  aliases: readonly string[],
  run: (ctx: CommandContext) => Promise<void> | void,
): CommandDef => ({ id, title, aliases: [...aliases], run: async (ctx) => void (await run(ctx)) });

export const nodeAddCommand = gestureCommand("graph.nodeAdd", "Node Add", ["nodeadd"], add);
export const nodeConnectCommand = gestureCommand(
  "graph.nodeConnect", "Node Connect", ["nodeconnect"], connect,
);
export const nodeSetCommand = gestureCommand("graph.nodeSet", "Node Set", ["nodeset"], set);
export const nodeDeleteCommand = gestureCommand(
  "graph.nodeDelete", "Node Delete", ["nodedelete"], remove,
);
export const nodeListCommand = gestureCommand("graph.nodeList", "Node List", ["nodelist"], list);
export const nodePromoteCommand = gestureCommand(
  "graph.nodePromote", "Node Promote", ["nodepromote"], promote,
);
export const nodeMoveCommand = gestureCommand("graph.nodeMove", "Node Move", ["nodemove"], move);
export const nodeDisconnectCommand = gestureCommand(
  "graph.nodeDisconnect", "Node Disconnect", ["nodedisconnect"], disconnect,
);
export const nodeTextCommand = gestureCommand("graph.nodeText", "Node Text", ["nodetext"], fromText);
export const nodeComponentTextCommand = gestureCommand(
  "graph.componentText",
  "Component Graph Text",
  ["compgraphtext"],
  fromComponentText,
);
export const nodeBakeBimCommand = gestureCommand(
  "graph.bakeBim",
  "Bake Graph to BIM",
  ["graphbakebim", "bakebim"],
  bakeToBim,
);
export const nodeParameterizeCommand = gestureCommand(
  "graph.parameterize",
  "Parameterize Selection",
  ["parameterize", "paramrig"],
  parameterizeSelection,
);
export const nodeWindowCommand = gestureCommand(
  "graph.nodeWindow", "Node Graph Window", ["nodewindow", "graphwin"], openWindow,
);

/** Apply a new graph, reporting a refusal or a truncation rather than swallowing it. */
function apply(ctx: CommandContext, next: NodeGraph, label: string, detail?: string): boolean {
  const r = graphEdit(ctx.drawing, next, label, detail);
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return false;
  }
  ctx.history.execute(r.command);
  reportGraphEffects(ctx, r);
  return true;
}

/**
 * What an applied graph has to SAY about itself — §17.2's truncation and
 * §17.3's loud empty.
 *
 * ⚠⚠ **One function because there are FOUR doors into `graphEdit` and the
 * reports were in one of them.** `NODETEXT`, `NODEDISCONNECT` and `NODEPICK`
 * each call it directly rather than through `apply`, so a copy of these two
 * `if`s per site is three chances to omit one — and one had already been
 * omitted before this existed: **`NODEDISCONNECT` has never reported a
 * truncation.** Found by DRIVING the app and watching the loud empty not fire,
 * not by any test.
 *
 * ⚠ This is the shape this repo keeps paying for — a behaviour implemented at
 * one call site and believed to be a property of the feature. `echoInventory`'s
 * blindness to `session.ts` and the mask's `LIST` output were the same thing.
 */
export function reportGraphEffects(
  ctx: CommandContext,
  r: { truncated: readonly string[]; undrawn: number },
): void {
  // §17.2: *"a node reports when it truncated"*. Once per edit rather than once
  // per node, because a graph with three truncating nodes is one situation a
  // drafter fixes at its source, not three messages.
  if (r.truncated.length) {
    ctx.echo(t("node.echo.truncated", { nodes: r.truncated.join(", ") }));
  }
  /**
   * §17.3's LOUD EMPTY — geometry computed, none committed.
   *
   * ⚠⚠ **The single mitigation for the one risk the sink model carries.** In
   * the tool this is modelled on, forgetting to bake is the commonest beginner
   * failure and its symptom is a graph that looks right and draws nothing. §0.1
   * asks that a competent user understand within ten seconds what this is; a
   * silently empty drawing fails that outright. Draft's answer is NOT an
   * implicit sink — that would put the ambiguity back — it is this sentence.
   *
   * ⚠ It names the node TYPE to add, because "add a DRAW node" is an
   * instruction and "nothing was drawn" is only an observation.
   */
  if (r.undrawn > 0) {
    ctx.echo(tPlural("node.echo.undrawn", r.undrawn), "error");
  }
}

const nextNodeId = (g: NodeGraph): string => {
  let n = g.nodes.length + 1;
  while (g.nodes.some((x) => x.id === `n${n}`)) n++;
  return `n${n}`;
};

async function add(ctx: CommandContext): Promise<void> {
  const types = NODE_TYPES.map((d) => d.type);
  const res = await ctx.getString({
    prompt: t("node.prompt.type", { types: types.join("/") }),
  });
  if (res.kind !== "string") return;
  const raw = res.value.trim();
  const match = nodeTypeOf(raw) ?? NODE_TYPES.find((d) => d.type.toLowerCase() === raw.toLowerCase());
  if (!match) {
    ctx.echo(t("node.refuse.noType", { type: raw }), "error");
    return;
  }
  const type = match.type;
  const g = ctx.drawing.nodeGraph();
  const id = nextNodeId(g);
  const node: NodeInstance = { id, type, params: {} };
  if (apply(ctx, { nodes: [...g.nodes, node], wires: g.wires }, `Add ${type} node`, type)) {
    ctx.echo(t("node.echo.added", { id, type }));
  }
}

async function connect(ctx: CommandContext): Promise<void> {
  const g = ctx.drawing.nodeGraph();
  // ⚠ `from` and `to` are typed as `node.socket`, which is what LIST prints —
  // so the thing a drafter reads back is the thing they type in.
  const a = await ctx.getString({ prompt: t("node.prompt.from") });
  if (a.kind !== "string") return;
  const b = await ctx.getString({ prompt: t("node.prompt.to") });
  if (b.kind !== "string") return;

  const from = split(a.value);
  const to = split(b.value);
  if (!from || !to) {
    ctx.echo(t("node.refuse.socketForm"), "error");
    return;
  }
  const wire = { from, to };
  // §17.2's check AT THE GESTURE — the refusal names the reason, and the graph
  // is never left holding a wire that evaluation would choke on.
  // ⚠ Rendered where the echo is, not carried in from the engine — same reason
  // `EvalRefusal` is a key rather than a sentence.
  const why = connectionRefusal(g, nodeTypeOf, wire);
  if (why) {
    ctx.echo(t(why.key, why.params), "error");
    return;
  }
  if (apply(ctx, { nodes: g.nodes, wires: [...g.wires, wire] }, "Connect nodes")) {
    ctx.echo(t("node.echo.connected", { from: a.value.trim(), to: b.value.trim() }));
  }
}

/** `n1.value` → `{ node: "n1", socket: "value" }`, or null. */
function split(s: string): { node: string; socket: string } | null {
  const parts = s.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { node: parts[0], socket: parts[1] };
}

async function set(ctx: CommandContext): Promise<void> {
  const g = ctx.drawing.nodeGraph();
  const which = await ctx.getString({ prompt: t("node.prompt.which") });
  if (which.kind !== "string") return;
  const id = which.value.trim();
  const node = g.nodes.find((n) => n.id === id);
  if (!node) {
    ctx.echo(t("graph.refuse.noNode", { id }), "error");
    return;
  }
  const def = nodeTypeOf(node.type);
  const names = Object.keys({ ...(def?.params ?? {}) });
  if (!names.length) {
    ctx.echo(t("node.refuse.noParams", { type: node.type }), "error");
    return;
  }
  const name = await ctx.getString({ prompt: t("node.prompt.param", { names: names.join("/") }) });
  if (name.kind !== "string") return;
  const key = name.value.trim();
  if (!names.includes(key)) {
    ctx.echo(t("node.refuse.noParam", { type: node.type, name: key }), "error");
    return;
  }
  /**
   * ⚠⚠ **An input a SYSTEM's parameter drives is the parameter's, not this
   * command's** (*System Definition Spec* §3.3, `drivenGraph`). `graphEdit`
   * writes the record's value back over whatever is typed here, so accepting
   * it would be the silent refusal — the box that takes 5000 and shows 1200.
   * It is refused aloud, naming the parameter and the command that sets it,
   * as §3.2 has a derived parameter name its formula.
   */
  const owner = parameterDriving(ctx.drawing.system, g, `${id}.${key}`);
  if (owner) {
    ctx.echo(
      t("node.refuse.drivenBySystem", { node: id, name: key, parameter: owner.name.trim() || owner.id, command: "FLEX" }),
      "error",
    );
    return;
  }
  const v = await ctx.getValue({ prompt: t("node.prompt.value", { name: key }) });
  if (v.kind !== "value") return;

  const nodes = g.nodes.map((n) =>
    n.id === id ? { ...n, params: { ...n.params, [key]: v.value } } : n,
  );
  if (apply(ctx, { nodes, wires: g.wires }, `Set ${node.type} ${key}`, node.type)) {
    ctx.echo(t("node.echo.set", { id, name: key, value: String(v.value) }));
  }
}

async function remove(ctx: CommandContext): Promise<void> {
  const g = ctx.drawing.nodeGraph();
  const which = await ctx.getString({ prompt: t("node.prompt.which") });
  if (which.kind !== "string") return;
  const id = which.value.trim();
  if (!g.nodes.some((n) => n.id === id)) {
    ctx.echo(t("graph.refuse.noNode", { id }), "error");
    return;
  }
  // ⚠ Its WIRES go with it. A wire to a node that is not there is not a graph a
  // drafter can see the problem in, and the evaluator would treat the dangling
  // input as unwired — quietly authoring different geometry rather than failing.
  const next: NodeGraph = {
    nodes: g.nodes.filter((n) => n.id !== id),
    wires: g.wires.filter((w) => w.from.node !== id && w.to.node !== id),
  };
  const cut = g.wires.length - next.wires.length;
  if (apply(ctx, next, "Delete node")) {
    ctx.echo(tPlural("node.echo.deleted", cut, { id }));
  }
}

function list(ctx: CommandContext): void {
  const g = ctx.drawing.nodeGraph();
  if (!g.nodes.length) {
    ctx.echo(t("node.echo.empty"));
    return;
  }
  for (const n of g.nodes) {
    const def = nodeTypeOf(n.type);
    const params = { ...(def?.params ?? {}), ...n.params };
    // ⚠ KEYED, not composed here. The row looks like a format rather than prose
    // — `n1  circle  radius=5` — and the census was right to flag it anyway: the
    // ORDER of an id, a type and its settings is a sentence in some language,
    // and a `${a}  ${b}` in a command file is a sentence nobody can reorder.
    const shown = Object.entries(params).map(([k, v]) => `${k}=${v}`).join(" ");
    ctx.echo(t("node.echo.row", { id: n.id, type: n.type, params: shown }));
  }
  for (const w of g.wires) {
    ctx.echo(
      t("node.echo.wire", {
        from: `${w.from.node}.${w.from.socket}`,
        to: `${w.to.node}.${w.to.socket}`,
      }),
    );
  }
}

/**
 * §17.6 — the drawing's graph becomes a component definition, and the drawing
 * gets an instance of it.
 *
 * ⚠⚠ **MOVE, not copy** (decided 2026-09-01): the graph and its geometry LEAVE.
 * See `PromoteComponentCommand` for why, and for why the entity swap and the
 * table row go through the machinery `BLOCK` already uses rather than a copy.
 *
 * ⚠ **Every node parameter becomes a DECLARED parameter**, keyed `nodeId.param`
 * with its current value as the default. §17.6 says a component is *"a definition
 * with declared parameters"* and does not say who chooses them; declaring all of
 * them is the reading that leaves nothing unreachable. Narrowing what a drafter
 * is ASKED is `COMPPARAM`'s Hide, and editing the graph in `BEDIT` re-declares
 * the set — see `redeclareParameters`.
 */
async function promote(ctx: CommandContext): Promise<void> {
  const graph = ctx.drawing.nodeGraph();
  if (!graph.nodes.length) {
    ctx.echo(t("node.refuse.promoteEmpty"), "error");
    return;
  }
  /**
   * ⚠⚠ **A graph that PICKS cannot become a component**, and this is the one-way
   * door that would otherwise open. A definition is evaluated with no drawing —
   * see `componentContents` — because it is drawn at every reference and there is
   * no single drawing for it to read. Promoting a picking graph would therefore
   * produce a definition that refuses on every evaluation and falls back to the
   * geometry frozen at promotion time: a component that looks right, never
   * changes again, and gives no reason. Refusing here says the reason once, while
   * the graph is still editable.
   */
  const picking = graph.nodes.filter((n) => n.type === "pick");
  if (picking.length) {
    ctx.echo(
      tPlural("node.refuse.promotePicks", picking.length, {
        nodes: picking.map((n) => n.id).join(", "),
      }),
      "error",
    );
    return;
  }
  const made = generatedEntities(ctx.drawing);
  if (!made.length) {
    // ⚠ A graph that authors nothing is not a component. It would promote to a
    // definition drawing nothing, which is indistinguishable on screen from a
    // failed command — and PURGE would take it away again as an empty block.
    ctx.echo(t("node.refuse.promoteNothing"), "error");
    return;
  }
  const res = await ctx.getString({
    prompt: t("node.prompt.componentName"),
    // ⚠ VALIDATED rather than checked after, which is `BLOCK`'s shape and the
    // reason for it: a name already in use is a thing to say at the prompt,
    // where the drafter can type another one, not a refusal after the fact.
    validate: (v) => {
      const name = v.trim();
      if (!name) return t("block.validate.needsName");
      return ctx.drawing.blockByName(name) ? t("block.validate.nameTaken", { name }) : null;
    },
  });
  if (res.kind !== "string") return;
  const name = res.value.trim();

  /**
   * ⚠⚠ **The base point is the ORIGIN and the geometry keeps its coordinates**,
   * which is `BLOCK`'s own rule — a definition can be re-based later without
   * moving every reference to it — with the base chosen rather than asked for.
   *
   * It is not asked for because there is nowhere to answer. `NODEPROMOTE` is
   * invoked from the node pane, and that pane does not resolve `getPoint`: a
   * point prompt raised there would sit unanswerable until the drafter found
   * their way back to the drawing. The origin is also what keeps the screen
   * identical across the promotion, since a graph builds around it.
   */
  const base = pt(0, 0);
  const def: BlockDefinition = {
    // ⚠ The NAME as the id, which is what `BLOCK` does and what `PURGE`,
    // `INSERT` and the Blocks panel all look a definition up by.
    id: name,
    name,
    basePoint: base,
    // §17.8's round-trip rule one level up: these are what a reader that has
    // never heard of §17.6 draws, and what the Blocks panel previews without
    // evaluating anything.
    entities: made.map((e) => ({ ...e })),
    graph,
    // ⚠ The SAME walk `BCLOSE` re-declares with, so a component promoted and
    // one edited afterwards cannot disagree about what its parameters are.
    params: graphParameters(graph),
  };

  const ref: BlockRefEntity = {
    id: ctx.nextId(),
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(def.id, base),
  };

  ctx.history.execute(
    new PromoteComponentCommand(
      ctx.drawing,
      new RestoreCommand(
        ctx.drawing,
        { before: made, after: [ref] },
        { before: [], after: [tableRowOf("block", { ...def })] },
        `Promote ${name}`,
      ),
      graph,
      emptyGraph(),
      `Promote ${name}`,
      name,
    ),
  );
  ctx.echo(tPlural("node.echo.promoted", made.length, { name }));
}

/**
 * §17.7 — move a node in the editor.
 *
 * ⚠⚠ **A command, and the objection to that is worth answering.** A node's
 * position looks like view state, and `session.ts` deliberately keeps pan and
 * zoom OUT of the command system. The difference is that pan is not saved: a
 * node position is written to the file and a second drafter opening it sees the
 * arrangement the first one made. That makes it authored data, and §17.7 is
 * explicit that every editor gesture over authored data is a registry command or
 * the graph becomes "a large body of executable behaviour outside the registry".
 *
 * ⚠⚠ **It does NOT go through `graphEdit`, and that is the point of the
 * difference.** `graphEdit` evaluates and REPLACES every generated entity, which
 * §17.3 says takes a fresh id each pass. A move changes nothing the graph makes,
 * so running it through there would churn four hundred entity ids to record that
 * a box slid two inches — and anything holding an id across that would break for
 * a reason nobody could see on screen.
 */
async function move(ctx: CommandContext): Promise<void> {
  const graph = ctx.drawing.nodeGraph();
  if (!graph.nodes.length) {
    ctx.echo(t("node.echo.empty"));
    return;
  }
  const which = await ctx.getString({ prompt: t("node.prompt.which") });
  if (which.kind !== "string") return;
  const id = which.value.trim();
  if (!graph.nodes.some((n) => n.id === id)) {
    ctx.echo(t("graph.refuse.noNode", { id }), "error");
    return;
  }
  const to = await ctx.getPoint({ prompt: t("node.prompt.moveTo") });
  if (to.kind !== "point") return;

  // ⚠ FROZEN first — see `freezeLayout`. Until a graph has been arranged by
  // hand it has no positions at all, and placing one node would leave the rest
  // to be repacked around it.
  const frozen = freezeLayout(graph);
  const next: NodeGraph = {
    nodes: frozen.nodes.map((n) =>
      n.id === id ? { ...n, at: { x: to.point.x, y: to.point.y } } : n,
    ),
    wires: frozen.wires,
  };
  ctx.history.execute(
    new GraphEditCommand(ctx.drawing, graph, next, [], [], `Move ${id}`, id),
  );
  ctx.echo(t("node.echo.moved", { id }));
}

/**
 * §17.7 — replace the whole graph from its TEXT form.
 *
 * ⚠⚠ **This is the one graph command that replaces everything at once**, and it
 * goes through `graphEdit` for exactly that reason: unlike `NODEMOVE`, a text
 * edit can change what the graph MAKES, so the geometry must be regenerated and
 * the whole thing must be one undoable step. A drafter who pastes a graph and
 * dislikes it presses Ctrl+Z once.
 *
 * ⚠ **Refusals are reported and NOTHING is applied.** A half-applied text would
 * leave a graph that is neither what was there nor what was typed, and the
 * editor could not tell the drafter which.
 */
async function fromText(ctx: CommandContext): Promise<void> {
  const res = await ctx.getString({ prompt: t("graphText.prompt.text") });
  if (res.kind !== "string") return;

  const parsed = parseGraph(res.value);
  if ("problems" in parsed) {
    // ⚠ Each problem rendered where the echo is, from its KEY — the engine knows
    // why, the surface knows how to say it, and `echoInventory` can see the `t`.
    // ⚠ Two `ctx.echo(t(...))` calls rather than one with a ternary inside it.
    // `echoInventory` detects an unkeyed echo by CALL FORM, so an argument it
    // has to evaluate reads as unkeyed however thoroughly the content is keyed —
    // and it flagged this file for exactly that. The split is also plainer.
    for (const p of parsed.problems) {
      const why = t(p.key as never, p.params);
      if (p.line) ctx.echo(t("graphText.echo.atLine", { line: p.line, why }), "error");
      else ctx.echo(t(p.key as never, p.params), "error");
    }
    return;
  }

  const r = graphEdit(ctx.drawing, parsed.graph, "Graph text");
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return;
  }
  ctx.history.execute(r.command);
  reportGraphEffects(ctx, r);
  ctx.echo(tPlural("graphText.echo.applied", parsed.graph.nodes.length));
}

async function fromComponentText(ctx: CommandContext): Promise<void> {
  const nameRes = await ctx.getString({ prompt: t("graphText.prompt.componentName") });
  if (nameRes.kind !== "string" || !nameRes.value.trim()) return;
  const compName = nameRes.value.trim();

  const textRes = await ctx.getString({ prompt: t("graphText.prompt.text") });
  if (textRes.kind !== "string") return;

  const parsed = parseGraph(textRes.value);
  if ("problems" in parsed) {
    for (const p of parsed.problems) {
      const why = t(p.key as never, p.params);
      if (p.line) ctx.echo(t("graphText.echo.atLine", { line: p.line, why }), "error");
      else ctx.echo(t(p.key as never, p.params), "error");
    }
    return;
  }

  const existing = ctx.drawing
    .blocks()
    .find((b) => b.name.toLowerCase() === compName.toLowerCase());
  const before = existing
    ? { ...existing, entities: [...existing.entities], ...(existing.graph ? { graph: existing.graph } : {}) }
    : null;
  const nextDef: BlockDefinition = existing
    ? { ...existing, graph: parsed.graph }
    : {
        id: ctx.drawing.nextId(),
        name: compName,
        basePoint: pt(0, 0),
        entities: [],
        graph: parsed.graph,
      };
  const cmd = {
    label: t("cmd.graph.componentText.title"),
    do: () => ctx.drawing.setBlock(nextDef),
    undo: () => {
      if (before) ctx.drawing.setBlock(before);
      else ctx.drawing.deleteBlock(nextDef.id);
    },
  };
  ctx.history.execute(cmd);
  ctx.echo(
    t("graphText.echo.componentApplied", {
      name: nextDef.name,
      count: String(parsed.graph.nodes.length),
    }),
  );
}

function bakeToBim(ctx: CommandContext): void {
  const hooks = getBimCanvasHooks();
  if (!hooks?.bakeGraphToBim) {
    ctx.echo(t("graphBake.refuse.notBim"), "error");
    return;
  }
  const graph = ctx.drawing.nodeGraph();
  const specs = extractParametricBimSpecs(graph, {
    layerId: ctx.drawing.activeLayer,
    lookup: (id) => ctx.drawing.get(id),
    definition: (id) => ctx.drawing.block(id),
  });
  const totalSpecs =
    specs.walls.length +
    specs.floors.length +
    specs.columns.length +
    specs.beams.length +
    specs.roofs.length +
    specs.curtainWalls.length +
    specs.rooms.length;
  if (totalSpecs === 0) {
    ctx.echo(t("graphBake.refuse.empty"), "error");
    return;
  }
  const res = hooks.bakeGraphToBim(ctx.drawing, specs);
  if (!res) {
    ctx.echo(t("graphBake.refuse.notBim"), "error");
    return;
  }
  ctx.echo(
    t("graphBake.echo.baked", {
      walls: String(res.walls),
      floors: String(res.floors),
      columns: String(res.columns),
      beams: String(res.beams),
    }),
  );
  if (res.roofs + res.curtainWalls + res.rooms + res.updated + res.removed > 0) {
    ctx.echo(
      t("graphBake.echo.bakedExtra", {
        roofs: String(res.roofs),
        curtainWalls: String(res.curtainWalls),
        rooms: String(res.rooms),
        updated: String(res.updated),
        removed: String(res.removed),
      }),
    );
  }
}

async function parameterizeSelection(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({
    prompt: t("graphRig.prompt.select"),
    useExisting: true,
  });
  if (sel.kind !== "selection") return;
  const entities = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  const built = buildRigFromEntities(ctx.drawing.nodeGraph(), entities);
  if (built.convertedIds.length === 0) {
    ctx.echo(t("graphRig.refuse.noneEligible"), "error");
    return;
  }
  const delCmd = new DeleteEntitiesCommand(ctx.drawing, built.convertedIds);
  const r = graphEdit(ctx.drawing, built.graph, "Parameterize Selection");
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return;
  }
  ctx.history.execute({
    label: nodeParameterizeCommand.title,
    do: () => {
      delCmd.do();
      r.command.do();
    },
    undo: () => {
      r.command.undo();
      delCmd.undo();
    },
  });
  ctx.drawing.clearSelection();
  reportGraphEffects(ctx, r);
  bus.emit("panel:show", "nodegraph");
  ctx.echo(
    t("graphRig.echo.created", {
      count: String(built.convertedIds.length),
      nodes: String(built.addedNodes),
    }),
  );
}

/**
 * §17.7's node graph window, opened or closed — `NODEWINDOW`.
 *
 * ⚠⚠ **It exists because a menu item IS a command here.** The window could only
 * be reached by right-clicking the corner button and picking a row, which is
 * not typeable, not bindable, and not reachable by anything driving Draft
 * through the registry — §11.1's rule, and the same hole §17.7 closed for the
 * editor's gestures. It was requested on the Window menu, and a Window menu
 * item is a command id, so the menu could not have it until this did.
 *
 * ⚠ It EMITS rather than acting: whether the window is open is shell state, and
 * a command that had to read it would need the shell in the command layer. The
 * same split `3D` makes for the pane mode, for the same reason.
 */
function openWindow(ctx: CommandContext): void {
  bus.emit("graph:window", { documentId: ctx.drawing.id, open: "toggle" });
}

/**
 * §17.7 — remove a wire. The inverse of `NODECONNECT`, which had none.
 *
 * ⚠⚠ **Named by its INPUT end, and that is what makes one answer enough.** An
 * input takes at most one wire, so `n3.x` identifies exactly one; an output may
 * feed many, so naming the source end would be ambiguous and the command would
 * have to ask twice. `NODECONNECT` prompts from and to in that order for the
 * same reason read backwards.
 *
 * ⚠ Until this existed the only ways to undo a connection were `NODEDELETE` —
 * which takes the whole node and every wire touching it — or editing the text
 * form. Connect having a command and disconnect not having one was a hole
 * rather than a decision; §17.7 names five gestures and nobody asked what the
 * inverse of one of them was.
 */
async function disconnect(ctx: CommandContext): Promise<void> {
  const graph = ctx.drawing.nodeGraph();
  if (!graph.wires.length) {
    ctx.echo(t("node.echo.noWires"), "error");
    return;
  }
  const res = await ctx.getString({ prompt: t("node.prompt.disconnect") });
  if (res.kind !== "string") return;
  const to = split(res.value);
  if (!to) {
    ctx.echo(t("node.refuse.socketForm"), "error");
    return;
  }
  const wire = graph.wires.find((w) => w.to.node === to.node && w.to.socket === to.socket);
  if (!wire) {
    // ⚠ Named rather than silent. A drafter who typed the wrong end — the output
    // rather than the input — gets a message that says nothing is wired THERE,
    // which is the fact that tells them which end the command wants.
    ctx.echo(t("node.refuse.notWired", { socket: `${to.node}.${to.socket}` }), "error");
    return;
  }
  const next: NodeGraph = {
    nodes: graph.nodes,
    wires: graph.wires.filter((w) => w !== wire),
  };
  // ⚠ Through `graphEdit`, unlike `NODEMOVE`: removing a wire changes what the
  // graph MAKES — an unwired input is an empty list, so the node downstream
  // authors nothing — so the geometry must be regenerated in the same step.
  const r = graphEdit(ctx.drawing, next, `Disconnect ${to.node}.${to.socket}`);
  if ("refusal" in r) {
    ctx.echo(t(r.refusal.key, r.refusal.params), "error");
    return;
  }
  ctx.history.execute(r.command);
  reportGraphEffects(ctx, r);
  ctx.echo(
    t("node.echo.disconnected", {
      from: `${wire.from.node}.${wire.from.socket}`,
      to: `${to.node}.${to.socket}`,
    }),
  );
}
