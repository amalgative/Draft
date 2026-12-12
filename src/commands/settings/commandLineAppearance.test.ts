import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { useSettingsStore } from "../../state/settingsStore";
import { growsUp } from "../../ui/CommandLine";
import { COMMAND_LINE_DOCKS } from "../../state/settingsStore";

/**
 * §10.5's appearance commands — CMDDOCK, CMDOPACITY and CMDFONT.
 *
 * ⚠ **Prompt strings are asserted here as a matter of course**, which is the
 * lesson the previous commit paid for: four of that session's five user-visible
 * defects were prompt strings, every one invisible in the source and obvious in
 * the app. Three things get checked on every prompt — the keyword list appears
 * ONCE, the default is written before the trailing ", or", and no key is named
 * that does not do what the sentence says.
 */

/** Run a command and return the prompt it parks on, plus everything it echoed. */
async function drive(
  id: string,
  answers: string[] = [],
): Promise<{ prompt: string; log: string[] }> {
  const log: string[] = [];
  const session = new CommandSession(new Drawing("d", "D"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  void session.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }
  const prompt = session.prompt;
  session.cancel();
  return { prompt, log };
}

/**
 * Restore whatever the store had, so one test cannot set up the next.
 *
 * ⚠ **ASYNC-aware, and the first version was not.** It was a plain `try/finally`
 * around a body that returned a PROMISE, so the `finally` restored the settings
 * the instant `body()` handed back its promise — before the command it was
 * setting up had run a single line. Every test using it passed, against the
 * DEFAULT state rather than the state it had asked for: a fixture that could not
 * tell right from wrong, in the helper rather than in the data.
 */
async function withDrafting<T>(
  patch: Record<string, unknown>,
  body: () => Promise<T>,
): Promise<T> {
  const before = { ...useSettingsStore.getState().drafting };
  useSettingsStore.getState().setDrafting(patch);
  try {
    return await body();
  } finally {
    useSettingsStore.getState().setDrafting(before);
  }
}

describe("CMDDOCK", () => {
  it("offers the three positions once, with the current one as the default", async () => {
    const { prompt } = await drive("settings.cmddock");
    expect(prompt.match(/\[Bottom\/Top\/Floating\]/g)).toHaveLength(1);
    expect(prompt).toMatch(/<Bottom>, or \[Bottom\/Top\/Floating\]/);
  });

  it("says where it IS, not only where it could go", async () => {
    // A drafter running it to find out is as likely as one running it to change
    // something, and the prompt is the only place that can answer.
    const { prompt } = await drive("settings.cmddock");
    expect(prompt).toMatch(/^The command line is docked at the bottom/);
  });

  it("names CMDOPACITY when — and only when — floating starts mattering", async () => {
    const floated = await withDrafting({ commandLineDock: "bottom" }, () =>
      drive("settings.cmddock", ["Floating"]),
    );
    expect(floated.log.join(" ")).toMatch(/CMDOPACITY sets how far it fades/);

    const docked = await withDrafting({ commandLineDock: "floating" }, () =>
      drive("settings.cmddock", ["Bottom"]),
    );
    expect(docked.log.join(" ")).not.toMatch(/CMDOPACITY/);
  });

  it("writes the field, so the shell actually moves", async () => {
    // The ECHO could be right while the write was missing, which is the whole
    // shape `settable.test.ts` exists for — so read the store, not the sentence.
    const before = useSettingsStore.getState().drafting.commandLineDock;
    await drive("settings.cmddock", ["Top"]);
    expect(useSettingsStore.getState().drafting.commandLineDock).toBe("top");
    useSettingsStore.getState().setDrafting({ commandLineDock: before });
  });
});

describe("CMDOPACITY", () => {
  it("says what the number MEANS, not just what it is", async () => {
    const { prompt } = await drive("settings.cmdopacity");
    expect(prompt).toMatch(/fades to 0\.55 while you draw/);
    expect(prompt).toMatch(/<0\.55>/);
  });

  it("says nothing fades yet when the command line is DOCKED", async () => {
    // Otherwise a drafter sets it, sees no change, and concludes it is broken.
    const { log } = await withDrafting({ commandLineDock: "bottom" }, () =>
      drive("settings.cmdopacity", ["0.4"]),
    );
    expect(log.join(" ")).toMatch(/It is docked at the moment/);
  });

  it("says nothing of the kind when it IS floating", async () => {
    const res = await withDrafting({ commandLineDock: "floating" }, () =>
      drive("settings.cmdopacity", ["0.4"]),
    );
    expect(res.log.join(" ")).not.toMatch(/docked at the moment/);
    useSettingsStore.getState().setDrafting({ commandLineOpacity: 0.55 });
  });

  it("refuses a value it could not be read at", async () => {
    const { log } = await drive("settings.cmdopacity", ["0.01"]);
    expect(log.join(" ")).toMatch(/A number from 0\.2 to 1\./);
  });
});

describe("CMDFONT", () => {
  it("reports all three, because a drafter changing one looks at the others", async () => {
    const { prompt } = await drive("settings.cmdfont");
    expect(prompt).toMatch(/12px .* at 1\.5 line height/);
    expect(prompt.match(/\[Family\/Size\/LineHeight\]/g)).toHaveLength(1);
  });

  it("says what the new SIZE does to the height, in the unit §10.5 stores", async () => {
    // The log's height is stored in LINES, so changing the font size changes how
    // tall those lines are. Saying so is what stops it reading as a bug.
    const { log } = await drive("settings.cmdfont", ["Size", "18"]);
    expect(log.join(" ")).toMatch(/18px\. Its \d+ lines are \d+px tall now\./);
    useSettingsStore.getState().setDrafting({ commandLineFontSize: 12 });
  });

  it("says monospace is the fallback, so the enforcement is not a surprise", async () => {
    const { log } = await drive("settings.cmdfont", ["Family", "Iosevka"]);
    expect(log.join(" ")).toMatch(/set in Iosevka, with monospace as the fallback/);
    useSettingsStore
      .getState()
      .setDrafting({ commandLineFont: "ui-monospace, SFMono-Regular, Menlo" });
  });

  it("refuses a size that would make it unreadable or swallow the canvas", async () => {
    const { log } = await drive("settings.cmdfont", ["Size", "200"]);
    expect(log.join(" ")).toMatch(/A size from 8 to 32 pixels\./);
  });
});

describe("which edge the resize strip belongs on", () => {
  it("is the TOP edge for everything that grows upward", () => {
    expect(growsUp("bottom")).toBe(true);
    expect(growsUp("floating")).toBe(true);
  });

  it("is the BOTTOM edge for a top dock, whose top edge cannot move", () => {
    // ⚠ The defect this test exists for. The strip was always on the top edge,
    // which for a top-docked command line sits against the properties bar — a
    // handle on the one edge that is pinned. The drag sign is the same fact, so
    // it went the wrong way too.
    expect(growsUp("top")).toBe(false);
  });

  it("answers for every dock the store can hold", () => {
    // A fourth position added without deciding this would default to growing
    // upward silently.
    for (const d of COMMAND_LINE_DOCKS) expect(typeof growsUp(d)).toBe("boolean");
  });
});
