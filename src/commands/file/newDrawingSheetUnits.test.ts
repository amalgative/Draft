import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newFileCommand } from "./templateCommands";
import { defaultNewFileOptions } from "./newFileOptions";
import { serveNewFile } from "../../ui/newFileRequest";
import {
  activeDocument,
  addDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { Drawing, createDrawing, sizeStarterSheet } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandContext } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { BASE_UNITS, DEFAULT_UNITS, UNIT_SYSTEM, type BaseUnit } from "../../engine/units/units";
import { PAPER_SIZES, defaultSheetIn, defaultSheetName, isDefaultSheetPaper, paperSizeIn } from "../../engine/scene/layout";
import { addSheet, sheetAddedMessage } from "../layout/spaces";
import { dwgIsStartingSheet } from "../../io/dwgExportLayouts";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { pageSizePoints } from "../../engine/export/plotPdf";
import { pointsPerPaperUnit } from "../layout/plotUnits";
import { layoutCommand } from "../layout/layoutCommands";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * ⛔⛔ **A sheet nobody chose is a real paper in its drawing's own units** —
 * ISO A1 on a METRIC drawing, ARCH-D otherwise (ruled 2026-10-21).
 *
 * History: a new millimetre drawing's Sheet 1 was 36 × 24 mm (DRIVE nd1) —
 * `createDrawing` added ARCH-D's raw inch numbers. fix/089 converted it (ARCH-D
 * in millimetres); the ruling then made metric drawings start on ISO A1, the
 * paper the shipped *Architectural (metric)* template pairs.
 *
 * The rule is held at every door that makes a sheet without asking: NEW (which
 * picks its units after the document exists), a document made in the session's
 * units (NEWSYSTEM, IMPORT's fresh tab, BEDIT), the tab strip's `+`, and the
 * default `LAYOUT New` offers.
 *
 * ⚠ The expectations are LITERAL papers — 841 × 594 mm, 36 × 24 in — not
 * `defaultSheetIn`, which is the function under test.
 */

/** The two pages in PDF points, whatever the drawing's units. */
const ARCH_D_PT = { width: 36 * 72, height: 24 * 72 };
const ISO_A1_PT = { width: (841 / 25.4) * 72, height: (594 / 25.4) * 72 };

/** The page PUBLISH writes for a drawing's first sheet: `publish.ts`'s two calls. */
const pagePoints = (d: Drawing, base: BaseUnit) =>
  pageSizePoints(d.layouts()[0]!, pointsPerPaperUnit(base));

/** What each unit's starter sheet is, written out rather than computed. */
const EXPECTED: Record<BaseUnit, { paper: string; width: number; height: number; page: typeof ARCH_D_PT }> = {
  unitless: { paper: "ARCH-D", width: 36, height: 24, page: ARCH_D_PT },
  inches: { paper: "ARCH-D", width: 36, height: 24, page: ARCH_D_PT },
  feet: { paper: "ARCH-D", width: 3, height: 2, page: ARCH_D_PT },
  millimeters: { paper: "ISO_A1", width: 841, height: 594, page: ISO_A1_PT },
  centimeters: { paper: "ISO_A1", width: 84.1, height: 59.4, page: ISO_A1_PT },
  meters: { paper: "ISO_A1", width: 0.841, height: 0.594, page: ISO_A1_PT },
};

function docOf(drawing: Drawing): DraftDocument {
  return {
    drawing,
    session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
  };
}

function contextFor(doc: DraftDocument): CommandContext {
  return {
    drawing: doc.drawing,
    versions: doc.session.versions,
    history: historyFor(doc.drawing),
    echo: () => {},
  } as unknown as CommandContext;
}

/** A shell factory as `App.buildDocument` is: the sheet in the SESSION's units. */
const shellFactory = () =>
  docOf(createDrawing(undefined, false, undefined, useSettingsStore.getState().units.baseUnit));

beforeEach(() => resetDocuments());
afterEach(() => {
  useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS });
  resetLanguageSource();
});

describe("⚠ which units are metric", () => {
  it("millimetres, centimetres and metres; inches and feet are imperial; unitless is neither", () => {
    expect(UNIT_SYSTEM).toEqual({
      unitless: "none",
      inches: "imperial",
      feet: "imperial",
      millimeters: "metric",
      centimeters: "metric",
      meters: "metric",
    });
    expect([...BASE_UNITS].sort()).toEqual(Object.keys(EXPECTED).sort());
  });
});

describe("⛔⛔ NEW: the starter sheet is the default paper of the units chosen", () => {
  async function runNew(sessionUnit: BaseUnit, chosen: BaseUnit) {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: sessionUnit });
    const first = addDocument(docOf(new Drawing("first", "First")));
    const off = serveDocuments(shellFactory);
    const offNew = serveNewFile((resolve) => resolve({ ...defaultNewFileOptions(), baseUnit: chosen }));
    try {
      await newFileCommand.run(contextFor(first));
    } finally {
      offNew();
      off();
    }
    const made = activeDocument()!.drawing;
    expect(made, "NEW did not open a document").not.toBe(first.drawing);
    return made;
  }

  it("⛔ Millimeters from an inch session: ISO A1, 841 × 594 mm", async () => {
    const d = await runNew("inches", "millimeters");
    expect(d.layouts()[0]!.paper).toEqual({ width: 841, height: 594 });
    const page = pagePoints(d, "millimeters");
    expect(page.width).toBeCloseTo(ISO_A1_PT.width, 6);
    expect(page.height).toBeCloseTo(ISO_A1_PT.height, 6);
    // ⚠ Untouched by the resize: a NEW drawing does not ask to be saved.
    expect(d.modified).toBe(false);
  });

  it("⚠ the other way: Inches from a millimetre session is ARCH-D, 36 × 24 inches", async () => {
    const d = await runNew("millimeters", "inches");
    expect(d.layouts()[0]!.paper).toEqual({ width: 36, height: 24 });
  });

  it("⚠ Meters from a millimetre session: ISO A1 again, now in metres", async () => {
    const d = await runNew("millimeters", "meters");
    const p = d.layouts()[0]!.paper;
    expect(p.width).toBeCloseTo(0.841, 12);
    expect(p.height).toBeCloseTo(0.594, 12);
  });

  it("⚠ the control: Inches from an inch session was always right", async () => {
    const d = await runNew("inches", "inches");
    expect(d.layouts()[0]!.paper).toEqual({ width: 36, height: 24 });
  });
});

describe("⛔ a document made in the session's units (NEWSYSTEM, IMPORT, BEDIT)", () => {
  it("createDrawing sizes its first sheet as the unit's default paper — every unit", () => {
    for (const u of BASE_UNITS) {
      const want = EXPECTED[u];
      const d = createDrawing(undefined, false, undefined, u);
      const p = d.layouts()[0]!.paper;
      expect(p.width, u).toBeCloseTo(want.width, 9);
      expect(p.height, u).toBeCloseTo(want.height, 9);
      expect(defaultSheetName(u), u).toBe(want.paper);
      if (u !== "unitless") expect(pagePoints(d, u).width, u).toBeCloseTo(want.page.width, 6);
    }
  });

  it("⚠ with no unit given it is inches — every fixture's 36 × 24", () => {
    expect(createDrawing().layouts()[0]!.paper).toEqual({ width: 36, height: 24 });
  });

  it("⚠ the DWG writer knows the starter sheet as the starter in EVERY unit", () => {
    for (const u of BASE_UNITS) {
      expect(dwgIsStartingSheet(createDrawing(undefined, false, undefined, u).layouts()), u).toBe(true);
    }
  });

  it("⚠ …and a CHOSEN paper is not mistaken for it: ISO A1 in inches, ARCH-D in millimetres", () => {
    const inch = createDrawing();
    inch.setLayoutPaper(inch.layouts()[0]!.id, paperSizeIn(PAPER_SIZES["ISO_A1"]!, "inches"));
    expect(dwgIsStartingSheet(inch.layouts())).toBe(false);
    const mm = createDrawing(undefined, false, undefined, "millimeters");
    mm.setLayoutPaper(mm.layouts()[0]!.id, paperSizeIn(PAPER_SIZES["ARCH-D"]!, "millimeters"));
    expect(dwgIsStartingSheet(mm.layouts())).toBe(false);
  });
});

describe("⛔ the tab strip's + adds the drawing's default paper, and says which", () => {
  it("ISO A1 on a millimetre drawing, and the echo names ISO_A1", () => {
    setLanguageSource(() => "en-US");
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters" });
    const d = createDrawing(undefined, false, undefined, "millimeters");
    const added = addSheet(d);
    expect(added.paper).toEqual({ width: 841, height: 594 });
    const said = sheetAddedMessage(d, added);
    expect(said).toContain("ISO_A1");
    expect(said).not.toContain("ARCH-D");
  });

  it("⚠ ARCH-D on an inch drawing, and the echo names ARCH-D", () => {
    setLanguageSource(() => "en-US");
    const d = createDrawing();
    const added = addSheet(d);
    expect(added.paper).toEqual({ width: 36, height: 24 });
    expect(sheetAddedMessage(d, added)).toContain("ARCH-D");
  });

  it("⚠ in French too — the paper is a placeholder, not English baked into the sentence", () => {
    setLanguageSource(() => "fr-FR");
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: "millimeters" });
    const d = createDrawing(undefined, false, undefined, "millimeters");
    expect(sheetAddedMessage(d, addSheet(d))).toContain("ISO_A1");
  });
});

describe("⛔ LAYOUT New offers the drawing's default paper", () => {
  async function layoutNewDefault(base: BaseUnit): Promise<{ offered: string | undefined; paper: unknown }> {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, baseUnit: base });
    const d = createDrawing(undefined, false, undefined, base);
    let offered: string | undefined;
    const answers = ["New", "Plans"];
    const ctx = {
      drawing: d,
      history: historyFor(d),
      echo: () => {},
      getString: async (req: { defaultValue?: string; keywords?: string[] }) => {
        const next = answers.shift();
        if (next !== undefined) {
          return req.keywords?.includes(next)
            ? { kind: "keyword" as const, keyword: next }
            : { kind: "string" as const, value: next };
        }
        // The size prompt: take what is offered, as Enter does.
        offered = req.defaultValue;
        return { kind: "string" as const, value: req.defaultValue ?? "" };
      },
    } as unknown as CommandContext;
    await layoutCommand.run(ctx);
    return { offered, paper: d.layoutByName("Plans")?.paper };
  }

  it("ISO_A1 on a millimetre drawing, and Enter makes 841 × 594 mm", async () => {
    const r = await layoutNewDefault("millimeters");
    expect(r.offered).toBe("ISO_A1");
    expect(r.paper).toEqual({ width: 841, height: 594 });
  });

  it("⚠ ARCH-D on an inch drawing", async () => {
    const r = await layoutNewDefault("inches");
    expect(r.offered).toBe("ARCH-D");
    expect(r.paper).toEqual({ width: 36, height: 24 });
  });
});

describe("sizeStarterSheet touches only an untouched starter", () => {
  it("a chosen paper is left alone", () => {
    const d = createDrawing();
    const sheet = d.layouts()[0]!;
    d.setLayoutPaper(sheet.id, paperSizeIn(PAPER_SIZES["ISO_A3"]!, "inches"));
    const before = { ...d.layout(sheet.id)!.paper };
    sizeStarterSheet(d, "millimeters");
    expect(d.layout(sheet.id)!.paper).toEqual(before);
  });

  it("a sheet with something on it is left alone", () => {
    const d = createDrawing();
    const sheet = d.layouts()[0]!;
    d.addManyTo(sheet.id, [makeLine("L", pt(0, 0), pt(1, 0), "0")]);
    sizeStarterSheet(d, "millimeters");
    expect(d.layout(sheet.id)!.paper).toEqual({ width: 36, height: 24 });
  });

  it("isDefaultSheetPaper knows each unit's own default, and nothing else", () => {
    for (const u of BASE_UNITS) expect(isDefaultSheetPaper(defaultSheetIn(u)), u).toBe(true);
    expect(isDefaultSheetPaper({ width: 24, height: 36 })).toBe(false);
    expect(isDefaultSheetPaper(paperSizeIn(PAPER_SIZES["ISO_A1"]!, "inches"))).toBe(false);
    expect(isDefaultSheetPaper(paperSizeIn(PAPER_SIZES["ARCH-D"]!, "millimeters"))).toBe(false);
  });
});
