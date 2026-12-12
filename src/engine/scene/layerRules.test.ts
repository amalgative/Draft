import { CATALOG } from "../../i18n/catalog";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYER_ID,
  findLayerNamed,
  layerDeleteRefusal,
  makeLayer,
  newLayer,
  newLayerRefusal,
  nextLayerName,
} from "./layer";
import { Drawing } from "./drawing";
import { makeLine } from "./entity";
import { pt } from "../geometry/vec";

/**
 * The rules the LAYER command and the Layers panel BOTH ask (spec.md §7.1, §11.4).
 *
 * ⚠⚠ **The delete rules were written TWICE and did not agree.**
 * `Drawing.deleteLayer` enforced four; `LAYER Delete` probed with its own copy
 * that carried a FIFTH — layer 0 — and worded the shared four differently. So
 * **`Drawing.deleteLayer` would delete layer 0** whenever it happened to be
 * empty and not current, which is every path that is not the LAYER command.
 * Nothing had ever asked it to, so nothing failed and no test could fail.
 *
 * This is the third instance in one session of a rule stated in two places with
 * each reader correct, after §11.3's default surface and §6.11's grip roles.
 * What is asserted here is the property that stops it recurring: one function
 * holds the rule, and the method a caller reaches for gives that function's
 * answer.
 */

/** A drawing with the given extra layers, layer 0 left current and empty. */
function drawingWith(...names: string[]): Drawing {
  const d = new Drawing("d", "D");
  for (const n of names) d.addLayer(makeLayer(n));
  return d;
}

describe("why a layer cannot be deleted", () => {
  it("⚠ refuses LAYER 0 even when it is empty and not current", () => {
    // The rule `Drawing.deleteLayer` did not have. Layer 0 is what every entity
    // falls back to and what block geometry inherits from (§7.4) — its existence
    // is part of the format's meaning, which is the same reason RENAME reserves
    // it.
    const d = drawingWith("Walls");
    d.setActiveLayer("Walls");
    expect(layerDeleteRefusal(d, DEFAULT_LAYER_ID)).toMatch(/layer 0/i);
  });

  it("refuses the CURRENT layer, whichever it is", () => {
    const d = drawingWith("Walls");
    d.setActiveLayer("Walls");
    expect(layerDeleteRefusal(d, "Walls")).toMatch(/current/);
  });

  it("refuses a layer that still holds objects, and COUNTS them", () => {
    const d = drawingWith("Walls");
    d.add(makeLine("l1", pt(0, 0), pt(1, 0), "Walls"));
    expect(layerDeleteRefusal(d, "Walls")).toMatch(/1 object\./);
    d.add(makeLine("l2", pt(0, 1), pt(1, 1), "Walls"));
    // Plural, because "it still holds 2 object." is the kind of thing a drafter
    // reads as a half-finished application.
    expect(layerDeleteRefusal(d, "Walls")).toMatch(/2 objects\./);
  });

  it("refuses the last layer standing, before anything else", () => {
    // A drawing with one layer has it current AND it is layer 0, so all three
    // rules apply; the one that answers is the one about the DRAWING, because
    // that is the one a drafter can do nothing about.
    const d = new Drawing("d", "D");
    expect(layerDeleteRefusal(d, DEFAULT_LAYER_ID)).toMatch(/at least one layer/);
  });

  it("allows an empty, non-current layer that is not 0", () => {
    const d = drawingWith("Walls");
    expect(layerDeleteRefusal(d, "Walls")).toBeNull();
  });

  it("⚠ refuses a layer that is not there, and SAYS WHICH", () => {
    /**
     * ⚠⚠ The message was *"No such layer."* and this line matched it. Four
     * callers were passing a `name` it never used, and **this site passed none
     * at all** — so naming the layer required fixing here too, or it would have
     * rendered literal braces. Found by `placeholdersAgree`, which compares what
     * a message asks for against what its callers pass.
     *
     * ⚠ Read from the CATALOGUE rather than retyped, so a future rewording moves
     * this test with it instead of leaving it matching a sentence Draft no
     * longer says.
     */
    const said = layerDeleteRefusal(drawingWith(), "Nope");
    expect(said).toBe(CATALOG["layer.refuse.noSuchLayer"].replace("{name}", "Nope"));
    expect(said).toContain("Nope");
  });
});

describe("the METHOD gives the RULE's answer", () => {
  /**
   * The property that keeps them from drifting again.
   *
   * Not "deleteLayer refuses layer 0" — that is one case, and one case is what
   * the old arrangement passed. Every refusal `layerDeleteRefusal` can produce is
   * checked against what `deleteLayer` actually does, so a fifth rule added to
   * one and not the other fails here rather than in a drawing.
   */
  /** Each case builds its OWN drawing, or half of them describe the same one. */
  const populated = (): Drawing => {
    const d = drawingWith("Walls", "Spare");
    d.setActiveLayer("Walls");
    d.add(makeLine("l1", pt(0, 0), pt(1, 0), "Walls"));
    return d;
  };

  const cases: [what: string, setUp: () => [Drawing, string]][] = [
    ["the last layer standing", () => [new Drawing("d", "D"), DEFAULT_LAYER_ID]],
    ["the current layer", () => [populated(), "Walls"]],
    ["a layer holding objects", () => [populated(), "Walls"]],
    [
      "layer 0 when it is neither current nor occupied",
      () => {
        const d = drawingWith("Walls");
        d.setActiveLayer("Walls");
        return [d, DEFAULT_LAYER_ID];
      },
    ],
    ["an absent layer", () => [populated(), "Nope"]],
    ["a deletable layer", () => [populated(), "Spare"]],
  ];

  for (const [what, setUp] of cases) {
    it(`agrees about ${what}`, () => {
      const [d, id] = setUp();
      const expected = layerDeleteRefusal(d, id);
      const before = d.layers().length;
      expect(d.deleteLayer(id)).toBe(expected);
      // And the refusal is REAL: a refused delete removes nothing.
      expect(d.layers().length).toBe(expected ? before : before - 1);
    });
  }
});

describe("naming a new layer", () => {
  it("refuses an empty name and a duplicate, case-insensitively", () => {
    const layers = drawingWith("Walls").layers();
    expect(newLayerRefusal(layers, "")).toMatch(/needs a name/);
    expect(newLayerRefusal(layers, "   ")).toMatch(/needs a name/);
    // §2.1's rule everywhere else: `WALLS` and `walls` are one layer, or they are
    // one name to every consumer and two to the table.
    expect(newLayerRefusal(layers, "walls")).toMatch(/already exists/);
    expect(newLayerRefusal(layers, "Doors")).toBeNull();
  });

  it("names the clash as it is SPELLED, not as it was typed", () => {
    // "A layer named "walls" already exists" would send a drafter looking for a
    // row that reads `Walls`.
    expect(newLayerRefusal(drawingWith("Walls").layers(), "WALLS")).toContain('"Walls"');
  });

  it("suggests the first free LayerN", () => {
    expect(nextLayerName(drawingWith().layers())).toBe("Layer1");
    expect(nextLayerName(drawingWith("Layer1", "Layer2").layers())).toBe("Layer3");
    // Skipping a gap would be tidier and would surprise someone who deleted
    // Layer2 and expects it back.
    expect(nextLayerName(drawingWith("Layer1", "Layer3").layers())).toBe("Layer2");
    // Case-insensitively, since that is what "already exists" means here.
    expect(nextLayerName(drawingWith("LAYER1").layers())).toBe("Layer2");
  });

  it("makes a layer that looks like the one already there", () => {
    // A drafter's layer takes layer 0's colour; an IMPORT's takes `makeLayer`'s
    // white, which is the file's convention rather than this application's.
    const made = newLayer("  Doors  ");
    expect(made.id).toBe("Doors");
    expect(made.name).toBe("Doors");
    expect(made.color).toBe(new Drawing("d", "D").layer(DEFAULT_LAYER_ID)!.color);
    expect(made.on && made.plot).toBe(true);
    expect(made.frozen || made.locked).toBe(false);
  });
});

describe("finding a layer by name", () => {
  it("is case-insensitive and trims, which is what a typed name arrives as", () => {
    const layers = drawingWith("Walls").layers();
    expect(findLayerNamed(layers, "walls")?.id).toBe("Walls");
    expect(findLayerNamed(layers, "  WALLS  ")?.id).toBe("Walls");
    expect(findLayerNamed(layers, "Wall")).toBeUndefined();
  });
});
