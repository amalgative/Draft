/**
 * ## PRINT in a browser — the plotted PDF, through the browser's own dialog (WEB_SCOPE W4)
 *
 * ⚠⚠ **The SAME bytes as the desktop's print.** `printPlot` composes the PDF
 * exactly as it does for CUPS; only the last step differs. Rendering the sheet
 * a second way for the browser would be a third surface to keep in step with
 * the screen and the PDF.
 *
 * ⚠⚠ **What a page CANNOT do, and the drafter is told** (`print.browser.*`):
 * choose the printer, the tray or the copies — the browser's dialog owns all
 * three — or promise 1:1. The desktop sends `print-scaling=none`; a page has no
 * such flag, and a browser's PDF printing may FIT the page to the paper. The
 * drafter is told to choose actual size there, because nothing here can.
 *
 * ▶ **Three ways out, tried in order**, because each can be refused:
 * 1. a hidden frame holding the PDF, printed — the browser's print dialog;
 * 2. the PDF in a new tab, printed from the browser's viewer by the drafter;
 * 3. a download, printed from their own PDF viewer.
 * The result says which happened, so the echo can say what to do next.
 *
 * ⚠ **Nothing here can know whether anything PRINTED.** The dialog's Print and
 * Cancel look the same to a page, so the echo says the dialog OPENED — never
 * "sent", which is the desktop's word for a job the spooler accepted.
 */

export type BrowserPrint = "dialog" | "tab" | "download";

/** The frame the PDF sits in, as much of `HTMLIFrameElement` as this uses. */
export interface PrintFrame {
  src: string;
  readonly contentWindow: { focus(): void; print(): void } | null;
  addEventListener(type: "load", fn: () => void): void;
  removeEventListener(type: "load", fn: () => void): void;
  remove(): void;
}

/** The page's side of printing — a test hands in its own. */
export interface PrintDom {
  urlFor(blob: Blob): string;
  revoke(url: string): void;
  /** A frame, already in the document and invisible. */
  frame(): PrintFrame;
  /** `window.open` — `false` when the browser blocked it. */
  openTab(url: string): boolean;
  download(url: string, name: string): void;
  later(fn: () => void, ms: number): unknown;
}

/**
 * ⚠⚠ **Invisible, NOT `display: none`.** A frame that is not rendered does not
 * load a PDF viewer in every browser, and one with no viewer has nothing to
 * print — so it is sized to nothing and hidden instead.
 */
export function pageDom(): PrintDom {
  return {
    urlFor: (blob) => URL.createObjectURL(blob),
    revoke: (url) => URL.revokeObjectURL(url),
    frame: () => {
      const f = document.createElement("iframe");
      f.setAttribute("aria-hidden", "true");
      f.setAttribute("data-role", "print-frame");
      f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
      document.body.appendChild(f);
      return f;
    },
    openTab: (url) => window.open(url, "_blank") !== null,
    download: (url, name) => {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
    },
    later: (fn, ms) => setTimeout(fn, ms),
  };
}

/**
 * How long a frame gets to load its PDF before the next way out is tried.
 * ⚠ A frame the browser will not load never fires `load` — without this the
 * dialog's Print button would say "Sending…" for ever.
 */
export const FRAME_LOAD_MS = 15_000;

/**
 * ⚠ The last print's frame and URL, kept until the NEXT print: the browser's
 * dialog reads the frame while it is open, and a page cannot tell when it has
 * closed (`afterprint` does not fire for a PDF viewer's own dialog in every
 * browser). One frame, replaced — never an accumulating pile.
 */
let previous: { frame: PrintFrame | null; url: string } | null = null;

function clearPrevious(dom: PrintDom): void {
  if (!previous) return;
  previous.frame?.remove();
  dom.revoke(previous.url);
  previous = null;
}

export function printPdfInBrowser(bytes: Uint8Array, name: string, dom: PrintDom = pageDom()): Promise<BrowserPrint> {
  clearPrevious(dom);
  const url = dom.urlFor(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }));
  const frame = dom.frame();
  previous = { frame, url };
  return new Promise<BrowserPrint>((resolve) => {
    let settled = false;
    const fallBack = (): void => {
      frame.remove();
      if (previous) previous = { frame: null, url };
      if (dom.openTab(url)) {
        resolve("tab");
        return;
      }
      dom.download(url, name);
      resolve("download");
    };
    const onLoad = (): void => {
      if (settled) return;
      settled = true;
      frame.removeEventListener("load", onLoad);
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error("no frame window");
        win.focus();
        win.print();
        resolve("dialog");
      } catch {
        fallBack();
      }
    };
    frame.addEventListener("load", onLoad);
    dom.later(() => {
      if (settled) return;
      settled = true;
      frame.removeEventListener("load", onLoad);
      fallBack();
    }, FRAME_LOAD_MS);
    frame.src = url;
  });
}

/** ⚠ TEST ONLY — forget the last print's frame. */
export function resetBrowserPrint(): void {
  previous = null;
}
