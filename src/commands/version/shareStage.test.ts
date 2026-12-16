import { describe, expect, it } from "vitest";
import { shareCommand, unshareCommand } from "./shareCommands";
import { enabled as stageEnabled, visible as stageVisible } from "../../licensing/core/stage.ts";
import type { Channel } from "../../licensing/core/types.ts";

/**
 * Live sharing (`draft.collab`) has graduated from preview to shipped:
 * both SHARE and UNSHARE are available in every build channel including release.
 */
const state = { drawing: {}, canUndo: false, canRedo: false, subobject: null } as never;

describe("SHARE graduated to shipped in every channel", () => {
  it("recognizes shipped availability across dev, beta, and release", () => {
    expect(stageVisible("shipped", "dev" as Channel)).toBe(true);
    expect(stageVisible("shipped", "beta" as Channel)).toBe(true);
    expect(stageVisible("shipped", "release" as Channel)).toBe(true);
    expect(stageEnabled("shipped", "release" as Channel)).toBe(true);
  });

  it("exposes SHARE without a channel/stage refusal predicate", () => {
    expect(shareCommand.unavailable).toBeUndefined();
    expect(shareCommand.unavailable?.(state)).toBeUndefined();
  });

  it("exposes UNSHARE unconditionally as well", () => {
    expect(unshareCommand.unavailable).toBeUndefined();
    expect(unshareCommand.unavailable?.(state)).toBeUndefined();
  });
});
