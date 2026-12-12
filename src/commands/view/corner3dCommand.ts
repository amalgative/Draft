import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import type { CommandDef } from "../types";

/**
 * 3DWINDOW — the floating 3D view in the corner of the drawing (spec.md §16.5).
 *
 * ⚠⚠ **This exists because `3D` stopped opening it on 2026-08-31**, when that
 * command was moved to the pane's 2D/3D mode. Without a command of its own the
 * corner window would have been reachable only from the button's right-click
 * menu — and §11.1's first rule is that **every executable action has a unique
 * string id**, so it could not be typed and could not be bound. The spec records
 * six drafting aids that were wired from the status bar straight into the store
 * with no id; this is that mistake declined rather than repeated.
 *
 * ⚠ TRANSPARENT for the same reason `3D` is: it shows something, it does not
 * change the drawing, and a drafter mid-LINE should not have to cancel to look.
 *
 * ⚠ It TOGGLES rather than opening, which is what a drafter means by pressing it
 * twice — and the corner panel is always one click from coming back, so unlike a
 * closable tab there is no way to lose the view by accident.
 */
export const corner3dCommand: CommandDef = {
  id: "view.corner3d",
  title: "3D Window",
  aliases: ["3dwindow", "corner3d"],
  transparent: true,

  async run(ctx) {
    bus.emit("pane:open3d", undefined);
    ctx.echo(t("corner3d.echo.toggled"));
  },
};
