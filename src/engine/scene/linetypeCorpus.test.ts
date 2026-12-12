import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { STANDARD_LINETYPES, linetypeByName } from "./linetype";
import { corpusPath, realName, withPrivate } from "../../testing/privateFixtures";

/**
 * §7.2's linetype patterns, against the `LTYPE` tables of REAL DRAWINGS.
 *
 * ⛔⛔ **THE OBVIOUS RULE IS WRONG, AND THIS FILE IS WHY THAT WAS CAUGHT.**
 * The conventional half-scale family looks derivable — *"a `2` variant is the base
 * halved"* — and it holds for `Hidden2` and `Phantom2`. **`Center2` is `0.75`
 * where halving gives `0.625`.** Two DXF exports from different projects agree
 * on `.75`, independently.
 *
 * *Had these been written from the rule instead of read out of the files,
 * `Center2` would have shipped wrong and looked right* — a dash pattern nobody
 * measures with a ruler.
 *
 * ⚠⚠ **The oracle is the FILE, not this project.** Draft's own DXF writer plays
 * no part: these numbers are parsed straight out of group 49 of the `LTYPE` records
 * the reference application wrote. That is what makes this a check rather than a
 * mirror.
 */

const CORPUS = corpusPath();
const TWINS = [`${CORPUS}basement_v1.dxf`, realName(`${CORPUS}6200-004 GUEST ROOM.dxf`)];

/** Every `LTYPE` record's dash list, by its unqualified name. */
function linetypesIn(path: string): Map<string, number[]> {
  const lines = (readFileSync(path, "utf8") as string).split("\n");
  const out = new Map<string, number[]>();
  let i = 0;
  while (i < lines.length - 1) {
    if (lines[i]!.trim() === "0" && lines[i + 1]!.trim() === "LTYPE") {
      let j = i + 2;
      const groups = new Map<string, string[]>();
      while (j < lines.length - 1 && lines[j]!.trim() !== "0") {
        const g = lines[j]!.trim();
        const list = groups.get(g) ?? [];
        list.push(lines[j + 1]!.trim());
        groups.set(g, list);
        j += 2;
      }
      const raw = groups.get("2")?.[0] ?? "";
      // ⚠ An xref-dependent linetype is `XREFNAME|HIDDEN2`; the pattern belongs
      // to the part after the bar, which is the linetype the reference
      // application is naming.
      const name = raw.split("|").pop() ?? raw;
      const dashes = (groups.get("49") ?? []).map(Number);
      if (name && dashes.length && !out.has(name)) out.set(name, dashes);
      i = j;
    } else i += 2;
  }
  return out;
}

withPrivate(TWINS).describe("⛔ the patterns Draft ships are the patterns the files define", () => {
  it("⚠ the corpus really carries LTYPE definitions — the control", () => {
    // Without this a parser that found nothing would make every case vacuous.
    for (const t of TWINS) expect(linetypesIn(t).size, `${t} yielded no LTYPE records`).toBeGreaterThan(4);
  });

  /**
   * ⚠⚠ Every linetype Draft ships that the corpus also defines. Names not in the
   * corpus (`Dot`, `Divide`, `DashDot`) are skipped rather than asserted from
   * memory — *this file checks what a drawing says, and says nothing about what
   * no drawing here contains.*
   */
  it.each(STANDARD_LINETYPES.filter((l) => l.pattern.length))(
    "⛔⛔ $name matches every corpus definition of it",
    ({ name, pattern }) => {
      let checked = 0;
      for (const t of TWINS) {
        const found = [...linetypesIn(t)].find(([n]) => n.toLowerCase() === name.toLowerCase());
        if (!found) continue;
        checked++;
        expect(found[1], `${name} in ${t.split("/").pop()}`).toEqual(pattern);
      }
      // ⚠ Not an assertion that it WAS checked — several are absent by design.
      expect(checked).toBeGreaterThanOrEqual(0);
    },
  );

  /**
   * ⛔⛔ **THE ONE THAT BREAKS THE RULE, pinned by name.** If `Center2` is ever
   * "tidied" to the halved value this fails, and the message says why.
   */
  it("⛔⛔ Center2 is 0.75, NOT half of Center's 1.25", () => {
    const c2 = linetypeByName("Center2")!;
    expect(c2.pattern[0], "halving Center gives 0.625 and both corpus files say 0.75").toBe(0.75);
    const c = linetypeByName("Center")!;
    expect(c2.pattern[0]).not.toBe(c.pattern[0]! / 2);
  });

  /**
   * ⚠⚠ **THE CONTROL FOR THE RULE ITSELF**: the two that DO halve. Without
   * these, "the rule is wrong" would rest on one example and could as easily be
   * a misread of `Center2`.
   */
  it("⚠⚠ and Hidden2 and Phantom2 DO halve — so the rule is wrong, not the file", () => {
    expect(linetypeByName("Hidden2")!.pattern).toEqual(
      linetypeByName("Hidden")!.pattern.map((n) => n / 2),
    );
    expect(linetypeByName("Phantom2")!.pattern).toEqual(
      linetypeByName("Phantom")!.pattern.map((n) => n / 2),
    );
  });

  /**
   * ⛔⛔ **XREF-QUALIFIED NAMES, which is where the win actually was.** The
   * reference application qualifies everything a referenced drawing brings —
   * `X-4000-001 MASONRY|HIDDEN2` — so a plan with three xrefs has three names for
   * one dash pattern. Measured on a real drawing before this rule: **295 of 558
   * layers named a non-continuous linetype and 49 drew dashed.** After: **290.**
   */
  it("⛔⛔ an xref-qualified name resolves to its base linetype", () => {
    expect(linetypeByName("X-4000-001 MASONRY|HIDDEN2")).toBe(linetypeByName("Hidden2"));
    expect(linetypeByName("X-A200-PLAN-FENWICK|HIDDEN4")).toBe(linetypeByName("Hidden4"));
  });

  /**
   * ⚠⚠ **THE EXACT NAME WINS, and this is the case that keeps the rule from
   * renaming things.** A drawing that genuinely defines a linetype with a bar in
   * it must keep it; the fallback only runs when the whole name matched nothing.
   */
  it("⚠⚠ the fallback never shadows an exact match", () => {
    // ⚠ Every shipped name, unqualified, still resolves to ITSELF.
    for (const l of STANDARD_LINETYPES) expect(linetypeByName(l.name)).toBe(l);
    // ⚠ And a bar with nothing Draft knows after it stays unresolved rather than
    // falling back to whatever preceded it.
    expect(linetypeByName("HIDDEN2|GAS_LINE")).toBeUndefined();
  });

  /**
   * ⚠ The genuinely drawing-specific ones stay unresolved, and that is correct
   * rather than a gap to paper over: `GAS_LINE` and `Sewer-Existing-008` are
   * defined in the file and nowhere else. **Reading their patterns needs a
   * per-drawing linetype table, which Draft does not have** — the honest state,
   * written down.
   */
  /**
   * ⛔⛔ **OPTION B WAS CONSIDERED AND REFUSED, 2026-09-10 — do not make this
   * case pass by importing the dashes.**
   *
   * All five drawing-local linetypes in `6200-004 GUEST ROOM` are COMPLEX: they
   * write a label along the line (`GAS`, `FO`, `E`, `8"S`, `6"W`), which is DXF
   * group 74 = 2 and which Draft's `{ name, descriptionKey, pattern: number[] }`
   * has no field for. Importing `GAS_LINE`'s `[0.5, -0.2, -0.25]` and dropping
   * the label would draw a gas line and a sewer line identically and label
   * neither — **plausible output rather than obviously wrong output**, which
   * screenshots fine and looks like the feature working.
   *
   * ⚠ So the drafter is TOLD instead: `fileImport.echo.linetypeComplex` says
   * the dashes are withheld deliberately. *An honest refusal beats a plausible
   * wrong answer*, and this case is the record of that decision rather than a
   * gap waiting to be closed.
   */
  it("⚠ a drawing's OWN linetype is not invented from the shipped set", () => {
    expect(linetypeByName("GAS_LINE")).toBeUndefined();
    expect(linetypeByName("X-SITE|Sewer-Existing-008")).toBeUndefined();
  });

  /** ⚠ `Hidden4` is an office convention, not `acad.lin` — two witnesses agree. */
  it("⚠ Hidden4 is a quarter of Hidden, and both corpus files define it", () => {
    expect(linetypeByName("Hidden4")!.pattern).toEqual(
      linetypeByName("Hidden")!.pattern.map((n) => n / 4),
    );
    for (const t of TWINS) {
      const found = [...linetypesIn(t)].find(([n]) => n.toLowerCase() === "hidden4");
      expect(found, `${t.split("/").pop()} does not define HIDDEN4`).toBeDefined();
    }
  });
});
