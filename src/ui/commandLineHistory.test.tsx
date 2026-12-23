// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandLine } from "./CommandLine";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { registry } from "../commands/registry";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { resetLog, seedInputs, type LogLine } from "../state/commandLog";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  resetLog();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  resetLog();
  registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
  resetLanguageSource();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function harness(log: LogLine[]) {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const submitted: string[] = [];
  const inputRef = createRef<HTMLInputElement>();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CommandLine
        session={session}
        log={log}
        prompt={session.prompt}
        busy={false}
        onSubmit={(s) => submitted.push(s)}
        onCancel={() => {}}
        inputRef={inputRef}
      />,
    ),
  );
  const input = () => host!.querySelector("input")!;
  const value = () => input().value;
  const typeValue = (next: string) => {
    const el = input();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (k: string) =>
    input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  return { submitted, value, typeValue, key };
}

const inputLines = (items: string[]): LogLine[] =>
  items.flatMap((text) => [
    { kind: "input" as const, text },
    { kind: "info" as const, text: "ok" },
  ]);

describe("CommandLine ArrowUp / ArrowDown history traversal", () => {
  it("steps back through multiple real commands without getting stuck on autocomplete", async () => {
    const { value, key } = harness(inputLines(["LINE", "CIRCLE", "ZOOM", "MOVE"]));

    // Every one of these matches registry.search(), which used to swallow the second ArrowUp.
    expect(registry.search("MOVE").length).toBeGreaterThan(0);

    act(() => void key("ArrowUp"));
    expect(value()).toBe("MOVE");
    expect(host!.textContent).not.toContain("Move");

    act(() => void key("ArrowUp"));
    expect(value()).toBe("ZOOM");

    act(() => void key("ArrowUp"));
    expect(value()).toBe("CIRCLE");

    act(() => void key("ArrowUp"));
    expect(value()).toBe("LINE");

    // Clamps at oldest entry.
    act(() => void key("ArrowUp"));
    expect(value()).toBe("LINE");
  });

  it("steps back forward with ArrowDown and restores the partially typed draft", () => {
    const { value, typeValue, key } = harness(inputLines(["LINE", "CIRCLE", "MOVE"]));
    act(() => typeValue("ci"));

    // First ArrowUp while suggestions are showing moves inside autocomplete;
    // test draft restoration starting from an empty/unmatched draft string.
    act(() => typeValue("zzz"));
    act(() => void key("ArrowUp"));
    expect(value()).toBe("MOVE");

    act(() => void key("ArrowUp"));
    expect(value()).toBe("CIRCLE");

    act(() => void key("ArrowDown"));
    expect(value()).toBe("MOVE");

    act(() => void key("ArrowDown"));
    expect(value()).toBe("zzz");
  });

  it("cycles seamlessly into restored previous-session history from seedInputs", () => {
    seedInputs(["ARC", "ROTATE"]);
    const { value, key } = harness(inputLines(["LINE", "CIRCLE"]));

    act(() => void key("ArrowUp"));
    expect(value()).toBe("CIRCLE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("LINE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("ROTATE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("ARC");
  });

  it("skips blank and consecutive duplicate history entries", () => {
    const { value, key } = harness(inputLines(["LINE", "   ", "LINE", "CIRCLE", "CIRCLE", "MOVE"]));

    act(() => void key("ArrowUp"));
    expect(value()).toBe("MOVE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("CIRCLE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("LINE");
  });

  it("exits history mode on edit or Escape so autocomplete and fresh ArrowUp work again", async () => {
    const { value, typeValue, key } = harness(inputLines(["LINE", "CIRCLE", "MOVE"]));

    act(() => void key("ArrowUp"));
    expect(value()).toBe("MOVE");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("CIRCLE");

    // Editing exits history mode and restores suggestions.
    act(() => typeValue("pl"));
    await settle();
    expect(registry.search("pl").length).toBeGreaterThan(1);
    const second = registry.search("pl")[1]!.title;
    expect(host!.textContent).toContain(second);

    // Escape clears text and resets history index so next ArrowUp starts at latest command.
    act(() => void key("Escape"));
    expect(value()).toBe("");
    act(() => void key("ArrowUp"));
    expect(value()).toBe("MOVE");
  });

  it("submits the exact recalled line on Enter", () => {
    const { submitted, key } = harness(inputLines(["LINE", "UNKNOWN_CUSTOM", "MOVE"]));

    act(() => void key("ArrowUp"));
    act(() => void key("ArrowUp"));
    act(() => void key("Enter"));
    expect(submitted).toEqual(["UNKNOWN_CUSTOM"]);
  });

  it("keeps ArrowDown / ArrowUp autocomplete navigation working when typing a prefix", async () => {
    const { submitted, typeValue, key } = harness(inputLines(["LINE", "CIRCLE"]));
    act(() => typeValue("pl"));
    await settle();
    const second = registry.search("pl")[1]!;
    act(() => void key("ArrowDown"));
    act(() => void key("Enter"));
    expect(registry.resolve(submitted[0]!)?.id).toBe(second.id);
  });
});
