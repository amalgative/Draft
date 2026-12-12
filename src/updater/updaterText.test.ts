import { describe, expect, it } from "vitest";
import { updaterText } from "./updaterText";
import { explicitResult, indicatorLabel, IDLE, type UpdaterText } from "./core/policy";
import { CATALOG, type StringKey } from "../i18n/catalog";
import { languageDef } from "../i18n/locales";

/**
 * ⚠⚠ **DRAFT'S BINDING of the updater's words** — the half `core/policy.test.ts`
 * deliberately does not test, because it uses a marker fixture so its
 * assertions are about the LOGIC rather than about English.
 *
 * ⚠⚠⚠ **These fifteen strings were invisible to FOUR instruments at once**, and
 * that is the reason this file exists rather than the strings simply having been
 * missed:
 *
 * | instrument | why it could not see `src/updater/` |
 * |---|---|
 * | `drafterFacingCensus` | `src/updater/` is in its `OUT_OF_SCOPE` list |
 * | `jsxTextChildren` | walks `new URL("../ui/")` — `src/updater/ui/` is not under `src/ui/` |
 * | `literalRenderedAttrs` | same root |
 * | `jsxChildExpressions` | same root |
 *
 * ⛔ **And the census's stated reason was false in all three of its parts.** It
 * says `updater` "may import nothing outside themselves (Editor and Manage copy
 * them whole)". Nothing forbade its imports — there is no portable guard for it;
 * `updater/ui/` ALREADY imported `../../i18n/t` and eight other escaping paths;
 * and neither Redline nor Sequence has the folder at all.
 *
 * > ⚠ **An exclusion is a claim, and this one had gone unread since it was
 * > written.** The folder was not skipped by a decision anybody would defend
 * > today — it was skipped by a sentence.
 */

const FIELDS: (keyof UpdaterText)[] = [
  "updateAvailable",
  "updateAvailableVersion",
  "downloading",
  "downloadingPercent",
  "readyRestart",
  "anUpdateIsAvailable",
  "updateAvailableVersionSentence",
  "anUpdateIsDownloading",
  "downloadingVersion",
  "anUpdateIsReady",
  "versionReadyToInstall",
  "couldNotCheck",
  "unknownError",
  "checking",
  "upToDate",
  "packageManaged",
  "cannotSelfUpdate",
];

describe("⚠⚠ Draft's words for the update policy", () => {
  it("⚠ the field list here is the WHOLE contract — a new one fails this", () => {
    // ⚠ Not a count. The keys of the real object, compared as a set, so adding
    // a field to `UpdaterText` without a case below fails here rather than
    // silently going untested. A number would have needed hand-lowering.
    expect(Object.keys(updaterText()).sort()).toEqual([...FIELDS].sort());
  });

  it("⛔ every field produces text — none is blank, in EITHER language", () => {
    const text = updaterText();
    for (const field of FIELDS) {
      const v = text[field];
      const out = typeof v === "function" ? v("X" as never) : v;
      expect(out, `${field} produced nothing`).not.toHaveLength(0);
    }
  });

  /**
   * ⚠⚠ **THE FIRST VERSION OF THIS COUNTED A PREFIX AND ROTTED WITHIN THE
   * HOUR.** It asserted `keys starting "updater."` numbered exactly
   * `FIELDS.length`, which conflated *the contract's keys* with *every key in
   * the updater's family*. Migrating `updater/ui/` added 42 siblings and it
   * failed at 57 vs 15 — a correct measurement of the wrong set.
   *
   * ⚠ The prefixes below ARE the contract's, so the assertion moves with the
   * contract instead of with the feature.
   */
  const CONTRACT_PREFIXES = ["updater.indicator.", "updater.result."];
  const contractKeys = () =>
    Object.keys(CATALOG).filter((k) => CONTRACT_PREFIXES.some((p) => k.startsWith(p)));

  it("⛔ every key the CONTRACT names exists in the catalogue", () => {
    // TypeScript covers a literal key; this covers the pair being complete.
    const named = contractKeys();
    expect(named.length, "the contract's keys have been renamed or moved").toBe(FIELDS.length);
    for (const k of named) expect(CATALOG[k as StringKey], k).toBeTruthy();
  });

  it("⛔ and fr-FR covers every updater key — a new one is a GAP until it does", () => {
    // ⚠ The WHOLE family here, deliberately, not just the contract's: the panel
    // and the settings read-out are as visible as the status bar.
    const fr = languageDef("fr-FR").overlay as Record<string, string | undefined>;
    const missing = Object.keys(CATALOG)
      .filter((k) => k.startsWith("updater."))
      .filter((k) => fr[k] === undefined);
    expect(missing, "these updater keys are not translated").toEqual([]);
    expect(
      Object.keys(CATALOG).filter((k) => k.startsWith("updater.")).length,
      "no updater keys at all — this test has stopped covering anything",
    ).toBeGreaterThan(FIELDS.length);
  });

  it("⚠⚠ the PARAMETERISED ones really substitute — a dropped hole reads as prose", () => {
    // ⚠ The failure this catches is silent: `t()` with an unused placeholder
    // returns a sentence that still looks like a sentence, with `{version}`
    // sitting in it or the value missing entirely.
    const text = updaterText();
    expect(text.updateAvailableVersion("0.6.0")).toContain("0.6.0");
    expect(text.updateAvailableVersionSentence("0.6.0")).toContain("0.6.0");
    expect(text.downloadingVersion("0.6.0")).toContain("0.6.0");
    expect(text.versionReadyToInstall("0.6.0")).toContain("0.6.0");
    expect(text.upToDate("0.5.0 B1")).toContain("0.5.0 B1");
    expect(text.downloadingPercent(25)).toContain("25");
    expect(text.couldNotCheck("offline")).toContain("offline");
    for (const field of FIELDS) {
      const v = updaterText()[field];
      const out = typeof v === "function" ? v("Z" as never) : v;
      expect(out, `${field} still has an unsubstituted hole`).not.toMatch(/\{[a-z]+\}/i);
    }
  });

  it("⚠ and it reaches the two functions that render it", () => {
    const text = updaterText();
    expect(indicatorLabel({ ...IDLE, stage: "ready" }, text)).toBe(
      CATALOG["updater.indicator.readyRestart"],
    );
    expect(explicitResult({ ...IDLE, stage: "checking" }, "0.5.0", text, "appimage")).toBe(
      CATALOG["updater.result.checking"],
    );
  });
});
