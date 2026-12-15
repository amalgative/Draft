import { describe, expect, it } from "vitest";
import { NODE_TYPES } from "../engine/graph/nodeTypes";
import { NODE_GROUPS, groupKey, nodeGroup, paletteShelves } from "./nodePalette";
import { CATALOG } from "../i18n/catalog";

/**
 * §17.7's node palette is organised by DERIVING each node's shelf from its own
 * sockets (decided 2026-09-04). This checks the derivation, and it deliberately
 * does NOT pin which node lands where.
 *
 * ⚠⚠ **A membership table here would be a copy of the code, not a check on it.**
 * `nodeGroup` reads the sockets; a list in this file saying "rectangle goes in
 * curves" would have been written from the same reading in the same sitting, so
 * the two would agree whether or not either was right — and it would need
 * editing every time a node type was added, which is the maintenance burden the
 * derivation exists to remove. What is asserted instead is the RULE each shelf
 * stands for, which is a statement about sockets that a new node type either
 * satisfies or fails.
 *
 * The geometry-kernel session hit the same shape on 2026-09-04 from the other
 * side: a hand-written list of unfilletable solid kinds, and a test naming the
 * same six kinds the source did. It agreed with itself and was missing `cone`.
 */
describe("every node type lands on exactly one shelf", () => {
  it("covers all of NODE_TYPES, with nothing lost and nothing doubled", () => {
    const shelved = paletteShelves().flatMap((s) => s.types.map((d) => d.type));
    expect(shelved.slice().sort()).toEqual(
      NODE_TYPES.map((d) => d.type)
        .slice()
        .sort(),
    );
    // ⚠ The count is the thing a silent duplicate would show up in: a node type
    // matching two shelves would pass the set comparison above.
    expect(shelved).toHaveLength(NODE_TYPES.length);
    expect(new Set(shelved).size).toBe(NODE_TYPES.length);
  });

  it("⚠ the shelves are not vacuous — every one of them has something on it", () => {
    // A derivation that quietly sent all 26 to one shelf would satisfy the
    // coverage check above completely.
    const shelves = paletteShelves();
    expect(shelves.length).toBeGreaterThan(1);
    for (const s of shelves) expect(s.types.length).toBeGreaterThan(0);
    // And no shelf holds nearly everything, which is what a broken rule looks
    // like when it still leaves one or two behind.
    for (const s of shelves) expect(s.types.length).toBeLessThan(NODE_TYPES.length - 1);
  });

  it("keeps NODE_GROUPS' order, so the palette reads the same way every time", () => {
    const order = paletteShelves().map((s) => s.group);
    expect(order).toEqual(NODE_GROUPS.filter((g) => order.includes(g)));
  });
});

describe("each shelf's rule is true of everything on it", () => {
  const on = (group: string) => NODE_TYPES.filter((d) => nodeGroup(d) === group);
  const kinds = (s: readonly { kind: string }[]) => s.map((x) => x.kind);

  it("OUTPUT: hands nothing back, or hands back a solid", () => {
    for (const d of on("output")) {
      expect(
        d.outputs.length === 0 || d.outputs[0].kind === "solid" || d.outputs[0].kind === "surface",
        `${d.type} is on the output shelf`,
      ).toBe(true);
    }
  });

  it("VALUES: answers a number, an angle or a vector", () => {
    for (const d of on("values")) {
      expect(["number", "angle", "vector"], `${d.type}`).toContain(d.outputs[0].kind);
    }
  });

  it("POINTS: places something", () => {
    for (const d of on("points")) expect(d.outputs[0].kind, `${d.type}`).toBe("point");
  });

  it("CURVES: makes a curve and is NOT given one", () => {
    for (const d of on("curves")) {
      expect(d.outputs[0].kind, `${d.type}`).toBe("curve");
      expect(kinds(d.inputs), `${d.type} is fed a curve, so it modifies`).not.toContain("curve");
    }
  });

  it("MODIFY: is given a curve and hands one back", () => {
    for (const d of on("modify")) {
      expect(d.outputs[0].kind, `${d.type}`).toBe("curve");
      expect(kinds(d.inputs), `${d.type} makes a curve from no curve`).toContain("curve");
    }
  });

  it("⚠ CURVES and MODIFY between them hold every curve-maker", () => {
    // The two shelves are one question split in half, so a curve-producing node
    // that reached any OTHER shelf would mean the split had a hole in it.
    const curveMakers = NODE_TYPES.filter((d) => d.outputs[0]?.kind === "curve");
    for (const d of curveMakers) expect(["curves", "modify"], `${d.type}`).toContain(nodeGroup(d));
    expect(curveMakers.length).toBeGreaterThan(0);
  });
});

describe("the palette can be rendered in every language", () => {
  it("every shelf has a heading in the catalogue", () => {
    for (const g of NODE_GROUPS) {
      // ⚠ Read out of the CATALOGUE rather than through `t`, which falls back to
      // the key and would let a missing heading render as
      // "graphToolbar.group.curves" in the rail without failing anything.
      expect(groupKey(g) in CATALOG, `${groupKey(g)} is not in the catalogue`).toBe(
        true,
      );
    }
  });

  it("⚠ node type names are NOT translated — they are what NODEADD accepts", () => {
    // The buttons show `d.type` raw. A translated button would tell a French
    // drafter to ask for a node by a word the command's own parser rejects.
    for (const d of NODE_TYPES) {
      expect(`graphToolbar.type.${d.type}` in CATALOG).toBe(false);
    }
  });
});
