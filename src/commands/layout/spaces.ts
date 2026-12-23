import { MODEL_SPACE, defaultSheetIn, defaultSheetName, type SpaceId } from "../../engine/scene/layout";
import { unitsOf } from "../../state/documents";
import { historyFor } from "../../engine/commands/historyFor";
import { bus } from "../../ipc/bus";
import { t, tPlural } from "../../i18n/t";
import {
  AddLayoutCommand,
  DeleteLayoutCommand,
} from "../../engine/commands/layoutCommands";
import type { Drawing } from "../../engine/scene/drawing";
import type { Layout, PaperSize } from "../../engine/scene/layout";

/**
 * Making a space current, and adding a sheet — one implementation each.
 *
 * §11.4's rule, arriving at the SHEET TABS: "everything a panel changes it
 * changes by running a registry command", and where a prompt would be in the way
 * the arrangement is the one the Views panel already makes — *"it calls the same
 * function `VIEW Restore` calls"*. So `LAYOUT Set` and a click on a tab go
 * through `setSpace`, and `LAYOUT New` and the tab strip's `+` go through
 * `addSheet`.
 *
 * ⚠ **The alternative was a tab strip calling `drawing.setActiveSpace` itself**,
 * which is the defect §11.4 records for the drafting toggles and §11.1 for the
 * activity rail: a surface reaching past the command layer ends up doing subtly
 * different things — here, forgetting the ZOOM EXTENTS that makes a sheet appear
 * framed rather than somewhere off screen.
 */

/** What a tab or `LAYOUT Set` does. Returns what to tell the drafter. */
export function setSpace(drawing: Drawing, space: SpaceId): string {
  drawing.setActiveSpace(space);
  if (space !== MODEL_SPACE) {
    bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
  }
  // ⚠ Not decoration: a sheet is drawn in PAPER units around the origin and the
  // model may be anywhere, so switching without re-framing lands on empty canvas
  // often enough to read as "the sheet is blank".
  bus.emit("view:command", "extents");
  if (space === MODEL_SPACE) return t("layout.echo.modelCurrent");
  const layout = drawing.layout(space);
  return layout
    ? t("layout.echo.layoutCurrent", { name: layout.name })
    : t("layout.refuse.spaceGone");
}

/**
 * The name a new sheet gets when nobody was asked.
 *
 * ⚠ **`Sheet N` counting past what EXISTS, not past how many there are.** Two
 * sheets called "Sheet 1" and "Sheet 3" would otherwise produce a second "Sheet
 * 3", and `addLayout` returns the EXISTING layout for a name it already has — so
 * the `+` would silently switch to a sheet rather than adding one.
 */
export function nextSheetName(drawing: Drawing): string {
  const taken = new Set(drawing.layouts().map((l) => l.name.toLowerCase()));
  for (let n = 1; ; n++) {
    // ⚠⚠ **CANONICAL, and not a missed string.** This is the layout's stored
    // NAME — it goes into the drawing, is matched case-insensitively against
    // what is already taken, and crosses the collaboration seam. Translating it
    // would give two drafters different names for the same sheet, which is the
    // same argument that keeps undo labels English (ruled 2026-08-21).
    const name = `Sheet ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
 * Add a sheet and make it current — the tab strip's `+`.
 *
 * At the same default `LAYOUT New` offers and a new document gets, because the
 * `+` asks nothing: PAGESETUP changes the size, which is what it is for.
 *
 * ⛔ **In THIS drawing's units** (DRIVE nd1): it added ARCH-D's raw inch
 * numbers, so the `+` on a millimetre drawing made a 36 × 24 mm sheet while
 * `LAYOUT New`, offering the same default, converted it.
 *
 * ⚠ ISO A1 on a metric drawing, ARCH-D otherwise (ruled 2026-10-21) — see
 * `DEFAULT_SHEET_PAPER`; `defaultSheetNameFor` is what the `+`'s tooltip and
 * echo name, so they say the paper this made.
 */
export function addSheet(drawing: Drawing): Layout {
  return addNamedSheet(drawing, nextSheetName(drawing), defaultSheetIn(unitsOf(drawing).baseUnit));
}

/** The paper key a sheet nobody chose is in `drawing` — `ISO_A1` or `ARCH-D`. */
export function defaultSheetNameFor(drawing: Drawing): string {
  return defaultSheetName(unitsOf(drawing).baseUnit);
}

/**
 * What the tab strip says when its `+` (or its menu) adds a sheet. One sentence,
 * three surfaces — and it names the paper `addSheet` used, which a metric
 * drawing's is not ARCH-D (it said "at ARCH-D" in every language until then).
 */
export function sheetAddedMessage(drawing: Drawing, layout: { name: string }): string {
  return (
    t("spaceTabs.echo.added", { name: layout.name, paper: defaultSheetNameFor(drawing) }) +
    t("spaceTabs.echo.addedHow")
  );
}

/**
 * Add a named sheet and make it current — what `LAYOUT New`, the `+` and the
 * tab menu all do.
 *
 * ⚠ **Through the HISTORY engine**, which none of the sheet mutations were: a
 * layout was the one table in the application whose commands lived outside undo.
 * See `engine/commands/layoutCommands.ts` for what that cost on Delete.
 */
export function addNamedSheet(drawing: Drawing, name: string, paper: PaperSize): Layout {
  const cmd = new AddLayoutCommand(drawing, name, paper);
  historyFor(drawing).execute(cmd);
  const layout = cmd.made ?? drawing.layoutByName(name)!;
  setSpace(drawing, layout.id);
  return layout;
}

/** Delete a sheet, undoably. Returns what to tell the drafter. */
export function removeSheet(drawing: Drawing, id: string): string {
  const layout = drawing.layout(id);
  if (!layout) return t("layout.refuse.sheetGone");
  const name = layout.name;
  historyFor(drawing).execute(new DeleteLayoutCommand(drawing, id));
  // The count is the point: a sheet reads as a container, so "deleted" alone
  // does not tell a drafter what went with it. U puts all of it back.
  const n = [...layout.space.all()].length;
  // ⚠ `tPlural`, not `n === 1`: French is SINGULAR at zero, and this file was
  // on `PLURALISES_ITSELF` for exactly this line. `U` is a typed command name.
  return n
    ? tPlural("layout.echo.sheetDeletedWith", n, { name, undo: "U" })
    : t("layout.echo.sheetDeletedEmpty", { name, undo: "U" });
}
