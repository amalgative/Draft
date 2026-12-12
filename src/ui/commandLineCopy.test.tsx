// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRef } from "react";
import { CommandLine } from "./CommandLine";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import type { LogLine } from "../state/commandLog";

/**
 * ⛔⛔ **THE TRANSCRIPT ABOVE THE PROMPT COULD NOT BE COPIED.** Reported from the
 * app, 2026-09-18: the text read out above the command line could not be copied.
 *
 * Two causes, and the fix has to answer both because only one of them was
 * diagnosable from here:
 *
 * 1. **Selection.** Draft sets `user-select: none` on eight chrome surfaces, which
 *    is right — dragging across a toolbar should not select it. A READ-OUT
 *    transcript is the one piece of chrome whose whole value is taking text out of
 *    it, so it now says `user-select: text` for itself rather than depending on
 *    which ancestor is asked.
 * 2. **No menu.** `nativeContextMenu.ts` suppresses the webview menu everywhere
 *    except EDITABLE fields, so their Cut/Copy/Paste survives. The log is not
 *    editable, so it was suppressed with the rest of the chrome and nothing
 *    replaced it. **An exemption written for `<input>` does not reach a
 *    transcript.**
 *
 * ⚠ The exact platform behaviour could not be reproduced outside the Tauri build,
 * so the fix is the one that holds whichever cause it was.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

const LOG: LogLine[] = [
  { kind: "input", text: "LINE" },
  { kind: "info", text: "Specify first point" },
  { kind: "error", text: "Nothing selected" },
];

const render = (log: readonly LogLine[] = LOG) => {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
  } as never);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CommandLine
        session={session}
        log={log}
        prompt=""
        busy={false}
        onSubmit={() => {}}
        onCancel={() => {}}
        inputRef={createRef<HTMLInputElement>()}
      />,
    ),
  );
  return host;
};

/** The scrollable transcript — the element the report is about. */
const logEl = (el: HTMLElement): HTMLElement => {
  const found = [...el.querySelectorAll<HTMLElement>("div")].find(
    (d) => d.style.overflowY === "auto" && d.style.userSelect === "text",
  );
  expect(found, "no transcript element with overflowY:auto found").toBeDefined();
  return found!;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.restoreAllMocks();
});

describe("⛔ the command-line transcript can be copied", () => {
  it("⛔⛔ says user-select: text for ITSELF, not by inheritance", () => {
    // ⚠ Read off the element, so an ancestor rule changing cannot quietly undo it.
    expect(logEl(render()).style.userSelect).toBe("text");
  });

  it("⚠ vacuity — the transcript really rendered the lines", () => {
    expect(logEl(render()).textContent).toContain("Specify first point");
  });

  /**
   * ⛔⛔ Right-click must open DRAFT's menu. Before this, the event reached the
   * document suppressor, which cancelled the native menu and offered nothing.
   */
  it("⛔⛔ right-click opens a menu offering Copy and Copy all", () => {
    const el = render();
    act(() => {
      logEl(el).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 40 }),
      );
    });
    const text = document.body.textContent ?? "";
    expect(text, "no Copy item appeared").toContain("Copy");
    expect(text).toContain("Copy all");
  });

  /**
   * ⛔⛔ **Copy all copies the TRANSCRIPT, not the laid-out DOM text** — `log` is
   * the same array the lines render from, so what is copied is what was read out,
   * and an input line keeps its `>` marker the way the drafter saw it.
   */
  it("⛔⛔ Copy all writes the whole transcript to the clipboard", async () => {
    const writes: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: (t: string) => (writes.push(t), Promise.resolve()) },
    });
    const el = render();
    act(() => {
      logEl(el).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }),
      );
    });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (n) => n.textContent === "Copy all",
    );
    expect(item, "no Copy all menuitem to activate").toBeDefined();
    // ⚠ `pointerdown`, not `click`: `ContextMenu` fires items on `onPointerDown`
    // so a menu choice cannot be lost to a drag. A `.click()` here silently does
    // nothing and reads as the clipboard failing.
    act(() => {
      item!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });

    expect(writes, "nothing was written to the clipboard").toHaveLength(1);
    expect(writes[0]).toContain("> LINE");
    expect(writes[0]).toContain("Specify first point");
    expect(writes[0], "an error line is part of the transcript too").toContain("Nothing selected");
  });
});
