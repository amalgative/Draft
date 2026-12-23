import { MODEL_SPACE } from "../../engine/scene/layout";
import { presetLabel } from "../../engine/render3d/views";
import { t, tPlural } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { activeDocumentId } from "../../state/documents";
import { togglePaperSpaceViewport3d } from "../layout/paperSpace3d";
import type { CommandDef } from "../types";

/**
 * 3D — show this drawing's pane in 3D, or put it back (spec.md §16.5).
 *
 * ⚠⚠ **This USED to open the floating corner window, and was moved on
 * 2026-08-31.** The pane's own 2D/3D button had become the primary gesture and
 * the command still did something else, so the two doors to "3D" disagreed. The
 * corner window kept its door — `3DWINDOW` — rather than becoming reachable only
 * by a menu, which §11.1 forbids: every executable action has a command id, and
 * a mode a drafter cannot type is one they cannot bind either.
 *
 * ⚠ **TRANSPARENT, and that is why it does not prompt.** A drafter halfway
 * through a LINE who wants to see what they are doing must not have to throw the
 * line away first (§4.3). A prompting command cannot be transparent — it would
 * have two prompts open at once — so the variants live on their own commands and
 * on the button's right-click menu instead of behind a keyword here.
 *
 * ⚠ The FLIP is requested, not computed: the current mode is in the pane's
 * dockview params, which only the shell can read.
 */
export const view3dCommand: CommandDef = {
  id: "view.pane3d",
  title: "3D View",
  aliases: ["3d", "3dpane", "view3d"],
  transparent: true,

  async run(ctx) {
    if (ctx.drawing.activeSpace !== MODEL_SPACE) {
      const res = togglePaperSpaceViewport3d(ctx.drawing);
      const o = res.outcome;
      if (o.kind === "gone") ctx.echo(t("layout.refuse.spaceGone"), "error");
      else if (o.kind === "noRoom") ctx.echo(t("layout.refuse.marginsLeaveNothing", { name: o.name }), "error");
      else if (o.kind === "added") ctx.echo(t("layout.echo.viewport3dAdded", { vpview: "VPVIEW" }));
      else if (o.kind === "toPlan") ctx.echo(tPlural("layout.echo.viewportsPlanAgain", o.count));
      else ctx.echo(tPlural("layout.echo.viewportsShow", o.count, { view: presetLabel("sw") }));
      return;
    }
    const id = activeDocumentId();
    if (!id) return;
    bus.emit("pane:mode", { documentId: id, mode: "toggle" });
    ctx.echo(t("view3d.echo.toggled"));
  },
};
