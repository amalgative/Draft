import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ `desktop` flips the one question EXPORT asks of its host. The browser
 * branch of `pickSaveFormats` is the REAL one — no dialog, the default row —
 * and only the write is caught, because a test cannot hand a file over.
 */
let desktop = false;
const written: string[] = [];

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    hasTauri: () => desktop,
    pickSaveFormats: vi.fn(async (...args: Parameters<typeof actual.pickSaveFormats>) =>
      desktop ? "/tmp/plan.dxf" : actual.pickSaveFormats(...args),
    ),
    writeTextFile: vi.fn(async (path: string) => void written.push(path)),
  };
});

/**
 * ⚠⚠ **An IMPORT SIDE EFFECT, and it is load-bearing** — the command names are
 * read from `registryCore`, which is empty until `../registry` loads, and an
 * empty registry would make `{commands}` an empty list that still "passes" a
 * test that only looked for the sentence.
 */
import "../registry";
import { browserFormatNote, exportCommand } from "./transferCommands";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";
import { t, tIn } from "../../i18n/t";

function ctx(echoes: string[]): CommandContext {
  const d = new Drawing("d", "Plan");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
  return { drawing: d, echo: (text: string) => echoes.push(text) } as unknown as CommandContext;
}

afterEach(() => {
  desktop = false;
  written.length = 0;
});

/**
 * ⛔ **THE BROWSER'S EXPORT OFFERED NO LASER ROW AND DID NOT SAY SO** — 0.6.4
 * drive test, 2026-09-23. It writes DXF because there is no dialog to offer the
 * rows in; the laser profiles, DWG, STEP and the rest are each one typed command
 * away, and now the one sentence says which.
 */
describe("⛔ browser EXPORT says the other formats have their own commands", () => {
  it("names every command the desktop dropdown's other rows go to, PROFILEOUT among them", async () => {
    const echoes: string[] = [];
    await exportCommand.run(ctx(echoes));
    expect(written, "the browser EXPORT did not write its default").toHaveLength(1);
    expect(browserFormatNote()).toEqual({
      format: "DXF",
      commands: "STLOUT, OBJOUT, PLYOUT, USDOUT, SATOUT, GLBOUT, 3MFOUT, IGESOUT, 3DMOUT, DWGOUT, STEPOUT, PROFILEOUT, PLOT",
    });
    expect(echoes).toContain(
      "In the browser, EXPORT writes DXF — each other format is written by its own command: " +
        "STLOUT, OBJOUT, PLYOUT, USDOUT, SATOUT, GLBOUT, 3MFOUT, IGESOUT, 3DMOUT, DWGOUT, STEPOUT, PROFILEOUT, PLOT.",
    );
  });

  it("⚠ the desktop, where the dialog offers the rows, does not say it", async () => {
    desktop = true;
    const echoes: string[] = [];
    await exportCommand.run(ctx(echoes));
    expect(written).toHaveLength(1);
    expect(echoes.some((e) => e.includes("PROFILEOUT"))).toBe(false);
  });

  it("⚠ the French keeps the command names and puts a space before its colon", () => {
    const fr = tIn("fr-FR", "export.echo.browserOneFormat", browserFormatNote());
    expect(fr).not.toBe(t("export.echo.browserOneFormat", browserFormatNote()));
    expect(fr).toContain("commande : STLOUT,");
    expect(fr).toContain("PROFILEOUT, PLOT.");
  });
});
