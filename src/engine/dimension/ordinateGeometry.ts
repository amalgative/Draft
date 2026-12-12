import { type Point } from "../geometry/vec";
import { applyTextOverride, type DimensionEntityFields } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import { emptyGeometry, type DimGeometry } from "./types";

/**
 * Ordinate dimensions (spec.md §8.9).
 *
 * The one dimension type with no dimension line, no second extension line and no
 * arrowhead: a leader from the feature point to a piece of text reading one
 * coordinate, measured from a DATUM.
 *
 * **`origin2` is the datum**, which is what lets this reuse the entity §8.5
 * already has instead of needing a field of its own. It is the UCS origin
 * captured when the dimension was made, and it is STORED rather than re-read —
 * §16.3 says changing frames "changes only what a typed coordinate means, never
 * where anything is stored", so a dimension that re-read the current UCS would
 * report a different number every time the drafter moved the frame. That is a
 * dimension lying about a drawing nobody edited, and it is also what makes two
 * datums in one drawing expressible at all.
 *
 * **`axis` names the DELTA measured**, which is the same meaning it carries for a
 * linear dimension (§8.5) rather than a second one: `horizontal` is the X
 * ordinate and `vertical` the Y. The LEADER then runs across that axis, so an X
 * ordinate's leader runs vertically — the two are perpendicular, and conflating
 * them is the easiest mistake here.
 */

/**
 * The ordinate: a signed coordinate, not a length.
 *
 * SIGNED, unlike every other dimension type, and §8.9 states why: a linear
 * measurement is a length and a negative length is meaningless, while an
 * ordinate is a coordinate and a feature west of the datum is at a negative X
 * however the drawing is read. `Math.abs` here would put every feature on the
 * far side of the datum in the wrong place with a plausible-looking number.
 */
export function measureOrdinate(d: DimensionEntityFields): number {
  return d.axis === "vertical" ? d.origin1.y - d.origin2.y : d.origin1.x - d.origin2.x;
}

/**
 * Which ordinate the leader is asking for (spec.md §8.9).
 *
 * The same gesture §8.5 reads for a linear dimension's axis, and the same
 * argument: the drafter's hand is already indicating it. A leader dragged away
 * in Y is asking for the X ordinate, because that is where a column of X labels
 * goes.
 */
export function ordinateAxis(feature: Point, leaderEnd: Point): "horizontal" | "vertical" {
  return Math.abs(leaderEnd.y - feature.y) >= Math.abs(leaderEnd.x - feature.x)
    ? "horizontal"
    : "vertical";
}

export function ordinateDimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const feature = d.origin1;
  const end = d.linePoint;
  const vertical = d.axis === "vertical";

  const measurement = measureOrdinate(d);
  const content = applyTextOverride(d.textOverride, `${style.prefix}${formatted}${style.suffix}`);
  const geometry = emptyGeometry();

  // ACROSS is the direction the leader travels — perpendicular to the measured
  // axis — and ALONG is the measured axis itself. An X ordinate (`horizontal`)
  // has a vertical leader, which is the perpendicular worth stating rather than
  // reading off the code.
  const across = (p: Point) => (vertical ? p.x : p.y);
  const along = (p: Point) => (vertical ? p.y : p.x);
  const make = (alongV: number, acrossV: number): Point =>
    vertical ? { x: acrossV, y: alongV } : { x: alongV, y: acrossV };

  const gap = style.textGap;
  // The leader's own direction, so a label placed below or left of its feature
  // jogs and terminates the right way round.
  const dir = across(end) >= across(feature) ? 1 : -1;

  // §8.9's JOG. When the text is square to the feature along the measured axis
  // there is nothing to jog — one straight leader. Otherwise the leader runs
  // across, turns along, and runs across again, which is what lets a column of
  // labels line up while each still points at its own feature.
  const offset = along(end) - along(feature);
  const square = Math.abs(offset) <= 1e-9;

  if (square) {
    geometry.dimLine.push([{ ...feature }, { ...end }]);
  } else {
    // The turn happens at the midpoint of the across-travel, so both legs of the
    // jog are the same length and the shape reads as a deliberate dogleg rather
    // than a leader that missed.
    const mid = (across(feature) + across(end)) / 2;
    const a = make(along(feature), mid);
    const b = make(along(end), mid);
    geometry.dimLine.push([{ ...feature }, a], [a, b], [b, { ...end }]);
  }

  // The text sits past the leader's end and reads ALONG the measured axis: flat
  // for an X ordinate, turned a quarter for a Y one. That is what puts a run of
  // labels the same way up as the axis they belong to, and it is the opposite of
  // the leader, which runs across.
  return {
    ...geometry,
    measurement,
    // ALWAYS outside: there is no measured span for text to be inside of, and
    // saying so keeps the bounds cache agreeing with what was drawn.
    textOutside: true,
    text: {
      at: vertical
        ? { x: end.x, y: end.y + dir * gap }
        : { x: end.x + dir * gap, y: end.y },
      content,
      height: style.textHeight,
      rotation: vertical ? Math.PI / 2 : 0,
      // Anchored at the end the leader arrives from, so the label grows AWAY
      // from the leader rather than back over it, whichever side it is on.
      hAlign: dir >= 0 ? "left" : "right",
      vAlign: "middle",
    },
  };
}
