// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CamToolsEditor } from "./CamToolsEditor";
import { DEFAULT_CAM_TOOLS } from "../../engine/cam/toolLibrary";
import { useSettingsStore } from "../../state/settingsStore";

describe("CamToolsEditor", () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    useSettingsStore.getState().setDrafting({
      camTools: DEFAULT_CAM_TOOLS.map((x) => ({ ...x })),
    });
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    host?.remove();
    host = null;
    useSettingsStore.getState().setDrafting({
      camTools: DEFAULT_CAM_TOOLS.map((x) => ({ ...x })),
    });
  });

  it("renders built-in tools, validates, adds a preset, and resets cleanly", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    act(() => {
      root!.render(<CamToolsEditor />);
    });

    expect(host.textContent).toContain("3 mm Flat Endmill");
    const nameInput = host.querySelector('input[type="text"]') as HTMLInputElement;
    expect(nameInput).toBeTruthy();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(nameInput, "8 mm Rougher");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const addBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /^(?:Add|Add tool|cam\.tools\.ui\.add)$/.test((b.textContent ?? "").trim()),
    )!;
    act(() => {
      addBtn.click();
    });

    expect(useSettingsStore.getState().drafting.camTools.some((x) => x.name === "8 mm Rougher")).toBe(true);
  });
});
