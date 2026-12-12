import { t } from "../i18n/t";
import type { UpdaterText } from "./core/policy";

/**
 * Draft's words for the update policy.
 *
 * ⚠⚠ **It lives beside `draftUpdaterHost.ts` and NOT in `core/`, for the same
 * reason that file does.** `core/` imports nothing from OUTSIDE itself — and
 * that is what lets the policy be
 * exercised across seven days of simulated time with no running app, and what
 * `core/host.ts` says will let the module move to Editor and Manage. A `t()` in
 * there would end it. This is the Draft-specific binding, exactly as
 * `draftUpdaterHost` is the Draft-specific platform.
 *
 * ⚠ **NOT memoised.** `t()` resolves against the current language on every
 * call, and a frozen object would leave the status bar in the language the app
 * booted in. `StatusBar` memoises the OBJECT on `useLanguage()`, which is the
 * component that re-renders — the same split `plotModelText` makes.
 *
 * ⚠ Parameterised fields are FUNCTIONS, not `{holes}` in a plain string,
 * because the host owns word order: *Update available — 0.5.0* puts the version
 * last and other languages do not.
 */
export function updaterText(): UpdaterText {
  return {
    /* The status bar — terse, and it must fit beside everything else there. */
    updateAvailable: t("updater.indicator.available"),
    updateAvailableVersion: (version) => t("updater.indicator.availableVersion", { version }),
    downloading: t("updater.indicator.downloading"),
    downloadingPercent: (percent) => t("updater.indicator.downloadingPercent", { percent }),
    readyRestart: t("updater.indicator.readyRestart"),

    /* The answer to a question the drafter ASKED — full sentences, §5.1. */
    anUpdateIsAvailable: t("updater.result.available"),
    updateAvailableVersionSentence: (version) => t("updater.result.availableVersion", { version }),
    anUpdateIsDownloading: t("updater.result.downloading"),
    downloadingVersion: (version) => t("updater.result.downloadingVersion", { version }),
    anUpdateIsReady: t("updater.result.ready"),
    versionReadyToInstall: (version) => t("updater.result.readyVersion", { version }),
    couldNotCheck: (reason) => t("updater.result.couldNotCheck", { reason }),
    unknownError: t("updater.result.unknownError"),
    checking: t("updater.result.checking"),
    upToDate: (version) => t("updater.result.upToDate", { version }),
    packageManaged: t("updater.result.packageManaged"),
    cannotSelfUpdate: t("updater.result.cannotSelfUpdate"),
  };
}
