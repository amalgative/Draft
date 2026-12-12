import { invoke } from "@tauri-apps/api/core";
import { hasTauri, pickSaveAs, writeTextFile } from "../ipc/commands";
import { VERSION, EXPIRES_AT_MS } from "../version";
import { EULA } from "./eula";
import { licenseText, openLicenceText, reportText } from "../ui/licenseText";
import { t } from "../i18n/t";
import { withBundled, type BundledLicences } from "./bundledNotices";
import type { LicenseHost } from "./core/host.ts";
import { isOpenLicence, type BuildInfo, type UpdateOutcome } from "./core/types.ts";

/**
 * Draft's implementation of the vendored module's ONE seam.
 *
 * ⚠ This file is Draft's, not the module's — it is the whole of what an app has
 * to write, and the budget for it is 60 lines. Everything else lives in
 * `src/licensing/`, which is vendored and must not be edited here.
 *
 * ⚠ **The browser fallback is dev-only and deliberately lossy.** `npm run dev`
 * has no Tauri runtime, so acceptance goes to `localStorage` and "quit" cannot
 * close anything. Production is always the Tauri path; this exists so the gate
 * can be exercised without building the desktop shell.
 */

const LS_KEY = "amalgative-draft-license";


function platform(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const os = /Windows/i.test(ua) ? "windows" : /Mac OS X|Macintosh/i.test(ua) ? "macos" : "linux";
  const arch = /arm64|aarch64/i.test(ua) ? "aarch64" : "x86_64";
  return `${os}-${arch}`;
}

const build: BuildInfo = {
  product: VERSION.product,
  display: VERSION.display,
  full: VERSION.full,
  canonical: VERSION.canonical,
  channel: VERSION.channel,
  releasedOnMs: VERSION.releasedOnMs,
  releasedOn: VERSION.releasedOn,
  /**
   * ⚠⚠ **Both exist so the About box does not date a build to a day it did not
   * exist.** `releasedOn` is a PLACEHOLDER until `release.mjs` cuts, and Draft
   * shipped four weeks of builds showing 2026-08-18 under a heading reading
   * "Released". With `isReleased: false` the vendored dialog says **Built**
   * and shows `builtOn` instead.
   */
  builtOn: VERSION.builtOn,
  isReleased: VERSION.isReleased,
  /**
   * ⛔ **Never expires once the compiled-in document is an open licence.** Draft is open source
   * from 0.6.6 (ruled 2026-10-10), and the switch is the product record that generates `eula.ts`,
   * not this file. The module already ignores an expiry on an open product (`firstRunSteps`,
   * `expiryShown`, `issueMailBody` given the licence); null here as well means no consumer Draft
   * adds later can read a date that an open build does not have. `version.json` still carries
   * `expiryDays` for the beta channel, and `EXPIRES_AT_MS` with it.
   */
  expiresAtMs: isOpenLicence(EULA) ? null : EXPIRES_AT_MS,
  platform: platform(),
};

export const draftHost: LicenseHost = {
  build,
  eula: EULA,

  /**
   * ⚠⚠ **A GETTER, not a value.** `draftHost` is a module-level constant, so a
   * `licenseText()` evaluated here would freeze in the language the app booted
   * in — and these are the surfaces that render BEFORE anything else, where a
   * frozen language is the whole problem. Read on every access instead.
   */
  get text() {
    return licenseText();
  },
  /** An open product's words, and Help's report items — getters for the same reason. */
  get openText() {
    return openLicenceText();
  },
  get reportText() {
    return reportText();
  },

  /**
   * Both pages now exist. `downloadUrl` is the product page; `docsUrl` is the
   * product's section of the documentation site, which is authored in the
   * amalgative-support repository and served from amalgative.com/docs/.
   *
   * ⚠ `docsUrl` MOVED from /support/draft/ on 2026-08-18. That URL now redirects,
   * so an older build still lands somewhere useful — but the redirect is the
   * safety net, not the plan. Anything pointing here should point at /docs/.
   *
   * ⚠ They stay constants rather than guesses buried in a component, so the next
   * move is one edit per application rather than a search across the codebase.
   * That is what made this move cost three lines.
   */
  downloadUrl: "https://amalgative.com/software/draft/",
  docsUrl: "https://amalgative.com/docs/draft/",

  async load() {
    if (!hasTauri()) return localStorage.getItem(LS_KEY);
    return await invoke<string | null>("license_load");
  },

  async save(json) {
    if (!hasTauri()) {
      localStorage.setItem(LS_KEY, json);
      return;
    }
    await invoke("license_save", { json });
  },

  async openExternal(url) {
    if (!hasTauri()) {
      window.open(url, "_blank", "noopener");
      return;
    }
    await invoke("license_open_external", { url });
  },

  async openMail(to, subject, body) {
    const url = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    await this.openExternal(url);
  },

  /**
   * ⚠ The module names the file: `<id>.md` for an agreement, `<id>.txt` for an open licence's
   * plain text (`documentFileName`). The chooser's extension and format label follow THAT name —
   * a hard-coded "md" saved the Apache-2.0 text as Markdown under "License agreement".
   */
  async saveTextAs(suggestedName, contents) {
    const plain = /\.txt$/i.test(suggestedName);
    const label = plain ? t("license.saveLicenceFormatLabel") : t("license.saveFormatLabel");
    const path = await pickSaveAs(suggestedName, label, plain ? "txt" : "md");
    if (!path) return; // the user cancelled - not an error
    await writeTextFile(path, contents);
  },

  async quit() {
    if (!hasTauri()) return;
    await invoke("license_quit");
  },

  suggestedName() {
    return cachedUser;
  },

  async configPath() {
    if (!hasTauri()) return "(browser dev build — localStorage)";
    return await invoke<string>("license_path");
  },

  /**
   * ⚠ DYNAMIC import, deliberately. `src/generated/notices.ts` is ~590 KB — a
   * static import would put every dependency's licence text in Draft's startup
   * chunk to serve a screen almost nobody opens.
   *
   * ⚠ In a Linux AppImage the list also carries the system libraries that
   * AppImage bundles, read out of it (`bundledNotices.ts`); every other build
   * answers `null` and the list is the generated one.
   */
  async loadNotices() {
    const mod = await import("../generated/notices");
    if (!hasTauri()) return mod;
    return withBundled(mod, await invoke<BundledLicences | null>("bundled_licences"));
  },

  /**
   * `updates.md` §6 — the check the expiry screen and the warning banner offer.
   *
   * ⚠⚠ **The CLICK is the consent.** §5 forbids installing or restarting
   * without it, and this runs only from a button the drafter pressed that says
   * it will update — never on a timer and never on mount. The silent four-hourly
   * check is `updaterStore`'s and is a different thing entirely.
   *
   * ⚠ **It resolves rather than throws for every failure**, including a feed
   * that does not exist yet: §6 treats an unreachable check as ordinary, and the
   * manual download URL beside this is what must survive it.
   *
   * ⚠ Reuses `draftUpdaterHost` rather than calling the plugin again, so there
   * is ONE implementation of what "check" means. It does not go through
   * `updaterStore`: an expired build never mounts `App`, so that store's state
   * has no surface to reach and its in-flight guards would be reasoning about a
   * screen that is not there.
   */
  async checkForUpdate(): Promise<UpdateOutcome> {
    if (!hasTauri()) return { kind: "unavailable", reason: "this build has no updater" };
    try {
      const { draftUpdaterHost } = await import("../updater/draftUpdaterHost");
      const { selfUpdates, sourceOf } = await import("../updater/core/host");
      /**
       * ⛔⛔ **U3: A PACKAGE INSTALL MUST NOT BE UPDATED OVER.** This path is the
       * EXPIRY screen's "check for an update", and it went straight from
       * `hasTauri()` to download-and-install. On a `.deb` or `.rpm` that writes a
       * new binary over one the system package manager owns — the outcome U3
       * forbids, and the update panel already refuses for exactly this reason.
       *
       * ⚠ The panel gated and this did not, so the SAME build refused on one
       * screen and proceeded on the other. It was found by Redline when
       * `windows-installer` and `macos-app` joined the union, not by anything here.
       *
       * ⚠ `sourceOf` answers `unknown` until `primeInstallSource()` resolves, and
       * `unknown` does not self-update — so the pre-answer state refuses, which is
       * the safe direction.
       */
      if (!selfUpdates(sourceOf(draftUpdaterHost))) {
        return { kind: "unavailable", reason: "this install is managed elsewhere — install from the download page" };
      }
      const offer = await draftUpdaterHost.check();
      if (!offer) return { kind: "up-to-date" };
      // ⚠ Awaited, not fired and forgotten: a download that fails has to become
      // `unavailable` on the screen the drafter is still looking at. If the
      // install succeeds the process restarts and nothing below runs.
      await draftUpdaterHost.download(() => {});
      await draftUpdaterHost.installAndRestart();
      return { kind: "installing" };
    } catch (err) {
      return { kind: "unavailable", reason: String(err) };
    }
  },
};

/**
 * The OS user name, read once at startup.
 *
 * ⚠ Cached rather than fetched on demand because `suggestedName()` is called
 * during render, and a promise there would mean the field arrives empty and then
 * fills in under the user's cursor.
 */
let cachedUser: string | null = null;
export async function primeLicenseHost(): Promise<void> {
  if (!hasTauri()) return;
  try {
    cachedUser = (await invoke<string | null>("license_os_user")) ?? null;
  } catch {
    cachedUser = null;
  }
}
