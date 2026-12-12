import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HISTORY_KEPT,
  appendLog,
  appendLogLines,
  historyToPersist,
  logLines,
  resetLog,
  seedInputs,
  subscribeLog,
  typedInputs,
} from "./commandLog";

/**
 * §10.4's log, where a COMMAND can reach it.
 *
 * ⚠⚠ **§10.4 lists five requirements and two were unbuilt with NO `[OPEN]`
 * marker** — "a command copies it to the clipboard", and "history is saved to
 * the workspace session and restored on reopen". A third, the section's own
 * `[OPEN]`, asks that entries be structured well enough to replay as a macro.
 *
 * **One cause, and it was not the entries.** They were structured exactly right:
 * the raw text a drafter typed, in order, tagged `input`. They lived in
 * `App.tsx`'s React state, where nothing could read, persist or cut from them.
 * **A requirement stated without an `[OPEN]` reads as a description of what is
 * there**, which is why two of them sat unnoticed — §0 marks what is unresolved,
 * so silence looks like completion.
 */

beforeEach(() => resetLog());

describe("the cap", () => {
  it("keeps the NEWEST lines, which is the end a drafter is reading", () => {
    // §10.4: "the log is capped (e.g. 1,000 lines) and must never degrade canvas
    // performance, even when echoing the properties of 500 selected objects."
    for (let i = 0; i < 1200; i++) appendLog({ text: `line ${i}`, kind: "info" });
    const lines = logLines();
    expect(lines).toHaveLength(1000);
    expect(lines[lines.length - 1].text).toBe("line 1199");
    expect(lines[0].text).toBe("line 200");
  });

  it("caps a BULK append too, not just a line at a time", () => {
    // The path `submit` uses for its two-line "unknown command" pair. A cap
    // applied only in the single-line writer is a cap with a hole in it.
    appendLogLines(Array.from({ length: 1500 }, (_, i) => ({ text: `b${i}`, kind: "info" as const })));
    expect(logLines()).toHaveLength(1000);
    expect(logLines()[999].text).toBe("b1499");
  });
});

describe("what a MACRO would be cut from", () => {
  it("gives back exactly what was TYPED, in order, and nothing else", () => {
    // The `[OPEN]`'s premise, and it holds: the entries carry the raw text. What
    // was missing was never the structure — it was that nothing could see it.
    appendLogLines([
      { text: "LINE", kind: "input" },
      { text: "Specify first point", kind: "prompt" },
      { text: "0,0", kind: "input" },
      { text: "Unknown command", kind: "error" },
      { text: "10,0", kind: "input" },
    ]);
    expect(typedInputs()).toEqual(["LINE", "0,0", "10,0"]);
  });

  it("is empty rather than undefined when nothing has been typed", () => {
    appendLog({ text: "welcome", kind: "info" });
    expect(typedInputs()).toEqual([]);
  });
});

describe("subscribers", () => {
  it("are told on every kind of change, so the view cannot go stale", () => {
    const seen = vi.fn();
    const off = subscribeLog(seen);
    appendLog({ text: "a", kind: "info" });
    appendLogLines([{ text: "b", kind: "info" }]);
    resetLog();
    expect(seen).toHaveBeenCalledTimes(3);
    off();
    appendLog({ text: "c", kind: "info" });
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it("⚠ is NOT told for an empty bulk append, which would be a render for nothing", () => {
    const seen = vi.fn();
    const off = subscribeLog(seen);
    appendLogLines([]);
    expect(seen).not.toHaveBeenCalled();
    off();
  });

  it("hands the view a STABLE reference between changes", () => {
    // `useSyncExternalStore` compares snapshots by identity and re-renders for
    // ever if the getter builds a new array each call — the trap `SpaceTabs`
    // serialises its snapshot to avoid. This one stores the array, so it does
    // not have to.
    appendLog({ text: "a", kind: "info" });
    expect(logLines()).toBe(logLines());
  });
});

/**
 * §10.4: "history is saved to the workspace session and restored on reopen" —
 * a requirement that carried no `[OPEN]` and had no implementation.
 */
describe("history across a restart", () => {
  it("puts restored inputs BEFORE this session's, which is the order they happened", () => {
    seedInputs(["LINE", "0,0"]);
    appendLogLines([
      { text: "hello", kind: "info" },
      { text: "CIRCLE", kind: "input" },
    ]);
    expect(typedInputs()).toEqual(["LINE", "0,0", "CIRCLE"]);
  });

  it("⚠ does NOT put them in the visible transcript", () => {
    // The two streams §10.4 names. Restoring last session's inputs into the log
    // would put commands on screen that nothing in this session ran, stripped of
    // the prompts and answers that made sense of them.
    seedInputs(["LINE", "0,0"]);
    expect(logLines()).toEqual([]);
    appendLog({ text: "hello", kind: "info" });
    expect(logLines().map((l) => l.text)).toEqual(["hello"]);
  });

  it("REPLACES on a second seed, so a remount cannot double the buffer", () => {
    // StrictMode remounts on purpose.
    seedInputs(["A"]);
    seedInputs(["A"]);
    expect(typedInputs()).toEqual(["A"]);
  });

  it("persists a bounded TAIL, so a settings file cannot grow without end", () => {
    seedInputs(Array.from({ length: 300 }, (_, i) => `old${i}`));
    appendLog({ text: "new", kind: "input" });
    const out = historyToPersist();
    expect(out).toHaveLength(HISTORY_KEPT);
    // The newest survive, which is the end anyone reaches for with Up.
    expect(out[out.length - 1]).toBe("new");
  });

  it("⚠ resetLog clears the restored buffer too", () => {
    // Otherwise a test that reset the log would still see a previous case's
    // seed — a shared-state leak, and the kind that only fails in one order.
    seedInputs(["A", "B"]);
    resetLog();
    expect(typedInputs()).toEqual([]);
  });
});
