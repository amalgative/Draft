import { worldToScreen, type CameraState } from "../viewport/camera";
import type { TextEntity } from "./entity";
import { cssFont, LINE_SPACING, type TextStyle } from "./textStyle";

/**
 * Where the in-place text editor goes (spec.md §8.2, §14 gap 11).
 *
 * **Why this is a module and not a few lines in the component.** "In-place"
 * is the whole feature: an editor that sits a few pixels off the glyphs, or
 * whose font is a size out, is a worse experience than the command line it
 * replaces — the drafter sees the text jump when they commit. The placement has
 * to follow the SAME rules `textRenderer.drawText` draws by, and the only way to
 * keep two places in step is to be able to test one of them without a canvas.
 *
 * The output is CSS pixels in the interaction layer's coordinate space, ready
 * for `position: absolute` plus a `transform`. It deliberately stops there: how
 * the caret behaves, what a textarea does with a click, and when it commits are
 * the browser's job and the component's, not this module's.
 */

/** A textarea's placement, in CSS pixels relative to the canvas host. */
export interface EditorPlacement {
  /** Top-left of the box, before rotation. */
  left: number;
  top: number;
  width: number;
  height: number;
  /**
   * CSS rotation in DEGREES, about the transform origin below.
   *
   * Negative of the world rotation, because screen Y is flipped — the same
   * correction `drawText` makes, and for the same reason.
   */
  rotation: number;
  /** The point the rotation turns about, as a CSS `transform-origin` pair. */
  originX: number;
  originY: number;
  fontPx: number;
  lineHeightPx: number;
  font: string;
  textAlign: "left" | "center" | "right";
}

/**
 * How much room to leave beyond the text itself, as a fraction of one line.
 *
 * An editor exactly the size of its content has nowhere to put a caret at the
 * end of the last line, and no room to type the character that would make the
 * box grow. A quarter of a line on each side is enough to see the caret and
 * small enough that the box still reads as "this text".
 */
const PAD = 0.25;

/**
 * A conservative width for the box when the text does not set a wrap width.
 *
 * Single-line text has no authored width at all, so the editor has to guess one
 * — and it must guess GENEROUSLY: a box narrower than the content would wrap
 * lines the entity does not wrap, which is the editor showing something the
 * drawing does not contain. Measured from the longest line, with room for a few
 * more characters, and floored so an empty new text is still clickable.
 */
function unwrappedWidth(content: string, fontPx: number, widthFactor: number): number {
  const longest = content.split("\n").reduce((n, l) => Math.max(n, l.length), 0);
  // 0.62 em per character is the same estimate `estimateTextWidth` uses; the
  // editor does not need better, because a textarea never has to agree with the
  // canvas about where a word ends — only about where the BLOCK sits.
  return Math.max((longest + 4) * fontPx * 0.62 * widthFactor, fontPx * 6);
}

/**
 * The block's height, in lines, before padding.
 *
 * Counts EXPLICIT breaks only. Wrapped lines are not counted, because counting
 * them needs a canvas to measure against and the editor grows to fit its content
 * anyway once the browser lays it out — guessing here would make the box jump on
 * open.
 */
const lineCount = (content: string): number => content.split("\n").length;

/**
 * Place the editor over `e`.
 *
 * The anchor is the entity's insertion point, and everything else is measured
 * from it exactly as `drawText` measures: the horizontal alignment decides which
 * edge of the box the anchor sits on, and the vertical alignment decides where
 * the FIRST BASELINE falls relative to it. Getting the vertical wrong is the
 * visible failure — text with `vAlign: "middle"` whose editor is placed as if it
 * were `"baseline"` sits half a block too low, which on a title block is the
 * difference between editing the label and editing the row below it.
 */
export function editorPlacement(
  e: TextEntity,
  style: TextStyle,
  cam: CameraState,
): EditorPlacement {
  const fontPx = e.height * cam.scale;
  const lineHeightPx = fontPx * LINE_SPACING;
  const lines = lineCount(e.content);
  const blockHeight = lines * lineHeightPx;

  const anchor = worldToScreen(cam, e.at.x, e.at.y);
  const width =
    e.wrapWidth === undefined
      ? unwrappedWidth(e.content, fontPx, style.widthFactor)
      : e.wrapWidth * cam.scale;
  const padX = fontPx * PAD;
  const padY = fontPx * PAD;
  const height = blockHeight + padY * 2;

  // Horizontal: the anchor is the alignment edge of the text, so the box's own
  // left edge steps back by none, half or all of it.
  const left =
    anchor.x - padX - (e.hAlign === "center" ? width / 2 : e.hAlign === "right" ? width : 0);

  // Vertical: `drawText` puts the first line's BASELINE at these offsets from
  // the anchor. The box top is one ascent above that baseline — approximated by
  // the font size, which is what `fillText` with an alphabetic baseline leaves
  // above itself for a typical face.
  let firstBaseline: number;
  switch (e.vAlign) {
    case "top":
      firstBaseline = fontPx;
      break;
    case "middle":
      // The average of the two cases either side — see `drawText`, which this
      // has to agree with exactly.
      firstBaseline = (fontPx + (-blockHeight + lineHeightPx)) / 2;
      break;
    case "bottom":
      firstBaseline = -blockHeight + lineHeightPx;
      break;
    default:
      firstBaseline = 0;
  }
  const top = anchor.y + firstBaseline - fontPx - padY;

  return {
    left,
    top,
    width: width + padX * 2,
    height,
    // Degrees, negated: a CCW world rotation is CW on screen.
    rotation: (-e.rotation * 180) / Math.PI,
    // Turn about the ANCHOR, not the box centre — that is the point the text is
    // pinned to, so a rotated editor pivots exactly where the glyphs do.
    originX: anchor.x - left,
    originY: anchor.y - top,
    fontPx,
    lineHeightPx,
    font: cssFont(style, fontPx),
    textAlign: e.hAlign === "center" ? "center" : e.hAlign === "right" ? "right" : "left",
  };
}

/**
 * Is the text big enough on screen to edit in place?
 *
 * `drawText` hides text under two pixels because the glyphs are mush. An editor
 * over text that small would be a box the drafter cannot read what they are
 * typing in — so the command falls back to the command line instead, which is
 * the one surface that works at any zoom.
 *
 * The threshold is higher than the renderer's: text can be legible enough to
 * recognise and still far too small to edit.
 */
export const EDITABLE_MIN_PX = 8;

export const isEditableInPlace = (e: TextEntity, cam: CameraState): boolean =>
  e.height * cam.scale >= EDITABLE_MIN_PX;
