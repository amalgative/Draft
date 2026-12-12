// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { act, createElement as h, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HelpDialog } from "../licensing/ui/HelpDialogs";
import { draftHost } from "../licensing/draftHost";
import { textOf } from "../licensing/core/text";
import { FileChooser, type ChooserFs, type ChooserText } from "./common/FileChooser";
import type { DirEntry } from "./common/fileDialogModel";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { LicenseGate } from "../licensing/ui/LicenseGate";

/**
 * ⛔ **Help ▸ End User License Agreement… ▸ "Save a copy" opens the file chooser ABOVE the
 * agreement, holding Tab and Escape** (fixed 2026-10-07; this file PINNED the defect until then).
 *
 * ## The defect, as measured
 *
 * The Help dialogs reused the licence GATE's frame, `.lic-overlay` — `position: fixed; inset: 0;
 * z-index: 9999`, opaque. Draft's chooser is `.filedlg-backdrop`, 510. Nothing between `#root` and
 * either makes a stacking context (Workspace's root div is a plain flex column), so both compete in
 * the ROOT context and 9999 won. Measured in WebKitGTK, the engine Draft ships on, with the real
 * `tokens.css` and `licensing.css` and the real ancestor chain: `elementFromPoint` at the centre of
 * the chooser answered the licence card's `.lic-body` — the chooser was entirely hidden while its
 * name field (focused and selected on open) took the keystrokes.
 *
 * ## The fix, and where each half lives
 *
 * - **Upstream** (amalgative-support 20b5e5f, the hub's licence spec §6.4): the Help frame is
 *   `lic-overlay lic-help`, and `.lic-overlay.lic-help { z-index: var(--lic-help-z, 9999) }`. The
 *   first-run gate is plain `.lic-overlay` and keeps 9999 — nothing of the app may paint over consent.
 * - **Here**: `tokens.css` sets `--lic-help-z: 500`, the modal layer, so the order was floating
 *   window (400) < modal and Help (500) < chooser (510) < tooltip (9000) < gate (9999).
 * - **Tab**, upstream too: `focusTrap.isTopModal` goes by OPEN order. A host modal that appears after
 *   a Help dialog opened is above it, wherever either sits in the document.
 *
 * ## ⛔ The same button on the first-run GATE, the same day (fix/066-gate-save-copy)
 *
 * The gate's own "Save a copy…" did NOTHING in the desktop build. `LicenseGate` renders only its
 * screen until the agreement is accepted, so `App` — and the chooser mounted in it — did not exist;
 * `requestFilePaths` found no listener and answered null, which `saveTextAs` reads as a cancel. And
 * had it been mounted, 510 is under the gate's 9999. The ruling — the chooser goes above the gate:
 * `AppRoot` mounts the chooser BESIDE the gate, and the order is now floating window (400) < modal
 * and Help (500) < gate (9999) < chooser (10000) < tooltip (10100) < `.uisel-popup` (10200) < the
 * context menu (10201/10202). The last block of this file drives the tree `main.tsx` renders.
 *
 * ⚠ jsdom lays nothing out and resolves no `var()`, so the LAYER half reads the two stylesheets and
 * resolves the custom property itself, as `uiselPopupOutstacksTheGate.test.ts` reads them. The
 * KEYBOARD half drives the real `HelpDialog` — and the real gate — with the real `draftHost` down
 * its DESKTOP branch (`pickSaveAs` → the in-app chooser), which is the branch a bare jsdom run
 * never takes.
 */

/* ── The layer ────────────────────────────────────────────────────────────── */

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule in `css` that declares a z-index, as `selector → raw value`, in file order. */
function zRules(rawCss: string): [string, string][] {
  const css = stripComments(rawCss);
  const out: [string, string][] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const z = /z-index:\s*([^;}]+?)\s*(?:;|$)/.exec(m[2] ?? "");
    if (z) out.push([(m[1] ?? "").trim(), z[1]!]);
  }
  return out;
}

/** The LAST value of custom property `name` declared on a bare `:root` rule in `css`, if any. */
function rootProp(rawCss: string, name: string): string | undefined {
  let found: string | undefined;
  for (const m of stripComments(rawCss).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((m[1] ?? "").trim() !== ":root") continue;
    const d = new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+?)\\s*(?:;|$)`).exec(m[2] ?? "");
    if (d) found = d[1];
  }
  return found;
}

/**
 * A z-index value as the page would compute it: a number, or `var(--x, fallback)` resolved against
 * the `:root` declarations of `sheets` (in load order, so a later sheet wins), else its fallback.
 */
function resolveZ(value: string, sheets: readonly string[]): number {
  const v = /^var\(\s*(--[\w-]+)\s*(?:,\s*(-?\d+)\s*)?\)$/.exec(value);
  if (!v) return Number(value);
  const declared = sheets.map((s) => rootProp(s, v[1]!)).filter((x) => x !== undefined).pop();
  return Number(declared ?? v[2]);
}

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8") as string;
const GATE_CSS = read("../licensing/ui/licensing.css");
const TOKENS = read("../theme/tokens.css");
const HELP = read("../licensing/ui/HelpDialogs.tsx");
const GATE = read("../licensing/ui/LicenseGate.tsx");
const FLOATING = read("./FloatingWindow.tsx");
/** ⚠ `main.tsx` imports `tokens.css` first and `licensing.css` second. */
const SHEETS = [TOKENS, GATE_CSS] as const;

const zOf = (css: string, selector: string): number => {
  const rule = zRules(css).find(([sel]) => sel === selector);
  expect(rule, `${selector} no longer declares a z-index`).toBeDefined();
  return resolveZ(rule![1], SHEETS);
};

describe("⛔ the agreement's 'Save a copy' chooser is ABOVE the Help dialog", () => {
  it("⚠ the reader finds rules, ignores a z-index quoted in a comment, and resolves var()", () => {
    expect(zRules(".a { /* z-index: 1 */ z-index: 2; }\n.b { color: red; }")).toEqual([[".a", "2"]]);
    const root = ":root { --x: 7; }\n:root[data-y] { --x: 8; }";
    expect(resolveZ("var(--x, 9)", [root]), "a bare :root declaration is used").toBe(7);
    expect(resolveZ("var(--nope, 9)", [root]), "an undeclared property falls back").toBe(9);
    expect(resolveZ("var(--x, 9)", [root, ":root { --x: 3; }"]), "a later sheet wins").toBe(3);
  });

  it("⚠ the main.tsx load order this resolves in is the real one", () => {
    const main = read("../main.tsx");
    const tokens = main.indexOf('import "./theme/tokens.css"');
    const lic = main.indexOf('import "./licensing/ui/licensing.css"');
    expect(tokens, "main.tsx no longer imports tokens.css").toBeGreaterThan(-1);
    expect(lic, "main.tsx no longer imports licensing.css").toBeGreaterThan(tokens);
  });

  it("⛔ the Help frame is `lic-overlay lic-help`, and the first-run gate is NOT", () => {
    expect(HELP, "the Help frame lost its own class — it is back on the gate's layer").toContain(
      'className="lic-overlay lic-help"',
    );
    expect(GATE, "the gate's frame moved").toContain('className="lic-overlay"');
    expect(GATE, "the gate took the Help layer — consent would sit under the app").not.toContain("lic-help");
  });

  it("⛔ the gate keeps 9999 and the Help layer is the host's, falling back to 9999", () => {
    const rules = zRules(GATE_CSS);
    expect(rules.find(([s]) => s === ".lic-overlay")?.[1]).toBe("9999");
    expect(rules.find(([s]) => s === ".lic-overlay.lic-help")?.[1]).toBe("var(--lic-help-z, 9999)");
  });

  it("⛔ Draft sets --lic-help-z to the modal layer", () => {
    expect(rootProp(TOKENS, "--lic-help-z"), "tokens.css does not set --lic-help-z on :root").toBe("500");
    expect(zOf(GATE_CSS, ".lic-overlay.lic-help")).toBe(zOf(TOKENS, ".modal-backdrop"));
  });

  it("⛔ ...so the chooser is above the Help dialog — the defect, fixed", () => {
    const help = zOf(GATE_CSS, ".lic-overlay.lic-help");
    const chooser = zOf(TOKENS, ".filedlg-backdrop");
    expect(
      chooser,
      `.filedlg-backdrop is ${chooser} and the Help frame resolves to ${help}: Help ▸ End User License ` +
        "Agreement… ▸ Save a copy opens the chooser BEHIND the agreement again, invisible while it takes " +
        "the keystrokes. Set --lic-help-z on :root in tokens.css below the chooser (the hub's spec §6.4).",
    ).toBeGreaterThan(help);
  });

  it("⚠ ...while Help still covers a floating window, stays under tooltips, and under the gate", () => {
    const help = zOf(GATE_CSS, ".lic-overlay.lic-help");
    const floating = /zIndex:\s*(\d+)/.exec(FLOATING)?.[1];
    expect(floating, "FloatingWindow.tsx no longer sets an inline zIndex").toBeDefined();
    expect(help, "a floating window (Publish) would paint over a Help dialog").toBeGreaterThan(Number(floating));
    expect(help).toBeLessThan(zOf(TOKENS, ".tooltip"));
    expect(help).toBeLessThan(zOf(GATE_CSS, ".lic-overlay"));
  });

  /**
   * ⛔ **The chooser is above the first-run GATE as well** (decided 2026-10-07: chooser above
   * the gate). The gate's own "Save a copy…" opens it before the agreement is accepted, and the gate
   * keeps 9999 — so the chooser rises past it, and what the chooser itself opens rises with it: the
   * hover hints that name its buttons, then its format list. A context menu is above that again, in
   * `inlineZIndex.test.ts`, which reads the menu's inline numbers.
   */
  it("⛔ gate < chooser < its hover hints < its dropdown list, with no ties", () => {
    const gate = zOf(GATE_CSS, ".lic-overlay");
    const chooser = zOf(TOKENS, ".filedlg-backdrop");
    expect(
      chooser,
      `.filedlg-backdrop is ${chooser} and the first-run gate is ${gate}: the gate's "Save a copy…" opens ` +
        "the chooser BEHIND the opaque gate, invisible while its name field takes the keystrokes.",
    ).toBeGreaterThan(gate);
    const order = [gate, chooser, zOf(TOKENS, ".tooltip"), zOf(TOKENS, ".uisel-popup")];
    expect(order, "gate, chooser, .tooltip, .uisel-popup are out of order").toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size, "a TIE is decided by DOM order, which nobody decided").toBe(4);
  });
});

/* ── The keyboard, driven ─────────────────────────────────────────────────── */

const entry = (path: string): DirEntry => ({
  name: path.split("/").pop()!,
  path,
  isDir: false,
  size: 10,
  modified: 0,
  hidden: false,
});

const FS: ChooserFs = {
  listDir: async () => [entry("/work/a.md"), entry("/work/b.md")],
  userPlaces: async () => [["Home", "/work"]],
  pathExists: async () => false,
  parentDir: async (p: string) => (p === "/" ? null : "/"),
  makeDir: async () => {},
  isDir: async () => false,
  rename: async () => {},
  remove: async () => {},
  createFile: async () => {},
} as never;

const TEXT = new Proxy({} as ChooserText, {
  get: (_t, key: string) => {
    if (key === "openElsewhereNote" || key === "describeError") return undefined;
    if (["removeNamedFromFavorites", "notAFolder", "noSuchFileOrFolder", "noFileCalled", "nothingMatching"].includes(key)) {
      return (arg: string) => `${key}(${arg})`;
    }
    return key;
  },
});

/** Help and the chooser in ONE tree, as `App` holds them; `chooserFirst` swaps their document order. */
function Scene({ chooserFirst }: { chooserFirst: boolean }) {
  const [help, setHelp] = useState(true);
  const chooser = h(FileChooser, {
    key: "chooser",
    fs: FS,
    text: TEXT,
    prefs: { favourites: [], onFavouritesChange: () => {}, recent: [] },
  });
  const dialog = help ? h(HelpDialog, { key: "help", kind: "eula", host: draftHost, onClose: () => setHelp(false) }) : null;
  return h("div", null, chooserFirst ? [chooser, dialog] : [dialog, chooser]);
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const written: unknown[] = [];

/** Where the gate scene's chooser opens: `user_places`' first entry, as on a fresh install. */
const HOME = "/home/tester";
/** The desktop commands that only READ, answered as a fresh install would: no acceptance, no recents. */
const READS: Record<string, (args: unknown) => unknown> = {
  license_load: () => null,
  recent_load: () => null,
  user_places: () => [["Home", HOME]],
  list_dir: () => [],
  path_exists: () => false,
  is_dir: () => false,
  parent_dir: () => "/home",
  canonical_path: (a) => (a as { path: string }).path,
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  // ⚠ jsdom lays nothing out: without this both traps call every control invisible and "keep
  // focus in" by parking it on the frame, which passes the Tab checks for the wrong reason.
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  });
  // The DESKTOP branch: `draftHost.saveTextAs` → `pickSaveAs` → the in-app chooser. `invoke`
  // answers `license_load` (no acceptance) and records any write, which a cancelled Save must not do.
  // ⚠ The gate scene below goes through Draft's REAL chooser adapter (`FileDialog`), so the stub
  // answers its filesystem READS too; anything that is not a read is recorded as a write.
  written.length = 0;
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: unknown) => {
      const read = READS[cmd];
      if (read) return read(args);
      written.push([cmd, args]);
      return null;
    },
  };
  setLanguageSource(() => "en-US");
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = null;
  container = null;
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

/** A keydown as the browser delivers it: at the focused element, bubbling, cancelable. */
function key(k: string, shift = false): boolean {
  const target = document.activeElement ?? document.body;
  const ev = new KeyboardEvent("keydown", { key: k, shiftKey: shift, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev.defaultPrevented;
}

const helpFrame = () => document.querySelector<HTMLElement>(".lic-overlay.lic-help");
const chooser = () => document.querySelector<HTMLElement>(".filedlg");

/** Help ▸ License… open, then its "Save a copy" pressed. */
async function saveACopy(chooserFirst: boolean): Promise<{ dlg: HTMLElement; save: HTMLButtonElement }> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(h(StrictMode, null, h(Scene, { chooserFirst }))));
  await flush();
  const frame = helpFrame();
  expect(frame, "the Help dialog did not open").not.toBeNull();
  expect(frame!.contains(document.activeElement), "the Help dialog did not take focus").toBe(true);
  const save = Array.from(frame!.querySelectorAll<HTMLButtonElement>(".lic-dialog-foot button")).find(
    (b) => b.textContent === textOf(draftHost).saveACopy,
  );
  expect(save, "no 'Save a copy' button in the Help dialog").toBeDefined();
  save!.focus();
  act(() => save!.click());
  await flush();
  const dlg = chooser();
  expect(dlg, "'Save a copy' did not open Draft's chooser").not.toBeNull();
  expect(document.activeElement?.classList.contains("filedlg-nameinput"), "the chooser did not take focus").toBe(true);
  const modals = Array.from(document.querySelectorAll('[aria-modal="true"]'));
  expect(modals.indexOf(dlg!) < modals.indexOf(frame!), "the scene's document order is not the one asked for").toBe(chooserFirst);
  return { dlg: dlg!, save: save! };
}

const stopsOf = (dlg: HTMLElement) =>
  Array.from(dlg.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex]:not([tabindex='-1'])"));

describe("⛔ Help ▸ License… ▸ Save a copy, driven: the chooser holds the keyboard", () => {
  /**
   * ⚠ Since 2026-10-07 the chooser is mounted by `AppRoot`, AFTER the gate that holds `App` — so the
   * Help dialog (in `App`) still comes BEFORE the chooser in the document, as it did when both were
   * in `App`. Both orders are driven below anyway: the traps go by OPEN order, not document order.
   */
  it("⚠ the Help dialog is mounted BEFORE the chooser — the order the first case below reproduces", () => {
    const app = read("./App.tsx");
    const top = read("./AppRoot.tsx");
    expect(app.indexOf("<HelpDialog"), "App no longer mounts <HelpDialog").toBeGreaterThan(-1);
    expect(app, "App mounts a SECOND chooser — `serveFileDialog` keeps one listener").not.toContain("<FileDialog");
    const gate = top.indexOf("<LicenseGate");
    expect(top.indexOf("<App"), "AppRoot no longer renders App inside the gate").toBeGreaterThan(gate);
    expect(top.indexOf("<FileDialog"), "AppRoot no longer mounts <FileDialog after the gate").toBeGreaterThan(
      top.indexOf("</LicenseGate>"),
    );
  });

  for (const chooserFirst of [false, true]) {
    const where = chooserFirst ? "the chooser EARLIER in the document" : "the app's order, the chooser after Help";
    it(`⛔ Tab and Shift+Tab stay in the chooser, not pulled back into Help — ${where}`, async () => {
      const { dlg } = await saveACopy(chooserFirst);
      const stops = stopsOf(dlg);
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      expect(first).not.toBe(last);
      last.focus();
      expect(key("Tab"), "Tab on the chooser's last stop was not wrapped").toBe(true);
      expect(document.activeElement, "Tab on the last stop left the chooser").toBe(first);
      expect(key("Tab", true)).toBe(true);
      expect(document.activeElement, "Shift+Tab on the first stop left the chooser").toBe(last);
      // A Tab between stops is the browser's: neither trap takes it, and focus stays in the chooser.
      first.focus();
      expect(key("Tab"), "a trap took a Tab that was the browser's to move").toBe(false);
      expect(dlg.contains(document.activeElement)).toBe(true);
      expect(helpFrame(), "the Help dialog closed").not.toBeNull();
    });
  }

  it("⛔ Escape closes ONLY the chooser: the agreement stays open, focus back on 'Save a copy'", async () => {
    const { save } = await saveACopy(false);
    key("Escape");
    await flush();
    expect(chooser(), "Escape did not close the chooser").toBeNull();
    expect(
      helpFrame(),
      "one Escape closed the Help dialog TOO — its window listener does not ask whether it is the top modal",
    ).not.toBeNull();
    expect(document.activeElement, "focus did not come back to 'Save a copy'").toBe(save);
    expect(written, "a cancelled Save wrote something").toEqual([]);
    // ⚠ Proves the instrument: the Help dialog's own Escape is live, so the survival above was the
    // chooser stopping the key and not a listener that never fires.
    key("Escape");
    await flush();
    expect(helpFrame(), "Escape does not close the Help dialog at all — the check above proved nothing").toBeNull();
  });
});

/* ── Draft is OPEN: no gate at all ────────────────────────────────────────── */

/**
 * ⛔ **Draft 0.6.6 shows nothing at start-up** (ruled 2026-10-10: Draft open source under
 * Apache-2.0, with no licence pop-up at start). The switch is the compiled-in document, so this
 * drives the vendored gate with the REAL `draftHost` on a fresh install and asks the two things
 * a drafter would notice: is there an overlay, and did it read `license.json` at all.
 *
 * ⚠ The first-run gate's chooser test moved to `gateSaveChooserStacking.test.ts`, with the document
 * mocked to an agreement — the beta path is still the module's, and Draft's chooser layering for it
 * is still Draft's.
 */
describe("⛔ Draft is open: the first render is the application, with no licence screen", () => {
  it("⚠ AppRoot still wraps App in the gate with draftHost — the mode is the document's decision", () => {
    const top = read("./AppRoot.tsx");
    expect(top, "AppRoot no longer passes draftHost to the gate").toMatch(/<LicenseGate host=\{draftHost\}/);
  });

  it("⛔ a fresh install renders the app at once: no overlay, and license.json is never read", async () => {
    const asked: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        asked.push(cmd);
        return null; // a fresh install: nothing stored
      },
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root!.render(h(StrictMode, null, h(LicenseGate, { host: draftHost, children: h("main", { id: "the-app" }, "app") }))),
    );
    await flush();
    expect(document.getElementById("the-app"), "the application did not render on the first pass").not.toBeNull();
    expect(document.querySelector(".lic-overlay"), "a licence screen is up on an open build").toBeNull();
    expect(asked, "an open build read the stored acceptance").not.toContain("license_load");
  });

  it("⛔ and nothing about the build says it expires", () => {
    expect(draftHost.build.expiresAtMs, "an open build carries an expiry date").toBeNull();
  });
});
