// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandLine } from "./CommandLine";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore, type DraftingSettings } from "../state/settingsStore";
import { applyFiles, filesFor } from "../state/settingsPersistence";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { MAX_COMMAND_LINES, MIN_COMMAND_LINES, clampLines } from "./commandLineSize";
import { CATALOG } from "../i18n/catalog";

/**
 * §10.5's command-line height as a SETTING (added 2026-09-29): four lines on a
 * fresh profile, a Settings row with a range, and a DRAG that writes the same
 * field — so the setting always reads what the drafter last did, and it persists.
 *
 * ⚠ The drag half is driven through the real strip, because "a drag updates the
 * setting" is a claim about the component's pointer-up, and a test that called
 * `setDrafting` itself would be asserting its own fixture.
 */

const shipped = (): DraftingSettings => useSettingsStore.getInitialState().drafting;
const LINE_PX = 12 * 1.5; // the shipped font size × line height, as CommandLine computes it

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const render = (prompt = "") => {
  const session = new CommandSession(new Drawing("d", "D"), {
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
        log={[{ kind: "info", text: "ready" }]}
        prompt={prompt}
        busy={false}
        onSubmit={() => {}}
        onCancel={() => {}}
        inputRef={createRef<HTMLInputElement>()}
      />,
    ),
  );
  return host;
};

/** The log box, whose height IS the number of visible lines. */
const logHeight = (el: HTMLElement): number => {
  const box = [...el.querySelectorAll<HTMLElement>("div")].find(
    (d) => d.style.overflowY === "auto" && d.style.userSelect === "text",
  );
  expect(box, "no log box rendered").toBeDefined();
  return parseFloat(box!.style.height);
};

const strip = (el: HTMLElement): HTMLElement => {
  const s = el.querySelector<HTMLElement>('[role="separator"]');
  expect(s, "no resize strip rendered").not.toBeNull();
  // jsdom has no pointer capture; the component only needs the call to exist.
  s!.setPointerCapture = () => {};
  return s!;
};

const pointer = (type: string, clientY: number) =>
  new MouseEvent(type, { bubbles: true, clientY }) as unknown as PointerEvent;

beforeEach(() => {
  useSettingsStore.setState({ drafting: { ...shipped() } });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  useSettingsStore.setState({ drafting: { ...shipped() } });
});

describe("the default — FOUR lines at start-up", () => {
  it("a fresh profile gets four", () => {
    expect(shipped().commandLines).toBe(4);
  });

  it("and the command line RENDERS four lines on a fresh profile", () => {
    expect(logHeight(render())).toBe(4 * LINE_PX);
  });

  it("⚠ the hint states the default, and states the same number the store ships", () => {
    // A hint that says "Four by default" over a store that ships five is a
    // sentence a drafter reads and is misled by. English and French both.
    expect(CATALOG["interface.commandLines.hint"]).toMatch(/^Four by default\./);
    expect(shipped().commandLines).toBe(4);
  });
});

describe("the setting — a Settings row with a range", () => {
  const row = ALL_SETTING_ROWS.find((r) => r.key === "commandLines");

  it("is a row in Settings, typed as CMDLINES", () => {
    expect(row, "no Settings row for commandLines").toBeDefined();
    expect(row!.command).toBe("CMDLINES");
  });

  it("offers 1 to 30 whole lines — the same bounds the drag and CMDLINES clamp to", () => {
    expect(row!.control).toMatchObject({ kind: "number", min: MIN_COMMAND_LINES, max: MAX_COMMAND_LINES, step: 1 });
    expect([MIN_COMMAND_LINES, MAX_COMMAND_LINES]).toEqual([1, 30]);
    expect(clampLines(0)).toBe(1);
    expect(clampLines(99)).toBe(30);
    expect(clampLines(5.6)).toBe(6);
  });

  it("changing it to 6 shows 6 lines", () => {
    const el = render();
    act(() => useSettingsStore.getState().setDrafting({ commandLines: 6 }));
    expect(logHeight(el)).toBe(6 * LINE_PX);
  });

  it("⚠ the hint says which wins between the setting and a drag", () => {
    const en = CATALOG["interface.commandLines.hint"];
    expect(en).toMatch(/drag/i);
    expect(en).toMatch(/last/i);
  });
});

describe("⛔ a quarter of the WINDOW is the ceiling (fix/066-small-five)", () => {
  // Sixteen lines — a real profile's value — took 343 px of a 771 px window with
  // the status bar and left the Properties stack 124 px. The setting is kept;
  // what is SHOWN is capped, and comes back whole on a taller window.
  const original = window.innerHeight;
  const setWindow = (h: number) => {
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: h });
    act(() => void window.dispatchEvent(new Event("resize")));
  };
  afterEach(() => setWindow(original));

  it("sixteen stored lines show nine on a 771 px window, and sixteen once it is 1440", () => {
    setWindow(771);
    useSettingsStore.getState().setDrafting({ commandLines: 16 });
    const el = render();
    expect(logHeight(el)).toBe(9 * LINE_PX);
    expect(useSettingsStore.getState().drafting.commandLines, "the setting itself is kept").toBe(16);
    setWindow(1440);
    expect(logHeight(el)).toBe(16 * LINE_PX);
  });

  it("⚠ a drag cannot pass it, and stores what was SHOWN", () => {
    setWindow(771);
    const el = render();
    const s = strip(el);
    act(() => void s.dispatchEvent(pointer("pointerdown", 700)));
    act(() => void s.dispatchEvent(pointer("pointermove", 700 - 20 * LINE_PX)));
    act(() => void s.dispatchEvent(pointer("pointerup", 700 - 20 * LINE_PX)));
    expect(logHeight(el)).toBe(9 * LINE_PX);
    expect(useSettingsStore.getState().drafting.commandLines).toBe(9);
  });
});

describe("⚠⚠ a DRAG updates the setting, and the setting persists", () => {
  it("dragging the strip up by four lines writes 8 to the SAME field the Settings row reads", () => {
    const el = render();
    const s = strip(el);
    // Three acts, as three real events are: the pointer-up commits the height the
    // MOVE rendered, so the move has to have rendered first.
    act(() => void s.dispatchEvent(pointer("pointerdown", 500)));
    act(() => void s.dispatchEvent(pointer("pointermove", 500 - 4 * LINE_PX)));
    act(() => void s.dispatchEvent(pointer("pointerup", 500 - 4 * LINE_PX)));
    expect(useSettingsStore.getState().drafting.commandLines, "the drag did not reach the setting").toBe(8);
    expect(logHeight(el)).toBe(8 * LINE_PX);
  });

  it("a height the drafter chose survives a restart", () => {
    const chosen = { ...shipped(), commandLines: 8 };
    const f = filesFor(shipped(), chosen);
    expect(applyFiles(shipped(), f.settings, f.keybindings).commandLines).toBe(8);
  });

  it("⚠ a profile that never chose writes NOTHING about it, so the new default reaches it", () => {
    // The rule that makes a changed default land at all: only the DIFF is stored.
    // A profile carrying `"commandLines": 5` from the old default would keep five.
    expect(filesFor(shipped(), shipped()).settings).not.toContain("commandLines");
  });

  it("wraps long command prompts cleanly instead of pushing the input off-screen", () => {
    const longPrompt = `Specify node type [${Array.from({ length: 47 }, (_, i) => `node${i}`).join("/")}]: `;
    const el = render(longPrompt);
    const row = el.querySelector<HTMLElement>("[data-cmd-prompt-row]");
    expect(row).not.toBeNull();
    expect(row!.style.flexWrap).toBe("wrap");
    const span = row!.querySelector<HTMLElement>("span");
    expect(span!.style.whiteSpace).toBe("pre-wrap");
    expect(span!.style.overflowWrap).toBe("anywhere");
    expect(row!.querySelector("input")).not.toBeNull();
  });
});
