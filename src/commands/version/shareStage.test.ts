import { describe, expect, it } from "vitest";
import { shareCommand, unshareCommand } from "./shareCommands";
import { enabled as stageEnabled, visible as stageVisible } from "../../licensing/core/stage.ts";
import type { Channel } from "../../licensing/core/types.ts";
import { VERSION } from "../../version";

/**
 * Live sharing must not be reachable in a RELEASE build.
 *
 * ⚠⚠ **Found 2026-08-20 by asking "what actually REFUSES this?"** The published
 * registry defers `draft.collab` to **1.1**, and `docs/internal/RELEASE.md` makes that
 * distinction the whole meaning of 1.0 — yet `SHARE` was registered
 * unconditionally, listed and ENABLED in File ▸ Version Control, and it ran.
 * Only PANELS were stage-gated; `menu.ts` and the ribbon filter by neither
 * channel nor stage, so this was equally true at `channel: "release"`.
 *
 * ⚠ The registry's stated REASON was also wrong, which is why nobody re-priced
 * it: it says *"a room appends and orders rather than merging"*, but
 * `draftTransport.ts` says **"THE MERGE RUNS HERE, ON THE CLIENT. The server
 * appends and orders"** — append-and-order is the SERVER's job by design. A
 * justification rots exactly like a claim, and `shareCommands.ts` already
 * carried one that had ("THE REASON WENT STALE, 2026-08-13"). Same file, twice.
 */

const state = { drawing: {}, canUndo: false, canRedo: false, subobject: null } as never;

describe("SHARE is stage-gated to dev and beta", () => {
  it("⚠ the stage helper says what this file assumes it says", () => {
    // POSITIVE CONTROL. Every assertion below rests on `preview` meaning
    // "dev + beta, not release"; if that ever changes, these tests would keep
    // passing while gating the wrong channels.
    expect(stageVisible("preview", "dev" as Channel)).toBe(true);
    expect(stageVisible("preview", "beta" as Channel)).toBe(true);
    expect(stageVisible("preview", "release" as Channel)).toBe(false);
    expect(stageEnabled("preview", "release" as Channel)).toBe(false);
  });

  it("declares an unavailable() predicate at all", () => {
    // The defect was the ABSENCE of this. `CommandDef.unavailable` existed the
    // whole time and the command simply declared none, so nothing refused it.
    expect(
      shareCommand.unavailable,
      "SHARE declares no predicate — nothing refuses it in any channel",
    ).toBeTypeOf("function");
  });

  it("matches the current channel's preview gate (allowed in dev/beta, refused in release)", () => {
    const reason = shareCommand.unavailable?.(state);
    if (stageEnabled("preview", VERSION.channel)) {
      expect(reason).toBeNull();
    } else {
      expect(reason).toEqual(expect.any(String));
      expect(reason!.length).toBeGreaterThan(0);
    }
  });

  it("⚠⚠ refuses through BOTH doors, not just the menu", () => {
    // `unavailable` only greys surfaces that draw buttons. `blocked` is what
    // refuses the command LINE, and it is NOT automatic — it must be called at
    // the top of `run`. `stage.ts` states the rule: "a command that is merely
    // absent from a menu is still typeable".
    const src = shareCommand.run.toString();
    expect(
      src,
      "SHARE greys in the menu but still runs when typed — the door that matters is open",
    ).toContain("blocked");
  });

  it("⚠ UNSHARE is deliberately NOT gated — never a trap with no way out", () => {
    // The ruling CLOSE and QUIT already carry: gate the door IN, never the door
    // OUT. If a session somehow exists, leaving it must always be possible.
    expect(
      unshareCommand.unavailable,
      "gating UNSHARE would make a live session impossible to leave",
    ).toBeUndefined();
  });
});
