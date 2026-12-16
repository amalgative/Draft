import { rememberFile, type ChosenFile } from "../ipc/browserFiles";
import { nativeFilesAvailable, rememberHandle, type FileHandleLike } from "../ipc/browserHandles";
import { preselectImportPath } from "../commands/file/transferCommands";
import { preselectOpenPath } from "../commands/file/fileCommands";
import { opensDirectly, pathExtension } from "../commands/file/openFormats";

/**
 * ## Files dropped on the window, in the browser build (WEB_SCOPE W1, W3)
 *
 * ⚠⚠ **Each dropped file goes through a COMMAND's door, the same one its
 * picker uses** — remembered as a token and handed to the command pre-chosen,
 * so a dropped file opens in a new tab named after it (IMPORT, since the
 * ruling of 2026-10-03), zooms and reports exactly as the command does. A drop
 * that called the importers itself would be a second implementation of what
 * opening means.
 *
 * ⛔ **W3: a dropped `.amdr` OPENS; everything else IMPORTS.** Until W3 every
 * drop went to IMPORT — so a drafter's own drawing, dropped, was MERGED into
 * whatever was open rather than opened as itself, its version log and its
 * file left behind. The rule is OPEN's own list (`OPEN_EXTENSIONS`), so the
 * drop and the chooser cannot come to disagree about what OPEN opens.
 *
 * ⚠⚠ **W3: in Chromium a drop carries a HANDLE**, so a dropped drawing is the
 * drafter's real file and SAVE writes back to it, exactly as if it had been
 * chosen through OPEN. Elsewhere it is an upload (`mem:`), saved by download.
 *
 * ⚠ **ONE AT A TIME, awaited**, for the reason OPEN gives for a multi-select:
 * each is IO into a session, and interleaving them would be a race waiting for
 * the first piece of shared state. Sequential is also the only order in which
 * "the last one is the one you are looking at" is true.
 *
 * ⚠ The desktop is not wired here. Tauri's webview takes file drops itself
 * (`dragDropEnabled`) and delivers them as its own event with real paths, which
 * is a different door with a different answer; the DOM `drop` this serves does
 * not carry files there.
 */

/** A dropped file, and the handle behind it when the browser offers one. */
export interface DroppedFile {
  readonly file: ChosenFile;
  /** Chromium's `getAsFileSystemHandle()`, asked DURING the drop — see `droppedFrom`. */
  readonly handle?: Promise<FileHandleLike | null>;
}

/** The two doors a drop can go through. */
export interface DropDoors {
  open(): Promise<unknown>;
  import(): Promise<unknown>;
}

/** Does a drop of this file go to OPEN (rather than IMPORT)? */
export function dropOpens(name: string): boolean {
  return opensDirectly(pathExtension(name));
}

/** Convert a dropped browser file/handle into a readable path/token. */
export async function resolveDroppedPath({ file, handle }: DroppedFile): Promise<string> {
  const theHandle = handle ? await handle : null;
  return theHandle ? await rememberHandle(theHandle) : rememberFile(file);
}

/**
 * @returns how many files were handed to a command.
 */
export async function handDropped(files: readonly DroppedFile[], doors: DropDoors): Promise<number> {
  let handed = 0;
  for (const df of files) {
    const path = await resolveDroppedPath(df);
    const opens = dropOpens(df.file.name);
    (opens ? preselectOpenPath : preselectImportPath)(path);
    try {
      await (opens ? doors.open() : doors.import());
    } finally {
      /**
       * ⚠⚠ **Disarmed whether or not the command ran.** A session that refuses
       * to start a command — one already running — never consumes the
       * preselect, and left armed it would answer the NEXT OPEN or IMPORT the
       * drafter types, with a file they dropped minutes ago instead of the
       * chooser they asked for.
       */
      (opens ? preselectOpenPath : preselectImportPath)(null);
    }
    handed++;
  }
  return handed;
}

/** `DataTransferItem` as Chromium extends it — not in TypeScript's DOM types. */
type HandleItem = DataTransferItem & {
  getAsFileSystemHandle?(): Promise<{ readonly kind: string } | null>;
};

/**
 * What a drop carries, read SYNCHRONOUSLY inside the `drop` event.
 *
 * ⚠⚠ **`items` is only readable during the event.** `getAsFileSystemHandle()`
 * must be CALLED before the handler returns — its promise may settle later, but
 * a call made after an `await` finds the list emptied. So every handle is
 * asked for here, at once, and awaited in `handDropped`.
 *
 * ⚠ Only where the browser can also SAVE through a handle (`nativeFilesAvailable`,
 * both pickers): a handle Draft could read but never write back would promise
 * a save-in-place that does not exist. A directory, or a handle that will not
 * come, falls back to the file — an upload, which is what W1 did.
 */
export function droppedFrom(transfer: DataTransfer | null | undefined): DroppedFile[] {
  const files = Array.from(transfer?.files ?? []);
  if (!nativeFilesAvailable()) return files.map((file) => ({ file }));
  // ⚠ The FILE items are in the same order as `files` — both list the drop.
  const items = Array.from(transfer?.items ?? []).filter((i) => i.kind === "file") as HandleItem[];
  return files.map((file, i) => {
    const asked = items[i]?.getAsFileSystemHandle?.();
    if (!asked) return { file };
    return {
      file,
      handle: asked.then(
        (h) => (h && h.kind === "file" ? (h as unknown as FileHandleLike) : null),
        () => null,
      ),
    };
  });
}

/**
 * Does this drag carry FILES — as opposed to text, a link, or one of Draft's own
 * internal drags (the block-library reorder)?
 *
 * ⚠⚠ **`types`, not `files`, because `files` is EMPTY during `dragover`** — the
 * browser withholds the contents until the drop, for privacy. A handler that
 * asked `files.length` on dragover would never call `preventDefault`, and the
 * drop would never fire: the browser would instead NAVIGATE to the file, which
 * throws the drafter's unsaved drawing away.
 */
export function carriesFiles(types: ArrayLike<string> | undefined | null): boolean {
  return types ? Array.from(types).includes("Files") : false;
}
