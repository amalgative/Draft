import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_CHROME, resolveChrome, resolveLayout } from "../engine/workspace";

/**
 * §11.7's PER-DRAWING workspace, through the file format.
 *
 * The resolution rule has been written and tested since §11.7 landed; what was
 * missing was the field it resolves. So these tests are about the seam: what a
 * drawing carries, what it does not, and what an older or newer file does to a
 * build that reads it.
 */
/**
 * ⚠ It carries a PANEL, and that stopped being incidental on 2026-08-11: a
 * layout with an empty `panels` is now refused as unusable, because one was
 * being saved and it left `3D` failing with `referencePanel 'd1' does not
 * exist` on every launch. What these tests are about is which layout WINS, so
 * the fixture has to be one that can win.
 */
const GRID = {
  grid: { root: { type: "branch" }, width: 800, height: 600 },
  panels: { d1: { id: "d1" } },
};

const drawing = () => new Drawing("d1", "Drawing1");

describe("what a drawing carries", () => {
  it("round-trips a layout and the chrome beside it", () => {
    const dto = serialize(drawing(), undefined, {
      layout: GRID,
      chrome: { ...DEFAULT_CHROME, ribbon: true },
    });
    const back = deserialize(JSON.parse(JSON.stringify(dto)), "d1");
    expect(back.workspace?.layout).toEqual(GRID);
    expect(back.workspace?.chrome?.ribbon).toBe(true);
  });

  it("writes NO field when there is no arrangement to write", () => {
    // A headless save — a test, an export — has no shell and therefore no
    // arrangement, and a drawing that was never arranged should not carry an
    // empty opinion about arranging.
    const dto = serialize(drawing());
    expect("workspace" in dto).toBe(false);
    expect(deserialize(JSON.parse(JSON.stringify(dto)), "d1").workspace).toBeUndefined();
  });
});

describe("what an older or newer file does", () => {
  it("opens a file written before the field existed", () => {
    const dto = JSON.parse(JSON.stringify(serialize(drawing()))) as Record<string, unknown>;
    delete dto.workspace;
    const back = deserialize(dto, "d1");
    expect(back.workspace).toBeUndefined();
    // And the rule then hands back the app default, which is what is already on
    // screen — so an older drawing changes nothing about the arrangement.
    expect(resolveLayout(back.workspace?.layout, GRID)).toBe(GRID);
  });

  it("does not reject a layout shape this build cannot read", () => {
    // The layout is dockview's serialized grid, stored OPAQUE: validating it
    // would mean vendoring dockview's schema into the file format, which is the
    // cross-language coupling A9 avoids. §13.1 then requires that a file from a
    // newer build still OPEN.
    const dto = JSON.parse(
      JSON.stringify(serialize(drawing(), undefined, { layout: GRID })),
    ) as Record<string, unknown>;
    dto.workspace = { layout: { somethingThisBuildHasNeverHeardOf: 42 }, chrome: {} };
    expect(() => deserialize(dto, "d1")).not.toThrow();
  });

  it("falls through to the app default when the drawing's layout is unusable", () => {
    // An array or a null is not a grid. It costs a drafter their arrangement,
    // never their session.
    expect(resolveLayout([], GRID)).toBe(GRID);
    expect(resolveLayout(null, GRID)).toBe(GRID);
    expect(resolveLayout(undefined, null)).toBeNull();
  });

  it("lets the DRAWING win when it has one", () => {
    // The answer that makes a per-drawing layout worth having at all.
    // A panel, for `GRID`'s reason above — precedence is the claim here.
    const fromDrawing = { grid: {}, panels: { d1: { id: "d1" } } };
    expect(resolveLayout(fromDrawing, GRID)).toBe(fromDrawing);
  });
});

describe("the chrome half", () => {
  it("MERGES over the shipped defaults rather than replacing them", () => {
    // A drawing saved before a surface existed has no opinion about it. Taking
    // silence as 'off' would mean every older drawing quietly turned off each
    // surface added after it was saved — the direction `mergeSettings` takes for
    // the settings file, for the same reason.
    const dto = serialize(drawing(), undefined, { layout: GRID, chrome: { ribbon: true } });
    const back = deserialize(JSON.parse(JSON.stringify(dto)), "d1");
    const chrome = resolveChrome(back.workspace?.chrome);
    expect(chrome.ribbon).toBe(true);
    expect(chrome.activityBar).toBe(DEFAULT_CHROME.activityBar);
    expect(chrome.propertiesBar).toBe(DEFAULT_CHROME.propertiesBar);
  });

  it("drops a chrome flag that is not a boolean, and keeps the file openable", () => {
    const dto = JSON.parse(
      JSON.stringify(serialize(drawing(), undefined, { layout: GRID })),
    ) as Record<string, unknown>;
    dto.workspace = { layout: GRID, chrome: { ribbon: "yes" } };
    // zod refuses the row, which for an OPTIONAL field means the load fails —
    // and it must not, because a hand-edited or newer file is exactly §13.1's
    // case. The whole workspace is what is lost, not the drawing.
    expect(() => deserialize(dto, "d1")).not.toThrow();
  });
});
