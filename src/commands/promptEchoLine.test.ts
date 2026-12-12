import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { mviewCommand } from "./layout/layoutCommands";
import { lineCommand } from "./draw/line";
import { circleCommand } from "./draw/circle";
import { polygonCommand } from "./draw/polygonCommand";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import type { LogLine } from "../state/commandLog";

/**
 * ⛔ **An answered prompt reads as FINISHED in the history** (DRIVE 10-19).
 *
 * After the Sheet panel's Add… ▸ "Two, side by side", the command history read
 *
 *     Specify first corner of the area <Fit>, or
 *     > Fit
 *
 * — a sentence that stops at "or". The live prompt line had said
 * `… <Fit>, or [Fit]: `, but the transcript's copy of the question was the
 * request's bare sentence (`onEcho(req.prompt, "prompt")`), and 96 of the
 * catalogue's prompts end in "or" because the keyword list is what follows.
 *
 * The echo is now the live line itself, formatted by the ONE function the live
 * line uses (`promptLine` in `session.ts`), less the trailing space the caret
 * needs. These pin that across commands, not MVIEW alone, and in a language
 * whose terminator differs — which a second, hand-written format would get wrong.
 */

afterEach(resetLanguageSource);

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A session whose log records, for every PROMPT echo, the live line at that moment. */
function harness() {
  const drawing = new Drawing("d1", "D");
  drawing.setLayers(defaultLayers());
  const log: LogLine[] = [];
  const asked: { echo: string; live: string }[] = [];
  const session: CommandSession = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => {
      log.push({ text, kind });
      // ⚠ Read HERE: the session sets the pending request before it echoes it,
      // so this is the line the drafter is reading as the echo is written.
      if (kind === "prompt") asked.push({ echo: text, live: session.prompt });
    },
  });
  return { drawing, session, log, asked };
}

/** Run `def`, typing `script` one answer per question, then cancel what is left. */
async function drive(session: CommandSession, def: CommandDef, script: readonly string[]) {
  const running = session.run(def);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

describe("⛔ the transcript's copy of a question is the question the drafter read", () => {
  it("⛔ the drive's case: MVIEW 2's area prompt is logged WITH its keyword list, and Fit follows it", async () => {
    setLanguageSource(() => "en-US");
    const { drawing, session, log } = harness();
    drawing.add(makeLine("m1", pt(200, 100), pt(300, 150), "0"));
    drawing.setActiveSpace(drawing.addLayout("Sheet1", { width: 36, height: 24 }).id);
    // The Sheet panel's "Two, side by side" (`CREATE_CHOICES.twoVertical`).
    await drive(session, mviewCommand, ["2", "Vertical", "Fit"]);
    const at = log.findIndex((l) => l.kind === "prompt" && l.text.startsWith("Specify first corner of the area"));
    expect(at, "MVIEW never asked for the area").toBeGreaterThanOrEqual(0);
    // Was "Specify first corner of the area <Fit>, or" — the sentence cut off before its choices.
    expect(log[at]!.text).toBe("Specify first corner of the area <Fit>, or [Fit]:");
    expect(log[at + 1]).toEqual({ text: "Fit", kind: "input" });
  });

  it("⚠ the family: every question LINE, CIRCLE, POLYGON and MVIEW ask is logged as its live line", async () => {
    setLanguageSource(() => "en-US");
    const { drawing, session, asked } = harness();
    await drive(session, lineCommand, ["0,0", "10,0", "U", "10,10"]);
    await drive(session, circleCommand, ["2P"]);
    await drive(session, polygonCommand, ["6", "0,0"]);
    drawing.setActiveSpace(drawing.addLayout("Sheet1", { width: 36, height: 24 }).id);
    await drive(session, mviewCommand, ["2", "Vertical"]);

    const keyworded = asked.filter((a) => / or \[[^\]]+\]:$/.test(a.echo) || /, or \[[^\]]+\]:$/.test(a.echo));
    // ⚠ The premise, or this proves nothing: prompts ending in "or", each with its list.
    expect(keyworded.length, asked.map((a) => a.echo).join("\n")).toBeGreaterThanOrEqual(4);
    const differ = asked.filter((a) => a.echo !== a.live.trimEnd()).map((a) => `${a.echo}  ≠  ${a.live}`);
    expect(differ).toEqual([]);
    // No logged question stops at its "or".
    expect(asked.map((a) => a.echo).filter((e) => /\bor$/.test(e))).toEqual([]);
  });

  it("a prompt WITHOUT keywords is logged with the same terminator the live line gives it", async () => {
    setLanguageSource(() => "en-US");
    const { session, log } = harness();
    await drive(session, lineCommand, []);
    expect(log.filter((l) => l.kind === "prompt").map((l) => l.text)).toEqual(["Specify first point:"]);
  });

  it("⚠ French: the log takes the LANGUAGE's terminator, because it is the live line's own format", async () => {
    // A second, hand-written `${prompt} [${kw}]:` for the log would read
    // "… ou [Fit]:" here, beside a live line reading "… ou [Fit] :".
    setLanguageSource(() => "fr-FR");
    const { drawing, session, asked } = harness();
    drawing.setActiveSpace(drawing.addLayout("Sheet1", { width: 36, height: 24 }).id);
    await drive(session, mviewCommand, ["2", "Vertical"]);
    const area = asked.find((a) => a.echo.startsWith("Spécifiez le premier coin de la zone"));
    expect(area?.echo).toBe("Spécifiez le premier coin de la zone <Fit>, ou [Fit] :");
    expect(area?.echo).toBe(area?.live.trimEnd());
  });
});
