export type TooltipPlacement = "left" | "right" | "top" | "bottom";
export type TooltipAlign = "start" | "center" | "end";

export interface TooltipBox {
  x: number;
  y: number;
  placement: TooltipPlacement;
  align: TooltipAlign;
}

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * The rect to place a hint from when the control's SURFACE asked for a side:
 * the control's own extent along that side, pushed out to the surface's edge.
 *
 * ⚠⚠ **Placing off the CONTROL's edge covers its neighbours in a wide surface.**
 * A button in the first of three columns of a left-docked ribbon, hinting to its
 * right, would hang the hint over the two buttons beside it; one in the top row
 * of a two-row top ribbon, hinting below, over the row under it. Off the
 * SURFACE's edge the hint lands on the drawing, level with the control it names.
 */
export function clearOf(control: Rect, surface: Rect, side: TooltipPlacement): Rect {
  return side === "left" || side === "right"
    ? { left: surface.left, right: surface.right, top: control.top, bottom: control.bottom }
    : { left: control.left, right: control.right, top: surface.top, bottom: surface.bottom };
}

/** Gap between the control and its tooltip, in px. */
const GAP = 6;
/** How near an edge a control must be before the tooltip points inward. */
const EDGE = 140;
/** How near the top before a tooltip goes BELOW instead of above. */
const TOP_EDGE = 80;
/** How near a side before a top/bottom tooltip anchors to an edge, not the middle. */
const SIDE_ALIGN = 120;

/**
 * Where a tooltip goes for a control at `r`, in viewport coordinates.
 *
 * ⚠ **Extracted so there is ONE placement rule.** It was inside the `Tooltip`
 * wrapper component, which is used by exactly one control — and the document-level
 * tooltip layer needs the same answer. Two copies of "which way does it point off
 * a docked rail" is two chances for the status bar's leftmost button to hang its
 * tooltip off the side of the window.
 *
 * The rules, in order: an explicit side wins; otherwise point INWARD from whichever
 * edge is nearest, because a rail is docked against one and a tooltip pointing out
 * of the window shows nothing.
 */
export function placeTooltip(
  r: Rect,
  viewport: { width: number; height: number },
  placement?: TooltipPlacement,
): TooltipBox {
  const midX = (r.left + r.right) / 2;
  const midY = (r.top + r.bottom) / 2;

  /**
   * For a top/bottom tooltip, anchor to the control's near EDGE when centring
   * would push it off screen — the far-left status-bar buttons.
   */
  const horiz = (): { x: number; align: TooltipAlign } => {
    if (midX < SIDE_ALIGN) return { x: r.left, align: "start" };
    if (viewport.width - midX < SIDE_ALIGN) return { x: r.right, align: "end" };
    return { x: midX, align: "center" };
  };
  const vert = (p: "top" | "bottom"): TooltipBox => {
    const h = horiz();
    return { x: h.x, y: p === "top" ? r.top - GAP : r.bottom + GAP, placement: p, align: h.align };
  };

  if (placement === "top") return vert("top");
  if (placement === "bottom") return vert("bottom");
  if (placement === "left") {
    return { x: r.left - GAP, y: midY, placement: "left", align: "center" };
  }
  if (placement === "right") {
    return { x: r.right + GAP, y: midY, placement: "right", align: "center" };
  }
  /**
   * ⚠ **The TOP edge is tested BEFORE the sides, and the order is the decision.**
   *
   * The rule was written when the only consumer was a docked RAIL, where pointing
   * inward off the near side is right. Applied to the whole application it put the
   * ribbon's leftmost buttons' hints on TOP OF their neighbours — a ribbon button
   * is near the left edge and near the top, and both tests match. Anything in a
   * horizontal strip along the top of the window wants its hint BELOW it; only a
   * control far enough down to be in a vertical rail wants one beside it. Found by
   * hovering the Polyline button.
   */
  if (r.top < TOP_EDGE) return vert("bottom");
  if (viewport.width - r.right < EDGE) {
    return { x: r.left - GAP, y: midY, placement: "left", align: "center" };
  }
  if (r.left < EDGE) {
    return { x: r.right + GAP, y: midY, placement: "right", align: "center" };
  }
  return vert("top");
}
