// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { act, createElement as h, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { draftHost } from "../licensing/draftHost";
import { textOf } from "../licensing/core/text";
import { resetLanguageSource, setLanguageSource, t } from "../i18n/t";
import { AppRoot } from "./AppRoot";

/**
 * ⛔ **The first-run gate's "Save a copy…" opens Draft's chooser ABOVE the gate** — moved here from
 * `eulaSaveChooserStacking.test.ts` on 2026-10-13, when Draft went open source.
 *
 * ⚠⚠ **Draft never shows this gate from 0.6.6.** Its compiled-in document is the Apache-2.0
 * licence, and the vendored `LicenseGate` renders the application at once for an open product —
 * which is what `eulaSaveChooserStacking.test.ts` now asserts about the real `draftHost`. This file
 * keeps the BETA path honest with the document MOCKED to an agreement, because the part under test
 * is Draft's own: `AppRoot` mounting the chooser beside the gate, and the layer order in
 * `tokens.css`. A re-sync that turned the agreement back on would land on a gate whose Save a copy
 * still works. The history of the defect is in the original file's header.
 */
vi.mock("../licensing/eula", () => ({
  EULA: {
    id: "amalgative-draft-beta-fixture",
    product: "Amalgative Draft",
    version: "2026-09-14",
    effectiveDate: "2026-09-14",
    effectiveMs: 1789344000000,
    // ⚠ Not the digest of the text: nothing here verifies it, and acceptance never happens.
    sha256: "0".repeat(64),
    markdown: "# BETA TEST LICENSE AGREEMENT\n\nA fixture agreement for the gate's chooser test.\n",
  },
}));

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
/** ⚠ `main.tsx` imports `tokens.css` first and `licensing.css` second. */
const SHEETS = [TOKENS, GATE_CSS] as const;

const zOf = (css: string, selector: string): number => {
  const rule = zRules(css).find(([sel]) => sel === selector);
  expect(rule, `${selector} no longer declares a z-index`).toBeDefined();
  return resolveZ(rule![1], SHEETS);
};
/* ── The keyboard, driven ─────────────────────────────────────────────────── */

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

const chooser = () => document.querySelector<HTMLElement>(".filedlg");

const stopsOf = (dlg: HTMLElement) =>
  Array.from(dlg.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex]:not([tabindex='-1'])"));

/* ── The first-run gate, driven ───────────────────────────────────────────── */

const gateFrame = () => document.querySelector<HTMLElement>(".lic-overlay:not(.lic-help)");

/**
 * The tree `main.tsx` renders, at the agreement step of a fresh install, with the gate's
 * "Save a copy…" pressed.
 */
async function gateSaveACopy(): Promise<{ gate: HTMLElement; save: HTMLButtonElement }> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(h(StrictMode, null, h(AppRoot))));
  await flush();
  const gate = gateFrame();
  expect(gate, "the licence gate is not up — the stub no longer reads as a fresh install").not.toBeNull();
  const save = Array.from(gate!.querySelectorAll<HTMLButtonElement>(".lic-actions button")).find(
    (b) => b.textContent === textOf(draftHost).saveACopy,
  );
  expect(save, "no 'Save a copy' button on the gate").toBeDefined();
  save!.focus();
  act(() => save!.click());
  await flush();
  return { gate: gate!, save: save! };
}

describe("⛔ the first-run gate's 'Save a copy…' opens Draft's chooser, ABOVE the gate", () => {
  it("⚠ main.tsx renders AppRoot — the tree driven below is the one that ships", () => {
    const main = read("../main.tsx");
    expect(main, "main.tsx no longer renders <AppRoot />").toMatch(/<AppRoot\s*\/>/);
    expect(main, "main.tsx mounts the gate itself again, beside AppRoot").not.toContain("<LicenseGate");
  });

  it("⛔ a chooser opens, outside the gate, on a layer above it", async () => {
    await gateSaveACopy();
    const dlg = chooser();
    expect(
      dlg,
      "'Save a copy…' on the first-run gate opened NOTHING. A chooser mounted inside App is not mounted " +
        "until the agreement is accepted, so `requestFilePaths` finds no listener and answers null — which " +
        "`saveTextAs` reads as the drafter cancelling.",
    ).not.toBeNull();
    expect(document.activeElement?.classList.contains("filedlg-nameinput"), "the chooser did not take focus").toBe(true);
    const backdrop = dlg!.closest(".filedlg-backdrop");
    expect(backdrop, "the chooser is not in its own backdrop").not.toBeNull();
    expect(gateFrame()!.contains(backdrop), "the chooser is INSIDE the gate's overlay").toBe(false);
    const over = zOf(TOKENS, ".filedlg-backdrop");
    const gate = zOf(GATE_CSS, ".lic-overlay");
    expect(
      over,
      `.filedlg-backdrop is ${over} and the gate's .lic-overlay is ${gate}: the chooser opens BEHIND the ` +
        "opaque gate, invisible while its name field takes the keystrokes.",
    ).toBeGreaterThan(gate);
  });

  it("⛔ Tab and Shift+Tab stay in the chooser, not pulled back into the gate", async () => {
    await gateSaveACopy();
    const dlg = chooser();
    expect(dlg, "no chooser opened").not.toBeNull();
    const stops = stopsOf(dlg!);
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    expect(first).not.toBe(last);
    last.focus();
    expect(key("Tab"), "Tab on the chooser's last stop was not wrapped").toBe(true);
    expect(document.activeElement, "Tab on the last stop left the chooser").toBe(first);
    expect(key("Tab", true)).toBe(true);
    expect(document.activeElement, "Shift+Tab on the first stop left the chooser").toBe(last);
    first.focus();
    expect(key("Tab"), "a trap took a Tab that was the browser's to move").toBe(false);
    expect(dlg!.contains(document.activeElement)).toBe(true);
    expect(gateFrame(), "the gate closed").not.toBeNull();
  });

  it("⛔ Escape closes ONLY the chooser: the gate stays up, focus back on 'Save a copy…', nothing written", async () => {
    const { save } = await gateSaveACopy();
    expect(chooser(), "no chooser opened").not.toBeNull();
    key("Escape");
    await flush();
    expect(chooser(), "Escape did not close the chooser").toBeNull();
    expect(gateFrame(), "Escape took the licence gate down with the chooser").not.toBeNull();
    expect(document.activeElement, "focus did not come back to 'Save a copy…'").toBe(save);
    expect(written, "a cancelled Save wrote something").toEqual([]);
  });

  it("⛔ choosing a path writes the agreement there, and the gate stays up", async () => {
    await gateSaveACopy();
    const dlg = chooser();
    expect(dlg, "no chooser opened").not.toBeNull();
    const accept = Array.from(dlg!.querySelectorAll<HTMLButtonElement>(".filedlg-foot button")).find(
      (b) => b.textContent === t("chooser.save"),
    );
    expect(accept, "no Save button in the chooser").toBeDefined();
    act(() => accept!.click());
    await flush();
    expect(chooser(), "the chooser did not close on Save").toBeNull();
    // ⚠ The FOLDER is whatever the chooser opened in, and that is module memory (`recalledDir`):
    // `HOME` when this runs alone, the Help scene's `/work` after it. The NAME and the TEXT are the gate's.
    const leaf = `${draftHost.eula.id}.md`;
    expect(written).toEqual([
      ["write_text_file", { path: expect.stringMatching(new RegExp(`^/[^\\s]*/${leaf.replace(/\./g, "\\.")}$`)), contents: draftHost.eula.markdown }],
    ]);
    expect(gateFrame(), "saving a copy got past the gate").not.toBeNull();
  });
});
