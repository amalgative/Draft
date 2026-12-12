import { canonicalPath, recentLoad, recentSave } from "../../ipc/commands";
import { sameFile } from "./pathIdentity";
import { bus } from "../../ipc/bus";
import { browserPathReachable } from "../../ipc/browserFiles";

/**
 * The recently-opened list (`spec.md` §13).
 *
 * ⚠⚠ **THE MECHANISM EXISTED AND NOTHING USED IT.** `recent_load` and
 * `recent_save` are Rust commands with a store behind them, wrapped in
 * `ipc/commands.ts` — and a sweep for callers found **none, in either
 * direction**. Nothing wrote a path and nothing read one, so the list was
 * permanently empty and no surface could have shown it. The eleventh instance of
 * this project's oldest shape: the engine being finished is not the feature
 * being available.
 *
 * ⚠ Found while adding the chooser's Recent sidebar, which is exactly how it
 * should be found — building the reader is what proves whether anything writes.
 */

/**
 * How many to keep.
 *
 * ⚠ **A short list on purpose.** Recent is for "the thing I was just working
 * on"; forty entries is a file manager, and a drafter scanning forty paths would
 * be faster opening the chooser.
 */
const KEEP = 10;

/**
 * The list, newest first. Never throws — a bad list costs a convenience.
 *
 * ⚠⚠ **In a browser, only what can still be OPENED** (WEB_SCOPE W3). An
 * upload's `mem:` token dies with the page, and listing it after a reload
 * offers a door that can only refuse; a handle's `fsa:` token lives as long as
 * its handle is kept. Reading rewrites nothing; the stored list sheds the dead
 * entries the next time `rememberRecent` writes it, since it starts from this.
 */
export async function loadRecent(): Promise<string[]> {
  try {
    const json = await recentLoad();
    if (!json) return [];
    const parsed = JSON.parse(json) as unknown;
    const paths = Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
    const reachable = await Promise.all(paths.map((p) => browserPathReachable(p)));
    return paths.filter((_, i) => reachable[i]);
  } catch {
    return [];
  }
}

/**
 * The list after opening `path`, given what each entry resolves to.
 *
 * ⚠⚠ **PURE, and separate from the IPC that resolves the paths**, on
 * `recoveryPlan`'s and `templatesToWrite`'s pattern: `canonicalPath` answers
 * `null` outside Tauri — *the path neither harness runs* — so a test driving the
 * async wrapper could never reach the case this exists for. Here the resolutions
 * are arguments and every cell is reachable.
 *
 * ⛔⛔ **DEDUPLICATED ON FILE IDENTITY, NOT ON THE STRING.** Measured on a real
 * `recent.json`: `/home/me/…/ruler-check.amdr` and
 * `/var/home/me/…/ruler-check.amdr` are **one inode** — `/home` is a symlink
 * to `var/home` on Fedora atomic — and held **two of the ten slots.** The
 * promise below was already written and already broken for a whole distribution
 * family, plus anyone with a bind mount or a symlinked home.
 *
 * ⚠ **The newest spelling wins.** The entry a drafter just opened is the one
 * they will recognise, and keeping the older spelling of the same file would
 * make the list look unchanged after an open.
 */
export function recentAfterOpening(
  path: string,
  canonical: string | null,
  existing: readonly string[],
  /** Each entry's resolved form, positionally. `null` is "could not tell". */
  canonicals: readonly (string | null)[],
): string[] {
  return [
    path,
    ...existing.filter((p, i) => !sameFile(path, canonical, p, canonicals[i] ?? null)),
  ].slice(0, KEEP);
}

/**
 * Put `path` at the top, and never twice.
 *
 * ⚠ **Deduplicated on the FILE, and the newest wins.** Opening the same drawing
 * five times in a morning must not fill the list with it — the entry is not "an
 * event", it is "this file, last touched then".
 *
 * ⚠ **Never throws, and never blocks the caller.** This runs after a successful
 * save or open; a recent list that could not be written must not turn a
 * completed save into a reported failure.
 *
 * ⚠ Up to eleven resolutions per call, which is why they are gathered in one
 * `Promise.all` rather than awaited in a loop. A list already holding a
 * duplicate heals the next time either file is opened, rather than on read —
 * `loadRecent` is called on every refresh and must stay cheap.
 */
export async function rememberRecent(path: string): Promise<void> {
  if (!path) return;
  try {
    const existing = await loadRecent();
    const [canonical, ...canonicals] = await Promise.all([
      canonicalPath(path).catch(() => null),
      ...existing.map((p) => canonicalPath(p).catch(() => null)),
    ]);
    const next = recentAfterOpening(path, canonical ?? null, existing, canonicals);
    await recentSave(JSON.stringify(next));
    // ⚠ Announced from HERE, the one place that writes the list, so every route
    // that records a path — save, open, and whatever records one next — tells
    // the surfaces without each having to remember to.
    bus.emit("recent:changed", undefined);
  } catch {
    // Deliberately silent: see above.
  }
}
