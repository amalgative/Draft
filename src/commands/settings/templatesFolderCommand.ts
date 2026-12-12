import { t } from "../../i18n/t";
import { pickFolder } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import { resolveTemplatesFolder } from "../file/ensureShippedTemplates";
import type { CommandDef } from "../types";

/**
 * TEMPLATEFOLDER — where templates live (`spec.md` §13).
 *
 * ⚠ **A SEPARATE setting from `WORKFOLDER`, because a template outlives the
 * project.** An office title block is used on every job; keeping it in whichever
 * project folder is current would lose it the day that job is archived. This is
 * the one requested to sit beside the working folder.
 *
 * ⚠ **Cancelling REPORTS the folder rather than saying nothing** — `WORKFOLDER`'s
 * rule, for `WORKFOLDER`'s reason: a drafter who ran this to find out where the
 * templates are should not have to commit to an answer to be told. It reports
 * the RESOLVED path, not the setting, so an unset one names the folder Draft
 * actually writes the shipped set to instead of saying "none".
 */
export const templatesFolderCommand: CommandDef = {
  id: "settings.templatesFolder",
  title: "Templates Folder",
  aliases: ["templatefolder", "templatesfolder"],

  async run(ctx) {
    const chosen = await pickFolder(t("templatesFolder.dialog.title"));
    if (!chosen) {
      const now = await resolveTemplatesFolder();
      ctx.echo(
        now ? t("templatesFolder.echo.current", { folder: now }) : t("templatesFolder.echo.noHost"),
      );
      return;
    }
    useSettingsStore.getState().setDrafting({ templatesFolder: chosen });
    // ⚠ Says what it MEANS as well as what it set. Pointing this somewhere new
    // does not move the templates that are already written, and a drafter who
    // expected it to would find an empty picker and no explanation.
    ctx.echo(t("templatesFolder.echo.set", { folder: chosen }));
  },
};
