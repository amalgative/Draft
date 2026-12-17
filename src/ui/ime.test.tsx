// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandLine } from "./CommandLine";
import { isImeComposing } from "./ime";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe("isImeComposing and CommandLine IME guard", () => {
  it("detects native isComposing, Process key, keyCode 229, and explicit composing flag", () => {
    expect(isImeComposing(new KeyboardEvent("keydown", { key: "Enter" }))).toBe(false);
    expect(isImeComposing(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }))).toBe(true);
    expect(isImeComposing(new KeyboardEvent("keydown", { key: "Process" }))).toBe(true);
    const k229 = new KeyboardEvent("keydown", { key: "Enter" });
    Object.defineProperty(k229, "keyCode", { value: 229 });
    expect(isImeComposing(k229)).toBe(true);
    expect(isImeComposing(new KeyboardEvent("keydown", { key: "Enter" }), true)).toBe(true);
  });

  it("ignores Enter/Escape during IME composition in CommandLine and submits once composition ends", () => {
    const drawing = new Drawing("ime", "IME Test");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const runSpy = vi.spyOn(session, "run");
    const onCancel = vi.fn();

    const inputRef = createRef<HTMLInputElement | null>();

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <CommandLine
          session={session}
          log={[]}
          prompt=""
          busy={false}
          onSubmit={() => {}}
          onCancel={onCancel}
          inputRef={inputRef}
        />,
      );
    });

    const input = host.querySelector("input")!;
    act(() => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "らいん" }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(onCancel).not.toHaveBeenCalled();

    act(() => {
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "LINE" }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    runSpy.mockRestore();
  });
});
