import type { NodeGraph } from "../../graph/nodeGraph";
import { newSystemDefinition, type SystemDefinition, type SystemParameter } from "../systemDefinition";

/**
 * A FRAME system — *System Definition Spec* §12's S1 gate made literal: *"a
 * rectangle whose width is a parameter"*, extruded so §6.2's manifold check has
 * a body to look at.
 *
 * ⚠⚠ **Every number is distinct from every other**, so a value written into
 * the wrong input reads as a wrong number rather than as a coincidence: width
 * 900, height 2100, depth 50, and no two ranges share an end.
 *
 * ⚠ The ids are HANDLE-shaped and hyphenated (`a-1`) on purpose — what a
 * scoped drawing mints — so a formula has to bracket them (`[a-1]`), which is
 * the case a bare-name test would never reach.
 */
export function frameGraph(): NodeGraph {
  return {
    nodes: [
      { id: "n0", type: "number", params: { value: 0 } },
      { id: "n1", type: "number", params: { value: 900 } },
      { id: "n2", type: "number", params: { value: 2100 } },
      { id: "n3", type: "point", params: {} },
      { id: "n4", type: "point", params: {} },
      { id: "n5", type: "rectangle", params: {} },
      { id: "n6", type: "extrude", params: {} },
      { id: "n7", type: "number", params: { value: 50 } },
      { id: "n8", type: "draw", params: {} },
    ],
    wires: [
      { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "x" } },
      { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "y" } },
      { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "x" } },
      { from: { node: "n2", socket: "value" }, to: { node: "n4", socket: "y" } },
      { from: { node: "n3", socket: "point" }, to: { node: "n5", socket: "corner" } },
      { from: { node: "n4", socket: "point" }, to: { node: "n5", socket: "opposite" } },
      { from: { node: "n5", socket: "curve" }, to: { node: "n6", socket: "curve" } },
      { from: { node: "n7", socket: "value" }, to: { node: "n6", socket: "height" } },
      { from: { node: "n5", socket: "curve" }, to: { node: "n8", socket: "curve" } },
      { from: { node: "n6", socket: "solid" }, to: { node: "n8", socket: "solid" } },
    ],
  };
}

export const WIDTH: SystemParameter = {
  id: "a-1",
  name: "Width",
  kind: "length",
  scope: "instance",
  default: 900,
  range: { min: 300, max: 2400 },
  drives: "n1.value",
};
export const HEIGHT: SystemParameter = {
  id: "a-2",
  name: "Height",
  kind: "length",
  scope: "type",
  default: 2100,
  range: { min: 1800, max: 2700 },
  drives: "n2.value",
};
export const DEPTH: SystemParameter = {
  id: "a-3",
  name: "Depth",
  kind: "length",
  scope: "type",
  default: 50,
  range: { min: 25, max: 100 },
  drives: "n7.value",
};

export function frameSystem(parameters: readonly SystemParameter[] = [WIDTH, HEIGHT, DEPTH]): SystemDefinition {
  return {
    ...newSystemDefinition({ id: "0b7e5d3c-1111-4222-8333-444455556666", name: "Frame", category: "c1" }),
    parameters,
  };
}
