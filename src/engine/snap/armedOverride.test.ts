import { beforeEach, describe, expect, it } from "vitest";
import { armOverride, consumeOverride, currentOverride } from "./armedOverride";

/**
 * The armed one-shot override (spec.md §2.5, §16.6).
 *
 * A gate as much as a test: this is module state, shared by two panes on purpose,
 * and what it has to guarantee is the ONE-SHOT part — armed once, previewed for as
 * long as the drafter moves the cursor, and spent by the pick that follows. An
 * override that outlived its pick "would fire on some unrelated later pick with
 * nothing on screen to explain why", which is §2.5's own sentence.
 */
beforeEach(() => {
  armOverride(null);
});

describe("arming and consuming", () => {
  it("starts disarmed", () => {
    expect(currentOverride()).toBeNull();
  });

  it("survives being READ, so the marker can preview the forced type", () => {
    armOverride("midpoint");
    expect(currentOverride()).toBe("midpoint");
    expect(currentOverride()).toBe("midpoint");
    // Still armed after any number of previews — a cursor move must not spend it.
    expect(currentOverride()).toBe("midpoint");
  });

  it("is spent by ONE consume, and the next pick sees nothing", () => {
    armOverride("center");
    expect(consumeOverride()).toBe("center");
    expect(currentOverride()).toBeNull();
    expect(consumeOverride()).toBeNull();
  });

  it("carries NONE, which is not the same as being disarmed", () => {
    // §2.5: "`none` suppresses snapping for the next pick rather than merely
    // clearing a previous override" — so it has to survive as a value.
    armOverride("none");
    expect(currentOverride()).toBe("none");
    expect(consumeOverride()).toBe("none");
  });

  it("replaces what was armed rather than queueing", () => {
    armOverride("endpoint");
    armOverride("tangent");
    expect(consumeOverride()).toBe("tangent");
    expect(currentOverride()).toBeNull();
  });
});
