import { useSyncExternalStore } from "react";
import {
  activeDocument,
  activeDocumentId,
  shellDocument,
  documents,
  subscribeDocuments,
  type DraftDocument,
} from "../state/documents";

/**
 * The document the drafter is on, for a panel that must FOLLOW the active tab.
 *
 * ⚠⚠ **A dockview panel cannot close over the drawing, and this was found by
 * driving.** The shell built its `components` map with `useMemo([drawing,
 * session])`, which looks like it re-renders on a document switch — but dockview
 * mounts a panel with the component it had at mount time and does not re-mount
 * when the map changes. So switching to a second drawing left the canvas showing
 * the FIRST one's geometry and the Layers panel counting its objects: the tab
 * strip moved, and nothing under it did.
 *
 * ⚠ **Each panel subscribes for itself**, which is what makes the fix hold for
 * panels added later: a new one that takes the drawing as a prop would silently
 * reintroduce the bug, and one that calls this cannot.
 *
 * ⚠ **Non-null**, because the shell creates a document before its first render
 * completes. A nullable one would put `?.` through every panel to guard a state
 * — a window with no document — that this application has never been in.
 */
export function useActiveDocument(): DraftDocument {
  useSyncExternalStore(subscribeDocuments, activeDocumentId);
  /**
   * ⚠⚠ **The SHELL document when nothing is open** (spec.md §11.9). The chrome
   * and the panels render either way — the ruling that *the whole UI should be visible,
   * with simply no drawing present* — and they do it by binding to a
   * drawing the store holds and never shows.
   *
   * ⚠ The `!` is still honest: `shellDocument()` is null only with no factory
   * served, which means no shell, which means nothing calling this hook exists.
   * The contract this function has always had is unchanged.
   */
  return (activeDocument() ?? shellDocument())!;
}

/**
 * A NAMED document, for the one panel that is a document rather than a view of
 * the current one.
 *
 * ⚠ **The drawing panel must not follow the active tab.** It IS a tab, and two
 * of them can be on screen at once once a drafter drags one out — a panel that
 * rendered "the active document" would draw the same drawing in both halves of
 * a side-by-side.
 *
 * ⚠ **Null while a panel outlives its document**, which dockview allows for a
 * frame during a close: the caller draws nothing rather than throwing inside a
 * render.
 */
export function useDocument(id: string | undefined): DraftDocument | null {
  useSyncExternalStore(subscribeDocuments, documentsKey);
  return documents().find((d) => d.drawing.id === id) ?? null;
}

/** A snapshot that changes when the open set does — ids, in order. */
const documentsKey = (): string => documents().map((d) => d.drawing.id).join(",");
