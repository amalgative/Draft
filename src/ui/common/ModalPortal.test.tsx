// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ModalPortal } from "./ModalPortal";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe("ModalPortal", () => {
  it("mounts modal content directly under document.body and closes on Escape", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onEscape = vi.fn();
    const root = createRoot(host);

    act(() => {
      root.render(
        <ModalPortal onEscape={onEscape}>
          <div data-testid="portaled-dialog">Dialog</div>
        </ModalPortal>,
      );
    });

    expect(host.querySelector('[data-testid="portaled-dialog"]')).toBeNull();
    const el = document.body.querySelector('[data-testid="portaled-dialog"]');
    expect(el).not.toBeNull();
    expect(el?.parentElement).toBe(document.body);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onEscape).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    host.remove();
    expect(document.body.querySelector('[data-testid="portaled-dialog"]')).toBeNull();
  });
});
