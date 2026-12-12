import { useUpdaterStore } from "../../state/updaterStore";
import { sourceOf } from "../core/host";
import { updaterText } from "../updaterText";
import { VERSION } from "../../version";
import { formatDateTime, t } from "../../i18n/t";
import { UpdatesSettingsView, type UpdatesSettingsText } from "./UpdatesSettingsView";

/**
 * Settings ▸ Licence ▸ Updates — Draft's binding for the vendored read-out.
 *
 * ⚠ Everything this file used to draw now lives in `UpdatesSettingsView.tsx`,
 * which is vendored from `amalgative-support/updater` and holds no English. What
 * stays here is what only Draft can say: its catalogue, its version, its date
 * formatting and its store.
 */

/**
 * Draft's words for the updates read-out.
 *
 * ⚠ **NOT memoised**, for `updaterText`'s reason: `t()` resolves against the
 * current language on every call, and a frozen object would leave this page in
 * the language the app booted in.
 *
 * ⚠ `installed` and `releaseNotes` are also in the PANEL's contract, from the
 * same two catalogue keys. Two contracts naming one key is not the "second place
 * for a name to be wrong" hazard — the name lives in `catalog.ts` and both read
 * it. A shared sub-interface would couple two surfaces that have no other reason
 * to move together.
 */
function settingsText(): UpdatesSettingsText {
  return {
    installed: t("updater.field.installed"),
    lastChecked: t("updater.settings.lastChecked"),
    notYetThisSession: t("updater.settings.notYetThisSession"),
    status: t("updater.settings.status"),
    updateChannel: t("updater.settings.updateChannel"),
    channelBeta: t("updater.settings.channelBeta"),
    channelNote: t("updater.settings.channelNote"),
    releaseNotes: t("updater.field.releaseNotes"),
    cannotUpdate: t("updater.settings.cannotUpdate"),
  };
}

export function UpdatesSettings({ downloadUrl }: { downloadUrl: string }) {
  const state = useUpdaterStore();

  return (
    <UpdatesSettingsView
      text={settingsText()}
      policyText={updaterText()}
      state={state}
      source={sourceOf(state.host)}
      installedVersion={VERSION.display}
      isBetaChannel={VERSION.channel === "beta"}
      isSupported={state.host.isSupported()}
      downloadUrl={downloadUrl}
      // ⚠ Draft's own `formatDateTime`, which goes through `Intl` with the
      // active language. The module has no date policy and must not acquire one.
      formatDateTime={(ms) => formatDateTime(ms, {})}
    />
  );
}
