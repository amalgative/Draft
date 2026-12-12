import { afterEach, describe, expect, it } from "vitest";
import { resetLanguageSource, setLanguageSource } from "./t";
import { licenseText, openLicenceText, reportText } from "../ui/licenseText";
import {
  DEFAULT_LICENSE_TEXT,
  DEFAULT_OPEN_LICENCE_TEXT,
  DEFAULT_REPORT_TEXT,
  type LicenseText,
} from "../licensing/core/text";
import { draftHost } from "../licensing/draftHost";

afterEach(resetLanguageSource);

/**
 * ⚠⚠⚠ **DRAFT'S CANONICAL ENGLISH FOR THE LICENCE SURFACES MUST BE THE MODULE'S.**
 *
 * `src/licensing/` is VENDORED from `amalgative-support/licence` and ships
 * `DEFAULT_LICENSE_TEXT` — the English that Redline and Sequence render, because
 * they supply no `text` at all. Draft supplies its own, built from the
 * catalogue, so that it can be translated.
 *
 * **Nothing else holds the two together.** A key reworded in `catalog.ts` — a
 * tidy-up, a typo fix, a "clearer" sentence — would make Draft's licence gate
 * say something different from the other two applications' while every test in
 * three repositories stayed green. This is `plotDrift`'s argument applied to a
 * seam that is not a file copy: **an unguarded pair of texts looks exactly like
 * a pair that agrees.**
 *
 * ## ⚠ Which direction a failure means
 *
 * - **A wording improvement belongs UPSTREAM**, in `amalgative-support/licence`, then
 *   `node tools/sync.mjs`, then the catalogue. All three apps move together.
 * - **A catalogue-only change is the bug this catches.** Draft is not the owner
 *   of this text; it is one of three renderers of it.
 *
 * ⚠ It compares under `en-US`, the canonical. The FRENCH is expected to differ —
 * that is the entire point of the contract — so this says nothing about it;
 * `i18n.test.ts` owns whether fr-FR covers the keys.
 */

/** Sample arguments per function field, so a function can be compared too. */
const SAMPLES: Record<string, unknown[]> = {
  agreementSubtitle: [{ display: "0.6.2 B", effectiveDate: "2026-09-14", releasedOn: "2026-09-25" }],
  expiredBody: [{ product: "Amalgative Draft", display: "0.5.0 B1", date: "18 August 2026" }],
  iHaveRead: ["Amalgative Draft"],
  storedOnThisComputer: ["Amalgative Draft"],
  willClose: ["Amalgative Draft"],
  declineBody: ["Amalgative Draft"],
  closeProduct: ["Amalgative Draft"],
  updateDownloading: ["Amalgative Draft"],
  alreadyCurrent: ["Amalgative Draft"],
  freeOfCharge: ["Amalgative Draft"],
  couldNotCheckWhy: ["the feed timed out"],
  nothingMatches: ["zlib"],
  acceptedBy: ["18 August 2026", "alice", "0.5.0"],
  acceptedOn: ["18 August 2026", "0.5.0"],
  expiresInDays: [7, "Amalgative Draft"],
  noticesIntro: ["Amalgative Draft", 412],
  expiresInLabel: [7],
};

const render = (text: LicenseText, key: string): unknown => {
  const v = (text as unknown as Record<string, unknown>)[key];
  if (typeof v !== "function") return v;
  const args = SAMPLES[key];
  // ⚠ A field added upstream with no sample here fails LOUDLY rather than being
  // skipped — a comparison that quietly covers less is the thing this guards.
  if (!args) return `NO SAMPLE ARGS for ${key} — add one to SAMPLES`;
  return (v as (...a: unknown[]) => string)(...args);
};

describe("⚠⚠ Draft's licence English is the vendored module's", () => {
  it("⚠ the contract really is being walked, and every field has a sample", () => {
    const keys = Object.keys(DEFAULT_LICENSE_TEXT);
    expect(keys.length, "the contract has collapsed").toBeGreaterThan(60);
    const fns = keys.filter(
      (k) => typeof (DEFAULT_LICENSE_TEXT as unknown as Record<string, unknown>)[k] === "function",
    );
    expect(fns.length, "no function fields found — the walk is wrong").toBeGreaterThan(10);
    expect(
      fns.filter((k) => !SAMPLES[k]),
      "these function fields are compared with nothing — add sample arguments",
    ).toEqual([]);
  });

  it("⚠⚠ every field renders the SAME English as `DEFAULT_LICENSE_TEXT`", () => {
    setLanguageSource(() => "en-US");
    const mine = licenseText();
    const differ: string[] = [];
    for (const key of Object.keys(DEFAULT_LICENSE_TEXT)) {
      // ⛔ `locale` is Draft's own — it follows the chosen language and the
      // module's default is the `en-GB` nobody chose. It is the one field that
      // is SUPPOSED to differ.
      if (key === "locale") continue;
      const a = render(DEFAULT_LICENSE_TEXT, key);
      const b = render(mine, key);
      if (a !== b) differ.push(`${key}\n    module: ${String(a)}\n    draft:  ${String(b)}`);
    }
    expect(
      differ,
      "Draft's catalogue has drifted from the vendored module. ⚠ A wording change belongs " +
        "UPSTREAM in `amalgative-support/licence`, then `node licence/tools/sync.mjs`, then the catalogue — all " +
        "three apps move together. Changing only the catalogue makes Draft's licence gate say " +
        "something Redline and Sequence do not",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **SAMPLES CARRIES ONE ARGUMENT LIST PER FIELD, so the sweep above compares
   * `acceptedBy` with a NON-date version only — and a revision date is now the
   * NORMAL case.** The module branches on the shape of the string: a date reads
   * "agreement revised 2026-09-14", an old app-style number reads "agreement
   * version 0.7.0". One sample can only ever see one of those.
   *
   * ⚠⚠ That is not hypothetical. Matching the module by writing the literal
   * "agreement version {version}" into the catalogue passes the sweep above
   * completely, and renders "agreement version 2026-09-14" — naming a revision
   * date as a version number, in the case that happens every time from now on.
   * The sampled branch was the one that no longer occurs.
   */
  it("⚠⚠ BOTH revision phrasings match the module, not just the sampled one", () => {
    setLanguageSource(() => "en-US");
    const mine = licenseText();
    for (const version of ["2026-09-14", "0.7.0"]) {
      expect(
        mine.acceptedOn("18 August 2026", version),
        `acceptedOn drifted for version ${version}`,
      ).toBe(DEFAULT_LICENSE_TEXT.acceptedOn("18 August 2026", version));
      expect(
        mine.acceptedBy("18 August 2026", "alice", version),
        `acceptedBy drifted for version ${version}`,
      ).toBe(DEFAULT_LICENSE_TEXT.acceptedBy("18 August 2026", "alice", version));
    }
  });

  /**
   * ⚠⚠ The same one-sample hole for `agreementSubtitle`: the sweep sees a RELEASED build
   * only, and the unreleased branch is a second catalogue key. Owner's wording, 2026-09-27:
   * "0.6.2 B (released 2026-09-25) · Beta license agreement, text revised 2026-09-14".
   */
  it("⚠⚠ the agreement subtitle matches the module released AND unreleased, and says the owner's words", () => {
    setLanguageSource(() => "en-US");
    const mine = licenseText();
    for (const releasedOn of ["2026-09-25", null]) {
      const of = { display: "0.6.2 B", effectiveDate: "2026-09-14", releasedOn };
      expect(mine.agreementSubtitle(of), `agreementSubtitle drifted for releasedOn ${releasedOn}`).toBe(
        DEFAULT_LICENSE_TEXT.agreementSubtitle(of),
      );
    }
    expect(mine.agreementSubtitle({ display: "0.6.2 B", effectiveDate: "2026-09-14", releasedOn: "2026-09-25" })).toBe(
      "0.6.2 B (released 2026-09-25) · Beta license agreement, text revised 2026-09-14",
    );
    setLanguageSource(() => "fr-FR");
    const fr = licenseText();
    const released = fr.agreementSubtitle({ display: "0.6.2 B", effectiveDate: "2026-09-14", releasedOn: "2026-09-25" });
    const unreleased = fr.agreementSubtitle({ display: "0.6.2 B", effectiveDate: "2026-09-14", releasedOn: null });
    expect(released, "French names the release date").toContain("2026-09-25");
    expect(unreleased, "an unreleased build claims no release day, in French too").not.toContain("publiée");
    expect(`${released} ${unreleased}`, "a placeholder was left unfilled").not.toMatch(/\{\w+\}/);
  });

  /**
   * ⚠ And the French must branch too. Draft cannot call the module's
   * `agreementRevision` — it hard-codes English — so the branch is duplicated in
   * `licenseText.ts`, and a duplicated branch is one that can be half-translated.
   */
  it("⚠⚠ French translates BOTH phrasings, not just the carrier sentence", () => {
    setLanguageSource(() => "fr-FR");
    const fr = licenseText();
    const dated = fr.acceptedOn("18 août 2026", "2026-09-14");
    const numbered = fr.acceptedOn("18 août 2026", "0.7.0");
    expect(dated, "the revision-date phrasing is still English").not.toContain("agreement");
    expect(numbered, "the version-number phrasing is still English").not.toContain("agreement");
    expect(dated, "both branches render the same — the shape test is not firing").not.toBe(numbered);
  });

  it("⚠ and the French really is different — the contract is doing something", () => {
    setLanguageSource(() => "fr-FR");
    const fr = licenseText();
    // ⚠ Not every field: `Version` and `Licence` are the same word in French.
    // A handful of unmistakable ones is the honest check.
    expect(fr.decline).not.toBe(DEFAULT_LICENSE_TEXT.decline);
    expect(fr.quit).not.toBe(DEFAULT_LICENSE_TEXT.quit);
    expect(fr.agreeAndContinue).not.toBe(DEFAULT_LICENSE_TEXT.agreeAndContinue);
    expect(fr.locale, "the date locale follows the language too").toBe("fr-FR");
  });
});

/**
 * ⚠⚠ **The module's two OTHER contracts, held the same way** (added 2026-10-13, when Draft began
 * supplying them for its move to open source). `OpenLicenceText` is what an open product's Help ▸
 * License, About and Settings ▸ License show; `ReportText` is Help's report items, the GitHub one
 * among them. Without Draft's own, a French About box would carry an English licence line — and
 * with Draft's own and no guard, a reworded key would make Draft's licence surfaces say something
 * Sequence's do not.
 */
describe("⚠⚠ Draft's open-licence and report English is the vendored module's", () => {
  const OPEN_SAMPLES: Record<string, unknown[]> = {
    licenceSubtitle: [{ product: "Amalgative Draft", display: "0.6.6 B", name: "Apache License 2.0 (Apache-2.0)" }],
    withoutWarranty: ["Amalgative Draft"],
  };
  const renderOf = (text: object, key: string, samples: Record<string, unknown[]>): unknown => {
    const v = (text as Record<string, unknown>)[key];
    if (typeof v !== "function") return v;
    const args = samples[key];
    if (!args) return `NO SAMPLE ARGS for ${key} — add one`;
    return (v as (...a: unknown[]) => string)(...args);
  };
  const compare = (mod: object, mine: object, samples: Record<string, unknown[]>): string[] =>
    Object.keys(mod)
      .map((k) => [k, renderOf(mod, k, samples), renderOf(mine, k, samples)] as const)
      .filter(([, a, b]) => a !== b)
      .map(([k, a, b]) => `${k}\n    module: ${String(a)}\n    draft:  ${String(b)}`);

  it("⚠ both contracts are really walked — vacuity first", () => {
    expect(Object.keys(DEFAULT_OPEN_LICENCE_TEXT).length).toBeGreaterThan(6);
    expect(Object.keys(DEFAULT_REPORT_TEXT).length).toBeGreaterThan(3);
    // ⚠ Same field set on both sides, or a field Draft forgot would be compared with nothing.
    expect(Object.keys(openLicenceText()).sort()).toEqual(Object.keys(DEFAULT_OPEN_LICENCE_TEXT).sort());
    expect(Object.keys(reportText()).sort()).toEqual(Object.keys(DEFAULT_REPORT_TEXT).sort());
  });

  it("⚠⚠ every field renders the module's English", () => {
    setLanguageSource(() => "en-US");
    expect(compare(DEFAULT_OPEN_LICENCE_TEXT, openLicenceText(), OPEN_SAMPLES), "OpenLicenceText drifted").toEqual([]);
    expect(compare(DEFAULT_REPORT_TEXT, reportText(), {}), "ReportText drifted").toEqual([]);
  });

  it("⛔ draftHost really supplies them — a builder nobody calls renders nothing", () => {
    setLanguageSource(() => "fr-FR");
    expect(draftHost.openText?.readTheLicence).toBe("Lire la licence");
    expect(draftHost.reportText?.openIssueOnGitHub).toBe("Ouvrir un ticket sur GitHub…");
  });

  it("⚠ en-GB spells it licence, and French is French — the contracts are doing something", () => {
    setLanguageSource(() => "en-GB");
    expect(openLicenceText().readTheLicence).toBe("Read the licence");
    expect(openLicenceText().withoutWarranty("Amalgative Draft")).toContain("The licence sets out");
    setLanguageSource(() => "fr-FR");
    const fr = openLicenceText();
    expect(fr.saveLicenceCopy).not.toBe(DEFAULT_OPEN_LICENCE_TEXT.saveLicenceCopy);
    expect(fr.withoutWarranty("Amalgative Draft")).toMatch(/^Amalgative Draft est un logiciel libre/);
    expect(reportText().githubIsPublic).not.toBe(DEFAULT_REPORT_TEXT.githubIsPublic);
  });

  /** ⚠ A preview language never reaches a licence surface: `reviewedLanguage`, as for `LicenseText`. */
  it("⚠ a preview language gets the English, as every other licence surface does", () => {
    setLanguageSource(() => "de-DE");
    expect(openLicenceText().readTheLicence).toBe(DEFAULT_OPEN_LICENCE_TEXT.readTheLicence);
    expect(reportText().heading).toBe(DEFAULT_REPORT_TEXT.heading);
  });
});
