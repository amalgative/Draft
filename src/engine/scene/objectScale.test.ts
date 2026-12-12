import { describe, expect, it } from "vitest";
import {
  sameScale,
  scalesOf,
  supportsScale,
  withScale,
  withoutScale,
} from "./annotative";
import { makeText, type Entity, type TextEntity } from "./entity";
import { Drawing } from "./drawing";
import { pt } from "../geometry/vec";

/**
 * §8.8's SUPPORTED-SCALE LIST, and the three features that hang off it.
 *
 * The fixture scales are 1:50 and 1:100 rather than 1:1 and anything, because a
 * scale of 1 is the one value `atScale` short-circuits on — a list containing it
 * would let a broken multiplier pass.
 */
const S50 = 1 / 50;
const S100 = 1 / 100;

const label = (scales?: number[]): TextEntity => ({
  ...makeText("t", pt(0, 0), "GRID A", 2.5, "0"),
  annotative: true,
  ...(scales ? { scales } : {}),
});

describe("what an ABSENT list means", () => {
  it("is EVERY scale, which is what an older drawing behaved as", () => {
    // The one sparse field in this project whose absence does not mean "off",
    // and the reason is compatibility: a drawing written before the list existed
    // carries none, and any other reading makes its labels vanish on load.
    const e = label();
    expect(scalesOf(e)).toBeNull();
    expect(supportsScale(e, S50)).toBe(true);
    expect(supportsScale(e, S100)).toBe(true);
  });

  it("is not the same as an EMPTY list, which supports nothing", () => {
    // Null and [] are opposite answers, which is why the accessor returns null
    // rather than defaulting to an array.
    expect(supportsScale(label([]), S50)).toBe(false);
  });

  it("is what a NON-annotative entity gets, so a wall is visible at every scale", () => {
    const wall = makeText("w", pt(0, 0), "x", 1, "0");
    expect(scalesOf(wall)).toBeNull();
    expect(supportsScale(wall, S50)).toBe(true);
  });

  it("is what an entity gets back if the flag is cleared, even with a list on it", () => {
    // A list on a non-annotative entity is a decision the drafter reversed, and
    // the list means nothing without the flag. `scalesOf` reads the two together
    // so no consumer has to remember that.
    const e: Entity = { ...label([S50]), annotative: undefined };
    expect(scalesOf(e)).toBeNull();
    expect(supportsScale(e, S100)).toBe(true);
  });
});

describe("membership", () => {
  it("holds a recorded scale and refuses one it was not given", () => {
    const e = label([S50]);
    expect(supportsScale(e, S50)).toBe(true);
    expect(supportsScale(e, S100)).toBe(false);
  });

  it("compares scales with a TOLERANCE, unlike a plane normal", () => {
    // A scale arrives from several places — a parse of "1:50", a viewport's
    // stored number, a file from another build — and nothing geometric turns on
    // the comparison, so a false negative costs a label rather than a wrong
    // answer. §16.1's normals go the other way and are compared exactly.
    expect(sameScale(0.02, 0.02 + 1e-17)).toBe(true);
    expect(sameScale(0.02, 0.0200001)).toBe(false);
    expect(supportsScale(label([1 / 50]), 0.02)).toBe(true);
  });
});

describe("adding and removing", () => {
  it("adds, and keeps the list sorted coarse-to-fine", () => {
    const e = withScale(label([S100]), S50);
    expect(e.scales).toEqual([S50, S100]);
  });

  it("returns the SAME object when nothing changes, so a no-op costs no undo step", () => {
    const e = label([S50]);
    expect(withScale(e, S50)).toBe(e);
    expect(withoutScale(e, S100)).toBe(e);
  });

  it("refuses to add to an entity with NO list, because that would NARROW it", () => {
    // The trap this rule exists to close: OBJECTSCALE Add on an old drawing's
    // label would take it from "every scale" to "one scale", which is the
    // opposite of what the drafter asked for.
    const e = label();
    expect(withScale(e, S50)).toBe(e);
    expect(supportsScale(withScale(e, S50), S100)).toBe(true);
  });

  it("refuses to remove the LAST scale", () => {
    // An annotative entity supporting nothing is invisible at every scale with
    // ANNOALLVISIBLE off, which is indistinguishable from having been deleted.
    const e = label([S50]);
    expect(withoutScale(e, S50)).toBe(e);
    // ...but removing one of two is fine, which is what says the refusal is
    // about the last one rather than about removal.
    expect(withoutScale(label([S50, S100]), S50).scales).toEqual([S100]);
  });
});

describe("ANNOALLVISIBLE (spec.md §8.8)", () => {
  function drawing() {
    const d = new Drawing("d", "D");
    d.annotationScale = S50;
    d.add({ ...label([S50]), id: "at50" } as Entity);
    d.add({ ...label([S100]), id: "at100" } as Entity);
    d.add({ ...makeText("plain", pt(0, 0), "wall tag", 2.5, "0") });
    return d;
  }

  it("is ON by default, so nothing disappears until a drafter asks for it", () => {
    const d = drawing();
    expect(d.annoAllVisible).toBe(true);
    expect(d.visible(d.get("at100")!)).toBe(true);
  });

  it("OFF hides an entity at a scale it does not support, and only that one", () => {
    const d = drawing();
    d.annoAllVisible = false;
    expect(d.visible(d.get("at50")!)).toBe(true);
    expect(d.visible(d.get("at100")!)).toBe(false);
    // A non-annotative entity is untouched, which is the important default:
    // §8.8's list is a statement about annotation, and a wall is not annotation.
    expect(d.visible(d.get("plain")!)).toBe(true);
  });

  it("asks the question at the scale it is HANDED, which is what a viewport needs", () => {
    // §8.8: "the same entity may be visible simultaneously through two viewports
    // at different scales". Two viewports ask two different questions of one
    // entity, so visibility cannot be a property of the entity alone.
    const d = drawing();
    d.annoAllVisible = false;
    const e = d.get("at100")!;
    expect(d.visibleAt(e, S100)).toBe(true);
    expect(d.visibleAt(e, S50)).toBe(false);
  });

  it("still honours the LAYER, so the two reasons to hide compose", () => {
    const d = drawing();
    d.annoAllVisible = true;
    d.updateLayer(d.activeLayer, { on: false });
    expect(d.visible(d.get("at50")!)).toBe(false);
  });
});
