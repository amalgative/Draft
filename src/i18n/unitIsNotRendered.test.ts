import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **`UnitSettings.baseUnit` IS A STORED TOKEN AND MUST NEVER REACH A
 * SENTENCE.**
 *
 * `units.ts` states the contract in as many words — *"The token is IDENTITY —
 * it is what `UnitSettings` stores and what `BASE_KEYWORDS` parses a typed
 * answer into"* — and it has said so since the six words were written. It even
 * records the drift that made somebody write it down: *the dialog already showed
 * Millimetres while the keyword table said Millimeters.*
 *
 * **And on 2026-08-28 FIFTEEN SITES were rendering the token anyway**, found by
 * opening the plot dialog in French and reading *"36 × 24 inches"* and *"9
 * inches au-delà du bord droit"* in the middle of French sentences.
 *
 * ## ⚠⚠ WHY A DOCUMENTED CONTRACT AND AN EXISTING HELPER WERE NOT ENOUGH
 *
 * `baseUnitName()` — the display half — already existed, and **exactly one file
 * in the repository called it.** The reason is worth more than the fix: it
 * returns *"Inches"* and *"Pouces"*, CAPITALISED, because it was written for the
 * New Drawing dialog's dropdown. Dropped into running text it gives *"36 × 24
 * Inches"*, which is visibly worse than the token. So every author who reached
 * for it put it back and used `baseUnit`, and each one was locally right.
 *
 * > **A display half that does not fit where the string is actually said will be
 * > declined, one author at a time, and the identity token will win.** The fix
 * > was not to nag: it was `unitName()` and `unitAmount()` — a mid-sentence
 * > plural and a number-agreeing quantity — so that the correct call is also the
 * > convenient one.
 *
 * ## What this guard reads
 *
 * A `baseUnit` that flows into a template literal, a `t()` substitution, or a
 * field named `unitName` is being SHOWN. One that is compared, stored, passed to
 * `pointsPerPaperUnit`, or assigned to a field named `unit` is being USED.
 *
 * ⚠ It is a line-level check, like its siblings in this folder, and it is a
 * FLOOR rather than a proof — see the exemptions, each of which is a real case.
 */

/** Where a token would be read by a person rather than compared by the app. */
const RENDERED = [
  // `${…baseUnit}` inside a template literal
  /\$\{[^}]*\bbaseUnit\b[^}]*\}/,
  // the DISPLAY field, handed the token
  /\bunitName:\s*[A-Za-z_.]*\bbaseUnit\b/,
];

/**
 * ⚠⚠⚠ **`unit: units.baseUnit` MEANS TWO OPPOSITE THINGS AND READS THE SAME.**
 *
 * Inside a `PlotPage` literal it is the IDENTITY field — correct, and the whole
 * reason the token exists. Inside a `t()` substitution object it is a word being
 * put in front of a drafter. **The text is identical; only the call it sits in
 * decides**, and that is why this guard cannot be a line-level regex like its
 * three siblings in this folder.
 *
 * So the walk tracks whether a line is inside an open `t(` / `tPlural(` call, by
 * counting parentheses from the one that opened it. ⚠ It is a bracket count, not
 * a parser: a parenthesis inside a string literal on the same line would throw
 * it off. Nothing in this tree does that, and the discrimination cases below say
 * what it was checked against.
 */
const T_CALL = /\bt(?:Plural)?\(/;

/**
 * ⛔ **Lines that name `baseUnit` and can never be showing it**, wherever they
 * sit. Every entry is a case this guard met on its first run against the tree.
 */
const NEVER_SHOWN = [
  // The display helpers THEMSELVES take the token — that is their whole job.
  /\b(unitName|unitAmount|baseUnitName|pointsPerPaperUnit|scaleSystemOf|isBaseUnit)\(/,
  // A type position, a declaration, or a settings write.
  /\b(BaseUnit|baseUnit\??:\s*BaseUnit)\b/,
];

/**
 * ⛔⛔ **Exemptions that hold ONLY OUTSIDE a `t()` call, and getting that wrong
 * was this guard's own first-run bug.**
 *
 * `unit: units.baseUnit,` alone on a line is the IDENTITY field of a `PlotPage`
 * — correct — *unless it is a substitution inside a `t()` call*, where it is the
 * one thing this guard exists to catch. Applied unconditionally, the exemption
 * cancelled the detection and the guard reported the tree clean.
 *
 * ⚠ **An exemption written for one context is not an exemption everywhere.**
 * This one is scoped to where it is true.
 */
const IDENTITY_ONLY = [
  // The IDENTITY field of `PlotPage` / `PaperSize`, and `planSet`'s base.
  /^\s*unit:\s*[A-Za-z_.]*baseUnit,?\s*$/,
  // A hook dependency array, a comparison, and the scale-system predicate.
  /^\s*[A-Za-z_.]*baseUnit,?\s*$/,
];

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

interface Source {
  readonly path: string;
  readonly text: string;
}

const walk = (dir: URL, base = ""): Source[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [
              {
                path: `${base}${e.name}`,
                text: readFileSync(new URL(e.name, dir), "utf8") as string,
              },
            ]
          : [],
  );

const shows = (line: string, inTCall = false): boolean => {
  if (NEVER_SHOWN.some((r) => r.test(line))) return false;
  // ⚠ Inside a `t()` call, a `unit:` entry is a SUBSTITUTION — a word — and the
  // identity-field exemption below must NOT apply to it.
  if (inTCall && /\bunit:\s*[A-Za-z_.]*\bbaseUnit\b/.test(line)) return true;
  return RENDERED.some((r) => r.test(line)) && !IDENTITY_ONLY.some((r) => r.test(line));
};

/** How many parentheses a line leaves open. */
const netParens = (line: string): number =>
  (line.match(/\(/g) ?? []).length - (line.match(/\)/g) ?? []).length;

const offenders = (): string[] => {
  const out: string[] = [];
  for (const file of walk(new URL("../", import.meta.url))) {
    let depth = 0;
    stripComments(file.text)
      .split("\n")
      .forEach((line, i) => {
        const inTCall = depth > 0;
        if (shows(line, inTCall)) out.push(`${file.path}:${i + 1} ${line.trim().slice(0, 90)}`);
        // ⚠ Opened AFTER judging this line, so `t("k", { unit: x })` all on one
        // line is caught by the RENDERED patterns rather than by the depth.
        if (depth > 0) depth += netParens(line);
        else if (T_CALL.test(line)) depth = Math.max(0, netParens(line));
      });
  }
  return out.sort();
};

describe("⚠⚠ the stored unit TOKEN never reaches a drafter", () => {
  /** ⚠ The vacuity half asks the DETECTOR, not the size of a remaining list. */
  it("⚠ it really discriminates", () => {
    expect(walk(new URL("../", import.meta.url)).length, "the walk found nothing").toBeGreaterThan(100);

    // ⚠ Prose it MUST catch. All four are real lines from before 2026-08-28.
    expect(shows("      `${round(page.width)} × ${round(page.height)} ${units.baseUnit}`")).toBe(true);
    expect(shows('      text: t("plot.msg.resized", { name, w, h, unit: units.baseUnit }),', true)).toBe(true);
    // ⚠⚠ THE SAME TEXT, on its own line inside a multi-line `t()` call. This is
    // the shape the depth counter exists for — `PlotPreview.tsx` had two.
    expect(shows("        unit: units.baseUnit,", true), "a substitution").toBe(true);
    expect(shows("        unitName: units.baseUnit,"), "the display field, given the token").toBe(true);

    // ⛔ The IDENTITY field, which is what the token is for. ⚠ SAME TEXT as the
    // substitution above — only the call it sits in tells them apart.
    expect(shows("        unit: units.baseUnit,", false)).toBe(false);
    // ⛔ The display helpers take the token — that is their entire purpose.
    expect(shows("        unitName: unitName(units.baseUnit),")).toBe(false);
    expect(shows("      const u = unitAmount(n, units.baseUnit);")).toBe(false);
    expect(shows("        pointsPerPaperUnit: pointsPerPaperUnit(units.baseUnit),")).toBe(false);
    // ⛔ A hook dependency and a type position.
    expect(shows("    [drawing, layout, units.baseUnit],")).toBe(false);
    expect(shows("  baseUnit: BaseUnit;")).toBe(false);
  });

  it("⚠⚠ and no source line shows it — a NEW one fails here", () => {
    expect(
      offenders(),
      "these put a STORED TOKEN in front of a drafter — `inches` inside a French sentence. " +
        "Use `unitName()` for a unit inside a sentence, or `unitAmount(n, u)` when a count is " +
        "attached to it; `baseUnitName()` is the CAPITALISED dropdown form and belongs in a picker",
    ).toEqual([]);
  });
});
