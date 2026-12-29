import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOWNLOAD_MIME, FALLBACK_MIME, mimeFor } from "./downloadMime";
import {
  browserSaveName,
  pickSaveAs,
  pickSaveFormats,
  writeFileBytes,
  writeTextFile,
} from "./commands";
import { isMemPath } from "./browserFiles";
import { SAVE_FORMATS } from "../commands/file/saveFormats";
import { OPEN_EXTENSIONS } from "../commands/file/openFormats";
import { PDF_EXTENSION } from "../commands/file/transferCommands";
import { dxfOutCommand } from "../commands/file/dxfCommands";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { CommandContext } from "../commands/types";

/**
 * ## Browser downloads: the right NAME and the right TYPE (WEB_SCOPE W1)
 *
 * ⛔⛔ **Measured before W1, from the code this replaced:** every save picker
 * returned `dev-preview.amdr`, the writers appended their extension, and a DXF
 * exported from `Plan` downloaded as `dev-preview.amdr.dxf`; every binary
 * download was `application/pdf` and every text one `text/plain`.
 *
 * ⚠ vitest IS the browser branch (`hasTauri()` is false here), so the pickers
 * and writers below run their real fallback — only the DOM is stood in for, by
 * an anchor that records what it was told.
 */

interface Downloaded {
  name: string;
  type: string;
  size: number;
}

let downloads: Downloaded[] = [];

beforeEach(() => {
  downloads = [];
  const blobs = new Map<string, Blob>();
  let n = 0;
  const NativeURL = URL;
  class StubURL extends NativeURL {
    static override createObjectURL(blob: Blob): string {
      const url = `blob:test/${++n}`;
      blobs.set(url, blob);
      return url;
    }
    static override revokeObjectURL(): void {}
  }
  vi.stubGlobal("URL", StubURL);
  vi.stubGlobal("document", {
    createElement: () => {
      const a = { href: "", download: "", click: () => {} };
      a.click = () => {
        const blob = blobs.get(a.href)!;
        downloads.push({ name: a.download, type: blob.type, size: blob.size });
      };
      return a;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("⛔ the MIME table", () => {
  /**
   * ⚠ Pinned WHOLE, so a row changed by accident fails here with the diff
   * rather than downloading as something else. Registered IANA types, except
   * where the note says otherwise.
   */
  it("says what each format IS", () => {
    expect(DOWNLOAD_MIME).toEqual({
      dxf: "image/vnd.dxf",
      dwg: "image/vnd.dwg",
      step: "model/step",
      stp: "model/step",
      stl: "model/stl",
      obj: "model/obj",
      ply: "text/plain",
      sat: "text/plain",
      glb: "model/gltf-binary",
      usda: "text/plain",
      "3mf": "model/3mf",
      igs: "model/iges",
      "3dm": "application/octet-stream",
      pdf: "application/pdf",
      svg: "image/svg+xml",
      csv: "text/csv",
      md: "text/markdown",
      json: "application/json",
      txt: "text/plain",
      zip: "application/zip",
      amdr: "application/vnd.sqlite3",
      amdt: "application/vnd.sqlite3",
      amsys: "application/vnd.sqlite3",
      ambd: "application/vnd.sqlite3",
    });
  });

  /**
   * ⛔⛔ **DERIVED from what Draft writes, not from this table** — a writer
   * added to `SAVE_FORMATS` with no row here would otherwise download as
   * octet-stream and nothing would say so. The other writers are the ones
   * outside that list: PLOT's PDF, ATTEXT's CSV, the licence's Markdown and
   * PACKAGE's ZIP.
   */
  it("⛔ every format Draft WRITES has a row", () => {
    const written = [
      ...SAVE_FORMATS.map((f) => f.extension),
      PDF_EXTENSION,
      "csv",
      "md",
      "zip",
      // ⚠ Draft's OWN documents too, from OPEN's list — a `.amsys` added there
      // with no row here would download as octet-stream (2026-10-02).
      ...OPEN_EXTENSIONS,
    ];
    expect(written.length, "the writer list came back empty — the check is blind").toBeGreaterThan(7);
    const missing = written.filter((e) => !(e in DOWNLOAD_MIME));
    expect(missing).toEqual([]);
  });

  /**
   * ⚠ ONE octet-stream row, and it is named: `.3dm` has no IANA registration.
   * A second one appearing would be a format whose type nobody looked up.
   */
  it("⚠ only 3DM is octet-stream, on purpose", () => {
    const octet = Object.entries(DOWNLOAD_MIME)
      .filter(([, type]) => type === FALLBACK_MIME)
      .map(([ext]) => ext);
    expect(octet).toEqual(["3dm"]);
  });

  it("reads the extension off the LAST segment, case-insensitively", () => {
    expect(mimeFor("Plan.DXF")).toBe("image/vnd.dxf");
    expect(mimeFor("out/Plan.dwg")).toBe("image/vnd.dwg");
    // ⚠ A dotted DIRECTORY says nothing about the file.
    expect(mimeFor("v1.2/plan")).toBe(FALLBACK_MIME);
    expect(mimeFor("plan")).toBe(FALLBACK_MIME);
    expect(mimeFor("plan.unheard")).toBe(FALLBACK_MIME);
  });
});

describe("⛔ a browser download carries its format's type", () => {
  /**
   * ⛔⛔ **The pin that flipped.** `writeFileBytes` labelled EVERY download
   * `application/pdf`; a DWG now says it is a DWG.
   */
  it.each([
    ["Plan.dwg", "image/vnd.dwg"],
    ["Plan.3dm", "application/octet-stream"],
    ["Plan.zip", "application/zip"],
    ["Plan-Sheet1.pdf", "application/pdf"],
  ])("bytes written to %s download as %s", async (name, type) => {
    await writeFileBytes(name, new Uint8Array([1, 2, 3]));
    expect(downloads).toEqual([{ name, type, size: 3 }]);
  });

  it.each([
    ["Plan.dxf", "image/vnd.dxf"],
    ["Plan.step", "model/step"],
    ["Plan.stl", "model/stl"],
    ["Plan.obj", "model/obj"],
    ["Plan-attributes.csv", "text/csv"],
  ])("text written to %s downloads as %s", async (name, type) => {
    await writeTextFile(name, "abc");
    expect(downloads).toEqual([{ name, type, size: 3 }]);
  });
});

describe("⛔ a browser download is named for the DRAWING", () => {
  it("the save pickers answer the name the caller composed", async () => {
    expect(await pickSaveAs("Plan.dxf", "DXF", "dxf")).toBe("Plan.dxf");
    expect(await pickSaveAs("Plan-attributes.csv", "CSV", "csv")).toBe("Plan-attributes.csv");
    // ⚠ EXPORT's default row: a DXF under the drawing's name.
    expect(await pickSaveFormats("Plan.dxf", [{ label: "DXF", extensions: ["dxf"] }])).toBe("Plan.dxf");
  });

  it("⚠ the extension is enforced, not trusted", () => {
    expect(browserSaveName("Plan", "dxf")).toBe("Plan.dxf");
    expect(browserSaveName("Plan.DXF", "dxf")).toBe("Plan.DXF");
    expect(browserSaveName("drawings/Plan.dxf", "dxf")).toBe("Plan.dxf");
  });

  /**
   * ⚠⚠ **W2 replaced W1's line here.** Draft's own format went to the browser's
   * one storage slot; it is now a real file, so SAVE AS answers a NEW path per
   * save, named for the drawing — a token, so two drawings called `Plan` saved in
   * one tab cannot share a file and merge their version logs.
   */
  it("⚠ Draft's OWN format answers a fresh path named for the drawing — not the slot", async () => {
    const a = await pickSaveAs("Plan.amdr", "Amalgative drawing", "amdr");
    const b = await pickSaveFormats("Plan.amdr", [{ label: "Amalgative drawing", extensions: ["amdr"] }]);
    for (const p of [a, b]) {
      expect(p && isMemPath(p), `${p} is not a token`).toBe(true);
      expect(p!.split("/").pop()).toBe("Plan.amdr");
    }
    expect(a, "two saves were handed ONE path").not.toBe(b);
  });

  /**
   * ⛔⛔ **END TO END, through the real command.** `DXFOUT` on a drawing named
   * `Plan` downloads `Plan.dxf` as `image/vnd.dxf` — it downloaded
   * `dev-preview.amdr.dxf` as `text/plain`.
   */
  it("⛔ DXFOUT on `Plan` downloads Plan.dxf, typed as DXF", async () => {
    const drawing = new Drawing("d", "Plan");
    drawing.add(makeLine("l1", pt(0, 0), pt(10, 0), drawing.activeLayer));
    const said: string[] = [];
    const ctx = { drawing, echo: (s: string) => said.push(s) } as unknown as CommandContext;
    await dxfOutCommand.run(ctx);
    expect(downloads.map((d) => [d.name, d.type])).toEqual([["Plan.dxf", "image/vnd.dxf"]]);
    expect(downloads[0]!.size).toBeGreaterThan(100);
  });
});
