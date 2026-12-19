import { invoke } from "@tauri-apps/api/core";
import { check as tauriCheck } from "@tauri-apps/plugin-updater";
import { hasTauri } from "../ipc/commands";
import type { UpdaterHost, UpdateOffer } from "./core/host";
import { installSource } from "../ipc/commands";
import type { InstallSource } from "./core/host";
import { VERSION } from "../version";
import { EULA } from "../licensing/eula";
import { isOpenLicence } from "../licensing/core/types.ts";
import { buildUpdaterHeaders, evaluateUpdateEligibility } from "./entitlementFeed";

/**
 * Draft's implementation of the update seam — `updates.md` §11 phase 2/5.
 *
 * ⚠ This file is Draft's, not the module's, and it is the whole of what an app
 * has to write. Budget, as with the licence seam: **≤ 60 lines of app-side
 * code**. If it grows past that the seam is in the wrong place.
 */

/**
 * The pending update, held between `check()` and `download()`.
 *
 * ⚠ Tauri's `Update` is a HANDLE, not data — the download must be run against
 * the same object the check returned, so it cannot be rebuilt from the version
 * string. Holding it here rather than in the store keeps a Tauri type out of
 * `core/` and out of React state.
 */
let pending: Awaited<ReturnType<typeof tauriCheck>> | null = null;

/** ⚠ Starts at the SAFE value; see `installSource` below. */
let cachedSource: InstallSource = "unknown";

/**
 * Read the install source once, at startup.
 *
 * ⚠ Called from `main.tsx` rather than lazily, because the answer is needed
 * synchronously during the update panel's first render and a lazy read would
 * make the panel's affordances depend on whether it had been opened before.
 */
export async function primeInstallSource(): Promise<void> {
  if (!hasTauri()) return;
  try {
    cachedSource = await installSource();
  } catch {
    // ⚠ Left at `unknown`, which withholds the button. A failed read must not
    // be reported as "appimage" by omission.
  }
}

export const draftUpdaterHost: UpdaterHost = {
  isSupported: () => hasTauri(),

  /**
   * ⚠⚠ **Synchronous, from a value read ONCE at startup.** `UpdaterHost`'s
   * other members are async because they do work; this one is a fact about the
   * process that cannot change while it runs, and the update panel needs it
   * during render to decide whether "Install and restart" exists at all. An
   * async answer would mean the button flickering into existence after a tick,
   * which on a `.deb` install is the one outcome U3 forbids.
   *
   * ⚠ `unknown` until `primeInstallSource()` has resolved, and `unknown`
   * withholds the button — so the pre-answer state is the safe one.
   */
  installSource: () => cachedSource,

  async check(): Promise<UpdateOffer | null> {
    if (!hasTauri()) return null;
    const ctx = {
      product: VERSION.product,
      version: VERSION.canonical,
      channel: VERSION.channel,
      buildReleaseMs: VERSION.releasedOnMs,
      isOpenLicence: isOpenLicence(EULA),
    };
    const headers = buildUpdaterHeaders(ctx);
    pending = await tauriCheck({ headers });
    if (!pending) return null;
    const elig = evaluateUpdateEligibility(pending, ctx);
    if (!elig.eligible) {
      pending = null;
      return null;
    }
    return {
      version: pending.version,
      notes: pending.body ?? null,
      // The static manifest carries no length; `contentLength` is populated by
      // the download response, so it is genuinely unknown until then.
      bytes: null,
    };
  },

  async download(onProgress) {
    if (!pending) throw new Error("no update has been checked for");
    const headers = buildUpdaterHeaders({
      product: VERSION.product,
      version: VERSION.canonical,
      channel: VERSION.channel,
      buildReleaseMs: VERSION.releasedOnMs,
      isOpenLicence: isOpenLicence(EULA),
    });
    let done = 0;
    let total: number | null = null;
    await pending.download(
      (ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? null;
        else if (ev.event === "Progress") {
          done += ev.data.chunkLength;
          onProgress(done, total);
        } else if (ev.event === "Finished" && total !== null) onProgress(total, total);
      },
      { headers },
    );
  },

  /**
   * ⚠⚠ **`install()` DOES NOT RESTART ON LINUX, which is Draft's only shipping
   * target.** In `tauri-plugin-updater` 2.10.1 the `std::process::exit(0)` sits
   * in the WINDOWS branch, right after `ShellExecuteW`; `install_appimage`
   * writes the new AppImage and returns `Ok(())`. Without the relaunch below the
   * drafter was told the app would restart, everything was saved for it, and the
   * process went on running the OLD version — with the reopen list written and
   * waiting for some later manual launch to fire at.
   *
   * ⚠ Found by reading the plugin's source during a sweep of what crosses the
   * Tauri seam, because `updates.md`'s phases 2 and 5 were driven with a PAGE
   * RELOAD standing in for the restart. A reload really does restart the
   * frontend, so the stand-in was more capable than the thing it stood for.
   *
   * ⚠ `relaunch()` needs `process:allow-restart` in the capability manifest, and
   * a missing permission here fails the same silent way the window close did.
   */
  async installAndRestart() {
    if (!hasTauri()) return;
    if (!pending) throw new Error("no update has been downloaded");
    await pending.install();
    if (cachedSource === "macos-app") {
      await invoke("relaunch_macos_app");
      return;
    }
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};
