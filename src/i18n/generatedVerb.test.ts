import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import type { GeneratedVerb } from "../engine/scene/generated";
import { LANGUAGES, type LanguageTag } from "./locales";
import { resetLanguageSource, setLanguageSource } from "./t";
import { tPlural } from "./t";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **SIX KEYS THE ORPHAN GUARD CANNOT SEE, so they are checked here.**
 *
 * `refusalMessage()` resolves `generated.verb.${verb}` through `tPlural`, so no
 * literal key appears anywhere in source and `generated.verb.` had to join
 * `i18n.test.ts`'s `TEMPLATED` list. **That file's own note says every entry
 * there is a hole in the orphan sweep** — the prefix buys silence, and something
 * has to say the keys exist and are complete. This is that something, written
 * in the same commit rather than after somebody notices, and modelled on
 * `entityTypeName.test.ts`.
 *
 * ## ⚠ Why the verb is a KIND and the pronoun is not the caller's
 *
 * Callers used to pass English prose — `"editing them"` — with the pronoun
 * baked in. That hard-codes both the word ORDER and the PLURAL: English puts
 * the pronoun after the verb and French puts it before (*"les modifier"*), and
 * neither the caller nor the concatenation could know which form was needed.
 * So the caller names the action and the sentence chooses the form.
 */
/**
 * ⚠⚠ **ENUMERATED BY THE COMPILER, and three bare literals stood here until
 * 2026-09-05 with nothing tying them to the union.**
 *
 * This file's own header says it was *"modelled on `entityTypeName.test.ts`"* —
 * and it copied that file's defect along with its shape. A hand-written list
 * agreed with a hand-written catalogue, the two matched each other perfectly,
 * and neither was checked against the type. `entity.type.` was fixed on
 * 2026-09-04 when §5.14's REGION became the seventeenth entity type and shipped
 * rendering a raw key; **this file was left holding the same pattern.**
 *
 * ⚠ Measured before changing: adding a fourth member to `GeneratedVerb` and
 * running the suite gave **tsc silent and all 68 tests passing**, with
 * `refusalMessage()` then resolving `generated.verb.shipping.one` — a raw key
 * into a sentence a drafter reads while being refused something.
 *
 * `satisfies Record<GeneratedVerb, true>` is what closes it: a fourth verb stops
 * this object satisfying the record and **tsc says so**, before any test runs.
 * The same shape as `graph.kind.`'s check in `nodeGraph.test.ts`, which is the
 * one entry on the `TEMPLATED` list that was hand-written and safe.
 */
const VERB_SET = {
  editing: true,
  erasing: true,
  moving: true,
} satisfies Record<GeneratedVerb, true>;

const VERBS = Object.keys(VERB_SET) as GeneratedVerb[];
/**
 * ⚠ NOT derived from a union, and deliberately. These are CLDR's plural
 * categories for the languages Draft ships, which is a fact about language
 * rather than about this codebase — `tPlural` chooses between them per language,
 * and a type here would claim an authority this file does not have.
 */
const FORMS = ["one", "other"] as const;

describe("⚠⚠ every generated-refusal verb has both forms, in every language", () => {
  it("covers something, and the catalogue holds exactly these", () => {
    const inCatalog = Object.keys(CATALOG).filter((k) => k.startsWith("generated.verb."));
    const expected = VERBS.flatMap((v) => FORMS.map((f) => `generated.verb.${v}.${f}`));
    // ⚠ Derived, not the literal 6 that stood here. A hardcoded count is the
    // same defect as a hardcoded list: it agrees with itself and with nothing.
    expect(expected.length).toBe(VERBS.length * FORMS.length);
    expect(VERBS.length).toBeGreaterThan(0);
    expect(inCatalog.sort()).toEqual(expected.sort());
  });

  /**
   * ⚠ **Both forms, not just one.** `tPlural` degrades a missing category to
   * `other` and then to `one`, so a language holding only half of a pair still
   * renders something — plausible, and wrong for every count on the other side.
   * That silent fallback is exactly why this asks for both by name.
   */
  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s has every verb in both forms", (tag) => {
    setLanguageSource(() => tag);
    const missing: string[] = [];
    for (const verb of VERBS) {
      for (const [count, form] of [
        [1, "one"],
        [2, "other"],
      ] as const) {
        const said = tPlural(`generated.verb.${verb}`, count);
        // ⚠ An unresolved key renders as the key itself — the failure this
        // catches, and invisible without asking.
        if (!said || said.startsWith("generated.verb.")) missing.push(`${verb}.${form}`);
      }
    }
    expect(missing, `${tag} has no wording for these`).toEqual([]);
  });

const INVARIANT_PLURAL_LANGUAGES = new Set<LanguageTag>(["ja-JP", "zh-CN", "zh-TW", "ko-KR"]);

  /**
   * ⚠⚠ **The two forms must DIFFER.** A translator filling both slots with the
   * same words satisfies every check above while losing the distinction the
   * plural exists for — and in English the pair is *"editing it"* against
   * *"editing them"*, which is the whole point of the key being plural at all.
   *
   * ⚠ Asserted per language, because a language whose grammar genuinely does
   * not distinguish them (CLDR `other`-only CJK/Hangul languages) needs an
   * explicit exemption written here rather than a silent pass.
   */
  it.each(
    LANGUAGES.map((l) => l.tag as LanguageTag).filter((tag) => !INVARIANT_PLURAL_LANGUAGES.has(tag)),
  )("%s distinguishes one from many", (tag) => {
    setLanguageSource(() => tag);
    const same = VERBS.filter(
      (verb) => tPlural(`generated.verb.${verb}`, 1) === tPlural(`generated.verb.${verb}`, 2),
    );
    expect(same, `${tag} uses one wording for both counts`).toEqual([]);
  });
});
