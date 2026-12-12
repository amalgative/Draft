/**
 * Visual styles (spec.md §16.7).
 *
 * §16.7's table encoded as DATA rather than as branches in the renderer. "Hidden
 * draws edges and occluding faces" is a claim with an answer, and it should be
 * checkable without a WebGL context — the same reasoning that keeps the preset
 * views in `views.ts` as spherical angles rather than as camera code.
 *
 * It also means the renderer cannot quietly disagree with the spec about what a
 * style is: there is one table, and the pane reads it.
 */

import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

export type VisualStyle = "wireframe" | "hidden" | "shaded" | "shadedEdges" | "xray";

/** In §16.7's order, which is least to most rendered. */
export const VISUAL_STYLES: readonly VisualStyle[] = [
  "wireframe",
  "hidden",
  "shaded",
  "shadedEdges",
  "xray",
];

/**
 * The CANONICAL style names — identity, not display.
 *
 * ⚠⚠ `parseVisualStyle` matches these strings lower-cased with whitespace
 * stripped, so they are part of what a drafter may TYPE and stay canonical in
 * every language. **For anything a drafter READS, call `visualStyleLabel()`.**
 * Same split, and the same reason, as `PRESET_LABELS` in `views.ts`.
 */
export const VISUAL_STYLE_LABELS: Record<VisualStyle, string> = {
  wireframe: "Wireframe",
  hidden: "Hidden",
  shaded: "Shaded",
  shadedEdges: "Shaded with Edges",
  xray: "X-Ray",
};

/** What a drafter READS for a visual style, in the active language. */
export function visualStyleLabel(s: VisualStyle): string {
  return t(`visualStyle.name.${s}` as StringKey);
}

/** How a style treats faces. */
export type FaceMode =
  | "none"
  /**
   * Painted in the BACKGROUND colour. They shade nothing and are never seen —
   * they exist only to write depth, so edges behind them fail the depth test.
   * That is hidden-line removal, and it is why Hidden needs faces at all.
   */
  | "occlude"
  /** Lit by §16.7's one fixed setup, coloured by the entity (§7.1). */
  | "shade";

export interface StyleTraits {
  /**
   * Draw the edges of things that also have faces.
   *
   * Geometry with NO faces — a line, an arc, a circle — draws in every style.
   * Suppressing it would make a drawing's linework vanish the moment shading was
   * turned on, which is not what any of §16.7's rows say.
   */
  edges: boolean;
  faces: FaceMode;
  /** X-Ray only: faces let interior geometry through while the form still reads. */
  translucent: boolean;
}

export const VISUAL_STYLE_TRAITS: Record<VisualStyle, StyleTraits> = {
  wireframe: { edges: true, faces: "none", translucent: false },
  hidden: { edges: true, faces: "occlude", translucent: false },
  shaded: { edges: false, faces: "shade", translucent: false },
  shadedEdges: { edges: true, faces: "shade", translucent: false },
  xray: { edges: true, faces: "shade", translucent: true },
};

/** The drafting default, and what the 2D pane shows (spec.md §16.7). */
export const DEFAULT_VISUAL_STYLE: VisualStyle = "wireframe";

/**
 * Resolve typed text to a style. Null if unknown.
 *
 * Accepts the key, the label, and the label without spaces, so `shadedEdges`,
 * `Shaded with Edges` and `shadedwithedges` all land in the same place.
 */
export function parseVisualStyle(input: string): VisualStyle | null {
  const q = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!q) return null;
  return (
    VISUAL_STYLES.find(
      (s) =>
        s.toLowerCase() === q ||
        VISUAL_STYLE_LABELS[s].toLowerCase().replace(/\s+/g, "") === q,
    ) ?? null
  );
}
