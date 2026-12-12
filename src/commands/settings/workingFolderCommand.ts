import { t } from "../../i18n/t";
import { pickFolder } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * WORKFOLDER — the folder file dialogs start in (`spec.md` §13).
 *
 * ⚠ **A drafter has a PROJECT, and it lasts weeks.** Every chooser opening at
 * `$HOME` makes them walk the same tree every morning; other CAD programs have
 * carried a default drawing folder for the same reason. The chooser already remembers
 * the last directory WITHIN a session — this is the one that survives a restart.
 *
 * ⚠ **A command as well as a settings row**, per §11.1: a preference reachable
 * only by a dialog is untypeable, unbindable and invisible to anything driving
 * Draft that is not a hand. Typing it with no argument opens the chooser in
 * FOLDER mode, which is the same dialog answering "where you are" instead of
 * "what is selected" — a second dialog for picking a directory would be a second
 * place to fix everything ever found in the first.
 */
export const workingFolderCommand: CommandDef = {
  id: "settings.workfolder",
  title: "Working Folder",
  aliases: ["workfolder", "projectfolder"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.workingFolder;
    const chosen = await pickFolder(t("workFolder.dialog.title"));
    if (!chosen) {
      // ⚠ Cancelling REPORTS what is set, rather than saying nothing. A drafter
      // who ran this to find out where they were should not have to run it
      // again and commit to an answer to be told.
      ctx.echo(
        current ? t("workFolder.echo.current", { folder: current }) : t("workFolder.echo.none"),
      );
      return;
    }
    useSettingsStore.getState().setDrafting({ workingFolder: chosen });
    ctx.echo(t("workFolder.echo.current", { folder: chosen }));
  },
};
