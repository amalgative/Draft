// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandLine } from "./CommandLine";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { zoomCommand } from "../commands/view/zoom";
import { lineCommand } from "../commands/draw/line";
import { open2dPane, resetCurrentView } from "../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t } from "../i18n/t";
import type { LogLine } from "../state/commandLog";
import { pt } from "../engine/geometry/vec";

/**
 * ⛔ **ZOOM's real-time instruction was on screen TWICE** (DRIVE 10-19, item
 * (e)): once as the transcript's last line and once as the live prompt under it.
 *
 * The cause is not ZOOM's: the session echoes EVERY prompt into the log when it
 * is asked, and the command line draws the same prompt as its live line. These
 * mount the real `CommandLine` over a real session's log and count the sentence
 * in what is rendered — the only place the doubling existed, since the log
 * itself (rightly) holds the echo once.
 *
 * ⚠ jsdom has no layout; this counts TEXT, which is what was doubled.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;
let close2d = () => {};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  resetCurrentView();
  close2d = open2dPane("d1");
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  close2d();
  resetLanguageSource();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function harness() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const log: LogLine[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  /**
   * ⚠ The SAME array until a line is added, as `commandLog`'s store hands App
   * one: a fresh copy per render made every effect keyed on `log` fire on every
   * paint, which hid the cancel defect below.
   */
  let shownLog: LogLine[] = [];
  const current = () => (shownLog.length === log.length ? shownLog : (shownLog = [...log]));
  /** Render the command line as App does: the log, the session's live prompt. */
  const paint = () =>
    act(() =>
      root!.render(
        <CommandLine
          session={session}
          log={current()}
          prompt={session.prompt}
          busy={session.isBusy}
          onSubmit={() => {}}
          onCancel={() => {}}
          inputRef={createRef<HTMLInputElement>()}
        />,
      ),
    );
  return { session, log, paint, text: () => host!.textContent ?? "" };
}

/** How many times `needle` occurs in `hay`. */
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe("a prompt being asked is on screen ONCE", () => {
  it("⛔ ZOOM real-time: the instruction prints once while the mode is up", async () => {
    const { session, log, paint, text } = harness();
    const running = session.run(zoomCommand);
    await settle();
    session.submitText("");
    await settle();
    const instruction = t("zoom.prompt.realtime");
    expect(session.pendingPrompt?.prompt).toBe(instruction);
    // The LOG holds it once, as it always did — the fix is not in the log. ⚠ As
    // the line the drafter READS, terminator and all (DRIVE 10-19, `askedLine`).
    expect(log.filter((l) => l.text === session.prompt.trimEnd())).toHaveLength(1);
    paint();
    expect(count(text(), instruction)).toBe(1);

    // Answered, it is history: still once, in the transcript, and the live line
    // has gone back to the idle prompt.
    session.submitText("");
    await running;
    paint();
    expect(count(text(), instruction)).toBe(1);
    expect(text()).toContain(t("shell.commandPrompt"));
  });

  it("⚠ the family, not the instance: LINE's first prompt prints once too", async () => {
    const { session, paint, text } = harness();
    const running = session.run(lineCommand);
    await settle();
    const asked = session.pendingPrompt!.prompt;
    paint();
    expect(count(text(), asked)).toBe(1);
    session.cancel();
    await running;
  });

  it("⛔ an ANSWERED keyword prompt reads finished in the history: its list, not a trailing 'or'", async () => {
    // DRIVE 10-19: the history read "Specify first corner of the area <Fit>, or"
    // then "> Fit", because the log echoed the request's bare sentence and only
    // the live line carried the keyword list.
    const { session, paint } = harness();
    const running = session.run(lineCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    const live = session.prompt.trimEnd();
    expect(live, "the premise: LINE's next point offers keywords").toMatch(/ or \[[^\]]+\]:$/);
    session.submitText("10,0");
    await settle();
    paint();
    const lines = [...host!.querySelectorAll("div")].map((d) => d.textContent ?? "");
    expect(lines).toContain(live);
    expect(lines.filter((l) => / or$/.test(l))).toEqual([]);
    session.cancel();
    await running;
  });

  it("a prompt asked AGAIN after a refusal keeps its first asking in the history", async () => {
    // The echo is hidden only while it is the LAST line; a refusal between the
    // two askings is the drafter's own history and stays readable.
    const { session, log, paint, text } = harness();
    const running = session.run(lineCommand);
    await settle();
    const asked = session.pendingPrompt!.prompt;
    session.submitText("not a point");
    await settle();
    expect(session.pendingPrompt?.prompt, "LINE is still asking the same question").toBe(asked);
    expect(log[log.length - 1]!.kind).toBe("error");
    paint();
    // Once in the history (above the typed answer and its refusal), once live.
    expect(count(text(), asked)).toBe(2);
    session.cancel();
    await running;
  });

  /**
   * ⛔ **Escape revealed the question it answered BELOW THE FOLD** (DRIVE 10-19).
   *
   * LINE, three picks, Escape: the history still read as before, with the
   * question Escape answered nowhere in sight. The session does log it, and once
   * nothing is open `withoutLiveEcho` stops hiding it — but Escape echoes
   * nothing, so `log` is the same array and the scroll-to-bottom, keyed on `log`
   * alone, never ran. Measured in WebKitGTK at 4 lines: scrollTop stayed 4 of a
   * possible 22, leaving the revealed line in the 18 px under the view.
   *
   * ⚠ jsdom has no layout, so the log's height is stubbed (20 px a line) and the
   * scroll it is given recorded: the test is that the LAST scroll after Escape
   * reaches the bottom of what is drawn.
   */
  it("⛔ after Escape the question Escape answered is in view, at the bottom of the history", async () => {
    const { session, paint } = harness();
    const running = session.run(lineCommand);
    await settle();
    for (const p of [pt(0, 0), pt(10, 0), pt(10, 10)]) {
      session.pointerPick(p, null);
      await settle();
    }
    paint();
    const el = [...host!.querySelectorAll<HTMLDivElement>("div")].find((d) => d.style.userSelect === "text")!;
    let scrolled = -1;
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => el.childElementCount * 20 });
    Object.defineProperty(el, "scrollTop", {
      configurable: true,
      get: () => scrolled,
      set: (v: number) => void (scrolled = v),
    });
    const asked = session.prompt.trimEnd();
    paint();
    const linesOpen = el.childElementCount;

    session.cancel();
    await running;
    await settle();
    paint();
    // The premise: one line MORE is drawn — the cancelled question, no longer hidden…
    expect(el.childElementCount).toBe(linesOpen + 1);
    expect(el.lastElementChild?.textContent).toBe(asked);
    // …and the history is scrolled to it.
    expect(scrolled, "the revealed question was left below the fold").toBe(el.childElementCount * 20);
  });
});
