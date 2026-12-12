import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";

/**
 * ⛔ **Every `aria-modal` surface in `src/` keeps the keyboard in** (2026-10-07).
 *
 * `useModalFocus` (`ui/common/modalFocus.ts`) is a hook a modal has to CALL, on the element that
 * carries `aria-modal="true"`. A new modal that forgets is the state every one of Draft's modals
 * was in until today — `role="dialog"`, a backdrop that looks blocking, and Tab walking straight out
 * behind it — so this sweeps the source rather than trusting a list.
 *
 * The vendored licence dialogs keep their OWN trap (`licensing/ui/focusTrap.ts`, `useFocusTrap`),
 * which is accepted under the same rule.
 *
 * ⚠ Comments are stripped before scanning: prose that SAYS `aria-modal="true"` is not a modal.
 */

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir) as string[]) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

/** Block comments (incl. JSX `{/* … *\/}`) and whole-line `//` comments, replaced by spaces. */
export function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => m.replace(/./g, " "));
}

/** The JSX opening tag around `at`: from its `<` to the `>` that closes it, braces respected. */
export function openingTag(src: string, at: number): string {
  const start = src.lastIndexOf("<", at);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

export interface ModalSite {
  file: string;
  /** The ref named on the aria-modal element, or null. */
  ref: string | null;
  /** The refs this file hands to a focus-trap hook. */
  trapped: string[];
}

export function modalSites(file: string, raw: string): ModalSite[] {
  const src = stripComments(raw);
  const trapped = [...src.matchAll(/\buse(?:ModalFocus|FocusTrap)\(\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1] as string);
  const sites: ModalSite[] = [];
  for (const m of src.matchAll(/aria-modal="true"/g)) {
    const tag = openingTag(src, m.index ?? 0);
    const ref = /\bref=\{([A-Za-z_$][\w$]*)\}/.exec(tag)?.[1] ?? null;
    sites.push({ file, ref, trapped });
  }
  return sites;
}

const ALL = sources("src").flatMap((f) => modalSites(f.replace(/^src\//, ""), readFileSync(f, "utf8") as string));

describe("⛔ every aria-modal surface traps focus", () => {
  it("⚠ the sweep is reading something — and the modals it must see are in it", () => {
    const files = new Set(ALL.map((s) => s.file));
    for (const f of [
      "ui/common/FileChooser.tsx",
      "ui/PlotPreview.tsx",
      "ui/SettingsPanel.tsx",
      "ui/ModelPlotDialog.tsx",
      "ui/NewFileDialog.tsx",
      "ui/UnsavedCloseDialog.tsx",
      "ui/RecoveryDialog.tsx",
      "updater/ui/UpdatePanel.tsx",
      "licensing/ui/HelpDialogs.tsx",
      "licensing/ui/LicenseGate.tsx",
    ]) {
      expect(files.has(f), `${f} carries no aria-modal="true" — it has dropped out of this sweep unseen`).toBe(true);
    }
  });

  it("⛔ each one puts a ref on the aria-modal element and hands THAT ref to the trap", () => {
    const missing = ALL.filter((s) => !s.ref || !s.trapped.includes(s.ref)).map(
      (s) => `${s.file}: ref=${s.ref ?? "(none)"} trapped=[${s.trapped.join(", ")}]`,
    );
    expect(
      missing,
      "a modal whose aria-modal element is not the one given to useModalFocus — Tab walks out of it. " +
        "Call useModalFocus(ref, { open }) above any early return and put ref={ref} on that element.",
    ).toEqual([]);
  });
});

describe("⛔ the Help dialogs give the keyboard back to the command line", () => {
  /**
   * The vendored HelpDialog returns focus to its opener — and its opener is a Help MENU ROW, gone
   * with its menu by the time the dialog closes. Without `returnFocus` focus lands on `<body>`, where
   * Enter does nothing until a prompt arrives. Draft's answer is the command line (`inputRef`).
   */
  it("⛔ App hands <HelpDialog> a returnFocus that names the command line's input", () => {
    const app = stripComments(readFileSync("src/ui/App.tsx", "utf8") as string);
    const at = app.search(/<HelpDialog\s/);
    expect(at, "App no longer renders <HelpDialog>").toBeGreaterThan(-1);
    expect(openingTag(app, at + 1)).toMatch(/\breturnFocus=\{\(\)\s*=>\s*inputRef\.current\}/);
  });
});

describe("the sweep's own instruments", () => {
  it("⚠ a modal with no trap is FOUND, and one whose ref is on the wrong element", () => {
    const bare = `export function X() { return <div role="dialog" aria-modal="true">x</div>; }`;
    expect(modalSites("x", bare)).toEqual([{ file: "x", ref: null, trapped: [] }]);
    const wrong = `useModalFocus(a);\n<div ref={a}><div ref={b} aria-modal="true" onClick={(e) => e.stopPropagation()}>`;
    expect(modalSites("x", wrong)[0]).toMatchObject({ ref: "b", trapped: ["a"] });
  });
  it("⚠ prose that SAYS aria-modal is not a modal", () => {
    const prose = `/** it has aria-modal="true" now */\n// aria-modal="true"\n{/* aria-modal="true" */}`;
    expect(modalSites("x", prose)).toEqual([]);
  });
  it("⚠ the opening tag survives an arrow function's `>` among its attributes", () => {
    const src = `<div onClick={(e) => e.stopPropagation()} aria-modal="true" ref={r}>`;
    expect(openingTag(src, src.indexOf("aria-modal"))).toBe(src);
  });
});
