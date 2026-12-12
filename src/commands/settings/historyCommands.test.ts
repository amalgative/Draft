import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { appendLogLines, resetLog } from "../../state/commandLog";

/**
 * §10.4's COPYHIST and HISTORY — the clause that had no `[OPEN]` and no command.
 *
 * "Log text is selectable, and a command copies it to the clipboard" is a
 * requirement, not a note, and nothing implemented it. It could not be
 * implemented: the log was in `App.tsx`'s React state.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(alias: string): Promise<string[]> {
  const echoes: string[] = [];
  const session = new CommandSession(new Drawing("d", "D"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const def = registry.resolve(alias);
  if (!def) throw new Error(`no command for "${alias}"`);
  await session.run(def);
  await settle();
  return echoes;
}

let clipboard: string | null = null;

beforeEach(() => {
  resetLog();
  clipboard = null;
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText: (t: string) => {
        clipboard = t;
        return Promise.resolve();
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const transcript = () =>
  appendLogLines([
    { text: "welcome", kind: "info" },
    { text: "LINE", kind: "input" },
    { text: "Specify first point", kind: "prompt" },
    { text: "0,0", kind: "input" },
  ]);

describe("COPYHIST", () => {
  it("is reachable by its conventional name", () => {
    // The half that was missing was never the copying — it was that no command
    // existed to ask for it.
    expect(registry.resolve("copyhist")).toBeDefined();
  });

  it("copies the WHOLE transcript, prompts and all", async () => {
    transcript();
    const echoes = await run("copyhist");
    // The reason someone copies a log is to show it to somebody, and the answers
    // are the half carrying the information.
    expect(clipboard).toContain("welcome");
    expect(clipboard).toContain("Specify first point");
    expect(echoes.join(" ")).toMatch(/4 lines copied/);
  });

  it("⚠ marks the INPUTS, because a pasted log has lost the colour", () => {
    // On screen the kinds are coloured; in a support thread they are one voice
    // talking to itself unless something distinguishes them.
    return run("copyhist").then(async () => {
      resetLog();
      transcript();
      await run("copyhist");
      expect(clipboard).toContain("> LINE");
      expect(clipboard).toContain("> 0,0");
      expect(clipboard).not.toContain("> welcome");
    });
  });

  it("says so rather than failing silently when there is no clipboard", async () => {
    // `navigator.clipboard` is absent without a secure context and rejects when
    // the document is not focused — both ordinary. ⚠⚠ A copy that silently did
    // nothing is the worst available outcome, because the drafter goes and
    // pastes.
    transcript();
    vi.stubGlobal("navigator", {});
    const echoes = await run("copyhist");
    expect(echoes.join(" ")).toMatch(/clipboard is not available/);
  });

  it("survives a clipboard that REJECTS, which is the common browser failure", async () => {
    transcript();
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.reject(new Error("not focused")) },
    });
    const echoes = await run("copyhist");
    expect(echoes.join(" ")).toMatch(/clipboard is not available/);
  });

  it("has something to say about an empty log", async () => {
    const echoes = await run("copyhist");
    expect(echoes.join(" ")).toMatch(/nothing in the log/i);
  });
});

describe("HISTORY", () => {
  it("lists what was TYPED and nothing else", async () => {
    transcript();
    const echoes = await run("history");
    const body = echoes.join("\n");
    expect(body).toContain("LINE");
    expect(body).toContain("0,0");
    // The prompts are the other stream (§10.4), and this is the input buffer.
    expect(body).not.toContain("Specify first point");
    expect(body).not.toContain("welcome");
  });

  it("numbers from the OLDEST, so a row keeps its number", async () => {
    // A list whose row 3 means something different a minute later is a list
    // nobody can refer to — which matters the moment the [OPEN]'s macro asks
    // "which run?".
    transcript();
    // ⚠ Filtered rather than indexed from 0: the session echoes the command's
    // own name before it runs, so `echoes[0]` is "HISTORY". Asserting a position
    // would have been a test coupled to something it is not about.
    const rows = (await run("history")).filter((l) => /^\s*\d+\s{2}/.test(l));
    expect(rows).toEqual(["  1  LINE", "  2  0,0"]);
  });

  it("says so when nothing has been typed", async () => {
    const echoes = await run("history");
    expect(echoes.join(" ")).toMatch(/Nothing has been typed/i);
  });
});
