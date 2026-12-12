import { registry } from "../commands/registryCore";
import type { CommandDef } from "../commands/types";

/**
 * A plugin's own commands — the one verb a bridge client never needed.
 *
 * ⚠⚠ **THIS IS THE WHOLE OF WHAT MAKES A PLUGIN DIFFERENT.** Everything else it
 * does, an AI client over the socket already does through the same `dispatch()`.
 * `plan.md`'s Phase 6 line is *"Plugin API, scripting, custom commands"*, and
 * this is the third of those.
 *
 * ⚠ **A registered command is reachable from EVERY channel at once** — the
 * command line, the ribbon, a macro, the MCP bridge. *Commands are not
 * stage-gated*; only panels are. So a mistake here is not confined to plugins.
 */

/** Why a registration was refused. ⚠ A code: the consumer is a plugin, not a person. */
export type RegisterRefusal =
  | "bad-id"
  | "id-taken"
  | "alias-taken"
  | "not-namespaced";

export interface RegisterResult {
  readonly ok: boolean;
  readonly refusal: RegisterRefusal | null;
  /**
   * What already owns the thing that was refused.
   *
   * ⚠⚠ **NAMED, because "id-taken" alone is unactionable.** A plugin author
   * told only that an id is taken cannot tell whether they clashed with Draft,
   * with another plugin, or with themselves on a reload.
   */
  readonly heldBy: string | null;
}

const ok: RegisterResult = { ok: true, refusal: null, heldBy: null };
const no = (refusal: RegisterRefusal, heldBy: string | null = null): RegisterResult => ({
  ok: false,
  refusal,
  heldBy,
});

/** The id every command from `pluginId` must start with. */
export const prefixFor = (pluginId: string): string => `plugin.${pluginId}.`;

/**
 * Register one command on behalf of a plugin.
 *
 * ⚠⚠ **REFUSES, never throws.** `registry.register` throws on a duplicate id,
 * which for a plugin means a load that dies rather than a plugin that is told
 * no. **A plugin is a program: it gets a code and decides.**
 */
export function registerPluginCommand(pluginId: string, def: CommandDef): RegisterResult {
  const prefix = prefixFor(pluginId);
  if (!def.id.startsWith(prefix)) return no("not-namespaced");
  // ⚠ The tail must be something, or `plugin.demo.` is a command id.
  if (def.id.length <= prefix.length) return no("bad-id");

  const existing = registry.get(def.id);
  if (existing) return no("id-taken", existing.id);

  /**
   * ⚠⚠ **AN ALIAS A CORE COMMAND OWNS IS REFUSED, NOT SHADOWED.**
   * `registry.register` says a shadowed core alias is a bug and then emits a
   * `console.warn` **no drafter will ever see** — so a plugin taking `L` from
   * LINE would be invisible and maddening. **For a plugin it is a refusal**, and
   * the reason it can be one here is that a plugin is told and can rename.
   */
  for (const alias of def.aliases) {
    const held = registry.resolve(alias);
    if (held) return no("alias-taken", held.id);
  }

  registry.register(def);
  return ok;
}

/**
 * Withdraw everything `pluginId` registered.
 *
 * ⚠⚠ **A command must not outlive the worker that answers it.** Reachable and
 * dead is worse than absent: the command line would offer it, the ribbon would
 * draw it, and running it would reach a plugin that is gone. **Called on stop
 * and on reload, and a prefix sweep cannot drift from what was registered.**
 */
export function withdrawPluginCommands(pluginId: string): number {
  return registry.unregisterPrefix(prefixFor(pluginId));
}
