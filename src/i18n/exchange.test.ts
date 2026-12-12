import { describe, expect, it } from "vitest";
import { CATALOG, type StringKey } from "./catalog";
import { languageDef } from "./locales";
import {
  exportRows,
  parseCsv,
  placeholdersIn,
  toCsv,
  toOverlayBlock,
  validateImport,
} from "./exchange";

/**
 * ⚠⚠ **The round trip is over EVERY REAL STRING, not a sample.**
 *
 * A hand-rolled CSV writer that is right about 182 of 184 strings is the shape
 * that ships: the two it loses are the two with a double quote in them, and
 * nobody on the team reads the language they land in. This catalogue happens to
 * exercise every hazard at once — 12 strings with a comma, 2 with a double
 * quote, 12 with non-ASCII, 20 with a `{placeholder}` — so the honest test is
 * the whole thing, byte for byte.
 *
 * ⚠ It also means the test gets STRONGER as the catalogue grows, which is the
 * opposite of a fixture.
 */
describe("⚠⚠ the exchange file round-trips the whole catalogue", () => {
  it("covers something, and covers the hazards", () => {
    const values = Object.values(CATALOG);
    expect(values.length).toBeGreaterThan(150);
    // ⚠ If any of these ever hits zero the round trip has stopped proving what
    // this file claims it proves, and the claim above becomes a lie.
    expect(values.filter((v) => v.includes(",")).length).toBeGreaterThan(0);
    expect(values.filter((v) => v.includes('"')).length).toBeGreaterThan(0);
    expect(values.filter((v) => /[^\x20-\x7E]/.test(v)).length).toBeGreaterThan(0);
    expect(values.filter((v) => /\{\w+\}/.test(v)).length).toBeGreaterThan(0);
  });

  it("every canonical string survives export → parse byte-identical", () => {
    const parsed = parseCsv(toCsv(exportRows("en-US")));
    const back = new Map(parsed.slice(1).map((r) => [r[0], r[1]]));
    const lost = (Object.keys(CATALOG) as StringKey[]).filter((k) => back.get(k) !== CATALOG[k]);
    expect(lost, "these strings did not survive the CSV").toEqual([]);
  });

  it("every FRENCH translation survives too — accents, ligatures and all", () => {
    const fr = languageDef("fr-FR").overlay as Record<string, string>;
    const parsed = parseCsv(toCsv(exportRows("fr-FR")));
    const back = new Map(parsed.slice(1).map((r) => [r[0], r[2]]));
    const lost = Object.keys(fr).filter((k) => back.get(k) !== fr[k]);
    expect(lost, "these translations did not survive the CSV").toEqual([]);
    // The specific one worth naming: a ligature outside Latin-1.
    expect(back.get("snap.node.label")).toBe("Nœud");
  });

  it("⚠ a BOM is written, because a spreadsheet program reads UTF-8 as Latin-1 without one", () => {
    expect(toCsv(exportRows("fr-FR")).startsWith("﻿")).toBe(true);
    // …and a file that has been through a spreadsheet program and back still parses.
    const withBom = toCsv(exportRows("fr-FR"));
    expect(parseCsv(withBom)[0][0]).toBe("key");
  });

  it("⚠ quoting survives a value that is nothing but quotes and commas", () => {
    const rows = [{ key: "x", english: 'a,"b",c', translation: '""' }];
    expect(parseCsv(toCsv(rows))[1]).toEqual(["x", 'a,"b",c', '""', ""]);
  });
});

describe("⚠ placeholders are found the same way in both languages", () => {
  it("de-duplicates and sorts", () => {
    expect(placeholdersIn("{b} then {a} then {b}")).toEqual(["a", "b"]);
  });

  it("finds none in a plain sentence", () => {
    expect(placeholdersIn("Endpoint")).toEqual([]);
  });
});

/**
 * ⚠⚠ **What comes back is VALIDATED, not trusted.** A translator cannot be
 * expected to know that `{name}` is load-bearing or that a plural needs both
 * halves — refusing those here is the whole reason this is a tool rather than a
 * copy-paste.
 */
describe("⚠⚠ validateImport refuses what would reach a drafter broken", () => {
  const row = (k: string, t: string) => [k, CATALOG[k as StringKey] ?? "", t];

  it("accepts an ordinary translation", () => {
    const r = validateImport([row("snap.endpoint.label", "Extrémité")]);
    expect(r.problems).toEqual([]);
    expect(r.accepted["snap.endpoint.label"]).toBe("Extrémité");
  });

  it("⚠⚠ refuses a DROPPED placeholder — it would render `{name}` on screen", () => {
    const r = validateImport([["ribbon.hideTool", "Hide {name}", "Masquer"]]);
    expect(r.problems.map((p) => p.kind)).toEqual(["placeholder-mismatch"]);
    expect(r.accepted["ribbon.hideTool"]).toBeUndefined();
  });

  it("⚠⚠ refuses a RENAMED placeholder, which looks correct to a translator", () => {
    const r = validateImport([["ribbon.hideTool", "Hide {name}", "Masquer {nom}"]]);
    expect(r.problems.map((p) => p.kind)).toEqual(["placeholder-mismatch"]);
  });

  it("names a key that no longer exists rather than silently dropping it", () => {
    const r = validateImport([["snap.gone.label", "Gone", "Parti"]]);
    expect(r.problems[0]).toMatchObject({ kind: "unknown-key", key: "snap.gone.label" });
  });

  /**
   * ⚠⚠ The rule this repository got WRONG first, and the reason it is tested
   * from the failing side: *Quadrant*, *Insertion*, *Intersection* and
   * *Extension* are the same word in French. Rejecting a repeat is right for the
   * `en-GB` SPELLING overlay and wrong for a real language.
   */
  it("⚠⚠ ACCEPTS a translation identical to the canonical — cognates are real", () => {
    const r = validateImport([row("snap.quadrant.label", "Quadrant")]);
    expect(r.problems).toEqual([]);
    expect(r.accepted["snap.quadrant.label"]).toBe("Quadrant");
  });

  it("treats an empty cell as untranslated rather than as an error", () => {
    const r = validateImport([row("snap.endpoint.label", "   ")]);
    expect(r.problems).toEqual([]);
    expect(r.untranslated).toContain("snap.endpoint.label");
  });

  it("⚠ refuses HALF a plural — the other count would render in English", () => {
    // ⚠ The translation KEEPS `{count}`: every plural string carries one, so a
    // fixture that dropped it would be caught by the placeholder rule first and
    // this test would pass while proving nothing about plurals. Met in writing.
    const key = "aperture.set.one";
    const r = validateImport([[key, CATALOG[key], "Ouverture : {count} pixel."]]);
    expect(r.problems.map((p) => p.kind)).toEqual(["missing-plural-half"]);
  });

  it("⚠ and accepts BOTH halves together", () => {
    const one = "aperture.set.one";
    const other = "aperture.set.other";
    const r = validateImport([
      [one, CATALOG[one as StringKey], CATALOG[one as StringKey]],
      [other, CATALOG[other as StringKey], CATALOG[other as StringKey]],
    ]);
    expect(r.problems).toEqual([]);
  });

  it("skips the header by SHAPE, so deleting it costs no string", () => {
    const withHeader = validateImport([
      ["key", "english", "translation"],
      row("snap.endpoint.label", "Extrémité"),
    ]);
    const without = validateImport([row("snap.endpoint.label", "Extrémité")]);
    expect(withHeader.accepted).toEqual(without.accepted);
    expect(withHeader.problems).toEqual([]);
  });

  it("reports what is still untranslated, so a partial delivery is usable", () => {
    const r = validateImport([row("snap.endpoint.label", "Extrémité")]);
    expect(r.untranslated.length).toBe(Object.keys(CATALOG).length - 1);
  });
});

/**
 * ⚠⚠⚠ **THE VALIDATOR REJECTED THE APP'S OWN SHIPPED FRENCH — five problems
 * from three causes, found by RUNNING the tool rather than reading it.**
 *
 * Nobody had put the current catalogue through `tools/i18n.mjs` since it grew
 * past a few hundred keys. Exporting `fr-FR` and importing the identical file
 * back reported *"⚠⚠ 5 PROBLEM(S) — do not paste this"* over a translation that
 * is live in the app.
 *
 * **A validator that rejects the baseline is one a translator learns to ignore**,
 * and its own header says the placeholder check *"is the one that matters"*.
 */
describe("⚠⚠ the app's OWN translation passes its own validator", () => {
  it("⚠⚠ every shipped French string round-trips with no problems at all", () => {
    const rows = parseCsv(toCsv(exportRows("fr-FR")));
    const r = validateImport(rows);
    expect(r.problems, "the shipped translation must not be refused").toEqual([]);
    expect(r.untranslated, "and nothing may be dropped on the way").toEqual([]);
  });

  /**
   * ⚠ At one, a `{count}` is definitionally `1`, so a natural sentence names the
   * thing rather than counting it. Both of these are real, shipped pairs.
   */
  it("⚠ a `.one` form may drop the count — French says `l'unique objet`", () => {
    const r = validateImport([
      ["filter.echo.offCount.one", "", "Filtre désactivé — l'unique objet peut être sélectionné."],
      ["filter.echo.offCount.other", "", "Filtre désactivé — les {count} objets peuvent l'être."],
    ]);
    expect(r.problems).toEqual([]);
  });

  it("⛔ but never an EXTRA placeholder, and never on a non-`.one` key", () => {
    // A placeholder the canonical lacks renders its own braces on screen.
    expect(
      validateImport([["filter.echo.offCount.one", "", "Tous les {count} {nope} objets."]]).problems,
    ).toHaveLength(1);
    // The `.other` half still needs the exact set.
    expect(
      validateImport([["filter.echo.offCount.other", "", "Filtre désactivé."]]).problems,
    ).toHaveLength(1);
  });

  /**
   * ⛔⛔ `vports.echo.one` is *"One viewport"*, called with a plain `t()`, and its
   * siblings are `.two` and `.four` — viewport LAYOUTS, not counts.
   */
  it("⛔ a `.one` suffix is not a plural — the CATALOGUE decides", () => {
    expect(CATALOG["vports.echo.one" as StringKey], "the fixture key must exist").toBeDefined();
    expect("vports.echo.other" in CATALOG, "and its twin must NOT").toBe(false);
    const r = validateImport([["vports.echo.one", "", "Une fenêtre."]]);
    expect(r.problems, "there is no other half to be missing").toEqual([]);
  });

  it("⚠⚠ and a rejected key does not ALSO report its twin missing", () => {
    // One wrong rule producing two errors is how three causes became five.
    const r = validateImport([
      ["filter.echo.offCount.one", "", "Tous les {nope} objets."],
      ["filter.echo.offCount.other", "", "Les {count} objets."],
    ]);
    expect(r.problems.map((p) => p.kind)).toEqual(["placeholder-mismatch"]);
  });
});

describe("the overlay block is pasteable TypeScript", () => {
  it("quotes and escapes both halves", () => {
    const block = toOverlayBlock({ "a.b": 'say "hi"', "c.d": "Extrémité" });
    expect(block).toBe('    "a.b": "say \\"hi\\"",\n    "c.d": "Extrémité",');
  });

  /**
   * ⚠ The real French, round-tripped through the block and back out with
   * `JSON.parse`, because a generator that emits invalid TS for one accented
   * string is a generator nobody can use.
   */
  it("survives every real French string", () => {
    const fr = languageDef("fr-FR").overlay as Record<string, string>;
    for (const line of toOverlayBlock(fr).split("\n")) {
      const [, k, v] = /^ {4}("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"),$/.exec(line)!;
      expect(fr[JSON.parse(k) as string]).toBe(JSON.parse(v));
    }
  });
});
