// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ShortcutsCheatSheetModal } from "./ShortcutsCheatSheetModal";

describe("ShortcutsCheatSheetModal", () => {
  it("renders grouped shortcuts with platform modifiers, filters by search, and closes on Escape", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const onClose = vi.fn();

    act(() => {
      root.render(
        <ShortcutsCheatSheetModal open onClose={onClose} platformOverride />,
      );
    });

    const modal = host.querySelector('[data-testid="shortcuts-cheatsheet-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain("⌘+S");
    expect(modal?.textContent).toContain("RTBENCH");

    const input = host.querySelector('[data-testid="shortcuts-cheatsheet-search"]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "RTBENCH");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(modal?.textContent).toContain("RTBENCH");
    expect(modal?.textContent).not.toContain("F10");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      root.render(
        <ShortcutsCheatSheetModal open onClose={onClose} platformOverride={false} />,
      );
    });
    expect(modal?.textContent).toContain("Ctrl+S");

    act(() => root.unmount());
    host.remove();
  });
});
