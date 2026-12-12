import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * ⛔⛔ **A DESIGNED FALLBACK THAT SOMETHING UPSTREAM MAKES UNREACHABLE.**
 *
 * `.propbar .uisel-label` has carried `text-overflow: ellipsis` since the
 * properties bar was written. It had **never once engaged**, because
 * `.propbar-sel` pinned `min-width: 84px` on the button that contains it — and
 * a flex item cannot shrink below its own `min-width`. The truncation was
 * designed, styled, and then made impossible by a rule elsewhere in the same
 * file. §11.6b took the bar from 7 controls to 15, it stopped fitting a 1280px
 * laptop, and the fallback that should have absorbed that was inert.
 *
 * ⚠⚠ **THIS CLASS IS NOT FINDABLE FROM CSS ALONE, and the sweep that tried
 * returned a clean result that meant nothing.** The ellipsis is declared on a
 * DESCENDANT (`.uisel-label`); the pin sits on an ANCESTOR (`.propbar-sel`).
 * The two selectors **share no class** — measured, the intersection is empty —
 * so any rule-against-rule comparison is structurally blind to it. The
 * containment has to come from the CALL SITES, which is where this gets it.
 *
 * ⛔⛔ **IN `tools/`, NOT `src/`, AND THAT IS THE SECOND DEFECT THIS FILE HAD.**
 * The first version used `node:fs` and failed `tsc --noEmit` while passing
 * `vitest run`. I "fixed" that with `import.meta.glob(… query: "?raw")` — and
 * **Vite returns an EMPTY STRING for a `.css` file through that path.** So the
 * detector read nothing, `pins()` returned `[]` for every class, the main
 * assertion reported zero offenders, and it shipped that way in `461d5c87`.
 * ⚠ The positive control did not catch it: its first assertion runs against a
 * LITERAL css string, so it went on proving the matcher recognised the shape
 * while the detector was reading an empty file. **Two assertions, one blind
 * spot, and the green looked identical.** `tools/` has node types, which is
 * where `patternSpecCount.test.ts` went for the same reason.
 */

const read = (p: string) => readFileSync(p, "utf8");

/** Every class handed to a `<Select>`; each wraps a `.uisel-label`. */
function selectClasses(dir = "src"): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!p.endsWith(".tsx") || p.includes(".test.")) continue;
      const src = read(p);
      if (!src.includes("<Select")) continue;
      for (const m of src.matchAll(/<Select\b[^>]*?className=\{?["`]([^"`]+)["`]/gs))
        for (const c of m[1].split(/\s+/).filter(Boolean))
          found.set(c, [...new Set([...(found.get(c) ?? []), p])]);
    }
  };
  walk(dir);
  return found;
}

/** Rules naming `c` that pin a width the label cannot shrink below. */
function pins(css: string, c: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().split("\n").pop()!.trim();
    // ⛔ `(?![\w-])`, NOT `\b`. A CSS class ends where a non-word, non-HYPHEN
    //   character begins, and `-` is a non-word character — so `\.filedlg\b`
    //   matches inside `.filedlg-nameinput`. Measured: the ancestor sweep this
    //   grew out of reported 8 hits with `\b` and 2 without, and six of the
    //   eight were one class matching a longer sibling's rule.
    if (!new RegExp(`\\.${c}(?![\\w-])`).test(sel)) continue;
    const mw = /(?<![-a-z])min-width\s*:\s*([^;]+);/.exec(m[2]);
    if (mw && !["0", "0px", "auto"].includes(mw[1].trim()) && !m[2].includes("min-width: 0"))
      out.push(`${sel} { min-width: ${mw[1].trim()} }`);
  }
  return out;
}

/**
 * ⚠ Known and ACCEPTED, each with why. A class belongs here only when its
 * container cannot squeeze it — not merely when nobody has looked.
 */
const ALLOWED: Record<string, string> = {
  "filedlg-format":
    "a dialog row that sizes to its own content and competes with nothing for width",
  "status-sel":
    "the status bar's scale control, flagged 2026-09-11 and deliberately NOT fixed blind: " +
    "the properties-bar fix is itself still unverified in a window, and a second unmeasured " +
    "layout change would compound one guess with another",
};

describe("⛔ a Select that pins a width cannot use the ellipsis it was given", () => {
  const css = read("src/theme/tokens.css");

  it("⛔ every <Select> class either shrinks, or is listed with a reason", () => {
    const offenders: string[] = [];
    for (const [c, files] of selectClasses()) {
      const p = pins(css, c);
      if (p.length && !(c in ALLOWED))
        offenders.push(`.${c} — ${p.join("; ")} — used by ${files.join(", ")}`);
    }
    expect(
      offenders,
      "these controls pin a width their label cannot shrink below, so " +
        "`.uisel-label`'s text-overflow: ellipsis can never engage on them. The row " +
        "OVERFLOWS instead of truncating — which is how the properties bar stopped " +
        "fitting a 1280px laptop. Give the rule `min-width: 0` with a flex-basis, or " +
        "add it to ALLOWED with the reason its container cannot squeeze it",
    ).toEqual([]);
  });

  /**
   * ⛔ **THE POSITIVE CONTROL — and it must exercise the REAL file**, not only a
   * literal. The literal-only version passed while the detector read nothing.
   */
  it("⛔ pinned: the detector recognises the original defect, in the real file", () => {
    expect(
      pins(".propbar-sel { min-width: calc(84px * var(--ui-scale)); }", "propbar-sel"),
      "the detector no longer recognises the shape of the defect it exists for",
    ).not.toEqual([]);
    expect(
      pins(css, "propbar-sel"),
      "`.propbar-sel` has regained a hard min-width — the ellipsis is inert again " +
        "and the bar will overflow rather than truncate",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **THE ASSERTION THAT CAUGHT THE EMPTY READ, and it is the one to copy.**
   * An allowlist that has stopped matching is decoration: the entry reads like a
   * considered decision while guarding nothing, and the class it covers can
   * regress silently underneath it. Here every entry stopped matching at once —
   * which is not a stale allowlist, it is **an instrument reading nothing**, and
   * the main assertion reported zero offenders either way.
   */
  it("⛔ every ALLOWED entry still names something the detector flags", () => {
    const stale = Object.keys(ALLOWED).filter((c) => pins(css, c).length === 0);
    expect(
      stale,
      "these exemptions match no rule. If ALL of them are listed, suspect the " +
        "detector is reading an empty file before suspecting the allowlist",
    ).toEqual([]);
  });

  /** ⚠ Vacuity: a scan that found no call sites would pass everything. */
  it("⚠ actually found the call sites, and the stylesheet", () => {
    expect(selectClasses().size).toBeGreaterThanOrEqual(4);
    expect(css.length, "tokens.css read as empty — the detector is blind").toBeGreaterThan(10_000);
  });
});
