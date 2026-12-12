import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * WSRESET — put the workspace back to the shipped arrangement (spec.md §11.7).
 *
 * ⚠⚠ **A RECOVERY path, not a convenience.** Driving on 2026-08-11 hit a
 * persisted layout holding `panels: {}`: every command that docks relative to
 * the drawing then failed with `dockview: referencePanel 'd1' does not exist`,
 * **on every launch, with no way out from inside the application**. A drafter
 * meets that as "the 3D pane stopped working, permanently". `isUsableLayout`
 * now refuses that particular layout, but it is one shape of bad layout out of
 * however many dockview can be persuaded to write, and a build that can only
 * recover from the failures it has already seen is not recoverable.
 *
 * ⚠ **It clears `lastLayout` as well as rebuilding.** Rebuilding alone would be
 * undone by the next automatic save — or worse, survive until the next launch
 * and restore the broken layout again, which reads as the command not working.
 *
 * ⚠ **It does NOT touch named workspaces.** Those are a drafter's explicit
 * work; §11.7 keeps them separate from the automatic `lastLayout` for exactly
 * this reason, and a reset that deleted them would be a reset that destroys
 * something rather than restoring something.
 *
 * ⚠ **It does not touch the DRAWING.** Nothing here is undoable and nothing
 * here is geometry — the same category as which panel is open, which is what
 * `workspace.ts`'s header says a workspace is.
 */
export const wsresetCommand: CommandDef = {
  id: "settings.wsreset",
  title: "Reset Workspace",
  aliases: ["wsreset"],

  async run(ctx) {
    const res = await ctx.getString({
      prompt: t("wsreset.prompt.confirm"),
      keywords: ["Yes", "No"],
      defaultValue: "Yes",
    });
    if (res.kind === "cancelled") return;
    // ⚠ Anything that is not an explicit Yes is a No. A reset that ran on a
    // stray Return would throw away an arrangement a drafter had built up.
    const yes =
      (res.kind === "keyword" && res.keyword === "Yes") ||
      (res.kind === "string" && /^y(es)?$/i.test(res.value.trim()));
    if (!yes) {
      ctx.echo(t("wsreset.echo.kept"));
      return;
    }

    /**
     * ⚠ **The stored layout goes FIRST**, before the shell is asked to rebuild.
     * If the rebuild throws — which is the whole scenario this command exists
     * for — the bad layout is already gone, so the NEXT launch comes up on the
     * shipped default instead of straight back into the same wall.
     */
    useSettingsStore.getState().setDrafting({ lastLayout: null });
    bus.emit("workspace:reset", undefined);
    ctx.echo(t("wsreset.echo.reset"));
  },
};
