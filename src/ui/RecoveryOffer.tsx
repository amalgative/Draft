import { useEffect, useState } from "react";
import { failureText } from "../failureText";
import { recoveryPlatform, shellRestoreDeps } from "../recovery/platform";
import { performRecoveryChoice, recoveryFacts } from "../recovery/restore";
import type { RecoveryEntry } from "../recovery/recoveryStore";
import { RecoveryDialog } from "./RecoveryDialog";

/**
 * At launch, ask once about any drawings a crash left recovery copies of
 * (spec.md §13.3).
 *
 * ⚠ **Mounted OUTSIDE `Workspace`**, beside `SettingsNotices`, so no dock layout
 * can unmount the one thing that says work is waiting to be recovered.
 *
 * ⚠ Only the list is held here. What each answer DOES is `performRecoveryChoice`,
 * which is tested; this removes a row once its answer has been carried out, and
 * leaves it if it failed, so a copy that could not be restored can still be
 * discarded or kept.
 */
export function RecoveryOffer() {
  const [entries, setEntries] = useState<readonly RecoveryEntry[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { store, autosave } = recoveryPlatform();
    let dropped = false;
    store
      .list()
      .then((found) => {
        if (!dropped) setEntries(found);
      })
      .catch((err: unknown) => {
        /**
         * ⚠ SAID, not swallowed (W2's rule): a store that cannot even be read
         * is a store that cannot keep copies either, and the drafter should
         * know before relying on one. The copies themselves stay where they are
         * for the next start.
         */
        shellRestoreDeps(store).say(
          autosave.failureKey ?? "recovery.echo.writeFailed",
          { error: failureText(err) },
          "error",
        );
      });
    return () => {
      dropped = true;
    };
  }, []);

  if (entries.length === 0) return null;
  const { store } = recoveryPlatform();
  const deps = shellRestoreDeps(store);

  return (
    <RecoveryDialog
      rows={entries.map((e) => ({ id: e.id, facts: recoveryFacts(e, store.pathsAreFiles) }))}
      busy={busy}
      onChoose={(id, choice) => {
        const entry = entries.find((e) => e.id === id);
        if (!entry) return;
        setBusy(true);
        // void-safe: performRecoveryChoice
        void performRecoveryChoice(choice, entry, deps).then((outcome) => {
          setBusy(false);
          if (outcome !== "failed") setEntries((now) => now.filter((e) => e.id !== id));
        });
      }}
      onLater={() => {
        deps.say("recovery.echo.later");
        setEntries([]);
      }}
    />
  );
}
