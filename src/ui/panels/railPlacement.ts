import type { StringKey } from "../../i18n/catalog";

/**
 * ⛔⛔ **Where the activity bar sits — fix/124, 2026-10-31.** The owner: *"you
 * should be able to pick where the activity bar is located"*, and on positions:
 * *"right or left. for top or bottom it should be in the middle of the file menu
 * bar or status bar"*.
 *
 *   · **Left / Right** — the vertical strip on that side of the window.
 *   · **Top** — a row of buttons CENTRED in the menu bar, between the menus and
 *     the bar's right end, covering neither. With the menu bar hidden (or drawn
 *     by the OS), the row keeps a strip of the menu bar's height to itself:
 *     the drafter chose Top, and the rail is the only door to a closed panel, so
 *     it neither moves somewhere else nor disappears.
 *   · **Bottom** — the same, centred in the status bar, between the readouts and
 *     the toggles. (The status bar cannot be hidden.)
 *
 * At a width where the row does not fit, the buttons that do not fit go behind a
 * `»` at its end, LAST first (libraries, then the panels at the end of the rail's
 * order) — every panel stays reachable, and nothing is drawn over the menus, the
 * readouts or the toggles.
 */
export const ACTIVITY_BAR_POSITIONS = ["left", "right", "top", "bottom"] as const;
export type RailPosition = (typeof ACTIVITY_BAR_POSITIONS)[number];

/** The stored value, or Left for anything it does not know (a settings file is editable by hand). */
export function railPosition(stored: unknown): RailPosition {
  return (ACTIVITY_BAR_POSITIONS as readonly unknown[]).includes(stored) ? (stored as RailPosition) : "left";
}

/** The position row's labels — the dock edges' own words, as the bars' Dock rows use. */
export const RAIL_POSITION_LABEL: Record<RailPosition, StringKey> = {
  left: "interface.dock.left",
  right: "interface.dock.right",
  top: "interface.dock.top",
  bottom: "interface.dock.bottom",
};

/** Hints open TOWARD THE DRAWING, away from the edge the rail is on. */
export const RAIL_TIP_SIDE: Record<RailPosition, "right" | "left" | "bottom" | "top"> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

export const isHorizontalRail = (p: RailPosition): boolean => p === "top" || p === "bottom";

/** Which of the shell's places draws the rail — the one decision `App.tsx` asks here. */
export type RailHost = "left" | "right" | "menubar" | "strip" | "statusbar";

/**
 * ⛔ fix/124: where the rail is DRAWN, from the two settings that decide it — or
 * `null` with it turned off. Top with the menu bar hidden is `"strip"`: a bar of
 * the menu bar's height holding the row, so the drafter's choice of Top still
 * puts the rail at the top (and the one door to a closed panel stays on screen).
 */
export function railHost(show: boolean, stored: unknown, menuBarShown: boolean): RailHost | null {
  if (!show) return null;
  const at = railPosition(stored);
  if (at === "top") return menuBarShown ? "menubar" : "strip";
  if (at === "bottom") return "statusbar";
  return at;
}

/** The measured row: the bar's full width, and where the free slot between its two sides starts and how wide it is. */
export interface RailSlotGeometry {
  readonly bar: number;
  readonly slotLeft: number;
  readonly slotWidth: number;
}

/**
 * Where the row of `buttons` (each `btn` px, `more` px for the `»`) goes in the
 * slot: `shown` buttons, and `shift` px from the slot's left edge.
 *
 * ⚠ CENTRED ON THE BAR, not on the slot — the menus are wider than nothing on the
 * right, so centring in the slot would sit the row visibly right of the middle.
 * Clamped into the slot, so when the middle is taken the row slides aside rather
 * than covering what is there.
 */
export function placeRail(geo: RailSlotGeometry, buttons: number, btn: number, more: number = btn): {
  shown: number;
  shift: number;
} {
  const fits = (n: number, withMore: boolean) => n * btn + (withMore ? more : 0) <= geo.slotWidth;
  let shown = buttons;
  if (!fits(buttons, false)) {
    shown = Math.max(0, Math.floor((geo.slotWidth - more) / btn));
    while (shown > 0 && !fits(shown, true)) shown--;
  }
  const width = shown * btn + (shown < buttons ? more : 0);
  const ideal = (geo.bar - width) / 2 - geo.slotLeft;
  const shift = Math.max(0, Math.min(ideal, geo.slotWidth - width));
  return { shown, shift: Math.round(shift) };
}
