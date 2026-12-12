import { describe, expect, test } from "vitest";
import {
  frozenInViewport,
  isEmptyOverride,
  layerInViewport,
  lookupInViewport,
  overrideFor,
  vpFreezeState,
  withOverride,
} from "./vpOverride";
import { defaultLayers, type Layer } from "./layer";
import { makeViewportFields } from "./layout";
import { pt } from "../geometry/vec";

/**
 * §9's VPOVERRIDES, at the level where they are a data structure.
 *
 * §9's own sentence is the specification and the whole design: "**a per-viewport
 * override map layered over the global layer table, not a copy of it**". Every
 * test here is about that word — a patch tracks what it does not mention, and a
 * copy does not.
 */
const WALL: Layer = {
  ...defaultLayers()[0],
  id: "A-WALL",
  name: "A-WALL",
  color: "#00ff00",
  lineweight: 0.5,
};
const GRID: Layer = {
  ...defaultLayers()[0],
  id: "A-GRID",
  name: "A-GRID",
  color: "#8888ff",
  lineweight: 0.13,
};

/** A window with `A-WALL` overridden and `A-GRID` untouched — the control. */
const patched = (o = { frozen: true as boolean | undefined, color: "#ff0000" }) =>
  makeViewportFields(pt(0, 0), 10, 8, { layerOverrides: { "A-WALL": { ...o } } });

describe("a PATCH, not a copy", () => {
  test("an untouched layer comes back UNCHANGED, and identically so", () => {
    const v = patched();
    // Identity, not equality: this runs per entity per frame, and the whole
    // reason a patch beats a copy is that the common case costs nothing.
    expect(layerInViewport(v, GRID)).toBe(GRID);
  });

  test("an overridden layer keeps everything the patch does not mention", () => {
    // The property that makes it a patch: rename or re-linetype the layer and
    // the viewport follows, because it never stored those.
    const renamed = { ...WALL, name: "A-WALL-FULL", linetype: "Hidden", plot: false };
    const seen = layerInViewport(patched(), renamed);
    expect(seen.color).toBe("#ff0000");
    expect(seen.name).toBe("A-WALL-FULL");
    expect(seen.linetype).toBe("Hidden");
    expect(seen.plot).toBe(false);
    // And the layer itself is untouched — a patch that mutated the table would
    // leak one viewport's override into every other.
    expect(WALL.color).toBe("#00ff00");
  });

  test("overrides only what it says: colour without lineweight leaves the lineweight", () => {
    const v = makeViewportFields(pt(0, 0), 10, 8, {
      layerOverrides: { "A-WALL": { color: "#ff0000" } },
    });
    const seen = layerInViewport(v, WALL);
    expect(seen.color).toBe("#ff0000");
    expect(seen.lineweight).toBe(0.5);
    expect(seen.frozen).toBe(false);
  });

  test("...and the mirror: lineweight without colour leaves the colour", () => {
    // ⚠ Both ways round, because "only what it says" asserted one direction is
    // half a claim: a mutation dropping the LINEWEIGHT branch entirely lived
    // until this existed, since every other test set a colour.
    const v = makeViewportFields(pt(0, 0), 10, 8, {
      layerOverrides: { "A-WALL": { lineweight: 2 } },
    });
    const seen = layerInViewport(v, WALL);
    expect(seen.lineweight).toBe(2);
    expect(seen.color).toBe("#00ff00");
  });

  test("a viewport with NO map overrides nothing", () => {
    const plain = makeViewportFields(pt(0, 0), 10, 8);
    expect(layerInViewport(plain, WALL)).toBe(WALL);
    expect(frozenInViewport(plain, "A-WALL")).toBe(false);
    expect(overrideFor(plain, "A-WALL")).toBeUndefined();
    expect(overrideFor(null, "A-WALL")).toBeUndefined();
  });
});

describe("freezing", () => {
  test("freezes the layer it names and not its neighbour", () => {
    const v = patched();
    expect(frozenInViewport(v, "A-WALL")).toBe(true);
    expect(frozenInViewport(v, "A-GRID")).toBe(false);
  });

  test("an override that is NOT about freezing does not freeze", () => {
    // ⚠ The fixture above sets `frozen` and a colour together, so "this layer is
    // overridden" and "this layer is frozen here" are the same fact in it — a
    // mutation making ANY override freeze survived. A colour-only window tells
    // them apart, and it is the common case: recolouring a layer in one
    // viewport must not make it vanish from that viewport.
    const v = makeViewportFields(pt(0, 0), 10, 8, {
      layerOverrides: { "A-WALL": { color: "#ff0000" } },
    });
    expect(frozenInViewport(v, "A-WALL")).toBe(false);
  });

  test("a viewport cannot THAW a layer the drawing has frozen", () => {
    // §9 says "frozen in viewport 1, visible in viewport 2, and visible in model
    // space" — three states of a layer the DRAWING shows. It does not say a
    // window can resurrect one the drawing hides, and it must not: a frozen
    // layer is out of extents and regeneration everywhere, so a viewport
    // thawing it would draw geometry nothing else in the program accounts for.
    const globallyFrozen = { ...WALL, frozen: true };
    const v = makeViewportFields(pt(0, 0), 10, 8, {
      layerOverrides: { "A-WALL": { frozen: false } },
    });
    expect(layerInViewport(v, globallyFrozen).frozen).toBe(true);
    // And the same patch on a layer the drawing SHOWS leaves it showing.
    expect(layerInViewport(v, WALL).frozen).toBe(false);
  });

  test("`frozenInViewport` answers only for the VIEWPORT, never the drawing", () => {
    // ⚠ The trap this guards: repeating the global test here would make a
    // viewport that overrides nothing report every already-hidden layer as
    // frozen BY IT, and the renderer would then skip them twice for one reason.
    const plain = makeViewportFields(pt(0, 0), 10, 8);
    expect(frozenInViewport(plain, "A-WALL")).toBe(false);
  });
});

describe("the lookup handed to a renderer or a plotter", () => {
  test("patches what the base returns, and passes a miss through", () => {
    const base = (id: string) => [WALL, GRID].find((l) => l.id === id);
    const look = lookupInViewport(patched(), base);
    expect(look("A-WALL")?.color).toBe("#ff0000");
    expect(look("A-GRID")).toBe(GRID);
    // A layer the table does not have stays undefined rather than becoming a
    // fabricated one — the renderer's fallback appearance is the honest answer.
    expect(look("A-NOSUCH")).toBeUndefined();
  });
});

describe("editing the map keeps it SPARSE", () => {
  test("an empty patch is no patch at all", () => {
    expect(isEmptyOverride(undefined)).toBe(true);
    expect(isEmptyOverride({})).toBe(true);
    expect(isEmptyOverride({ frozen: false })).toBe(false);
    // A stored `frozen: false` is a real override — it says nothing, but it is
    // not absent — so `overrideFor` filters on the EMPTY test rather than on the
    // key existing.
    const v = makeViewportFields(pt(0, 0), 10, 8, { layerOverrides: { "A-WALL": {} } });
    expect(overrideFor(v, "A-WALL")).toBeUndefined();
  });

  test("MERGES: a key the caller does not mention keeps its value", () => {
    const one = withOverride(undefined, "A-WALL", { frozen: true });
    const two = withOverride(one, "A-WALL", { color: "#ff0000" });
    expect(two!["A-WALL"]).toEqual({ frozen: true, color: "#ff0000" });
  });

  test("an explicit undefined CLEARS that key and leaves the others", () => {
    const both = withOverride(
      withOverride(undefined, "A-WALL", { frozen: true }),
      "A-WALL",
      { color: "#ff0000" },
    );
    const thawed = withOverride(both, "A-WALL", { frozen: undefined });
    expect(thawed!["A-WALL"]).toEqual({ color: "#ff0000" });
    expect(Object.keys(thawed!["A-WALL"])).not.toContain("frozen");
  });

  test("the last override leaving takes the whole MAP with it", () => {
    // So a viewport returned to the drawing's layers is byte-identical to one
    // that never had an override — the rule every sparse field here follows.
    const one = withOverride(undefined, "A-WALL", { frozen: true });
    expect(withOverride(one, "A-WALL", { frozen: undefined })).toBeUndefined();
  });

  test("a second layer's override does NOT take the map with it", () => {
    // The pair that makes the test above about emptiness rather than about
    // "clearing removes the map".
    const two = withOverride(
      withOverride(undefined, "A-WALL", { frozen: true }),
      "A-GRID",
      { color: "#ff0000" },
    );
    const left = withOverride(two, "A-WALL", { frozen: undefined });
    expect(left).toEqual({ "A-GRID": { color: "#ff0000" } });
  });

  test("does not mutate the map it was given", () => {
    const one = withOverride(undefined, "A-WALL", { frozen: true })!;
    withOverride(one, "A-GRID", { color: "#ff0000" });
    expect(Object.keys(one)).toEqual(["A-WALL"]);
  });
});

describe("the Layers panel's VP column (spec.md §9)", () => {
  test("has nothing to say when no viewport is activated", () => {
    // There is no "this window" for a freeze to belong to — §9's space
    // activation is what names one, and other CAD programs grey their VP
    // columns for the same reason.
    expect(vpFreezeState(null, WALL)).toBe("unavailable");
    expect(vpFreezeState(undefined, WALL)).toBe("unavailable");
  });

  test("reports the two states it exists to toggle", () => {
    expect(vpFreezeState(patched({ frozen: true, color: "#ff0000" }), WALL)).toBe("frozen");
    expect(vpFreezeState(patched({ frozen: undefined, color: "#ff0000" }), WALL)).toBe("thawed");
    // ⚠ The control that keeps the first assertion about FREEZING: the same
    // window says nothing about the layer it does not override.
    expect(vpFreezeState(patched(), GRID)).toBe("thawed");
  });

  test("a layer the DRAWING freezes reports `global`, not `thawed`", () => {
    // ⚠ Checked BEFORE the override, and the order is the point: reported as
    // thawed, the column would offer a toggle that changes nothing a drafter can
    // see, because the drawing hides the layer everywhere.
    const globallyFrozen = { ...WALL, frozen: true };
    expect(vpFreezeState(patched(), globallyFrozen)).toBe("global");
    // Even when the window itself overrides it — the drawing's state wins the
    // REPORT, because it wins the picture.
    expect(vpFreezeState(patched({ frozen: true, color: "#ff0000" }), globallyFrozen)).toBe(
      "global",
    );
  });
});

describe("what a viewport WRITES", () => {
  test("an empty map is not stored at all", () => {
    const v = makeViewportFields(pt(0, 0), 10, 8, { layerOverrides: {} });
    expect(Object.keys(v)).not.toContain("layerOverrides");
  });

  test("a real map is COPIED in, so the caller cannot mutate it afterwards", () => {
    const source: Record<string, { frozen?: boolean }> = { "A-WALL": { frozen: true } };
    const v = makeViewportFields(pt(0, 0), 10, 8, { layerOverrides: source });
    delete source["A-WALL"];
    expect(frozenInViewport(v, "A-WALL")).toBe(true);
  });
});
