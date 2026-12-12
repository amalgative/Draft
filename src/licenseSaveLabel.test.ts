import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠⚠ **"Save a copy…" on the licence gate named its format in English.**
 *
 * `draftHost.saveTextAs` passed the literal `"Licence agreement"` to
 * `pickSaveAs`, which makes it BOTH the chooser's format row and the `{label}`
 * of its title — so a French drafter read *"Enregistrer : Licence agreement"*,
 * British-spelt, with the canonical English US everywhere else (I18N-1).
 *
 * ⚠ What is asserted is the label `pickSaveAs` RECEIVES, per language — the
 * value a drafter reads — not that a key exists. *A key existing is not a string
 * rendering.*
 */
const asked: string[] = [];
const extensions: string[] = [];

vi.mock("./ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("./ipc/commands")>("./ipc/commands");
  return {
    ...actual,
    pickSaveAs: vi.fn(async (_name: string, label: string, extension: string) => {
      asked.push(label);
      extensions.push(extension);
      return null; // the drafter cancelled: nothing is written
    }),
  };
});

import { draftHost } from "./licensing/draftHost";
import { resetLanguageSource, setLanguageSource } from "./i18n/t";

afterEach(() => {
  resetLanguageSource();
  asked.length = 0;
  extensions.length = 0;
});

describe("⛔ the licence copy's save label is the drafter's language", () => {
  it("French: Contrat de licence", async () => {
    setLanguageSource(() => "fr-FR");
    await draftHost.saveTextAs("agreement.md", "text");
    expect(asked).toEqual(["Contrat de licence"]);
  });

  it("canonical English is US-spelt, and en-GB keeps its overlay", async () => {
    // ⚠ The control: without it, a label that ignored the language entirely
    // would satisfy one of these and not the other.
    await draftHost.saveTextAs("agreement.md", "text");
    setLanguageSource(() => "en-GB");
    await draftHost.saveTextAs("agreement.md", "text");
    expect(asked).toEqual(["License agreement", "Licence agreement"]);
  });

  /**
   * ⛔ **An OPEN licence is saved as plain text, under its own label** (2026-10-13). The module
   * names the file `<id>.txt` for an open product's licence (`documentFileName`), and the chooser
   * followed a hard-coded "md" and "License agreement" — the Apache-2.0 text offered as a Markdown
   * agreement. The extension and the label now follow the name the module gives.
   */
  it("⛔ an open licence's .txt asks for License text, as .txt, in each reviewed language", async () => {
    await draftHost.saveTextAs("amalgative-draft-licence.txt", "text");
    setLanguageSource(() => "en-GB");
    await draftHost.saveTextAs("amalgative-draft-licence.txt", "text");
    setLanguageSource(() => "fr-FR");
    await draftHost.saveTextAs("amalgative-draft-licence.txt", "text");
    expect(asked).toEqual(["License text", "Licence text", "Texte de licence"]);
    expect(extensions).toEqual(["txt", "txt", "txt"]);
  });

  it("⚠ and an agreement still asks for .md — the control for the case above", async () => {
    await draftHost.saveTextAs("amalgative-draft-beta-2026-08.md", "text");
    expect(extensions).toEqual(["md"]);
  });
});
