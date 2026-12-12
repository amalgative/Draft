import { describe, expect, it, beforeEach } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../registry";
import { cmdLinesCommand, cmdSuggestCommand } from "./commandLineCommands";
import {
  clampLines,
  clampRows,
  MAX_COMMAND_LINES,
  MAX_SUGGESTION_ROWS,
  MIN_COMMAND_LINES,
} from "../../ui/CommandLine";

/**
 * §10.5's "resizable", and §10.3's list, as SETTINGS (spec.md §10.3, §10.5).
 *
 * The drag on the command line's top edge and `CMDLINES` write the same field —
 * §11.1's rule that a gesture is not an executable action, and that a size
 * reachable only by dragging is untypeable and unbindable. What is testable
 * headlessly is the command and the clamp the drag shares with it.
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
  return { session, echoes };
}

async function drive(session: CommandSession, lines: readonly string[]) {
  const running = session.run(
    lines[0] === "@suggest" ? cmdSuggestCommand : cmdLinesCommand,
  );
  for (const l of lines.filter((l) => !l.startsWith("@"))) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

const drafting = () => useSettingsStore.getState().drafting;

beforeEach(() => {
  useSettingsStore.getState().setDrafting({ commandLines: 4, suggestionRows: 9 });
});

describe("the shipped defaults are pinned, and only move deliberately", () => {
  it("is the command line a drafter gets before touching anything", () => {
    // 9 rows is still the old fixed 220px maxHeight, unchanged since the setting
    // appeared. **`commandLines` moved BACK 5 → 4 on 2026-09-29, by
    // ruling** (spec.md §10.5) — four lines at start-up were requested.
    // It had moved 4 → 5 on 2026-08-11, by request, along
    // with a narrower Layers column and a window that opens maximised — three
    // changes with one goal, which was more drawing on screen.
    //
    // ⚠ **The original rule this test was written for still stands and is worth
    // restating rather than deleting**: a preference added to a surface people
    // are already using must change nothing until it is used, because a setting
    // that moves things the day it ships is indistinguishable from a regression.
    // That governs the day a setting ARRIVES. This one has been shipped and
    // adjustable by CMDLINES for several versions, so changing what it starts at
    // is an ordinary product decision — and it still has to fail here first, so
    // that it is never done by accident.
    //
    // ⚠ Read from the store's INITIAL state, not from `getState()`: the
    // `beforeEach` above sets both fields, so the first version of this test
    // asserted the value it had just written and a mutation changing the
    // shipped default sailed through it. The fixture was destroying the thing
    // under test.
    const shipped = useSettingsStore.getInitialState().drafting;
    expect(shipped.commandLines).toBe(4);
    expect(shipped.suggestionRows).toBe(9);
  });
});

describe("CMDLINES", () => {
  it("sets the height in LINES", async () => {
    const { session, echoes } = harness();
    await drive(session, ["8"]);
    expect(drafting().commandLines).toBe(8);
    expect(echoes.join(" ")).toContain("8 lines");
  });

  it("says ONE line without an s", async () => {
    // The smallest useful command line is one line, and it is still a log.
    const { session, echoes } = harness();
    await drive(session, ["1"]);
    expect(drafting().commandLines).toBe(1);
    expect(echoes.join(" ")).toContain("1 line.");
    expect(echoes.join(" ")).not.toContain("1 lines");
  });

  it("refuses a fraction and a number out of range, then takes a good one", async () => {
    const { session, echoes } = harness();
    await drive(session, ["2.5", "0", "999", "6"]);
    expect(echoes.join(" ")).toContain("whole number of lines");
    expect(drafting().commandLines).toBe(6);
  });

  it("leaves the setting alone when cancelled", async () => {
    const { session } = harness();
    const running = session.run(cmdLinesCommand);
    await settle();
    session.cancel();
    await running;
    expect(drafting().commandLines).toBe(4);
  });

  it("reports the CURRENT value in its prompt, which is the default Enter takes", async () => {
    useSettingsStore.getState().setDrafting({ commandLines: 7 });
    const drawing = new Drawing("d", "D");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(cmdLinesCommand);
    await settle();
    expect(session.prompt).toContain("shows 7 lines");
    expect(session.prompt).toContain("<7>");
    session.cancel();
    await running;
  });
});

describe("CMDSUGGEST", () => {
  it("sets how many autocomplete rows are visible", async () => {
    const { session, echoes } = harness();
    await drive(session, ["@suggest", "15"]);
    expect(drafting().suggestionRows).toBe(15);
    // ROWS, not lines — the same word the command's own title uses. A message
    // that calls them lines while the title calls them rows is two names for
    // one thing in the two places a drafter reads about it.
    expect(echoes.join(" ")).toContain("15 rows");
    // And leaves the OTHER one alone — one prompt, one field.
    expect(drafting().commandLines).toBe(4);
  });
});

describe("§11.1 — both are typeable", () => {
  it("answers to its aliases exactly", () => {
    expect(registry.resolve("cmdlines")?.id).toBe("settings.cmdlines");
    expect(registry.resolve("cliheight")?.id).toBe("settings.cmdlines");
    expect(registry.resolve("cmdsuggest")?.id).toBe("settings.cmdsuggest");
    expect(registry.resolve("clisuggest")?.id).toBe("settings.cmdsuggest");
  });
});

describe("the clamp the DRAG shares with the command", () => {
  it("holds the same bounds from either direction", () => {
    // The drag computes a fractional line count from pixels, so it rounds where
    // the command validates. Both end at the same numbers, which is the point of
    // sharing the function rather than writing the limits twice.
    expect(clampLines(-40)).toBe(MIN_COMMAND_LINES);
    // The literal, not the constant: `toBe(MAX_COMMAND_LINES)` compares the
    // ceiling against itself and passed happily when a mutation moved it to 300.
    // The number is a decision — a command line thirty lines tall already fills
    // a short window — so it is written down where changing it is deliberate.
    expect(clampLines(1e6)).toBe(30);
    expect(MAX_COMMAND_LINES).toBe(30);
    expect(clampLines(6.4)).toBe(6);
    expect(clampLines(6.6)).toBe(7);
    expect(clampRows(0)).toBe(1);
    expect(clampRows(1e6)).toBe(30);
    expect(MAX_SUGGESTION_ROWS).toBe(30);
  });
});
