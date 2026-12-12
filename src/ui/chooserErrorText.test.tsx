// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FileChooser, type ChooserFs, type ChooserText } from "./common/FileChooser";
import { requestFilePaths, type FileDialogRequest } from "./common/fileDialogRequest";
import { FileDialog } from "./FileDialog";
import { resetLanguageSource, setLanguageSource, t } from "../i18n/t";

/**
 * ⛔⛔ **AN ENGINE'S EXCEPTION NEVER REACHES A DRAFTER AS TEXT — in the file
 * chooser too** (2026-10-20).
 *
 * The chooser quoted every caught error as `String(err)`: a listing, a rename,
 * a delete, a new folder or file that failed put the error in the dialog as
 * it came. When that error is the JavaScript ENGINE's own — a `TypeError` —
 * the drafter read *"TypeError: Type error"* in WebKitGTK, in English whatever
 * their language. `failureText` is Draft's one rule for that; the chooser is
 * PORTABLE and may import nothing outside `ui/common`, so it asks its host
 * (`ChooserText.describeError`) and Draft's host answers with the rule.
 *
 * ⚠ Two halves, and each is driven: Draft's REAL adapter (`FileDialog`, over a
 * stubbed Tauri `invoke`) for the wiring, and the portable component with a
 * recording describer for the routes inside it.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  setLanguageSource(() => "en-US");
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  resetLanguageSource();
  vi.restoreAllMocks();
});

const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

const OPEN: FileDialogRequest = {
  mode: "open",
  title: "Open",
  formats: [{ label: "DXF", extensions: ["dxf"] }],
  startDir: "/work",
};

function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

async function ask(req: FileDialogRequest = OPEN) {
  await act(async () => {
    void requestFilePaths(req);
  });
  await flush();
}

const shown = () => host!.querySelector(".filedlg-error")?.textContent ?? null;

/** Every `console.error` argument, kept rather than printed. */
function logged(): unknown[] {
  const out: unknown[] = [];
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    out.push(...a);
  });
  return out;
}

/* ── Draft's own adapter: the wiring ──────────────────────────────────────── */

/** A desktop whose `list_dir` fails with `failure`; every other read answers as a fresh install. */
function desktopWhoseListingFails(failure: unknown) {
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: unknown) => {
      if (cmd === "list_dir") throw failure;
      if (cmd === "user_places") return [["Home", "/work"]];
      if (cmd === "canonical_path") return (args as { path: string }).path;
      return null;
    },
  };
}

describe("⛔ Draft's chooser: an engine exception says Draft's sentence", () => {
  it("a listing that fails with the ENGINE's TypeError shows `error.unexpected`, and the TypeError is logged", async () => {
    const fault = new TypeError("Type error");
    desktopWhoseListingFails(fault);
    const log = logged();
    mount(h(FileDialog));
    await ask();
    expect(shown()).toBe(t("error.unexpected"));
    expect(shown()).not.toMatch(/Type ?Error/i);
    expect(log, "the engine's error was not logged").toContain(fault);
  });

  it("⚠ a host's STRING rejection keeps its words", async () => {
    desktopWhoseListingFails("Permission denied (os error 13)");
    logged();
    mount(h(FileDialog));
    await ask();
    expect(shown()).toBe("Permission denied (os error 13)");
  });
});

/* ── The portable component: every route goes through the host ───────────── */

/**
 * Every word is its own key, as in `chooserTypedName.test.tsx`. ⚠ A function
 * rather than one Proxy spread with `describeError`: spreading a Proxy copies
 * none of the words it only answers for.
 */
const textWith = (describeError?: (err: unknown) => string): ChooserText =>
  new Proxy({} as ChooserText, {
    get: (_t, key: string) => {
      if (key === "describeError") return describeError;
      if (key === "openElsewhereNote") return undefined;
      if (["removeNamedFromFavorites", "notAFolder", "noSuchFileOrFolder", "noFileCalled", "nothingMatching"].includes(key)) {
        return (arg: string) => `${key}(${arg})`;
      }
      return key;
    },
  });

function fsWith(over: Partial<ChooserFs>): ChooserFs {
  return {
    listDir: async () => [],
    userPlaces: async () => [["Home", "/work"]],
    pathExists: async () => false,
    parentDir: async () => "/",
    makeDir: async () => {},
    isDir: async () => true,
    rename: async () => {},
    remove: async () => {},
    createFile: async () => {},
    ...over,
  };
}

const PREFS = { favourites: [], onFavouritesChange: () => {}, recent: [] };

describe("⛔ the portable chooser asks its host what a failure says", () => {
  it("a failed LISTING is the describer's answer", async () => {
    const fault = new TypeError("Type error");
    const said: unknown[] = [];
    const describeError = (err: unknown) => {
      said.push(err);
      return "HOST SENTENCE";
    };
    mount(h(FileChooser, { fs: fsWith({ listDir: async () => { throw fault; } }), prefs: PREFS, text: textWith(describeError) }));
    await ask();
    expect(shown()).toBe("HOST SENTENCE");
    expect(said).toEqual([fault]);
  });

  it("a failed NEW FOLDER is the describer's answer too", async () => {
    const fault = new RangeError("Maximum call stack size exceeded");
    const describeError = (err: unknown) => (err === fault ? "HOST SENTENCE" : `unexpected: ${String(err)}`);
    mount(h(FileChooser, { fs: fsWith({ makeDir: async () => { throw fault; } }), prefs: PREFS, text: textWith(describeError) }));
    await ask();
    expect(shown()).toBeNull();
    await act(async () => {
      host!.querySelector<HTMLButtonElement>('button[title="newFolder"]')!.click();
    });
    const input = host!.querySelector<HTMLInputElement>('input[aria-label="newFolderName"]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, "plans");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host!.querySelector<HTMLButtonElement>(".filedlg-confirm-actions .btn-primary")!.click();
    });
    await flush();
    expect(shown()).toBe("HOST SENTENCE");
  });

  /**
   * ⚠ The default, pinned: a host with no describer (Redline's and Sequence's
   * own chooser forks have none today) sees exactly what this file showed
   * before — `String(err)`, class name and all. Only the host can do better.
   */
  it("⚠ a host that supplies NO describer keeps what it had — `String(err)`", async () => {
    mount(h(FileChooser, { fs: fsWith({ listDir: async () => { throw new Error("disk gone"); } }), prefs: PREFS, text: textWith() }));
    await ask();
    expect(shown()).toBe("Error: disk gone");
  });
});
