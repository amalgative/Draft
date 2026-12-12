import { beforeEach, describe, expect, it } from "vitest";
import { abortReplay, replay, replayInFlight } from "./macroReplay";
import { macroSource } from "./settings/macroCommand";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import { appendLog, appendLogLines, resetLog } from "../state/commandLog";
import { registry } from "./registry";

/**
 * §10.4's `[OPEN]`: "a selected run of inputs … saved and replayed as a macro".
 *
 * ⚠⚠ **The hard part is not the playing, it is WHO IS RUNNING.** `MACRO Run` is
 * itself a command holding the session while it asks which macro — so feeding the
 * first replayed line at that moment answers `MACRO`'s own prompt with it. The
 * replay has to be handed off and run after that command returns, which is a
 * scheduler however small, and is the reason this is a module rather than four
 * lines inside the command.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

beforeEach(() => resetLog());

describe("playing a run of lines", () => {
  it("draws what the lines say, exactly as typing them would", async () => {
    // The whole claim: a macro is what you would have typed, so it goes through
    // the same `submitLine` a keystroke does.
    const { drawing, session } = harness();
    const r = await replay(session, "box", ["LINE", "0,0", "10,0", ""]);
    expect(r).toEqual({ played: 4, aborted: false, refused: false });
    expect(drawing.count).toBe(1);
    const line = [...drawing.all()][0];
    expect(line.type).toBe("line");
  });

  it("plays several commands in sequence", async () => {
    const { drawing, session } = harness();
    await replay(session, "two", ["LINE", "0,0", "1,0", "", "CIRCLE", "5,5", "3"]);
    expect(drawing.count).toBe(2);
    expect([...drawing.all()].map((e) => e.type).sort()).toEqual(["circle", "line"]);
  });

  it("⚠ waits between lines, or the command has not posted its prompt yet", async () => {
    // Commands are async — they `await ctx.getPoint()` — so a line submitted in
    // the same tick as the previous one arrives before there is anything to
    // receive it and is swallowed. Asserted by the geometry existing at all: a
    // run with no pacing produces a LINE command still waiting for its first
    // point and no entity.
    const { drawing, session } = harness();
    await replay(session, "paced", ["LINE", "2,2", "4,4", ""]);
    expect(drawing.count).toBe(1);
  });
});

describe("stopping one", () => {
  it("abandons the rest when aborted mid-run", async () => {
    const { drawing, session } = harness();
    const running = replay(session, "long", [
      "LINE", "0,0", "1,0", "",
      "LINE", "2,0", "3,0", "",
      "LINE", "4,0", "5,0", "",
    ]);
    await settle();
    await settle();
    expect(abortReplay()).toBe(true);
    const r = await running;
    expect(r.aborted).toBe(true);
    // It stopped somewhere in the middle rather than running to the end.
    expect(r.played).toBeLessThan(12);
    expect(drawing.count).toBeLessThan(3);
  });

  it("says there was nothing to stop, rather than pretending", async () => {
    expect(abortReplay()).toBe(false);
  });

  it("reports what is in flight, so a surface can say", async () => {
    const { session } = harness();
    expect(replayInFlight()).toBeNull();
    const running = replay(session, "named", ["LINE", "0,0", "1,0", ""]);
    await settle();
    expect(replayInFlight()).toBe("named");
    await running;
    expect(replayInFlight()).toBeNull();
  });
});

describe("nesting", () => {
  it("⚠ REFUSES a second replay rather than interleaving two streams", async () => {
    // Two runs feeding one session would produce a sequence nobody saved, and
    // each would look like the other had corrupted it.
    const { session } = harness();
    const first = replay(session, "a", ["LINE", "0,0", "1,0", ""]);
    await settle();
    const second = await replay(session, "b", ["CIRCLE", "0,0", "5"]);
    expect(second).toEqual({ played: 0, aborted: false, refused: true });
    await first;
    // And the lock is released, so the next one runs.
    const third = await replay(session, "c", ["LINE", "0,0", "2,0", ""]);
    expect(third.refused).toBe(false);
  });
});

describe("what a macro is cut from", () => {
  it("⚠ drops the MACRO line itself, which is always the last input", () => {
    // Saving it would make a macro whose last act is to re-open the save prompt.
    expect(macroSource(10, ["LINE", "0,0", "1,0", "", "MACRO"])).toEqual([
      "LINE",
      "0,0",
      "1,0",
      "",
    ]);
  });

  it("⚠ keeps a line that merely starts with the same letters", () => {
    // The first pattern was `/^ma?c?r?o?\b/i`, which matches a bare `M` — MOVE's
    // alias — so a macro saved straight after a MOVE would have silently lost
    // it. A pattern loose enough to catch typos of its own name is loose enough
    // to eat somebody else's command.
    expect(macroSource(10, ["LINE", "0,0", "M"])).toEqual(["LINE", "0,0", "M"]);
    expect(macroSource(10, ["LINE", "MIRROR"])).toEqual(["LINE", "MIRROR"]);
    expect(macroSource(10, ["LINE", "MACROSTOP"])).toEqual(["LINE", "MACROSTOP"]);
    // And it still drops its own, whatever case it was typed in.
    expect(macroSource(10, ["LINE", " macro "])).toEqual(["LINE"]);
  });

  it("takes the LAST n, because that is the run just finished", () => {
    expect(macroSource(2, ["a", "b", "c", "d"])).toEqual(["c", "d"]);
    expect(macroSource(0, ["a", "b"])).toEqual([]);
  });
});

describe("saving through the COMMAND, which is the path the app uses", () => {
  /** Drive MACRO to completion, answering its prompts by typing, as a drafter does. */
  async function driveSave(answers: string[]): Promise<void> {
    /**
     * ⚠⚠ **`onEcho` wired to the STORE, as `App.tsx` wires it — and the first
     * version of this test did not.** With echoes going to a local array,
     * MACRO's own answers never reach `typedInputs()`, so the very path the bug
     * lives on is not exercised: the test passed with the fix REVERTED.
     *
     * A harness that stubs the seam the defect travels through tests the stub.
     * Confirmed by falsifying: this now fails without the snapshot.
     */
    const session = new CommandSession(new Drawing("d", "D"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => appendLog({ text, kind }),
    });
    const def = registry.resolve("macro")!;
    const running = session.run(def);
    for (const a of answers) {
      await settle();
      // ⚠ Through `submitText`, which ECHOES as an input — which is the whole
      // point: MACRO's own answers land in the history like anything else.
      session.submitText(a);
    }
    await settle();
    await running;
  }

  it("⚠ does not save the answers to its OWN prompts", async () => {
    // ⚠⚠ Found by driving the real app. `MACRO`'s prompts are answered by
    // typing, so `Save`, the count and the name are inputs too — and a source
    // read from the LIVE log cuts its run from its own questions. The macro came
    // out as [..., "MACRO", "Save", "6"] and fed "6" to a CIRCLE prompt on
    // playback, reporting success.
    //
    // The tests above could not catch it: they hand `macroSource` an explicit
    // array, so the live path had no reader at all.
    resetLog();
    appendLogLines([
      { text: "LINE", kind: "input" },
      { text: "0,0", kind: "input" },
      { text: "1,0", kind: "input" },
      { text: "", kind: "input" },
      // ⚠ No "MACRO" seeded. `session.run` echoes `def.aliases[0]` as an INPUT,
      // so the self-entry arrives on its own — seeding one too made TWO, which
      // is a fixture artefact and not something the app can produce.
    ]);
    await driveSave(["Save", "4", "seg"]);

    const saved = useSettingsStore.getState().drafting.macros["seg"];
    expect(saved).toEqual(["LINE", "0,0", "1,0", ""]);
    // The tell: nothing MACRO asked for is in there.
    expect(saved).not.toContain("Save");
    expect(saved).not.toContain("4");
    expect(saved).not.toContain("seg");
  });

  it("and the macro it saved actually REPLAYS to the same geometry", async () => {
    // The end-to-end claim, which is the only one that matters: what came out of
    // Save, put back through the player, draws what was drawn.
    const saved = useSettingsStore.getState().drafting.macros["seg"];
    const { drawing, session } = harness();
    await replay(session, "seg", saved);
    expect(drawing.count).toBe(1);
    expect([...drawing.all()][0].type).toBe("line");
  });
});
