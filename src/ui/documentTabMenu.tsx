import type { ContextMenuItem } from "./common/ContextMenu";
import { commandItem } from "./panels/panelMenu";
import { documents, setActiveDocument } from "../state/documents";

/**
 * The right-click menu on a DOCUMENT tab (spec.md §11.1, and the ruling that
 * *right-click should be panel-specific*).
 *
 * ⚠ **A table of registry command ids, for `panelLevelMenu`'s reason** — §11.1
 * says an executable action has an id, and `menuTables.test.ts` asserts
 * every id here resolves, so a renamed command fails a test rather than quietly
 * shortening the menu.
 */
export interface DocumentTabEntry {
  readonly id: string;
  readonly separatorBefore?: boolean;
}

export const DOCUMENT_TAB_MENU: readonly DocumentTabEntry[] = [
  { id: "file.save" },
  { id: "file.saveAs" },
  // Closing is its own group: the rows above keep work and the rows below can
  // lose it, and a separator is the cheapest way to say so.
  { id: "file.close", separatorBefore: true },
  { id: "file.closeOthers" },
  { id: "file.closeAll" },
  // Where the file IS, rather than what happens to it.
  { id: "file.copyPath", separatorBefore: true },
  { id: "file.reveal" },
];

/**
 * The menu for the tab of `documentId`.
 *
 * ⚠⚠ **It runs through THAT document's own session, and makes it active
 * first.** Every command reads `ctx.drawing`, which is its session's document —
 * so a menu built from the ACTIVE session would have closed the wrong drawing
 * whenever the tab right-clicked was not the current one. `SpaceTabs` already
 * made this ruling for sheets (*"renaming a tab you are not looking at reads as
 * renaming this one"*); the cost of getting it wrong is higher here, because
 * three of these seven rows are destructive.
 *
 * ⚠ `before` runs on the CLICK, not now — activating a document merely because
 * a drafter opened a menu over its tab would switch the drawing on screen for
 * somebody who then pressed Escape.
 */
export function documentTabItems(documentId: string): ContextMenuItem[] {
  const doc = documents().find((d) => d.drawing.id === documentId);
  if (!doc) return [];
  return DOCUMENT_TAB_MENU.map((e) =>
    commandItem(doc.session, e.id, {
      before: () => setActiveDocument(documentId),
      ...(e.separatorBefore ? { separatorBefore: true } : {}),
    }),
  );
}
