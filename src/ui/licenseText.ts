import { t, tPlural, currentLanguage, inLanguage } from "../i18n/t";
import { reviewedLanguage } from "../i18n/localeMeta";
import type { LicenseText, OpenLicenceText, ReportText } from "../licensing/core/text";

/**
 * ⚠⚠⚠ **DRAFT'S WORDS FOR THE VENDORED LICENCE MODULE — the ONE producer.**
 *
 * `src/licensing/` is vendored from `amalgative-support/licence` and may not reach a
 * catalogue; its `LicenseText` contract is how an application supplies words.
 * Redline and Sequence supply none and get the module's English.
 *
 * ⚠⚠ **These surfaces render BEFORE anything else in the application.**
 * `LicenseGate` wraps everything in `main.tsx`, so a reader who does not read
 * English met a legal agreement with no way past it — Settings, and the language
 * chooser in it, are behind that gate.
 *
 * ⛔ **The agreement TEXT is not here.** Acceptance is recorded against its
 * `sha256`, so a translation forces re-consent, and it carries no
 * governing-language clause. It was ruled 2026-08-28 that the English text is the
 * agreement; `licence.agreementIsEnglish` says so on the page.
 *
 * ⚠ NOT memoised — `t()` resolves against the current language on each call, and
 * a frozen object would leave the gate in the language the app booted in.
 * `licenseTextDrift.test.ts` holds this English identical to the module's own.
 */
/**
 * ⚠⚠ **TWO PHRASINGS, AND THE MODULE HARD-CODES ENGLISH FOR BOTH.**
 *
 * Since 2026-09-14 the agreement is identified by its revision DATE. A record
 * made before then carries the old app-style number ("0.7.0"), which is named
 * honestly rather than called a revision it is not — so the vendored module
 * branches on the shape of the string. Draft has to branch too: calling the
 * module's `agreementRevision` would put English inside a French sentence, and
 * the only sample the drift guard carries is a NON-date one, so that mistake
 * would have passed the comparison that exists to catch it.
 */
const agreementRevision = (version: string): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(version)
    ? t("license.agreementRevised", { version })
    : t("license.agreementVersion", { version });

/**
 * ⚠⚠⚠ **NEVER IN A PREVIEW LANGUAGE** (ruled 2026-10-02): the agreement is
 * offered only in fully reviewed languages, so with a machine-drafted preview
 * chosen every licence text reads in English — `reviewedLanguage()`.
 *
 * ⚠⚠ **The FUNCTION fields are pinned too, and they are the easy half to
 * miss.** `iHaveRead`, `expiresInDays` and the rest run when the gate RENDERS,
 * long after this returns — pinning only the build would have left every
 * sentence with a product name in it in German.
 */
export function licenseText(): LicenseText {
  return pinnedToReviewed(licenseTextNow);
}

/**
 * ⚠ The module's two OTHER contracts, under the same rule: an open product's words
 * (`OpenLicenceText` — Help ▸ License, About's licence line, Settings ▸ License) and Help's report
 * items (`ReportText`). Separate contracts upstream so a beta application's catalogue owed them
 * nothing; Draft supplies them because it is open source from 0.6.6 (ruled 2026-10-10), and a
 * licence line in English inside a French About box is the half-translated surface the
 * all-or-nothing rule exists to prevent.
 */
export function openLicenceText(): OpenLicenceText {
  return pinnedToReviewed(openLicenceTextNow);
}

export function reportText(): ReportText {
  return pinnedToReviewed(reportTextNow);
}

/** Built in the reviewed language, with every FUNCTION field pinned to it too — see above. */
function pinnedToReviewed<T>(build: () => T): T {
  const tag = reviewedLanguage(currentLanguage());
  const built = inLanguage(tag, build) as unknown as Record<string, unknown>;
  const pinned: Record<string, unknown> = {};
  for (const [field, v] of Object.entries(built)) {
    pinned[field] =
      typeof v === "function"
        ? (...args: unknown[]) => inLanguage(tag, () => (v as (...a: unknown[]) => unknown)(...args))
        : v;
  }
  return pinned as unknown as T;
}

function openLicenceTextNow(): OpenLicenceText {
  return {
    licenceTitle: t("license.open.licenceTitle"),
    licenceSubtitle: (of: { product: string; display: string; name: string }) =>
      t("license.open.licenceSubtitle", { ...of }),
    licenceLabel: t("license.open.licenceLabel"),
    withoutWarranty: (product: string) => t("license.open.withoutWarranty", { product }),
    readTheLicence: t("license.open.readTheLicence"),
    readTheLicenceEllipsis: t("license.open.readTheLicenceEllipsis"),
    saveLicenceCopy: t("license.open.saveLicenceCopy"),
    back: t("license.open.back"),
    supportHeading: t("license.open.supportHeading"),
  };
}

function reportTextNow(): ReportText {
  return {
    heading: t("license.report.heading"),
    reportIssue: t("license.report.reportIssue"),
    requestFeature: t("license.report.requestFeature"),
    openIssueOnGitHub: t("license.report.openIssueOnGitHub"),
    githubIsPublic: t("license.report.githubIsPublic"),
  };
}

function licenseTextNow(): LicenseText {
  return {
    /**
     * ⚠⚠ The DATE locale, not a drawing number. Drawing numbers never
     * localise (`numbersAndDates.test.ts`); a date on a legal record does.
     */
    locale: currentLanguage(),
    agreementAria: t("license.agreementAria"),
    scrollToEndFirst: t("license.scrollToEndFirst"),
    optionalLegend: t("license.optionalLegend"),
    nameLabel: t("license.nameLabel"),
    emailLabel: t("license.emailLabel"),
    saveACopy: t("license.saveACopy"),
    decline: t("license.decline"),
    agreeAndContinue: t("license.agreeAndContinue"),
    agreementIsEnglish: t("license.agreementIsEnglish"),
    installAgainAnyTime: t("license.installAgainAnyTime"),
    backToTheAgreement: t("license.backToTheAgreement"),
    expiredTitle: t("license.expiredTitle"),
    workNotAffected: t("license.workNotAffected"),
    workNotAffectedBody: t("license.workNotAffectedBody"),
    checking: t("license.checking"),
    checkForCurrentBuild: t("license.checkForCurrentBuild"),
    downloadCurrentBuild: t("license.downloadCurrentBuild"),
    orGoTo: t("license.orGoTo"),
    saveAgreementCopy: t("license.saveAgreementCopy"),
    quit: t("license.quit"),
    updateNow: t("license.updateNow"),
    dismiss: t("license.dismiss"),
    checkingForNewer: t("license.checkingForNewer"),
    noNewerBuildExpired: t("license.noNewerBuildExpired"),
    couldNotCheck: t("license.couldNotCheck"),
    useDownloadLinkBelow: t("license.useDownloadLinkBelow"),
    notYetAccepted: t("license.notYetAccepted"),
    buildLabel: t("license.buildLabel"),
    releasedLabel: t("license.releasedLabel"),
    // ⚠ Shown INSTEAD of `releasedLabel` on a build that was never released — the
    // vendored dialog picks between them on `isReleased`.
    builtLabel: t("license.builtLabel"),
    platformLabel: t("license.platformLabel"),
    expiresLabel: t("license.expiresLabel"),
    agreementLabel: t("license.agreementLabel"),
    copyThisLine: t("license.copyThisLine"),
    acknowledgements: t("license.acknowledgements"),
    noticesFailed: t("license.noticesFailed"),
    loading: t("license.loading"),
    filterPlaceholder: t("license.filterPlaceholder"),
    filterAria: t("license.filterAria"),
    eulaTitle: t("license.eulaTitle"),
    close: t("license.close"),
    thisBuild: t("license.thisBuild"),
    versionLabel: t("license.versionLabel"),
    updateSoon: t("license.updateSoon"),
    buildHasExpired: t("license.buildHasExpired"),
    betaExpiryNote: t("license.betaExpiryNote"),
    agreementHeading: t("license.agreementHeading"),
    reading: t("license.reading"),
    statusLabel: t("license.statusLabel"),
    neverSentNote: t("license.neverSentNote"),
    saveAgreementCopyEllipsis: t("license.saveAgreementCopyEllipsis"),
    licenseHeading: t("license.licenseHeading"),
    contributionsNote: t("license.contributionsNote"),
    supportDevelopment: t("license.supportDevelopment"),
    whereThisIsStored: t("license.whereThisIsStored"),
    agreementSubtitle: ({ display, effectiveDate, releasedOn }: { display: string; effectiveDate: string; releasedOn: string | null }) =>
      releasedOn === null
        ? t("license.agreementSubtitleUnreleased", { display, effectiveDate })
        : t("license.agreementSubtitle", { display, effectiveDate, releasedOn }),
    iHaveRead: (product: string) => t("license.iHaveRead", { product }),
    storedOnThisComputer: (product: string) => t("license.storedOnThisComputer", { product }),
    willClose: (product: string) => t("license.willClose", { product }),
    declineBody: (product: string) => t("license.declineBody", { product }),
    closeProduct: (product: string) => t("license.closeProduct", { product }),
    expiredBody: (of: { product: string; display: string; date: string }) => t("license.expiredBody", { ...of }),
    updateDownloading: (product: string) => t("license.updateDownloading", { product }),
    alreadyCurrent: (product: string) => t("license.alreadyCurrent", { product }),
    couldNotCheckWhy: (reason: string) => t("license.couldNotCheckWhy", { reason }),
    acceptedBy: (when: string, who: string, version: string) =>
      t("license.acceptedBy", { when, who, revision: agreementRevision(version) }),
    acceptedOn: (when: string, version: string) =>
      t("license.acceptedOn", { when, revision: agreementRevision(version) }),
    nothingMatches: (filter: string) => t("license.nothingMatches", { filter }),
    freeOfCharge: (product: string) => t("license.freeOfCharge", { product }),
    expiresInDays: (days: number, product: string) => tPlural("license.expiresInDays", days, { days, product }),
    noticesIntro: (product: string, count: number) => tPlural("license.noticesIntro", count, { product, count }),
    expiresInLabel: (days: number) => tPlural("license.expiresInLabel", days, { days }),
  };
}
