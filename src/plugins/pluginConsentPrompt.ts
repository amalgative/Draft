import { t } from "../i18n/t";
import type { CommandDef } from "../commands/types";
import {
  approvePlugin,
  consentState,
  loadedHash,
  type ConsentState,
} from "./pluginConsent";

/**
 * Asking the drafter whether a plugin may read this drawing — §5.3's first read.
 *
 * ⚠⚠ **AN UNREGISTERED `CommandDef`, run through the session the plugin's own
 * dispatch already holds.** The prompt machinery — `getValue`, the keywords, the
 * command line, Escape — is `CommandContext`'s, and reaching it any other way
 * would mean a second prompt surface that behaves almost like the first. **A
 * plugin must not be able to invoke this**, so it is built per ask and never
 * enters the register.
 *
 * ⚠ Which is also why there is no id anyone could type: a drafter typing the
 * consent command out of nowhere would be approving a plugin that had not asked.
 */

/**
 * ⚠⚠ **TWO SENTENCES, NOT TWO SPELLINGS OF ONE.** *"A new plugin wants to read
 * your drawing"* and *"this plugin has CHANGED since you approved it"* are
 * different facts about the drafter's own history, and the second is the whole
 * reason consent is keyed on a hash. **They are separate catalogue keys so that
 * the collapse the code refuses is also impossible in the translation.**
 */
const explainMessage = (state: ConsentState, plugin: string): string =>
  state === "changed"
    ? t("plugins.consent.echo.changed", { plugin })
    : t("plugins.consent.echo.new", { plugin });

/**
 * The ask, for one plugin, against the source it is actually running.
 *
 * ⚠ The hash is read from what was LOADED rather than passed in, so an approval
 * can never be recorded against source other than the code that asked for it.
 */
export function pluginConsentAsk(pluginId: string, onAnswer: (allowed: boolean) => void): CommandDef {
  return {
    id: `plugin.${pluginId}.__consent`,
    // ⚠⚠ A KEY, not a literal. The command line renders the name of whatever is
    // running, so this string reaches a French drafter's screen — "unregistered"
    // describes its reachability, not its language.
    title: t("plugins.consent.title"),
    aliases: [],
    async run(ctx) {
      const hash = loadedHash(pluginId);
      if (!hash) {
        // ⚠ Nothing is running under this id. Refuse rather than ask about a
        // plugin that cannot be described — and never approve on the way out.
        onAnswer(false);
        return;
      }
      const state = consentState(pluginId, hash);
      if (state === "approved") {
        onAnswer(true);
        return;
      }
      ctx.echo(explainMessage(state, pluginId));
      const res = await ctx.getValue({
        prompt: t("plugins.consent.prompt.allow", { plugin: pluginId }),
        keywords: ["Yes", "No"],
      });
      // ⚠⚠ CANCELLED IS NO. Escape must never be a grant, and a drafter who
      // dismisses a permission question has not answered it.
      const allowed = res.kind === "keyword" && res.keyword === "Yes";
      if (allowed) approvePlugin(pluginId, hash);
      if (allowed) ctx.echo(t("plugins.consent.echo.allowed", { plugin: pluginId }));
      onAnswer(allowed);
    },
  };
}
