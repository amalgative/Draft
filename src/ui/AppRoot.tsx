import App from "./App";
import { FileDialog } from "./FileDialog";
import { GateLanguage } from "./GateLanguage";
import { LicenseGate } from "../licensing/ui/LicenseGate";
import { draftHost } from "../licensing/draftHost";

/**
 * The whole tree `main.tsx` renders: the licence gate around the application,
 * and Draft's file chooser BESIDE the gate rather than inside it.
 *
 * ⛔⛔ **The chooser is out here so it exists on FIRST RUN** (decided 2026-10-07:
 * the chooser goes above the gate). `LicenseGate` renders only its own screen until the
 * agreement is accepted — not its children — so a chooser mounted in `App` was
 * not mounted at all. The gate's "Save a copy…" goes `draftHost.saveTextAs` →
 * `pickSaveAs` → `requestFilePath`, which answers `null` when nothing is serving
 * it, and `saveTextAs` reads `null` as the drafter cancelling: **nothing opened,
 * nothing was written, and nothing said so.**
 *
 * ⚠ **Exactly ONE chooser.** `serveFileDialog` keeps a single listener and a
 * second mount REPLACES the first, so `App` no longer mounts one. The chooser
 * reads nothing from `App` — Draft has no React context, its settings and
 * language are module stores, and its recent list is read by `FileDialog`
 * itself — so it works the same whether `App` is mounted or not.
 *
 * ⚠ **AFTER the gate in the document, and on a layer above it.** The layer is
 * what decides: `.filedlg-backdrop` is above `.lic-overlay`'s 9999 in
 * `tokens.css`, which says why. Both traps order modals by when they OPENED, so
 * Tab stays in the chooser and the gate stands down, and Escape is the chooser's
 * — the gate listens for none.
 *
 * ⚠ **From 0.6.6 Draft is open source and the gate renders `App` on its first render**
 * (2026-10-10: Apache-2.0, no licence screen at start-up). The gate stays as the wrapper because
 * the mode is the compiled-in document's decision, not this file's; the chooser arrangement above
 * is kept for the beta path, which `gateSaveChooserStacking.test.ts` still drives.
 *
 * ⚠ A component of its own rather than JSX in `main.tsx` so a test can render
 * the tree that ships: `main.tsx` has side effects at import and cannot be.
 */
export function AppRoot() {
  return (
    <>
      <LicenseGate host={draftHost} languageChooser={<GateLanguage />}>
        <App />
      </LicenseGate>
      <FileDialog />
    </>
  );
}
