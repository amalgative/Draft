import { describe, expect, it } from "vitest";
import { GRIP_MODES, cyclesGripMode, nextGripMode, type GripMode } from "./gripMode";

/**
 * Which keystroke cycles a hot grip's mode (spec.md §6.11).
 *
 * ⚠⚠ **Only Space was bound, and that is half the convention.** Every CAD
 * package cycles a hot grip on Space AND Enter; Draft did Space alone, so
 * pressing Enter on a hot grip did nothing at all — found by doing exactly that.
 */
describe("Space and Enter both cycle a hot grip", () => {
  it("cycles on either key", () => {
    expect(cyclesGripMode(" ", true, "")).toBe(true);
    expect(cyclesGripMode("Enter", true, "")).toBe(true);
  });

  it("ignores every other key", () => {
    for (const k of ["Escape", "a", "Tab", "ArrowUp", "F8"]) {
      expect(cyclesGripMode(k, true, ""), k).toBe(false);
    }
  });

  it("does nothing when no grip is hot", () => {
    expect(cyclesGripMode(" ", false, "")).toBe(false);
    expect(cyclesGripMode("Enter", false, "")).toBe(false);
  });

  /**
   * ⚠⚠ **THE CASE THAT MAKES STEALING ENTER SAFE.** Enter is how the command
   * line submits. Without this, typing `MOVE` at a hot grip would cycle the grip
   * and never run MOVE — a command that silently does something else, which is
   * worse than the missing feature this fix is for.
   *
   * ⚠ It was already true of Space and had simply never bitten: with a grip hot,
   * Space was swallowed whatever was in the line.
   */
  it("yields to typed text, for BOTH keys", () => {
    expect(cyclesGripMode("Enter", true, "MOVE")).toBe(false);
    expect(cyclesGripMode(" ", true, "MOVE")).toBe(false);
  });

  it("treats whitespace-only input as empty, so a stray space still cycles", () => {
    expect(cyclesGripMode("Enter", true, "   ")).toBe(true);
  });
});

describe("the cycle itself", () => {
  it("runs Stretch → Move → Rotate → Scale → Mirror and back", () => {
    expect([...GRIP_MODES]).toEqual(["stretch", "move", "rotate", "scale", "mirror"]);
    let m: GripMode = GRIP_MODES[0];
    const seen: GripMode[] = [m];
    for (let i = 0; i < GRIP_MODES.length - 1; i++) {
      m = nextGripMode(m);
      seen.push(m);
    }
    expect(seen).toEqual(["stretch", "move", "rotate", "scale", "mirror"]);
    // and wraps
    expect(nextGripMode("mirror")).toBe("stretch");
  });
});
