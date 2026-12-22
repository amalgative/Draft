import { worldToScreen, type CameraState } from "../viewport/camera";
import { isWorldUcs, ucsFrame, type Ucs } from "../scene/ucs";
import { isEdgeOn } from "../geometry/plane";

/**
 * The UCS icon (spec.md §16.3).
 *
 * §16.3 states the requirement as a prohibition, and it is the whole reason this
 * exists: *"a drafter must never have to TEST which frame they are typing
 * into"*. Typing `10,20` under a rotated frame puts the point somewhere other
 * than a world reading of it, and the only defence against doing that by mistake
 * is something on screen that says so before the point is committed.
 *
 * Two states, and the difference between them is information rather than
 * decoration:
 *
 * - **At the origin**, when the origin is on screen: the icon IS the origin, so
 *   its position answers "where is 0,0 for what I am about to type".
 * - **In the corner, with its origin cross dropped**, when it is not. Other CAD
 *   programs use the same convention; the missing cross is what says "this is a
 *   direction indicator, not a position".
 *
 * It is deliberately drawn in the ACCENT colour whenever the frame is not the
 * world, and in a muted one when it is. §16.3: "visually distinct when the UCS
 * is not the WCS."
 *
 * **A third state arrived with the tilted plane** (§16.1): when the construction
 * plane is near EDGE-ON, the icon is drawn BROKEN — dashed arms and no heads —
 * because point picks in that plane are refused (§16.3). The conventional broken
 * pencil is the same idea; what is added here is that the arms still point where the
 * axes point, so the icon says which way the plane has gone as well as that it
 * has gone too far.
 *
 * **The arms follow the PROJECTED axes**, not a single rotation. A tilted
 * frame's X and Y are generally not perpendicular on screen and are
 * foreshortened by different amounts; drawing them a quarter turn apart would
 * make the icon say the plane is flat. Their LENGTHS stay screen-constant, which
 * is the one thing that is decoration: the icon is chrome and must not shrink to
 * nothing as the plane tips.
 */
export interface UcsIconColors {
  /** Used while the frame is the world — present, quiet, not shouting. */
  idle: string;
  /** Used the moment the frame is anything else. */
  active: string;
  /** Behind the labels, so they stay readable over geometry. */
  background: string;
  /** Optional per-axis arrow color overrides (world UCS only). */
  axisX?: string;
  axisY?: string;
}

/** Arm length in CSS pixels. Screen-space, like a grip: it is chrome, not geometry. */
const ARM = 34;
/** How far in from the pane's corner the detached icon sits. */
const INSET = 46;

export function drawUcsIcon(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  ucs: Ucs,
  w: number,
  h: number,
  colors: UcsIconColors,
): void {
  const origin = worldToScreen(cam, ucs.origin.x, ucs.origin.y);
  // A margin, not a strict test: an icon whose arms would run off the edge is
  // as unreadable as one entirely off it.
  const onScreen =
    origin.x >= ARM && origin.x <= w - ARM && origin.y >= ARM && origin.y <= h - ARM;
  const at = onScreen ? origin : { x: INSET, y: h - INSET };
  const isWorld = isWorldUcs(ucs);
  const color = isWorld ? colors.idle : colors.active;
  const colorX = isWorld && colors.axisX ? colors.axisX : color;
  const colorY = isWorld && colors.axisY ? colors.axisY : color;
  const broken = isEdgeOn(ucs.normal);

  // The frame's axes as the pane sees them: drop the world Z, since the pane is
  // a top view (§16.1), then rescale to the icon's fixed arm length. An axis
  // pointing straight at the viewer has no plan direction at all, which is
  // exactly the edge-on case the broken state is for — it falls back to the
  // world axis rather than dividing by zero.
  const f = ucsFrame(ucs);
  const armOf = (v: { x: number; y: number }, fallback: { x: number; y: number }) => {
    const len = Math.hypot(v.x, v.y);
    // Screen Y grows downward, so a +Y world direction is -Y on the canvas.
    return len < 1e-9
      ? { x: fallback.x * ARM, y: -fallback.y * ARM }
      : { x: (v.x / len) * ARM, y: (-v.y / len) * ARM };
  };
  const ax = armOf(f.x, { x: 1, y: 0 });
  const ay = armOf(f.y, { x: 0, y: 1 });

  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  if (broken) ctx.setLineDash([4, 4]);

  ctx.strokeStyle = colorX;
  ctx.fillStyle = colorX;
  arrow(ctx, ax.x, ax.y, broken);
  ctx.strokeStyle = colorY;
  ctx.fillStyle = colorY;
  arrow(ctx, ay.x, ay.y, broken);

  // The ORIGIN CROSS — the box at the corner of the two arms — is what says the
  // icon is standing at 0,0. Dropped when it is not, which is the whole of the
  // difference between the two states.
  if (onScreen && !broken) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.rect(0, -7, 7, 7);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  label(ctx, "X", ax.x * 1.15, ax.y * 1.15, colorX, colors.background);
  label(ctx, "Y", ay.x * 1.15, ay.y * 1.15, colorY, colors.background);
  ctx.restore();
}

/**
 * The PAPER SPACE icon (spec.md §9, §16.3) — a right triangle at the sheet's own
 * origin.
 *
 * ⚠⚠ **Paper space had the MODEL's icon drawn on it, at a MODEL coordinate.** It
 * floated in the grey off the edge of the paper, asserting an origin that is not
 * the sheet's. Suppressing it was the first fix and only half of one: §16.3's
 * requirement is a prohibition — *"a drafter must never have to TEST which frame
 * they are typing into"* — and on a sheet the frame is the PAPER's, in paper
 * units, with its own 0,0. Showing nothing answers the question no better than
 * showing the wrong thing; it just stops lying about it.
 *
 * **A right TRIANGLE rather than the model icon's square origin cross**, which is
 * the conventional distinction and the reason it works: the two icons must be
 * separable at a glance, from across a desk, without reading the labels. A
 * drafter who cannot tell paper from model at a glance types a paper coordinate
 * into a model prompt, which is exactly what §16.3 exists to prevent.
 *
 * ⚠ **No rotation and no broken state.** Paper space is always the plan frame at
 * 1:1 (§9), so there is no UCS to diverge from and no plane to tip edge-on. The
 * two states the model icon carries would both be unreachable here, and a
 * parameter that can only take one value is a parameter that misleads its reader.
 *
 * ⚠⚠ **ONE colour, and it is CHROME's rather than paper's — which took two goes
 * at looking to get right.**
 *
 * The first version took paper ink, reasoning that the sheet origin is the page's
 * own corner so the icon is drawn on white. Driving showed it invisible: at the
 * common zoom the origin sits inside the pane's edge margin, so the icon detaches
 * to the corner over the dark CANVAS, and black there is the same invisibility
 * §7.1's `ByBackground` exists to fix — inverted, and introduced by the fix for
 * it. The second version chose ink by which state it was in.
 *
 * **Looking again showed that was solving the wrong problem. The paper origin IS
 * a corner, so an icon standing on it always STRADDLES the page edge** — the X
 * arm runs along the bottom edge and the Y arm up the left, each half on white
 * and half on the canvas. **There is no background to match, because the icon is
 * on two of them.**
 *
 * So it is drawn in the ACCENT colour, which carries on both and is what the icon
 * IS: screen-space chrome like a grip, never plotted, belonging to the
 * application rather than to the page. That also collapses the two-state ink back
 * to one, which is the tell that it is now the right rule — **the split existed
 * to paper over a premise that was wrong.**
 */
export function drawPaperSpaceIcon(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  w: number,
  h: number,
  colors: { ink: string; background: string },
): void {
  // The sheet's own origin: paper 0,0, which is the page's bottom-left corner.
  const origin = worldToScreen(cam, 0, 0);
  const onScreen =
    origin.x >= ARM && origin.x <= w - ARM && origin.y >= ARM && origin.y <= h - ARM;
  const at = onScreen ? origin : { x: INSET, y: h - INSET };
  const ink = colors.ink;

  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";

  // Axes are the paper's, and the paper does not turn. Screen Y grows downward.
  arrow(ctx, ARM, 0);
  arrow(ctx, 0, -ARM);

  /**
   * The triangle — the mark that says PAPER.
   *
   * Its right angle is at the origin and its hypotenuse cuts the two arms, so it
   * reads as one figure with them rather than as a shape parked nearby. Drawn
   * SHORTER than the arms for that reason: a triangle reaching the arrowheads
   * would swallow them and the icon would stop saying which way X runs.
   */
  const leg = ARM * 0.55;
  ctx.beginPath();
  ctx.moveTo(leg, 0);
  ctx.lineTo(0, 0);
  ctx.lineTo(0, -leg);
  ctx.lineTo(leg, 0);
  ctx.closePath();
  ctx.stroke();

  label(ctx, "X", ARM * 1.15, 0, ink, colors.background);
  label(ctx, "Y", 0, -ARM * 1.15, ink, colors.background);
  ctx.restore();
}

/** One arm: a line from the origin with a filled head, unless it is broken. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, broken = false): void {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(x, y);
  ctx.stroke();
  // A broken icon keeps its arms and loses its heads: an arrowhead says "points
  // this way, and you can work along it", and in this plane you cannot.
  if (broken) return;

  const len = Math.hypot(x, y);
  const ux = x / len;
  const uy = y / len;
  // Perpendicular, for the two base corners of the head.
  const px = -uy;
  const py = ux;
  const head = 8;
  const half = 3.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - ux * head + px * half, y - uy * head + py * half);
  ctx.lineTo(x - ux * head - px * half, y - uy * head - py * half);
  ctx.closePath();
  ctx.fill();
}

/**
 * An axis label, drawn UPRIGHT.
 *
 * Upright because a rotated "X" is a letter the eye has to work at, and the arm
 * it sits on already carries the direction. It needs no un-rotation now that the
 * arms are drawn as explicit screen vectors rather than through a canvas
 * rotation — which is a small dividend of having to handle a tilt.
 */
function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  background: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // A halo rather than a filled box: a rectangle would punch a hole in whatever
  // geometry is behind it, and the icon is chrome sitting over a drawing.
  ctx.lineWidth = 3;
  ctx.strokeStyle = background;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
