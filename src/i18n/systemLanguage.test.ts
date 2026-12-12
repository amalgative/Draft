import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LANGUAGE, LANGUAGES, isPreview, systemLanguage, type LanguageDef } from "./locales";

/**
 * ⚠⚠⚠ **THE MACHINE'S LANGUAGE, AND ONLY IF WE OFFER IT.**
 *
 * The stored default was the constant `en-US` and nothing read the operating
 * system. That is a TRAP rather than an inconvenience, because of the order the
 * application starts in: **`LicenseGate` wraps everything in `main.tsx`**, so a
 * French drafter on a French machine booted into English, met a legal agreement
 * in English, and could not reach the language chooser — it is in Settings,
 * behind that gate.
 *
 * ⚠ Two rules do the work, and both are here because getting either wrong is
 * worse than not detecting at all:
 *
 * - **Only an OFFERED language.** Choosing a language the catalogue does not
 *   cover would ship a half-translated application to whoever's machine happens
 *   to name it — `effectiveLanguage`'s withdrawn-language bug through a
 *   different door.
 * - **The default wins its own base.** `en-AU` must be `en-US` and not
 *   whichever English `LANGUAGES` happens to list first, or reordering that
 *   array silently changes what a machine boots into.
 */

const withNavigator = (languages: readonly string[] | undefined, language?: string) => {
  vi.stubGlobal("navigator", { languages, language });
};

afterEach(() => vi.unstubAllGlobals());

describe("⚠⚠ the machine's language is used only when we offer it", () => {
  it("⚠ the fixture matches reality — en-GB is offered", () => {
    // ⚠ If this flips, the exact-match case below stops testing what it says.
    const gb = LANGUAGES.find((l) => l.tag === "en-GB");
    expect(gb?.offered, "en-GB must be offered for the exact-match case").not.toBe(false);
  });

  /**
   * ⚠⚠ **A REAL held-back language exists again**, so detection has something
   * to refuse besides the synthetic one below. Five languages are packaged and
   * held back — two scaffolds with empty overlays, and (since 2026-09-24) three
   * complete drafts awaiting native review — and a German machine must NOT be
   * handed a German nobody who speaks German has read.
   *
   * ⚠ This is the case the synthetic one was standing in for during the hour
   * when nothing was held back. Both are kept: this proves the real set behaves,
   * the synthetic proves the RULE, and the rule outlives any particular set.
   *
   * ⚠⚠ **Since 2026-10-02 the five are PREVIEWS, not held back** — offered, and
   * still unreviewed. The sentence this case is named for did not change, so
   * it now takes both: a German machine gets English whether German is held
   * back or a preview the drafter has not chosen. Without the second half the
   * case would have gone vacuous on the day it mattered most.
   */
  it("⛔⛔ a machine set to a HELD-BACK or PREVIEW language gets English, not an unreviewed German", () => {
    const scaffolds = LANGUAGES.filter((l) => l.offered === false || isPreview(l));
    expect(scaffolds.length, "nothing held back or in preview — this case tests nothing").toBeGreaterThan(0);
    for (const l of scaffolds) {
      withNavigator([l.tag]);
      expect(systemLanguage(), `${l.tag} was detected and offered while untranslated`).toBe(
        DEFAULT_LANGUAGE,
      );
    }
  });

  it("takes an exact offered tag", () => {
    withNavigator(["en-GB"]);
    expect(systemLanguage()).toBe("en-GB");
  });

  it("⛔ a German machine gets English — German is a preview, and a preview is opted into", () => {
    withNavigator(["de-DE", "de"]);
    expect(systemLanguage()).toBe(DEFAULT_LANGUAGE);
  });

  /**
   * ⚠⚠⚠ **AGAINST A SYNTHETIC LANGUAGE, AND IT HAS TO BE.**
   *
   * This case used to point at `fr-FR`, the one real language held at
   * `offered: false`. **French was offered on 2026-08-28, so nothing in
   * `LANGUAGES` is unoffered any more** — and the rule this asserts lost its
   * only subject.
   *
   * ⚠ Deleting the case was the obvious move and the wrong one: the mechanism
   * would then be unguarded for the next incomplete language, which is exactly
   * what `offered` exists to prevent. **A guard whose subject shipped is not a
   * guard that is finished.** So `systemLanguage` takes the language list as a
   * parameter and this injects one, which keeps the rule tested for as long as
   * the rule exists rather than for as long as a particular language is held back.
   */
  it("⛔⛔ refuses an UNOFFERED language even though the catalogue covers it", () => {
    const HELD_BACK: LanguageDef = {
      tag: "en-GB", // any tag; what matters is the flag
      endonym: "Synthetic",
      offered: false,
      overlay: {},
    };
    withNavigator(["en-GB"]);
    expect(
      systemLanguage([HELD_BACK]),
      "detection offered a language that is held back — it must not be that door",
    ).toBe(DEFAULT_LANGUAGE);
    // ⚠ And the control: the SAME tag, offered, is taken. Without this the case
    // would pass on a typo in the tag rather than on the flag.
    expect(systemLanguage([{ ...HELD_BACK, offered: true }])).toBe("en-GB");
  });

  it("⚠ the DEFAULT wins its own base — en-AU is en-US, not list order", () => {
    withNavigator(["en-AU"]);
    expect(systemLanguage()).toBe(DEFAULT_LANGUAGE);
  });

  it("⚠ walks the whole preference list, in order", () => {
    withNavigator(["de-DE", "en-GB", "en-US"]);
    expect(systemLanguage()).toBe("en-GB");
  });

  it("falls back to `language` when `languages` is absent", () => {
    withNavigator(undefined, "en-GB");
    expect(systemLanguage()).toBe("en-GB");
  });

  it("⚠ and survives having no navigator at all — the test runner, and SSR", () => {
    vi.stubGlobal("navigator", undefined);
    expect(systemLanguage()).toBe(DEFAULT_LANGUAGE);
  });

  it("⚠ an empty or junk tag is not a crash", () => {
    withNavigator(["", "   ", "!!"]);
    expect(systemLanguage()).toBe(DEFAULT_LANGUAGE);
  });
});
