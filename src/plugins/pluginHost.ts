import { hasTauri, isDir, listDir } from "../ipc/commands";
import { isBrowserDirPath } from "../ipc/browserDirs";
import { classifyFolder, type PluginCandidate } from "./pluginFolder";

/**
 * Reading the plugin folder — the thin IO half of `pluginFolder.ts`.
 *
 * ⚠⚠ **Everything that DECIDES anything lives next door, in a pure function.**
 * This file is behind `hasTauri()`, and this repo has shipped a defect through
 * exactly that gap: code behind that guard is invisible to vitest AND to the
 * browser preview, so a rule written here would be watched by nothing. What is
 * here is a directory read and nothing else.
 *
 * ⚠ **Read, never watched** — §7.5a's library made this call and the reasoning
 * transfers with a stronger reason: *the folder is read when the panel opens,
 * because the honest answer to "a drafter dropped a new one in" is to look again
 * rather than to invent an invalidation rule that will be wrong once.* A watcher
 * over EXECUTABLE files is worse than that — it would re-run whatever an
 * editor's autosave wrote mid-keystroke.
 */

export type FolderProblem = "no-folder" | "not-a-folder" | "unreadable" | "no-host";

export interface FolderReading {
  /** Every entry the folder offered, refusals included. */
  readonly found: readonly PluginCandidate[];
  /** Why there is nothing to report, when there is nothing to report. */
  readonly problem: FolderProblem | null;
}

const nothing = (problem: FolderProblem): FolderReading => ({ found: [], problem });

/**
 * What is in the plugin folder right now.
 *
 * ⚠ **Never throws and never rejects.** A folder that has been deleted, renamed
 * or unplugged is an ordinary Tuesday, and a plugin loader that took the app
 * down over one would be a worse failure than the one it reported. Every
 * outcome is a value.
 */
export async function readPluginFolder(folder: string): Promise<FolderReading> {
  if (!folder.trim()) return nothing("no-folder");
  // ⚠ A browser or a test has no filesystem. Not an error and not empty-because
  // -nothing-is-there: those are different answers and the caller must be able
  // to tell them apart.
  if (!hasTauri() && !isBrowserDirPath(folder)) return nothing("no-host");
  try {
    if (!(await isDir(folder))) return nothing("not-a-folder");
    return { found: classifyFolder(await listDir(folder)), problem: null };
  } catch {
    // ⚠ A permission error and a vanished drive arrive the same way here, and
    // the honest report is that Draft could not read it — not a guess at which.
    return nothing("unreadable");
  }
}
