import { t } from "../../i18n/t";
import type { ViewCamera, Window2d } from "../render3d/currentView";
import type { VisualStyle } from "../render3d/visualStyle";
import type { LightingPresetId } from "../render3d/lightingRig";
import { WORLD_UCS, type Ucs } from "./ucs";

/**
 * Named views (spec.md §16.4, closing §14 gap 3 — the last of them).
 *
 * A named view is "a way of looking at the drawing", saved under a name so it
 * can be come back to. §16.4 lists what it has to hold, and the list is longer
 * than a camera: restoring a view that put the camera back but left a drafter in
 * a different UCS and a different visual style would not have restored the view
 * they saved.
 *
 * **The camera is stored in WORLD quantities**, never as the 2D pane's own
 * scale-and-pixel-offset: that depends on how big the pane is, so it would
 * restore a different view in a different window. What is stored is what the
 * camera means — where it looks, from what direction, and how much it sees.
 *
 * **The UCS is stored BY VALUE, not by name.** A named frame can be deleted or
 * replaced, and a view holding a dangling name would restore a camera and
 * silently leave the drafter typing into the wrong frame. A frame is three
 * numbers; copying them is cheaper than the failure.
 */
export interface NamedView extends ViewCamera {
  name: string;
  /** The visual style current when it was saved (§16.7). */
  visualStyle: VisualStyle;
  /** Optional 3D lighting / IBL environment preset active when saved. */
  lightingPreset?: LightingPresetId;
  /** The frame current when it was saved (§16.3), by value. */
  ucs: Ucs;
  /**
   * Model space, or a layout's id (§9).
   *
   * A view of a sheet is not a view of the model, and restoring one while in the
   * other would move a camera that is not the one being looked at. Recorded so
   * the restore can refuse rather than surprise.
   */
  space: string;
}

/**
 * **The 2D view a drawing was SAVED with** — what OPEN, the recent list and
 * crash recovery put back (decided 2026-10-02: reopen the saved view, as
 * other CAD programs do).
 *
 * ⚠ **A named view's own quantities, minus everything a top view has no use
 * for**: the 2D pane is a fixed plan (§3.1), so it is a window — a centre and a
 * half-height in WORLD units, `Window2d` — and the space it was a window ON.
 * Never the pane's scale and pixel offset, for `NamedView`'s reason: they depend
 * on how big the pane was, and the file outlives the window.
 *
 * ⚠⚠ **`space` is the same guard `NamedView.space` is.** A view of a sheet is in
 * paper units and a view of the model in model units; a drawing that reopens on
 * a different space than the one the view was taken on must not apply it, and
 * frames that space's extents instead.
 *
 * ⚠ **A document setting, not an edit.** Recording it never marks the drawing
 * modified and never reaches undo — a drawing that was only looked at does not
 * ask to be saved (see `Drawing.savedView`).
 */
export interface SavedView extends Window2d {
  space: string;
}

/** Names compare case-insensitively, as every other name in the app does. */
const key = (name: string): string => name.trim().toLowerCase();

/** A name that could not be told apart from another, or from nothing. */
export const viewNameProblem = (name: string): string | null => {
  const trimmed = name.trim();
  if (!trimmed) return t("namedView.validate.needsName");
  return null;
};

/**
 * The drawing's named views.
 *
 * Shaped like `UcsState`'s named half, and deliberately: they are the same kind
 * of thing — a table of user-named records, case-insensitive, saved with the
 * drawing. Unlike the UCS there is no HISTORY here, because a view has no
 * Previous in §16.4 and the 2D pane's own zoom history already covers going
 * back one step.
 */
export class ViewState {
  private readonly named = new Map<string, NamedView>();

  /**
   * Told when the table changes, so a panel showing it can re-read.
   *
   * The Drawing sets this to its own notify. Without it the Views panel goes
   * silently stale the moment `VIEW Save` runs from the command line — the same
   * failure the activity rail had with `layout:changed`, and the reason a
   * surface subscribing to nothing is worth looking for rather than assuming.
   *
   * A callback rather than the Drawing itself, because this file knows nothing
   * about a Drawing and must not start to (`plan.md` §3.2).
   */
  onChange: (() => void) | null = null;

  /** Save (or overwrite) a view under its own name. */
  save(view: NamedView): void {
    this.named.set(key(view.name), clone(view));
    this.onChange?.();
  }

  get(name: string): NamedView | null {
    const found = this.named.get(key(name));
    return found ? clone(found) : null;
  }

  remove(name: string): boolean {
    const gone = this.named.delete(key(name));
    if (gone) this.onChange?.();
    return gone;
  }

  /**
   * Rename, refusing a collision rather than merging — the same rule RENAME
   * follows for layers and styles (§14 gap 12), and for the same reason: a merge
   * silently destroys one of the two things being named.
   */
  rename(from: string, to: string): string | null {
    const problem = viewNameProblem(to);
    if (problem) return problem;
    const found = this.named.get(key(from));
    if (!found) return t("namedView.refuse.noSuchView", { name: from });
    if (key(from) !== key(to) && this.named.has(key(to))) {
      return t("namedView.validate.nameTaken", { name: to.trim() });
    }
    this.named.delete(key(from));
    this.named.set(key(to), { ...clone(found), name: to.trim() });
    this.onChange?.();
    return null;
  }

  /** Every saved view, in name order — what `?` lists. */
  list(): NamedView[] {
    return [...this.named.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  get size(): number {
    return this.named.size;
  }

  snapshot(): NamedView[] {
    return this.list().map(clone);
  }

  load(views: readonly NamedView[]): void {
    this.named.clear();
    for (const v of views) this.named.set(key(v.name), clone(v));
    this.onChange?.();
  }
}

const clone = (v: NamedView): NamedView => ({
  ...v,
  target: { ...v.target },
  ucs: { ...v.ucs, origin: { ...v.ucs.origin } },
  ...(v.clipPlane ? { clipPlane: { ...v.clipPlane } } : {}),
});

/** What a view restores to when a file predates one of its fields. */
export const DEFAULT_UCS_FOR_VIEW = WORLD_UCS;
