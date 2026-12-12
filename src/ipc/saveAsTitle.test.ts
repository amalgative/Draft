import { afterEach, describe, expect, it, vi } from "vitest";
import { pickSaveAs, pickSaveDrawing } from "./commands";
import { serveFileDialog, type FileDialogRequest } from "../ui/common/fileDialogRequest";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * The title of the chooser `pickSaveAs` raises, in the drafter's language.
 *
 * ⚠⚠ It was `Save ${label}` — English in every language — and it lived on the
 * DESKTOP branch, behind `hasTauri()`, which no vitest file runs by default. So
 * this file makes `hasTauri()` true for its own cases only, by the one property
 * it reads, and answers the request with a mounted surface that records it.
 */

async function titleOf(pick: () => Promise<string | null>): Promise<FileDialogRequest> {
  let seen: FileDialogRequest | null = null;
  const stop = serveFileDialog((req, resolve) => {
    seen = req;
    resolve(null);
  });
  try {
    await pick();
  } finally {
    stop();
  }
  expect(seen, "the desktop branch raised the chooser").not.toBeNull();
  return seen!;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetLanguageSource();
});

describe("pickSaveAs' chooser title", () => {
  it("⚠ the premise: without the stub this file would test the BROWSER branch", async () => {
    // With no Tauri, pickSaveAs never raises a chooser at all — so a title test
    // that forgot the stub would pass by asserting nothing.
    let raised = false;
    const stop = serveFileDialog((_req, resolve) => {
      raised = true;
      resolve(null);
    });
    try {
      await pickSaveAs("a.dxf", "DXF", "dxf");
    } finally {
      stop();
    }
    expect(raised).toBe(false);
  });

  it("is English in English", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    const req = await titleOf(() => pickSaveAs("a.dxf", "DXF", "dxf"));
    expect(req.title).toBe("Save DXF");
  });

  it("is French in French — the template, its colon spacing and the drawing's own format label", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    setLanguageSource(() => "fr-FR");
    expect((await titleOf(() => pickSaveAs("a.dxf", "DXF", "dxf"))).title).toBe("Enregistrer : DXF");
    const drawing = await titleOf(() => pickSaveDrawing("a.amdr"));
    expect(drawing.title).toBe("Enregistrer : Dessin Amalgative");
    expect(drawing.formats[0]?.label).toBe("Dessin Amalgative");
  });
});
