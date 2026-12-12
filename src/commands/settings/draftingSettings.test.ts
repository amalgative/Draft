import { describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { bus } from "../../ipc/bus";
import { SETTINGS_TREE } from "../../ui/settings/settingsSchema";

/**
 * `DS` — §15's "Drafting settings", and the last open entry in that table.
 *
 * ⚠ **This was a SPEC DECISION, not a gap.** In other CAD programs `DS` opens
 * DSETTINGS, the tabbed dialog carrying grid, snap, polar and osnap together, and
 * §0.1 strikes exactly that: "one settings surface per concern; no dual
 * command-line/dialog forms". Decided 2026-07-29: `DS` opens §11.1's Settings
 * surface on its Drafting group.
 *
 * **What keeps that inside §0.1** is the thing §14's own note already says about
 * that surface — it is a VIEW, not a second form. Every control in it writes the
 * same store the owning command writes and names that command, so there is one
 * implementation of each concern and no two that can disagree. The test below
 * asserts the property that argument rests on, rather than the wording.
 */
async function run(id: string): Promise<{ group?: string } | undefined> {
  const seen: ({ group?: string } | undefined)[] = [];
  const off = bus.on("settings:open", (e) => seen.push(e));
  const session = new CommandSession(new Drawing("d", "D"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  await session.run(registry.get(id)!);
  off();
  return seen[0];
}

describe("DS", () => {
  it("is registered, and answers to §15's spelling", () => {
    const def = registry.resolve("ds");
    expect(def?.id).toBe("settings.drafting");
    expect(registry.resolve("dsettings")?.id).toBe("settings.drafting");
  });

  it("opens the settings surface on DRAFTING, not wherever it was left", async () => {
    expect(await run("settings.drafting")).toEqual({ group: "Drafting" });
  });

  it("is NOT the same command as SETTINGS, which opens with no group", async () => {
    // If DS were merely an alias of SETTINGS it would land on whichever group
    // the drafter last used, which is not what §15's row promises.
    expect(await run("settings.settings")).toEqual({});
  });

  it("names a group the settings tree ACTUALLY has", () => {
    // ⚠ The assertion that would fail if either side were renamed. A group name
    // typed into a command is a string with no compiler behind it — this is the
    // same shape of hole the §15 alias gate and the settings-field sweep exist
    // to close, and it costs one line.
    expect(SETTINGS_TREE.map((g) => g.group)).toContain("Drafting");
  });

  it("says the per-concern commands still work, because §0.1 turns on that", async () => {
    const echoes: string[] = [];
    const session = new CommandSession(new Drawing("d", "D"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });
    await session.run(registry.get("settings.drafting")!);
    expect(echoes.join(" ")).toMatch(/SNAP, GRID, POLAR, OSNAPS/);
  });
});

describe("the Drafting group is worth opening on", () => {
  it("has rows in it, or DS lands somewhere empty", () => {
    // ⚠ The rows are `sub.rows`. My first version read `sub.fields ?? []`, which
    // is `[]` for every group — a `??` in a test is a vacuity generator, and
    // this only failed loudly because the assertion was strict.
    const drafting = SETTINGS_TREE.find((g) => g.group === "Drafting")!;
    expect(drafting.subs.length).toBeGreaterThan(0);
    expect(drafting.subs.flatMap((s) => s.rows).length).toBeGreaterThan(0);
  });
});

describe("the bus event", () => {
  it("carries an OPTIONAL group, so the gear and SETTINGS are unaffected", () => {
    // The status bar's gear and SETTINGS both emit `{}`. A required group would
    // have made every existing caller answer a question it has no opinion on.
    const spy = vi.fn();
    const off = bus.on("settings:open", spy);
    bus.emit("settings:open", {});
    bus.emit("settings:open", { group: "Drafting" });
    off();
    expect(spy.mock.calls.map((c) => c[0])).toEqual([{}, { group: "Drafting" }]);
  });
});
