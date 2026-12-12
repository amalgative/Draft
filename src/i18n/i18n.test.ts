import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { CATALOG, type StringKey } from "./catalog";
import { SETTINGS_TREE } from "../ui/settings/settingsSchema";
import {
  AWAITING_NATIVE_REVIEW,
  DEFAULT_LANGUAGE,
  LANGUAGES,
  OFFERED_LANGUAGES,
  SCAFFOLD,
  coverage,
  effectiveLanguage,
  isPreview,
  isSpellingOverlay,
  languageDef,
} from "./locales";
import {
  currentLanguage,
  resetLanguageSource,
  setLanguageSource,
  t,
  tIn,
  tPlural,
} from "./t";

/**
 * The i18n seam (spec.md §11.1). ⚠ Groundwork — see `catalog.ts`.
 */
afterEach(resetLanguageSource);

/* ⚠ `isSpellingOverlay` moved to `locales.ts` — `tools/i18n.mjs` needs it too,
   and a second copy is how every drift defect here started. */

/**
 * ⚠⚠ **Comments stripped before any source match, and this repo has paid for it
 * twice.** The `padEnd` guard failed on the doc comment explaining the defect it
 * had just fixed, and the relaunch guard passed with the call deleted because
 * the word appeared in the comment above it. This codebase deliberately writes
 * the old broken code down in prose, so a source sweep that reads prose as code
 * will fire on the explanation rather than the thing.
 *
 * ⚠ Same expression as `windowClosePermission.test.ts`'s. Copied rather than
 * shared because a two-line regex behind an import is harder to check than to
 * re-read, and the two files fail independently.
 */
const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

describe("⚠⚠ a SPELLING overlay may only differ, never repeat", () => {
  /**
   * ⚠⚠ **This rule was applied to ALL languages and the French probe broke it
   * within minutes — correctly.** *Quadrant*, *Insertion*, *Intersection* and
   * *Extension* are the same word in French. For a real translation an
   * identical entry is not a duplicate: it means **"translated, and it happens
   * to match"**, and leaving it out would make `coverage()` read the key as
   * untranslated and pull the language out of the chooser.
   *
   * For a spelling overlay the opposite holds — `en-GB` repeating a canonical
   * string is a second copy waiting to drift.
   *
   * ⚠ **Two rules that look like one.** The probe is the only reason the
   * difference was found before a thousand strings were migrated under the
   * wrong one.
   */
  it.each(
    LANGUAGES.filter((l) => l.tag !== DEFAULT_LANGUAGE && isSpellingOverlay(l.tag)).map(
      (l) => l.tag,
    ),
  )(
    "%s carries no entry identical to the canonical text",
    (tag) => {
      // A key repeated with the same text is a second copy of one string, which
      // is this repository's most expensive recurring defect — two snap lists,
      // two chooser components, three copies of a test count. It would also
      // silently stop tracking the canonical if that were reworded.
      const def = languageDef(tag);
      const echoes = (Object.keys(def.overlay) as StringKey[]).filter(
        (k) => def.overlay[k] === CATALOG[k],
      );
      expect(echoes, "these overlay entries just repeat the canonical string").toEqual([]);
    },
  );

  it.each(LANGUAGES.map((l) => l.tag))("%s overlays only keys that EXIST", (tag) => {
    // A stale key here renders nothing and is invisible: the lookup falls back
    // to canonical, so the overlay silently stops applying.
    const strays = Object.keys(languageDef(tag).overlay).filter((k) => !(k in CATALOG));
    expect(strays, "these overlay keys are not in the catalogue").toEqual([]);
  });

  it("⚠ en-US has NO overlay — it IS the catalogue", () => {
    expect(languageDef("en-US").overlay).toEqual({});
  });
});

describe("lookup", () => {
  it("falls back to canonical rather than to the key", () => {
    // Rendering `snap.center.label` to a drafter would turn a missing overlay
    // entry — the common case — into a visible fault.
    setLanguageSource(() => "en-GB");
    expect(t("snap.endpoint.label")).toBe(CATALOG["snap.endpoint.label"]);
  });

  it("applies the overlay where there is one", () => {
    setLanguageSource(() => "en-GB");
    expect(t("snap.center.label")).toBe("Centre");
    expect(tIn("en-US", "snap.center.label")).toBe("Center");
  });

  it("⚠ reads the language at CALL time, not at import", () => {
    // A captured lookup would leave the toggle appearing to do nothing until a
    // reload, which reads as a broken setting rather than a caching choice.
    let lang: "en-US" | "en-GB" = "en-US";
    setLanguageSource(() => lang);
    expect(t("snap.center.label")).toBe("Center");
    lang = "en-GB";
    expect(t("snap.center.label")).toBe("Centre");
  });

  it("defaults to canonical with no source wired, which is what a unit test wants", () => {
    expect(currentLanguage()).toBe(DEFAULT_LANGUAGE);
    expect(t("snap.center.label")).toBe("Center");
  });
});

describe("⚠⚠ typed COMMAND names are not translated, in any language", () => {
  it("no overlay touches a command's title in a way that changes what is TYPED", () => {
    // Aliases are the API. This asserts the decision is real rather than
    // intended: no overlay key may start with `alias.`, and none exists.
    const aliasKeys = LANGUAGES.flatMap((l) => Object.keys(l.overlay)).filter((k) =>
      k.startsWith("alias."),
    );
    expect(aliasKeys, "aliases must never be localised — they are the app's API").toEqual([]);
  });
});

/**
 * ⚠⚠ **THE RATCHET.** Full migration is days of work and will land in slices.
 * This list is what has been migrated; a file on it may not regress to inline
 * user-facing strings. **Add to the list as slices land — never remove.**
 *
 * ⚠ It checks the two positions that actually reach a drafter and that a
 * migration is most likely to miss. It is not a proof of completeness for a
 * file, and does not claim to be.
 */
const MIGRATED = ["src/engine/snap/snapCatalog.ts"] as const;

/**
 * ⚠⚠ **THE PROMPT RATCHET MOVED, and it was INVERTED on the way.**
 *
 * `MIGRATED_PROMPTS` used to live here: a list of files that had been done, each
 * asserted to hold no inline `prompt:`. It has been replaced by the INVENTORY in
 * `commands/promptKeywordSweep.test.ts`, which lists the files that still hold
 * one and is held exactly equal to that set from both sides.
 *
 * **Why the inversion, in one line:** a list of what is DONE guards only the
 * files somebody remembered to add — a prompt in any of the other 104 files, or
 * in a brand-new file written next month in the old shape, was invisible to it.
 * That is the same hole the title ratchet had, and finishing the titles is what
 * made it visible.
 *
 * ⚠ **Not kept alongside**, deliberately. Two lists tracking one fact is how the
 * snap-name lists drifted and how the LAYER column widths went wrong.
 */

describe("⚠ migrated files do not regress", () => {
  it.each(MIGRATED)("%s holds no inline user-facing label or hint", (rel) => {
    const src = readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8") as string;
    const offenders = src
      .split("\n")
      .filter((l) => /^\s*(label|hint):\s*"/.test(l))
      .map((l) => l.trim());
    expect(offenders, `${rel} has gone back to inline strings`).toEqual([]);
  });
});

/**
 * ⚠⚠ **THE PROBE THAT PAID FOR ITSELF.** `fr-FR` was added to stress the seam
 * against a language that is not an English spelling variant, before a thousand
 * strings are migrated against a design only ever exercised on two dialects of
 * one language. It immediately surfaced a structural fault:
 *
 * > **A language overlay DEGRADES SILENTLY as the catalogue grows.** Every key
 * > added to `catalog.ts` is a key French does not have, and the fallback
 * > renders English with nothing said. On two English variants that is
 * > invisible — a missing entry legitimately means "identical here". For a real
 * > language it means the app is half in English and nothing reports it.
 *
 * Hence `offered` and `coverage()`: a language a drafter can CHOOSE must cover
 * the catalogue. Migration can now proceed without quietly ruining every
 * translation behind it.
 */
describe("⚠⚠ a language a drafter can CHOOSE must cover the catalogue", () => {
  const keys = Object.keys(CATALOG);

  /**
   * ⚠⚠ **PREVIEWS ARE EXEMPT — ruled 2026-10-02: previews may
   * lag.** A preview is offered and may miss keys, which render English;
   * `languagePreview.test.ts` proves the fallback really is English, and
   * `tools/i18n.mjs report` lists what each lacks. ⛔ A FULL language is still
   * held to 100% here — French, and any preview the day it is promoted.
   */
  it.each(OFFERED_LANGUAGES.filter((l) => !isPreview(l)).map((l) => l.tag))(
    "%s is complete, or is a spelling overlay",
    (tag) => {
    // ⚠ en-GB is the exception the rule must allow: it is a SPELLING overlay, so
    // a missing entry genuinely means "identical", not "untranslated". It is
    // recognised by sharing the base language of the canonical.
    if (isSpellingOverlay(tag)) return;
    expect(coverage(tag, keys), `${tag} is offered but does not cover the catalogue`).toBe(1);
    },
  );

  /**
   * ⚠⚠ **THIS ASSERTED THE OPPOSITE UNTIL 2026-08-28**, when it was decided to offer
   * French. It read *"fr-FR is present and deliberately NOT offered … being out
   * of OFFERED keeps it away from a drafter."*
   *
   * ⚠ The caveat that flag carried has NOT gone away with it: the French is
   * machine-written and has had no native review. It is complete, not verified.
   * That is recorded on `FR_FR` in `locales.ts` rather than deleted along with
   * the flag, because a decision to ship something unreviewed should stay
   * legible to whoever meets it next.
   */
  it("⚠ fr-FR is present AND offered", () => {
    expect(LANGUAGES.some((l) => l.tag === "fr-FR")).toBe(true);
    expect(OFFERED_LANGUAGES.some((l) => l.tag === "fr-FR")).toBe(true);
  });

  /**
   * ⚠⚠⚠ **THIS RULE WAS "EVERYTHING PACKAGED IS OFFERED" FOR ABOUT AN HOUR, AND
   * THAT WAS THE WRONG RULE.**
   *
   * It was written the moment French became offered and nothing was held back —
   * and then five SCAFFOLD languages landed, packaged deliberately with empty
   * overlays so a vendor's CSV can drop in. Under the old rule every one of them
   * was a failure.
   *
   * ⚠ The invariant that actually matters is not that nothing is held back. It
   * is that **a hold-back is a DECISION somebody can read**, exactly as the
   * feature registry requires a `target` on anything deferred: *"deferred
   * without a destination is planned in a better font."*
   *
   * ⚠⚠ **A rule that fits today's language set is not the same as the rule.**
   * The first version described a state, not a principle, and the state changed
   * within the hour.
   */
  it("⛔ every language held back SAYS WHY — a silent hold-back is forgotten work", () => {
    const silent = LANGUAGES.filter((l) => l.offered === false && !l.notOfferedBecause);
    expect(
      silent.map((l) => l.tag),
      "these are packaged and unreachable with no reason recorded — set `notOfferedBecause`",
    ).toEqual([]);
  });

  it("⛔ and a held-back language is genuinely unreachable", () => {
    for (const l of LANGUAGES.filter((x) => x.offered === false)) {
      expect(OFFERED_LANGUAGES.some((o) => o.tag === l.tag), `${l.tag} leaked into the chooser`).toBe(
        false,
      );
      expect(effectiveLanguage(l.tag), `${l.tag} is displayable when it should fall back`).toBe(
        DEFAULT_LANGUAGE,
      );
    }
  });

  /**
   * ⚠ The scaffolds are the reason the coverage gate above is not decorative:
   * a scaffold sits at 0%, and flipping one to `offered` before its overlay is
   * written fails that gate rather than shipping a half-English app.
   *
   * ⚠⚠ **Updated 2026-09-24: a held-back language is no longer necessarily
   * EMPTY.** A language can be drafted in full and held back for native
   * REVIEW — complete, and still not something a drafter may pick.
   * This case used to assert every held-back language was below 100%, which
   * is the state of the day and not the rule: the first finished draft broke
   * it. **The reason is what distinguishes the two**, so each is held to what
   * its reason claims — a `SCAFFOLD` is genuinely unwritten, a draft awaiting
   * review genuinely has something to review. Neither is offerable by this
   * case; the gate above and the unreachability case below do that.
   */
  /**
   * ⚠⚠⚠ **NOTHING IS HELD BACK SINCE 2026-10-02, so this case and the two
   * below are DORMANT — on purpose, and said here so nobody reads them as
   * coverage.** The five drafts were offered as marked PREVIEWS; what holds
   * them now is `languagePreview.test.ts`, which pins all five by name.
   *
   * ⚠ Each case asserted *"something is held back"* first so that it could
   * not pass vacuously, and that assertion was RIGHT to fail on the day the
   * last held-back language shipped — `languageChooserValue.test.ts` records
   * the same thing happening when French was offered. The rules themselves
   * (a SCAFFOLD is unwritten; a draft held for review has a draft; a complete
   * hold-back says what it waits for) are about the REASONS, and both reasons
   * are still exported for the next language packaged ahead of its
   * translation. The vacuity checks are gone; the loops wake up the moment one
   * is held back again.
   */
  it("⚠ the scaffolds are real, empty, and cannot be offered as they stand", () => {
    const heldBack = LANGUAGES.filter((l) => l.offered === false && !isSpellingOverlay(l.tag));
    for (const l of heldBack.filter((x) => x.notOfferedBecause === SCAFFOLD)) {
      expect(coverage(l.tag, keys), `${l.tag} has an overlay — it is not a scaffold any more; say why it is held`).toBeLessThan(1);
    }
  });

  it("⚠ a draft held back for REVIEW has a draft to review", () => {
    // ⚠ Not `toBe(1)`: a draft the catalogue has since grown past is still a
    // draft, and a 100% floor here would turn every new catalogue key into a
    // failure in three unoffered languages. The claim the REASON makes is that
    // the language is substantially written — a scaffold mislabelled as a draft
    // is what this catches. The offered gate above is what demands 100%.
    const drafts = LANGUAGES.filter((l) => l.notOfferedBecause === AWAITING_NATIVE_REVIEW);
    for (const l of drafts) {
      expect(l.offered, `${l.tag} is awaiting review and must not be offered`).toBe(false);
      expect(coverage(l.tag, keys), `${l.tag} claims a draft and has none`).toBeGreaterThan(0.9);
    }
  });

  /**
   * ⚠⚠ **This asserted "every held-back language is EMPTY" until 2026-09-24**,
   * when `nl-NL` and `pt-BR` were filled with agent-drafted translation and
   * held back on purpose, as French was: complete, and waiting for a native
   * speaker to review them.
   *
   * ⚠ The rule it protected still stands: **a complete language held back must
   * SAY why**, and the reason must not still be the scaffold's *"no overlay
   * written yet"*. That sentence is true of an empty language and false of a
   * finished one. A stale reason is how the next reader decides the flag was
   * forgotten and flips it without the review.
   */
  it("⚠ a held-back language is incomplete, or it is complete and says what it waits for", () => {
    const held = LANGUAGES.filter((l) => l.offered === false && !isSpellingOverlay(l.tag));
    for (const l of held) {
      const c = coverage(l.tag, keys);
      if (c < 1) continue;
      expect(
        l.notOfferedBecause ?? "",
        `${l.tag} covers the catalogue but its reason still says it is an empty scaffold`,
      ).not.toMatch(/no overlay written/i);
    }
  });

  it("⚠ a real translation MAY repeat the canonical, and French does four times", () => {
    // The cognates that broke the first version of the differ-only rule.
    const fr = languageDef("fr-FR").overlay as Record<string, string>;
    const same = (["snap.quadrant.label", "snap.insert.label", "snap.intersection.label", "snap.extension.label"] as const)
      .filter((k) => fr[k] === CATALOG[k]);
    expect(same.length, "these are genuine cognates and must stay listed").toBe(4);
  });

  it("⚠ but it DOES cover today's catalogue, so the probe is real", () => {
    // A probe that covered nothing would prove nothing about the seam.
    expect(coverage("fr-FR", keys)).toBe(1);
  });

  it("coverage falls the moment the catalogue grows past a translation", () => {
    // The failure mode stated directly: this is what would happen, silently,
    // to every non-canonical language on the next migration slice.
    expect(coverage("fr-FR", [...keys, "some.new.key"])).toBeLessThan(1);
  });
});

describe("⚠ the seam does not assume English", () => {
  it("carries non-ASCII and apostrophes through unharmed", () => {
    setLanguageSource(() => "fr-FR");
    // Nœud has a ligature; the hints carry French apostrophes and accents. A
    // seam that normalised or escaped would corrupt them here first.
    expect(t("snap.node.label")).toBe("Nœud");
    expect(t("snap.endpoint.hint")).toContain("L'extrémité");
  });

  it("⚠ French runs LONGER than English, which fixed-width controls must survive", () => {
    // Not an assertion that it fits — that needs the rendered page. This records
    // the ratio so a later layout defect has a number to be checked against.
    const keys = Object.keys(CATALOG) as StringKey[];
    const en = keys.reduce((n, k) => n + tIn("en-US", k).length, 0);
    const fr = keys.reduce((n, k) => n + tIn("fr-FR", k).length, 0);
    expect(fr).toBeGreaterThan(en);
    expect(fr / en).toBeLessThan(1.6);
  });
});

/**
 * ⚠⚠ **A SECOND RATCHET, because the first one cannot express this.**
 *
 * `MIGRATED` above checks that a FILE holds no inline `label:`/`hint:`. That is
 * the wrong shape for `settingsSchema.ts`: its rows keep `label`/`hint` as the
 * import-time fallback for the ~200 rows not yet migrated, and as what the
 * search box matches on. The file will therefore always contain inline strings,
 * and a file-level check would have to be either permanently red or permanently
 * off.
 *
 * So the unit is the GROUP. A group listed here has every row keyed, and a row
 * added to it later without keys fails — which is the realistic regression,
 * since the surrounding rows all look keyed and a new one is easy to write in
 * the old shape.
 *
 * ⚠ **Add groups as slices land — never remove one.**
 *
 * ⚠⚠ **AND IT ONLY LOOKED AT ROWS, WHICH IS NOT WHAT A GROUP RENDERS.** For a
 * day it reported "Drafting" as migrated while FOUR of that group's own strings
 * were still inline English on screen: the group TAB (`{g.group}`), three sub
 * TABS (`{s.sub}`), and the `note` above the object-snap rows, which renders as
 * `<p class="hint">` and is the longest sentence on the page.
 *
 * They were missed because they are not rows and not `label`/`hint` — the two
 * shapes both ratchets were written to look for. **A guard scoped to where the
 * strings happened to be is scoped to the wrong thing**, and this one then
 * certified the group as done.
 *
 * ⚠ `group` and `sub` are IDENTITY as well as display — `DS` sends
 * `{ group: "Drafting" }` over the bus, and the panel keeps the selected sub in
 * state as its string. So they are not translated in place; they gained
 * `groupKey`/`subKey` beside them, the same split `snap.*.label` needed when
 * translating it made a British prompt refuse `Center`.
 */
const MIGRATED_GROUPS = ["Drafting"] as const;

describe("⚠ every row in a migrated settings GROUP resolves through the catalogue", () => {
  it.each(MIGRATED_GROUPS)("%s", (groupName) => {
    const group = SETTINGS_TREE.find((g) => g.group === groupName);
    expect(group, `no settings group called ${groupName}`).toBeDefined();
    const unkeyed = group!.subs
      .flatMap((sub) => sub.rows)
      .filter((r) => !r.labelKey || !r.hintKey)
      .map((r) => r.key);
    expect(unkeyed, `these rows in ${groupName} still render inline strings`).toEqual([]);
  });

  it.each(MIGRATED_GROUPS)(
    "⚠⚠ %s — its TABS and NOTES are rendered text too, and rows are not all a group shows",
    (groupName) => {
      const group = SETTINGS_TREE.find((g) => g.group === groupName)!;
      const missing: string[] = [];
      if (!group.groupKey) missing.push(`group tab "${group.group}"`);
      for (const sub of group.subs) {
        if (!sub.subKey) missing.push(`sub tab "${sub.sub}"`);
        // ⚠ Only a sub that HAS a note needs a key for it. Requiring one
        // unconditionally would make the guard fail for a reason that is not a
        // defect, and a guard that cries wolf gets the list shortened.
        if (sub.note && !sub.noteKey) missing.push(`note under "${sub.sub}"`);
        /**
         * ⚠⚠ **The ACTION buttons, and this arm has no work to do TODAY.**
         *
         * `Drafting` has no actions, so this clause cannot fail on the current
         * list — which is the shape this repo counts as vacuous coverage, and
         * it is written down rather than left to be discovered. It is here
         * because `Interface` and `Customise` DO have actions and are the next
         * groups in line, and the whole reason this describe block exists is
         * that a ratchet certified a group over strings it never looked at.
         *
         * ⚠ It was proven to fail by temporarily adding `"Interface"` to
         * `MIGRATED_GROUPS` and watching it name that group's four buttons.
         * **If you migrate a group with actions, do that again** — a clause
         * whose only evidence is a teeth check somebody else ran is a clause
         * nobody has checked.
         */
        for (const a of sub.actions ?? []) {
          if (!a.labelKey || !a.hintKey) missing.push(`action button "${a.label}"`);
        }
      }
      expect(missing, `these render inline English in ${groupName}`).toEqual([]);
    },
  );

  /**
   * ⚠⚠ **THE STRINGS THAT BELONG TO NO GROUP, and therefore to no ratchet.**
   *
   * `MIGRATED_GROUPS` is per GROUP, so it can only ever reach what a group
   * owns. The panel's own furniture — the modal title, the search box, the
   * footer, the Open button on an action, the colour control's Reset — belongs
   * to none of them. **With every group in the tree migrated, this panel would
   * still have said "Settings", "Search settings" and "Done" in English**, and
   * nothing would have reported it: a migration whose completion condition
   * cannot see the edge of the thing being migrated.
   *
   * ⚠ One of them is an `aria-label`, which is READ ALOUD. A screen-reader user
   * is precisely the reader who cannot glance past a word in the wrong
   * language, and an aria-label is the string a sighted sweep never sees.
   *
   * ⚠ Comments are stripped first. This file's own prose names every string it
   * forbids — the guard would fail on the paragraph above.
   */
  /**
   * ⚠⚠ **A RATCHET OVER FILES, because the category has no container.**
   *
   * A measured sweep on 2026-08-21 found **158 rendered literals across 35 files
   * in `src/ui/`** owned by no group and no command. They land per file, so the
   * file is the unit — the same shape as `MIGRATED`.
   *
   * ⚠⚠ **AND THAT SHAPE HAS A HOLE — the same one the title ratchet had and the
   * prompt ratchet was inverted to escape.** A list of what is DONE guards only
   * the files somebody remembered to add: a literal in any of the other 30-odd
   * files, or in a **file added next month**, is invisible here.
   *
   * ⚠ **It has NOT been inverted, and the reason is honest rather than tidy.**
   * The prompt inventory could be inverted because `prompt:` is mechanically
   * detectable — the set of unmigrated files can be COMPUTED, so the list is
   * checked from both sides and cannot rot. *"A rendered English literal"* has
   * no such test: `"px"`, `"1:1"`, a `className`, a format name and a sentence
   * all look alike to a regex. **Until there is a detector, this list can only
   * be a record of what was done, and must not be read as coverage.**
   *
   * ⚠⚠ **NOTHING IN `ui/common/` CAN BE ON THIS LIST, and finding out cost a
   * reverted migration.** That folder is PORTABLE — `portable.test.ts` forbids
   * it any relative import escaping the folder, because Editor and Manage copy
   * it whole. `FileChooser.tsx` was migrated, and `t` was the import that broke
   * the contract.
   *
   * > **Anything genuinely shared comes IN as a prop** — that is what
   * > `ChooserFs` and `ChooserPrefs` already are, and the translated strings
   * > have to arrive the same way.
   *
   * ⚠ So `ui/common/` is a THREE-REPO change to the shared contract, not a
   * Draft-side slice. Measured 2026-08-21: **59 of the remaining literals are
   * in there** (`FileChooser` 35, `ChooserThumbnail` 5, the Plot controls ~15),
   * against **93 in Draft's own `ui/`**. ⚠ `ChooserThumbnail.tsx` is doubly
   * blocked: it is also on `chooserDrift`'s `SHARED` byte-identical set.
   *
   * ⚠ **Add files as slices land — never remove one.**
   */
  const MIGRATED_UI = [
    "SettingsPanel.tsx",
  ] as const;

  it.each(MIGRATED_UI)("⚠⚠ %s holds no inline user-facing string", (leaf) => {
    const src = stripComments(
      readFileSync(new URL(`../ui/${leaf}`, import.meta.url), "utf8") as string,
    );

    // Attributes a person reads or hears. Anchored on the ATTRIBUTE rather than
    // on the words, so a new one is caught without anybody updating a list.
    const attrs = [...src.matchAll(/\b(placeholder|aria-label|title)="([^"]+)"/g)].map(
      (m) => `${m[1]}="${m[2]}"`,
    );
    expect(attrs, "these render or are spoken — resolve them through t()").toEqual([]);

    // JSX TEXT nodes: a line that is only prose between tags, which is what
    // `<strong>Settings</strong>` and a bare `Done` on its own line both are.
    // ⚠⚠ **Single words are included, and that was a deliberate second pass.**
    // The first version skipped anything without a space, on the theory that a
    // lone capitalised word is more likely a TypeScript identifier than a JSX
    // text node. It would have been blind to `Done` and `Open` — two of the
    // seven strings this very test was written for. **A guard that cannot
    // catch the regression of the thing it was written for is scoped to the
    // wrong thing**, which is the house rule it was quietly breaking.
    //
    // ⚠ The exemption was not needed: with comments stripped, this file has no
    // bare identifier on its own line, so the strict form has no false
    // positive to excuse. If one ever appears, wrap it rather than loosening
    // this — the shape being matched is "prose sitting between tags".
    const texts = src
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^(<\/?[a-zA-Z][^>]*>)*[A-Z][A-Za-z][A-Za-z ,.'’—-]*(<\/[a-zA-Z]+>)*$/.test(l));
    expect(texts, "these are rendered prose — resolve them through t()").toEqual([]);
  });

  it("⚠ and a tab/note key names something the catalogue actually has", () => {
    // Same reason the row version below exists: `StringKey` is checked for a
    // literal, but nothing stops a key being deleted from `catalog.ts` while
    // this file still names it.
    const named = SETTINGS_TREE.flatMap((g) => [
      g.groupKey,
      ...g.subs.flatMap((s) => [s.subKey, s.noteKey]),
    ]).filter((k): k is StringKey => Boolean(k));
    expect(named.length, "nothing is keyed — this check would pass vacuously").toBeGreaterThan(0);
    expect(named.filter((k) => !(k in CATALOG))).toEqual([]);
  });

  it("⚠ and every key a row names actually EXISTS in the catalogue", () => {
    // TypeScript covers this for literals, but a row built from a template — as
    // the twelve snap rows are — types as StringKey without being checked.
    const named = SETTINGS_TREE.flatMap((g) => g.subs)
      .flatMap((s) => s.rows)
      .flatMap((r) => [r.labelKey, r.hintKey])
      .filter((k): k is StringKey => Boolean(k));
    const missing = named.filter((k) => !(k in CATALOG));
    expect(missing, "these rows point at catalogue keys that do not exist").toEqual([]);
  });
});

/**
 * ⚠⚠ **Found by DRIVING, not by any test.** The French probe left `fr-FR` in
 * settings; `offered` went back to `false`; and the app carried on rendering
 * French while the chooser — which lists only offered languages — could not show
 * its own current value and read *"Select…"*.
 *
 * It is not a probe artefact. It is what happens to a real drafter whenever a
 * language is withdrawn, renamed, or shipped incomplete and pulled: **the app
 * speaks something the settings page cannot name.**
 */
describe("⚠⚠ a stored language that is no longer offered does not strand anyone", () => {
  /**
   * ⚠ Injected, for the reason `systemLanguage.test.ts` sets out at length:
   * `fr-FR` was this case's subject and is offered now, so the rule is tested
   * against a synthetic language rather than deleted with its example.
   */
  it("falls back to the default for an unoffered tag", () => {
    const held = [{ tag: "en-GB" as const, endonym: "Synthetic", offered: false, overlay: {} }];
    expect(effectiveLanguage("en-GB", held)).toBe(DEFAULT_LANGUAGE);
    // The control: offered, and it is taken.
    expect(effectiveLanguage("en-GB", [{ ...held[0]!, offered: true }])).toBe("en-GB");
  });

  it("falls back for a tag that does not exist at all", () => {
    // A settings file from a newer build, or a hand-edited one.
    expect(effectiveLanguage("xx-XX")).toBe(DEFAULT_LANGUAGE);
  });

  it("leaves an offered tag alone", () => {
    expect(effectiveLanguage("en-GB")).toBe("en-GB");
  });

  it("⚠ every OFFERED tag survives its own round trip", () => {
    // The rule stated as a property rather than three examples: whatever the
    // chooser can offer, it must also be able to display back.
    for (const l of OFFERED_LANGUAGES) expect(effectiveLanguage(l.tag)).toBe(l.tag);
  });
});

/**
 * ⚠⚠ **ONE QUOTING CONVENTION IN THE ENGLISH CATALOGUE — a ruling,
 * 2026-08-26 — and the way it was nearly decided wrong is the lesson.**
 *
 * A drafter's own name for a thing gets `"…"` in English. The codebase had
 * always done this: **25 keys escaped-straight against 2 curly**, and the same
 * sentence existed both ways (`layer.validate.nameTaken` straight, the
 * `commands/layout` slice's `layout.validate.nameTaken` curly) because nothing
 * checked.
 *
 * ⚠⚠ **I first reported it as "47 curly against 25 straight" and recommended
 * standardising on curly.** That count was taken AFTER I had written ~43 curly
 * keys into the same file minutes earlier — **I measured my own output and
 * quoted it back as the house convention.** Curly was chosen on that premise,
 * and the real numbers reversed the decision.
 *
 * > **A measurement of a file you have just edited is not a measurement of the
 * > codebase.** Take it from a commit that predates your work, or you are
 * > corroborating yourself.
 *
 * ⚠ **French is exempt, and that is not an inconsistency.** `fr-FR` uses
 * `« … »` throughout, because quotation marks belong to the LANGUAGE exactly as
 * the space before a colon does. This case checks the canonical only.
 *
 * ## ⚠ What it cannot see
 *
 * Apostrophes. The catalogue mixes `'` and `’` and that is a separate question
 * nobody has asked; this guard is deliberately about the pair of marks that
 * wrap a NAME, which is the one that was actually diverging.
 */
describe("⚠⚠ the English catalogue quotes a name one way — 25:2, and now checked", () => {
  it("no canonical string uses curly quotation marks", () => {
    const curly = (Object.keys(CATALOG) as StringKey[]).filter(
      (k) => /[\u201c\u201d]/.test(CATALOG[k]),
    );
    expect(
      curly,
      'these use “…” — the English catalogue quotes a name with \\"…\\"',
    ).toEqual([]);
  });

  it("⚠ covers something — names really are quoted, and the matcher works", () => {
    // A guard over an empty set passes for nothing at all.
    const quoted = (Object.keys(CATALOG) as StringKey[]).filter((k) => CATALOG[k].includes('"'));
    expect(quoted.length, "nothing quotes a name — re-anchor this case").toBeGreaterThan(20);
    expect(/[\u201c\u201d]/.test('a \u201cname\u201d')).toBe(true);
    expect(/[\u201c\u201d]/.test('a "name"')).toBe(false);
  });

  it("⚠ and FRENCH is exempt — it uses « », which is correct for the language", () => {
    const fr = languageDef("fr-FR").overlay as Record<string, string>;
    const guillemets = Object.values(fr).filter((v) => v.includes("«"));
    expect(guillemets.length, "French stopped using its own quotation marks").toBeGreaterThan(20);
  });
});

describe("⚠ the catalogue carries no key nothing consumes", () => {
  /**
   * ⚠⚠ **20 s, because this one WALKS THE WHOLE SOURCE TREE** and had crept to
   * 5.1–5.8 s against vitest's 5 s default — so it failed at random, roughly one
   * run in three, with `Test timed out in 5000ms` and no assertion.
   *
   * A test that fails on a timer is worse than a slow one: it reads as a
   * regression in whatever was last touched, and this repo has already lost time
   * to a *varying* failure count that turned out to be the environment. The
   * headroom is deliberate rather than tight — the scan gets slower every time
   * the catalogue or the source grows, and a limit set just above today's number
   * would come back within a month.
   */
  /**
   * Is `k` cited in `hay` as a WHOLE key?
   *
   * ⛔⛔ **`hay.includes(k)` — what this replaced — cannot see an orphan that is
   * a PREFIX of a live key.** `"layer.flag"` is a substring of
   * `"layer.flag.none"`, so an unconsumed `layer.flag` counted as consumed the
   * moment any `layer.flag.*` was used, and this sweep reported it as fine.
   *
   * ⚠ **Measured before changing anything: 132 of the catalogue's 4657 keys are
   * a prefix of another key**, so the sweep was blind on 132 of them — and
   * **0 were actually hiding**, which is why nothing was broken and why this is
   * a latent hole rather than a defect report. A hole with no instance today is
   * still the hole the 133rd key falls into.
   *
   * ⚠ Quoted, because a dotted key can only ever appear quoted: `t("a.b")`,
   * `labelKey: "a.b"`. A key assembled from parts is the `TEMPLATED` case and is
   * excluded above — which is the same split that made the `propBar.opt.*`
   * labels literal rather than built.
   */
  const cited = (hay: string, k: string): boolean =>
    hay.includes(`"${k}"`) || hay.includes(`'${k}'`) || hay.includes(`\`${k}\``);

  /**
   * ⚠⚠ **No per-test timeout: this inherits the 60s GLOBAL, deliberately.**
   *
   * It carried `{ timeout: 20_000 }` and went red on 2026-09-17 under full-suite
   * load — **at 6,023 ms measured in isolation**, so a 3.3x stretch from
   * contention was enough to cross it. The sweep is O(keys x files) and BOTH grow:
   * every catalogue key added moves it, so any ceiling set near the measured time
   * is a ceiling that expires.
   *
   * ⚠ 20s was not wrong when written; it stopped being right without announcing
   * it, which is the shape `vite.config.ts` sets the global to catch. The global
   * is a HANG detector at ~10x this test's real cost — that is the margin wanted,
   * and re-tightening it here would reintroduce exactly this failure.
   */
  it("every key is referenced in source, or built from a declared template", () => {
    /**
     * ⚠ `snap.*` is built as `snap.${kind}.label`, so those keys never appear
     * literally. The prefix is declared here rather than the check being
     * loosened — an undeclared orphan still fails.
     */
    /**
     * ⚠ Keys built from a template never appear literally, and there are two
     * kinds:
     *
     * - **Plural pairs.** `tPlural(base, n)` builds `${base}.one` / `.other`, so
     *   neither is ever written. ⚠ Handled by RULE rather than by listing them —
     *   the first version listed `aperture.set.`, and the very next slice added
     *   `layer.moved.`. A list that grows once per slice is a list that will be
     *   forgotten.
     * - **Enumerated prefixes**, like `snap.${kind}.label`. Those still need
     *   declaring, because nothing in the key says how it was built.
     */
    /**
     * ⚠⚠ **`cmd.` exempts ~304 keys from this check, and that is only
     * acceptable because something STRONGER covers them.**
     *
     * `cmd.<id>.title` is built by `titleKeyFor`, so none of them appears
     * literally under `src/` and every one would read as an orphan. The usual
     * cost of a declared prefix is that the keys inside it stop being checked
     * at all — the failure this very guard was rewritten to avoid.
     *
     * ⚠ It does not apply here: `commandTitle.test.ts` checks BOTH directions
     * against the registry, which is ENUMERABLE. Every migrated command must
     * have a key, and every `cmd.` key must name a command that exists. That is
     * exact, where this check is only "the string appears somewhere".
     * **If that test is ever deleted, this exemption becomes a hole.**
     */
    /**
     * ⚠ `panel.`, `category.` and `group.` join `cmd.` on the same bargain, and
     * the bargain is the only thing that makes any of them acceptable: each is
     * exempted HERE because `shellText.test.ts` checks it BOTH ways against an
     * enumerable source — `ACTIVITY_PANELS`, `COMMAND_CATEGORIES` and
     * `COMMAND_GROUPS`. **Delete that file and these four prefixes become
     * holes.**
     *
     * ⚠ `group.` was added when the ribbon panel captions were migrated, and
     * this guard is what CAUGHT them: 25 keys landed with no literal consumer
     * and it failed on all 25 by name. That is the behaviour the walking
     * rewrite was for — the version that read `i18n/` itself would have passed.
     */
    /**
     * ⚠ Prefixes whose keys are built from a template, so no literal appears in
     * source. `entity.type.` joined them on 2026-08-22: `entityTypeName()`
     * resolves `entity.type.${type}` for EVERY member of the `Entity` union.
     *
     * ⚠⚠ **Every entry here is a hole in this guard**, so the entity types get
     * a check of their own below — the prefix buys silence from the orphan
     * sweep, and something has to say those keys exist and are complete.
     *
     * ⚠ Both sentences said "sixteen" until §7.5b's underlay made it eighteen —
     * the count was written down twice and re-checked neither time. Phrased
     * against the union now, so it cannot go stale again: the completeness check
     * below is `satisfies Record<EntityType, true>`, which the COMPILER keeps
     * exact without anybody maintaining a number.
     */
    // ⚠ `view.preset.` joined 2026-08-26: `presetLabel()` resolves
    //   `view.preset.${v}`. Its patch is `labelTables.test.ts`, which enumerates
    //   from PRESET_VIEWS and also holds the identity/display split apart.
    const TEMPLATED = [
      "snap.",
      "cmd.",
      "panel.",
      "category.",
      "group.",
      "entity.type.",
      "view.preset.",
      "visualStyle.name.",
      // ⚠ `generated.verb.` joined 2026-08-29: `refusalMessage()` resolves
      //   `generated.verb.${verb}` for each `GeneratedVerb`, through `tPlural`,
      //   so both `.one` and `.other` are needed and neither appears literally.
      //   Its patch is the completeness check directly below — this prefix buys
      //   silence from the orphan sweep, and something has to say the six keys
      //   exist.
      "generated.verb.",
      // ⚠ `graph.kind.` joined 2026-09-01: §17's `kindName()` resolves
      //   `graph.kind.${k}` for each `ValueKind`, so no literal appears. Its
      //   patch is the completeness check directly below — this prefix buys
      //   silence from the orphan sweep, and something has to say the eight keys
      //   exist and match the union.
      "graph.kind.",
    ];
    const pluralBase = (k: string) => k.replace(/\.(one|other)$/, "");
    /**
     * ⚠⚠ **Walks the tree rather than naming files** — the first version listed
     * three paths and the very next slice added consumers in two others.
     *
     * ⚠⚠ **AND IT MUST SKIP `i18n/` ITSELF, which the first walking version did
     * not.** `catalog.ts` and `locales.ts` are under `src/`, so every key found
     * its own definition and the guard could never fail. It passed on twelve
     * keys that had no consumer whatsoever — **a guard that cannot fail is worse
     * than no guard, because it is counted as coverage.**
     *
     * ⚠ Caught only because a slice deliberately added keys BEFORE their
     * consumer and the suite stayed green when it had no business doing so.
     */
    const walk = (dir: URL): string[] =>
      (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[])
        .flatMap((e) =>
          e.isDirectory()
            ? e.name === "node_modules" || e.name === "i18n"
              ? []
              : walk(new URL(`${e.name}/`, dir))
            : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
              ? [readFileSync(new URL(e.name, dir), "utf8") as string]
              : [],
        );
    const haystack = walk(new URL("../", import.meta.url)).join("\n");
    const orphans = (Object.keys(CATALOG) as StringKey[]).filter(
      (k) =>
        !TEMPLATED.some((p) => k.startsWith(p)) &&
        !cited(haystack, k) &&
        // A plural pair counts as consumed when its BASE is called.
        !(pluralBase(k) !== k && cited(haystack, pluralBase(k))),
    );
    expect(orphans, "these catalogue keys have no consumer").toEqual([]);
  },
  /**
   * ⚠ 180 s, not the suite's 60 s. This test reads every source file. It takes
   * about 21 s on a quiet machine, and it TIMED OUT twice on 2026-10-07 in full
   * gates while three agents ran their own suites (load average around 70), passing
   * 54/54 when run alone. A timeout is a claim about the worst case, and the
   * worst case here is a loaded gate, not a quiet run.
   */
  180_000);

  /**
   * ⛔⛔ **THE POSITIVE CONTROL FOR `cited`, and it exercises the predicate the
   * sweep actually calls** — not a re-implementation of it. A control that runs
   * a parallel copy of the logic proves the copy.
   *
   * ⚠ The first assertion is the one that matters: it FAILS against
   * `hay.includes(k)`, which is what stood here until 2026-09-11.
   */
  it("⛔ an orphan that is a PREFIX of a live key is still an orphan", () => {
    expect(
      cited('t("layer.flag.none")', "layer.flag"),
      "`hay.includes(k)` says true here — a substring of a longer key read as a " +
        "citation, and the orphan sweep went blind on 132 keys because of it",
    ).toBe(false);

    expect(cited('t("layer.flag")', "layer.flag"), "a real citation must still count").toBe(true);
    expect(cited("labelKey: 'layer.flag'", "layer.flag"), "single quotes count").toBe(true);
    expect(cited("`layer.flag`", "layer.flag"), "backticks count").toBe(true);
    expect(cited('t("other.key")', "layer.flag"), "an absent key is absent").toBe(false);
  });
});

/**
 * ⚠⚠ **The echo slice, which is where the design was next found wanting.**
 * Settings rows are a solved shape; command OUTPUT is not — it interpolates,
 * it counts, and its labels double as typed keywords.
 */
describe("⚠ interpolation", () => {
  it("substitutes by NAME, so a translation may reorder the parts", () => {
    setLanguageSource(() => "fr-FR");
    // French fronts the noun where English fronts the verb. A template literal
    // would have baked English order into the call site.
    expect(t("snapColor.set", { color: "#ffd24a" })).toBe("Couleur du marqueur : #ffd24a.");
  });

  it("⚠ leaves an unfilled placeholder VISIBLE rather than rendering undefined", () => {
    // "undefined" or "" both read as a rendering bug in a language nobody on the
    // team speaks. The brace form names the key that is missing.
    expect(t("snapColor.set", {})).toBe("Snap marker color: {color}.");
  });
});

describe("⚠⚠ plurals — English and French disagree at ZERO", () => {
  it("English: 1 is singular, 0 and 2 are plural", () => {
    resetLanguageSource();
    expect(tPlural("aperture.set", 1)).toBe("Pick aperture: 1 pixel.");
    expect(tPlural("aperture.set", 2)).toBe("Pick aperture: 2 pixels.");
    expect(tPlural("aperture.set", 0)).toBe("Pick aperture: 0 pixels.");
  });

  it("⚠ French: ZERO is SINGULAR, which a hardcoded n===1 would get wrong", () => {
    setLanguageSource(() => "fr-FR");
    expect(tPlural("aperture.set", 1)).toBe("Ouverture d'accrochage : 1 pixel.");
    expect(tPlural("aperture.set", 0)).toBe("Ouverture d'accrochage : 0 pixel.");
    expect(tPlural("aperture.set", 2)).toBe("Ouverture d'accrochage : 2 pixels.");
  });

  it("⚠ the rule lives on the LANGUAGE, so a caller never encodes one", () => {
    // This is what makes adding Polish or Arabic — which need CLDR's five
    // categories — a change to locales.ts and nothing else.
    expect(languageDef("fr-FR").plural).toBeTypeOf("function");
    expect(languageDef("en-US").plural).toBeUndefined();
  });

  /**
   * ⚠⚠ **The settings search count was the rule's first real violation**, and it
   * had shipped: `SettingsPanel` rendered `setting{hits.length === 1 ? "" : "s"}`
   * inline. In English that is correct and always will be, which is why reading
   * the code in English never flags it.
   *
   * ⚠ **ZERO is the count this one shows most.** Every mistyped query returns
   * nothing, so the case English and French disagree about is not an edge — it
   * is the ordinary result of the ordinary mistake.
   */
  it("⚠⚠ the settings search count goes through the rule, in BOTH languages", () => {
    resetLanguageSource();
    expect(tPlural("settings.search.hits", 0, { query: "xyz" })).toBe(
      '0 settings matching "xyz".',
    );
    expect(tPlural("settings.search.hits", 1, { query: "grid" })).toBe(
      '1 setting matching "grid".',
    );

    setLanguageSource(() => "fr-FR");
    // ⚠ SINGULAR at zero. The old inline expression could not express this.
    expect(tPlural("settings.search.hits", 0, { query: "xyz" })).toBe(
      "0 paramètre correspondant à « xyz ».",
    );
    expect(tPlural("settings.search.hits", 2, { query: "grille" })).toBe(
      "2 paramètres correspondant à « grille ».",
    );
  });

  it("⚠ and no settings-panel string is left doing its own pluralisation", () => {
    // Anchored on the SHAPE of the defect rather than on the one string that
    // had it — `length === 1 ? "" : "s"` and its variants — because the next
    // one will be a different noun in a different component.
    const src = readFileSync(new URL("../ui/SettingsPanel.tsx", import.meta.url), "utf8") as string;
    const offenders = stripComments(src)
      .split("\n")
      .filter((l) => /\.length\s*===\s*1\s*\?/.test(l) || /\?\s*""\s*:\s*"s"/.test(l))
      .map((l) => l.trim());
    expect(offenders, "these hardcode English pluralisation — use tPlural").toEqual([]);
  });
});

describe("⚠⚠ a prompt KEYWORD is typed input, so it never translates", () => {
  /**
   * The bug this slice found, and the repair that was also wrong.
   *
   * `snap.*.label` is what `OSNAPS` prompts with AND matches on. Translating it
   * made British offer *"Centre"* and refuse `Center` — `ctx.getString` matches
   * against its own `keywords` array before any command code runs.
   *
   * ⚠ **Offering both forms was the obvious repair and is worse**: English and
   * British differ on one word, French on nearly all, so a French drafter would
   * face twenty-four keywords for twelve snaps.
   *
   * ⚠ **The old guard could not see any of it** — it asserted the CANONICAL
   * label was "Center", which stayed true while British rendered otherwise. A
   * canonical-only check cannot see an overlay. This one reads the SOURCE, where
   * the decision now lives.
   */
  it("OSNAPS builds its keyword list from the canonical, not the active language", () => {
    const src = readFileSync(
      new URL("../commands/settings/osnapTypesCommand.ts", import.meta.url),
      "utf8",
    ) as string;
    // Anchored on the CALL that builds the list, not on a name appearing anywhere.
    expect(src).toContain("keywords: [...SNAP_TIER_ORDER.map(keywordFor)");
    expect(src).toContain("tIn(DEFAULT_LANGUAGE,");
    // And the translated label must NOT be what matching compares against.
    expect(src).not.toContain("ty.label.toLowerCase() === want");
  });

  it("⚠ the canonical keyword is stable in every language", () => {
    for (const l of LANGUAGES) {
      expect(tIn(DEFAULT_LANGUAGE, "snap.center.label"), l.tag).toBe("Center");
    }
  });

  it("⚠ but the DISPLAY name still translates — that is the whole point", () => {
    expect(tIn("fr-FR", "snap.endpoint.label")).toBe("Extrémité");
    expect(tIn("en-GB", "snap.center.label")).toBe("Centre");
  });
});
