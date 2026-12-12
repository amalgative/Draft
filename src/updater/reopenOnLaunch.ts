import { fileLabel, newDocument } from "../state/documents";
import { openDrawingAt } from "../commands/file/fileCommands";
import { historyFor } from "../engine/commands/historyFor";
import { useSettingsStore } from "../state/settingsStore";
import type { CommandContext } from "../commands/types";
import { tPlural } from "../i18n/t";

/**
 * Reopen the drawings an update restart closed — `updates.md` §5.
 *
 * ⚠⚠ **The list is CLEARED BEFORE anything is opened, not after.** A path that
 * no longer opens — the file moved, a network share is not mounted yet — must
 * not be retried on every subsequent launch. One failed reopen is a message on
 * the command line; a permanent one is a fault a drafter cannot clear without
 * finding `settings.json` and editing it by hand. Clearing first makes the
 * failure a one-off by construction rather than by remembering to.
 *
 * ⚠ **A tab per file, opened ONE AT A TIME and awaited**, and one failure does
 * not stop the rest — the arrangement `openCommand` already settled for opening
 * several files at once, and for its reasons: each read is IO, and a bad file in
 * a set of four must not cost the other three.
 */
export async function reopenAfterUpdate(echo: CommandContext["echo"]): Promise<number> {
  const { drafting, setDrafting } = useSettingsStore.getState();
  const paths = drafting.reopenAfterUpdate;
  if (!paths.length) return 0;
  setDrafting({ reopenAfterUpdate: [] });

  let opened = 0;
  for (const path of paths) {
    const doc = newDocument(fileLabel(path));
    if (!doc) break;
    const ok = await openDrawingAt(
      {
        drawing: doc.drawing,
        versions: doc.session.versions,
        history: historyFor(doc.drawing),
        echo,
      },
      path,
    );
    if (ok) opened++;
  }
  if (opened > 0) {
    echo(tPlural("updater.reopened", opened));
  }
  return opened;
}
