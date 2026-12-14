// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fontFor, fontsAvailable } from "./commands";
import {
  extractLocalFamilies,
  familyNameFromFileName,
  loadFontFileBytes,
  queryGrantedLocalFonts,
  readOpenTypeFamilyName,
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

  /** Build a minimal valid SFNT binary containing a `name` table for unit tests. */
  function makeSyntheticSfnt(records: Array<{ platformId: number; nameId: number; text: string }>): Uint8Array {
    const encoded = records.map((r) => {
      const utf16 = r.platformId === 3 || r.platformId === 0;
      const bytes = new Uint8Array(r.text.length * (utf16 ? 2 : 1));
      for (let i = 0; i < r.text.length; i++) {
        const code = r.text.charCodeAt(i);
        if (utf16) {
          bytes[i * 2] = (code >> 8) & 0xff;
          bytes[i * 2 + 1] = code & 0xff;
        } else {
          bytes[i] = code & 0xff;
        }
      }
      return { ...r, bytes };
    });
    const headerLen = 12 + 16; // offset table + 1 table record ("name")
    const recordDirLen = 6 + encoded.length * 12;
    const stringBytesLen = encoded.reduce((n, r) => n + r.bytes.length, 0);
    const out = new Uint8Array(headerLen + recordDirLen + stringBytesLen);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x00010000, false);
    view.setUint16(4, 1, false);
    view.setUint32(12, 0x6e616d65, false); // "name"
    view.setUint32(20, headerLen, false);
    view.setUint32(24, recordDirLen + stringBytesLen, false);
    view.setUint16(headerLen + 2, encoded.length, false);
    view.setUint16(headerLen + 4, recordDirLen, false);

    let strOffset = 0;
    encoded.forEach((rec, idx) => {
      const p = headerLen + 6 + idx * 12;
      view.setUint16(p, rec.platformId, false);
      view.setUint16(p + 6, rec.nameId, false);
      view.setUint16(p + 8, rec.bytes.length, false);
      view.setUint16(p + 10, strOffset, false);
      out.set(rec.bytes, headerLen + recordDirLen + strOffset);
      strOffset += rec.bytes.length;
    });
    return out;
  }

  it("extracts SFNT family names (preferring Typographic nameID=16 & UTF-16BE) and formats filename fallbacks", () => {
    const ttf = makeSyntheticSfnt([
      { platformId: 1, nameId: 1, text: "MacFallback" },
      { platformId: 3, nameId: 1, text: "LegacyFamily" },
      { platformId: 3, nameId: 16, text: "IBM Plex Mono" },
    ]);
    expect(readOpenTypeFamilyName(ttf)).toBe("IBM Plex Mono");

    const macOnly = makeSyntheticSfnt([{ platformId: 1, nameId: 1, text: "Draft Sans" }]);
    expect(readOpenTypeFamilyName(macOnly)).toBe("Draft Sans");

    // Non-SFNT (e.g. wOFF / wOF2) and truncated buffers cleanly return null.
    expect(readOpenTypeFamilyName(new TextEncoder().encode("wOF2\x00\x01\x00\x00\x00\x00\x00\x00"))).toBeNull();
    expect(readOpenTypeFamilyName(new Uint8Array([1, 2, 3]))).toBeNull();

    expect(familyNameFromFileName("C:\\Fonts\\Archivo_Narrow-Regular.ttf")).toBe("Archivo Narrow Regular");
    expect(familyNameFromFileName("/tmp/SpaceMono.woff2")).toBe("SpaceMono");
  });

  it("loadFontFileBytes registers FontFace, notifies subscribers, merges fontsAvailable, and feeds fontFor for SFNT", async () => {
    const addedFaces: Array<{ family: string }> = [];
    const origFontFace = (globalThis as unknown as { FontFace?: unknown }).FontFace;
    const origDocFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    class MockFontFace {
      family: string;
      loaded = false;
      constructor(family: string) {
        this.family = family;
      }
      async load() {
        if (this.family === "BrokenFont") throw new Error("decode failed");
        this.loaded = true;
        return this;
      }
    }
    (globalThis as unknown as { FontFace?: unknown }).FontFace = MockFontFace;
    Object.defineProperty(document, "fonts", {
      value: { add: (face: { family: string }) => addedFaces.push(face) },
      configurable: true,
    });

    try {
      const listener = vi.fn();
      const unsub = subscribeLocalFonts(listener);

      const ttf = makeSyntheticSfnt([{ platformId: 3, nameId: 16, text: "Cad Mono" }]);
      expect(await loadFontFileBytes("cad-mono.ttf", ttf)).toEqual({ status: "loaded", family: "Cad Mono" });
      expect(addedFaces).toHaveLength(1);
      expect(listener).toHaveBeenCalledWith(["Cad Mono"]);
      expect(await fontsAvailable()).toEqual(["Cad Mono"]);

      const pdfHit = await fontFor("Cad Mono", false, false);
      expect(pdfHit?.matched).toBe("Cad Mono");
      expect(pdfHit?.bytes).toEqual(ttf);

      // WOFF2 renders in browser FontFace but cannot be directly embedded as SFNT in PDF export.
      const woff2 = new TextEncoder().encode("wOF2........");
      expect(await loadFontFileBytes("WebOnly.woff2", woff2)).toEqual({ status: "loaded", family: "WebOnly" });
      expect(await fontsAvailable()).toEqual(["Cad Mono", "WebOnly"]);
      expect(await fontFor("WebOnly", false, false)).toBeNull();

      // A failing FontFace.load leaves caches untouched and reports failed.
      expect(await loadFontFileBytes("BrokenFont.ttf", new Uint8Array([0]))).toEqual({ status: "failed" });
      expect(await fontsAvailable()).toEqual(["Cad Mono", "WebOnly"]);
      unsub();
    } finally {
      if (origFontFace === undefined) delete (globalThis as unknown as { FontFace?: unknown }).FontFace;
      else (globalThis as unknown as { FontFace?: unknown }).FontFace = origFontFace;
      if (origDocFonts) Object.defineProperty(document, "fonts", origDocFonts);
      else delete (document as unknown as { fonts?: unknown }).fonts;
    }
  });
});
