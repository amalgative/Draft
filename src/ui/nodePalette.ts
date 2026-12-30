import { NODE_TYPES, type NodeType } from "../engine/graph/nodeTypes";
import type { StringKey } from "../i18n/catalog";

/**
 * How §17.7's node palette is organised (decided 2026-09-04).
 *
 * The palette was one row of 26 buttons across the top of the node editor, and
 * in the floating window the last of them — `Delete` — was already cut off at a
 * comfortable width. Narrower and the row loses node types silently, which is
 * the worst version of the failure: a button that is not there does not look
 * broken, it looks like a feature Draft does not have.
 *
 * ⚠⚠ **The group is DERIVED from the node's own signature, not declared.** A
 * hand-written table of "which node goes in which group" would be exactly the
 * second catalogue `GraphToolbar` already refuses to keep — it would be wrong the
 * first time a node type was added, and nothing would say so. Four rules over
 * the sockets classify all 26, and they classify the 27th too.
 *
 * ⚠ That also means this file cannot disagree with `NODE_TYPES`. It reads the
 * live definitions; there is no list here to fall behind. `nodePalette.test.ts`
 * checks the RULES hold rather than pinning the membership, because a table in a
 * test written from the same reading as the code is a copy of the code, and a
 * list checked against a copy of itself passes while both are wrong.
 */
export type NodeGroup = "values" | "points" | "curves" | "modify" | "output";

/** Fixed order, coarse to specific: make a number, place a point, draw a curve,
 *  change a curve, leave the graph. It is the order a graph is usually built in
 *  and therefore the order to read the palette in. */
export const NODE_GROUPS: readonly NodeGroup[] = ["values", "points", "curves", "modify", "output"];

/**
 * The catalogue key for a group's heading.
 *
 * ⚠ Spelled out rather than built as `` `graphToolbar.group.${g}` ``, which is
 * what this was first. §11's orphan-key guard scans source for catalogue keys as
 * LITERALS and reported all five as having no consumer — correctly, on its own
 * terms: a key assembled at run time is one a reader cannot grep for either.
 * `GraphWindow`'s `TAB_KEY` is the same shape for the same reason.
 *
 * ⚠ `Record<NodeGroup, ...>` so the compiler, not a reviewer, is what notices a
 * new group with no heading.
 */
const GROUP_KEY = {
  values: "graphToolbar.group.values",
  points: "graphToolbar.group.points",
  curves: "graphToolbar.group.curves",
  modify: "graphToolbar.group.modify",
  output: "graphToolbar.group.output",
  // ⚠ `satisfies` rather than an annotation: an annotation would widen these to
  // `string` and `t` takes the catalogue's key UNION, so every heading would
  // need a cast at the call site. This keeps both — the literal types and the
  // completeness check.
} as const satisfies Record<NodeGroup, string>;

export const groupKey = (g: NodeGroup) => GROUP_KEY[g];

/**
 * Literal localized descriptive labels for domain-specific parametric nodes.
 * Keeping every key literal ensures §11's orphan-key guard sees the consumer
 * and lets drafters search the node palette in their active language.
 */
const NODE_LABEL_KEYS: Readonly<Record<string, StringKey>> = {
  diagridPanel: "node.diagridPanel.label",
  quadPanelize: "node.quadPanelize.label",
  planarCheck: "node.planarCheck.label",
  panelUnfold: "node.panelUnfold.label",
  terrainMesh: "node.terrainMesh.label",
  gradePad: "node.gradePad.label",
  watershedFlow: "node.watershedFlow.label",
  roadAlignment: "node.roadAlignment.label",
  pvArrayLayout: "node.pvArrayLayout.label",
  pvYieldAnnual: "node.pvYieldAnnual.label",
  windRoseComfort: "node.windRoseComfort.label",
  utciThermalMap: "node.utciThermalMap.label",
  tierSeatingBowl: "node.tierSeatingBowl.label",
  sightlineCheck: "node.sightlineCheck.label",
  isovist2d: "node.isovist2d.label",
  acousticRayTrace: "node.acousticRayTrace.label",
};

export const nodeLabelKey = (type: string): StringKey | undefined => NODE_LABEL_KEYS[type];

const kindOf = (s: { kind: string } | undefined) => s?.kind;

/**
 * Which shelf a node type belongs on.
 *
 * The rules, in order, and each is a statement about what the node is FOR:
 *
 * 1. It hands nothing back, or hands back a solid or surface — it is the end of a chain.
 * 2. Its first output is a number, an angle or a vector — it answers a quantity,
 *    whatever it had to read to do that. `length` takes a curve and belongs here
 *    because what a drafter wants from it is the number.
 * 3. Its first output is a point — it places something.
 * 4. Otherwise it makes a curve, and whether it TAKES one separates the two
 *    halves that matter: a node fed a curve is changing that curve, and a node
 *    fed anything else is drawing a new one.
 */
export function nodeGroup(def: NodeType): NodeGroup {
  const out = kindOf(def.outputs[0]);
  if (def.outputs.length === 0 || out === "solid" || out === "surface") return "output";
  if (out === "number" || out === "angle" || out === "vector") return "values";
  if (out === "point") return "points";
  return def.inputs.some((i) => i.kind === "curve") ? "modify" : "curves";
}

/** `NODE_TYPES` split onto the shelves, in `NODE_GROUPS` order, empties dropped. */
export function paletteShelves(): { group: NodeGroup; types: NodeType[] }[] {
  return NODE_GROUPS.map((group) => ({
    group,
    types: NODE_TYPES.filter((d) => nodeGroup(d) === group),
  })).filter((s) => s.types.length > 0);
}
