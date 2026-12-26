import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { activeViewport } from "../../engine/render3d/currentView";
import type { CommandDef } from "../types";

/**
 * WALK / WALKTHROUGH — enter or exit interactive First-Person Walkthrough mode
 * in the active 3D viewport (WASD + Mouse look + PlayStation / Xbox Gamepad).
 */
export const walkthroughCommand: CommandDef = {
  id: "view.walkthrough",
  title: "Walkthrough",
  aliases: ["walk", "walkthrough", "fpwalk", "flythrough"],

  async run(ctx) {
    const paneId = activeViewport(ctx.drawing.id);
    if (!paneId) {
      // Ensure a 3D viewport is open first so walkthrough starts immediately.
      bus.emit("pane:mode", { documentId: ctx.drawing.id, mode: "3d" });
      setTimeout(() => {
        bus.emit("view3d:walkthrough", { active: true });
      }, 60);
    } else {
      bus.emit("view3d:walkthrough", { paneId });
    }
    ctx.echo(t("walkthrough.echo.toggled"));
  },
};
