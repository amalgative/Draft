import { t } from "../../i18n/t";
import { ASSISTANT_PROVIDERS, providerById, type ProviderId } from "../../assistant/providers";
import { clearKey, hasKey, setKey } from "../../assistant/keyStore";
import type { CommandDef } from "../types";

/**
 * AIKEY — give a provider its API key, and never see it again.
 *
 * ⚠⚠ **NAMED FOR WHAT A DRAFTER DOES, not for what the Rust stores.** The
 * command underneath is `secrets_save`; a drafter is *adding a key to a
 * provider*, not managing secrets. It sits in the family they already have —
 * `MCPBRIDGE`, `AIACCESS`, `PLUGINS` — and somebody who knows `AIACCESS`
 * guesses `AIKEY`. (Named by the PM, 2026-09-06.)
 *
 * ⚠⚠ **IT NEVER ECHOES A KEY, NOT EVEN MASKED**, and that needed a change one
 * floor down: `submitText` echoes every typed answer into the command log, which
 * §10.4 caps and a drafter can scroll. **`StringRequest.secret` is what makes
 * this command's promise keepable** — without it the key is in the transcript
 * before this file is resumed.
 */

/** ⚠ A `…Message` helper: the echo inventory cannot see into a ternary. */
const stateMessage = (provider: ProviderId): string =>
  hasKey(provider)
    ? t("aiKey.state.stored", { provider })
    : t("aiKey.state.none", { provider });

/** ⚠ Ids as keywords: provider names are proper nouns, and a keyword must stay canonical. */
const KEYED = ASSISTANT_PROVIDERS.filter((p) => p.needsKey).map((p) => p.id);

/**
 * ⚠ A `…Message` helper rather than a ternary inside `ctx.echo(...)`.
 * `echoInventory` reads a call's first token, so a ternary argument is unkeyed
 * however keyed both branches are — the ruling is to fix it at the source.
 *
 * ⚠⚠ It says WHICH of the two happened: *"removed"* for a key that was never
 * there would tell a drafter they had one.
 */
function removalMessage(provider: ProviderId): string {
  return clearKey(provider)
    ? t("aiKey.echo.removed", { provider })
    : t("aiKey.echo.unchanged", { provider });
}

export const aiKeyCommand: CommandDef = {
  id: "settings.aikey",
  title: "AI Key",
  aliases: ["aikey", "apikey"],

  async run(ctx) {
    // ⚠ The state of every provider FIRST, so the drafter chooses knowing which
    // are already set — and it names providers, never values.
    for (const id of KEYED) ctx.echo(stateMessage(id));

    const which = await ctx.getString({
      prompt: t("aiKey.prompt.provider"),
      keywords: KEYED,
      defaultValue: "",
    });
    if (which.kind === "cancelled") return;
    const chosen = (which.kind === "keyword" ? which.keyword : which.value.trim()) as ProviderId;
    const provider = providerById(chosen);
    if (!provider || !provider.needsKey) {
      // ⚠ Named rather than ignored: a drafter who typed a provider that takes
      // no key has learnt something, and silence teaches them nothing.
      ctx.echo(t("aiKey.refuse.noSuchProvider", { provider: chosen }), "error");
      return;
    }

    const entered = await ctx.getString({
      prompt: t("aiKey.prompt.key", { provider: chosen }),
      keywords: ["Remove"],
      /**
       * ⚠⚠ **THE FLAG THIS COMMAND EXISTS AROUND.** Without it the key is
       * echoed into the transcript by the session before `run` continues, and
       * nothing this file does afterwards can take it back.
       */
      secret: true,
      defaultValue: "",
    });
    if (entered.kind === "cancelled") return;

    if (entered.kind === "keyword") {
      // ⚠ Says which of the two happened. "Removed" for a key that was never
      // there would tell a drafter they had one.
      ctx.echo(removalMessage(chosen));
      return;
    }

    const value = entered.value.trim();
    if (!setKey(chosen, value)) {
      ctx.echo(t("aiKey.echo.unchanged", { provider: chosen }));
      return;
    }
    // ⚠⚠ Names the PROVIDER, never the value — and says plainly that Draft will
    // not show it again, so a drafter keeps their own copy.
    ctx.echo(t("aiKey.echo.stored", { provider: chosen }));
  },
};
