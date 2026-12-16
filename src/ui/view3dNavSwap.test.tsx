// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { View3D } from "./View3D";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";

vi.mock("three", async (importOriginal) => {
  const real = await importOriginal<typeof import("three")>();
  class WebGLRenderer {
    domElement = document.createElement("canvas");
    setPixelRatio() {}
    setSize() {}
    setClearColor() {}
    render() {}
    dispose() {}
    getPixelRatio() {
      return 1;
    }
  }
  return { ...real, WebGLRenderer };
});

const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const realGetContext = HTMLCanvasElement.prototype.getContext;
let roots: Root[] = [];

beforeAll(() => {
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterAll(() => {
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  HTMLCanvasElement.prototype.getContext = realGetContext;
});

beforeEach(() => {
  useSettingsStore.getState().setDrafting({ view3dNavMode: "list" });
});

afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({ view3dNavMode: "list" });
});

function mountView3D() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(<View3D drawing={drawing} session={session} />));
  return host;
}

describe("3D view list <-> ViewCube right-click swap", () => {
  it("synchronizes view3dNavMode and showViewCube cleanly", () => {
    const store = useSettingsStore.getState();
    store.setDrafting({ view3dNavMode: "cube" });
    expect(useSettingsStore.getState().drafting.showViewCube).toBe(true);
    expect(useSettingsStore.getState().drafting.view3dNavMode).toBe("cube");

    store.setDrafting({ view3dNavMode: "list" });
    expect(useSettingsStore.getState().drafting.showViewCube).toBe(false);

    store.setDrafting({ showViewCube: true });
    expect(useSettingsStore.getState().drafting.view3dNavMode).toBe("both");

    store.setDrafting({ showViewCube: false });
    expect(useSettingsStore.getState().drafting.view3dNavMode).toBe("list");
  });

  it("swaps between preset view list, ViewCube gizmo, and both on right-click while keeping visual style accessible", () => {
    const host = mountView3D();
    expect(host.querySelector(".view3d-presets")).not.toBeNull();
    expect(host.querySelector(".viewcube")).toBeNull();
    expect(host.querySelector(".vs-sel")).not.toBeNull();

    // Right-click the preset view list -> choose 3D ViewCube
    act(() => {
      host.querySelector(".view3d-presets")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 40, button: 2 }),
      );
    });
    const cubeBtn = [...document.querySelectorAll<HTMLButtonElement>(".context-menu .context-menu-choices button")]
      .find((b) => b.textContent === t("3d.navMode.cube"));
    expect(cubeBtn).toBeDefined();
    act(() => cubeBtn!.click());

    expect(host.querySelector(".view3d-presets")).toBeNull();
    expect(host.querySelector(".viewcube")).not.toBeNull();
    expect(host.querySelector(".vs-sel")).not.toBeNull();

    // Right-click the ViewCube -> choose Both, then View list
    act(() => {
      host.querySelector(".viewcube")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 40, button: 2 }),
      );
    });
    const bothBtn = [...document.querySelectorAll<HTMLButtonElement>(".context-menu .context-menu-choices button")]
      .find((b) => b.textContent === t("3d.navMode.both"));
    expect(bothBtn).toBeDefined();
    act(() => bothBtn!.click());

    expect(host.querySelector(".view3d-presets")).not.toBeNull();
    expect(host.querySelector(".viewcube")).not.toBeNull();

    act(() => {
      host.querySelector(".viewcube")!.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 40, button: 2 }),
      );
    });
    const listBtn = [...document.querySelectorAll<HTMLButtonElement>(".context-menu .context-menu-choices button")]
      .find((b) => b.textContent === t("3d.navMode.list"));
    expect(listBtn).toBeDefined();
    act(() => listBtn!.click());

    expect(host.querySelector(".view3d-presets")).not.toBeNull();
    expect(host.querySelector(".viewcube")).toBeNull();
  });
});
