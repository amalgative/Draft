/**
 * What a name TYPED into the chooser's name field points at — in OPEN mode,
 * and since 2026-10-06 in SAVE mode too (see `joinIn` for why it was not).
 *
 * ⚠⚠ **Found by the PM driving the built app, 2026-10-03: the field was
 * decoration in open mode.** With the chooser in a folder holding `doors.dxf`,
 * typing `doors.dxf` and pressing Open did nothing; Enter in the field did
 * nothing; a full path did nothing — and nothing said so. The Open button was
 * computed from the SELECTION alone (`acceptEnabled`), so with no row selected
 * it was disabled, and `acceptAction` answered `none` for Enter. Only a click or
 * a double-click on a row could open anything.
 *
 * ⚠ **A separate file from `fileDialogAccept.ts` on purpose**, for the reason
 * `fileDialogChoice.ts` gives: that one is byte-identity gated against Redline's
 * copy by `chooserDrift.test.ts`. A new module back-ports by being copied and
 * leaves the pinned file alone. Imports nothing — `ui/common` is portable.
 */

/** Where a typed entry resolves to, and whether it was a bare name. */
export interface TypedTarget {
  /** The absolute path the text names, with `.` and `..` folded. */
  readonly path: string;
  /** The text as typed, trimmed — what a refusal quotes back. */
  readonly typed: string;
  /**
   * True for a plain NAME with no separator in it (`/`, and on a Windows
   * folder `\` too). A bare name is looked for in the folder on screen, so its
   * refusal says "here"; a path names its own place, so its refusal quotes the
   * path instead.
   */
  readonly bare: boolean;
}

/**
 * A path taken apart: the ROOT it cannot climb above, the parts below it, and
 * the separator it is written with.
 *
 * ⚠⚠ **Windows paths, found by Sequence porting this file, 2026-10-03.** The
 * first version knew only `/`: on a Windows folder `C:\Users\me` it produced
 * `/C:\Users\me/x`, and `D:\jobs` typed in the location bar was joined onto
 * the folder on screen as if it were a name. Draft ships on Windows.
 */
interface Parsed {
  readonly kind: "posix" | "drive" | "unc";
  /** `""` for POSIX, `C:` for a drive, `\\server\share` (in `sep`) for UNC. */
  readonly root: string;
  readonly parts: readonly string[];
  readonly sep: "/" | "\\";
}

/** Both separators — the split for anything Windows-shaped. */
const EITHER = /[\\/]+/;

/** The separator a Windows path is written with: its first one, else `\`. */
const styleOf = (text: string): "/" | "\\" => (text.match(/[\\/]/)?.[0] === "/" ? "/" : "\\");

/**
 * A drive path: `C:\…`, `C:/…`, or `C:` alone.
 *
 * ⚠ `C:` alone is the DRIVE'S ROOT here, as Explorer's address bar reads it.
 * Windows itself reads it as "the current folder on drive C", which a chooser
 * has no way to know, and a drafter typing `D:` means "take me to D".
 *
 * ⚠ `C:name` (no separator) is the same drive-relative form, and is read the
 * same way — but ONLY on a Windows folder. On a POSIX folder `a:b.dxf` is an
 * ordinary file name, and is left one.
 */
const driveOf = (text: string, windowsDir: boolean): RegExpMatchArray | null =>
  text.match(windowsDir ? /^([A-Za-z]):(.*)$/s : /^([A-Za-z]):((?:[\\/].*)?)$/s);

/**
 * A UNC path: `\\server\share\…`, the share being the root.
 *
 * ⚠ **`//server/share` is UNC only on a Windows folder.** On POSIX a leading
 * `//` is the root written twice, and the existing behaviour — `//work` is
 * `/work` — is kept. `\\` is UNC everywhere: no drafter types two backslashes
 * to mean anything else.
 */
const uncOf = (text: string, windowsDir: boolean): RegExpMatchArray | null =>
  (windowsDir || text.startsWith("\\\\")) ? text.match(/^[\\/]{2}([^\\/]+)(?:[\\/]+([^\\/]+))?(.*)$/s) : null;

/** An ABSOLUTE path as written, or null for one that is relative to something. */
function absolute(text: string, windowsDir: boolean): Parsed | null {
  const unc = uncOf(text, windowsDir);
  if (unc) {
    const sep = text[0] === "/" ? "/" : "\\";
    const root = sep + sep + unc[1] + (unc[2] ? sep + unc[2] : "");
    return { kind: "unc", root, parts: unc[3].split(EITHER), sep };
  }
  const drive = driveOf(text, windowsDir);
  if (drive) {
    return { kind: "drive", root: `${drive[1]}:`, parts: drive[2].split(EITHER), sep: styleOf(drive[2]) };
  }
  if (!windowsDir && text.startsWith("/")) return { kind: "posix", root: "", parts: text.split("/"), sep: "/" };
  return null;
}

/** Whether the folder on screen is a Windows path — a drive, or `\\` UNC. */
const isWindowsDir = (dir: string): boolean => /^[A-Za-z]:([\\/]|$)/.test(dir) || dir.startsWith("\\\\");

/**
 * `.` and `..` folded, empty segments dropped.
 *
 * ⚠ **`..` never climbs above the ROOT** — `/`, `C:\` or `\\server\share`.
 * The parts are BELOW the root, so popping an empty list is a no-op: `C:\..`
 * is `C:\`, the same answer `/..` gives on POSIX and Windows gives itself.
 */
function fold(parts: readonly string[]): string[] {
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out;
}

function format(p: Parsed): string {
  const parts = fold(p.parts);
  if (p.kind === "posix") return "/" + parts.join("/");
  // A drive root keeps its separator (`C:\`); a UNC root does not need one.
  if (p.kind === "drive") return p.root + p.sep + parts.join(p.sep);
  return parts.length ? p.root + p.sep + parts.join(p.sep) : p.root;
}

/**
 * Resolve what was typed against the folder being browsed.
 *
 * - An absolute path stands as written: POSIX `/…`, a drive `C:\…` / `C:/…` /
 *   `C:`, or UNC `\\server\share\…`.
 * - On a Windows folder, a path opening with ONE separator (`\jobs`, `/jobs`)
 *   is from the root of the folder's own drive or share, as Windows reads it.
 * - Anything else is relative to `dir` — a bare `doors.dxf`, or `sub/doors.dxf`,
 *   or `..\import\doors.dxf` — and is written in the FOLDER'S separator style,
 *   whatever mix was typed.
 *
 * ⚠ **On a POSIX folder only `/` separates.** A backslash is a legal character
 * in a Linux file name, so `a\b.dxf` there is one name, as before.
 *
 * ⚠ **`.` and `..` are folded LEXICALLY**, so the path handed back to the
 * caller is the one a drafter would write — it is stored as the drawing's file
 * path and shown in the recent list, where `/a/b/../c.dxf` reads as noise. The
 * component then stats the FOLDED path, so what is checked and what is returned
 * are one string; through a symlinked folder `..` therefore means the parent
 * as WRITTEN, not the kernel's parent — the same reading a shell's `cd ..` gives.
 *
 * Returns null for empty input: nothing was typed, so nothing is asked.
 */
export function typedTarget(dir: string, text: string): TypedTarget | null {
  const typed = text.trim();
  if (!typed) return null;
  const folder = folderOf(dir);
  const separates = folder.windows ? /[\\/]/ : /\//;
  const own = absolute(typed, folder.windows);
  const target: Parsed = own
    ? own
    : folder.windows && /^[\\/]/.test(typed)
      ? { ...folder.base, parts: folder.split(typed) }
      : { ...folder.base, parts: [...folder.base.parts, ...folder.split(typed)] };
  return { path: format(target), typed, bare: !own && !separates.test(typed) };
}

/**
 * The folder on screen, parsed once: whether it is a Windows path, its parsed
 * form, and how text joined to it is split.
 *
 * ⚠ **The ONE place a folder's separator rules live.** `typedTarget`,
 * `joinIn` and `leafOf` all read them from here, so the chooser cannot come to
 * join a name one way and take it apart another.
 */
function folderOf(dir: string): { windows: boolean; base: Parsed; split: (t: string) => string[] } {
  const windows = isWindowsDir(dir);
  // ⚠ A folder that parses as nothing (empty, or not a path) is the POSIX root,
  // which is what the first version's string join made of it.
  const base = absolute(dir, windows) ?? { kind: "posix" as const, root: "", parts: [], sep: "/" as const };
  return { windows, base, split: (t) => t.split(windows ? EITHER : "/") };
}

/**
 * A NAME inside the folder `dir` — New Folder, New File, Rename.
 *
 * ⚠⚠ **Replaces `joinPath` in the chooser, which always wrote `/`.** On the
 * Windows folder `C:\Users\me` a save of `plan` became `C:\Users\me/plan.amdr`.
 * Windows opened that file — its file APIs take either separator — so nothing
 * failed; but the spelling then differed from the one the host's own listing
 * gives the same file (`std::fs::read_dir` joins with `\`), and that spelling
 * is what is stored as the drawing's path, shown in Recent, and compared to
 * keep one file in one tab. Joined here in the FOLDER'S style instead.
 *
 * ⚠ `joinPath` itself is NOT changed: `fileDialogModel.ts` is byte-identity
 * gated against Redline's copy. This file is not, and is where the separator
 * rules already are.
 *
 * ⚠ The name is split on the folder's separators and `.`/`..` are folded, as
 * for relative text in `typedTarget` — so `sub\plan` lands in `sub` and comes
 * out in one style. An ABSOLUTE name is not honoured here: each of these makes
 * or renames something IN the folder on screen.
 *
 * ⛔⛔ **SAVE IS NOT ONE OF THEM ANY MORE, and it was until 2026-10-06.** Its
 * name field is TYPED TEXT, like Open's, and through this a typed absolute
 * path lost its leading separator and was joined onto the folder: in
 * `/home/me`, typing `/var/home/me/Plans/site.amdr` saved to
 * `/home/me/var/home/me/Plans/site.amdr`. Save resolves through
 * `typedTarget` now, the same rule as Open and the location bar.
 */
export function joinIn(dir: string, leaf: string): string {
  const folder = folderOf(dir);
  return format({ ...folder.base, parts: [...folder.base.parts, ...folder.split(leaf)] });
}

/**
 * The last name in `path` — what the chooser SHOWS for a file or folder.
 *
 * ⚠ Replaces `path.split("/").pop()`, which on `C:\Users\me\doors.dxf`
 * answered the whole path: the Rename button compared that with the name
 * field, called them different, and offered to rename a file to its own name.
 *
 * ⚠ **`""` for a ROOT** (`/`, `C:\`, `\\server\share`), which has no name;
 * a caller showing one writes `leafOf(p) || p`.
 *
 * ⚠ **A path is Windows-shaped by its own prefix** (a drive or `\\`), the
 * same test `typedTarget` makes of a folder. A POSIX path keeps a backslash
 * as part of its name.
 */
export function leafOf(path: string): string {
  const windows = isWindowsDir(path);
  // ⚠ Not `folderOf`: that reads an unparseable path as the ROOT, which is
  // right for a folder to join onto and wrong here — a relative `plan.dxf`
  // would have no name at all.
  const parsed = absolute(path, windows);
  return fold(parsed ? parsed.parts : path.split(windows ? EITHER : "/")).pop() ?? "";
}
