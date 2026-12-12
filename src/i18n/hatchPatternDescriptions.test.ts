import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { echoPatternTable } from "../commands/annotate/patternTable";
import { CATALOG } from "./catalog";
import { LANGUAGES, type LanguageTag } from "./locales";
import { resetLanguageSource, setLanguageSource, t } from "./t";
import { STANDARD_PATTERNS, type HatchPattern } from "../engine/hatch/pattern";
import type { StringKey } from "./catalog";

afterEach(resetLanguageSource);

/**
 * ⚠⚠⚠ **THESE DESCRIPTIONS HAD NO READER FOR MONTHS, AND THAT IS WHY THEY WERE
 * STILL ENGLISH.**
 *
 * `STANDARD_PATTERNS` carried a `description` on every entry and **nothing in
 * the application ever displayed one** — `PATTERN` echoed the bare names,
 * `properties.ts` used the name for both value and label. So the strings sat in
 * the i18n census as unmigrated English, and they could not honestly be
 * migrated: **a string with no reader cannot be translated into anything.**
 *
 * ⚠⚠ **Keying them anyway is the trap `themes.ts` records two paragraphs above
 * its own table** — a `labelKey` was added there and then REVERTED, because it
 * satisfied a guard while changing nothing a drafter sees and left catalogue
 * keys no `t()` call resolves. The honest order is READER FIRST, key second,
 * and this file is what stops the reader quietly going away again.
 *
 * ⚠ `LINETYPE` is the precedent for both halves: `descriptionKey` on the table,
 * and a header plus `"  {name} {description}"` rows at the command line.
 */

/**
 * The catalogue key of a SHIPPED pattern.
 *
 * ⛔ `HatchPattern.description` is a union now — a key for ours, the author's
 * prose for one out of a `.pat` file. Every assertion in this file is about the
 * CATALOGUE, so a text description here is not a failing case, it is a case this
 * file cannot speak about; the guard immediately below is what refuses one.
 */
const shippedKey = (p: HatchPattern): StringKey => {
  if (p.description.kind !== "key") {
    throw new Error(`${p.name} describes itself with text, not a catalogue key`);
  }
  return p.description.key;
};

describe("⛔ every standard hatch pattern describes itself, in every language", () => {

  /**
   * ⛔⛔ **THE UNION MADE THIS BYPASSABLE, SO IT IS NOW CHECKED.**
   * `description` used to be `descriptionKey: StringKey` and a shipped pattern
   * could not avoid the catalogue. It is a union now — a key for ours, the
   * author's prose for one out of a `.pat` file — and **nothing in the type
   * stops a SHIPPED pattern being given a literal**, which would put English
   * into every language and slip past the i18n census, since a census counts
   * keys and a literal is not one.
   *
   * ⚠ Every assertion below reads `shippedKey`, which throws on a text
   * description — so without this they would fail obscurely rather than saying
   * what happened.
   */
  it("⛔ every SHIPPED pattern describes itself with a catalogue key, never a literal", () => {
    const literal = STANDARD_PATTERNS.filter((p) => p.description.kind !== "key").map((p) => p.name);
    expect(
      literal,
      "these ship with prose instead of a key: English in every language, and " +
        "invisible to the census because a census counts keys",
    ).toEqual([]);
  });
  it("⚠ covers something — the table is not empty and every entry has a key", () => {
    expect(STANDARD_PATTERNS.length).toBeGreaterThan(4);
    for (const p of STANDARD_PATTERNS) {
      expect(shippedKey(p), `${p.name} has no catalogue key`).toBeTruthy();
      expect(
        Object.keys(CATALOG),
        `${p.name}'s key ${shippedKey(p)} is not in the catalogue`,
      ).toContain(shippedKey(p));
    }
  });

  /**
   * ⚠⚠ **THIS PASSES ON ONE CATALOGUE ENTRY, AND IT READS AS THOUGH IT NEEDED
   * EIGHT.** `LANGUAGES` is all eight, but `t()` is
   * `def.overlay[key] ?? CATALOG[key] ?? key` — so a scaffold at 0% resolves
   * through the ENGLISH catalogue and passes. ⚠ As of 0.6.6 there is no
   * scaffold left: de/es/it/nl/pt-BR are unreviewed DRAFTS and carry their own
   * descriptions, which
   * the "tells them apart" case below does hold them to. **What this guards
   * is the fallback, not a translation into every language.**
   *
   * ⚠ Worth saying because the name promises more than the assertion delivers: a
   * reader budgeting work from it would multiply by eight. **The real per-pattern
   * cost is one catalogue key, plus French by convention** — `fr-FR` is at 100%
   * and nothing globally asserts that, so it is upheld by review rather than by a
   * test. Measured 2026-09-11 while costing a few dozen new patterns.
   */
  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s describes all of them", (tag) => {
    setLanguageSource(() => tag);
    // ⚠ An unresolved key renders as the key itself — the failure this catches,
    // and invisible without asking.
    const missing = STANDARD_PATTERNS.filter((p) => {
      const said = t(shippedKey(p));
      return !said || said.startsWith("hatch.pattern.");
    }).map((p) => p.name);
    expect(missing, `${tag} has no description for these`).toEqual([]);
  });

  /**
   * ⛔⛔ **THE READER — and it is asserted by RUNNING now, not by reading source.**
   *
   * Every check above is satisfied by keys that exist. None of them notices if
   * the command stops rendering them, which is precisely the state this table
   * was in before: six perfectly good descriptions reaching nobody.
   *
   * ⚠⚠ **This used to read `hatchEditCommand.ts` looking for the literal
   * `t(shippedKey(p))`, and said why: the `Pattern` branch sat behind an
   * interactive `getString` loop a unit test could not reach.** That reason was
   * true and it expired — the echo now lives in `echoPatternTable`, a plain
   * function, so the branch no longer has to be reached to test what it emits.
   * **A note explaining why a weaker instrument was necessary is a note to
   * re-read whenever the code it describes moves.**
   *
   * ⛔ It also broke the moment the code moved, which is the second lesson: a
   * source scanner pinned to a PATH reports absence when a file is split, and
   * the message it prints — *"the descriptions have no reader again"* — was
   * completely wrong about what had happened. `src/engine/hatch/patternTable.test.ts`
   * keeps the source half, asserting both COMMANDS call the helper; this half
   * asserts the helper actually emits every description.
   */
  it("⛔ PATTERN actually echoes the descriptions, not just the names", () => {
    const out: string[] = [];
    echoPatternTable({ echo: (text) => out.push(text) });
    expect(out.length, "the table echoed nothing at all").toBeGreaterThan(STANDARD_PATTERNS.length);
    for (const p of STANDARD_PATTERNS) {
      expect(
        out.join("\n"),
        `${p.name}'s description never reaches the drafter — a keyed string with no ` +
          "reader is what themes.ts records as added-then-reverted",
      ).toContain(t(shippedKey(p)));
    }
  });
});

/**
 * ⛔⛔ **NO TWO PATTERNS MAY READ ALIKE, BECAUSE THE DESCRIPTION IS HOW A DRAFTER
 * CHOOSES.** `hatchPatternLoss.test.ts` records the precedent as a one-off:
 * *"STEEL is not ANSI32, which the catalogue already calls 'Steel' — two patterns
 * described by one word are indistinguishable in the one place a drafter chooses
 * between them."*
 *
 * ⚠⚠ **That was caught by a human noticing, at eight patterns.** This file exists
 * because the set is growing to a few dozen, where nobody notices: a collision is
 * invisible to every other test and visible only to the drafter in the picker.
 * **Built before the new patterns rather than after**, so it reports on each one
 * as it arrives.
 *
 * ⛔ It sweeps the RENDERED TEXT, not the keys. Two distinct keys resolving to one
 * word is exactly the collision, and a key-only sweep passes it — which is the
 * `two-key-families` shape: guarded for existing, never for AGREEING.
 *
 * ⚠ **EXACT and PREFIX, deliberately not substring-anywhere.** The realistic
 * collisions in a materials vocabulary share an opening — Brick/Brickwork,
 * Concrete/Concrete block — and a shared opening is what a drafter's eye lands
 * on. Substring-anywhere would additionally flag "zinc" inside *"Lead, zinc,
 * magnesium"*, which is a real but weaker signal, and **a noisy guard is one
 * somebody eventually weakens.**
 */
describe("⛔ no two hatch patterns describe themselves alike", () => {
  /**
   * ⚠ Parentheticals are KEPT. They are a disambiguator a drafter reads, so
   * stripping them would call a legitimate one a collision — and in French that
   * is the entire difference between the recorded pair below.
   */
  const normalise = (v: string) => v.toLowerCase().replace(/\s+/g, " ").trim();

  /**
   * ⛔ **THE ONE PAIR THAT ALREADY EXISTS, recorded rather than hidden.**
   * `ANSI32` is "Steel" and `STEEL` is "Steel material"; in French "Acier" and
   * "Acier (matériau)", where the whole disambiguation sits inside a
   * parenthetical. **`acad.pat`'s own names settle which is which** and the loss
   * test asserts both keys, so neither description is free to move — this guard
   * says so out loud instead of being written loosely enough to miss it.
   *
   * ⚠ Anything added here needs the same treatment: a pair and a reason. An
   * entry with no reason is a collision somebody decided to stop seeing.
   */
  const RECORDED = new Set(["ANSI32|STEEL"]);
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s tells them apart", (tag) => {
    setLanguageSource(() => tag);
    const said = STANDARD_PATTERNS.map((p) => ({ name: p.name, text: normalise(t(shippedKey(p))) }));

    const exact: string[] = [];
    const prefix: string[] = [];
    for (let i = 0; i < said.length; i++) {
      for (let j = i + 1; j < said.length; j++) {
        const a = said[i]!;
        const b = said[j]!;
        if (RECORDED.has(pairKey(a.name, b.name))) continue;
        if (a.text === b.text) exact.push(`${a.name} and ${b.name} both say "${a.text}"`);
        else if (a.text.startsWith(b.text) || b.text.startsWith(a.text))
          prefix.push(`${a.name} "${a.text}" and ${b.name} "${b.text}"`);
      }
    }
    expect(exact, `${tag}: two patterns read identically in the picker`).toEqual([]);
    expect(
      prefix,
      `${tag}: one description opens with another, which is what a drafter's eye lands on — ` +
        "give one of them a word the other does not have, or record the pair with its reason",
    ).toEqual([]);
  });

  it("⚠ the sweep is reading something — the recorded pair IS the one it exempts", () => {
    /**
     * ⛔ Without this the guard could pass by comparing nothing. It asserts the
     * exemption is load-bearing: remove it and the pair it names is caught.
     */
    setLanguageSource(() => "en-US");
    const a = normalise(t(shippedKey(STANDARD_PATTERNS.find((p) => p.name === "ANSI32")!)));
    const b = normalise(t(shippedKey(STANDARD_PATTERNS.find((p) => p.name === "STEEL")!)));
    expect(b.startsWith(a), "the recorded pair no longer collides, so the exemption is dead").toBe(
      true,
    );
  });
});
