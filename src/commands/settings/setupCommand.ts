import { t } from "../../i18n/t";
import { openFirstBoot } from "../../state/firstBoot";
import type { CommandDef } from "../types";

export const setupCommand: CommandDef = {
  id: "settings.setup",
  title: "First-Run Setup",
  aliases: ["setup", "firstboot"],

  async run(ctx) {
    openFirstBoot();
    ctx.echo(t("firstBoot.echo.opened"));
  },
};
