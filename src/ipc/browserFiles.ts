import { t } from "../i18n/t";
import { hasHandle, isHandlePath, nativeFilesAvailable, pickOpenHandles, readHandleBytes } from "./browserHandles";
import { isBrowserDirPath, readBrowserDirFileBytes } from "./browserDirs";

/**
 * ## Files a drafter CHOSE, in a browser — a path of their own (WEB_SCOPE W1)
 *
 * ⛔⛔ **A browser has no path namespace, so every importer that takes a PATH
 * was unreachable from the web build** — DWG, 3DM, binary DXF, STL, `.ai`, PDF
 * underlays. The readers themselves all run in a tab; what was missing was a way
 * for the bytes a drafter picked to reach a function that asks for a path.
 *
 * ▶ **The answer is Redline's, adopted rather than invented** (`browserFiles.ts`
 * there, 2026-09-14): a file picked through `<input type=file>` or dropped on
 * the canvas is kept in memory and handed to the rest of the app as
 * `mem:<id>/<file name>`. Last segment the real name, so `path.split("/").pop()`
 * — which every echo in the file layer already does — says what the drafter
 * picked, and `pathExtension` routes it by its own extension.
 *
 * ⚠⚠ **What a token is NOT: a file on the drafter's disk.** Writing to one
 * (W2) changes this TAB's copy, which a save then downloads; the drafter's own
 * file is untouched. And it does not survive a reload — which is exactly what
 * an upload is. An underlay or an
 * image that names a token draws its placeholder after a reload, the same answer
 * a moved file gives on the desktop. Handles that DO survive are W3's
 * (`fsa:<id>/<name>`, `browserHandles.ts`), which the picker below answers
 * instead wherever the browser has them; this module reads both.
 *
 * ⚠ The `File` is held, not its bytes. A `File` from an input is a reference to
 * the drafter's disk, so keeping one per pick costs a handle rather than the
 * file's size.
 *
 * ⚠ **This module imports nothing from `commands.ts`** — `commands.ts` imports
 * it, and the reverse edge would be a cycle.
 */

export const MEM_PREFIX = "mem:";

/** Anything with a name and bytes — a `File`, or a test's stand-in for one. */
export interface ChosenFile {
  readonly name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const chosen = new Map<string, ChosenFile>();
let counter = 0;

/** Is this a path the browser made for a file the drafter chose? */
export function isMemPath(path: string): boolean {
  return path.startsWith(MEM_PREFIX);
}

/**
 * The token for a chosen file.
 *
 * ⚠ A `/` or `\` in a name would split it, so both are replaced — the last
 * segment must stay the WHOLE name or an echo would print half of it.
 */
export function memPath(id: string, name: string): string {
  return `${MEM_PREFIX}${id}/${name.replace(/[\\/]/g, "_")}`;
}

/**
 * ⚠ A counter, not `crypto.randomUUID()`: the id only has to be unique within
 * this page, and a counter is readable in a path a drafter may see echoed.
 * `Date.now()` is folded in so a token from a previous page load can never alias
 * a live one after a reload — it would name a different file.
 */
function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}`;
}

/** Keep a chosen file for this page and return the path that stands for it. */
export function rememberFile(file: ChosenFile): string {
  const id = newId();
  chosen.set(id, file);
  return memPath(id, file.name);
}

/**
 * ## Files this tab WROTE — the other half of "a path of their own" (W2)
 *
 * ⚠⚠ **A save in a browser writes here first, and is DELIVERED second** — a
 * download (W2) or a handle (W3). The bytes are kept under the path they were
 * written to, so the NEXT save of that drawing starts from the file as this tab
 * last wrote it — which is what keeps its version log, exactly as the desktop's
 * next save opens the file on disk.
 *
 * ⚠ **Consulted BEFORE the chosen file**, so a drawing opened from an upload
 * and then saved reads back as saved. The drafter's own copy on disk is
 * untouched — that is what an upload is — and the download is the new one.
 *
 * ⛔ **This is NOT a store of record.** It dies with the tab, like a token.
 * The recovery copy (`indexedDbRecovery.ts`) is what survives a reload, and a
 * save is not complete until it has been delivered.
 */
const written = new Map<string, Uint8Array>();

/** Keep the bytes this tab just wrote to `path`. */
export function keepWritten(path: string, bytes: Uint8Array): void {
  written.set(path, bytes);
}

/** The bytes this tab last wrote to `path`, if it wrote any. */
export function writtenBytes(path: string): Uint8Array | undefined {
  return written.get(path);
}

/** Is this a token for a file the drafter chose in THIS page (not a dead one)? */
export function isChosenPath(path: string): boolean {
  const id = /^mem:([^/]+)\//.exec(path)?.[1];
  return id !== undefined && chosen.has(id);
}

/**
 * A new path for a file this tab is about to WRITE — SAVE AS in a browser.
 *
 * ⚠⚠ **A token, not the bare name**, because two drawings called `Drawing1`
 * saved in one tab would otherwise share one entry above, and the second
 * save's version log would be appended to the first drawing's file.
 */
export function newWritePath(name: string): string {
  return memPath(newId(), name);
}

/**
 * Forget what this tab wrote to `path` — after it reached a REAL file (W3).
 *
 * ⚠⚠ **So the next save starts from the DISK, as the desktop's does.** A copy
 * kept after a handle write would be read instead of the file on the next save,
 * and a change made to that file elsewhere in between would be silently
 * overwritten with this tab's older idea of it. A `mem:` path keeps its copy —
 * there, the copy IS the file.
 */
export function forgetWritten(path: string): void {
  written.delete(path);
}

/** ⚠ TEST ONLY — forget everything written. */
export function resetWritten(): void {
  written.clear();
}

/**
 * The file behind a token, or a sentence saying why there is none.
 *
 * ⚠⚠ **Also the answer for a path that is NOT a token.** In a browser the only
 * readable files are the ones the drafter chose; an absolute path from a
 * drawing made on the desktop — an xref, an image, an underlay — names nothing
 * this tab can reach. The refusal says so in terms a drafter can act on.
 */
function fileFor(path: string): ChosenFile {
  const id = /^mem:([^/]+)\//.exec(path)?.[1];
  const file = id ? chosen.get(id) : undefined;
  if (!file) {
    throw new Error(t("browserFiles.refuse.notChosen", { name: path.split(/[\\/]/).pop() || path }));
  }
  return file;
}

/**
 * The bytes of a file this tab holds — written here, or chosen.
 *
 * ⚠ A COPY of written bytes, so a reader that mutates what it was handed
 * (`forMemory` patches a header) cannot change the file.
 */
export async function readMemBytes(path: string): Promise<Uint8Array> {
  const own = written.get(path);
  if (own) return own.slice();
  return new Uint8Array(await fileFor(path).arrayBuffer());
}

/**
 * The TEXT of a chosen file.
 *
 * ⚠⚠ **`fatal: true`, to answer as the desktop does.** `read_text_file` is
 * Rust's `read_to_string`, which REFUSES bytes that are not UTF-8; `File.text()`
 * would instead substitute U+FFFD and hand the importer a quietly damaged
 * string. Two builds disagreeing about what a file contains is the defect to
 * avoid — so the browser refuses the same files, and the importers that read
 * BYTES (DXF, STL) decide the encoding themselves, identically in both.
 */
export async function readMemText(path: string): Promise<string> {
  return new TextDecoder("utf-8", { fatal: true }).decode(await readMemBytes(path));
}

/** Is this a path the BROWSER made — an upload token, file handle, or directory handle path? */
export function isBrowserPath(path: string): boolean {
  return isMemPath(path) || isHandlePath(path) || isBrowserDirPath(path);
}

/** The bytes behind a browser path — directory file, file handle, or this tab's upload. */
export async function readBrowserBytes(path: string): Promise<Uint8Array> {
  if (isBrowserDirPath(path)) return await readBrowserDirFileBytes(path);
  return isHandlePath(path) ? await readHandleBytes(path) : await readMemBytes(path);
}

/** The TEXT behind a browser path, refusing what is not UTF-8 — see `readMemText`. */
export async function readBrowserText(path: string): Promise<string> {
  return new TextDecoder("utf-8", { fatal: true }).decode(await readBrowserBytes(path));
}

/**
 * Can this path still be opened from THIS page?
 *
 * ⚠⚠ **For the recent list, which outlives a reload while an upload does not.**
 * A `mem:` token from an earlier visit names nothing, and listing it offers a
 * drafter a door that can only refuse. A handle is reachable if this visit or
 * the kept store has it — permission is asked when it is USED, not here, since
 * asking needs a click. Any other path is not this module's to judge.
 */
export async function browserPathReachable(path: string): Promise<boolean> {
  if (isMemPath(path)) return isChosenPath(path) || written.has(path);
  if (isHandlePath(path)) return await hasHandle(path);
  return true;
}

/** The `accept` attribute for these extensions — lower-case, no dots in, dots out. */
export function acceptFor(extensions: readonly string[]): string {
  return extensions.map((e) => `.${e.replace(/^\./, "").toLowerCase()}`).join(",");
}

/**
 * The browser's own file picker, resolving the tokens for what was chosen.
 * `[]` when cancelled. `fsa:` handles where the browser offers them (W3),
 * `mem:` uploads everywhere else.
 *
 * ⚠⚠ **The `cancel` listener is load-bearing.** Without it a dismissed picker
 * leaves the promise pending for ever, and the command awaiting it never ends —
 * the next command the drafter types queues behind a dialog that is gone.
 * (Redline measured this; Chromium and Firefox both fire `cancel`.)
 *
 * ⚠ **Kept in the DOM rather than detached**, as `readTextFile`'s picker is: a
 * driver needs to find it by `data-role` and hand it a file.
 *
 * ⚠ NAMED handlers that remove themselves — `wiring.test.ts` sweeps for
 * listeners added and never removed.
 */
export async function pickBrowserFiles(extensions: readonly string[], multiple: boolean): Promise<string[]> {
  /**
   * ⚠⚠ **W3: the browser's HANDLE picker where it has one**, so the file chosen
   * is the file SAVE writes back to. Everywhere else the input below — an upload.
   */
  if (nativeFilesAvailable()) return await pickOpenHandles(extensions, multiple);
  return await new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    if (extensions.length) input.accept = acceptFor(extensions);
    input.style.display = "none";
    input.setAttribute("data-role", "file-open");
    document.body.appendChild(input);
    const done = (paths: string[]): void => {
      input.removeEventListener("change", onChange);
      input.removeEventListener("cancel", onCancel);
      input.remove();
      resolve(paths);
    };
    const onChange = (): void => done([...(input.files ?? [])].map(rememberFile));
    const onCancel = (): void => done([]);
    input.addEventListener("change", onChange);
    input.addEventListener("cancel", onCancel);
    input.click();
  });
}
