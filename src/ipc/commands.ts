import { t } from "../i18n/t";
import { decodeTextDxf } from "../io/dxfEncoding";
import { failureText, isEngineError } from "../failureText";
import {
  CONVERT_EXTENSIONS,
  OPEN_EXTENSIONS,
  OPEN_FORMAT_LABEL_KEYS,
  REFERENCE_EXTENSIONS,
  XREF_IMPORT_FORMATS,
} from "../commands/file/openFormats";
import { invoke } from "@tauri-apps/api/core";
import { queryGrantedLocalFonts, webFontBytesFor } from "./localFonts";
import { desktopOnly } from "./desktopOnly";
import {
  isBrowserPath,
  newWritePath,
  pickBrowserFiles,
  readBrowserBytes,
  readBrowserText,
} from "./browserFiles";
import {
  isLiveHandle,
  nativeFilesAvailable,
  pickSaveHandle,
  pickSaveHandleFormats,
  writeHandleBytes,
} from "./browserHandles";
import { isBrowserDirPath, isDirInBrowser, listDirInBrowser } from "./browserDirs";
import {
  browserAmdrAppendVersions,
  browserAmdrDeliver,
  browserAmdrRead,
  browserAmdrReadVersions,
  browserAmdrWrite,
} from "./browserDrawings";
import { mimeFor } from "./downloadMime";
import { download } from "./browserDownload";
import {
  recalledDir,
  requestFilePath,
  requestFilePaths,
  type FileFormat,
} from "../ui/common/fileDialogRequest";
import type { DirEntry } from "../ui/common/fileDialogModel";
import type { InstallSource } from "../updater/core/host";

/**
 * Typed wrappers over the Rust command surface. All filesystem/DB access crosses
 * this bridge (plan.md §3.1) — the frontend never touches fs directly.
 *
 * DEV fallback: when running in a plain browser (no Tauri runtime), these degrade
 * to browser-friendly stand-ins (settings via localStorage) so the app can be
 * exercised without the desktop shell. Production always runs inside Tauri.
 */
export function hasTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * ⛔ **THE RETIRED SLOT'S KEYS — read only by `legacySlot.ts`, to move what they
 * hold into recovery, and written by nothing.** Until W2 every `.amdr` picker in
 * the browser answered one fixed path, `dev-preview.amdr`, and a save stored the
 * drawing's JSON under these keys (WEB_SCOPE §2's "one save slot").
 */
export const LEGACY_DRAWING_PREFIX = "amalgative-draft-drawing:";
export const LEGACY_VERSIONS_PREFIX = "amalgative-draft-versions:";
export const LEGACY_SLOT_PATH = "dev-preview.amdr";
const LS_SETTINGS = "amalgative-draft-settings";
const LS_PROFILES = "amalgative-draft-profiles";
/** Exported for `legacySlot.ts`, which drops the retired slot from the browser's recent list. */
export const LS_RECENT = "amalgative-draft-recent";

/**
 * Draft's own formats — the drawing, the template and the `.amsys` system
 * definition (the same container, `amdr.ts`). ⚠ W2: a browser save
 * picker asked for one of these answers a NEW TOKEN (`newWritePath`) rather than
 * a bare name, so the file is kept per save target and delivered when complete
 * (`browserDrawings.ts`). This set was `SLOT_EXTENSIONS`, and every picker asked
 * for it answered the one localStorage slot.
 */
const DRAWING_EXTENSIONS: readonly string[] = ["amdr", "amdt", "amsys"];

/**
 * The name a browser DOWNLOAD takes, for a save picker that cannot ask.
 *
 * ⛔⛔ **This was `DEV_PATH`, and every export was named `dev-preview.amdr.dxf`.**
 * The writers append their extension to whatever the picker returned, so the
 * slot's name leaked into every file a drafter downloaded. The caller already
 * composes the right name — `<drawing name>.<ext>` — and passes it as
 * `defaultName`; the browser has no dialog in which to change it, so that name
 * IS the answer.
 *
 * ⚠ The extension is enforced here rather than trusted, because a download named
 * without one is a file the drafter's own machine cannot open by double-click.
 */
export function browserSaveName(defaultName: string, extension: string): string {
  const leaf = defaultName.split(/[\\/]/).pop() || "drawing";
  return leaf.toLowerCase().endsWith(`.${extension.toLowerCase()}`) ? leaf : `${leaf}.${extension}`;
}

/**
 * Where a browser SAVE AS writes — the one decision both save pickers share.
 *
 * | format | Chromium (W3) | Firefox, Safari |
 * |---|---|---|
 * | `.amdr` / `.amdt` | the browser's SAVE picker → a handle (`fsa:`) | a fresh `mem:` token, downloaded when complete (W2) |
 * | anything else | a download under the drawing's name (W1) | the same |
 *
 * ⚠⚠ **Only Draft's own formats get a handle.** The export writers DERIVE
 * paths from what the picker returns (`withExtension`, `${base}.csv`), and a
 * token derived from a handle's token names no handle — the export would
 * refuse where it downloads today. Save-in-place is the drawing's promise.
 *
 * ⚠ `null` only when the drafter cancelled the browser's save picker.
 */
async function browserSaveTarget(defaultName: string, label: string, extension: string): Promise<string | null> {
  const name = browserSaveName(defaultName, extension);
  if (!DRAWING_EXTENSIONS.includes(extension.toLowerCase())) return name;
  return nativeFilesAvailable() ? await pickSaveHandle(name, label, extension) : newWritePath(name);
}

/**
 * What a browser SAVE says after the file left the tab — `null` for nothing.
 *
 * ⚠⚠ **ONCE per page, and only where the browser COULD NOT do better.** A
 * drafter on Firefox or Safari who opened a drawing and pressed SAVE expected
 * their file to change; it did not, a new copy was downloaded, and saying so
 * once is the difference between a ruling (2026-09-23: upload/download
 * there) and a surprise. Every save after that is the same, and saying it every
 * time would train them to stop reading the command line.
 *
 * ⚠ Not in Chromium: a download there happens only for an upload with no
 * handle behind it, which the drafter chose by dropping a file.
 */
let downloadNoteSaid = false;
export function browserDeliveryNote(delivery: "download" | "inPlace" | undefined): string | null {
  if (delivery !== "download" || downloadNoteSaid || nativeFilesAvailable()) return null;
  downloadNoteSaid = true;
  return t("file.echo.browserSavedAsDownload");
}

/** ⚠ TEST ONLY — the page is new again. */
export function resetBrowserDeliveryNote(): void {
  downloadNoteSaid = false;
}

/**
 * Show a saved drawing in the platform's file manager.
 *
 * ⚠⚠ **`hasTauri()` is checked HERE, not by the caller.** The preview has no
 * file manager and no `invoke`, and an unguarded call there rejects with an
 * error the drafter never asked about. Returning the reason instead lets
 * `file.reveal` echo it — the shape `pickDrawing` already uses.
 *
 * ⚠ It is an APPLICATION command (`reveal_path`), not a plugin's, so it needs
 * no capability entry. That is the whole reason it is written this way rather
 * than with `tauri-plugin-opener`: no manifest change, so no silent permission
 * failure of the kind the window-close guard shipped.
 */
export async function revealPath(path: string): Promise<string | null> {
  if (!hasTauri()) return t("tab.refuse.noFileManager");
  try {
    await invoke("reveal_path", { path });
    return null;
  } catch (e) {
    return revealProblem(e);
  }
}

/** Return a temp staging path for live external editing of a `.graph.txt` file. */
export async function graphStagingPath(baseName: string): Promise<string | null> {
  if (!hasTauri()) return null;
  try {
    return await invoke<string>("graph_staging_path", { fileName: baseName });
  } catch {
    return null;
  }
}

/** Launch the configured external code editor on a staged `.graph.txt` path. */
export async function openInExternalEditor(path: string, editorCmd: string): Promise<string | null> {
  if (!hasTauri()) return t("graphCode.externalDesktopHint");
  try {
    await invoke("open_in_external_editor", { path, editor: editorCmd });
    return null;
  } catch (e) {
    return failureText(e);
  }
}

/**
 * **The files Draft was started with, or handed by a later launch, not yet taken**
 * — `launch_files_take` (`src-tauri/src/launch.rs`). Emptied by the call.
 *
 * ⚠ Rust QUEUES them rather than sending them, because the first ones arrive
 * before there is a page; `draft://launch-files` only says "take again".
 * ⚠ The browser build is never started with a file: `[]`, and so is a failed
 * call — there is nothing a drafter could do with "the launch queue failed".
 */
export async function takeLaunchFiles(): Promise<string[]> {
  if (!hasTauri()) return [];
  try {
    return await invoke<string[]>("launch_files_take");
  } catch {
    return [];
  }
}

/** One Amalgative Server instance discovered over LAN mDNS (`_amalgative._tcp.local`). */
export interface DiscoveredLanServer {
  readonly name: string;
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly version: string | null;
  readonly path: string;
  readonly pki: boolean;
}

/** Probe the local network for Amalgative Server instances via Rust mDNS discovery. */
export async function discoverLanServers(timeoutMs = 1200): Promise<DiscoveredLanServer[]> {
  if (!hasTauri()) return [];
  try {
    return await invoke<DiscoveredLanServer[]>("discover_lan_servers", { timeoutMs });
  } catch {
    return [];
  }
}

/** `REVEAL_TOOL_MISSING` in `src-tauri/src/commands/mod.rs`, which writes it. */
const REVEAL_TOOL_MISSING = "reveal-tool-missing:";

/**
 * The sentence for a refused `reveal_path`.
 *
 * ⚠ **xdg-utils is only RECOMMENDED by the `.deb` and `.rpm`** (2026-10-19), so
 * `xdg-open` can be missing, and the drafter used to read the OS's `No such file
 * or directory (os error 2)`. Rust names that case with a prefix and the folder;
 * this turns it into a sentence that says what to install and where the folder
 * is. Anything else is Rust's own words, as before.
 */
export function revealProblem(error: unknown): string {
  const said = String(error);
  if (said.startsWith(REVEAL_TOOL_MISSING)) {
    return t("tab.refuse.revealNeedsXdgOpen", { folder: said.slice(REVEAL_TOOL_MISSING.length) });
  }
  return said;
}

/**
 * Every font family installed on this machine, for the text-style picker.
 *
 * ⚠⚠ **An empty array is an ANSWER, not a failure.** It means this build cannot
 * ask — the browser build without granted Local Font Access, or a Linux machine
 * without fontconfig. `font_for` already set that precedent for the resolving
 * half; the two must not disagree about what "cannot ask" means, or a picker
 * would show an error on a machine where the fallback stack is working perfectly.
 *
 * ⚠ **macOS and Windows LIST their fonts now** (2026-09-30). Linux asks
 * fontconfig; web builds in Chromium browsers can also populate this once the
 * user grants `window.queryLocalFonts()` access.
 *
 * ⚠ Sorted case-insensitively and deduplicated, without private `.` families.
 */
export async function fontsAvailable(): Promise<readonly string[]> {
  if (!hasTauri()) return await queryGrantedLocalFonts();
  try {
    return await invoke<string[]>("fonts_available");
  } catch {
    // ⚠ Swallowed to an empty list for the same reason as above: the caller's
    // correct behaviour when there are no families to offer is identical whether
    // the reason is "none installed" or "could not ask".
    return [];
  }
}

/**
 * Install `menus` as the macOS system menu bar.
 *
 * ⚠⚠ **The tree is `src/ui/menu.ts`'s, serialised — never a second declaration.**
 * See `src-tauri/src/appmenu.rs`: two copies of one menu drift, and the copy that
 * advertises a key doing nothing is the one nobody compares.
 *
 * ⚠ **This wrapper does NOT gate on the platform** — `nativeMenu.ts` does, at the
 * call site, because the Rust command is registered unconditionally
 * (`generate_handler!` rejects `#[cfg]` on its entries). It gates on `hasTauri()`
 * alone, like every other wrapper here.
 *
 * ⛔ It THROWS rather than swallowing. A native menu that failed to build must
 * leave the in-window bar on screen, and the caller can only know to do that if
 * the failure reaches it — the opposite of `setUnsaved` above, whose safe
 * direction is to refuse.
 */
export async function setAppMenu(menus: unknown): Promise<void> {
  if (!hasTauri()) return;
  await invoke("set_app_menu", { menus });
}

/**
 * Tell RUST whether closing the window would lose work.
 *
 * ⚠⚠ **The close guard lives in Rust because the JS one does not fire.**
 * `onCloseRequested` registers successfully and its callback is never called
 * (driven 2026-08-20, in `tauri dev` and the AppImage alike), so the decision
 * moved to `closeguard.rs` and this pushes the one fact it needs.
 *
 * ⚠ Silent in the preview: there is no window to guard there, and `QUIT`
 * already says so when it cannot finish.
 */
export async function setUnsaved(unsaved: boolean): Promise<void> {
  if (!hasTauri()) return;
  try {
    await invoke("set_unsaved", { unsaved });
  } catch {
    // ⚠ Swallowed deliberately: this runs on every edit, and a drafter cannot
    // act on it. The guard's SAFE direction is "refuse", so a failed push at
    // worst refuses a close that could have been allowed — never the reverse.
  }
}

/**
 * `QUIT` has asked and been answered — let the next close through.
 *
 * ⚠ NOT swallowed. If this fails the window will refuse the close that follows
 * and the drafter would be stuck, so the caller has to know.
 */
export async function allowNextClose(): Promise<void> {
  if (!hasTauri()) return;
  await invoke("allow_next_close");
}

/** What the webview actually accepted — see `setSpellChecking`. */
export interface SpellState {
  readonly enabled: boolean;
  /** The languages IN FORCE, which is not what was asked for. */
  readonly languages: readonly string[];
}

/**
 * Turn the system spell checker on, in the drafter's own language.
 *
 * ⚠⚠ **The RETURN VALUE is the point.** WebKitGTK accepts a language it has no
 * dictionary for **without an error and with an empty result** — measured, then
 * rendered to be sure: identical text, no squiggles. So the only way to know a
 * request took is to look at what came back, and a caller that ignores it
 * cannot tell a working checker from a silent one.
 *
 * ⚠ Behind `hasTauri()`, which means **neither vitest nor the preview can see
 * this path**. The preview reports "off" honestly rather than pretending — it
 * is Chromium and would spell-check on its own, which would be the strongest
 * possible false positive: the feature appearing to work in the engine that
 * does not ship.
 */
export async function setSpellChecking(
  enabled: boolean,
  language: string,
): Promise<SpellState> {
  if (!hasTauri()) return { enabled: false, languages: [] };
  try {
    return await invoke<SpellState>("set_spell_checking", { enabled, language });
  } catch {
    // ⚠ Not swallowed silently in the sense that matters: the empty result is
    // the same shape a missing dictionary produces, so the caller's existing
    // "did it take?" branch reports it. A separate error path would be a second
    // answer to one question.
    return { enabled: false, languages: [] };
  }
}

/** List a directory, for the in-app file chooser. */
/**
 * ⛔⛔ **§22: THE IN-APP CHOOSER IS A DESKTOP-AND-CHROMIUM FEATURE — the
 * ruling of 2026-09-14.** In Firefox and Safari the honest fallback is **the
 * browser's own picker**, not a reduced copy of ours: neither has
 * `showDirectoryPicker`, so there is no substrate for a folder view and faking
 * one would be the visible-but-disabled product that was not asked for.
 *
 * ⚠⚠ **Empty is an ANSWER here, not a guess.** A browser has no path namespace
 * at all, so *"nothing is at that path"* and *"there are no places"* are true
 * rather than unknown — the distinction Redline's rule turns on. **Drafters on
 * those browsers lose the folder concept; that is the accepted cost of the
 * ruling, not an oversight to design around.**
 */
export async function listDir(path: string): Promise<DirEntry[]> {
  if (!hasTauri()) return isBrowserDirPath(path) ? await listDirInBrowser(path) : [];
  return await invoke<DirEntry[]>("list_dir", { path });
}

/** The places the chooser offers down its side — only the ones that exist. */
export async function userPlaces(): Promise<[string, string][]> {
  if (!hasTauri()) return [];
  return await invoke<[string, string][]>("user_places");
}

/**
 * How this build was installed — `updates.md` U3. See `install_source` in Rust
 * for why `$APPIMAGE` is authoritative and why this is a runtime answer.
 *
 * ⚠ Narrowed rather than cast. Rust returns a `String`, and an unrecognised one
 * must become `unknown` — the value that WITHHOLDS the update button — not a
 * lie typed into the union by an `as`.
 */
/**
 * ⚠⚠ **EXHAUSTIVE BY CONSTRUCTION.** `Record<InstallSource, true>` requires every
 * member of the upstream union, so adding one there fails to COMPILE here until
 * it is listed.
 *
 * ⛔ The previous form was `raw === "appimage" || raw === "package" || raw === "dev"`,
 * a hand-written subset. When `windows-installer` and `macos-app` joined the union
 * on 2026-09-14 they fell through to `"unknown"` — and `"unknown"` does not
 * self-update, so Windows and macOS would have shipped with the shared updater
 * landed, the Rust half classifying correctly, and STILL no update button. The
 * narrowing would have silently discarded the whole change, and nothing would
 * have failed.
 */
const INSTALL_SOURCES: Record<InstallSource, true> = {
  appimage: true,
  "windows-installer": true,
  "macos-app": true,
  package: true,
  dev: true,
  unknown: true,
};

export async function installSource(): Promise<InstallSource> {
  const raw = await invoke<string>("install_source");
  return Object.prototype.hasOwnProperty.call(INSTALL_SOURCES, raw) ? (raw as InstallSource) : "unknown";
}

export async function pathExists(path: string): Promise<boolean> {
  // ⚠ FALSE is true here: with no path namespace, nothing is at that path.
  if (!hasTauri()) return false;
  return await invoke<boolean>("path_exists", { path });
}

export async function parentDir(path: string): Promise<string | null> {
  if (!hasTauri()) return null;
  return (await invoke<string | null>("parent_dir", { path })) ?? null;
}

/**
 * The path with symlinks and `..` resolved, or `null` if it cannot be resolved.
 *
 * ⛔⛔ **`null` MEANS "I COULD NOT TELL", NEVER "THEY ARE DIFFERENT."** Its one
 * caller keeps one drawing in one tab, and answering "different" on an error
 * would open the second tab whose save destroys the first one's work — the
 * defect this exists to close. **Every failure path here returns `null` and the
 * caller falls back to the lexical comparison.**
 *
 * ⚠⚠ **Including the no-Tauri path**, which is `vitest` and the dev browser —
 * *the path neither harness runs*, and where this would rot unseen. The pure
 * lexical predicate has to keep working there, so this answers `null` rather
 * than throwing into a caller that has no reason to expect it.
 */
export async function canonicalPath(path: string): Promise<string | null> {
  if (!hasTauri()) return null;
  try {
    return (await invoke<string | null>("canonical_path", { path })) ?? null;
  } catch {
    return null;
  }
}

/**
 * ⛔⛔ **THESE FOUR THROW, and that is the line Redline drew: reads with an
 * honest empty answer may return empty; WRITES throw.** There is no true answer
 * to *"make this directory"* in a browser — returning quietly would report a
 * directory that does not exist, and the caller has no way to tell that apart
 * from success.
 *
 * ⚠ They are reachable only from the in-app chooser, which §22 makes a
 * desktop-and-Chromium feature — so on Firefox and Safari nothing should call
 * them at all. **The refusal is a backstop for a caller that does, not a
 * designed path**, and a drafter who sees this sentence has found a bug.
 *
 * ⚠ `renamePath` was the one to watch when the handle path landed: the File
 * System Access API has no rename, so a Chromium implementation would be a
 * copy plus a delete — **a different promise on a large drawing**, and one that
 * can fail halfway. ✅ **W3 (2026-09-23) left it refused**, and says so where a
 * drafter would expect a rename: SAVE AS from one handle to another tells them
 * the old file is still there (`file.echo.browserOldFileKept`).
 */
export async function makeDir(path: string): Promise<void> {
  if (!hasTauri()) throw desktopOnly("desktop.what.fileOps");
  await invoke("make_dir", { path });
}

/**
 * Make the DEFAULT templates folder, with the config folder above it if that
 * does not exist yet, and return its path.
 *
 * ⛔ **Not `makeDir`, which is one level by design** — on a brand-new install
 * the config folder is missing, and `makeDir` failed there, so the first start
 * wrote no templates. It takes no path: it can only make the folder
 * `configPaths().templates` names, never one a drafter typed.
 */
export async function ensureDefaultTemplatesDir(): Promise<string> {
  if (!hasTauri()) throw desktopOnly("desktop.what.fileOps");
  return await invoke<string>("templates_dir_ensure");
}

export async function renamePath(from: string, to: string): Promise<void> {
  if (!hasTauri()) throw desktopOnly("desktop.what.fileOps");
  await invoke("rename_path", { from, to });
}

export async function deletePath(path: string): Promise<void> {
  if (!hasTauri()) throw desktopOnly("desktop.what.fileOps");
  await invoke("delete_path", { path });
}

/** A drawing's §18 state, read without opening it. Null when it has none. */
export async function amdrVersionSummary(path: string): Promise<{
  branch: string;
  branches: string[];
  marks: [string, number, number][];
  /** Every branch's fork point, for drawing the history as a graph. */
  branchRecords: { name: string; from: string | null; forkAt: number }[];
  /** Every mark on EVERY branch: name, position, epoch ms, branch. */
  allMarks: [string, number, number, string][];
} | null> {
  // ⚠ `null` is the shape this already returns for a file with no version
  //   table, and it is what WITHHOLDS the versions UI — the same relation
  //   `installSource`'s "unknown" has to the update button. A browser answer of
  //   "no version history" is correct rather than a refusal.
  if (!hasTauri()) return null;
  return await invoke("amdr_version_summary", { path });
}

export async function createFile(path: string): Promise<void> {
  if (!hasTauri()) throw desktopOnly("desktop.what.fileOps");
  await invoke("create_file", { path });
}

export async function isDir(path: string): Promise<boolean> {
  if (!hasTauri()) return isBrowserDirPath(path) ? await isDirInBrowser(path) : false;
  return await invoke<boolean>("is_dir", { path });
}

/** The recent-file list the app already keeps, newest first. */
export async function recentPaths(): Promise<string[]> {
  try {
    const json = await recentLoad();
    if (!json) return [];
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    // A recent list that will not parse costs a convenience, never the dialog.
    return [];
  }
}

/**
 * Ask for a drawing to open (`.amdr` or a DXF to import).
 *
 * ⚠⚠ **Draft's OWN chooser, not the platform's.** A native dialog is styled by
 * the toolkit rather than by us, so it can never match the app — and on Linux
 * the AppImage's bundled theme hook was caught handing it the wrong variant
 * outright (`lib.rs`). Other CAD programs ship their own file dialogs for the same
 * reason. `requestFilePath` resolves null when no surface is mounted, so headless
 * use degrades to "cancelled" rather than to a crash.
 */
export async function pickDrawing(): Promise<string | null> {
  if (!hasTauri()) {
    // ⚠ The browser's own picker over the SAME rows the desktop chooser offers.
    const [path] = await pickBrowserFiles(referenceDrawingExtensions(), false);
    return path ?? null;
  }
  return await requestFilePath(referenceDrawingRequest());
}

/**
 * ⛔⛔ **What XREF's chooser offers — a DRAWING, and never a system definition.**
 *
 * `pickDrawing`'s one caller is XREF, and an xref is a LIVE link: it is re-read
 * on every open. *System Definition Spec* §10 prohibits exactly that for a
 * `.amsys` — *"Live placement is Build's. Draft may place a frozen copy for
 * illustration"*. Before `.amsys` joined OPEN this request WAS OPEN's, and
 * sharing it would have offered a system to the one command that must refuse it.
 *
 * ⚠ OPEN's own rows minus the system's, so a drawing format added to OPEN still
 * reaches XREF without a second list.
 */
export function referenceDrawingRequest() {
  const open = openDrawingRequest();
  return {
    ...open,
    formats: [
      { label: t("fileDialog.format.referenceDrawings"), extensions: [...REFERENCE_EXTENSIONS] },
      { label: t("fileDialog.format.amdr"), extensions: ["amdr"] },
      ...XREF_IMPORT_FORMATS.map((f) => ({ label: f.label, extensions: [...f.extensions] })),
    ],
  };
}

function referenceDrawingExtensions(): string[] {
  return [...new Set(referenceDrawingRequest().formats.flatMap((f) => [...f.extensions]))];
}

/**
 * The same request, answered with EVERY file ticked (§13, decided 2026-08-13).
 *
 * ⚠⚠ **Its own function rather than a flag on `pickDrawing`, because the RETURN
 * TYPE is the difference.** A `multiple` parameter would hand every existing
 * caller an array to index into — nine chances to forget the null, which is the
 * argument `fileDialogRequest.ts` makes for keeping `requestFilePath` on top of
 * `requestFilePaths`. Same shape, one level up.
 *
 * ⚠ **One request object, shared**, so the two pickers cannot come to disagree
 * about which formats a drawing has. That is the defect `plotFileName` and
 * `printPlot` were caught in — two producers of one string.
 */
export function openDrawingRequest() {
  return {
    mode: "open" as const,
    title: t("fileDialog.open.title"),
    formats: [
      /**
       * ⛔⛔ **ONE ROW, because OPEN opens ONE format** — the ruling of
       * 2026-09-09. This offered DXF, DWG and DWT until that morning, and each
       * of those rows was added as a repair to a drafter who had picked such a
       * file through "All files" and been told SQLite's `file is not a
       * database`.
       *
       * ⚠⚠ **Now the hazard runs the other way, and it is the same defect.** A
       * chooser row for a format OPEN turns away walks the drafter into a
       * refusal it advertised — *the chooser and the router drifting*, which is
       * exactly what `OPEN_EXTENSIONS` exists to prevent, pointing the opposite
       * direction. `openFormats.test.ts` asserts BOTH directions for that
       * reason: nothing offered that OPEN refuses, nothing opened that is not
       * offered.
       *
       * ⚠ Foreign formats are offered by IMPORT's chooser and templates by NEW
       * FROM TEMPLATE's, so nothing has become unreachable — it has moved to the
       * command that reads it.
       */
      /**
       * ⚠⚠ **TWO doors since `.amsys` (2026-10-02), so an all-of-Draft row
       * FIRST, then one row per door.** The chooser shows only the selected
       * row's files and opens on the first, so a row per door alone would hide
       * every system definition behind a dropdown — a format OPEN takes that
       * the drafter cannot see is the `.dwt` defect's shape, one click deep.
       *
       * ⚠ The per-door rows are derived from `OPEN_FORMAT_LABEL_KEYS`, a
       * `Record` over the doors, so a door without a labelled row does not
       * compile.
       */
      { label: t("fileDialog.format.draftDocuments"), extensions: [...OPEN_EXTENSIONS] },
      ...OPEN_EXTENSIONS.map((e) => ({ label: t(OPEN_FORMAT_LABEL_KEYS[e]), extensions: [e] })),
      /**
       * ⚠⚠ **BACK, because OPEN takes these again** (2026-09-09, revising
       * the ruling of that morning). They were cut for a day, and
       * `openFormats.test.ts` asserts BOTH directions — a row for a format OPEN
       * refuses fails, and a format OPEN takes with no row fails too.
       *
       * ⚠ Derived from `CONVERT_EXTENSIONS` rather than written out: this row
       * and OPEN's routing are the two halves that fell out of step three times,
       * and reading one constant is what stops a fourth.
       *
       * ⚠ Bare product tokens, not keyed — other CAD programs do not translate
       * them either.
       */
      ...CONVERT_EXTENSIONS.map((e) => ({ label: e.toUpperCase(), extensions: [e] })),
    ],
    startDir: recalledDir(),
  };
}

/**
 * Every extension OPEN's chooser offers, flattened — so the browser's picker and
 * Draft's own chooser cannot come to offer different files (`openFormats.test.ts`
 * holds the chooser to OPEN's routing; this reads the chooser).
 */
export function openDrawingExtensions(): string[] {
  return [...new Set(openDrawingRequest().formats.flatMap((f) => [...f.extensions]))];
}

export async function pickDrawings(): Promise<string[] | null> {
  if (!hasTauri()) {
    const paths = await pickBrowserFiles(openDrawingExtensions(), true);
    return paths.length ? paths : null;
  }
  return await requestFilePaths({ ...openDrawingRequest(), multiple: true });
}

/**
 * Ask for a file to READ, in the formats the caller actually handles.
 *
 * ⚠ **Its own function because `pickDrawing` hard-codes the DRAWING filter**, and
 * SVG import was calling it — so an `.svg` could never appear in the list, which
 * with a native dialog was merely awkward and with this one made SVG import
 * impossible to complete. A picker that cannot express what it wants is a picker
 * every new importer will get wrong.
 */
export async function pickFileToRead(
  title: string,
  label: string,
  extensions: readonly string[],
  /**
   * ⚠ **Where to start, for a kind of file that lives somewhere specific.**
   * Templates do: the shipped set is written to the templates folder, and a
   * picker that opened at the last drawing directory would show an empty list
   * on the one visit where a drafter decides Draft has no templates.
   */
  startDir?: string,
): Promise<string | null> {
  if (!hasTauri()) {
    /**
     * ⚠⚠ **The browser's own picker, answering a TOKEN** (`browserFiles.ts`).
     * This used to return `DEV_PATH` for every caller and let `readTextFile`
     * open a picker at READ time — so a binary importer, which does not read
     * text, had nothing to open one and refused instead. Since W2 a template or
     * a drawing is chosen here too: the browser reads the format itself.
     */
    const [path] = await pickBrowserFiles(extensions, false);
    return path ?? null;
  }
  return await requestFilePath({
    mode: "open",
    title,
    formats: [{ label, extensions }],
    startDir: startDir ?? recalledDir(),
  });
}

/** Ask for a FOLDER — the working folder, or anywhere a directory is the answer. */
export async function pickFolder(title: string): Promise<string | null> {
  if (!hasTauri()) return null;
  return await requestFilePath({
    mode: "folder",
    title,
    formats: [],
    startDir: recalledDir(),
  });
}

/**
 * Save As, offering SEVERAL formats — the drawing's own plus every writer.
 *
 * ⚠ **The formats are passed IN rather than listed here**, because this module
 * is the IPC bridge and must not know what Draft can write (`plan.md` §3.1).
 * `saveFormats.ts` owns that list; this only carries it to the dialog.
 */
export async function pickSaveFormats(
  defaultName: string,
  formats: readonly FileFormat[],
  /**
   * ⛔⛔ **The dialog's own title, because TWO commands raise it now** — and
   * without this EXPORT was titled *"Save Drawing As"*. Found 2026-09-09 by
   * driving the built app, one screenshot after the dropdown it was built for.
   *
   * ⚠⚠ **The title is the one thing in a dialog that says WHICH COMMAND you are
   * in.** Everything else — the folder, the filename, the format rows — is the
   * same for both, so a drafter who typed EXPORT and read "Save Drawing As" has
   * no way to tell whether the command they asked for is the one that ran.
   *
   * ⚠ Defaulted rather than required, so `SAVE AS` and every existing caller
   * keep the title they had. A required parameter would have been the honest
   * shape and would also have made this a change to callers that are correct.
   */
  title: string = t("fileDialog.saveAs.title"),
): Promise<string | null> {
  if (!hasTauri()) {
    /**
     * ⚠ SAVE AS answers a fresh token for a real `.amdr`. When the browser
     * supports Chromium's native save picker and more than one format is
     * offered (`EXPORT`), pass every format row through `showSaveFilePicker`
     * so the drafter chooses the format directly; otherwise fall back to
     * `browserSaveTarget` (Firefox/Safari downloads).
     */
    if (nativeFilesAvailable() && formats.length > 1) {
      return await pickSaveHandleFormats(defaultName, formats);
    }
    const extension = /\.([a-z0-9]+)$/i.exec(defaultName)?.[1]?.toLowerCase() || "amdr";
    const label = formats.find((f) => f.extensions.includes(extension))?.label ?? extension.toUpperCase();
    return await browserSaveTarget(defaultName, label, extension);
  }
  return await requestFilePath({
    mode: "save",
    title,
    formats,
    defaultName,
    startDir: recalledDir(),
  });
}

/**
 * Save As for a drawing.
 *
 * ⚠⚠ **THE FORMAT DROPDOWN IS BUILT AND THIS CALLER ONLY OFFERS ONE FORMAT — so
 * half of what it is for is not delivered yet.** The reason it was wanted:
 * when support for more file types is added, no more menus have to be added.
 * The dialog takes `formats` as data and returns a path with the chosen
 * extension, so the surface is ready; what is missing is the other side.
 *
 * **What the remaining half needs**, written here because this is where the next
 * person looks:
 *
 * 1. A WRITER REGISTRY — `{ label, extension, write(drawing) }` — with the
 *    functions that already exist behind it: `exportDxf` (`engine/export/dxf`),
 *    the mesh writers behind `STLOUT`/`OBJOUT`, and `.amdr`'s own `saveTo`.
 * 2. `pickSaveDrawing` passes every entry as a format.
 * 3. `SAVEAS` dispatches on the extension of the path it gets back.
 *
 * ⚠ **It is NOT a mechanical loop, which is why it was not done in the same
 * pass.** The writers do not agree on what they return or on what they have to
 * report: `exportDxf` hands back `{ text, report }` and its degradations must
 * reach the drafter, the mesh writers return geometry that can fail on a
 * non-manifold body, and `.amdr` alone must also append the §18 version log and
 * set `filePath` — a SAVE that skipped that would look successful and quietly
 * stop recording history. Each needs its result handled as it is handled today,
 * which is a real piece of work in the one command a drafter cannot afford to
 * have broken.
 */
export async function pickSaveDrawing(defaultName: string): Promise<string | null> {
  return pickSaveAs(defaultName, t("fileDialog.format.amdr"), "amdr");
}

/**
 * Native Save As picker, FILTERED TO THE FORMAT BEING WRITTEN.
 *
 * ⚠ **Every text export used to go through `pickSaveDrawing`**, so a drafter
 * exporting an STL, an OBJ or a DXF was shown a dialog offering to save
 * `.amdr` — the extension was then swapped behind their back, which is worse
 * than the wrong filter alone: the name they typed is not the name they got.
 * Found while adding a fourth caller (§7.4's ATTEXT), which is the second-surface
 * audit again: writing the new one made the old three's shared wart obvious.
 */
export async function pickSaveAs(
  defaultName: string,
  label: string,
  extension: string,
): Promise<string | null> {
  if (!hasTauri()) return await browserSaveTarget(defaultName, label, extension);
  return await requestFilePath({
    mode: "save",
    // ⚠ Keyed as a WHOLE template, not "Save" + label: the word order and any
    // punctuation around the substituted format name belong to the language.
    // It was `Save ${label}`, so every French drafter's export chooser was
    // titled in English — on the desktop branch only, which no test ran.
    title: t("fileDialog.saveFormat.title", { label }),
    formats: [{ label, extensions: [extension] }],
    defaultName,
    startDir: recalledDir(),
  });
}

/**
 * Write a whole drawing to an `.amdr` file. `docJson` is a serialized
 * DocumentDto; Rust stores its columns and treats entity geometry as opaque.
 *
 * ⚠ In a browser the SAME format is written to this tab's copy of the file
 * (`browserDrawings.ts`) and handed over by `amdrDeliver`.
 */
export async function amdrWrite(path: string, docJson: string): Promise<void> {
  if (!hasTauri()) return await browserAmdrWrite(path, docJson);
  await invoke("amdr_write", { path, docJson });
}

/** Read a drawing back, or null if the file does not exist. */
export async function amdrRead(path: string): Promise<string | null> {
  if (!hasTauri()) return await browserAmdrRead(path);
  return await invoke<string | null>("amdr_read", { path });
}

/**
 * Append to a drawing's VERSION LOG (`spec.md` §18, `plan.md` 7.1b).
 *
 * ⚠⚠ **Its own call, separate from `amdrWrite`, and that separation is the point.**
 * A save rewrites the document blob and both indexed tables whole; the version log
 * must never be rewritten, because a whole-rewrite is one bug away from a
 * truncation and what would be truncated is the drawing's history. A distinct
 * command means no future change to the save path can shorten the log by accident.
 *
 * ⚠ **Idempotent on `seq`**, so re-sending the whole log — the simplest thing a
 * client can do — stores each step once. A duplicated delta is a duplicated EDIT.
 *
 * ⚠ The browser writes the same tables with the same rules (`amdrSqlite.ts`).
 * It used to merge JSON logs in localStorage by hand (`mergeVersionLogs`, gone
 * with the slot) — a second statement of SQLite's primary keys that could drift.
 */
export async function amdrAppendVersions(path: string, json: string): Promise<void> {
  if (!hasTauri()) return await browserAmdrAppendVersions(path, json);
  await invoke("amdr_append_versions", { path, json });
}

/** Read a drawing's version log back, or null when it has none. */
export async function amdrReadVersions(path: string): Promise<string | null> {
  if (!hasTauri()) return await browserAmdrReadVersions(path);
  return await invoke<string | null>("amdr_read_versions", { path });
}

/**
 * **The drawing file at `path` is complete** — every write a save makes has
 * been made. Nothing on the desktop, where each write already reached the disk.
 *
 * ⚠⚠ **In a browser this is where the file LEAVES the tab** — written back
 * through its handle on Chromium (W3), downloaded elsewhere. It must come after
 * `amdrAppendVersions`, not inside `amdrWrite`: a file delivered by the first
 * write would carry no history. A caller that writes and never delivers has
 * saved nothing the drafter can keep.
 *
 * @returns a sentence the caller should echo, or `null` — see
 * `browserDeliveryNote`. Always `null` on the desktop.
 */
export async function amdrDeliver(path: string): Promise<string | null> {
  if (hasTauri()) return null;
  return browserDeliveryNote(await browserAmdrDeliver(path));
}

const LS_AMBD_PREFIX = "amalgative-draft-ambd:";

export async function ambdOpen(path: string): Promise<number> {
  if (!hasTauri()) return 1;
  return await invoke<number>("ambd_open", { path });
}

export async function ambdWrite(path: string, docJson: string): Promise<void> {
  if (!hasTauri()) {
    try {
      localStorage.setItem(LS_AMBD_PREFIX + path, docJson);
    } catch {
      // Best-effort browser persistence when quota is full.
    }
    return;
  }
  await invoke("ambd_write", { path, docJson });
}

export async function ambdRead(path: string): Promise<string | null> {
  if (!hasTauri()) {
    return localStorage.getItem(LS_AMBD_PREFIX + path);
  }
  return await invoke<string | null>("ambd_read", { path });
}

/** Load the persisted settings JSON (config dir, or localStorage in browser). */
export async function settingsLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_SETTINGS);
  return await invoke<string | null>("settings_load");
}

/** Persist the settings JSON (config dir, or localStorage in browser). */
export async function settingsSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_SETTINGS, json);
    return;
  }
  await invoke("settings_save", { json });
}

const LS_BACKUP = "amalgative-draft-settings-backup";
const LS_CORRUPT = "amalgative-draft-settings-corrupt";

/**
 * §11.1's LAST-KNOWN-GOOD copy of `settings.json`.
 *
 * ⚠⚠ **The copy is taken after a successful PARSE, never at write time.** A
 * partial write is one of the ways a settings file becomes unreadable, so a
 * copy made while writing can capture a half-written file and back up the
 * damage. The last text that parsed is the only thing worth keeping.
 */
export async function settingsBackupLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_BACKUP);
  return await invoke<string | null>("settings_backup_load");
}

/** Write the backup copy. Atomic on the Tauri side — see `settings_backup_save`. */
export async function settingsBackupSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_BACKUP, json);
    return;
  }
  await invoke("settings_backup_save", { json });
}

/**
 * Move an unreadable `settings.json` aside, and say where it went.
 *
 * ⚠ **Nothing is deleted and nothing is overwritten** — a name already in use
 * means the next one is taken. The drafter's unreadable file is the only copy
 * of whatever was in it.
 */
export async function settingsQuarantine(): Promise<string> {
  if (!hasTauri()) {
    const held = localStorage.getItem(LS_SETTINGS) ?? "";
    localStorage.setItem(LS_CORRUPT, held);
    localStorage.removeItem(LS_SETTINGS);
    return `localStorage:${LS_CORRUPT}`;
  }
  return await invoke<string>("settings_quarantine");
}

const LS_KEYBINDINGS = "amalgative-draft-keybindings";

/**
 * §11.1's SECOND file — `keybindings.json`.
 *
 * Separate from the settings for the reason §11.1 gives by naming two files:
 * "`settings.json` holds variables; `keybindings.json` maps input to command
 * ids". They are edited for different reasons, and a drafter copying their key
 * bindings to a new machine should not have to take their grid spacing with
 * them.
 */
export async function keybindingsLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_KEYBINDINGS);
  return await invoke<string | null>("keybindings_load");
}

export async function keybindingsSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_KEYBINDINGS, json);
    return;
  }
  await invoke("keybindings_save", { json });
}

/**
 * Where the two §11.1 files live.
 *
 * "Plain-text JSON, user-editable" is not true of a file nobody can find, and
 * the config directory differs on every platform. In the browser preview there
 * are no paths — the localStorage KEYS are named instead, because that is
 * genuinely where the data is and saying "unavailable" would teach a drafter
 * driving the preview that the feature is missing.
 */
export interface ConfigPaths {
  settings: string;
  keybindings: string;
  /** Where the last-known-good copy lives. ⚠ Absent in the browser preview. */
  backup?: string;
  /**
   * The templates folder, and the app version that decides whether the shipped
   * set is rewritten. ⚠ **Absent in the browser preview**, which has no
   * filesystem to put templates in — `ensureShippedTemplates` reads that as
   * "nowhere to write" rather than reporting a failure on every launch.
   */
  templates?: string;
  version?: string;
}

export async function configPaths(): Promise<ConfigPaths> {
  if (!hasTauri()) {
    return {
      settings: `localStorage:${LS_SETTINGS}`,
      keybindings: `localStorage:${LS_KEYBINDINGS}`,
      backup: `localStorage:${LS_BACKUP}`,
    };
  }
  return await invoke<ConfigPaths>("config_paths");
}

/** Load saved workspace profiles JSON (config dir, or localStorage in browser). */
export async function profilesLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_PROFILES);
  return await invoke<string | null>("profiles_load");
}

/** Persist workspace profiles JSON (config dir, or localStorage in browser). */
export async function profilesSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_PROFILES, json);
    return;
  }
  await invoke("profiles_save", { json });
}

const LS_SECRETS = "amalgative-draft-secrets";

/**
 * API keys, kept out of every export.
 *
 * ⚠⚠ **These two Rust commands were written and NEVER CALLED** — Phase 7.3's own
 * key store, sitting in `src-tauri` with nothing reaching it, and invisible to
 * `ipcSeam.test.ts` because that guard only reads the other direction.
 * `registeredCommandsHaveCallers.test.ts` listed them, and wiring them here is
 * what takes them off that list.
 *
 * ⚠ A plain file in the config dir, not a keychain — **a deliberate decision,
 * 2026-09-06, taken knowing a key is recoverable by anything running as that user.**
 * The Rust doc's *"never included in exported templates"* is the half that must
 * stay true.
 */
export async function secretsLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_SECRETS);
  return await invoke<string | null>("secrets_load");
}

export async function secretsSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_SECRETS, json);
    return;
  }
  await invoke("secrets_save", { json });
}

const LS_PLUGIN_CONSENT = "amalgative-draft-plugin-consent";

/**
 * Which plugins the drafter has approved to read drawings (`PHASE6F_PLUGIN_EXECUTION.md` (removed 2026-10-27; in git history) §5).
 *
 * ⚠⚠ **ITS OWN FILE, not a corner of `settings.json`.** An approval is a
 * decision about the drafter's data rather than a preference — and
 * `settings.json` is written as a DIFF against the shipped defaults, which has
 * no meaning at all for a table of consents: there is no default approval for a
 * grant to differ from.
 *
 * ⚠ Persisted at all because it was ruled so (2026-09-06), on the argument that
 * the hash key is what makes persistence safe: **an approval cannot outlive the
 * code it was granted to.**
 */
export async function pluginConsentLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_PLUGIN_CONSENT);
  return await invoke<string | null>("plugin_consent_load");
}

export async function pluginConsentSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_PLUGIN_CONSENT, json);
    return;
  }
  await invoke("plugin_consent_save", { json });
}

/** Load the Open Recent list JSON (config dir, or localStorage in browser). */
export async function recentLoad(): Promise<string | null> {
  if (!hasTauri()) return localStorage.getItem(LS_RECENT);
  return await invoke<string | null>("recent_load");
}

/** Persist the Open Recent list JSON (config dir, or localStorage in browser). */
export async function recentSave(json: string): Promise<void> {
  if (!hasTauri()) {
    localStorage.setItem(LS_RECENT, json);
    return;
  }
  await invoke("recent_save", { json });
}

/**
 * Read a whole file's BYTES — every binary importer, and the sniffing that routes
 * a misnamed file.
 *
 * ⛔⛔ **In the browser this reads what the drafter CHOSE** (`browserFiles.ts`).
 * It used to be reachable only through the conversion host's desktop-only
 * constructor, which threw in a browser, so DWG, 3DM, binary DXF, STL, `.ai` and
 * PDF underlays were all refused there — though every one of their readers runs
 * in a tab. (That host only reads since 2026-10-19, when the external converter
 * it guarded was removed.)
 *
 * ⚠ A path that is not a token is refused with a sentence, not looked for: a
 * browser has no way to reach `/home/…` by name.
 *
 * ⚠ Base64 across the bridge, for the reason `writeFileBytes` gives.
 */
export async function readFileBytes(path: string): Promise<Uint8Array> {
  // ⚠ A handle (W3) reads the REAL file; an upload, this tab's copy of it.
  if (!hasTauri()) return await readBrowserBytes(path);
  const data = await invoke<string>("read_file_base64", { path });
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * A DXF's bytes as its text, by the file's own era (`decodeTextDxf`) — or a
 * refusal in a sentence. ⚠ The rule IMPORT's `mergeDxfBytes` follows, so a DXF
 * read as TEXT anywhere says the same thing in both builds.
 */
function dxfTextOf(bytes: Uint8Array, path: string): string {
  const decoded = decodeTextDxf(bytes);
  if ("text" in decoded) return decoded.text;
  throw new Error(
    t(decoded.refused === "notUtf8" ? "fileImport.refuse.dxfNotUtf8" : "fileImport.refuse.dxfEncodingUnknown", { path }),
  );
}

const isDxfPath = (path: string) => /\.dxf$/i.test(path);

/**
 * Read a text file by path.
 *
 * ⛔ **A `.dxf` is NOT read as UTF-8** (0.6.7): before R2007 a DXF is in the code
 * page it names, and both reads below — Rust's `read_to_string` and the browser's
 * strict decode — refused every such file holding one `±`. A DXF is read as BYTES
 * and decoded by `dxfTextOf`. IMPORT reads bytes itself; this is for any other
 * caller, so the two builds and the two doors cannot disagree about a DXF.
 */
export async function readTextFile(path: string): Promise<string> {
  if (!hasTauri()) {
    // ⚠ A file the drafter already chose is read, not asked for a second time.
    if (isBrowserPath(path)) {
      return isDxfPath(path) ? dxfTextOf(await readBrowserBytes(path), path) : await readBrowserText(path);
    }
    // ⚠ **Falls back to a FILE PICKER, exactly as the writer beside it falls
    // back to a download** — and the asymmetry this removes was load-bearing in
    // the wrong direction: the write path had a fallback and the read path threw,
    // so in the browser preview a drafter could export anything and import
    // nothing. Every importer — DXF, DWG, §13.2's SVG — was undrivable there,
    // which is the one place this project's "drive the real app" rule cannot be
    // followed by trying harder.
    //
    // The browser has no path, so `path` is used only to filter what the picker
    // offers. What comes back is the file's TEXT, which is all any caller wanted.
    return await pickTextInBrowser(path);
  }
  if (isDxfPath(path)) return dxfTextOf(await readFileBytes(path), path);
  return await invoke<string>("read_text_file", { path });
}

/** The browser's own picker, as a promise for the chosen file's text. */
function pickTextInBrowser(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1];
    if (ext) input.accept = `.${ext},.dxf,.dwg,.svg,.amdr`;
    // Kept in the DOM rather than detached: a detached input still opens, and a
    // driver — the one this project verifies features with — needs to be able to
    // find it and hand it a file.
    input.style.display = "none";
    input.setAttribute("data-role", "file-open");
    document.body.appendChild(input);
    // ⚠ A NAMED handler that removes itself, rather than an inline one — and
    // `wiring.test.ts` is why: it sweeps every source for listeners added and
    // never removed, and for inline ones it cannot pair up. There is exactly one
    // of those in the app and the sweep names it, so a second arriving here would
    // have been a decision nobody made. This one has a teardown, so it gets one.
    const onChange = (): void => {
      input.removeEventListener("change", onChange);
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        reject(new Error("No file chosen"));
        return;
      }
      // ⚠ A chosen DXF by its own era, as `readTextFile` reads one by path.
      const text = /\.dxf$/i.test(file.name)
        ? file.arrayBuffer().then((b) => dxfTextOf(new Uint8Array(b), file.name))
        : file.text();
      // ⚠ A DXF's refusal is already a sentence (`dxfTextOf`); it is passed on as one.
      text.then(resolve).catch((e: unknown) =>
        reject(e instanceof Error && !isEngineError(e) ? e : new Error("That file could not be read")),
      );
    };
    input.addEventListener("change", onChange);
    input.click();
  });
}

/** Write a text file by path (settings / DXF export). */
export async function writeTextFile(path: string, contents: string): Promise<void> {
  if (!hasTauri()) {
    // Falls back to a DOWNLOAD, as the PDF plot beside it already does. It used
    // to return silently, which meant every text export — DXF, STL, OBJ — ran to
    // a success message in the browser preview and produced nothing: the one
    // place where "drive the real app" could not check the thing it most needed
    // to. A no-op that reports success is worse than an unimplemented one.
    //
    // ⚠ W3: a path that IS a handle of this visit writes back to that file —
    // SAVE AS in Chromium where the drafter typed another format's extension.
    if (isLiveHandle(path)) return await writeHandleBytes(path, new TextEncoder().encode(contents));
    download(new Blob([contents], { type: mimeFor(path) }), path, "export.txt");
    return;
  }
  await invoke("write_text_file", { path, contents });
}

/* `download` lives in `browserDownload.ts` now — see its note. */

/**
 * Write raw bytes by path — the PDF plot.
 *
 * Base64 across the bridge because Tauri's invoke serialises to JSON, and a
 * Uint8Array would otherwise arrive as an object of numbered keys. In the
 * browser preview it falls back to a download, so a plot is still verifiable
 * without the desktop shell.
 */
export async function writeFileBytes(path: string, bytes: Uint8Array): Promise<void> {
  if (!hasTauri()) {
    // ⚠ The type from the NAME — this was `application/pdf` for a DWG, a 3DM
    // and a ZIP alike, because the plot was its first caller (`downloadMime.ts`).
    // ⚠ W3: a handle of this visit is written in place — see `writeTextFile`.
    if (isLiveHandle(path)) return await writeHandleBytes(path, bytes);
    download(new Blob([bytes as unknown as BlobPart], { type: mimeFor(path) }), path, "plot.pdf");
    return;
  }
  let binary = "";
  // Chunked: `String.fromCharCode(...bytes)` blows the argument limit on a
  // drawing of any size, which is exactly when a plot matters.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  await invoke("write_file_bytes", { path, base64Data: btoa(binary) });
}

/**
 * Save As for a plotted PDF.
 *
 * ⚠ Found only by the typecheck after the other three moved: a FOURTH picker,
 * which would have been the one native dialog left in the app and would have
 * looked like a bug in whichever surface a drafter met it on. The second-surface
 * audit again — converting three made the fourth visible.
 */
export async function pickSavePdf(defaultName: string): Promise<string | null> {
  if (!hasTauri()) return defaultName;
  return await requestFilePath({
    mode: "save",
    title: t("fileDialog.plotPdf.title"),
    formats: [{ label: "PDF", extensions: ["pdf"] }],
    defaultName,
    startDir: recalledDir(),
  });
}

/** What the host found for a family — see the Rust command's note. */
export interface FontMatch {
  /** The family actually resolved to, which may not be the one asked. */
  matched: string;
  path: string;
  bytes: Uint8Array;
}

/**
 * The font FILE for a family, so a plot can embed the lettering the screen shows.
 *
 * ⚠⚠ **`matched` may differ from `family` and that is not a failure.** On Linux
 * fontconfig always answers: `Arial` resolves to `Liberation Sans`, which is
 * metric-compatible and is what the canvas draws too, since WebKitGTK resolves
 * through the same fontconfig. On macOS and Windows the stack is walked against
 * the OS's installed fonts, in order, and a trailing generic resolves to what the
 * webview draws for it (`sans-serif` → Helvetica on a Mac). Either way embedding
 * it is what makes the PDF agree with the screen, and **the caller REPORTS the
 * difference rather than refusing it** (§13.2).
 *
 * ⚠ The bytes are ONE face even when the file is a `.ttc` collection (most of
 * macOS's system families are), because fontkit cannot embed a collection — the
 * split is on the Rust side, see `system_fonts::single_face`.
 *
 * Null when there is no Tauri, nothing installed matches, or nothing readable —
 * every one of which means "fall back to the standard PDF faces", not "the plot
 * failed".
 */
export async function fontFor(
  family: string,
  bold: boolean,
  italic: boolean,
): Promise<FontMatch | null> {
  // On web builds, return any uploaded `.ttf`/`.otf` bytes for the requested family so PDF
  // plotting embeds them; otherwise return null to fall back to standard PDF faces.
  if (!hasTauri()) return webFontBytesFor(family);
  try {
    const hit = await invoke<{ matched: string; path: string; base64: string } | null>("font_for", {
      family,
      bold,
      italic,
    });
    if (!hit) return null;
    const binary = atob(hit.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { matched: hit.matched, path: hit.path, bytes };
  } catch {
    // ⚠ A font that cannot be fetched is a fallback, never a failed plot.
    return null;
  }
}
