import { t } from "../../i18n/t";
import { pickFolder } from "../../ipc/commands";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * MATERIALSFOLDER — where reusable preset material files (.ammat.json / .json) live.
 */
export const materialsFolderCommand: CommandDef = {
  id: "settings.materialsFolder",
  title: "Materials Folder",
  aliases: ["materialsfolder", "materialfolder"],

  async run(ctx) {
    const chosen = await pickFolder(t("materialsFolder.dialog.title"));
    if (!chosen) {
      const now = useSettingsStore.getState().drafting.materialsFolder.trim();
      if (now) ctx.echo(t("materialsFolder.echo.current", { folder: now }));
      else ctx.echo(t("materialsFolder.echo.unset"));
      return;
    }
    useSettingsStore.getState().setDrafting({ materialsFolder: chosen });
    ctx.echo(t("materialsFolder.echo.set", { folder: chosen }));
  },
};
