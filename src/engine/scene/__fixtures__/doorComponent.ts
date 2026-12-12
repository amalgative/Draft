import type { BlockDefinition } from "../block";
import { makeLine } from "../entity";
import { pt } from "../../geometry/vec";

/**
 * A DOOR component with one parameter of every kind a node can hold — the
 * fixture `.amsys` §3.1's first slice is tested against.
 *
 * ⚠⚠ **Five parameters, and every one is there to be told apart from another.**
 * Three numbers (so "shown" and "the order they are asked in" are both
 * observable), one Yes/No and one text (so the owner's rule — numbers shown,
 * the rest hidden — has a case on each side of it). With numbers only, "hides
 * the non-numbers" and "hides nothing" would be the same run.
 *
 * ⚠ The width and height are wired to DIFFERENT sockets (`x` and `y`) so the
 * derived label can be seen to come from the wire and not from the key: every
 * number here is some node's `value`, and a label built from the key would call
 * them all "value".
 */
export function doorComponent(over: Partial<BlockDefinition> = {}): BlockDefinition {
  return {
    id: "Door",
    name: "Door",
    basePoint: pt(0, 0),
    // ⚠ STAMPED as the graph's (§17.3), which is what a stored copy of its
    // output is: an unstamped entity is one drawn BY HAND, and is drawn beside
    // the graph's output at every instance (D2).
    entities: [{ ...makeLine("d0", pt(0, 0), pt(36, 0), "0"), generatedBy: "node:draw_n5" }],
    graph: {
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "n1", type: "number", params: { value: 36 } },
        { id: "n2", type: "number", params: { value: 80 } },
        { id: "n3", type: "point", params: {} },
        { id: "n4", type: "point", params: {} },
        { id: "n5", type: "rectangle", params: {} },
        { id: "draw_n5", type: "draw", params: {} },
        { id: "n6", type: "gate", params: { on: true } },
        { id: "n7", type: "math", params: { op: "add" } },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "y" } },
        { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "x" } },
        { from: { node: "n2", socket: "value" }, to: { node: "n4", socket: "y" } },
        { from: { node: "n3", socket: "point" }, to: { node: "n5", socket: "corner" } },
        { from: { node: "n4", socket: "point" }, to: { node: "n5", socket: "opposite" } },
        { from: { node: "n5", socket: "curve" }, to: { node: "draw_n5", socket: "curve" } },
        { from: { node: "n4", socket: "point" }, to: { node: "n6", socket: "in" } },
      ],
    },
    // In the order `graphParameters` walks a graph: node by node.
    params: { "n0.value": 0, "n1.value": 36, "n2.value": 80, "n6.on": true, "n7.op": "add" },
    ...over,
  };
}
