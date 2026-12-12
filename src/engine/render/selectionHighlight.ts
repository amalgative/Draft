import { contrastColor, contrastRatio } from "../../theme/themes";

/**
 * THE selection highlight — how a selected object is drawn, whichever way it
 * came to be selected (spec.md §6.1, §6.11).
 *
 * ⛔⛔ **There were two looks, and the drafter asked for one.** A noun-verb
 * selection (picked with no command running) was drawn in the selection colour;
 * the same objects picked at a command's "Select objects" prompt were drawn in a
 * GREY (`--border-strong`, the §6.1 ruling of 2026-09-29), meant to say "the
 * command has these" rather than "the next command will take these". Reported
 * 2026-10-30: *"when I select an item for, say, the MOVE command, can you make
 * it more apparent that it is selected? Currently it is just slightly gray."*
 * Measured: that grey stands 3.3:1 off the dark canvas, where the dark theme's
 * selection colour stands 6.6:1.
 *
 * ⚠ So the highlight is now a function of the COLOURS alone. Whether a command
 * is running is not an input — the old branch on it is gone, along with the
 * `pending` colour it read, so the two cannot be made to differ again by a
 * one-line edit to one of them. A command still hides the GRIPS (§6.11); the
 * highlight is the same.
 *
 * ## The surface, and the halo
 *
 * A highlight has to read on whatever it is drawn over, and the drawing has two
 * surfaces: the canvas (`--canvas-bg`, dark in every theme) and a sheet's paper
 * (white). Measured with WCAG 2.1's ratio, against 1.4.11's 3:1 for a graphical
 * object:
 *
 * | selection colour | on the canvas | on the paper |
 * |---|---|---|
 * | dark/OLED `#00a2ff` | 6.57 | **2.76** |
 * | light `#0868c9` | 3.31 | 5.48 |
 *
 * ⚠ The dark theme's blue on a white sheet is UNDER 3:1. Where the colour
 * cannot clear 3:1 on its surface, it is drawn over a HALO — a stroke two pixels
 * wider in the surface's own best-contrast ink (`contrastColor`, the text
 * rule) — so the highlight is a blue line with a dark edge either side on paper,
 * and exactly the blue line it always was where the blue reads on its own.
 */
export interface HighlightPass {
  color: string;
  width: number;
}

/** The highlight stroke's width in pixels — the one a selected line has always had. */
export const HIGHLIGHT_PX = 2;

/** WCAG 2.1 SC 1.4.11's minimum for a graphical object. */
export const MIN_HIGHLIGHT_CONTRAST = 3;

const HEX6 = /^#[0-9a-f]{6}$/i;

/**
 * The strokes a highlight is drawn with, underneath first.
 *
 * ⚠ A colour this cannot read (a CSS keyword, an `rgb()` a custom theme
 * supplied) gets no halo rather than a guessed one: the ratio of an unparsed
 * colour is not a measurement.
 */
export function selectionHighlightPasses(selection: string, surface: string | undefined): HighlightPass[] {
  const core = { color: selection, width: HIGHLIGHT_PX };
  if (!surface || !HEX6.test(selection) || !HEX6.test(surface)) return [core];
  if (contrastRatio(selection, surface) >= MIN_HIGHLIGHT_CONTRAST) return [core];
  return [{ color: contrastColor(surface), width: HIGHLIGHT_PX + 2 }, core];
}
