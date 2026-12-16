/**
 * What each STATUS BAR widget answers when it is right-clicked (the ruling of
 * 2026-08-20: *right-click should be panel-specific*, applied per WIDGET
 * rather than once for the whole strip).
 *
 * ⚠⚠ **The strip is not one surface.** Right-clicking `OSNAP` is a question
 * about object snap, and answering it with the same five chrome toggles a click
 * on the empty bar gives would be the "global menu" shape this ruling replaced.
 * Each aid names the settings that SHAPE it; the bar's background keeps the
 * chrome menu, because that is the question a click on nothing is asking.
 *
 * ⚠ Every id is a registry command — §11.1 — and `menuTables.test.ts`
 * asserts each one resolves. A widget with no `extras` is not an oversight: ORTHO
 * and AXES are on or off and have nothing further to set, so their menu is the
 * one ticked row and no filler.
 *
 * ## ✅ Audited 2026-08-20 — the OSNAP fix does NOT transfer to the others
 *
 * After OSNAP's menu was cut back from a three-command directory, the obvious
 * next question was whether the rest needed the same. **They do not, and each
 * was checked rather than assumed:**
 *
 * | widget | offers | verdict |
 * |---|---|---|
 * | `SNAP` | `SNAPUNIT` | one value, correct |
 * | `GRID` | `GRIDUNIT` | one value, correct — it sets `gridSpacing` and `Major` behind a keyword |
 * | `GRID3D` | `GRIDUNIT` | ⚠ checked, and it is RIGHT: `View3D` reads the same `gridSpacing` (`View3D.tsx:497`), so the 3D grid really is shaped by it |
 * | `ISO` | `ISOPLANE` | the chooser, correct |
 * | `POLAR` | `POLARANG` | ⚠ checked: `POLARANG` sets the increment AND `polarThreshold` behind a `Threshold` keyword, so one row covers both and nothing is missing |
 * | `AXES` `ORTHO` `LWT` | nothing | on or off, nothing to set |
 *
 * **None of them is a directory — each has at most ONE extra**, which is what
 * made OSNAP's three the outlier. Replacing a single direct action with a
 * pointer at Settings would be a longer path to the same place, so it would cost
 * something and buy nothing.
 */
export interface StatusWidgetMenu {
  /** The toggle command. Rendered as a TICKED row showing the current state. */
  readonly toggle: string;
  /** The settings that shape this aid, below a separator. */
  readonly extras?: readonly string[];
  /**
   * Commands offered directly UNDER the master toggle, above any detail rows.
   *
   * ⚠ For a command that is a way IN to a fuller surface rather than one more
   * setting — it reads as an alternative to the switch above it, not as a
   * footnote to the rows below.
   */
  readonly leadExtras?: readonly string[];
  /**
   * List the per-type object snaps as ticked rows, inline.
   *
   * ⚠⚠ **Only `OSNAP` has any, and that is not an oversight in the others.**
   * SNAP, GRID, ORTHO and POLAR are one boolean each — their "sub-settings" are
   * VALUES (`SNAPUNIT`, `GRIDUNIT`, `POLARANG`), which belong in `extras` as
   * commands because they prompt for a number. Object snap is the one aid whose
   * detail is itself a set of switches, so it is the one that can be answered
   * without leaving the menu.
   *
   * ⚠ Before this the menu offered `OSNAPS`, which runs a command-line loop —
   * correct, and three interactions away from "turn Nearest off".
   */
  readonly snapTypes?: true;
}

/** Keyed by the widget's own on-screen label. */
export const STATUS_WIDGET_MENU: Record<string, StatusWidgetMenu> = {
  SNAP: { toggle: "settings.snap", extras: ["settings.snapunit"] },
  GRID: { toggle: "settings.grid", extras: ["settings.gridunit"] },
  GRID3D: { toggle: "settings.grid3d", extras: ["settings.gridunit"] },
  AXES: { toggle: "settings.axes" },
  // ⚠ `isoplane` CHOOSES the plane and `isoplanenext` cycles it — the menu
  // offers the chooser, because a drafter who opened a menu wants to pick.
  ISO: { toggle: "settings.isometric", extras: ["settings.isoplane"] },
  ORTHO: { toggle: "settings.ortho" },
  POLAR: { toggle: "settings.polar", extras: ["settings.polarang"] },
  // ⚠ `osnaps` is WHICH snaps are running and `aperture` is how near the cursor
  // has to be — the two questions a drafter right-clicking OSNAP actually has.
  /**
   * ⚠⚠ **`OSNAPS` sits ABOVE the twelve, and `APERTURE`/`SNAPCOLOR` are not here
   * at all** — decided 2026-08-20, after the first version was seen: *the bottom
   * three options are not needed … OSNAPS could be useful for CLI people, perhaps
   * with the aperture and snap-colour options inside it … most people will
   * use it to turn individual snap types on and off.*
   *
   * The menu had grown into a DIRECTORY of the three commands that touch object
   * snap, which is the shape the right-click ruling replaced everywhere else.
   * What a right-click on OSNAP is asking is "which snaps are running", and the
   * twelve ticks answer it in place. The other two are VALUES judged by eye — a
   * pixel radius and a colour — and they live inside `OSNAPS` now, so a typed
   * user reaches everything from one command instead of three.
   *
   * ⚠ `leadExtras` rather than `extras`: it is a way IN to the fuller surface,
   * so it belongs beside the master switch rather than under twelve rows of
   * detail it is not a summary of.
   */
  OSNAP: {
    toggle: "settings.osnap",
    leadExtras: ["settings.osnaps"],
    snapTypes: true,
  },
  OTRACK: { toggle: "settings.otrack" },
  // §16.3's Dynamic UCS: on or off, nothing to set — the same shape as AXES,
  // ORTHO and LWT above. The plane it borrows is decided by what the cursor is
  // over, not by a value a menu could offer.
  DYNUCS: { toggle: "settings.dynucs" },
  DYN: { toggle: "settings.dyninput" },
  LWT: { toggle: "settings.lineweightdisplay" },
};
