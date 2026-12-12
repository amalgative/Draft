import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { flipPrompt } from "../format";
import type { CommandDef } from "../types";
import {
  AUTOSAVE_DEFAULT_MINUTES,
  AUTOSAVE_MAX_MINUTES,
  AUTOSAVE_MIN_MINUTES,
} from "../../recovery/autosave";

/**
 * `AUTOSAVE` — recovery copies on or off (spec.md §13.3).
 *
 * ⚠ **A command as well as a settings row, because every row carries one**
 * (§11.1) — and it answers `ON` / `OFf` / bare-Enter-flips, the shape every
 * other toggle here takes, so the same gesture means the same thing.
 */
export const autosaveCommand: CommandDef = {
  id: "settings.autosave",
  title: "Autosave",
  aliases: ["autosave"],
  async run(ctx) {
    const current = useSettingsStore.getState().drafting.autosave;
    const res = await ctx.getValue({
      prompt: flipPrompt(t("flip.subject.autosave"), current),
      keywords: ["ON", "OFf"],
      defaultValue: 0,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : !current;
    useSettingsStore.getState().setDrafting({ autosave: next });
    if (next) {
      ctx.echo(tPlural("autosave.echo.on", useSettingsStore.getState().drafting.autosaveMinutes));
    } else {
      // ⚠ Says what OFF costs. A drafter who turns this off should know that a
      // crash now loses everything since the last save — that is the trade.
      ctx.echo(t("autosave.echo.off"));
    }
  },
};

/**
 * `SAVETIME` — minutes of unsaved work before a recovery copy is made.
 *
 * ⚠ **The conventional name for exactly this**, so a drafter who knows it finds
 * it. There, `0` means off; here the switch is `AUTOSAVE` (the owner's ruling
 * wants a toggle), so `0` is REFUSED with a sentence naming it rather than
 * silently meaning something else — refused, not clamped, the `SKETCHMAX` rule.
 */
export const savetimeCommand: CommandDef = {
  id: "settings.savetime",
  title: "Autosave Interval",
  aliases: ["savetime"],
  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.autosaveMinutes ?? AUTOSAVE_DEFAULT_MINUTES;
    const res = await ctx.getValue({
      prompt: t("savetime.prompt.minutes", { current }),
      defaultValue: current,
      validate: (v) =>
        Number.isInteger(v) && v >= AUTOSAVE_MIN_MINUTES && v <= AUTOSAVE_MAX_MINUTES
          ? null
          : t("savetime.validate.range", { min: AUTOSAVE_MIN_MINUTES, max: AUTOSAVE_MAX_MINUTES }),
    });
    if (res.kind !== "value") return;
    store.setDrafting({ autosaveMinutes: res.value });
    ctx.echo(tPlural("savetime.echo.set", res.value));
  },
};

export const autosaveCommands = [autosaveCommand, savetimeCommand];
