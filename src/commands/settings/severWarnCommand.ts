import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { onOffPrompt } from "../format";
import type { CommandDef } from "../types";

/**
 * SEVERWARN — whether a subobject edit warns before it severs a solid's
 * parametric history (spec.md §16.9, §16.13).
 *
 * §16.9 asks for the warning and for "the option to suppress" it. `Always` at
 * the prompt is that option; this is the way BACK, and it exists for the reason
 * §11.3's right-click menus carry their own escape: a setting that can be turned
 * off by an answer given in passing and turned on by nothing is a trap, and a
 * drafter who suppressed the warning in their first week would otherwise never
 * see it again.
 *
 * It is also §11.1's rule applied to a settings field. This project has found
 * four fields that were readable and unsettable in one sweep; a fifth added in
 * the same breath as the code that reads it would have been careless.
 */
export const severWarnCommand: CommandDef = {
  id: "settings.severwarn",
  title: "Sever Warning",
  aliases: ["severwarn"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.warnOnSever;
    const res = await ctx.getValue({
      prompt: onOffPrompt(
        t("severwarn.subject"),
        current,
        t("severwarn.on"),
        t("severwarn.off"),
      ),
      keywords: ["ON", "OFf"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ warnOnSever: next });
    ctx.echo(t(next ? "severwarn.echo.on" : "severwarn.echo.off"));
  },
};
