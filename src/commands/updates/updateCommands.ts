import { t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import { useUpdaterStore } from "../../state/updaterStore";
import { explicitResult } from "../../updater/core/policy";
import { sourceOf } from "../../updater/core/host";
import { updaterText } from "../../updater/updaterText";
import { VERSION } from "../../version";
import { flipPrompt } from "../format";
import type { CommandContext, CommandDef } from "../types";

/**
 * `updates.md` §5.1's two commands — the explicit check, and the switch that
 * governs the silent one.
 *
 * **Their own file rather than `helpCommands.ts` or `toggleCommands.ts`**, and
 * neither placement was arbitrary:
 *
 * - `toggleCommands.ts`'s `DRAFTING_TOGGLES` is not a list of booleans, it is
 *   §2.3's DRAFTING MODES, and `toggleCommands.test.ts` enforces that by
 *   requiring a status-bar indicator for every row in it. That rule is right —
 *   "a mode a drafter cannot see is one they cannot turn off" — and it is why
 *   `autoUpdateCheck` must not be a row. A preference about network polling is
 *   not a mode, and giving it permanent chrome would be the opposite of what §5
 *   asks for.
 * - `helpCommands.ts` is the licence module's neighbours: three documents and
 *   three mail links, all of which reach `draftHost`. This reaches the updater.
 */

/**
 * Help ▸ Check for Updates… — §5.1.
 *
 * ⚠⚠ **It answers even when the answer is "nothing"**, which is the entire
 * reason §5.1 lists it separately from the silent check: *"a result either way
 * ('You're up to date' is a useful answer; silence is not)"*. The silent path
 * deliberately shows nothing on a null result; this path cannot, because the
 * drafter asked a question and silence would read as a broken button.
 *
 * ⚠ **`explicit: true` skips both gates** — the four-hour interval AND
 * `autoUpdateCheck`. Telling somebody who has just asked that automatic checks
 * are switched off answers a question they did not ask.
 */
export const checkForUpdatesCommand: CommandDef = {
  id: "help.updates",
  title: "Check for Updates…",
  aliases: ["checkforupdates", "checkupdates", "updates"],
  async run(ctx: CommandContext) {
    const store = useUpdaterStore.getState();
    // ⚠ Reported rather than left silent. `isSupported()` is false in
    // `npm run dev`, which has no Tauri runtime — and a Check for Updates that
    // did nothing at all in a browser build looks exactly like one that is
    // broken in a packaged build. Say which it is.
    if (!store.host.isSupported()) {
      ctx.echo(
        `${t("updates.refuse.notDesktop", { version: VERSION.display })} ${t("updates.echo.downloadsAt")}`,
        "error",
      );
      return;
    }
    ctx.echo(t("updates.echo.checking"));
    await store.runCheck(Date.now(), useSettingsStore.getState().drafting.autoUpdateCheck, true);
    // ⚠ Read the store BACK rather than reporting what was awaited. `runCheck`
    // returns void and settles the state itself, and the state is what the
    // status bar is already showing — reporting anything else would make the
    // command line and the status bar two accounts of one check.
    const after = useUpdaterStore.getState();
    ctx.echo(
      explicitResult(after, VERSION.display, updaterText(), sourceOf(after.host)),
      after.stage === "error" ? "error" : undefined,
    );
    // The panel, but ONLY on an offer, and only because the drafter asked. §5
    // forbids a modal on the silent path; it does not ask an explicit check to
    // withhold the thing the drafter opened it to find.
    if (after.stage === "available") bus.emit("updater:open", {});
  },
};

/**
 * §5.1's `[x] Check for updates automatically`.
 *
 * Written as `ON` / `OFf` / bare-Enter-flips, which is the shape every other
 * settings toggle in Draft answers to — the command must not be the one surface
 * where the same gesture means something else.
 */
export const autoUpdateCommand: CommandDef = {
  id: "settings.autoupdate",
  title: "Check for Updates Automatically",
  aliases: ["autoupdate", "updatecheck"],
  async run(ctx: CommandContext) {
    const current = useSettingsStore.getState().drafting.autoUpdateCheck;
    const res = await ctx.getValue({
      prompt: flipPrompt(t("flip.subject.autoUpdate"), current),
      keywords: ["ON", "OFf"],
      defaultValue: 0,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : !current;
    useSettingsStore.getState().setDrafting({ autoUpdateCheck: next });
    ctx.echo(
      next
        ? t("updates.echo.autoOn")
        : // ⚠ Says where the way back is. A drafter who turns this off and then
          // wants an update has not lost the ability to get one, and the
          // sentence that says so costs nothing.
          t("updates.echo.autoOff"),
    );
  },
};

export const updateCommands = [checkForUpdatesCommand, autoUpdateCommand];
