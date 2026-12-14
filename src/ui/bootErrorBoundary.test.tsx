// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BootErrorBoundary, renderBootError } from "./BootErrorBoundary";
import { CATALOG } from "../i18n/catalog";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

function Boom(): null {
  throw new Error("boom during render");
}

describe("BootErrorBoundary", () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    setLanguageSource(() => "en-US");
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    if (root) {
      act(() => root!.unmount());
      root = null;
    }
    host.remove();
    resetLanguageSource();
    vi.restoreAllMocks();
  });

  it("renders children unchanged when boot succeeds", () => {
    root = createRoot(host);
    act(() => {
      root!.render(h(BootErrorBoundary, null, h("span", null, "ready")));
    });
    expect(host.textContent).toBe("ready");
  });

  it("catches render errors and displays the error fallback instead of a blank page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    root = createRoot(host);
    act(() => {
      root!.render(h(BootErrorBoundary, null, h(Boom)));
    });
    expect(host.textContent).toContain(CATALOG["boot.error.title"]);
    expect(host.textContent).toContain("boom during render");
    const btn = host.querySelector("button");
    expect(btn?.textContent).toBe(CATALOG["boot.error.reload"]);
  });

  it("renderBootError mounts a visible error screen into the root element", () => {
    act(() => {
      renderBootError(host, new Error("startup ipc failed"));
    });
    expect(host.textContent).toContain(CATALOG["boot.error.title"]);
    expect(host.textContent).toContain("startup ipc failed");
    expect(host.querySelector("button")?.textContent).toBe(CATALOG["boot.error.reload"]);
  });
});
