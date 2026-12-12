import type { DimensionEntityFields } from "../scene/dimension";
import { applyTextOverride } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import { emptyGeometry, type DimGeometry } from "./types";
import { dist } from "../geometry/vec";

/**
 * §8.11's LEADER — a note with a line and an arrowhead pointing at something.
 *
 * The one dimension type that measures NOTHING. `origin1` is what it points at,
 * `origin2` is the bend, and the text is `textOverride` — always, because there
 * is no measurement for it to override.
 *
 * Everything it draws is `DimGeometry`'s existing vocabulary: two straight
 * segments, one arrowhead and one string. That is the whole argument for a
 * leader being a KIND of dimension rather than an entity of its own.
 */
export function leaderGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  _formatted: string,
): DimGeometry | null {
  const arrow = d.origin1;
  const bend = d.origin2;
  // A zero-length leader has no direction, so there is no arrow to angle and no
  // side for the landing to run to. Null rather than a degenerate shape, which
  // is what every other builder does with an input it cannot draw.
  if (dist(arrow, bend) < 1e-9) return null;

  // The landing runs in the direction the leader was already TRAVELLING, and the
  // text is aligned away from it (§8.11). A landing that always pointed one way
  // would put the note back across the leader half the time.
  const sign = bend.x >= arrow.x ? 1 : -1;
  const landingEnd = { x: bend.x + sign * style.leaderLanding, y: bend.y };

  const geometry = emptyGeometry();
  geometry.dimLine.push([arrow, bend], [bend, landingEnd]);
  if (style.arrow !== "none") {
    geometry.arrows.push({
      at: arrow,
      // Pointing FROM the bend TO the arrow — the tip direction, which is the
      // one thing about a leader a reader checks without thinking.
      angle: Math.atan2(arrow.y - bend.y, arrow.x - bend.x),
      kind: style.arrow,
      size: style.arrowSize,
    });
  }

  return {
    ...geometry,
    // Nothing measured. Kept at zero rather than left undefined because every
    // consumer of `DimGeometry` reads it, and §8.4's recompute stores it back on
    // the entity.
    measurement: 0,
    text: {
      // Just beyond the landing, so the note clears the line that leads to it.
      at: { x: landingEnd.x + sign * style.textGap, y: landingEnd.y },
      // The text IS the override — `applyTextOverride` with an empty
      // measurement, so `<>` in a note substitutes nothing rather than the word
      // "undefined", and an absent note is an empty string rather than a
      // measurement nobody asked for.
      content: applyTextOverride(d.textOverride, ""),
      height: style.textHeight,
      // HORIZONTAL, always. A leader's note is read as prose, not as a
      // measurement aligned to what it measures — there is nothing to align to.
      rotation: 0,
      hAlign: sign > 0 ? "left" : "right",
      // Sitting ON the landing rather than centred across it, which is where
      // §8.3's `above` placement puts a dimension's text for the same reason.
      vAlign: "bottom",
    },
    textOutside: false,
    arrowsOutside: false,
  };
}
