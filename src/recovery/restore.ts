import { formatDateTime, t, type Params } from "../i18n/t";
import { failureText } from "../failureText";
import type { StringKey } from "../i18n/catalog";
import { deserialize } from "../io/amdr";
import { historyFor } from "../engine/commands/historyFor";
import type { History } from "../engine/commands/history";
import type { Drawing } from "../engine/scene/drawing";
import type { VersionLog } from "../engine/version/versionLog";
import { useSettingsStore } from "../state/settingsStore";
import type { DraftDocument } from "../state/documents";
import type { RecoveryEntry, RecoveryStore } from "./recoveryStore";

/**
 * **Restoring a recovery copy, and the drafter's three answers** (spec.md
 * §13.3) — the decisions, with the world injected, so the dialog that asks is
 * buttons and sentences (`ui/RecoveryDialog.tsx`, the shape
 * `UnsavedCloseDialog` set for the same reason: there is no DOM in this suite).
 *
 * ⚠ **One module for both builds.** W2's `commands/file/recovery.ts` had its own
 * `restoreInto`, `performRecoveryChoice` and `recoveryOfferText`; they are
 * these now, and every rule they carried is below with the build it applies to.
 *
 * ## ⛔⛔ WHAT A RESTORE PROMISES
 *
 * 1. **The drawing is the copy.** It comes back through `deserialize` and
 *    `adoptFrom` — OPEN's own reader and OPEN's own adopt seam — so it carries
 *    every field OPEN carries (`openCarriesEveryField.test.ts`).
 * 2. **It is DIRTY.** It is not saved anywhere; the tab says so, and closing it
 *    asks. Fields are NOT refreshed: that is the file catching up to itself on
 *    OPEN, and here there is no file — the copy is the state.
 * 3. **It keeps its original path, so SAVE goes to the right file** — only
 *    where that path is a file this build can write and nothing could be
 *    overwritten without asking. See `pathVerdict`.
 * 4. **Nothing is written to the drafter's files.** A restore writes only a
 *    fresh recovery copy of its own, and only THEN lets the old one go, so
 *    there is no moment with no copy at all.
 * 5. **A recovery copy is never a file.** Nothing here gives OPEN a way to find
 *    one (`tools/web-build-traps.md` §4, W2's rule).
 */

export type RecoveryChoice = "restore" | "discard" | "later";

/** Why a restored drawing does not own its path — or that it does. */
export type PathVerdict =
  | { readonly keep: true }
  | {
      readonly keep: false;
      readonly why: "neverSaved" | "notAFile" | "newerOnDisk" | "openElsewhere";
    };

/**
 * **Does the restored drawing get its file back as its save target?**
 *
 * ⛔⛔ **Not in a browser** (`notAFile`, W2's rule): a path there is a token for
 * a file chosen or downloaded in one visit, dead in the next, so SAVE must ask.
 *
 * ⛔⛔ **Not when the FILE IS NEWER THAN THE COPY.** Something saved it after
 * this copy was made — this run before it crashed, or another Draft — so the
 * copy is OLDER work, and a restore that owned the path would make the next
 * Ctrl+S silently replace the newer file with it. Without the path, SAVE asks,
 * which is the whole remedy: the older state becomes a new file rather than an
 * overwrite (the same answer `becomesSaveTarget` gives `VOPEN`).
 *
 * ⚠ **Not when another tab already holds the path** — one path, one tab
 * (`openDrawingAt`). Two tabs owning one file is two saves racing for it.
 */
export function pathVerdict(
  entry: RecoveryEntry,
  openElsewhere: boolean,
  pathsAreFiles: boolean,
): PathVerdict {
  if (!entry.meta.originalPath) return { keep: false, why: "neverSaved" };
  if (!pathsAreFiles) return { keep: false, why: "notAFile" };
  if (entry.fileSavedAt !== null && entry.fileSavedAt > entry.meta.autosavedAt) {
    return { keep: false, why: "newerOnDisk" };
  }
  if (openElsewhere) return { keep: false, why: "openElsewhere" };
  return { keep: true };
}

/** What the offer says about one copy — every line, already in the drafter's language. */
export interface RecoveryFacts {
  readonly name: string;
  /** The file it came from, where that means something (desktop); null otherwise. */
  readonly where: string | null;
  /** When the copy was taken; empty for the retired slot, which has no such time. */
  readonly autosaved: string;
  /** When it was last saved, or that it never was; empty for the retired slot. */
  readonly saved: string;
  /** What the copy IS, when it is not an ordinary autosave — the retired slot (W2). */
  readonly note: string | null;
  /** Present only when restoring will NOT keep the path because the file is newer. */
  readonly warning: string | null;
}

export function recoveryFacts(entry: RecoveryEntry, pathsAreFiles: boolean): RecoveryFacts {
  const when = (ms: number) => formatDateTime(ms, { dateStyle: "medium", timeStyle: "short" });
  const path = entry.meta.originalPath;
  if (entry.meta.origin === "legacySlot") {
    return {
      name: entry.meta.label,
      where: null,
      autosaved: "",
      saved: "",
      note: t("recovery.dialog.legacyBody", { name: entry.meta.label }),
      warning: null,
    };
  }
  /**
   * ⚠ Two different "last saved" facts, worded as what each IS. The desktop
   * asks the disk about the FILE; a browser has only what the visit recorded,
   * which includes opening it clean — W2's "Last saved or opened".
   */
  let saved: string;
  if (entry.fileSavedAt !== null) {
    saved = pathsAreFiles
      ? t("recovery.row.fileSaved", { when: when(entry.fileSavedAt) })
      : t("recovery.dialog.savedAt", { time: when(entry.fileSavedAt) });
  } else {
    saved = path && pathsAreFiles ? t("recovery.row.fileMissing") : t("recovery.dialog.neverSaved");
  }
  const verdict = pathVerdict(entry, false, pathsAreFiles);
  return {
    name: entry.meta.label,
    where: pathsAreFiles ? path : null,
    autosaved: t("recovery.dialog.autosavedAt", { time: when(entry.meta.autosavedAt) }),
    saved,
    note: null,
    warning: !verdict.keep && verdict.why === "newerOnDisk" ? t("recovery.row.newerOnDisk") : null,
  };
}

export interface RestoreDeps {
  readonly store: RecoveryStore;
  /** A new, empty document — `newDocument()`. */
  readonly mint: () => DraftDocument | null;
  /** Is this path already another tab's save target? */
  readonly isOpen: (path: string, exceptId: string) => Promise<boolean>;
  /**
   * Write this run's own copy of the restored drawing NOW; resolves whether
   * one is held. `Autosaver.writeNow`.
   */
  readonly secure: (key: string) => Promise<boolean>;
  /** Close a document a failed restore minted, without asking. */
  readonly close: (id: string) => void;
  /**
   * Tell the drafter, on the command line. ⚠ It takes the KEY, not a sentence:
   * the shell translates where it echoes, so no untranslated text can pass
   * through this seam on its way to a drafter.
   */
  readonly say: (key: StringKey, params?: Params, kind?: "info" | "error") => void;
}

/** Where a restored copy goes — the shape `openDrawingAt` adopts into. */
export interface RestoreTarget {
  readonly drawing: Drawing;
  readonly versions: VersionLog;
  readonly history: History;
}

/**
 * Put a copy's content into a drawing, leaving it DIRTY, owning `path` (null:
 * no file, so SAVE asks). W2's `restoreInto`, now shared by both builds.
 *
 * ⚠ `adoptFrom` notifies, which is what leaves the drawing modified; nothing
 * here calls `markSaved`. Throws on a copy that will not parse — the caller
 * decides what that costs.
 */
export function restoreInto(
  target: RestoreTarget,
  data: { readonly doc: string; readonly versions: string | null },
  path: string | null = null,
): void {
  const { drawing: loaded, units } = deserialize(JSON.parse(data.doc), target.drawing.id);
  target.drawing.adoptFrom(loaded);
  try {
    target.versions.hydrate(data.versions ? JSON.parse(data.versions) : { deltas: [], marks: [] });
  } catch {
    // ⚠ OPEN's rule: a log that will not read costs the history, never the drawing.
    target.versions.hydrate({ deltas: [], marks: [] });
  }
  useSettingsStore.getState().setUnits(units);
  // ⚠ ALWAYS assigned, even to null: a target that already named a file must
  // not keep it (W2 found this by mutation).
  target.drawing.filePath = path;
  // The restored state is the baseline; there is nothing before it to undo to.
  target.history.clear();
}

/**
 * Restore one copy into a new tab. Resolves the document, or null when it could
 * not be read — in which case the copy is KEPT and will be offered again, and
 * no empty tab is left claiming something was restored (OPEN's rule).
 */
export async function restoreEntry(
  entry: RecoveryEntry,
  deps: RestoreDeps,
): Promise<DraftDocument | null> {
  const name = entry.meta.label;
  let data: { readonly doc: string; readonly versions: string | null };
  try {
    data = await deps.store.read(entry.id);
  } catch (err) {
    deps.say("recovery.refuse.restoreFailed", { name, error: failureText(err) }, "error");
    return null;
  }
  const doc = deps.mint();
  if (!doc) {
    deps.say("file.refuse.openNeedsWindow", undefined, "error");
    return null;
  }
  let verdict: PathVerdict;
  try {
    const path = entry.meta.originalPath;
    verdict = pathVerdict(
      entry,
      path && deps.store.pathsAreFiles ? await deps.isOpen(path, doc.drawing.id) : false,
      deps.store.pathsAreFiles,
    );
    restoreInto(
      { drawing: doc.drawing, versions: doc.session.versions, history: historyFor(doc.drawing) },
      data,
      verdict.keep ? path : null,
    );
    /**
     * ⚠ **Naming is not owning** — `markImported`'s rule. A drawing restored
     * without its path still shows the name it was known by, so the drafter
     * can tell which tab is which; SAVE still asks where it goes.
     */
    if (!verdict.keep) doc.drawing.displayName = name;
  } catch (err) {
    deps.close(doc.drawing.id);
    deps.say("recovery.refuse.restoreFailed", { name, error: failureText(err) }, "error");
    return null;
  }

  deps.say("recovery.echo.restored", {
    name,
    when: formatDateTime(entry.meta.autosavedAt, { dateStyle: "medium", timeStyle: "short" }),
  });
  if (!verdict.keep && verdict.why === "newerOnDisk") {
    deps.say("recovery.echo.pathNewer", { path: entry.meta.originalPath ?? "" }, "error");
  } else if (!verdict.keep && verdict.why === "openElsewhere") {
    deps.say("recovery.echo.pathOpen", { path: entry.meta.originalPath ?? "" }, "error");
  }

  /**
   * ⛔⛔ **This run's copy FIRST, the old one SECOND** (both builds agreed on
   * this independently). Discarding before the new copy exists would leave a
   * window in which a second crash loses the work the drafter has just been
   * given back. If the new copy cannot be written, the old one stays and will
   * be offered again — two copies, never none.
   */
  if (await deps.secure(doc.drawing.id)) {
    try {
      await deps.store.discard(entry.id);
    } catch (err) {
      deps.say("recovery.refuse.couldNotDiscard", { name, error: failureText(err) }, "error");
    }
  } else {
    deps.say("recovery.echo.kept", { name }, "error");
  }
  return doc;
}

/** Act on one answer. `later` touches nothing: the copy is offered next start. */
export async function performRecoveryChoice(
  choice: RecoveryChoice,
  entry: RecoveryEntry,
  deps: RestoreDeps,
): Promise<"restored" | "discarded" | "kept" | "failed"> {
  if (choice === "later") return "kept";
  if (choice === "discard") {
    try {
      await deps.store.discard(entry.id);
      deps.say("recovery.echo.discarded", { name: entry.meta.label });
      return "discarded";
    } catch (err) {
      deps.say("recovery.refuse.couldNotDiscard", { name: entry.meta.label, error: failureText(err) }, "error");
      return "failed";
    }
  }
  /**
   * ⛔ **Resolves on every path.** The dialog fires this and waits only to
   * re-enable its buttons; a rejection would leave them disabled for good. A
   * failure here is a restore that did not happen, so the copy is kept and
   * says so. `recoveryLifecycle.test.ts` asserts it never rejects.
   */
  try {
    return (await restoreEntry(entry, deps)) ? "restored" : "failed";
  } catch (err) {
    deps.say("recovery.refuse.restoreFailed", { name: entry.meta.label, error: failureText(err) }, "error");
    return "failed";
  }
}
