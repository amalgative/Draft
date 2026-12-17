import React from "react";
import ReactDOM from "react-dom/client";
import { AppRoot } from "./ui/AppRoot";
import { BootErrorBoundary, renderBootError } from "./ui/BootErrorBoundary";
import { hasTauri } from "./ipc/commands";
import { primeLicenseHost } from "./licensing/draftHost";
import { startSettingsPersistence } from "./state/settingsPersistence";
import { syncDefaultDrawingUnits } from "./state/documents";
import { startPluginConsent } from "./plugins/pluginConsentStore";
import { startKeyStore } from "./assistant/keyStore";
import { initUnderlayHost } from "./io/underlayHost";
import { installImageHost } from "./io/imageHost";
import { installNativeContextMenuSuppressor } from "./ui/nativeContextMenu";
import { initSpellChecking } from "./ui/spellHost";
import { initLanguagePreviewNotice } from "./ui/languagePreviewNotice";
import { setLanguageSource } from "./i18n/t";
import { effectiveLanguage, ensureLanguageLoaded } from "./i18n/localeMeta";
import { useSettingsStore } from "./state/settingsStore";
import "dockview-react/dist/styles/dockview.css";
import "./theme/tokens.css";
import "./licensing/ui/licensing.css";
import { primeInstallSource } from "./updater/draftUpdaterHost";

// Flag the web build (no Tauri window chrome) so the menu bar gets breathing room
// + a larger hit area, since it otherwise sits flush under the browser toolbar.
if (!hasTauri()) document.documentElement.dataset.web = "true";

/**
 * ⚠ Before the first render, and never removed. A drafter right-clicking a
 * surface nobody has given a menu to should get NOTHING, not the webview's
 * back/forward/stop/reload — see `nativeContextMenu.ts` for why that menu is
 * worse than no menu in a single-page application.
 */
installNativeContextMenuSuppressor();

/**
 * ⚠ The i18n layer reads the language through a function rather than importing
 * the store, so `engine/` can use it without breaking `portable.test.ts`'s ban
 * on reaching into app state. This is the one place that connects the two.
 *
 * ⚠⚠ Wired BEFORE the first render: a lookup that ran with the default source
 * would render canonical US once and then re-render, which reads as a flash of
 * the wrong language on every start.
 */
setLanguageSource(() => effectiveLanguage(useSettingsStore.getState().drafting.language));

/**
 * Settings are loaded BEFORE the first render, and that ordering is load-bearing
 * rather than tidy (spec.md §11.1, §11.7).
 *
 * Dockview calls `onReady` during the app's first commit, and that is where
 * §11.7's remembered layout is restored — so a settings load that resolved
 * afterwards would hand it a layout that was still the default. Driving it
 * showed exactly that: the ribbon came back because it is read on every render,
 * and the closed Layers panel did not, because its layout had already been
 * built. It also removes a flash of the shipped defaults before a drafter's own
 * settings arrive.
 *
 * A failed load is already handled inside — the defaults are in the store — so
 * there is nothing here to catch and nothing that can stop the app starting.
 */
/**
 * §7.5b's underlay reader and page painter (`io/underlayHost.ts`).
 *
 * ⚠ Synchronous and cheap: it installs two registry functions and nothing more.
 * **pdf.js itself is not loaded here** — it is behind a dynamic `import()` that
 * runs the first time a drafter actually attaches an underlay, which is what
 * keeps 37.8% gzip off every drafter who never opens a PDF.
 */
initUnderlayHost();

/**
 * §358's spell checking — ask the webview to underline misspellings.
 *
 * ⚠⚠ **Not awaited, and nothing rendered depends on it.** The squiggle appears
 * when the drafter opens a text editor, which cannot happen before the first
 * paint; blocking on an IPC round trip would buy nothing.
 *
 * ⚠ Returns an unsubscriber that nothing calls, deliberately — this lives for
 * the life of the process, exactly like the context-menu suppressor above.
 *
 * ⚠⚠ NOT `void`-ed: this function is SYNCHRONOUS and returns a canceller, not a
 * promise. `void` on it would read as *"a floating promise somebody thought
 * about"* and is the opposite of true — the async work is inside and carries its
 * own annotation.
 */
initSpellChecking();

/**
 * §7.5c's image painter (`io/imageHost.ts`).
 *
 * ⚠ Cheaper still than the line above, and for a different reason: there is no
 * library. A raster decodes through `createImageBitmap`, a platform API, so
 * nothing is fetched here or later — the cost to a drafter who never attaches a
 * picture is zero by construction rather than by a dynamic import.
 *
 * ⚠⚠ **It installs NOTHING where the platform cannot decode.** Draft ships on
 * WebKitGTK rather than Chromium, the capability is feature-detected, and its
 * absence leaves every image drawing the placeholder — which is the same state
 * every headless test sees and is therefore the one that is actually tested.
 */
installImageHost();

/**
 * ⚠ The licence gate wraps App rather than replacing the render, so the whole of
 * §11.1's settings ordering above is untouched — the gate renders `children`
 * unchanged the moment there is nothing to ask, which is every launch after the
 * first. ⚠ From 0.6.6 that is EVERY launch: Draft is open source (Apache-2.0,
 * 2026-10-10), its compiled-in document is the licence, and the gate asks nothing.
 *
 * `primeLicenseHost` is awaited alongside the settings load because it reads the
 * OS user name for the optional name field, and a promise resolving mid-render
 * would fill that field in under the user's cursor.
 */
// ⚠ Primed alongside the licence host, and for the same reason: the update
// panel needs the install source SYNCHRONOUSLY on its first render, and an
// answer that arrives later would make "Install and restart" appear a tick
// after the panel opens — on a .deb install, the one thing U3 forbids.
// ⚠⚠ The plugin approvals are read BEFORE the first render, beside the settings.
// A late load would refuse rather than admit — an empty table is a no — but it
// would refuse a plugin for a reason the drafter cannot see, and "fails safe"
// is not the same as "behaves".
useSettingsStore.subscribe((state) => {
  void ensureLanguageLoaded(effectiveLanguage(state.drafting.language)).catch((err: unknown) => {
    console.error("Failed to load language overlay:", err);
  });
});

void Promise.all([
  startSettingsPersistence(),
  startPluginConsent(),
  // ⚠ Read before the first render for the same reason as the approvals: a key
  // arriving late would make the assistant panel say "no key" about a provider
  // that has one, which is a refusal a drafter cannot act on.
  startKeyStore(),
  primeLicenseHost(),
  primeInstallSource(),
])
  .then(() => {
    syncDefaultDrawingUnits(true);
    return ensureLanguageLoaded(effectiveLanguage(useSettingsStore.getState().drafting.language)).catch(
      (err: unknown) => {
        console.error("Failed to load initial language overlay:", err);
      },
    );
  })
  .then(() => {
  /**
   * ⚠⚠ A PREVIEW language says so when it is CHOSEN (decided 2026-10-02).
   * Installed HERE — after settings have loaded, so a stored preview is the
   * starting point and not a change, and before the first render, so a choice
   * made on the licence gate is heard. Synchronous; the canceller is unused,
   * as `initSpellChecking`'s is.
   */
  initLanguagePreviewNotice();
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <BootErrorBoundary>
        <AppRoot />
      </BootErrorBoundary>
    </React.StrictMode>,
  );
})
  .catch((err: unknown) => {
    console.error("Boot failed:", err);
    renderBootError(document.getElementById("root"), err);
  });
