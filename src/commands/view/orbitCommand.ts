import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";
import { currentCamera } from "../../engine/render3d/currentView";
import { isRolled } from "../../engine/render3d/viewCube";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * ORBIT — §16.5's free orbit, as a keyword rather than only as a chord.
 *
 * §16.5: "Free orbit — full trackball, no up-vector — is available by holding an
 * additional modifier **and as an `ORBIT` keyword**." Both, and the second is
 * not a convenience: a trackpad with no comfortable Ctrl+Shift+middle chord
 * would otherwise put free orbit out of reach entirely.
 *
 * **`Level` is the way back, and it is why this command has three keywords
 * rather than two.** §16.5 makes constrained orbit the default so "the model
 * cannot end up subtly rolled and the drafter cannot get lost"; free orbit
 * breaks that on purpose, so something has to undo it that is not "pick a preset
 * and lose your angle".
 *
 * Transparent (§4.3), like every other view command: a drafter mid-EXTRUDE who
 * needs to look at the far side must not have to throw the command away.
 */
export const orbitCommand: CommandDef = {
  id: "view.orbit",
  title: "Orbit",
  aliases: ["orbit", "3do", "3dorbit", "forbit"],
  transparent: true,

  async run(ctx) {
    const store = useSettingsStore.getState();
    const free = store.drafting.orbitFree;

    const res = await ctx.getString({
      prompt: t(free ? "orbit.echo.isFree" : "orbit.echo.isConstrained"),
      keywords: ["Constrained", "Free", "Level"],
    });
    if (res.kind !== "keyword") return;

    if (res.keyword === "Level") {
      const cam = currentCamera(ctx.drawing.id);
      if (!isRolled(cam)) {
        ctx.echo(t("orbit.echo.alreadyLevel"));
        return;
      }
      // The angles it already has, with the roll taken out — so levelling keeps
      // the direction a drafter spent the orbit finding, which picking a preset
      // would throw away.
      bus.emit("view3d:glide", { azimuth: cam.azimuth, elevation: cam.elevation, roll: 0 });
      ctx.echo(t("orbit.echo.levelled"));
      return;
    }

    const next = res.keyword === "Free";
    store.setDrafting({ orbitFree: next });
    ctx.echo(t(next ? "orbit.echo.setFree" : "orbit.echo.setConstrained"));
  },
};
