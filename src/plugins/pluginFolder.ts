import type { DirEntry } from "../ui/common/fileDialogModel";

/**
 * §Phase 6's plugin folder — what is in it, and why each file is or is not a
 * plugin (`PHASE6_PLUGIN_SCOPE.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **NOTHING HERE EXECUTES ANYTHING, and that is the slice.** This lists and
 * REFUSES. The worker host is the next step, and building discovery first is
 * what lets the folder, the settings row and the refusals be driven before any
 * dropped-in code runs at all.
 *
 * ⚠ **The classifier is a PURE FUNCTION over `DirEntry[]`, deliberately.**
 * Reading a directory needs Tauri, and anything behind `hasTauri()` is invisible
 * to both vitest and the browser preview — this repo has shipped an unclosable
 * app through exactly that gap. So the IO is a thin shell in `pluginHost.ts` and
 * every rule lives here, where the suite can drive it.
 */

/** A file the folder offers, and what Draft makes of it. */
export interface PluginCandidate {
  /** The file's own name, as the drafter sees it in their folder. */
  readonly file: string;
  readonly path: string;
  /**
   * The id a plugin's commands are namespaced under — `plugin.<id>.<name>`.
   *
   * ⚠⚠ **From the FILENAME, and reserved.** A plugin cannot choose it, because
   * a chosen id is one a second plugin can also choose, and the whole point of
   * the prefix is that `registry.all()` can be filtered into "what Draft ships"
   * and "what this drafter installed". Two plugins claiming one id would put a
   * command on the published register that Draft does not ship.
   */
  readonly id: string;
  /** Null when this file is a plugin as far as discovery can tell. */
  readonly refusal: RefusalReason | null;
}

/**
 * ⚠ A CODE, not a sentence. The consumer is a command that must translate it,
 * and `RefusalCode` in the bridge is the same shape for the same reason.
 */
export type RefusalReason =
  | "not-javascript"
  | "hidden"
  | "is-a-directory"
  | "empty-file"
  | "too-large"
  | "bad-name"
  | "duplicate-name";

/**
 * ⚠⚠ **A CEILING, because a plugin is read into memory before it is run.**
 * 2 MB is far above anything hand-written and far below a file that would stall
 * the app — a drafter who points Draft at their Downloads folder should get a
 * refusal, not a hang. It is a guard against an accident, not against an
 * attacker: somebody who wants to hurt you does not need a large file.
 */
export const MAX_PLUGIN_BYTES = 2_000_000;

/**
 * The id for a filename, or null if the name cannot be one.
 *
 * ⚠ Lowercase, and the SAME shape a command alias must satisfy, because these
 * ids end up inside command ids. A name with a dot in it would produce
 * `plugin.my.thing.hello`, which no longer parses as three parts.
 */
export function pluginIdFor(file: string): string | null {
  const stem = file.replace(/\.[^.]*$/, "").toLowerCase();
  return PLUGIN_ID_RE.test(stem) ? stem : null;
}

/**
 * What an id may be made of.
 *
 * ⚠⚠ **EXPORTED so that the consent gate tests the SAME rule.** A second copy
 * of this pattern would be one that can drift, and the direction it would drift
 * in is a string this file rejects being accepted as a plugin's identity
 * somewhere else. ⚠ **No dot, which is what keeps `plugin.<id>` unambiguous.**
 */
export const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Classify one folder listing. Order is the folder's; nothing is dropped.
 *
 * ⚠⚠ **Every entry comes back, refused ones included.** A loader that silently
 * skipped what it did not like would answer "no plugins" for a folder with four
 * files in it, and the drafter's next move would be to check the folder — where
 * the files plainly are. **The refusal is the product**, and §13.2's rule
 * applies here as much as to an import: a loss is reported, never silent.
 */
export function classifyFolder(entries: readonly DirEntry[]): PluginCandidate[] {
  const claimed = new Map<string, string>();
  const out: PluginCandidate[] = [];
  for (const e of entries) {
    const id = pluginIdFor(e.name);
    const refusal = refuse(e, id, claimed);
    if (!refusal && id) claimed.set(id, e.name);
    // ⚠ A REFUSED file carries no id, even when its NAME would make a fine one.
    // `readme.md` has a perfectly good stem; giving it an id would let something
    // downstream namespace commands against a file Draft refused to load.
    out.push({ file: e.name, path: e.path, id: refusal ? "" : (id ?? ""), refusal });
  }
  return out;
}

function refuse(
  e: DirEntry,
  id: string | null,
  claimed: Map<string, string>,
): RefusalReason | null {
  // ⚠ Directories first: a folder called `thing.js` is not a plugin, and asking
  // about its extension before its kind would call it one.
  if (e.isDir) return "is-a-directory";
  // ⚠ Hidden files are the editor's, not the drafter's — `.plugin.js.swp` and
  // every autosave artefact. Refused by NAME rather than by content, because
  // the alternative is reading files nobody asked us to read.
  if (e.hidden || e.name.startsWith(".")) return "hidden";
  if (!/\.m?js$/i.test(e.name)) return "not-javascript";
  if (e.size <= 0) return "empty-file";
  if (e.size > MAX_PLUGIN_BYTES) return "too-large";
  if (!id) return "bad-name";
  /**
   * ⚠⚠ **`plugin.js` and `Plugin.mjs` are ONE id, and the second is refused.**
   * The ids are lowercased so they can key command ids, so two files that differ
   * only in case or extension collide — and a collision that silently took the
   * last one would make which plugin ran depend on the order the filesystem
   * happened to return. **`register()` throws on a duplicate command id, so this
   * would surface as a crash on load rather than as a name clash.**
   */
  if (claimed.has(id)) return "duplicate-name";
  return null;
}

/** The candidates that are plugins. ⚠ Never the whole list — see `classifyFolder`. */
export const acceptedOf = (all: readonly PluginCandidate[]): PluginCandidate[] =>
  all.filter((c) => c.refusal === null);
