import { t } from "../../i18n/t";
import type { EntityId } from "../scene/entity";
import type { SubobjectKind, SubobjectRef } from "./subobject";

/**
 * WHICH face, edge or vertex is selected (spec.md §16.13).
 *
 * A module-level singleton, for the reason `currentView.ts` is one: the gesture
 * that makes a subobject selection lives in the 3D pane, and the commands that
 * act on it — SOLIDEDIT, PRESSPULL — are headless and cannot reach into a React
 * closure. Somewhere has to hold the fact where both can see it.
 *
 * **Not on the `Drawing`**, unlike §3's entity selection, and the difference is
 * what each survives. An entity selection belongs to a SPACE and is restored by
 * undo; a subobject reference names an index into a topology derived from the
 * body's current geometry, so it is meaningful only for as long as that geometry
 * stands. Storing it beside the drawing would invite it into a saved file, where
 * it would name a face of a body that had since been edited.
 *
 * **Not in `settingsStore` either**: a selection is not a preference.
 *
 * **No event.** Every change to this coincides with a change to the entity
 * selection or to the drawing, both of which already notify — the pane re-reads
 * it while repainting. An event would be a fifth thing to keep subscribed, and
 * this project has now found six that were not.
 */

let current: SubobjectRef | null = null;

export const subobjectSelection = (): SubobjectRef | null => current;

export const setSubobjectSelection = (ref: SubobjectRef | null): void => {
  current = ref;
};

/**
 * Forget the sub-selection unless its body is still selected.
 *
 * ⚠ **Escape is why this exists**, and driving is what found it: cancelling
 * clears the entity selection through `session.cancel()`, which is deliberately
 * hand-written and has no command id (§11.1) — so nothing told the pane. The
 * gizmo and the face outline stayed on screen over a body the properties bar
 * had already gone back to reading as "Current". The rule is checked on every
 * repaint instead of being pushed from the several places a selection can be
 * cleared.
 */
export const keepSubobjectOn = (selected: ReadonlySet<EntityId>): void => {
  if (current && !selected.has(current.entity)) current = null;
};

/**
 * What every surface says when there is no subobject selected.
 *
 * ONE string, because §11.5's rule is that the sentence a menu greys with and
 * the sentence the command line echoes are the same sentence — and it names the
 * GESTURE rather than a command, since picking a subobject is a pointer gesture
 * and there is no command that makes one.
 */
/**
 * ⚠⚠ **A FUNCTION, not a constant, and that is the whole reason this changed
 * shape when it was keyed.** `t()` resolves against the CURRENT language on
 * every call; a module-level `const` would freeze this sentence in whatever
 * language the app booted in, and a drafter switching to French would keep
 * being refused in English. Same argument `updaterText()` makes, and the same
 * reason `draftHost.text` is a getter.
 */
export const noSubobject = (): string => t("subobject.refuse.nothingSelected");

export const KIND_LABEL: Record<SubobjectKind, string> = {
  face: "face",
  edge: "edge",
  vertex: "vertex",
};
