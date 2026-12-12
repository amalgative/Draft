/**
 * A block library — a FOLDER of drawings, each file a symbol (spec.md §7.5a).
 *
 * ⚠⚠ **The folder is the library.** The alternative considered and rejected was
 * a named set of definitions already in the open drawing, which is cheaper and
 * is not a library: it only works in drawings that already contain its blocks.
 * A folder survives across drawings, is shared by copying it, and is already how
 * an office keeps its symbols.
 *
 * ⚠ **Nothing about the symbols is stored here.** What persists is only what
 * Draft cannot rediscover — where to look, what to call it, and which glyph goes
 * in the activity bar. The folder is read when the panel opens, because the
 * honest answer to "a drafter dropped a new door in" is to look again rather
 * than to invent an invalidation rule that will be wrong once.
 */
export interface BlockLibrary {
  /** Stable across renames, so a reordering or a retitle keeps its button. */
  readonly id: string;
  name: string;
  /** Absolute path to the folder. */
  folder: string;
  /**
   * The activity-bar glyph, from Draft's own set (§11.3).
   *
   * ⚠ NOT an image file. An icon in the activity bar has to theme with the app —
   * a dark-on-dark PNG there is invisible — and an arbitrary asset would need
   * storage, a size policy and a format policy for one button.
   */
  icon: LibraryIconId;
  /**
   * Does this library get a button in the activity bar? (Added 2026-08-31.)
   *
   * ⚠⚠ **A library that is OFF is still a library** — it keeps its folder, its
   * name and its icon, and `LIBRARY Open` still opens it. This decides one
   * thing: whether it takes a slot in the strip. That distinction is why it is a
   * flag rather than removing the row, which would throw the folder away to
   * tidy a rail.
   */
  showInRail: boolean;
}

/**
 * The glyphs a library may use.
 *
 * ⚠ A closed union rather than "any icon id", so a stored library cannot name a
 * glyph that has since been renamed and end up with an empty button. The set is
 * deliberately small and generic: these name a KIND of symbol collection, and a
 * drafter picking one is labelling a folder, not drawing.
 */
export type LibraryIconId =
  | "library"
  | "door"
  | "window"
  | "furniture"
  | "fixture"
  | "electrical"
  | "plant"
  | "detail";

export const LIBRARY_ICONS: readonly LibraryIconId[] = [
  "library",
  "door",
  "window",
  "furniture",
  "fixture",
  "electrical",
  "plant",
  "detail",
];

/**
 * How many library buttons the activity bar shows before the rest collapse
 * (decided 2026-08-31: one button per library, with a cap and overflow).
 *
 * ⚠ The strip already holds eight panels. A number rather than a policy: past
 * it the remainder are one more click away, which is the trade the panel list
 * already makes, and the strip stays navigable however many folders somebody
 * adds.
 */
export const LIBRARY_BUTTON_CAP = 5;

/** The libraries that get their own button, and the ones behind the overflow. */
export function splitForActivityBar(
  libraries: readonly BlockLibrary[],
  cap = LIBRARY_BUTTON_CAP,
): { shown: BlockLibrary[]; overflow: BlockLibrary[] } {
  /**
   * ⚠⚠ **The TOGGLE is the control; the cap is a backstop** (ruled
   * 2026-08-31). A library switched off is not a candidate at all — it is not
   * hidden behind the overflow, it is simply not in the strip. The cap then only
   * catches somebody who switches twelve on, so the rail stays usable rather
   * than becoming a scrolling column. Filtering FIRST is what makes the cap stop
   * being the thing a drafter manages around.
   */
  libraries = libraries.filter((l) => l.showInRail);
  /**
   * ⚠⚠ **At exactly `cap + 1` everything is still shown.** Collapsing one
   * library behind an overflow button spends a click to save nothing — the
   * overflow occupies the slot the library would have. The cap is only worth
   * enforcing when it removes more rows than it costs.
   */
  if (libraries.length <= cap + 1) return { shown: [...libraries], overflow: [] };
  return { shown: libraries.slice(0, cap), overflow: libraries.slice(cap) };
}

/** Is this a drawing file a library should offer? */
export const isSymbolFile = (name: string): boolean => /\.amdr$/i.test(name);

/**
 * Move a library to a position, for the manager panel's drag (spec.md §7.5a).
 *
 * ⚠⚠ **The ORDER is the drafter's, and until now nothing could set it.** This
 * type's own comment said "a LIST rather than a map keyed by name, because the
 * ORDER is the drafter's" while `LIBRARY` offered only Add, Remove, Open and
 * List — **a claim the code made and did not honour**, which is the class this
 * repository keeps finding in other people's work and shipped in its own on
 * 2026-08-31.
 *
 * ⚠ Adapted from §11.8's retired `reorderTool`, whose semantics are worth
 * keeping: an out-of-range or unchanged target returns the list UNTOUCHED
 * rather than clamping, so "already at the top" is a no-op instead of a wrap to
 * the bottom.
 */
export function reorderLibrary(
  libraries: readonly BlockLibrary[],
  id: string,
  to: number,
): BlockLibrary[] {
  const out = [...libraries];
  const from = out.findIndex((l) => l.id === id);
  if (from < 0) return out;
  /**
   * ⚠ `to === from` is an EARLY-OUT, not a guard, and saying so is the point:
   * removing it survives every test, because splicing an item out and back in
   * at its own index yields the same array. An equivalent mutant is not a gap
   * in the tests — but an unexplained survivor gets chased, so it is named here.
   * The range check either side of it IS load-bearing and dies when broken.
   */
  if (to < 0 || to >= out.length || to === from) return out;
  const [moved] = out.splice(from, 1);
  out.splice(to, 0, moved);
  return out;
}

/**
 * Move a library one place along — the `Up` and `Down` keywords.
 *
 * ⚠ NO not-present check here, deliberately, and the reason is `moveTool`'s:
 * `from` is −1 for a library that is not in the list, and `reorderLibrary`
 * refuses on its own `findIndex` before the index is used. A guard that cannot
 * be reached is one a mutation pass flags forever — and that exact pair was
 * flagged once already in the code this is adapted from.
 */
export function nudgeLibrary(
  libraries: readonly BlockLibrary[],
  id: string,
  by: number,
): BlockLibrary[] {
  const from = libraries.findIndex((l) => l.id === id);
  return reorderLibrary(libraries, id, from + by);
}

/**
 * Why a library cannot be renamed to this, or null.
 *
 * ⚠ Case-insensitive against the OTHERS, matched by id so a library cannot
 * collide with itself at a different spelling — the same shape
 * `blockRenameRefusal` keeps, and for the same reason: every lookup in this app
 * is case-insensitive, so two names differing only in case are one name to a
 * drafter and two to the list.
 */
export function libraryRenameRefusal(
  libraries: readonly BlockLibrary[],
  id: string,
  to: string,
): "empty" | "taken" | null {
  const name = to.trim();
  if (!name) return "empty";
  const clash = libraries.find(
    (l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase(),
  );
  return clash ? "taken" : null;
}
