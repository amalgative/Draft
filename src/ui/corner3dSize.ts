/**
 * How big §16.5's corner 3D panel is allowed to be.
 *
 * Pure, and separate from `Corner3D.tsx` for the reason `tooltipPlace.ts` is
 * separate from the tooltip: the component cannot be rendered in the suite, and
 * the arithmetic here is the part that can be wrong. A clamp tested only by
 * dragging is a clamp tested once.
 *
 * ⚠⚠ **THE MINIMUM DEPENDS ON THE VIEWCUBE, and that is not a refinement.**
 * `Corner3D.tsx` shipped at 360x300 with the reason recorded on the value: at
 * 320x240 "the ViewCube pushes the preset widget to y=120 and the bottom row of
 * presets fell off the pane". So the floor was never about the panel — it is
 * about what §16.5's cube pushes down in front of it. With the cube hidden (the
 * default since 2026-08-31) the preset widget starts at y=8 instead, and the
 * same contents fit in 112px less. One fixed minimum would either waste that
 * space for every default profile or clip the moment someone runs `VIEWCUBE`.
 */

/** The size the panel shipped at, and still the default. */
export const CORNER3D_DEFAULT = { width: 360, height: 300 } as const;

/**
 * The panel's own title bar — the `3D` label and its close button.
 *
 * ⚠ Outside `View3D`, so it eats into the height before the overlay sees any of
 * it. `Corner3D.tsx` imports this for the bar's own `height` rather than
 * repeating `20`, so the clamp and the thing it measures cannot disagree.
 */
export const CORNER3D_TITLE_PX = 20;

/** The panel's 1px border, top and bottom — it is inside the declared height. */
export const CORNER3D_BORDER_PX = 2;

/**
 * The preset widget's own size.
 *
 * ⚠⚠ **MEASURED in the running app with `getBoundingClientRect`, not derived.**
 * Ten buttons in a 2-column grid, plus 5px padding, 3px gaps and a border —
 * every one of those is a style that can change without anyone remembering this
 * file, so a number computed from them here would be a second copy of the
 * layout. Taken at 144.0 x 115.6 on 2026-08-31; the width rounds UP, because a
 * floor that rounds down is a floor that clips.
 *
 * ⚠ If the widget's contents change, re-measure rather than adjusting by eye.
 * The check that catches a stale value is in `corner3dSize.test.ts`: the shipped
 * default must clear the cube-shown floor, which it does today by 6px.
 */
export const PRESET_WIDGET_H_PX = 144;
export const PRESET_WIDGET_W_PX = 116;

/** Where the preset widget sits when nothing is above it (`View3D`'s inset). */
export const PRESET_TOP_PX = 8;

/**
 * Where the preset widget is pushed to when the ViewCube is shown.
 *
 * ⚠ The SAME number `View3D.tsx` gives the widget's `top`, exported from here so
 * the two cannot drift: a clamp that thinks the widget starts at 120 while the
 * pane puts it at 140 would let a drafter drag away the very row it exists to
 * protect. Measured, the cube is 104px tall at y=8, so 120 leaves an 8px gap
 * under it — the same inset used everywhere else in this overlay.
 */
export const CUBE_TOP_PX = 120;

/**
 * A floor on the WIDTH, and ⚠ **this one is a judgement rather than a
 * measurement** — which is worth saying, because every other constant here is a
 * measurement and a reader is entitled to assume the same of this one.
 *
 * The CLIPPING floor is about 132: the widget is 116 wide, anchored 8 from the
 * right, and wants the same inset on its left. But a 132px-wide 3D pane is a
 * postage stamp that happens not to clip — it satisfies the arithmetic and not
 * the drafter. 220 keeps a usable amount of model beside the view names, so the
 * binding constraint here is deliberately the judgement and not the geometry.
 */
export const MIN_WIDTH_PX = 220;

/** The smallest the panel may be, given whether §16.5's cube is showing. */
export function minCorner3dSize(showCube: boolean): { width: number; height: number } {
  const top = showCube ? CUBE_TOP_PX : PRESET_TOP_PX;
  return {
    width: MIN_WIDTH_PX,
    // The widget has to END inside the pane, so the floor is where it starts,
    // plus how tall it is, plus the same inset again underneath — and then the
    // chrome that is not the 3D canvas at all.
    height: CORNER3D_TITLE_PX + CORNER3D_BORDER_PX + top + PRESET_WIDGET_H_PX + PRESET_TOP_PX,
  };
}

/**
 * A size the panel can actually be drawn at.
 *
 * ⚠⚠ **Applied on READ, not only at the end of a drag.** Running `VIEWCUBE`
 * raises the floor underneath a panel nobody is touching, and a clamp that only
 * ran on `pointerup` would leave that panel too short with no gesture pending to
 * fix it. `Corner3D` calls this every render for exactly that case.
 *
 * ⚠ Non-finite input is REPLACED rather than clamped. `NaN` compares false
 * against both bounds, so `Math.max` would carry it straight through into a CSS
 * length and collapse the panel to nothing — and a settings file is editable by
 * hand, so this is reachable without a bug anywhere in Draft.
 */
export function clampCorner3dSize(
  width: number,
  height: number,
  showCube: boolean,
): { width: number; height: number } {
  const min = minCorner3dSize(showCube);
  const w = Number.isFinite(width) ? width : CORNER3D_DEFAULT.width;
  const h = Number.isFinite(height) ? height : CORNER3D_DEFAULT.height;
  return {
    width: Math.max(min.width, Math.round(w)),
    height: Math.max(min.height, Math.round(h)),
  };
}

/** How far the window sits from the pane's edges: 12 right, 44 above the 2D/3D toggle, and a margin on the open sides. */
export const CORNER3D_INSET = { right: 12, bottom: 44, top: 8, left: 8 } as const;

/** The smallest the overlays are drawn at before the window stops shrinking them. */
export const MIN_OVERLAY_SCALE = 0.35;

/**
 * ⛔⛔ **Fit the window INSIDE its pane — fix/122, the owner's ruling.** The
 * window hangs from the pane's bottom-right; in a pane shorter than it, its top
 * — the title strip with the menu, the close button and the resize corner — went
 * up under the tabs and the toolbars and could not be reached (driven at 1280×800
 * with the toolbar rows showing).
 *
 * `size` is what the drafter chose (clamped as stored); `pane` is the pane's
 * client size, or `null` while it is not known. The result never exceeds the
 * pane, and when that makes it smaller than its contents need, the ViewCube and
 * the preset buttons are drawn SMALLER (`scale`) rather than cut off.
 *
 * ⚠ **The stored size is never rewritten by this.** A cap is a view of the
 * moment: give the pane its room back and the window returns to what was chosen.
 */
export function fitCorner3d(
  size: { width: number; height: number },
  pane: { width: number; height: number } | null,
  showCube: boolean,
): { width: number; height: number; scale: number } {
  if (!pane || pane.width <= 0 || pane.height <= 0) return { ...size, scale: 1 };
  const chrome = CORNER3D_TITLE_PX + CORNER3D_BORDER_PX;
  const roomH = Math.floor(pane.height - CORNER3D_INSET.bottom - CORNER3D_INSET.top);
  const roomW = Math.floor(pane.width - CORNER3D_INSET.right - CORNER3D_INSET.left);
  // Never below a strip and a sliver of view: the title must stay a target.
  const height = Math.max(chrome + 24, Math.min(size.height, roomH));
  const width = Math.max(96, Math.min(size.width, roomW));
  const min = minCorner3dSize(showCube);
  const scaleH = (height - chrome) / (min.height - chrome);
  const scaleW = (width - CORNER3D_BORDER_PX) / (PRESET_WIDGET_W_PX + 2 * PRESET_TOP_PX);
  const scale = Math.max(MIN_OVERLAY_SCALE, Math.min(1, scaleH, scaleW));
  return { width, height, scale: Math.round(scale * 1000) / 1000 };
}
