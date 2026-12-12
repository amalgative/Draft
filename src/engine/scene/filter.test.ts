import { describe, expect, it } from "vitest";
import { describeFilter, filtersFor, matchesFilter, selectBy, similarTo } from "./filter";
import { BY_LAYER, makeCircle, makeLine, type Entity } from "./entity";
import { pt } from "../geometry/vec";

/**
 * Selection filters (spec.md §14 gap 7).
 *
 * The claims worth testing are about what "similar" MEANS, since that is the
 * decision: too narrow and the command is useless on the drawings that need it,
 * too wide and it selects the whole sheet.
 */

const line = (id: string, layer = "0", color: string = BY_LAYER): Entity => ({
  ...makeLine(id, pt(0, 0), pt(1, 0), layer),
  color,
});
const circle = (id: string, layer = "0"): Entity => makeCircle(id, pt(0, 0), 1, layer);

describe("what counts as similar", () => {
  it("matches TYPE and LAYER", () => {
    const f = similarTo(line("a", "WALLS"));
    expect(matchesFilter(line("b", "WALLS"), f)).toBe(true);
    expect(matchesFilter(line("c", "DOORS"), f)).toBe(false);
    expect(matchesFilter(circle("d", "WALLS"), f)).toBe(false);
  });

  it("IGNORES colour, which is the decision that makes it useful", () => {
    // An object overridden red is still one of the doors. A filter that excluded
    // it would fail exactly on the drawings that need this command — the ones
    // where someone has been colouring things by hand.
    const f = similarTo(line("a", "WALLS", BY_LAYER));
    expect(matchesFilter(line("b", "WALLS", "#ff0000"), f)).toBe(true);
  });

  it("gives SEVERAL seeds several filters, not one wide one", () => {
    // A door and a window as seeds should find doors and windows — not
    // everything on either of their layers, which is what widening to
    // "type OR layer" would do.
    const seeds = [line("a", "WALLS"), circle("b", "DOORS")];
    const filters = filtersFor(seeds);
    expect(filters).toHaveLength(2);
    const pool = [
      line("1", "WALLS"),
      circle("2", "DOORS"),
      circle("3", "WALLS"), // a circle on WALLS matches NEITHER filter
      line("4", "DOORS"), // nor does a line on DOORS
    ];
    expect(selectBy(pool, filters).map((e) => e.id)).toEqual(["1", "2"]);
  });

  it("collapses seeds that imply the same filter", () => {
    const filters = filtersFor([line("a", "WALLS"), line("b", "WALLS"), line("c", "WALLS")]);
    expect(filters).toHaveLength(1);
  });

  it("keeps seeds apart when they share a TYPE but not a layer", () => {
    // Two lines on different layers are two filters. The earlier fixture differs
    // in BOTH type and layer, so it stays two however the filters are keyed —
    // it cannot tell a correct key from one that only looks at the type.
    const filters = filtersFor([line("a", "WALLS"), line("b", "DOORS")]);
    expect(filters).toHaveLength(2);
    const pool = [line("1", "WALLS"), line("2", "DOORS"), line("3", "GRID")];
    expect(selectBy(pool, filters).map((e) => e.id)).toEqual(["1", "2"]);
  });

  it("keeps seeds apart when they share a LAYER but not a type", () => {
    // And the other way round, for a key that only looks at the layer.
    const filters = filtersFor([line("a", "WALLS"), circle("b", "WALLS")]);
    expect(filters).toHaveLength(2);
    const pool = [line("1", "WALLS"), circle("2", "WALLS"), line("3", "DOORS")];
    expect(selectBy(pool, filters).map((e) => e.id)).toEqual(["1", "2"]);
  });
});

describe("a filter names only what it cares about", () => {
  it("matches everything when it names nothing", () => {
    expect(matchesFilter(line("a"), {})).toBe(true);
  });

  it("combines properties as AND", () => {
    // "Every red line on WALLS" is one selection, not three.
    const f = { type: "line" as const, layerId: "WALLS", color: "#ff0000" };
    expect(matchesFilter(line("a", "WALLS", "#ff0000"), f)).toBe(true);
    expect(matchesFilter(line("b", "WALLS", BY_LAYER), f)).toBe(false);
    expect(matchesFilter(line("c", "DOORS", "#ff0000"), f)).toBe(false);
    expect(matchesFilter(circle("d", "WALLS"), f)).toBe(false);
  });

  it("matches colour AS STORED, so ByLayer is its own value", () => {
    // Not resolved through the layer: a drafter asking for ByLayer objects means
    // the ones that inherit, not the ones that happen to look like the layer's
    // colour — and §7.1 makes those two different things.
    const f = { color: BY_LAYER };
    expect(matchesFilter(line("a", "0", BY_LAYER), f)).toBe(true);
    expect(matchesFilter(line("b", "0", "#ff0000"), f)).toBe(false);
  });

  it("selects nothing for NO filters at all", () => {
    // The opposite answer to an empty FILTER, which matches everything. No
    // filters means no seeds, and selecting the whole drawing then would be a
    // surprise — it falls out of `some` on an empty list rather than needing a
    // guard, which is why there is not one.
    expect(selectBy([line("a")], [])).toEqual([]);
    expect(selectBy([line("a")], [{}]).map((e) => e.id)).toEqual(["a"]);
  });
});

describe("describing a filter", () => {
  it("reads as what was matched", () => {
    expect(describeFilter({ type: "line", layerId: "WALLS" })).toBe("line, on layer WALLS");
    expect(describeFilter({})).toBe("everything");
  });
});
