import { t, tPlural } from "../../i18n/t";
import type { Drawing } from "../../engine/scene/drawing";
import { documentLabel } from "../../state/documents";

/**
 * What happens when a drawing's TAB is closed with unsaved work.
 *
 * ⚠⚠ **Found by USE, 2026-08-19: the ✕ destroyed the drawing and asked
 * nothing.** One click on the most common gesture in the app and a dirty,
 * never-saved drawing was gone — its geometry, its layers and its block
 * definitions — replaced by a blank tab, because closing the last one refills
 * the window. Nothing anywhere prompted; `spec.md` does not contain the word
 * "unsaved".
 *
 * ⚠ **It was the only destructive path left unguarded, which is why it looked
 * deliberate.** `templateCommands` REFUSES on unsaved changes, the updater
 * PROMPTS (`updates.md` §5), and `OPEN`'s refusal was deliberately removed
 * because it opens a new tab and destroys nothing. `documents.ts` says in
 * writing that *the caller* decides about unsaved work — and the caller, the
 * shell's `onDidRemovePanel`, decided nothing.
 *
 * ⚠⚠ **A veto with no way out is the trap this codebase names elsewhere**
 * (`commitBlockEdit`: *"holding a tab hostage … is a trap with no way out"*).
 * So the refusal names `CLOSE`, which is a real command that asks first and
 * then discards — the deliberate gesture the ✕ is not.
 */

/**
 * Closes the drafter has already authorised, by drawing id.
 *
 * ⚠ A ledger rather than a flag on `Drawing`: "I meant to bin this" is a fact
 * about one gesture, not about the document, and putting it on the drawing
 * would put it in `serialize` and in every `.amdr` written afterwards — the
 * same reason `blockEditSession` keeps its links in a module.
 */
const authorised = new Set<string>();

/** `CLOSE` says the drafter has answered for this one. */
export function allowDiscard(drawingId: string): void {
  authorised.add(drawingId);
}

/**
 * May this document close? False VETOES it and the tab stays.
 *
 * ⚠ The authorisation is CONSUMED. A discard answered once must not authorise
 * a later close of the same drawing — ids are reused across a session's tabs,
 * and a stale yes is a yes to a question nobody asked.
 */
export function guardUnsavedClose(drawing: Drawing, echo: (text: string) => void): boolean {
  if (authorised.delete(drawing.id)) return true;
  // ⚠ `modified` means "the bytes a save would write have changed" and nothing
  // looser — selection does not set it, which `dirtyMeansSaved.test.ts` keeps
  // true. A coarser signal here would refuse to close drawings nobody edited,
  // which is exactly the bug `OPEN` used to have.
  if (!drawing.modified) return true;
  // ⛔ The TAB's name (`documentLabel`), not the stored `DrawingN` a SAVE AS
  // leaves behind — CLOSE's reason, DRIVE nd1.
  const name = documentLabel(drawing);
  echo(
    t("close.guard.unsaved", { name }),
  );
  const why = unsavedBecause(drawing, name);
  if (why) echo(why);
  return false;
}

/**
 * Why a drawing is unsaved when the drafter may not know it is — or null.
 *
 * ⚠ The reasons are OPEN's repairs (`Drawing.rebuiltOnOpenByKind`): filleted
 * solids an earlier build saved out of place, solids it stood upright from an
 * outline on a tilted plane, and revolved solids it flipped end for end. Either leaves a drawing nobody touched asking
 * to be saved. Every save question says it — this
 * guard, `CLOSE`, and the unsaved-changes dialog — because the question alone
 * reads as a defect on a drawing that was only opened.
 */
export function unsavedBecause(drawing: Drawing, name: string): string | null {
  if (!drawing.modified || !drawing.rebuiltOnOpen) return null;
  // ⚠ One sentence per repair OPEN made, from the one record (`rebuiltOnOpenByKind`).
  const { fillets, profileSolids, revolves } = drawing.rebuiltOnOpenByKind;
  const why = [
    fillets ? tPlural("close.why.rebuiltFillets", fillets, { name }) : "",
    profileSolids ? tPlural("close.why.rebuiltProfileSolids", profileSolids, { name }) : "",
    revolves ? tPlural("close.why.rebuiltRevolves", revolves, { name }) : "",
  ].filter(Boolean);
  return why.join(" ");
}

/** ⚠ TEST ONLY — the ledger outlives a document, so cases must not leak. */
export function resetCloseGuard(): void {
  authorised.clear();
}
