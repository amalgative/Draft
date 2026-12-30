/**
 * Sheets, viewports and titleblocks (spec.md §12.1–§12.3) — **Phase 3, slice 2.**
 *
 * **NEW in Build.** §12 opens with *"the reason this product exists"*, and this is where a
 * view stops being something you look at and becomes something you issue.
 *
 * > §12.1: *"A sheet is a **titleblock plus placed views**."*
 *
 * ⚠ **A sheet holds no geometry either** — the same rule as a view (B7, §11.1). A viewport is
 * a *reference* to a view plus where it sits on the paper; what it shows is whatever that view
 * resolves to today. Caching the drawn result on the sheet is how an issued set starts
 * disagreeing with the model it came from, which is the one thing a drawing set exists to
 * prevent.
 *
 * ⚠ **SCALE is the keystone of this slice, and it lives on the VIEW rather than the
 * viewport.** §12.1 says so in as many words — *"a placed view keeps its scale, which is a
 * property of the view"* — and §13.1 gives the reason: annotation is sized in **paper units**,
 * so a 2.5 mm label is 2.5 mm on the sheet whatever the view's scale. Putting scale on the
 * viewport would let one view be two scales on two sheets, and its annotation would then have
 * to be two sizes at once.
 *
 * ⚠ **What this slice does NOT build:** §12.4's revisions, §12.5's publishing and PDF,
 * §12.6's sheet underlay, and §13's annotation. Phase 3's gate is *an issuable permit-set
 * drawing… dimensioned and tagged* — **still not met**, and the missing half is §13.
 */

import type { View } from "./view";

/**
 * A paper size, in millimetres (§12.5's "true paper size").
 *
 * ⚠ **Millimetres, not points or inches**, because the model is in millimetres and §13.1's
 * whole promise is that a paper unit is a paper unit. One conversion in the plotter is the
 * price; two unit systems in the data is a permanent tax.
 */
export const SHEET_SIZES = {
  A0: { width: 1189, height: 841 },
  A1: { width: 841, height: 594 },
  A2: { width: 594, height: 420 },
  A3: { width: 420, height: 297 },
  A4: { width: 297, height: 210 },
  ARCH_E: { width: 1219, height: 914 },
  ARCH_D: { width: 914, height: 610 },
  ARCH_C: { width: 610, height: 457 },
  ARCH_B: { width: 457, height: 305 },
  ANSI_B: { width: 432, height: 279 },
  ANSI_A: { width: 279, height: 216 },
} as const;
export type SheetSize = keyof typeof SHEET_SIZES;

const IMPERIAL_SHEET_SIZE_ORDER: readonly SheetSize[] = [
  "ARCH_D",
  "ARCH_C",
  "ARCH_E",
  "ARCH_B",
  "ANSI_B",
  "ANSI_A",
  "A1",
  "A0",
  "A2",
  "A3",
  "A4",
];

const METRIC_SHEET_SIZE_ORDER: readonly SheetSize[] = [
  "A0",
  "A1",
  "A2",
  "A3",
  "A4",
  "ARCH_D",
  "ARCH_C",
  "ARCH_E",
  "ARCH_B",
  "ANSI_B",
  "ANSI_A",
];

export function sheetSizeLabel(size: SheetSize): string {
  switch (size) {
    case "ARCH_E":
      return 'ARCH E (48"×36")';
    case "ARCH_D":
      return 'ARCH D (36"×24")';
    case "ARCH_C":
      return 'ARCH C (24"×18")';
    case "ARCH_B":
      return 'ARCH B (18"×12")';
    case "ANSI_B":
      return 'ANSI B (17"×11")';
    case "ANSI_A":
      return 'ANSI A (11"×8.5")';
    default:
      return size;
  }
}

export function orderedSheetSizes(imperial: boolean): readonly SheetSize[] {
  return imperial ? IMPERIAL_SHEET_SIZE_ORDER : METRIC_SHEET_SIZE_ORDER;
}

export function bimSheetSizeForUnits(imperial: boolean): SheetSize {
  return imperial ? "ARCH_D" : "A1";
}

/**
 * A view placed on a sheet (§12.1).
 *
 * ⚠ **`at` is in PAPER millimetres from the sheet's bottom-left**, not in model units. A
 * viewport's position is a fact about the paper, and storing it in model units would make it
 * move when the model did.
 */
export interface Viewport {
  readonly id: string;
  readonly viewId: string;
  /** Centre of the viewport on the paper, in mm from the sheet's bottom-left. */
  at: { x: number; y: number };
  /** Optional custom viewport width on paper, in mm (defaults to 75% of sheet width). */
  widthMm?: number;
  /** Optional custom viewport height on paper, in mm (defaults to 70% of sheet height). */
  heightMm?: number;
  /** Optional PNG/JPEG data URL snapshot for presentation/rendered viewports on a sheet. */
  renderedImageDataUrl?: string;
  /** Optional short label for rendered viewports (e.g. "Path Trace" or "Perspective"). */
  renderedLabel?: string;
  /** Optional crop fit mode for rendered viewports ("fill" crops to fill, "fit" preserves full frame). */
  renderedCropMode?: "fill" | "fit";
  /**
   * §12.1's view title — *"the view name, its number on the sheet, and its scale"*.
   *
   * ⚠ **Stored as whether it is SHOWN, never as text.** The text is composed from the view
   * and the viewport every time it is drawn; storing it would be §12.2's "typed twice" in
   * miniature, and it would go stale the moment a view was renamed.
   */
  showTitle: boolean;
}

/**
 * A titleblock (§12.2).
 *
 * ⚠ **It carries FIELD NAMES, never field values.** §12.2's rule is *"nothing in a titleblock
 * is typed twice"* — every value is read from the sheet, the project (§1.8) or the model at
 * draw time. A titleblock holding a project name would be a second copy of it, and the two
 * would disagree the first time a project was renamed.
 */
export interface Titleblock {
  readonly id: string;
  name: string;
  size: SheetSize;
  /**
   * Which fields this titleblock shows, in order. Resolved against the sheet and the project
   * by `titleblockFields()`.
   */
  fields: TitleblockField[];
}

/**
 * Where a titleblock's fields sit on the paper, in mm from the sheet's bottom-left.
 *
 * ⚠ **Here rather than in the plotter, because two things read them now.** `composeSheetLayout`
 * draws the fields at this pitch, and §14.2's schedule table has to know how much of the bottom
 * of the sheet they occupy so it does not print through them. Two copies of `12 + i * 6` is how a
 * table starts overlapping a titleblock the day somebody re-spaces one.
 */
export const TITLEBLOCK_FIELD_ORIGIN = 12;
export const TITLEBLOCK_FIELD_PITCH = 6;

/**
 * How much of the bottom of a sheet the titleblock's field strip occupies, in mm.
 *
 * ⚠ **Read from the titleblock's own field list**, so adding a field to a titleblock takes a line
 * off the schedule beside it rather than being printed over. A sheet with no titleblock reserves
 * nothing, which is right: there is nothing there.
 */
export function titleblockStripHeight(titleblock: Titleblock | undefined): number {
  if (!titleblock) return 0;
  return TITLEBLOCK_FIELD_ORIGIN + titleblock.fields.length * TITLEBLOCK_FIELD_PITCH;
}

/** Every field a titleblock can read (§12.2's list). */
export const TITLEBLOCK_FIELDS = [
  "sheetNumber",
  "sheetName",
  "projectName",
  "projectNumber",
  "clientName",
  "issueDate",
  "drawnBy",
  "checkedBy",
  "revision",
  "scale",
] as const;
export type TitleblockField = (typeof TITLEBLOCK_FIELDS)[number];

/** A sheet (§12.1). */
export interface Sheet {
  readonly id: string;
  /** §12.3: numbered by the user. The drawing list is a schedule of these. */
  number: string;
  name: string;
  titleblockId?: string;
  orientation?: "landscape" | "portrait";
  viewports: Viewport[];
  /**
   * ⚠ **There is deliberately NO `revision` field**, and slice 2 had one.
   *
   * It was a placeholder string, put here so a titleblock had something to read, and its own
   * comment said it was not a revision system. §12.4 landed in slice 5 and says the schedule
   * *"lists the revisions on that sheet automatically, from the clouds placed on its views"* —
   * so the answer is computable, and a stored copy of a computable answer is wrong the moment
   * a cloud is added. See `revisionsOnSheet` in `revision.ts`.
   */
}

export function effectiveSheetSize(
  base: { readonly width: number; readonly height: number },
  orientation?: "landscape" | "portrait",
): { readonly width: number; readonly height: number } {
  const wantPortrait = orientation === "portrait";
  const isPortrait = base.height > base.width;
  if (orientation && wantPortrait !== isPortrait) {
    return { width: base.height, height: base.width };
  }
  return base;
}

export function makeSheet(id: string, number: string, name: string): Sheet {
  return { id, number, name, viewports: [] };
}

/** Sheets in issue order — §12.3's drawing list is this, and a register is read in order. */
export function sortedSheets(sheets: readonly Sheet[]): Sheet[] {
  return [...sheets].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
}

/**
 * §12.1's rule: **a view is on at most one sheet, and placing it twice says where it is.**
 *
 * ⚠ **A refusal that names the sheet, not a boolean.** §12.1 asks for exactly this — *"a view
 * is on at most one sheet, and attempting to place it twice **says where it already is**"* —
 * and a drafter who has lost a viewport wants the answer, not a rejection.
 *
 * ⚠ **The rule is real rather than tidy:** a view placed twice would have to be two scales and
 * two annotation sets, since both belong to the view (§12.1, §13.1). §11.8's *"duplicate as
 * dependent"* is the mechanism for the same view on two sheets, and it is not built.
 */
export function alreadyPlaced(sheets: readonly Sheet[], viewId: string): Sheet | null {
  return sheets.find((s) => s.viewports.some((v) => v.viewId === viewId)) ?? null;
}

/**
 * Every sheet carrying this view, **in §12.3's number order** — a schedule's run (§14.2).
 *
 * ⚠ **Order is not a nicety here, it is the arithmetic.** A split schedule's page boundaries are
 * computed by walking this list and summing what each sheet holds, so a run read in insertion
 * order rather than in sheet-number order would print rows 40–80 on A-101 and rows 0–40 on A-102.
 * ⚠ For every view type but a schedule this returns at most one sheet, because `placeView`
 * refuses the second — see `alreadyPlaced`.
 */
export function placedOn(sheets: readonly Sheet[], viewId: string): Sheet[] {
  return sortedSheets(sheets).filter((s) => s.viewports.some((v) => v.viewId === viewId));
}

/**
 * What a titleblock's fields resolve to (§12.2).
 *
 * ⚠ **A field with nothing behind it is REPORTED, not printed blank** (§1.8, §0.6). A blank
 * field on a titleblock looks like a drawing that is finished and merely terse; a reported one
 * is a drawing that is not issued yet. This returns the empty ones so a caller can raise them.
 */
export function titleblockFields(
  titleblock: Titleblock,
  sheet: Sheet,
  project: {
    name: string;
    number: string;
    clientName: string;
    issueDate: string;
    drawnBy: string;
    checkedBy: string;
  },
  scaleLabel: string,
  /**
   * §12.4's revision schedule, **already derived by the caller** from the clouds on this
   * sheet's views (`revisionsOnSheet` → `revisionSchedule`).
   *
   * ⚠ **Passed in rather than computed here**, for the same reason `scaleLabel` is: this
   * function's whole discipline is that it READS and never derives. Reaching into the model
   * from a formatter is how a titleblock ends up with its own opinion about what a revision is.
   */
  revisionSchedule = "",
): { field: TitleblockField; value: string }[] {
  const source: Record<TitleblockField, string> = {
    sheetNumber: sheet.number,
    sheetName: sheet.name,
    projectName: project.name,
    projectNumber: project.number,
    clientName: project.clientName,
    issueDate: project.issueDate,
    drawnBy: project.drawnBy,
    checkedBy: project.checkedBy,
    revision: revisionSchedule,
    scale: scaleLabel,
  };
  return titleblock.fields.map((field) => ({ field, value: source[field] ?? "" }));
}

/**
 * §12.1's view title — *"the view name, its number on the sheet, and its scale"*.
 *
 * Composed, never stored. See `Viewport.showTitle`.
 */
export function viewTitle(view: View, indexOnSheet: number, scaleLabel: string): string {
  return `${indexOnSheet} — ${view.name}   ${scaleLabel}`;
}
