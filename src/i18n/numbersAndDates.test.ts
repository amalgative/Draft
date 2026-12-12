import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { formatDateOnly, formatDateTime, resetLanguageSource, setLanguageSource } from "./t";
import { formatLength } from "../engine/units/units";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **A DECIMAL COMMA WOULD MAKE THE APP UNABLE TO READ ITS OWN OUTPUT.**
 *
 * A CAD command line uses the comma as the COORDINATE SEPARATOR — `coords.ts`
 * does `body.split(",")`, so `2,3` is the point x=2, y=3. Locale number
 * formatting writes one-and-a-half as `1,5` in French, German, Spanish and most
 * of Europe.
 *
 * So a localised length IS a point. §8.1 promises every `<default>` a prompt
 * offers can be retyped verbatim, and that breaks the moment a decimal comma
 * appears.
 *
 * ⚠ `formatLength`'s `toFixed` is always `.` regardless of locale. **That is
 * correct and must stay** — it is not an oversight waiting to be modernised into
 * `toLocaleString`. This file is the reason written down, because the change
 * looks like an improvement.
 */
describe("⚠⚠ drawing numbers never localise", () => {
  const units = { lengthType: "decimal", decimalPlaces: 2 } as never;

  it("formats with a POINT in every language", () => {
    for (const tag of ["en-US", "en-GB", "fr-FR"] as const) {
      setLanguageSource(() => tag);
      expect(formatLength(1.5, units), tag).toBe("1.50");
    }
  });

  it("⚠ and the result round-trips through the coordinate parser", async () => {
    // The actual promise: what the app prints, a drafter can retype.
    // ⚠ `parseInput`, not `parsePoint` — the latter does not exist. A guessed
    // API name fails as a TypeError and reads like a bug in the code under test.
    const { parseInput } = await import("../commands/coords");
    setLanguageSource(() => "fr-FR");
    const x = formatLength(1.5, units);
    const y = formatLength(2.5, units);
    const parsed = parseInput(`${x},${y}`);
    expect(parsed.kind, `"${x},${y}" must parse as a coordinate`).toBe("absolute");

    /**
     * ⚠⚠ **And the same numbers with a DECIMAL COMMA do not survive** — which is
     * what a localised `formatLength` would emit in French, German or Spanish.
     * `1,50,2,50` is four comma-separated fields, not two numbers.
     *
     * This is the assertion that makes the rule worth having: it shows the harm
     * rather than only pinning today's behaviour.
     */
    const localised = parseInput("1,50,2,50");
    expect(
      localised.kind === "absolute" && "x" in localised ? localised.x : null,
      "a decimal comma must NOT silently read as a coordinate of 1",
    ).not.toBe(1.5);
  });

  it("⚠⚠ no locale NUMBER formatting anywhere in the units or coordinate paths", () => {
    // Anchored on the CALL. A `toLocaleString` on a number in these files is the
    // defect; comments are stripped so prose describing it does not trip this.
    for (const rel of ["../engine/units/units.ts", "../commands/coords.ts", "../commands/format.ts"]) {
      const raw = readFileSync(new URL(rel, import.meta.url), "utf8") as string;
      const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(src, `${rel} localises a number`).not.toMatch(/toLocaleString|Intl\.NumberFormat/);
    }
  });
});

describe("dates follow the APP language, not the machine", () => {
  it("⚠ differs between en-US and en-GB, which is the whole point", () => {
    const ms = Date.UTC(2026, 7, 20, 12, 0, 0);
    setLanguageSource(() => "en-US");
    const us = formatDateOnly(ms, { year: "numeric", month: "numeric", day: "numeric" });
    setLanguageSource(() => "en-GB");
    const gb = formatDateOnly(ms, { year: "numeric", month: "numeric", day: "numeric" });
    expect(us).not.toBe(gb);
  });

  it("renders French month names when the app is French", () => {
    setLanguageSource(() => "fr-FR");
    expect(formatDateOnly(Date.UTC(2026, 7, 20), { month: "long" }).toLowerCase()).toContain("ao");
  });

  it("⚠ formatDateTime uses the app language too", () => {
    setLanguageSource(() => "fr-FR");
    expect(formatDateTime(Date.UTC(2026, 7, 20), { month: "long" }).toLowerCase()).toContain("ao");
  });
});

describe("⚠ no Draft-owned file passes `undefined` or a hardcoded locale", () => {
  it("sweeps src/, allowing only the seam and two documented exceptions", () => {
    /**
     * ⚠ `undefined` means the SYSTEM locale, which is not the language the
     * drafter chose here — an app set to French on an American machine would
     * render French text around American dates and look like nothing was wrong.
     *
     * Allowed:
     *  - `i18n/t.ts` itself, which IS the seam
     *  - `plotStampClock.ts`'s `sv-SE`, deliberate and documented: an
     *    unambiguous ISO-like PLOT STAMP, so 08-09 cannot be read two ways. It
     *    was `PlotPreview.tsx`'s until PUBLISH needed the same reading
     *    (2026-10-06) and it became the one producer for both.
     *  - `licensing/`, which is VENDORED — its `en-GB` is a real finding, but the
     *    fix belongs upstream in amalgative-support/licence, not here
     */
    const walk = (dir: URL): [string, string][] =>
      (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[])
        .flatMap((e) =>
          e.isDirectory()
            ? e.name === "node_modules"
              ? []
              : walk(new URL(`${e.name}/`, dir))
            : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
              ? ([[e.name, readFileSync(new URL(e.name, dir), "utf8") as string]] as [string, string][])
              : [],
        );
    const ALLOWED = ["t.ts", "plotStampClock.ts", "LicenseGate.tsx", "acceptance.ts"];
    const offenders = walk(new URL("../", import.meta.url))
      .filter(([name]) => !ALLOWED.includes(name))
      .filter(([, src]) => /toLocale(Date|Time)?String\(\s*(undefined|"[a-z]{2}-[A-Z]{2}")/.test(src))
      .map(([name]) => name);
    expect(offenders, "these format a date against the machine, not the app").toEqual([]);
  });
});
