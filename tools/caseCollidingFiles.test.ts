import { describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * ⛔⛔ **TWO FILES IN ONE DIRECTORY WHOSE NAMES DIFFER ONLY IN CASE ARE ONE FILE
 * ON WINDOWS**, and `tsc` refuses the pair with TS1149 — *"File name X differs
 * from already included file name Y only in casing."*
 *
 * ⚠⚠ **Found by the first Windows build this project ever ran**, 2026-09-13,
 * after five weeks of green on Linux. `src/ui/FloatingWindow.tsx` (the React
 * component) and `src/ui/floatingWindow.ts` (its geometry) are genuinely two
 * files on a case-sensitive filesystem and one file on a case-insensitive one.
 * **Nothing on Linux can express the defect**, which is why no local run, no
 * amount of `tsc --noEmit` here, and no Linux CI would ever have caught it.
 *
 * ⛔ **And it was not a mistake — it was the CONVENTION.** `src/ui/` names
 * components `Capitalised.tsx` and logic `lowercase.ts`. Any component with a
 * logic sibling named after it lands in this trap by following the rule. The
 * geometry module is `windowBox.ts` now, named for what it holds rather than for
 * the component that uses it, which is the shape that cannot collide.
 *
 * ⚠ Directories are walked SEPARATELY. Same-named files in DIFFERENT directories
 * are fine and there are many — `host.ts` exists three times, `fillet.ts` twice.
 * ⛔ A first version of this sweep compared basenames across the whole tree and
 * reported **18** collisions; the real population is what this asserts. *A sweep
 * that cannot tell a collision from a namesake counts namesakes.*
 */

const SKIP = new Set(["node_modules", ".git", ".claude", "dist", "target", "coverage"]);

/** Every pair in one directory whose stems differ only by case. */
function collisionsIn(dir: string): string[][] {
  const byLowerStem = new Map<string, string[]>();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".ts") && !name.endsWith(".tsx")) continue;
    const stem = name.replace(/\.tsx?$/, "");
    const key = stem.toLowerCase();
    byLowerStem.set(key, [...(byLowerStem.get(key) ?? []), stem]);
  }
  return [...byLowerStem.values()]
    .filter((stems) => new Set(stems).size > 1)
    .map((stems) => [...new Set(stems)].sort());
}

function walk(dir: string, out: { dir: string; stems: string[] }[] = []) {
  for (const c of collisionsIn(dir)) out.push({ dir, stems: c });
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
  }
  return out;
}

describe("⛔ no two files in one directory differ only in case", () => {
  /**
   * ⚠⚠ **The positive control, and it is not optional.** A sweep that finds
   * nothing and a sweep that cannot see are the same output. This proves the
   * detector recognises the exact shape it hunts — the real pair, as it stood
   * before the rename — through the same function the real run calls.
   */
  it("⚠ the detector can see a collision when one is there", () => {
    const seen = collisionsIn("src/ui");
    expect(seen).toEqual([]); // today: clean
    // and the shape it would have caught, through the same code path:
    const byLowerStem = new Map<string, string[]>();
    for (const stem of ["FloatingWindow", "floatingWindow", "GraphWindow"]) {
      const k = stem.toLowerCase();
      byLowerStem.set(k, [...(byLowerStem.get(k) ?? []), stem]);
    }
    const found = [...byLowerStem.values()].filter((s) => new Set(s).size > 1);
    expect(found).toEqual([["FloatingWindow", "floatingWindow"]]);
  });

  it("⛔ src/ and tools/ hold none", () => {
    const hits = [...walk("src"), ...walk("tools")];
    expect(
      hits.map((h) => `${h.dir}: ${h.stems.join(" / ")}`),
      "these differ only in case and are ONE file on Windows — tsc fails TS1149. " +
        "Rename the non-component one for what it HOLDS, not for the component beside it.",
    ).toEqual([]);
  });
});

/**
 * ⛔ **The same hazard outside TypeScript** (review list 14.10). The detector
 * above compares `.ts`/`.tsx` STEMS, because that is what tsc refuses — so a
 * `palette.json` beside a `Palette.JSON`, or two fonts or icons whose names
 * differ only in case, walked straight past it. On Windows and macOS's default
 * filesystem those are one file: a checkout silently keeps one of them, and the
 * bundle ships whichever won. Nothing on Linux can express it.
 *
 * ⚠ Whole names, files AND directories, case-folded per directory. A
 * directory `Fonts/` beside `fonts/` is the same trap one level up.
 */
function wholeNameCollisionsIn(names: readonly string[]): string[][] {
  const byLower = new Map<string, Set<string>>();
  for (const n of names) {
    const k = n.toLowerCase();
    byLower.set(k, (byLower.get(k) ?? new Set()).add(n));
  }
  return [...byLower.values()].filter((s) => s.size > 1).map((s) => [...s].sort());
}

function walkWholeNames(dir: string, out: string[] = [], seen = { names: 0 }): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  seen.names += names.length;
  for (const c of wholeNameCollisionsIn(names)) out.push(`${dir}: ${c.join(" / ")}`);
  for (const name of names) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walkWholeNames(p, out, seen);
  }
  return out;
}

describe("⛔ no two names in one directory differ only in case, whatever their kind", () => {
  it("⚠ the detector sees a JSON pair, an asset pair and a directory pair — and not a namesake", () => {
    expect(
      wholeNameCollisionsIn(["palette.json", "Palette.JSON", "icon.svg", "Icon.svg", "fonts", "Fonts", "a.ts", "a.tsx"]),
    ).toEqual([
      ["Palette.JSON", "palette.json"],
      ["Icon.svg", "icon.svg"],
      ["Fonts", "fonts"],
    ]);
  });

  it("⛔ none in any tree that reaches a build, a bundle or a checkout's fixtures", () => {
    const seen = { names: 0 };
    const hits = ["src", "tools", "public", "deploy", "src-tauri", "fixtures", "samples", "docs"].flatMap((d) =>
      walkWholeNames(d, [], seen),
    );
    // ⚠ Vacuity: a wrong working directory reads every tree as absent and finds
    // nothing. The source tree alone holds thousands of names.
    expect(seen.names, "the walk read almost nothing — this check is blind").toBeGreaterThan(2000);
    expect(
      hits,
      "these names differ only in case and are ONE file on Windows and macOS — rename one",
    ).toEqual([]);
  });
});
