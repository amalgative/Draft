/**
 * §6.2's roof trim — *"fascias, soffits and gutters are hosted on roof edges and follow them."*
 *
 * **NEW in Build, 2026-07-31**, and it arrives with a **§1.1 category** (`roofTrim`) the user
 * decided on the same day. `category.ts` carries why: `genericModel` was the alternative and it
 * is what §1.1's own warning describes — a schedule that cannot tell a fascia from anything else
 * makes a fascia schedule and a takeoff by material both impossible.
 *
 * ⚠ **ONE category, three TYPES.** Which trim it is is a type, the way *"1200×2100 flush door"*
 * is a type of `door`. Three categories would have invited a fourth the first time somebody
 * wanted a barge board.
 *
 * ## What each one is, and why the sections differ
 *
 * These are not three names for the same board. Each hangs somewhere different and a section
 * through a real eave shows all three at once:
 *
 * | | where it sits | section |
 * |---|---|---|
 * | **fascia** | on edge, closing the ends of the rafters | upright board, `depth` tall |
 * | **soffit** | flat, from the fascia back to the wall | horizontal panel, `depth` wide |
 * | **gutter** | outboard of the fascia, on top of it | open channel |
 *
 * ⚠ **A gutter is an OPEN channel, not a solid** — it is the one whose section has to enclose a
 * void, because a gutter drawn solid holds no water and takes off as several times its real
 * weight in metal.
 */

import type { Point } from "../../../engine/viewport/camera";

/** §6.2's three, as types within the one category. */
export const TRIM_KINDS = ["fascia", "soffit", "gutter"] as const;

export type TrimKind = (typeof TRIM_KINDS)[number];

export const TRIM_LABELS: Readonly<Record<TrimKind, string>> = {
  fascia: "Fascia",
  soffit: "Soffit",
  gutter: "Gutter",
};

/** How far the board reaches — down for a fascia, back for a soffit, across for a gutter. */
export const DEPTH_PARAMETER = "depth";
/** Board thickness, or the metal's gauge for a gutter. */
export const TRIM_THICKNESS_PARAMETER = "trimThickness";
/** Which of §6.2's three this is. Type-level — it is what the type IS. */
export const TRIM_KIND_PARAMETER = "trimKind";
/** Which roof edge it hangs on. Instance-level — a fact about this length of board. */
export const TRIM_EDGE_PARAMETER = "roofEdge";

export const DEFAULT_TRIM_DEPTH = 200;
export const DEFAULT_TRIM_THICKNESS = 25;

/**
 * The trim's section, in the plane perpendicular to the roof edge it follows.
 *
 * **x runs OUTWARD from the eave, y runs UP.** The origin is the eave line itself, so every
 * kind is positioned by the same rule and only the shape differs.
 *
 * ⚠ **Returns an empty section rather than a degenerate one** when the numbers cannot make a
 * shape. A zero-area solid in the model is a board that draws nothing, weighs nothing and still
 * appears in a schedule as a line item.
 */
export function trimSection(kind: TrimKind, depth: number, thickness: number): Point[] {
  if (!(depth > 0) || !(thickness > 0)) return [];
  switch (kind) {
    case "fascia":
      // An upright board hanging from the eave: `thickness` across, `depth` down.
      return [
        { x: 0, y: 0 },
        { x: thickness, y: 0 },
        { x: thickness, y: -depth },
        { x: 0, y: -depth },
      ];
    case "soffit":
      // A flat panel running INWARD from the eave — negative x, because x is outward.
      return [
        { x: 0, y: -depth },
        { x: 0, y: -depth - thickness },
        { x: -depth, y: -depth - thickness },
        { x: -depth, y: -depth },
      ];
    case "gutter": {
      // ⚠ An OPEN channel: up the back, along the sole, up the front, and back down inside.
      // Drawn as one loop rather than a subtraction, because §4.3's discipline applies here
      // too — a boolean would be a second solver whose result the section could disagree with.
      const w = depth;
      const h = depth * 0.75;
      const t = thickness;
      return [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: -h },
        { x: 0, y: -h },
        { x: 0, y: -h + t },
        { x: w - t, y: -h + t },
        { x: w - t, y: -t },
        { x: 0, y: -t },
      ];
    }
  }
}

/** Read the trim kind off a type's values, defaulting to the commonest. */
export function readTrimKind(value: unknown): TrimKind {
  return typeof value === "string" && (TRIM_KINDS as readonly string[]).includes(value)
    ? (value as TrimKind)
    : "fascia";
}
