import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FRAME_LOAD_MS,
  printPdfInBrowser,
  resetBrowserPrint,
  type PrintDom,
  type PrintFrame,
} from "./browserPrint";
import { BROWSER_PRINT_DIALOG, listPrinters } from "./print";
import { printPlot, usePrintInBrowser } from "../commands/layout/printPlot";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * ## W4 — PRINT in a browser: the plotted PDF, through the browser's own dialog
 *
 * ⚠⚠ **The page is FAKED here — there is no DOM in vitest** — so what is proved
 * is the ORDER of the ways out and what each tells the drafter, not that any
 * browser's PDF viewer honours `print()` inside a frame. That last part is
 * INFERRED (it is how PDF printing libraries do it) and undriven: the preview's
 * licence screen is the owner's to accept.
 */

interface Seen {
  urls: string[];
  revoked: string[];
  frames: FakeFrame[];
  tabs: string[];
  downloads: [string, string][];
  timers: (() => void)[];
  blobs: Blob[];
}

class FakeFrame implements PrintFrame {
  src = "";
  removed = false;
  printed = 0;
  private onLoad: (() => void) | null = null;
  constructor(readonly behaviour: "prints" | "throws" | "noWindow") {}
  get contentWindow() {
    if (this.behaviour === "noWindow") return null;
    return {
      focus: () => {},
      print: () => {
        if (this.behaviour === "throws") throw new Error("SecurityError");
        this.printed++;
      },
    };
  }
  addEventListener(_: "load", fn: () => void) {
    this.onLoad = fn;
  }
  removeEventListener(_: "load", fn: () => void) {
    if (this.onLoad === fn) this.onLoad = null;
  }
  remove() {
    this.removed = true;
  }
  load() {
    this.onLoad?.();
  }
}

function fakeDom(frame: "prints" | "throws" | "noWindow", opts: { tabBlocked?: boolean; loads?: boolean } = {}) {
  const seen: Seen = { urls: [], revoked: [], frames: [], tabs: [], downloads: [], timers: [], blobs: [] };
  let n = 0;
  const dom: PrintDom = {
    urlFor: (blob) => {
      seen.blobs.push(blob);
      const url = `blob:page/${++n}`;
      seen.urls.push(url);
      return url;
    },
    revoke: (url) => void seen.revoked.push(url),
    frame: () => {
      const f = new FakeFrame(frame);
      seen.frames.push(f);
      // ⚠ Loads on the NEXT task after `src` is set, as a frame does.
      if (opts.loads !== false) queueMicrotask(() => queueMicrotask(() => f.load()));
      return f;
    },
    openTab: (url) => {
      if (opts.tabBlocked) return false;
      seen.tabs.push(url);
      return true;
    },
    download: (url, name) => void seen.downloads.push([url, name]),
    later: (fn, ms) => {
      expect(ms).toBe(FRAME_LOAD_MS);
      seen.timers.push(fn);
      return 0;
    },
  };
  return { dom, seen };
}

const PDF = new TextEncoder().encode("%PDF-1.7\n");

beforeEach(() => resetBrowserPrint());

describe("⛔ W4 — the three ways out, in order", () => {
  it("1. the frame loads and prints: the browser's dialog", async () => {
    const { dom, seen } = fakeDom("prints");
    expect(await printPdfInBrowser(PDF, "Plan-Sheet 1.pdf", dom)).toBe("dialog");
    expect(seen.frames[0]!.printed).toBe(1);
    expect(seen.frames[0]!.src).toBe(seen.urls[0]);
    expect(seen.blobs[0]!.type).toBe("application/pdf");
    // ⚠ The frame STAYS while the dialog may be reading it.
    expect(seen.frames[0]!.removed).toBe(false);
    expect(seen.tabs).toEqual([]);
  });

  it("2. a frame that will not print: the PDF in a new tab", async () => {
    const { dom, seen } = fakeDom("throws");
    expect(await printPdfInBrowser(PDF, "Plan.pdf", dom)).toBe("tab");
    expect(seen.tabs).toEqual([seen.urls[0]]);
    expect(seen.frames[0]!.removed).toBe(true);
  });

  it("⚠ a frame with no window is the same refusal", async () => {
    const { dom } = fakeDom("noWindow");
    expect(await printPdfInBrowser(PDF, "Plan.pdf", dom)).toBe("tab");
  });

  it("3. and a tab the browser blocked: a download, NAMED", async () => {
    const { dom, seen } = fakeDom("throws", { tabBlocked: true });
    expect(await printPdfInBrowser(PDF, "Plan-Sheet 1.pdf", dom)).toBe("download");
    expect(seen.downloads).toEqual([[seen.urls[0], "Plan-Sheet 1.pdf"]]);
  });

  it("⚠⚠ a frame that never loads does not hang Print — the timer falls back", async () => {
    const { dom, seen } = fakeDom("prints", { loads: false });
    const result = printPdfInBrowser(PDF, "Plan.pdf", dom);
    expect(seen.timers).toHaveLength(1);
    seen.timers[0]!();
    expect(await result).toBe("tab");
    // A late load after the fallback prints nothing.
    seen.frames[0]!.load();
    expect(seen.frames[0]!.printed).toBe(0);
  });

  it("⚠ the next print clears the last one's frame and URL — one, never a pile", async () => {
    const { dom, seen } = fakeDom("prints");
    await printPdfInBrowser(PDF, "a.pdf", dom);
    await printPdfInBrowser(PDF, "b.pdf", dom);
    expect(seen.frames[0]!.removed).toBe(true);
    expect(seen.revoked).toEqual([seen.urls[0]]);
    expect(seen.frames[1]!.removed).toBe(false);
  });
});

describe("⛔ W4 — PRINT in the plot dialog, in a browser", () => {
  let handed: { bytes: Uint8Array; name: string }[] = [];
  let how: "dialog" | "tab" | "download" = "dialog";
  beforeEach(() => {
    handed = [];
    usePrintInBrowser(async (bytes, name) => {
      handed.push({ bytes, name });
      return how;
    });
  });
  afterEach(() => usePrintInBrowser(null));

  function sheet() {
    const drawing = new Drawing("d", "Plan");
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(100, 50), drawing.activeLayer));
    const layout = drawing.addLayout("Sheet 1", { width: 420, height: 297 });
    return { drawing, layout };
  }

  it("⚠⚠ the printer list is REPLACED by what the browser's dialog owns — and Print stays live", async () => {
    const found = await listPrinters();
    expect(found.ok).toBe(false);
    if (found.ok) return;
    expect(found.browserDialog).toBe(true);
    // Printer, tray, copies: said to be the browser's, and the scale warning with them.
    expect(found.reason).toMatch(/printer, paper tray and copies are chosen there/);
    expect(found.reason).toMatch(/actual size/);
  });

  it("⛔ hands the SAME composed PDF to the browser, and says the dialog opened — not 'sent'", async () => {
    const { drawing, layout } = sheet();
    const result = await printPlot(drawing, layout, BROWSER_PRINT_DIALOG, { copies: 3, tray: "Tray2" });
    expect(result.ok, result.message).toBe(true);
    expect(handed).toHaveLength(1);
    expect(new TextDecoder().decode(handed[0]!.bytes.subarray(0, 5))).toBe("%PDF-");
    expect(handed[0]!.name).toMatch(/\.pdf$/);
    expect(result.message).toMatch(/print dialog is open on/);
    expect(result.message).toMatch(/actual size/);
    expect(result.message).not.toMatch(/Sent/);
  });

  it("⚠ each way out gets its own sentence", async () => {
    const { drawing, layout } = sheet();
    how = "tab";
    expect((await printPlot(drawing, layout, BROWSER_PRINT_DIALOG)).message).toMatch(/opened in a new tab/);
    how = "download";
    expect((await printPlot(drawing, layout, BROWSER_PRINT_DIALOG)).message).toMatch(/was downloaded/);
  });
});
