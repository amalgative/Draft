import type { Point } from "../geometry/vec";
import type { Arc } from "../geometry/arc";
import { dimensionGeometry, measurementKind } from "../dimension/geometry";
import type { DimArrow, DimGeometry, DimText } from "../dimension/types";
import { resolveDimStyle, type DimStyle } from "../scene/dimStyle";
import type { DimensionEntityFields } from "../scene/dimension";
import { closedFilledTriangle, dotRadius, openArrowPath, tickEnds } from "../dimension/arrowhead";

/**
 * **A dimension's PICTURE — the lines, arcs, filled shapes and text it
 * resolves to — as the one list both exchange writers draw from.**
 *
 * ⚠⚠ **SHARED, SO THE DXF AND THE DWG CANNOT DRAW A DIMENSION DIFFERENTLY.**
 * A DXF R12 writes these into the drawing, a DXF R2000 into the anonymous
 * block its DIMENSION names, and a DWG into the `*D` block its DIMENSION
 * names. Until 2026-09-23 the list lived inside `dxf.ts`'s
 * `writeDimensionPicture`, as DXF groups; the DWG writer needed the same
 * picture, and a second copy would have been a second chance for the file to
 * stop matching the screen.
 *
 * ## ⛔⛔ THE ARROWHEADS ARE DRAWN AS DRAFT DRAWS THEM — and the DXF's were not
 *
 * `writeDimensionPicture` wrote EVERY arrowhead as a filled triangle — a SOLID
 * — whatever its kind, so a drafter's architectural ticks, open arrows and
 * dots all arrived as solid black triangles, and a style of `none` arrived
 * with arrowheads. Found 2026-09-23 when the DWG writer went to share the
 * list. Each kind is now the shape `dimensionRenderer.ts` draws on screen and
 * `arrowhead.ts`'s `arrowPolygon` (which `plotGeometry.ts` fills) puts on paper:
 *
 * | kind | parts | as drawn |
 * |---|---|---|
 * | `closed-filled` | one SOLID, a triangle `size` long and `size / 3` wide — the reference application's since 2026-09-24, base corners first and the tip twice | the renderer's fill |
 * | `open` | two LINEs, wing–tip–wing | the renderer's stroke; `plotGeometry` strokes it too |
 * | `tick` | one LINE through the tip at 45° | the renderer's architectural slash, end for end |
 * | `dot` | twelve SOLID triangles, a filled 12-gon of radius `size / 3` | `arrowPolygon`'s ring, filled |
 * | `none` | nothing | nothing is drawn |
 *
 * ⚠ The text is returned as `dimensionGeometry` gives it — anchor, height,
 * rotation and both alignments — and each writer spells it in its own record:
 * the DXF as a TEXT, the DWG as the MTEXT every real `*D` block holds.
 */

/** One drawn part, in the order the writers emit them. */
export type DimensionPart =
  | { kind: "line"; a: Point; b: Point }
  | { kind: "arc"; arc: Arc }
  /** A SOLID's four corners in DXF/DWG order — a triangle repeats its third. */
  | { kind: "solid"; corners: [Point, Point, Point, Point] }
  | { kind: "text"; text: DimText };

/** What a writer needs to resolve a dimension's style and its number. */
export interface DimensionPictureSource {
  dimStyle: (id: string) => DimStyle;
  formatMeasurement: (value: number, style: DimStyle, kind: "length" | "angle") => string;
}

export interface DimensionPicture {
  /** The style the dimension DRAWS with — its own, its sub-style, its overrides. */
  style: DimStyle;
  geometry: DimGeometry;
  parts: DimensionPart[];
}

/**
 * An arrowhead's parts — see the table above. The SHAPES are `arrowhead.ts`'s,
 * the one place the screen, the paper and both writers take them from.
 */
export function arrowParts(arrow: DimArrow): DimensionPart[] {
  const { at, kind, size } = arrow;
  if (kind === "none" || !(size > 0)) return [];
  switch (kind) {
    case "closed-filled": {
      // ⚠ The reference application's own SOLID: both base corners, then the tip
      // twice.
      const [a, b, tip] = closedFilledTriangle(arrow);
      return [{ kind: "solid", corners: [a, b, tip, { ...tip }] }];
    }
    case "open": {
      const [w1, tip, w2] = openArrowPath(arrow);
      return [
        { kind: "line", a: w1, b: tip },
        { kind: "line", a: { ...tip }, b: w2 },
      ];
    }
    case "tick": {
      const [a, b] = tickEnds(arrow);
      return [{ kind: "line", a, b }];
    }
    case "dot": {
      const r = dotRadius(size);
      const ring: Point[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ring.push({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r });
      }
      return ring.map((p, i) => {
        const q = ring[(i + 1) % ring.length]!;
        return { kind: "solid", corners: [{ ...at }, p, q, { ...q }] };
      });
    }
  }
}

/**
 * The picture of one dimension, or null when it has no geometry (coincident
 * origins, a degenerate arc).
 */
export function dimensionPicture(
  e: DimensionEntityFields,
  source: DimensionPictureSource,
): DimensionPicture | null {
  const style = resolveDimStyle(source.dimStyle(e.styleId), e.overrides, e.dimType);
  const geometry = dimensionGeometry(e, style, source.formatMeasurement(e.measurement, style, measurementKind(e)));
  if (!geometry) return null;
  const parts: DimensionPart[] = [];
  for (const [a, b] of [...geometry.extensions, ...geometry.dimLine, ...geometry.centerMark]) {
    parts.push({ kind: "line", a, b });
  }
  for (const arc of geometry.dimArcs) parts.push({ kind: "arc", arc });
  for (const arrow of geometry.arrows) parts.push(...arrowParts(arrow));
  if (geometry.text.content) parts.push({ kind: "text", text: geometry.text });
  return { style, geometry, parts };
}
