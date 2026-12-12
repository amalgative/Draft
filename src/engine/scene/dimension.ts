import type { Point } from "../geometry/vec";
import type { DimOverrides, DimStyleId } from "./dimStyle";
import { DEFAULT_DIM_STYLE_ID } from "./dimStyle";

/**
 * The dimension entity (spec.md §8.5–8.7).
 *
 * ONE entity covers every dimension type, discriminated by `dimType`, rather than
 * five sibling types. They share the whole of their structure — style reference,
 * measured origins, associativity refs, text placement and override — and differ
 * only in how the measurement and the composite geometry are derived from the
 * origins. Splitting them would duplicate that shared half five times.
 */
export type DimType =
  | "linear"
  | "aligned"
  | "angular"
  /**
   * §8.14's ARC LENGTH — how far it is ALONG a curved wall, not across it.
   *
   * ⚠⚠ **Drawn exactly like an angular dimension and measured like a linear
   * one**, which is the whole reason it is small: the geometry is already
   * written. A concentric arc at the placement radius with radial extension
   * lines is what both types draw; what differs is that this one's text is a
   * LENGTH. `measurementKind` already answers "length" for everything except
   * `angular`, so it needed no case at all.
   *
   * ⚠ It carries the same fields as `angular`: `vertex` is the arc's centre and
   * the two origins are points ON the arc. Adding no field is what keeps every
   * transform, grip and serializer working unchanged.
   */
  | "arclength"
  | "radial"
  | "diameter"
  /**
   * §8.15's JOGGED RADIUS — a radius dimension for a curve whose true centre is
   * off the sheet, or so far away that a real radius line would cross the whole
   * drawing.
   *
   * ⚠⚠ **It carries a FOURTH point that no other dimension uses: `origin2` is a
   * CENTRE OVERRIDE**, a place the drafter puts the leader's origin so it stands
   * in for the real centre. `vertex` is still the true centre and `origin1` still
   * a point on the curve, so `measureRadial` gives the TRUE radius and the
   * override cannot influence the number it reports — which is the whole point:
   * the position is faked, the measurement is not.
   */
  | "jogged"
  | "ordinate"
  /**
   * §8.11's leader: a note with a line and an arrowhead, and the one dimension
   * type that measures NOTHING — its text is `textOverride`, always.
   *
   * A kind of dimension rather than an entity of its own, which is what makes it
   * small: the dimension style already decides its arrowhead and its text, §8.4
   * already makes the arrow follow what it points at, and the renderer, the DXF
   * export, plotting, the palette and grip editing need nothing.
   */
  | "leader"
  /**
   * §8.13's centre mark: the cross at a circle's or an arc's centre.
   *
   * The SAME cross `radialGeometry.ts` already generates for a radial dimension
   * placed outside its curve, sized from the same `centerMarkSize` — one notion
   * of a centre mark in the drawing, produced in one place.
   *
   * ⚠ Measures nothing, as `leader` does. Zero is the answer rather than a
   * placeholder.
   */
  | "centermark"
  /**
   * §8.13's centreline: the midline between two parallel lines, or the bisector
   * of two converging ones — one construction, not two.
   *
   * ⚠⚠ **Its refs name ENTITIES, not grips** — see `DimRef`. A centreline is a
   * property of two whole lines: move either and the bisector changes though no
   * grip it names has moved.
   */
  | "centerline";

/**
 * A reference back to the geometry a measured point came from (§8.4).
 *
 * Stored as (entity id, grip index) rather than a raw point, because grip points
 * are already the tested, per-type definition of an entity's characteristic
 * points — a line's ends, an arc's ends and centre, a polyline's vertices. That
 * makes "follow the geometry" one lookup rather than a per-entity rule invented
 * again here.
 *
 * A null ref means the point was picked in free space: the dimension is
 * non-associative at that end, which is a legitimate state, not an error.
 */
export interface DimRef {
  entityId: string;
  gripIndex: number;
}

export interface DimensionEntityFields {
  readonly type: "dimension";
  dimType: DimType;

  /** The measured points. Their meaning depends on `dimType`. */
  origin1: Point;
  origin2: Point;
  /**
   * The measured points. For an ORDINATE (§8.9), `origin1` is the feature point
   * and `origin2` is the DATUM — the UCS origin captured when the dimension was
   * made. Stored rather than re-read, because §16.3 makes changing frames a
   * change to what a typed coordinate MEANS and never to what is stored.
   */
  /** Angular's vertex, and radial/diameter's centre. Unused by linear/aligned. */
  vertex?: Point;

  /** Associativity: which geometry each origin came from, when it came from any. */
  ref1?: DimRef;
  ref2?: DimRef;
  refVertex?: DimRef;

  /**
   * A point ON the dimension line, from the placement pick. Distance from the
   * measured baseline is what the user is choosing when they drag; storing the
   * point rather than an offset keeps it meaningful when the baseline later moves.
   */
  linePoint: Point;

  /**
   * For `linear` and `ordinate`: which delta is measured — and the SAME meaning
   * for both, rather than a second one. An ordinate's LEADER then runs across
   * that axis, so `horizontal` (the X ordinate) has a vertical leader.
   *
   * For `linear`: Locked during placement by the
   * direction the cursor moved (§8.5), and stored because it cannot be re-derived
   * afterwards — a horizontal dimension dragged far above its points still
   * measures X.
   */
  axis?: "horizontal" | "vertical";

  styleId: DimStyleId;
  /**
   * §8.2's background mask, on the DIMENSION rather than on its style.
   *
   * §8.2's own note calls it "a per-entity property", and that is the right
   * home: whether a particular dimension needs to punch through the geometry it
   * crosses is a fact about where it landed, not about the family it belongs to.
   * A style-level default would be a §8.3 field and is not built.
   */
  background?: boolean;
  overrides?: DimOverrides;

  /**
   * Custom text, where `<>` stands in for the measurement (§8.5). Absent means
   * "just the measurement" — an empty string is a deliberate blank dimension, so
   * the two cannot be conflated.
   */
  textOverride?: string;

  /**
   * The measurement, cached from the last recompute.
   *
   * A CACHE, never the source of truth: it is re-derived from the origins on every
   * associativity pass. It is stored so a file opens showing the right number
   * before anything has been recomputed, and so a detached dimension keeps
   * reporting what it last measured.
   */
  measurement: number;

  /**
   * The drawn extents from the last recompute, INCLUDING style decoration.
   *
   * A cache with the same contract as `measurement`: re-derived on every
   * associativity pass, never the source of truth. It exists because bounds are
   * computed in the headless entity module, which has no style table and so
   * cannot know how far the text and extension overshoot reach past the measured
   * points — and a box that stops short drops the dimension out of window
   * selection near its own label.
   */
  cachedBounds?: { minX: number; minY: number; maxX: number; maxY: number };

  /**
   * Where the drafter MOVED the text to, along the dimension line — absent for
   * text the style places (§8.3's horizontal placement and §8.5's fit rules).
   *
   * For LINEAR and ALIGNED, a fraction of the dimension line: 0 at the first
   * extension line, 1 at the second, 0.5 the middle, and outside 0–1 beyond an
   * end (the line is then drawn out to reach it). For ANGULAR and ARC LENGTH,
   * the same fraction of the measured SWEEP. The other kinds place their text
   * at `linePoint` and do not read it.
   *
   * ⚠⚠ **A fraction, not a point, and that is the whole design.** A point would
   * be a fifth position every transform, the associativity pass, the
   * clipboard, xref binding and the UCS projection would each have to carry —
   * and the one any of them forgot would leave a label behind when its
   * dimension moved. A fraction of the dimension's own line is invariant under
   * MOVE, ROTATE, SCALE and STRETCH, and follows a measured point that moves.
   * ⚠ Only MIRROR touches it, for an angular dimension, whose sweep reverses
   * (`transform.ts`).
   *
   * The text stays ON the dimension line — the reference application's default
   * (its DIMTMOVE 0): moving the text off the line moves the line with it. DXF
   * and DWG carry it as the text's middle point, group 11 with the
   * user-positioned bit 128 (`dimensionDefinition.ts`'s reading).
   */
  textAlong?: number;

  /**
   * Where the text's MIDDLE was drawn at the last recompute — the dimension's
   * TEXT GRIP. A cache with `cachedBounds`' contract, for `cachedBounds`'
   * reason: the grip list is computed in the headless entity module, which has
   * no style table, and the text's position depends on the style's text height,
   * gap and placement. Absent, the grip falls back to the text's station ON the
   * dimension line (`dimensionGrips`).
   */
  cachedTextAt?: Point;
}

/** `<>` is the measurement token (§8.5), e.g. `<> V.I.F.`. */
export function applyTextOverride(override: string | undefined, measured: string): string {
  if (override === undefined) return measured;
  return override.replace(/<>/g, measured);
}

/**
 * The ids a dimension depends on, for the associativity graph (plan.md §3.10).
 * Deduplicated: a dimension both of whose ends sit on the same line must not
 * register that line twice.
 */
export function dimensionSources(d: DimensionEntityFields): string[] {
  const ids = new Set<string>();
  for (const ref of [d.ref1, d.ref2, d.refVertex]) if (ref) ids.add(ref.entityId);
  return [...ids];
}

/** True when at least one end still follows geometry. */
export function isAssociative(d: DimensionEntityFields): boolean {
  return dimensionSources(d).length > 0;
}

export const makeDimensionFields = (
  dimType: DimType,
  origin1: Point,
  origin2: Point,
  linePoint: Point,
  opts: {
    vertex?: Point;
    axis?: "horizontal" | "vertical";
    styleId?: DimStyleId;
    ref1?: DimRef;
    ref2?: DimRef;
    refVertex?: DimRef;
    textOverride?: string;
    measurement?: number;
    /**
     * §8.3's per-entity overrides. Sparse, and an EMPTY object is dropped rather
     * than stored — a dimension that overrides nothing must serialise exactly as
     * one made before this argument existed, or every drawing in the wild gains a
     * field on its next save.
     */
    overrides?: DimOverrides;
  } = {},
): DimensionEntityFields => ({
  type: "dimension",
  dimType,
  origin1: { ...origin1 },
  origin2: { ...origin2 },
  linePoint: { ...linePoint },
  styleId: opts.styleId ?? DEFAULT_DIM_STYLE_ID,
  measurement: opts.measurement ?? 0,
  ...(opts.vertex ? { vertex: { ...opts.vertex } } : {}),
  ...(opts.axis ? { axis: opts.axis } : {}),
  ...(opts.ref1 ? { ref1: opts.ref1 } : {}),
  ...(opts.ref2 ? { ref2: opts.ref2 } : {}),
  ...(opts.refVertex ? { refVertex: opts.refVertex } : {}),
  ...(opts.textOverride !== undefined ? { textOverride: opts.textOverride } : {}),
  ...(opts.overrides && Object.keys(opts.overrides).length ? { overrides: opts.overrides } : {}),
});
