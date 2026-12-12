import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * VIEWTRANS — how long the 3D pane takes to swing to a restored named view
 * (spec.md §16.4).
 *
 * §16.4 makes the duration a setting and says **zero is a legal value**. A
 * setting with nowhere to set it is the "mechanism built and unreachable"
 * mistake this project has already made twice, so it gets a command rather than
 * waiting for a preferences dialog.
 *
 * `VTDURATION` is the conventional name for the same system variable, kept as an alias
 * per §0.1 — classic names stay reachable from the command line without leaking
 * into the engine.
 */
export const viewTransitionCommand: CommandDef = {
  id: "settings.viewTransition",
  title: "View Transition",
  aliases: ["viewtrans", "vtduration"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.viewTransitionMs;
    const res = await ctx.getValue({
      prompt: t("viewTransition.prompt.duration", { current }),
      defaultValue: current,
      validate: (v) =>
        v >= 0 && v <= 5000 ? null : t("viewTransition.validate.duration"),
    });
    if (res.kind !== "value") return;

    useSettingsStore.getState().setDrafting({ viewTransitionMs: res.value });
    ctx.echo(
      res.value === 0
        ? t("viewTransition.echo.instant")
        : t("viewTransition.echo.set", { ms: res.value }),
    );
  },
};
