import { describe, expect, it } from "vitest";
import { CLASH_LAYER, isClashSnapshot } from "./interfereCommand";

/**
 * INTERFERE's one command-level rule (spec.md §16.12).
 *
 * The geometry is tested in `boolean.test.ts`; this is the thing that geometry
 * cannot see, because every unit test there starts with an empty drawing and the
 * problem only exists on the SECOND run.
 */
describe("clash solids are not themselves checked", () => {
  it("recognises a solid on the interference layer", () => {
    // A clash solid is by construction the volume inside BOTH bodies it came
    // from. Check it again and it clashes with each of them — two new
    // interferences for every old one, and snapshots of the snapshots. Found by
    // driving the command twice; no fixture in an empty drawing could have.
    expect(isClashSnapshot({ layerId: CLASH_LAYER })).toBe(true);
  });

  it("leaves ordinary geometry alone", () => {
    expect(isClashSnapshot({ layerId: "0" })).toBe(false);
    expect(isClashSnapshot({ layerId: "STRUCTURE" })).toBe(false);
  });

  it("matches the layer whatever its CASE", () => {
    // §2.1's LAYER finds `walls` when the layer is `Walls`, so every layer name
    // in the app is compared case-insensitively. A rule that held for one
    // spelling and not the other would be a trap nobody would think to look for.
    expect(isClashSnapshot({ layerId: "interference" })).toBe(true);
    expect(isClashSnapshot({ layerId: "Interference" })).toBe(true);
  });

  it("excludes by LAYER, so a drafter can decide either way", () => {
    // The layer is the marker rather than a hidden flag, which means a body the
    // drafter moved onto it is excluded too — the right reading of having put it
    // there — and a clash solid moved off it is checked like anything else.
    expect(isClashSnapshot({ layerId: "0" })).toBe(false);
  });
});
