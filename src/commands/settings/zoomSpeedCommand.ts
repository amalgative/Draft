import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import {
  ZOOM_SPEED_MAX,
  ZOOM_SPEED_MIN,
  zoomFactorFor,
} from "../../engine/viewport/zoomSpeed";

/**
 * ZOOMSPEED — how far one wheel notch zooms (`spec.md` §2.2).
 *
 * The conventional `ZOOMFACTOR`, and named for what a drafter is actually asking for.
 * It was a hard-coded `1.1` in two files, which is 7.3 notches to double the
 * view; whether that is right depends entirely on the wheel under the hand, and
 * nothing let anyone say which they had.
 *
 * ⚠ **A DIAL from 1 to 10, not a multiplier.** A drafter wants "faster", not
 * "1.35". §11's rule that a preference is stated in the unit the thing is made
 * of cuts the other way here: the thing is made of a per-notch multiplier, and
 * that is a number nobody can picture. So the prompt reports BOTH — the dial to
 * set and the effect it has, in notches to double the view, which is the only
 * form of it a hand recognises.
 *
 * ⚠ **A command as well as a panel row**, per §11.1: a setting reachable only by
 * a slider is untypeable, unbindable and unreachable by anything driving Draft
 * that is not a hand.
 */
export const zoomSpeedCommand: CommandDef = {
  id: "settings.zoomspeed",
  title: "Zoom Speed",
  aliases: ["zoomspeed", "zoomfactor"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.zoomSpeed;
    const res = await ctx.getValue({
      prompt: t("zoomSpeed.prompt.speed", {
        current,
        rate: describe(current),
        max: ZOOM_SPEED_MAX,
      }),
      defaultValue: current,
      validate: (v) =>
        Number.isInteger(v) && v >= ZOOM_SPEED_MIN && v <= ZOOM_SPEED_MAX
          ? null
          : t("zoomSpeed.validate.range", { min: ZOOM_SPEED_MIN, max: ZOOM_SPEED_MAX }),
    });
    if (res.kind !== "value") return;
    useSettingsStore.getState().setDrafting({ zoomSpeed: res.value });
    ctx.echo(t("zoomSpeed.echo.set", { speed: res.value, rate: describe(res.value) }));
  },
};

/**
 * The dial in the unit a hand recognises.
 *
 * "1.30×" means nothing at the command line; "about 3 notches to double" is the
 * gesture the drafter is about to make.
 */
function describe(speed: number): string {
  const factor = zoomFactorFor(speed);
  const notches = Math.log(2) / Math.log(factor);
  // ⚠ `toFixed`, not `toLocaleString` — `t.ts` rules that a drawing number is
  // typed vocabulary and stays canonical, because a decimal comma would read
  // back as this app's coordinate separator.
  return t("zoomSpeed.rate", { factor: factor.toFixed(2), notches: notches.toFixed(1) });
}
