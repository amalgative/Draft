import { describe, expect, it } from "vitest";
import { matchKeyword } from "./coords";

/**
 * A prompt's `keywordShortcuts` (ZOOM's `O` = Object, decided 2026-10-02).
 *
 * ⚠ The rule they bend is the prefix rule: an ambiguous prefix is REFUSED, not
 * guessed. Shortcuts are per prompt, so everywhere without one the refusal must
 * still hold — the third case is the one that keeps this from becoming a guess.
 */
const ZOOM = ["All", "Center", "Extents", "In", "Out", "Window", "Object"] as const;

describe("⛔ keyword shortcuts", () => {
  it("a shortcut wins over an ambiguous prefix, in either case", () => {
    expect(matchKeyword("O", ZOOM, { O: "Object" })).toBe("Object");
    expect(matchKeyword("o", ZOOM, { O: "Object" })).toBe("Object");
  });

  it("the longer prefixes still reach their own keyword", () => {
    expect(matchKeyword("OU", ZOOM, { O: "Object" })).toBe("Out");
    expect(matchKeyword("ob", ZOOM, { O: "Object" })).toBe("Object");
  });

  it("⛔ without a shortcut an ambiguous prefix is still refused", () => {
    expect(matchKeyword("O", ZOOM)).toBeNull();
  });

  it("⚠ a shortcut naming something that is not a keyword is ignored", () => {
    expect(matchKeyword("O", ZOOM, { O: "Orbit" })).toBeNull();
  });

  it("an exact keyword still beats a shortcut", () => {
    expect(matchKeyword("In", ["In", "Inside"], { In: "Inside" })).toBe("In");
  });
});
