import { describe, expect, it } from "vitest";
import { read, write } from "./settingPath";

/**
 * ⚠⚠ **These had no test until 2026-09-07 — they were private to
 * `SettingsPanel.tsx` and only ever exercised through the panel's own rows.**
 *
 * The property that matters is the one `write`'s comment argues for and nothing
 * checked: **a dotted write must replace the nested object WHOLE while keeping
 * its siblings**, because zustand's setter is a shallow merge and a partial
 * write would drop the other nine snaps.
 */
describe("a settings row's dotted key", () => {
  const slice = {
    gridVisible: true,
    snaps: { endpoint: true, midpoint: false, centre: true },
    pointSize: { mode: "relative", value: 5 },
  };

  it("reads a plain key and a dotted one", () => {
    expect(read(slice, "gridVisible")).toBe(true);
    expect(read(slice, "snaps.midpoint")).toBe(false);
  });

  it("⚠ a missing key reads undefined rather than throwing", () => {
    expect(read(slice, "noSuchKey")).toBeUndefined();
    expect(read(slice, "snaps.noSuchSnap")).toBeUndefined();
  });

  it("writes a plain key", () => {
    expect(write(slice, "gridVisible", false)).toEqual({ gridVisible: false });
  });

  /**
   * ⚠⚠ **THE ONE THE COMMENT EXISTS FOR.** A write of one snap must carry the
   * other two with it — a `{ snaps: { midpoint: true } }` would reach a shallow
   * merge and silently turn endpoint and centre off.
   */
  it("⚠⚠ a dotted write keeps the nested object's SIBLINGS", () => {
    const patch = write(slice, "snaps.midpoint", true) as { snaps: Record<string, boolean> };
    expect(patch.snaps).toEqual({ endpoint: true, midpoint: true, centre: true });
    // ⚠ And it does not mutate the slice it was given: the panel renders from
    // that object, so a mutation would change what is on screen before the
    // store ever hears about it.
    expect(slice.snaps.midpoint, "the source slice was mutated").toBe(false);
  });

  it("⚠ writes a nested key on a differently-shaped slice — one syntax, both stores", () => {
    const units = { decimalPlaces: 4, fractionDenominator: 16 };
    expect(write(units, "decimalPlaces", 7)).toEqual({ decimalPlaces: 7 });
  });
});
