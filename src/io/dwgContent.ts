import type { Drawing } from "../engine/scene/drawing";
import { bsplineRefusal } from "../engine/geometry/bspline";
import { splineSpans } from "../engine/geometry/spline";
import { boundaryPathFlags, type Loop } from "../engine/hatch/clip";
import {
  bsplineOf,
  solidFacesOf,
  splineOf,
  type EntityType,
  type FitPointSpline,
  type SplineEntity,
} from "../engine/scene/entity";
import { surfaceWorldTriangles } from "../engine/scene/surface";
import { dimensionPicture } from "../engine/export/dimensionPicture";
import type { DwgWriteSpline } from "./convert/dwgEntityWriter3";
import type { DwgWriteHatchPath } from "./convert/dwgEntityWriter4";
import { dwgDimensionRecord, dwgDimensionType } from "./dwgExportDimensions";
import { dwgSheetsToWrite } from "./dwgExportLayouts";
import { dwgPolyfaceOf } from "./dwgPolyface";

/**
 * How finely a solid is faceted for a DWG — the DXF writer's `tolerance`, so a
 * solid leaves Draft as the same faces through either exchange format.
 */
export const DWG_SOLID_TOLERANCE = 0.01;

/** Dimension kinds without a native R2018 DIMENSION record written as exploded lines, arcs, and text. */
export const DWG_EXPLODED_DIM_TYPES: ReadonlySet<string> = new Set([
  "leader",
  "arclength",
  "jogged",
  "centermark",
  "centerline",
]);

/**
 * §20.4.40's two tolerances, as every real control-point spline stores them:
 * knot 1e-9 and control 1e-10, **11,863 of 11,863** across four drawings in
 * three versions. They are the format's defaults, not properties of any curve.
 */
const SPLINE_KNOT_TOLERANCE = 1e-9;
const SPLINE_CONTROL_TOLERANCE = 1e-10;

/**
 * §20.4.40's R2013+ knot parameter *"custom"*, with spline flags 0 — the pair
 * that makes a record a control-point one. **5,123 of 5,123** real R2013+
 * control-point splines carry exactly this pair; the 16 fit-point ones carry
 * flags 9 and parameter 0, and no Draft spline goes out in that form (see
 * {@link dwgSplineOf}).
 */
const SPLINE_KNOT_PARAMETER_CUSTOM = 15;

/**
 * The §20.4.40 record for a Draft spline, or null when there is no curve to
 * write.
 *
 * ## ⛔⛔ A FIT-POINT SPLINE GOES OUT AS CONTROL POINTS, AND THAT IS THE EXACT CHOICE
 *
 * §20.4.40 can store fit points, and writing Draft's would look like the
 * faithful thing. **It is not: it hands the reader the POINTS and lets the
 * reader choose the CURVE.** Draft's §5.8 curve is its own — a C² cubic,
 * uniformly parameterised, natural or held ends (`splineSpans`); the 16 real
 * fit-point splines say knot parameter 0, *chord length*, so a reader would
 * pass through the same points and bend differently between them. Nothing
 * would fail.
 *
 * ▶ **So the curve Draft DRAWS goes out, exactly**: its Bézier spans as a
 * degree-3 B-spline whose interior knots each repeat three times —
 * `0,0,0,0, 1,1,1, 2,2,2, …, m,m,m,m` — which is a Bézier chain written in
 * B-spline form, the same curve to the last bit of arithmetic. **That is the
 * real files' own spelling, not a construction of this writer's:** 138 of the
 * corpus's 11,863 control-point splines carry exactly those integer knots, and
 * all 12 real CLOSED splines are among them, the closed bit set and their first
 * control point repeated as their last — which is what a closed Draft chain is.
 *
 * ⚠ What does not travel is that the curve was drawn THROUGH points: whoever
 * opens the file edits it by its control points. Counted, `splineFitPoints`.
 *
 * ⚠⚠ **A control-point spline (`nurbs`) goes out as itself** — degree, knots,
 * control points and weights, the file's curve returned to it. Rational only
 * when some weight is not 1, `dxf.ts`'s rule. ⛔ **The weights are the one
 * field here no real file witnesses**: 0 of 11,879 corpus splines are rational,
 * and §20.4.40 letters the weight `D`, a code its own legend lacks — see
 * `DwgWriteSpline.weights`. Written as `BD`, the reader's reading, and on the
 * checklist as unverified.
 *
 * ⚠ Null — the spline is SKIPPED AND NAMED, `splineInvalid` — for a fit-point
 * spline of fewer than two points (Draft draws no curve) and for a `nurbs`
 * `bsplineRefusal` refuses or of a degree §20.4.40's reader refuses (above 32).
 * A refused `nurbs` draws its sampled `points` in Draft; writing those as a
 * spline would be a different curve under the same name.
 */
export function dwgSplineOf(e: SplineEntity): { spline: DwgWriteSpline; fromFitPoints: boolean } | null {
  const shared = {
    // ⚠ The STATED scenario; R2013's knot parameter below is what makes it 1.
    scenario: 1,
    splineFlags: 0,
    knotParameter: SPLINE_KNOT_PARAMETER_CUSTOM,
    fitTolerance: 0,
    startTangent: [0, 0, 0] as const,
    endTangent: [0, 0, 0] as const,
    fitPoints: [],
    periodic: false,
    knotTolerance: SPLINE_KNOT_TOLERANCE,
    controlTolerance: SPLINE_CONTROL_TOLERANCE,
  };
  if (e.nurbs) {
    const n = e.nurbs;
    if (bsplineRefusal(bsplineOf(n)) !== null || n.degree > 32) return null;
    const rational = n.weights?.some((w) => w !== 1) ?? false;
    return {
      fromFitPoints: false,
      spline: {
        ...shared,
        degree: n.degree,
        rational,
        closed: e.closed,
        weighted: rational,
        knots: [...n.knots],
        controlPoints: n.controls.map((p) => [p.x, p.y, 0] as const),
        weights: rational ? [...n.weights!] : [],
      },
    };
  }
  const spans = splineSpans(splineOf(e as FitPointSpline));
  if (spans.length === 0) return null;
  const controls: (readonly [number, number, number])[] = [[spans[0]!.p0.x, spans[0]!.p0.y, 0]];
  for (const s of spans) controls.push([s.p1.x, s.p1.y, 0], [s.p2.x, s.p2.y, 0], [s.p3.x, s.p3.y, 0]);
  const knots = [0, 0, 0, 0];
  for (let i = 1; i < spans.length; i++) knots.push(i, i, i);
  knots.push(spans.length, spans.length, spans.length, spans.length);
  return {
    fromFitPoints: true,
    spline: {
      ...shared,
      degree: 3,
      rational: false,
      // ⚠ `splineSpans` closes the chain only from three points; below that a
      // "closed" spline draws open, and the bit must say what is drawn.
      closed: e.closed && e.points.length >= 3,
      weighted: false,
      knots,
      controlPoints: controls,
      weights: [],
    },
  };
}

/**
 * §20.4.75's boundary paths for a hatch's loops — one per loop, each a run of
 * LINE segments.
 *
 * ## ⚠⚠ WHY SEGMENTS, WHEN A POLYLINE PATH WOULD BE A COPY
 *
 * Draft's loops are point rings, so §20.4.75's polyline path looks like the
 * obvious fit — and `dxf.ts` uses it. **But every one of the corpus's 36
 * polyline paths also sets flag bit 4, *derived*, which summons a pixel size**
 * (flags 7 and 23 only; 22 hatches, 0.0059 to 0.164 — a value of the view the
 * hatch was made in), and a polyline path WITHOUT that bit is a spelling no
 * real file has. A segment path needs neither: flag 1 and a count, and the
 * corpus's commonest shape — **140 of 185 hatches have only flag-1 paths**,
 * and 78 real line-only paths chain end to start and close exactly as these do.
 *
 * ## ⛔⛔ THE FLAG IS THE PATH'S NESTING — `boundaryPathFlags`, the DXF writer's rule
 *
 * EXTERNAL (1) on a path at depth 0, OUTERMOST (16) — alone — on one at depth
 * 1, nothing deeper. Measured over all 185 real HATCHes, 2026-09-23: **184
 * EXTERNAL paths (flag 1, 7 or 23), every one at depth 0; 39 OUTERMOST paths,
 * every one flag 16 exactly and at depth 1** (16 `ANSI37` hatches of
 * `[16, 16, 1]`, 7 `ANSI32` of `[16, 1]`); no path deeper, none flagged 0.
 * ⚠ This writer flagged EVERY path 1 until then, on the word of this comment,
 * which counted *"17 two-path and one five-path hatch"* as flag-1 hatches with
 * ISLANDS. They have none: all 18 are separate areas, every path at depth 0.
 * An all-EXTERNAL island list is what a reader applying the style by flag
 * (ezdxf does) draws as `normal` whatever §20.4.75's style says.
 *
 * ⚠ Depth is taken over the rings WRITTEN, after the degenerate ones below are
 * dropped — a ring enclosing nothing encloses no other ring either.
 *
 * ⚠ Both are exact. A segment path reads back through `dwgHatchEntity` as the
 * same ring, its closing point repeated.
 *
 * ⚠ A loop's repeated closing point and any repeated consecutive point are
 * dropped — each would be a zero-length boundary segment — and a loop left with
 * fewer than three points is dropped whole: it encloses nothing, and draws
 * nothing in Draft either.
 */
export function dwgHatchPaths(loops: readonly Loop[]): DwgWriteHatchPath[] {
  const rings: Loop[] = [];
  for (const loop of loops) {
    const ring: { x: number; y: number }[] = [];
    for (const p of loop) {
      const last = ring[ring.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) ring.push(p);
    }
    while (ring.length > 1 && ring[0]!.x === ring[ring.length - 1]!.x && ring[0]!.y === ring[ring.length - 1]!.y) {
      ring.pop();
    }
    if (ring.length >= 3) rings.push(ring);
  }
  // ⛔ EXTERNAL or OUTERMOST by NESTING — see above. Never by list position.
  const flags = boundaryPathFlags(rings);
  return rings.map((ring, k) => ({
    flag: flags[k]!,
    // ⚠ Not associative — see `hatchAssociative` — so no path names a source.
    boundaryHandles: 0,
    kind: "segments" as const,
    segments: ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return { kind: "line" as const, a: [a.x, a.y] as const, b: [b.x, b.y] as const };
    }),
  }));
}

/**
 * The entity types `exportDwg`'s switch writes.
 *
 * ⚠⚠ **This set and that switch MUST agree**, and the same point is made about
 * `hasThreeDmContent` in `threeDmContent.ts` and `hasMeshBodies` in `mesh.ts`.
 * If the set is wider, Draft opens a save dialog and then writes a file with no
 * geometry in it; if it is narrower, Draft refuses an export it could have done.
 * `dwgExport.test.ts` holds the two together by asking both about one entity of
 * every type Draft has.
 */
export const DWG_WRITTEN_TYPES: readonly EntityType[] = [
  "line",
  "circle",
  "arc",
  "point",
  "polyline",
  "text",
  "blockref",
  "ellipse",
  "spline",
  "hatch",
  "dimension",
  "table",
  // ⚠ Since 2026-10-02, as a polyface mesh — see `emitSolid`.
  "solid",
  // As a polyface mesh of its world triangles — see `emitSurface`.
  "surface",
];
const DWG_WRITABLE: ReadonlySet<string> = new Set(DWG_WRITTEN_TYPES);

/**
 * Is there anything in `drawing` this writer can put in a DWG?
 *
 * ⚠ Asked BEFORE the save dialog by `saveFormats.ts`, which is the whole reason
 * it exists separately from the export — `meshCommands.ts` records that the
 * refusal-after-the-chooser ordering was lost once to a delegation, and
 * "finding that out at the save prompt wastes the drafter's decision about where
 * to put it."
 */
export function hasDwgContent(drawing: Drawing): boolean {
  /**
   * ⛔ A SHEET holding anything is content: every sheet is then written as a
   * LAYOUT, so a drawing whose only work is on a sheet saves — `exportDwg`'s
   * `sheets`, and `dwgSheetsToWrite`'s rule for both.
   */
  if (dwgSheetsToWrite(drawing.layouts()).write) return true;
  for (const e of drawing.modelSpace().all()) {
    /**
     * ⚠ A block reference is the first writable type with an unwritable case
     * (a TAGGED text was, until it began going out as an ATTDEF on
     * 2026-09-23): one naming an EXTERNAL reference, or a
     * definition the drawing does not have, is skipped by the switch — see its
     * `blockref` arm. ⚠ A reference to an EMPTY definition is still written,
     * and so still counts: the INSERT and its BLOCK go out, placing nothing.
     */
    if (e.type === "blockref") {
      const def = drawing.block(e.definitionId);
      if (!def || def.source) continue;
    }
    /**
     * ⚠ And three more, each the switch's own test asked here rather than
     * restated: a MASKING hatch and a hatch with no loop that encloses
     * anything are skipped (`hatchMask`, `hatchEmpty`), and a spline with no
     * curve to write is skipped (`splineInvalid`).
     */
    if (e.type === "hatch" && (e.mask || dwgHatchPaths(e.loops).length === 0)) continue;
    if (e.type === "spline" && dwgSplineOf(e) === null) continue;
    /** ⚠ And the solid arm's: a body with nothing to mesh, or too much for one polyface. */
    if (e.type === "solid" && typeof dwgPolyfaceOf(solidFacesOf(e, DWG_SOLID_TOLERANCE)) === "string") continue;
    /** ⚠ And the surface arm's: a sheet body with nothing to mesh, or too much for one polyface. */
    if (e.type === "surface" && typeof dwgPolyfaceOf(surfaceWorldTriangles(e)) === "string") continue;
    /**
     * ⚠ And the dimension arm's: a kind no DIMENSION record holds is counted
     * and not written (`dimensionKind`), and so is one Draft draws nothing for
     * (`dimensionEmpty`) — `emitDimension`'s two tests, asked the same way.
     */
    if (e.type === "dimension") {
      if (
        !DWG_EXPLODED_DIM_TYPES.has(e.dimType) &&
        (dwgDimensionType(e.dimType) === null || dwgDimensionRecord(e) === null)
      ) {
        continue;
      }
      const picture = dimensionPicture(e, {
        dimStyle: (id) => drawing.dimStyle(id),
        formatMeasurement: drawing.formatMeasurement,
      });
      if (!picture) continue;
    }
    if (DWG_WRITABLE.has(e.type)) return true;
  }
  return false;
}
