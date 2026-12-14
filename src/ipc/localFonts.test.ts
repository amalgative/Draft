// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fontsAvailable } from "./commands";
import {
  extractLocalFamilies,
  queryGrantedLocalFonts,
  requestLocalFonts,
  resetLocalFontsForTest,
  subscribeLocalFonts,
  supportsLocalFonts,
} from "./localFonts";

const origPermissionsDesc = Object.getOwnPropertyDescriptor(navigator, "permissions");

function stubPermissions(query: (desc: PermissionDescriptor) => Promise<{ state: PermissionState }>) {
  Object.defineProperty(navigator, "permissions", {
    value: { query },
    configurable: true,
  });
}

describe("localFonts", () => {
  afterEach(() => {
    resetLocalFontsForTest();
    delete (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts;
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    if (origPermissionsDesc) {
      Object.defineProperty(navigator, "permissions", origPermissionsDesc);
    } else {
      delete (navigator as unknown as { permissions?: unknown }).permissions;
    }
    vi.restoreAllMocks();
  });

  it("extracts sorted, deduplicated public families and strips private dot-families", () => {
    const got = extractLocalFamilies([
      { family: "Helvetica Neue" },
      { family: "helvetica neue" },
      { family: ".SF NS" },
      { family: '"Arial"' },
      { family: "" },
      { family: "Consolas" },
    ]);
    expect(got).toEqual(["Arial", "Consolas", "Helvetica Neue"]);
  });

  it("supportsLocalFonts is true only on web when queryLocalFonts is available", () => {
    expect(supportsLocalFonts()).toBe(false);
    (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = async () => [];
    expect(supportsLocalFonts()).toBe(true);
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(supportsLocalFonts()).toBe(false);
  });

  it("queryGrantedLocalFonts never prompts when permission is not granted", async () => {
    const queryLocalFonts = vi.fn(async () => [{ family: "Arial" }]);
    (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = queryLocalFonts;
    stubPermissions(async () => ({ state: "prompt" }));

    expect(await queryGrantedLocalFonts()).toEqual([]);
    expect(queryLocalFonts).not.toHaveBeenCalled();
  });

  it("queryGrantedLocalFonts loads and caches when permission is granted", async () => {
    const queryLocalFonts = vi.fn(async () => [{ family: "Inter" }, { family: "Arial" }]);
    (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = queryLocalFonts;
    stubPermissions(async () => ({ state: "granted" }));

    expect(await fontsAvailable()).toEqual(["Arial", "Inter"]);
    expect(await fontsAvailable()).toEqual(["Arial", "Inter"]);
    expect(queryLocalFonts).toHaveBeenCalledTimes(1);
  });

  it("requestLocalFonts caches, notifies subscribers, and handles permission denial", async () => {
    const listener = vi.fn();
    const unsub = subscribeLocalFonts(listener);
    (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = vi.fn(async () => [
      { family: "Fira Code" },
      { family: "Arial" },
    ]);

    const res = await requestLocalFonts();
    expect(res).toEqual({ status: "loaded", families: ["Arial", "Fira Code"] });
    expect(listener).toHaveBeenCalledWith(["Arial", "Fira Code"]);
    expect(await fontsAvailable()).toEqual(["Arial", "Fira Code"]);
    unsub();

    resetLocalFontsForTest();
    (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = vi.fn(async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    });
    expect(await requestLocalFonts()).toEqual({ status: "denied" });
  });
});
