import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { publishList, type PublishIo } from "./publish";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { serialize } from "../../io/amdr";
import type { PlotSetup } from "../../ui/common/plotDialogModel";
import type { PublishList } from "../../io/publishList";
import type { SpoolOptions } from "../../ipc/print";
import { deviceInk, pageStream } from "../../engine/export/pdfDeviceInk";

/**
 * PUBLISH across DRAWINGS (added 2026-10-06), through PLOT's own planner and
 * composer.
 *
 * ⚠ The two drawings are real `.amdr` documents — `serialize` then JSON — on a
 * fake disk, read back through `deserialize` exactly as OPEN reads them. What is
 * injected is the DISK and the SPOOLER, never the plotter: every page here came
 * out of `plotLayoutsToPdf`.
 *
 * ⚠ Every sheet is a DIFFERENT paper size, so a page's size names its sheet and
 * the ORDER of a combined file is read off the PDF itself, not off our own
 * bookkeeping.
 */
const A = "/jobs/smith/A/plans.amdr";
const S = "/jobs/smith/S/framing.amdr";
const LIST = "/jobs/smith/issue.amdpub";

/** Sheet sizes in inches, chosen so each is unique. */
const SIZES = { "A-101": [36, 24], "A-102": [30, 20], "S-201": [24, 18], "S-202": [17, 11] } as const;

function drawingWith(name: string, sheets: (keyof typeof SIZES)[]): Drawing {
  const d = new Drawing(name, name);
  for (const s of sheets) {
    const [w, h] = SIZES[s];
    const sheet = d.addLayout(s, { width: w, height: h }, `layout:${s}`);
    d.setActiveSpace(sheet.id);
    d.add(makeLine(d.nextId(), pt(1, 1), pt(w - 1, h - 1), d.activeLayer));
  }
  return d;
}

function disk(files: Record<string, Drawing>) {
  const wrote = new Map<string, Uint8Array>();
  const spooled: { path: string; printer: string; options: SpoolOptions }[] = [];
  const read: string[] = [];
  const browserPrinted: { bytes: Uint8Array; name: string }[] = [];
  const io: PublishIo = {
    async readDrawing(path) {
      read.push(path);
      const d = files[path];
      return d ? JSON.stringify(serialize(d)) : null;
    },
    openDrawing: async () => null,
    async writeFile(path, bytes) {
      wrote.set(path, bytes);
    },
    stagingPath: async (name) => `/tmp/staging/${name}`,
    async spool(path, printer, options) {
      spooled.push({ path, printer, options });
      return { ok: true, message: "request id is Office-42" };
    },
    canSpool: () => true,
    async printInBrowser(bytes, name) {
      browserPrinted.push({ bytes, name });
      return "dialog";
    },
    reloadReferences: async () => [],
    now: () => new Date(2026, 9, 6, 12, 0),
  };
  return { io, wrote, spooled, read, browserPrinted };
}

const entry = (drawing: string, sheet: keyof typeof SIZES, enabled = true) => ({
  drawing,
  sheetId: `layout:${sheet}`,
  sheet,
  enabled,
});

/** The pages of a PDF, as [width, height] in inches. */
async function pages(bytes: Uint8Array): Promise<number[][]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => [Math.round(p.getWidth() / 72), Math.round(p.getHeight() / 72)]);
}

const two = () => ({
  [A]: drawingWith("plans", ["A-101", "A-102"]),
  [S]: drawingWith("framing", ["S-201", "S-202"]),
});

describe("a multi-drawing publish to ONE PDF", () => {
  it("holds every sheet of both drawings, in LIST order — interleaved across drawings", async () => {
    const { io, wrote } = disk(two());
    const list: PublishList = {
      name: "Issue",
      entries: [entry(S, "S-202"), entry(A, "A-101"), entry(S, "S-201"), entry(A, "A-102")],
      settings: { kind: "each" },
      output: { kind: "pdf", pdf: "combined" },
    };
    const r = await publishList(list, LIST, { io });
    expect(r.ok, r.message).toBe(true);
    // ⚠ No path given: the file goes beside the list, named after it.
    expect([...wrote.keys()]).toEqual(["/jobs/smith/Issue.pdf"]);
    expect(await pages(wrote.get("/jobs/smith/Issue.pdf")!)).toEqual([
      [17, 11],
      [36, 24],
      [24, 18],
      [30, 20],
    ]);
    expect(r.sheets.map((s) => s.status)).toEqual(["plotted", "plotted", "plotted", "plotted"]);
    expect(r.message).toContain("4 sheets");
  });

  it("reads each drawing ONCE however many of its sheets are listed", async () => {
    const { io, read } = disk(two());
    await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-201"), entry(A, "A-102")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(read).toEqual([A, S]);
  });
});

describe("a multi-drawing publish to a PDF PER SHEET", () => {
  it("writes one file per sheet, named by the sheet, into the folder", async () => {
    const { io, wrote } = disk(two());
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-201"), entry(S, "S-202")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "perSheet", folder: "/out/sheets" },
      },
      LIST,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect([...wrote.keys()]).toEqual(["/out/sheets/A-101.pdf", "/out/sheets/S-201.pdf", "/out/sheets/S-202.pdf"]);
    expect(await pages(wrote.get("/out/sheets/S-201.pdf")!)).toEqual([[24, 18]]);
    expect(r.sheets.map((s) => s.file)).toEqual([...wrote.keys()]);
  });
});

describe("what is left out is SAID", () => {
  it("a sheet toggled OFF is not plotted, and is not counted as missed", async () => {
    const { io, wrote } = disk(two());
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(A, "A-102", false), entry(S, "S-201")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([
      [36, 24],
      [24, 18],
    ]);
    expect(r.sheets.map((s) => s.status)).toEqual(["plotted", "off", "plotted"]);
    expect(r.message).not.toContain("⚠");
  });

  it("a MISSING drawing is reported by path, and the rest still publish", async () => {
    const { io, wrote } = disk({ [A]: drawingWith("plans", ["A-101"]) });
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(S, "S-201"), entry(A, "A-101")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(r.ok).toBe(true);
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([[36, 24]]);
    expect(r.sheets[0]).toMatchObject({ status: "skipped", sheet: "S-201" });
    expect(r.sheets[0]!.reason).toContain(S);
    expect(r.message).toContain("1 sheet was not published");
  });

  it("a sheet gone from its drawing is reported by name", async () => {
    const { io } = disk(two());
    const r = await publishList(
      {
        name: "Issue",
        entries: [{ drawing: A, sheetId: "layout:gone", sheet: "A-999", enabled: true }, entry(A, "A-101")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(r.sheets[0]).toMatchObject({ status: "skipped" });
    expect(r.sheets[0]!.reason).toContain("A-999");
  });

  it("a sheet whose id has gone is still found by its NAME", async () => {
    const { io, wrote } = disk(two());
    const r = await publishList(
      {
        name: "Issue",
        entries: [{ drawing: S, sheetId: "layout:reminted", sheet: "S-202", enabled: true }],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([[17, 11]]);
  });

  it("a sheet whose setup REFUSES (too big for its paper at actual size) fails alone; the rest publish", async () => {
    const files = two();
    // ⚠ PLOT's own refusal: 36 × 24 at actual size onto ARCH-A (12 × 9).
    files[A].setPageSetups([
      { name: "Too small", paperIs: "plot", paperName: "ARCH-A", scaleMode: { kind: "actual" }, areaId: "sheet", monochrome: false },
    ]);
    files[A].layout("layout:A-101")!.pageSetup = "Too small";
    const { io, wrote } = disk(files);
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-201")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(r.sheets.map((s) => s.status)).toEqual(["failed", "plotted"]);
    expect(r.sheets[0]!.reason).toBeTruthy();
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([[24, 18]]);
    expect(r.message).toContain("1 sheet was not published");
  });

  it("nothing reachable is its own sentence and writes no file", async () => {
    const { io, wrote } = disk({});
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "each" }, output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" } },
      null,
      { io },
    );
    expect(r.ok).toBe(false);
    expect(wrote.size).toBe(0);
    expect(r.message).toContain("Nothing in");
  });
});

describe("the settings each sheet plots under", () => {
  const halfSize: PlotSetup = {
    name: "Check",
    paperIs: "plot",
    paperName: "ARCH-A",
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    monochrome: false,
  };

  it("EACH: a sheet issuing under its own preset plots onto that preset's paper", async () => {
    const files = two();
    files[A].setPageSetups([halfSize]);
    files[A].layout("layout:A-101")!.pageSetup = "Check";
    const { io, wrote } = disk(files);
    await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(A, "A-102")],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    // ARCH-A is 12 × 9; A-102 names nothing and plots as its own sheet.
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([
      [12, 9],
      [30, 20],
    ]);
  });

  it("THIS PRESET FOR ALL overrides every sheet — and never writes into the drawing", async () => {
    const files = two();
    const { io, wrote } = disk(files);
    const { name, ...settings } = halfSize;
    await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-202")],
        settings: { kind: "preset", name, settings },
        output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
      },
      null,
      { io },
    );
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([
      [12, 9],
      [12, 9],
    ]);
  });

  it("an OPEN drawing's sheet is plotted from the tab, and its settings are untouched by an override", async () => {
    const open = drawingWith("plans", ["A-101"]);
    // ⚠ Saved first, so `modified` afterwards measures the PUBLISH.
    open.markSaved();
    const { io, wrote } = disk({});
    io.openDrawing = async (p) => (p === A ? { drawing: open, baseUnit: "inches" } : null);
    const { name, ...settings } = halfSize;
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "preset", name, settings }, output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" } },
      null,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([[12, 9]]);
    expect(open.layout("layout:A-101")!.settings).toBeUndefined();
    expect(open.modified).toBe(false);
  });
});

describe("an OPEN drawing with UNSAVED changes publishes its SAVED FILE (decided 2026-10-06)", () => {
  it("reads the file on disk, not the tab, and the report says the changes are NOT included", async () => {
    const saved = drawingWith("plans", ["A-101"]);
    const { io, wrote, read } = disk({ [A]: saved });
    // The tab: the same drawing with its sheet re-sized and NOT saved.
    const tab = drawingWith("plans", ["A-101"]);
    tab.markSaved();
    tab.layout("layout:A-101")!.paper = { width: 12, height: 9 };
    tab.add(makeLine(tab.nextId(), pt(0, 0), pt(1, 1), tab.activeLayer));
    expect(tab.modified).toBe(true);
    io.openDrawing = async (p) => (p === A ? { drawing: tab, baseUnit: "inches" } : null);
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "each" }, output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" } },
      null,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(read).toEqual([A]);
    // 36 × 24 is the SAVED sheet; the tab's unsaved 12 × 9 is not what issued.
    expect(await pages(wrote.get("/out/x.pdf")!)).toEqual([[36, 24]]);
    expect(r.notes.some((n) => n.kind === "warning" && n.text.includes(A) && n.text.includes("NOT included"))).toBe(true);
    expect(tab.modified).toBe(true);
  });

  it("a tab with NO unsaved changes is the file, and is used as it is", async () => {
    const tab = drawingWith("plans", ["A-101"]);
    tab.markSaved();
    const { io, read } = disk({});
    io.openDrawing = async (p) => (p === A ? { drawing: tab, baseUnit: "inches" } : null);
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "each" }, output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" } },
      null,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(read).toEqual([]);
    expect(r.notes).toEqual([]);
  });
});

describe("to a PRINTER", () => {
  it("in a BROWSER, opens its print dialog on the ONE combined PDF — no printer needed, nothing spooled", async () => {
    const { io, spooled, browserPrinted } = disk(two());
    io.canSpool = () => false;
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-201")],
        settings: { kind: "each" },
        output: { kind: "printer", printer: "", copies: 1 },
      },
      LIST,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(spooled).toEqual([]);
    expect(browserPrinted).toHaveLength(1);
    expect(browserPrinted[0]!.name).toBe("Issue.pdf");
    expect(await pages(browserPrinted[0]!.bytes)).toEqual([
      [36, 24],
      [24, 18],
    ]);
    expect(r.message).toContain("this browser's print dialog");
    expect(r.message).toContain("Issue.pdf");
  });

  it("stages ONE combined job and spools it 1:1, with the list's copies and tray", async () => {
    const { io, wrote, spooled } = disk(two());
    const r = await publishList(
      {
        name: "Issue",
        entries: [entry(A, "A-101"), entry(S, "S-201")],
        settings: { kind: "each" },
        output: { kind: "printer", printer: "Office", copies: 3, tray: "Tray2" },
      },
      LIST,
      { io },
    );
    expect(r.ok, r.message).toBe(true);
    expect(spooled).toHaveLength(1);
    expect(spooled[0]).toMatchObject({
      path: "/tmp/staging/Issue.pdf",
      printer: "Office",
      options: { copies: 3, scaling: "none", input_slot: "Tray2", grayscale: false, job_name: "Issue" },
    });
    expect(await pages(wrote.get("/tmp/staging/Issue.pdf")!)).toEqual([
      [36, 24],
      [24, 18],
    ]);
    expect(r.message).toContain("Office-42");
    // A printer job writes no OUTPUT file of its own.
    expect(r.files).toEqual([]);
  });

  it("a spooler that refuses fails every sheet in the job, naming the staged file", async () => {
    const { io } = disk(two());
    io.spool = async () => ({ ok: false, message: "queue is down" });
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "each" }, output: { kind: "printer", printer: "Office", copies: 1 } },
      LIST,
      { io },
    );
    expect(r.ok).toBe(false);
    expect(r.sheets[0]).toMatchObject({ status: "failed" });
    expect(r.sheets[0]!.reason).toContain("/tmp/staging/Issue.pdf");
  });

  it("refuses with no printer chosen, before reading anything", async () => {
    const { io, read } = disk(two());
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "each" }, output: { kind: "printer", printer: "", copies: 1 } },
      LIST,
      { io },
    );
    expect(r.ok).toBe(false);
    expect(read).toEqual([]);
  });
});

describe("⛔ PUBLISH to a printer fits into THAT printer's area (decided 2026-10-06)", () => {
  /** The HL-L2300D's Letter, as its queue answered: 8 pt at the sides and foot, 16 at the head. */
  const HL = [{ name: "Letter", width: 612, height: 792, left: 8, bottom: 8, right: 8, top: 16 }];
  const FIT = {
    paperIs: "plot" as const,
    paperName: "ANSI-A",
    scaleMode: { kind: "fit" as const },
    areaId: "sheet",
    monochrome: false,
  };
  const run = async (output: PublishList["output"], areas: typeof HL | null) => {
    const d = disk(two());
    const asked: string[] = [];
    d.io.printerAreas = async (printer) => {
      asked.push(printer);
      return areas;
    };
    const r = await publishList(
      { name: "Issue", entries: [entry(A, "A-101")], settings: { kind: "preset", name: "Fit", settings: FIT }, output },
      LIST,
      { io: d.io },
    );
    expect(r.ok, r.message).toBe(true);
    return { ...d, r, asked };
  };
  /** Where A-101's diagonal (from x = 1 in on a 36 in sheet) starts on the page, in points. */
  const lineStart = async (bytes: Uint8Array) => Math.min(...deviceInk(await pageStream(bytes)).map((p) => p.x));

  it("asks the queue ONCE and the sheet's edge lands on its 16 pt border — measured in the spooled PDF", async () => {
    const { wrote, asked, r } = await run({ kind: "printer", printer: "HL", copies: 1 }, HL);
    expect(asked).toEqual(["HL"]);
    const f = (11 - 32 / 72) / 36;
    expect(await lineStart(wrote.get("/tmp/staging/Issue.pdf")!)).toBeCloseTo(16 + 72 * f, 3);
    expect(r.notes).toEqual([]);
  });

  it("⛔ a queue that cannot say: the quarter inch, and the run SAYS so", async () => {
    const { wrote, r } = await run({ kind: "printer", printer: "HL", copies: 1 }, null);
    expect(await lineStart(wrote.get("/tmp/staging/Issue.pdf")!)).toBeCloseTo(18 + 72 * (10.5 / 36), 3);
    expect(r.notes).toEqual([{ text: "Printer margins unknown for HL, using 0.25 inches.", kind: "note" }]);
  });

  it("a PDF asks no printer and keeps the quarter inch, unremarked", async () => {
    const { wrote, asked, r } = await run({ kind: "pdf", pdf: "combined", path: "/out/x.pdf" }, HL);
    expect(asked).toEqual([]);
    expect(await lineStart(wrote.get("/out/x.pdf")!)).toBeCloseTo(18 + 72 * (10.5 / 36), 3);
    expect(r.notes).toEqual([]);
  });
});
