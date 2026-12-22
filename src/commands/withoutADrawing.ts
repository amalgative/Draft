/**
 * Which commands may run with NO DRAWING OPEN (spec.md §11.9).
 *
 * Decided 2026-09-02: on start-up the whole UI should be visible, with simply
 * no drawing present. The chrome renders against a SHELL document — a
 * drawing and session the store holds and never shows — so every panel, the
 * ribbon and the command line work exactly as they do with a drawing open.
 *
 * ⚠⚠ **Which means anything that DRAWS would draw into something nobody can
 * see.** `LINE` at the start screen would take two points, author an entity and
 * put it in a drawing that is never rendered, never saved and never listed — the
 * exact silent-wrong outcome the rest of §17 and §16's refusals exist to
 * prevent. So the default is REFUSE, and the list below is the exception.
 *
 * ⚠⚠ **One gate, at `CommandSession.run`, because that is the ONE door.** Every
 * surface in the app — the command line, the ribbon, the toolbars, the menu bar,
 * every panel, the canvas's own gestures, `runGesture` — reaches a command
 * through it. A check in the command line alone would leave the ribbon drawing
 * into the void, which is what "a new command is reachable in every channel
 * unless it refuses itself, at BOTH doors" already cost this project once.
 *
 * ⚠ **Refusing is the default and being allowed is the exception**, rather than
 * the other way round. A list of what is FORBIDDEN would silently admit every
 * command added after it was written, and the failure would be invisible.
 */

/** Command families that do not touch a drawing at all. */
const SAFE_PREFIXES = ["help.", "settings."] as const;

/**
 * ⚠⚠ **The three `settings.` commands that DO write to the drawing**, found by
 * grepping the directory for `ctx.drawing` rather than by reading the names —
 * `UNITS` sets the drawing's units, `ELEV` its current elevation, `LIMITS` its
 * extents. Without these three carved out, a drafter could set an elevation at
 * the start screen and watch it apply to nothing, which is the silent no-op this
 * file exists to refuse.
 */
const DRAWING_SETTINGS = new Set(["settings.units", "settings.elev", "settings.limits"]);

/**
 * The commands that MAKE a drawing, plus leaving.
 *
 * ⚠ `file.close`, `file.closeAll` and `file.closeOthers` are deliberately NOT
 * here: with nothing open they have nothing to close, and letting them run would
 * make them report on the shell document as though it were a drawing.
 */
const SAFE_IDS = new Set([
  "file.new",
  "file.open",
  "file.recover",
  "file.template",
  "file.quit",
  /**
   * ⛔⛔ **`file.import` MAKES a drawing now, which is what puts it on this
   * list** — ruled 2026-09-09: DWG and DXF should not be options in OPEN,
   * only in IMPORT.
   *
   * ⚠⚠ **THIS GATE WAS THE WHOLE COST OF THAT RULING.** OPEN taking `.amdr`
   * alone is clean, and the objection raised against it — mine — was that a DWG
   * then needed NEW, its dialog, and IMPORT: three steps for the commonest task
   * in the program. **The three steps were this list, not the ruling.** IMPORT
   * was refused at the start screen because it had no drawing to merge into, so
   * one had to be made first. It makes its own, and a foreign file is one
   * command again.
   *
   * ⚠ It belongs here for the same reason as `file.new` and `file.template`,
   * not as an exception to it: *the commands that MAKE a drawing.* Since the
   * ruling of 2026-10-03 IMPORT ALWAYS makes one — a new tab named after the
   * file, whatever is open — so it never merges into anything, the shell least
   * of all.
   *
   * ⛔ **`file.importInto` is deliberately NOT here.** IMPORT INTO DRAWING is the
   * merge, moved out of IMPORT by that ruling, and merging into a drawing nobody
   * can see is exactly what this file refuses. It is gated as `DXFIN` is.
   */
  "file.import",
  /**
   * ⛔ **NEWSYSTEM and VOPEN make their own tab too, and were refused here**
   * (DRIVE nd1: *"New System Definition needs a drawing. NEW starts one…"* at
   * the start screen). Each calls `newDocument` and fills THAT, never the
   * drawing it was typed on, so with nothing open there is nothing for them to
   * miss — exactly `file.import`'s reason above. `withoutADrawing.test.ts`
   * holds every caller of `newDocument` to this list, so a sixth door that
   * makes its own document cannot be refused by omission again.
   */
  "file.newSystem",
  "file.newBim",
  "file.openVersion",
  "version.auth",
  "panel.collab",
]);

export function runsWithoutADrawing(id: string): boolean {
  if (DRAWING_SETTINGS.has(id)) return false;
  if (SAFE_IDS.has(id)) return true;
  return SAFE_PREFIXES.some((p) => id.startsWith(p));
}
