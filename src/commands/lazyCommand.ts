import type { CommandDef } from "./types";

/**
 * Wrap a heavyweight command so its metadata (`id`, `title`, `aliases`, etc.)
 * is synchronously registered at boot for autocomplete, menus, and settings,
 * while its engine implementation chunk is code-split and loaded only on first
 * invocation.
 */
export function lazyCommand(
  meta: Omit<CommandDef, "run">,
  load: () => Promise<CommandDef>,
): CommandDef {
  return {
    ...meta,
    async run(ctx) {
      const real = await load();
      return real.run(ctx);
    },
  };
}
