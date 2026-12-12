import { describe, expect, it } from "vitest";
import { registry } from "../commands/registry";
import { COMMAND_SOURCES } from "../commands/promptKeywords";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { lineCommand } from "../commands/draw/line";
import type { AvailabilityState } from "../commands/availability";
import {
  DIALOG_COMMANDS,
  bridgeState,
  describeCommand,
  listCommands,
} from "./discovery";

/**
 * Slice 1 of the MCP bridge — read-only discovery.
 *
 * ⚠ The two properties worth testing here are not "does it return data". They
 * are **that everything is JSON** and **that nothing is captured**, because
 * those are the two the design rests on and the two that would be expensive to
 * discover wrong after slice 2 is built on top.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("b", "Bridge");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

const availability = (drawing: Drawing): AvailabilityState => ({
  drawing,
  canUndo: false,
  canRedo: false,
  subobject: null,
});

describe("⚠⚠ everything crossing the boundary is plain JSON", () => {
  /**
   * ⚠⚠ **THE RULING, WITH TEETH.** MCP is a transport over this surface and
   * Python would be a shim onto it; a live object, a callback or a class
   * instance anywhere in a response makes each of those a rewrite instead. A
   * round trip through `JSON` is the cheapest total statement of "could be
   * written to a file and read back" — it silently drops functions and mangles
   * anything class-shaped, so an equality check after it catches both.
   */
  it("every command summary survives a JSON round trip unchanged", () => {
    const all = listCommands();
    expect(all.length, "no commands were listed at all").toBeGreaterThan(200);
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
  });

  it("a description survives it, including the refusal reason", () => {
    const { drawing } = harness();
    const d = describeCommand("draw.line", availability(drawing));
    expect(d).not.toBeNull();
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });

  it("the state survives it, with a prompt outstanding", async () => {
    const { drawing, session } = harness();
    const running = session.run(lineCommand);
    await settle();
    const s = bridgeState(session, false);
    // ⚠ With a prompt pending, so `pendingPrompt` — the most structured thing
    // here, and the one carrying a `basePoint` — is exercised rather than null.
    expect(s.pendingPrompt, "no prompt was pending, so this proved nothing").not.toBeNull();
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    session.cancel();
    await running.catch(() => {});
    void drawing;
  });
});

describe("⚠ nothing is captured — the registry is the source", () => {
  it("lists exactly what the registry holds, not a list of its own", () => {
    expect(listCommands().map((c) => c.id).sort()).toEqual(
      registry.all().map((d) => d.id).sort(),
    );
  });

  it("resolves an ALIAS as well as an id, because a driver has both", () => {
    const { drawing } = harness();
    const byId = describeCommand("draw.line", availability(drawing));
    const byAlias = describeCommand("l", availability(drawing));
    expect(byAlias?.id).toBe(byId?.id);
  });

  /**
   * ⚠⚠ **WRITTEN BECAUSE A MUTANT SURVIVED.** Replacing `effectiveAliases` with
   * the built-in `def.aliases` changed nothing any test could see, because
   * nothing here had ever set an override — the reported list was right by
   * coincidence. That is an untested line wearing a covered one's clothes.
   *
   * It matters for a driver more than for the palette: §11.1 lets a drafter map
   * `c` to COPY, which takes it away from CIRCLE at the same moment. A bridge
   * reporting the built-in list would tell the driver to type a name that no
   * longer works — the same defect `registryCore.search` already had, found when
   * typing `c` ran CIRCLE two lines under the app's own "Circle no longer
   * answers to it".
   */
  it("⚠ reports the EFFECTIVE aliases, so a drafter's override is visible", () => {
    const { drawing } = harness();
    const before = registry.aliasOverrides();
    try {
      registry.setAliasOverrides({ l: "modify.copy" });
      const line = describeCommand("draw.line", availability(drawing));
      const copy = describeCommand("modify.copy", availability(drawing));
      expect(copy?.aliases, "the override did not reach COPY").toContain("l");
      expect(line?.aliases, "LINE still claims an alias it has lost").not.toContain("l");
    } finally {
      // ⚠ Restored: the registry is a module singleton, and a test that left an
      // override behind would change what every later test resolves.
      registry.setAliasOverrides(before);
    }
    expect(describeCommand("l", availability(drawing))?.id, "the override outlived the test").toBe(
      "draw.line",
    );
  });

  it("answers null for a command that does not exist, rather than throwing", () => {
    const { drawing } = harness();
    // ⚠ An exception across a transport is a stack trace where a reason belongs.
    expect(describeCommand("no.such.command", availability(drawing))).toBeNull();
  });

  it("reports the REASON a command cannot run, not a boolean", () => {
    const { drawing } = harness();
    // INSERT needs a block definition, and a fresh drawing has none.
    const d = describeCommand("block.insert", availability(drawing));
    expect(d?.unavailable, "INSERT should be refused with no blocks").toBeTruthy();
    // ⚠ A sentence naming a way out, not a flag — `plan.md` Phase 6(c), and it
    // "matters more for a bridge than for a person: a human can see that nothing
    // happened, an agent cannot".
    expect(d!.unavailable).toMatch(/BLOCK/);

    // ⚠ The CONTROL. Most commands have no predicate at all, and a `describe`
    // that reported a refusal for everything would pass the assertion above
    // while being useless.
    expect(describeCommand("draw.line", availability(drawing))?.unavailable).toBeNull();
    // ⚠⚠ And PLOT specifically has NO predicate, deliberately — `plotCommand.ts`
    // records removing `needsSheet` as the point of a change rather than a side
    // effect. A driver must not be told it is unavailable.
    expect(describeCommand("layout.plot", availability(drawing))?.unavailable).toBeNull();
  });
});

describe("⚠⚠ which commands a driver can actually COMPLETE", () => {
  /**
   * The source scan that keeps `DIALOG_COMMANDS` honest. It attributes each
   * surface-opening `bus.emit` to the nearest `id:` above it.
   *
   * ⚠ A heuristic, and stated as one: a file holds several commands and there is
   * no runtime record of which one emits what. It is enough to catch the drift
   * that matters — a new dialog command, or one that stops opening a dialog.
   */
  const SURFACE_EVENTS = ["settings:open", "help:open", "updater:open", "plot:preview"];
  function scanned(): Set<string> {
    const found = new Set<string>();
    for (const src of Object.values(COMMAND_SOURCES) as string[]) {
      const ids = [...src.matchAll(/\bid:\s*"([^"]+)"/g)];
      for (const ev of SURFACE_EVENTS) {
        for (const m of src.matchAll(new RegExp(`bus\\.emit\\("${ev}"`, "g"))) {
          const owner = ids.filter((i) => i.index! < m.index!).pop();
          if (owner) found.add(owner[1]);
        }
      }
    }
    return found;
  }

  it("the scan reads something, so the comparison cannot be vacuous", () => {
    expect(scanned().size, "no surface-opening emitter was found at all").toBeGreaterThan(4);
  });

  it("⚠⚠ DIALOG_COMMANDS matches the source, minus PLOT which degrades", () => {
    const fromSource = [...scanned()].sort();
    // ⚠⚠ `layout.plot` emits the same event and is NOT a dialog command: it asks
    // `bus.hasListeners` and takes the typed route when nothing is listening, so
    // a driver CAN complete it. Excluding it is the whole distinction — calling
    // it a dialog would tell a driver to give up on the one command that already
    // solved this.
    expect(fromSource).toContain("layout.plot");
    expect(fromSource.filter((id) => id !== "layout.plot")).toEqual([...DIALOG_COMMANDS].sort());
  });

  it("PLOT is reported as drivable, and the dialog ones are not", () => {
    const by = new Map(listCommands().map((c) => [c.id, c]));
    expect(by.get("layout.plot")?.surface).toBe("prompt");
    for (const id of DIALOG_COMMANDS) {
      expect(by.get(id)?.surface, `${id} should be reported as a dialog`).toBe("dialog");
    }
    // ⚠ Anti-vacuity: if everything were "prompt" the loop above would still
    // need something to fail on.
    expect(DIALOG_COMMANDS.length).toBeGreaterThan(3);
  });
});

describe("⚠ the state a driver reads", () => {
  it("reports the pending prompt VERBATIM rather than describing it again", async () => {
    const { session } = harness();
    const running = session.run(lineCommand);
    await settle();
    // ⚠ `session.pendingPrompt` is already the right shape and already gated by
    // `driving.test.ts` — including `onEnter`, the field a driver most often
    // gets wrong. A second description of a prompt is a second thing to drift.
    expect(bridgeState(session, false).pendingPrompt).toEqual(session.pendingPrompt);
    session.cancel();
    await running.catch(() => {});
  });

  it("says BUSY while a command is asking, and idle when it is not", async () => {
    const { session } = harness();
    expect(bridgeState(session, false).busy).toBe(false);
    const running = session.run(lineCommand);
    await settle();
    expect(bridgeState(session, false).busy).toBe(true);
    session.cancel();
    await settle();
    await running.catch(() => {});
    expect(bridgeState(session, false).busy).toBe(false);
  });

  it("reports NO drawing for the shell, which is what §11.9 refuses against", () => {
    const { session } = harness();
    expect(bridgeState(session, true).drawing).toBeNull();
    expect(bridgeState(session, false).drawing).not.toBeNull();
  });
});
