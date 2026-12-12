import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ Only the PICKER is mocked, as in `openCommand.test.ts`: the two drawings are
 * real `.amdr` files in the browser branch's file store, opened by the real
 * OPEN, and published through the real `desktopPublishIo` with only its file
 * WRITE caught.
 */
let picked: string[] | null = null;
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return { ...actual, pickDrawings: vi.fn(async () => picked) };
});

import { PDFDocument } from "pdf-lib";
import { openCommand, saveCommand } from "../file/fileCommands";
import { amdrRead, amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";
import {
  activeDocument,
  documents,
  resetDocuments,
  serveDocuments,
  setActiveDocument,
  unitsOf,
  type DraftDocument,
} from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../../engine/scene/entity";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { DEFAULT_UNITS, measurementFormatter, type UnitSettings } from "../../engine/units/units";
import { pt } from "../../engine/geometry/vec";
import { deserialize, serialize } from "../../io/amdr";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { pageStream } from "../../engine/export/pdfDeviceInk";
import { desktopPublishIo, publishList, type PublishIo } from "./publish";
import type { CommandContext } from "../types";
import type { PublishList } from "../../io/publishList";

/**
 * ⛔ **PUBLISH plots every drawing in ITS OWN units** (fix/076, 2026-10-20).
 *
 * spec.md §13.1c recorded it, read from the code: a drawing open in a tab with
 * no unsaved changes was plotted in the SESSION's units — whichever drawing was
 * opened last — because units were application state (§8.1 said they would
 * move onto the document "the moment document tabs land", and they had not).
 * An inch sheet published from beside a millimetre drawing came out 25.4 times
 * too small, and its dimensions read in the other drawing's format.
 *
 * ⚠ The two drawings DIFFER in base unit AND in length format, and each sheet
 * is a size that names its drawing, so the wrong answer is visible both on the
 * page's size and in the text of its dimension.
 */
const PLANS = "plans.amdr";
const SITE = "site.amdr";

const INCH_ARCH: UnitSettings = { ...DEFAULT_UNITS, baseUnit: "inches", lengthType: "architectural" };
const MM_DECIMAL: UnitSettings = { ...DEFAULT_UNITS, baseUnit: "millimeters", lengthType: "decimal", decimalPlaces: 2 };

/** One sheet, a line on it, and a 5-unit dimension. */
function sheetDrawing(name: string, sheet: string, size: { width: number; height: number }): Drawing {
  const d = new Drawing(name, name);
  const layout = d.addLayout(sheet, size, `layout:${sheet}`);
  d.setActiveSpace(layout.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(size.width - 1, size.height - 1), d.activeLayer));
  d.add({
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", pt(2, 2), pt(7, 2), pt(4, 4), { measurement: 5 }),
  } as Entity);
  return d;
}

async function seed(): Promise<void> {
  await amdrWrite(PLANS, JSON.stringify(serialize(sheetDrawing("plans", "A-101", { width: 17, height: 11 }), INCH_ARCH)));
  await amdrWrite(SITE, JSON.stringify(serialize(sheetDrawing("site", "C-101", { width: 420, height: 297 }), MM_DECIMAL)));
}

/**
 * A shell that builds documents as `App`'s `buildDocument` does — the drawing
 * formats its dimensions in ITS OWN units (`unitsOf`).
 */
function serveShell(): () => void {
  return serveDocuments(() => {
    const drawing = createDrawing();
    drawing.formatMeasurement = measurementFormatter(() => unitsOf(drawing));
    return {
      drawing,
      session: new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
    };
  });
}

function contextFor(doc: DraftDocument | null, echoes: string[]): CommandContext {
  const drawing = doc?.drawing ?? new Drawing("bare", "BARE");
  return { drawing, history: historyFor(drawing), echo: (t: string) => echoes.push(t) } as unknown as CommandContext;
}

/** OPEN both files, in this order, as one OPEN of two ticked files. */
async function openBoth(order: string[]): Promise<{ plans: DraftDocument; site: DraftDocument }> {
  picked = order;
  const off = serveShell();
  const echoes: string[] = [];
  await openCommand.run(contextFor(null, echoes));
  off();
  const byPath = (p: string) => documents().find((d) => d.drawing.filePath === p)!;
  expect(documents(), echoes.join("\n")).toHaveLength(2);
  return { plans: byPath(PLANS), site: byPath(SITE) };
}

function capturingIo(): { io: PublishIo; wrote: Map<string, Uint8Array> } {
  const wrote = new Map<string, Uint8Array>();
  return {
    wrote,
    io: {
      ...desktopPublishIo,
      async writeFile(path, bytes) {
        wrote.set(path, bytes);
      },
      reloadReferences: async () => [],
      now: () => new Date(2026, 9, 20, 9, 0),
    },
  };
}

const LIST: PublishList = {
  name: "Issue",
  entries: [
    { drawing: PLANS, sheetId: "layout:A-101", sheet: "A-101", enabled: true },
    { drawing: SITE, sheetId: "layout:C-101", sheet: "C-101", enabled: true },
  ],
  settings: { kind: "each" },
  output: { kind: "pdf", pdf: "combined", path: "/out/issue.pdf" },
};

/** Each page's size in POINTS, to the nearest point. */
async function pageSizes(bytes: Uint8Array): Promise<number[][]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
}

/** Every string a page shows, decoded from its `<hex> Tj` operators (a standard face). */
async function shownText(bytes: Uint8Array, page: number): Promise<string[]> {
  const stream = await pageStream(bytes, page);
  return [...stream.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((m) =>
    String.fromCharCode(...(m[1]!.match(/../g) ?? []).map((h) => parseInt(h, 16))),
  );
}

/** 17 x 11 in, and 420 x 297 mm (A3), in points. */
const PLANS_PAGE = [17 * 72, 11 * 72];
const SITE_PAGE = [Math.round((420 / 25.4) * 72), Math.round((297 / 25.4) * 72)];

const shippedUnits = { ...useSettingsStore.getState().units };

beforeEach(async () => {
  resetDocuments();
  resetWritten();
  useSettingsStore.getState().setUnits(shippedUnits);
  await seed();
});

describe("⛔ PUBLISH plots an OPEN, unchanged drawing in its own units", () => {
  it("the inch drawing opened FIRST, the millimetre one last and active: both pages are their own size", async () => {
    const { plans, site } = await openBoth([PLANS, SITE]);
    expect(activeDocument(), "the fixture: the millimetre drawing is the one being looked at").toBe(site);
    expect(plans.drawing.modified || site.drawing.modified, "the fixture: neither tab is edited").toBe(false);
    expect(useSettingsStore.getState().units.baseUnit, "the fixture: the session reads millimetres").toBe(
      "millimeters",
    );

    const { io, wrote } = capturingIo();
    const r = await publishList(LIST, null, { io });
    expect(r.ok, r.message).toBe(true);
    expect(
      await pageSizes(wrote.get("/out/issue.pdf")!),
      "an inch sheet plotted in the session's millimetres comes out 25.4 times too small",
    ).toEqual([PLANS_PAGE, SITE_PAGE]);
  });

  it("the other way round — the inch drawing active — and the millimetre one is still its own size", async () => {
    const { plans } = await openBoth([SITE, PLANS]);
    expect(activeDocument()).toBe(plans);
    const { io, wrote } = capturingIo();
    const r = await publishList(LIST, null, { io });
    expect(r.ok, r.message).toBe(true);
    expect(await pageSizes(wrote.get("/out/issue.pdf")!)).toEqual([PLANS_PAGE, SITE_PAGE]);
  });

  it("after a TAB SWITCH, too — the session follows the tab, and the tab left keeps its units", async () => {
    const { plans, site } = await openBoth([PLANS, SITE]);
    setActiveDocument(plans.drawing.id);
    expect(useSettingsStore.getState().units, "switching to the inch drawing left the session in millimetres").toEqual(
      INCH_ARCH,
    );
    expect(unitsOf(site.drawing), "the drawing switched away from lost its own units").toEqual(MM_DECIMAL);
    const { io, wrote } = capturingIo();
    const r = await publishList(LIST, null, { io });
    expect(r.ok, r.message).toBe(true);
    expect(await pageSizes(wrote.get("/out/issue.pdf")!)).toEqual([PLANS_PAGE, SITE_PAGE]);
  });

  it("each sheet's DIMENSION reads in its own drawing's length format", async () => {
    await openBoth([PLANS, SITE]);
    const { io, wrote } = capturingIo();
    const r = await publishList(LIST, null, { io });
    expect(r.ok, r.message).toBe(true);
    const bytes = wrote.get("/out/issue.pdf")!;
    expect(await shownText(bytes, 0), "the inch sheet's dimension took the session's format").toContain(`0'-5"`);
    expect(await shownText(bytes, 1)).toContain("5.00");
  });
});

describe("⛔ the same cause, at SAVE: units belong to the drawing (§8.1)", () => {
  it("an inch drawing SAVED after a millimetre one was opened still says inches in its file", async () => {
    const { plans } = await openBoth([PLANS, SITE]);
    setActiveDocument(plans.drawing.id);
    const echoes: string[] = [];
    await saveCommand.run({
      drawing: plans.drawing,
      versions: plans.session.versions,
      history: historyFor(plans.drawing),
      echo: (t: string) => echoes.push(t),
    } as unknown as CommandContext);
    const back = deserialize(JSON.parse((await amdrRead(PLANS))!), "back");
    expect(back.units, `the session's millimetres were written into the inch file\n${echoes.join("\n")}`).toEqual(
      INCH_ARCH,
    );
  });
});

describe("⛔ a drawing read from DISK formats its dimensions in its own units", () => {
  it("an EDITED tab publishes its saved file — and that file's dimension reads architectural, not as a raw number", async () => {
    const { plans } = await openBoth([PLANS, SITE]);
    historyFor(plans.drawing).execute(
      new AddEntitiesCommand(plans.drawing, [makeLine("edit", pt(0, 0), pt(1, 0), "0")]),
    );
    expect(plans.drawing.modified, "the fixture: the inch tab has unsaved changes").toBe(true);
    const { io, wrote } = capturingIo();
    const r = await publishList(LIST, null, { io });
    expect(r.ok, r.message).toBe(true);
    const bytes = wrote.get("/out/issue.pdf")!;
    expect(await pageSizes(bytes)).toEqual([PLANS_PAGE, SITE_PAGE]);
    const text = await shownText(bytes, 0);
    expect(text, "a drawing read from disk had no formatter, so 5 printed as `5`").toContain(`0'-5"`);
    expect(text).not.toContain("5");
  });
});
