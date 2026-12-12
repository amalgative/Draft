import { describe, expect, it } from "vitest";
import { spaceCommits } from "./spaceCommits";

/**
 * When SPACE means Enter.
 *
 * ⚠ The bug this pins was found by DRIVING: naming a version "issued for
 * tender" produced a version called "issued" and ran `for` and `tender` as
 * commands. Nothing threw; the name was just wrong.
 */

describe("space as Enter, which is a CAD convention worth keeping", () => {
  it("commits at an idle prompt, so L␣0,0␣ still works", () => {
    expect(spaceCommits(null, "L")).toBe(true);
  });

  it("commits while a point, distance, angle or selection is being asked for", () => {
    for (const k of ["point", "distance", "angle", "value", "selection"] as const) {
      expect(spaceCommits(k, "10")).toBe(true);
    }
  });

  it("never commits on an EMPTY line — that is Enter's job", () => {
    // Enter on an empty line means "accept the default" or "finish"; space
    // doing the same would fire it on a stray keypress.
    expect(spaceCommits(null, "")).toBe(false);
  });
});

describe("free text, where a space is a character", () => {
  it("⚠ does not commit while a command asks for a STRING", () => {
    expect(spaceCommits("string", "issued")).toBe(false);
  });

  it("⚠ does not commit on the FIRST space, which is the one that broke", () => {
    // The old rule was "commit unless the text already has a space" — which can
    // never protect anything, because the first space is what puts one there.
    expect(spaceCommits("string", "issued")).toBe(false);
    expect(spaceCommits("string", "issued for")).toBe(false);
  });

  it("does not commit while editing existing text either", () => {
    expect(spaceCommits("editText", "ROOM")).toBe(false);
  });
});

/**
 * ⚠⚠⚠ **A FORMULA BEING COMPOSED, and this one was found by DRIVING the app
 * after the parser tests were all green.**
 *
 * `formula.ts` tolerates whitespace, so `=1200 / 3` is 400 at the parser. At a
 * real prompt the space committed `=1200` instead — and `=1200` is a valid
 * distance, so `CIRCLE` `0,0` `=1200`␣ drew a circle of radius 1200, completed,
 * and logged **no error at all**. Reproduced in the running app before this was
 * written: the log read `> =1200` under *"Specify radius"* and then `Command:`.
 *
 * ⚠ The kind cannot see this. `distance` is exactly the prompt where space
 * SHOULD commit for `1200`, and exactly where it must not for `=1200`. What
 * separates them is a mark the drafter typed on purpose.
 */
describe("⛔ a formula, where a space is a character and a commit is a wrong number", () => {
  it("⛔ does not commit at the prompts where the truncation is SILENT", () => {
    // `distance` and `value` are the dangerous pair: `=1200` parses as 1200, so
    // committing it answers the prompt instead of failing it.
    expect(spaceCommits("distance", "=1200")).toBe(false);
    expect(spaceCommits("value", "=1200")).toBe(false);
  });

  it("does not commit at any other kind either, including no prompt at all", () => {
    for (const k of [null, "point", "angle", "selection"] as const) {
      expect(spaceCommits(k, "=1200 / 3"), `${k} committed a formula`).toBe(false);
      expect(spaceCommits(k, "=1200"), `${k} committed a formula`).toBe(false);
    }
  });

  /**
   * ⚠ The control, and the reason this is not simply "space never commits":
   * every one of these is the CAD convention the header defends, and none of
   * them starts with `=`.
   */
  it("⚠ and the convention is untouched for everything that is not a formula", () => {
    expect(spaceCommits("distance", "1200")).toBe(true);
    expect(spaceCommits("point", "0,0")).toBe(true);
    expect(spaceCommits(null, "L")).toBe(true);
    // ⚠ An `=` that is not LEADING is not a formula and must still commit.
    expect(spaceCommits("point", "a=1")).toBe(true);
  });
});
