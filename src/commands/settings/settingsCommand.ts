import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { bus } from "../../ipc/bus";

/**
 * SETTINGS — open §11.1's settings surface.
 *
 * **A command because §11.1's first line requires one**, and for the reason that
 * rule keeps earning: a surface reachable only by clicking a gear is untypeable,
 * unbindable and invisible to anything driving Draft that is not a hand.
 *
 * **The shell owns the modal, so the command ASKS**, exactly as opening a panel
 * does — the split that makes this an action with an id rather than a click that
 * reaches into React state.
 *
 * The aliases are the three words a drafter might reach for. `CONFIG` is the
 * conventional CAD command, `PREFERENCES` is what someone arriving from
 * anywhere else types, and `OPTIONS` is the conventional dialog name — all
 * three land here rather than one of them fuzzy-matching something unrelated,
 * which is the hazard §15's alias gate exists for.
 */
export const settingsCommand: CommandDef = {
  id: "settings.settings",
  title: "Settings",
  aliases: ["settings", "preferences", "options", "config"],

  async run(ctx) {
    bus.emit("settings:open", {});
    ctx.echo(t("settingsOpen.echo.all"));
  },
};

/**
 * DS — §15's "Drafting settings".
 *
 * ⚠ **This was an open SPEC DECISION until 2026-07-29**, and the last entry in
 * `alias15.test.ts`'s `NOT_BUILT`. In other CAD programs `DS` opens DSETTINGS,
 * the tabbed dialog carrying grid, snap, polar and osnap together — and §0.1
 * strikes exactly that: "one settings surface per concern; no dual
 * command-line/dialog forms". The three honest ways out were to strike the row,
 * to make `DS` a directory of the per-concern commands, or this.
 *
 * **Why this stays inside §0.1**: what §0.1 strikes is the conventional
 * `DDOSNAP`-versus-`-OSNAP` split — two IMPLEMENTATIONS of one concern that can
 * disagree. §11.1's Settings surface is not one. It is a VIEW: every control in
 * it writes the same store the owning command writes, and names that command.
 * Opening it on a group is therefore not a second form of anything, and §14's
 * own note about the Settings panel already says so in those words.
 *
 * It opens on DRAFTING because that is what §15's row says `DS` means — not the
 * whole modal, which is what SETTINGS is for.
 */
export const draftingSettingsCommand: CommandDef = {
  id: "settings.drafting",
  title: "Drafting Settings",
  aliases: ["ds", "dsettings", "draftingsettings"],

  async run(ctx) {
    bus.emit("settings:open", { group: "Drafting" });
    ctx.echo(t("settingsOpen.echo.drafting"));
  },
};
