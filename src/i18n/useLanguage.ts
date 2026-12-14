import { useSyncExternalStore } from "react";
import { useSettingsStore } from "../state/settingsStore";
import { overlayRevision, subscribeOverlayLoaded } from "./localeMeta";

/**
 * Subscribe a component to the current language so it re-renders when it changes.
 *
 * ## ⚠⚠ Why a dock panel needs this and `App.tsx` does not
 *
 * `App.tsx` reads `s.drafting.language` for the dock-tab retitle effect, so it
 * re-renders on a language change and every component in ITS tree re-renders
 * with it — the menu bar, the ribbon, the status bar. **A dock panel is not in
 * that tree.** dockview mounts each panel into its own React root, so nothing
 * about App's render reaches it, and the panel keeps whatever text it last
 * produced.
 *
 * Found on 2026-08-21 by driving: `LANGUAGE en-US` turned the menu bar English
 * while the Layers panel beside it stayed French — *Activé — cliquez pour
 * désactiver* under a File menu. Both had correct keys and a correct reader.
 *
 * ⚠ It is the module-load freeze one level up: not a string resolved too early,
 * but a COMPONENT that is never asked again. The same shape, invisible the same
 * way — the suite renders a panel once and sees the right language, and only a
 * live switch shows the staleness.
 *
 * ⚠ Returns the tag so a caller can put it in a `useMemo` dependency list, which
 * `SettingsPanel`'s search index has to do for the same reason.
 */
export const useLanguage = (): string => {
  const tag = useSettingsStore((s) => s.drafting.language);
  const rev = useSyncExternalStore(subscribeOverlayLoaded, overlayRevision, overlayRevision);
  return `${tag}:${rev}`;
};
