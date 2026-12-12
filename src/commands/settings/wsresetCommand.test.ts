import { beforeEach, describe, expect, it } from "vitest";
import { wsresetCommand } from "./wsresetCommand";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext } from "../types";

/**
 * WSRESET (spec.md §11.7) — the recovery path.
 *
 * ⚠⚠ **What it recovers from.** A persisted layout holding `panels: {}` made
 * every command that docks relative to the drawing fail with `dockview:
 * referencePanel 'd1' does not exist`, **on every launch, with no way out from
 * inside the application**. `isUsableLayout` refuses that one shape now; this
 * exists because it is one shape out of however many dockview can be persuaded
 * to write, and a build that recovers only from the failures it has already met
 * is not recoverable.
 */

/** A context that answers the confirmation with whatever is scripted. */
function ctxAnswering(answer: { kind: "keyword"; keyword: string } | { kind: "string"; value: string } | { kind: "cancelled" }) {
  const echoes: string[] = [];
  return {
    ctx: {
      echo: (t: string) => echoes.push(t),
      getString: async () => answer,
    } as unknown as CommandContext,
    echoes,
  };
}

const yes = () => ctxAnswering({ kind: "keyword", keyword: "Yes" });

/** Listen for the reset event, recording the layout stored AT THAT MOMENT. */
function watchReset() {
  const seen: { layoutWhenFired: unknown }[] = [];
  const off = bus.on("workspace:reset", () => {
    seen.push({ layoutWhenFired: useSettingsStore.getState().drafting.lastLayout });
  });
  return { seen, off };
}

beforeEach(() => {
  useSettingsStore.getState().setDrafting({
    lastLayout: { grid: "a bad one", panels: {} },
    workspaces: { Drafting: { name: "Drafting", layout: { grid: {} }, chrome: {} } } as never,
  });
});

describe("WSRESET", () => {
  it("⚠⚠ clears the stored layout BEFORE asking the shell to rebuild", async () => {
    /**
     * The ordering is the recovery. If the rebuild throws — which is the whole
     * scenario this exists for — the bad layout has to be gone already, or the
     * next launch restores it and comes up against the same wall. A test that
     * only checked the end state would pass with the order reversed.
     */
    const { seen, off } = watchReset();
    const { ctx } = yes();
    await wsresetCommand.run(ctx);
    off();

    expect(seen, "the shell was never told to rebuild").toHaveLength(1);
    expect(seen[0].layoutWhenFired, "the bad layout was still stored when the rebuild ran").toBeNull();
  });

  it("⚠ leaves NAMED workspaces alone", async () => {
    // §11.7 keeps the automatic layout and named workspaces separate on
    // purpose. A reset that deleted a drafter's saved arrangements would be
    // destroying something rather than restoring something.
    const { ctx } = yes();
    await wsresetCommand.run(ctx);
    expect(Object.keys(useSettingsStore.getState().drafting.workspaces)).toEqual(["Drafting"]);
  });

  it("⚠⚠ does nothing at all when the answer is not Yes", async () => {
    const { seen, off } = watchReset();
    const { ctx, echoes } = ctxAnswering({ kind: "keyword", keyword: "No" });
    await wsresetCommand.run(ctx);
    off();

    expect(seen, "No still reset the workspace").toHaveLength(0);
    expect(useSettingsStore.getState().drafting.lastLayout).not.toBeNull();
    expect(echoes.join(" ")).toContain("left as it is");
  });

  it("⚠ nor when it is cancelled", async () => {
    const { seen, off } = watchReset();
    const { ctx } = ctxAnswering({ kind: "cancelled" });
    await wsresetCommand.run(ctx);
    off();
    expect(seen).toHaveLength(0);
    expect(useSettingsStore.getState().drafting.lastLayout).not.toBeNull();
  });

  it("⚠ nor on a stray answer that is not a yes", async () => {
    // The guard against treating anything non-empty as consent: a drafter who
    // types past the prompt must not lose an arrangement they built up.
    const { seen, off } = watchReset();
    const { ctx } = ctxAnswering({ kind: "string", value: "later" });
    await wsresetCommand.run(ctx);
    off();
    expect(seen).toHaveLength(0);
  });

  it("⚠ a typed y is a yes, because the prompt offers one", async () => {
    const { seen, off } = watchReset();
    const { ctx } = ctxAnswering({ kind: "string", value: "y" });
    await wsresetCommand.run(ctx);
    off();
    expect(seen).toHaveLength(1);
  });
});
