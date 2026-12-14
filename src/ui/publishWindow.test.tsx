// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PDFDocument } from "pdf-lib";
import { PublishWindow } from "./PublishWindow";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { PublishIo } from "../commands/layout/publish";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { useSettingsStore } from "../state/settingsStore";
import { serialize } from "../io/amdr";
import type { PlotSetup } from "./common/plotDialogModel";

/** The list files on the fake disk, by path — what `readTextFile` answers. */
const listFiles = new Map<string, string>();
vi.mock("../ipc/commands", async (original) => ({
  ...(await original<typeof import("../ipc/commands")>()),
  readTextFile: async (path: string) => {
    const text = listFiles.get(path);
    if (text === undefined) throw new Error("no such file");
    return text;
  },
}));

/**
 * PUBLISH's window, mounted in jsdom and driven through its DOM (added
 * 2026-10-06): add this drawing's sheets, turn one OFF with its toggle, see a
 * missing drawing in red BEFORE publishing, and publish.
 *
 * ⚠ jsdom has no layout, so this proves what the window DOES, not how it looks.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetLanguageSource();
  listFiles.clear();
  useSettingsStore.getState().setDrafting({ publishLists: [] });
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
  });
}

async function waitUntil(pred: () => boolean, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (!pred() && Date.now() < deadline) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

function setup() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "plans");
  drawing.filePath = "/jobs/plans.amdr";
  for (const [name, w, h] of [["A-101", 36, 24], ["A-102", 30, 20]] as const) {
    const sheet = drawing.addLayout(name, { width: w, height: h }, `layout:${name}`);
    drawing.setActiveSpace(sheet.id);
    drawing.add(makeLine(drawing.nextId(), pt(1, 1), pt(5, 5), drawing.activeLayer));
  }
  // ⚠ SAVED: a tab with unsaved changes publishes its file on disk instead.
  drawing.markSaved();
  const wrote = new Map<string, Uint8Array>();
  /** Other drawings on the fake disk, by path. */
  const onDisk = new Map<string, Drawing>();
  const browserPrinted: string[] = [];
  const io: PublishIo = {
    readDrawing: async (p) => (onDisk.has(p) ? JSON.stringify(serialize(onDisk.get(p)!)) : null),
    openDrawing: async (p) => (p === drawing.filePath ? { drawing, baseUnit: "inches" } : null),
    writeFile: async (p, b) => void wrote.set(p, b),
    stagingPath: async (n) => `/tmp/${n}`,
    spool: async () => ({ ok: true, message: "" }),
    canSpool: () => true,
    printInBrowser: async (_b, name) => {
      browserPrinted.push(name);
      return "dialog";
    },
    reloadReferences: async () => [],
    now: () => new Date(2026, 9, 6),
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<PublishWindow drawing={drawing} io={io} onClose={() => {}} />));
  return { drawing, wrote, io, onDisk, browserPrinted };
}

const byLabel = (label: string) => document.querySelector(`[aria-label="${label}"]`) as HTMLElement;
const buttonNamed = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;

/** Open a `Select` and click the option with this text. */
async function choose(label: string, option: string) {
  act(() => byLabel(label).click());
  const opt = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === option) as HTMLElement;
  expect(opt, `no option "${option}" in ${label}`).toBeTruthy();
  act(() => void opt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  await flush();
}

/** React ignores a plain `.value =`; the native setter is what it hears. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the PUBLISH window", () => {
  it("adds this drawing's sheets, toggles one OFF, and publishes only the other", async () => {
    const { wrote } = setup();
    await choose("Add sheets from this drawing", "Every sheet");
    const rows = document.querySelectorAll("tr[data-entry]");
    expect([...rows].map((r) => r.children[3]!.textContent)).toEqual(["A-101", "A-102"]);
    // Each row says what it plots under.
    expect(rows[0]!.children[4]!.textContent).toBe("The built-in settings");

    const toggle = byLabel("Publish A-102");
    expect(toggle.getAttribute("role")).toBe("switch");
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    type(byLabel("File") as HTMLInputElement, "/out/issue.pdf");
    act(() => buttonNamed("Publish").click());
    await waitUntil(() => wrote.size > 0);

    expect([...wrote.keys()]).toEqual(["/out/issue.pdf"]);
    const doc = await PDFDocument.load(wrote.get("/out/issue.pdf")!);
    expect(doc.getPageCount()).toBe(1);
    expect(Math.round(doc.getPage(0).getWidth() / 72)).toBe(36);
  });

  it("reorders and removes rows", async () => {
    setup();
    await choose("Add sheets from this drawing", "Every sheet");
    act(() => byLabel("Move A-102 up").click());
    const names = () => [...document.querySelectorAll("tr[data-entry]")].map((r) => r.children[3]!.textContent);
    expect(names()).toEqual(["A-102", "A-101"]);
    act(() => byLabel("Remove A-102 from the list").click());
    expect(names()).toEqual(["A-101"]);
  });

  it("the title says when the list has unsaved changes", async () => {
    setup();
    expect(document.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Publish — New list");
    await choose("Add sheets from this drawing", "A-101");
    expect(document.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe(
      "Publish — New list (not saved)",
    );
  });

  it("a list naming a MISSING drawing shows it in red, by path, before anything is published", async () => {
    setup();
    listFiles.set(
      "/jobs/issue.amdpub",
      JSON.stringify({
        format: "amalgative-draft-publish-list",
        version: 1,
        name: "Permit set",
        entries: [
          { drawing: "plans.amdr", sheetId: "layout:A-101", sheet: "A-101", enabled: true },
          { drawing: "gone/framing.amdr", sheetId: "s", sheet: "S-201", enabled: true },
        ],
        settings: { kind: "each" },
        output: { kind: "pdf", pdf: "combined" },
      }),
    );
    act(() => useSettingsStore.getState().setDrafting({ publishLists: ["/jobs/issue.amdpub"] }));
    await choose("Publish list", "issue");
    const rows = [...document.querySelectorAll("tr[data-entry]")];
    expect(rows.map((r) => r.children[3]!.textContent)).toEqual(["A-101", "S-201"]);
    expect(rows[0]!.querySelector("[data-missing]")).toBeNull();
    const red = rows[1]!.querySelector("[data-missing]")!;
    expect(red.textContent).toContain("/jobs/gone/framing.amdr");
    expect(document.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Publish — Permit set");
  });

  it("⚠ warns on a drawing's rows the moment its tab has unsaved changes, and stops when it is saved", async () => {
    const { drawing } = setup();
    await choose("Add sheets from this drawing", "Every sheet");
    expect(document.querySelectorAll("[data-unsaved]")).toHaveLength(0);
    act(() => drawing.add(makeLine(drawing.nextId(), pt(2, 2), pt(3, 3), drawing.activeLayer)));
    await flush();
    const warned = document.querySelectorAll("[data-unsaved]");
    expect(warned).toHaveLength(2);
    expect(warned[0]!.textContent).toContain("NOT included");
    act(() => drawing.markSaved());
    await flush();
    expect(document.querySelectorAll("[data-unsaved]")).toHaveLength(0);
  });

  it("⛔ the warning claims NO width, so the sheet names keep theirs (DRIVE ND1)", async () => {
    // Measured in WebKitGTK at the default 780 px: with the warning showing, the setup
    // column went from 251 px to 455, the sheet column from 232 to 93, and a sheet name
    // broke onto two lines. jsdom has no layout, so this pins the cause: a note under a
    // row is taken out of its column's sizing (`width: 0`) and given the cell's width
    // once that is decided (`min-width: 100%`).
    const { drawing } = setup();
    await choose("Add sheets from this drawing", "Every sheet");
    act(() => drawing.add(makeLine(drawing.nextId(), pt(2, 2), pt(3, 3), drawing.activeLayer)));
    await flush();
    const warned = [...document.querySelectorAll<HTMLElement>("[data-unsaved]")];
    expect(warned).toHaveLength(2);
    for (const w of warned) {
      expect([w.style.width, w.style.minWidth]).toEqual(["0px", "100%"]);
      expect(w.style.overflowWrap).toBe("anywhere");
    }
  });

  it("a NEVER-SAVED drawing cannot put a sheet in a list", async () => {
    const { drawing } = setup();
    drawing.filePath = null;
    act(() => root!.render(<PublishWindow drawing={drawing} onClose={() => {}} />));
    const add = byLabel("Add sheets from this drawing") as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    act(() => add.click());
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(0);
    expect(document.body.textContent).toContain("Save this drawing first");
  });

  it("in a BROWSER, the printer output says the browser's dialog chooses printer, copies and tray — and Publish opens it", async () => {
    const { io, browserPrinted } = setup();
    io.canSpool = () => false;
    await choose("Add sheets from this drawing", "Every sheet");
    await choose("Output", "Printer");
    const note = document.querySelector("[data-browser-print]")!;
    expect(note.textContent).toMatch(/printer, copies and tray are chosen there/);
    expect(byLabel("Copies")).toBeNull();
    act(() => buttonNamed("Publish").click());
    await waitUntil(() => browserPrinted.length > 0);
    expect(browserPrinted).toEqual(["New list.pdf"]);
  });

  it("same-named presets from two drawings are offered once EACH, labelled with their drawing", async () => {
    const { drawing, onDisk } = setup();
    const check = (paperName: string): PlotSetup => ({
      name: "Check",
      paperIs: "plot",
      paperName,
      scaleMode: { kind: "fit" },
      areaId: "sheet",
      monochrome: false,
    });
    drawing.setPageSetups([check("ARCH-A"), { ...check("ARCH-B"), name: "Only here" }]);
    drawing.markSaved();
    const other = new Drawing("o", "framing");
    other.addLayout("S-1", { width: 24, height: 18 }, "layout:S-1");
    other.setPageSetups([check("ANSI-A")]);
    onDisk.set("/jobs/framing.amdr", other);
    listFiles.set(
      "/jobs/issue.amdpub",
      JSON.stringify({
        format: "amalgative-draft-publish-list",
        version: 1,
        name: "Two",
        entries: [
          { drawing: "plans.amdr", sheetId: "layout:A-101", sheet: "A-101" },
          { drawing: "framing.amdr", sheetId: "layout:S-1", sheet: "S-1" },
        ],
        settings: { kind: "preset", name: "Check", settings: { ...check("ANSI-A"), name: undefined } },
        output: { kind: "pdf", pdf: "combined" },
      }),
    );
    act(() => useSettingsStore.getState().setDrafting({ publishLists: ["/jobs/issue.amdpub"] }));
    await choose("Publish list", "issue");
    await flush();
    const settings = byLabel("Settings");
    // ⚠ The list's preset is framing's ANSI-A, so THAT one is shown chosen.
    expect(settings.textContent!.startsWith("This preset for all: Check (from framing)")).toBe(true);
    act(() => settings.click());
    const labels = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(labels).toEqual([
      "Each sheet's own setup",
      "This preset for all: Check (from plans)",
      "This preset for all: Only here",
      "This preset for all: Check (from framing)",
    ]);
  });
});
