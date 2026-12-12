import { describe, expect, it } from "vitest";
import { nextGraphOpen } from "./ActivityBar";

/**
 * The rail's open marker for §17.7's node graph window.
 *
 * ⚠⚠ **This tests the one part of shipping that button no harness could see.**
 * `vitest` does not mount the rail, the Xvfb display never paints the canvas,
 * and the window is not a dockview panel, so the `getPanel` check every other
 * icon uses does not apply to it. The fold was extracted from the listener for
 * no other reason than to put it somewhere a test can reach.
 */
const D = "doc-a";

describe("§17.7 the rail's marker follows the graph window", () => {
  it("⚠ treats `toggle` as a FLIP, not as a truthy boolean", () => {
    // `NODEWINDOW` sends "toggle" and nothing else does. Read as a boolean it
    // is truthy — the marker would latch on at the first press and stay lit for
    // the rest of the session while the window opened and closed underneath it.
    expect(nextGraphOpen(false, { documentId: D, open: "toggle" }, D)).toBe(true);
    expect(nextGraphOpen(true, { documentId: D, open: "toggle" }, D)).toBe(false);
  });

  it("takes an explicit boolean as given, in both directions", () => {
    expect(nextGraphOpen(false, { documentId: D, open: true }, D)).toBe(true);
    expect(nextGraphOpen(true, { documentId: D, open: false }, D)).toBe(false);
    // Idempotent when it already agrees, so a re-emit cannot flip it.
    expect(nextGraphOpen(true, { documentId: D, open: true }, D)).toBe(true);
    expect(nextGraphOpen(false, { documentId: D, open: false }, D)).toBe(false);
  });

  it("⚠⚠ IGNORES another drawing's window entirely, including a toggle", () => {
    // The event is per-drawing: two open side by side each toggle their own.
    // An unfiltered rail lights its icon for a window the drafter cannot see.
    // The toggle case is the one that matters — a flip is the value that would
    // survive an `=== true` filter written to catch this and get it wrong.
    expect(nextGraphOpen(false, { documentId: "doc-b", open: "toggle" }, D)).toBe(false);
    expect(nextGraphOpen(true, { documentId: "doc-b", open: "toggle" }, D)).toBe(true);
    expect(nextGraphOpen(false, { documentId: "doc-b", open: true }, D)).toBe(false);
    expect(nextGraphOpen(true, { documentId: "doc-b", open: false }, D)).toBe(true);
  });
});
