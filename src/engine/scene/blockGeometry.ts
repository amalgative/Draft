import {
  applyToPoint,
  compose,
  fromTRS,
  isMirrored,
  rotationOf,
  scaleOf,
  type Mat,
} from "../geometry/mat";
import {
  mirrorEntity,
  rotateEntity,
  scaleEntity,
  translateEntity,
} from "../geometry/transform";
import { transformEllipse } from "../geometry/ellipse";
import { transformSpline } from "../geometry/spline";
import type { Bounds } from "../viewport/camera";
import { normalize, pt, type Point } from "../geometry/vec";
import type { BlockDefinition, BlockDefinitionId } from "./block";
import { componentContents } from "./component";
import type { BlockRefEntity, Entity, FitPointSpline } from "./entity";
import { ellipseOf, entityBounds, hitTest, intersectsBox, polylineSegments, splineOf } from "./entity";
import { DEFAULT_LAYER_ID } from "./layer";
import { projectBy, regionLoopsUnder } from "./project";
import { clipEntity, isUsableLoop } from "./xclip";

/**
 * Resolving a block reference to the geometry it actually draws (spec.md §7.4).
 *
 * Rendering, bounds, picking and EXPLODE are all the same walk — down the
 * definition tree, composing transforms — so it lives here once. Doing it per
 * consumer is how a nested reference ends up drawn correctly and picked wrongly.
 */
export type BlockLookup = (id: BlockDefinitionId) => BlockDefinition | undefined;

/**
 * A guard against a cycle that got into the drawing anyway — a hand-edited file,
 * or a build with a bug in the insert-time check. Deep nesting is legitimate;
 * infinite nesting is not, and a stack overflow during a repaint is the worst
 * possible way to find out.
 */
const MAX_DEPTH = 32;

/** The transform a reference applies to its definition's coordinates. */
export function refMatrix(ref: BlockRefEntity, def: BlockDefinition | undefined): Mat {
  // The base point is what lands on the insertion point, so the definition is
  // shifted by -basePoint before being placed.
  const base = def?.basePoint ?? { x: 0, y: 0 };
  const place = fromTRS(ref.at, ref.rotation, ref.scale);
  return compose({ a: 1, b: 0, c: 0, d: 1, e: -base.x, f: -base.y }, place);
}

/**
 * Apply a transform to an entity — as the entities it BECOMES.
 *
 * ⚠⚠ **A LIST, because one entity does not always map to one.** Under a
 * non-uniform scale a circle is an ELLIPSE (still one), but a polyline with an
 * arc span is a run of lines and an ELLIPTICAL arc, and a bulge cannot describe
 * an elliptical arc. The list is what makes that case expressible instead of
 * quietly faceted; every other case returns exactly one entity.
 *
 * **A similarity — a uniform scale, a turn and a shift — goes the old way**,
 * composed from the tested per-type transforms rather than a new per-type walk:
 * that is what keeps a block's text readable and its arcs correctly oriented
 * without re-deciding either rule here. **Anything else goes through
 * `affineParts`**, per type, and says which types it cannot hold exactly.
 *
 * ⚠⚠ **A REFLECTION IS TAKEN OFF FIRST, because the decomposition below cannot
 * express one and did not say so — it silently returned a ROTATION.**
 * `scaleOf` is `Math.hypot`, which is never negative, and `rotationOf` is an
 * `atan2`; together they read the reflection `R(θ)·diag(1,-1)` as a plain turn
 * by `θ`. Measured before this line existed: a reference stored with
 * `scale {x:-1, y:1}` drew `(1,2)-(3,4)` as `(-1,-2)-(-3,-4)` where the
 * reflection is `(-1,2)-(-3,4)`.
 *
 * The identity that makes it cheap: `F = diag(1,-1)` is its own inverse, so
 * `M = (M·F)·F` — reflect the entity about the x-axis with the per-type
 * `mirrorEntity` that already exists and is tested, then hand the remainder,
 * whose determinant is now positive, on unchanged. Both paths below may
 * therefore assume a POSITIVE determinant.
 *
 * ⛔⛔ **This was `transformEntityBy`, valid only for UNIFORM scale, and it said
 * so while every consumer used it for every scale.** A reference stored
 * `{x:2, y:1}` — which DXF and DWG import read per axis, and both writers carry
 * — decomposed through `Math.hypot` to a uniform 2: its circle painted 40 × 40
 * pixels where it is 40 × 20, and the reference application, handed the same file by
 * Draft's own writer, drew the other shape. Measured 2026-09-23
 * (`blockRefPaint.test.ts`).
 *
 * `lookup` is needed only for a NESTED reference that a shear leaves no TRS for
 * (see `refUnder`): with it, that reference is expanded into its parts, which is
 * ezdxf's answer to the same case; without it, such a reference maps to nothing.
 */
export function transformEntityParts(e: Entity, m: Mat, lookup?: BlockLookup): Entity[] {
  const origin = { x: 0, y: 0 };
  let out = e;
  let lin = m;
  if (isMirrored(m)) {
    out = mirrorEntity(out, origin, { x: 1, y: 0 });
    // `compose` applies its FIRST argument first, so this is `M·F` — the part
    // still to do after the flip, and the flip is what made its determinant
    // positive. The translation is untouched by `F` and is applied below.
    lin = compose(FLIP_X, m);
  }
  if (isSimilarity(lin)) return [similarityPlace(out, lin)];
  return affineParts(out, lin, lookup);
}

/** Reflection about the x-axis. Its own inverse, which is the whole trick above. */
const FLIP_X: Mat = { a: 1, b: 0, c: 0, d: -1, e: 0, f: 0 };

/**
 * Is this (positive-determinant) map a uniform scale and a turn — so that
 * lengths scale equally in every direction and angles survive?
 *
 * `R(θ)·s` in the row-vector convention is `a = d = s·cosθ`, `b = −c = s·sinθ`.
 * ⚠ The comparison is RELATIVE to the scale: a chain of nested rotations leaves
 * noise of order 1e-16 of the scale in these entries, and an absolute epsilon
 * would call a reference at 1:1000 non-uniform or one at 1000:1 uniform.
 */
export function isSimilarity(m: Mat): boolean {
  const s = Math.hypot(m.a, m.b);
  const tol = 1e-12 * Math.max(s, Math.hypot(m.c, m.d));
  return Math.abs(m.a - m.d) <= tol && Math.abs(m.b + m.c) <= tol;
}

/** The old decomposition — exact for a similarity, and used ONLY for one. */
function similarityPlace(e: Entity, lin: Mat): Entity {
  const origin = { x: 0, y: 0 };
  let out = e;
  const s = scaleOf(lin);
  if (s !== 1) out = scaleEntity(out, origin, s);
  const rot = rotationOf(lin);
  if (rot !== 0) out = rotateEntity(out, origin, rot);
  if (lin.e !== 0 || lin.f !== 0) out = translateEntity(out, lin.e, lin.f);
  return out;
}

/**
 * The nearest SIMILARITY to a map that is not one — its turn is the image of the
 * x-axis and its scale the square root of the determinant, so an area comes out
 * the size it should even where the shape cannot.
 *
 * ⚠ The fallback for the entity types whose own fields cannot hold a stretch,
 * named case by case in `affineParts`. It is an APPROXIMATION and is only ever
 * reached for them.
 */
function nearestSimilarity(e: Entity, lin: Mat): Entity {
  const det = lin.a * lin.d - lin.b * lin.c;
  const s = Math.sqrt(Math.abs(det));
  const rot = rotationOf(lin);
  const c = Math.cos(rot) * s;
  const n = Math.sin(rot) * s;
  return similarityPlace(e, { a: c, b: n, c: -n, d: c, e: lin.e, f: lin.f });
}

/**
 * An entity under a map with a POSITIVE determinant that is NOT a similarity —
 * a block reference scaled unequally, or a similarity composed with one down a
 * nesting chain (spec.md §7.4).
 *
 * Per type, and each says whether it is EXACT:
 *
 * - **point, line, construction line** — exact: points map, a direction maps
 *   through the linear part.
 * - **circle → ELLIPSE, arc → elliptical ARC, ellipse → ellipse** — exact. §13.2
 *   says it for SVG and it is the same fact here: *"a circle under a non-uniform
 *   scale arrives as an ELLIPSE, because that is what it is."* `transformEllipse`
 *   recovers the axes by Rytz's construction.
 * - **spline** — a NURBS is exact (an affine map of a NURBS is the NURBS on the
 *   mapped control net). A fit-point spline maps its points, which is exact for
 *   a natural or closed curve and approximate in the first and last span of one
 *   with a held tangent — `projectBy`'s note on the same call.
 * - **polyline** — straight spans are exact. An ARC span is split out as an
 *   elliptical arc, ezdxf's rule for the same case (`explode.py`: *"LWPOLYLINE /
 *   POLYLINE → virtual entities"*), because a bulge can only describe a circular
 *   arc. ⚠ A WIDE polyline is the exception: splitting would drop the width off
 *   the arcs, so it stays one polyline with its arcs tessellated, and its width
 *   scales by √det — a world-space width has no single factor under a stretch.
 * - **region** — straight loops exact; bulged loops TESSELLATED
 *   (`regionLoopsUnder`), because a region bounds an area and cannot be split.
 * - **hatch** — the loops (point rings) and the pattern origin are exact. The
 *   PATTERN is approximate: its angle follows the image of its x-direction and
 *   its scale is √det, where a sheared pattern's families would each need their
 *   own angle and spacing.
 * - **text** — exact: a width factor and a slant (`stretch`, `lean`) are what a
 *   glyph frame becomes under an affine map, and every surface folds them into
 *   the style it already draws with (`effectiveTextStyle`).
 * - **dimension** — its defining points are exact; its decoration is style, and
 *   style does not scale in a block reference at all, uniform or not.
 * - **image** — exact: `u` and `v` are edge vectors, so a parallelogram is
 *   already its shape.
 * - **nested reference** — see `refUnder`: exact when the composite is still a
 *   turn and two axis factors, expanded into its parts when it is a shear.
 * - **table, array, underlay, solid, surface, viewport** — APPROXIMATE, by the
 *   nearest similarity. Each stores a frame with a rotation and no shear, and a
 *   stretch has nowhere to go; the placement is right and the proportions are
 *   the reference's area-preserving average.
 */
function affineParts(e: Entity, lin: Mat, lookup?: BlockLookup): Entity[] {
  const p = (q: Point): Point => applyToPoint(lin, q);
  const dir = (v: Point): Point => ({ x: v.x * lin.a + v.y * lin.c, y: v.x * lin.b + v.y * lin.d });
  const det = lin.a * lin.d - lin.b * lin.c;

  switch (e.type) {
    case "point":
      return [{ ...e, at: p(e.at) }];
    case "line":
      return [{ ...e, a: p(e.a), b: p(e.b) }];
    case "xline":
      // A positive determinant maps no direction to zero, so `normalize` cannot
      // return null here; the fallback is for the compiler.
      return [{ ...e, at: p(e.at), dir: normalize(dir(e.dir)) ?? e.dir }];

    case "circle": {
      const { type: _t, center, radius, ...base } = e;
      return [{ ...base, type: "ellipse", ...transformEllipse({ center, major: pt(radius, 0), ratio: 1 }, lin) }];
    }
    case "arc": {
      // An arc's angles ARE parameters on its own circle, so they hand straight
      // to `transformEllipse`, which maps the endpoints and re-reads them.
      const { type: _t, center, radius, startAngle, endAngle, ...base } = e;
      return [
        {
          ...base,
          type: "ellipse",
          ...transformEllipse(
            { center, major: pt(radius, 0), ratio: 1, startParam: startAngle, endParam: endAngle },
            lin,
          ),
        },
      ];
    }
    case "ellipse":
      return [{ ...e, ...transformEllipse(ellipseOf(e), lin) }];

    case "spline":
      if (e.nurbs) {
        return [
          {
            ...e,
            points: e.points.map(p),
            nurbs: { ...e.nurbs, controls: e.nurbs.controls.map(p) },
          },
        ];
      }
      return [{ ...e, ...transformSpline(splineOf(e as FitPointSpline), lin) }];

    case "polyline":
      return polylineUnder(e, lin, det);

    case "region":
      return [{ ...e, loops: regionLoopsUnder(e, p) }];

    case "hatch": {
      const axis = dir({ x: Math.cos(e.patternAngle), y: Math.sin(e.patternAngle) });
      return [
        {
          ...e,
          patternOrigin: p(e.patternOrigin),
          patternAngle: Math.atan2(axis.y, axis.x),
          patternScale: e.patternScale * Math.sqrt(det),
          loops: e.loops.map((l) => l.map(p)),
          // ⚠ The CLICK too, or an exploded pick-point hatch searches from a
          // point in BLOCK space (`hatchPickPoint` in transform.ts says why).
          ...(e.pickPoint ? { pickPoint: p(e.pickPoint) } : {}),
        },
      ];
    }

    case "text":
      return [textUnder(e, lin)];

    case "dimension":
      return [
        {
          ...e,
          origin1: p(e.origin1),
          origin2: p(e.origin2),
          linePoint: p(e.linePoint),
          ...(e.vertex ? { vertex: p(e.vertex) } : {}),
          cachedBounds: undefined,
        },
      ];

    case "image":
      return [{ ...e, at: p(e.at), u: dir(e.u), v: dir(e.v) }];

    case "blockref": {
      const placed = refUnder(e, lin);
      if (placed) return [placed];
      // A shear: no reference can hold it, so what it DRAWS goes instead —
      // through the one walk, so attributes, components and XCLIP still apply.
      if (!lookup) return [];
      const def = lookup(e.definitionId);
      if (!def) return [];
      const out: Entity[] = [];
      walk(e, lookup, compose(refMatrix(e, def), lin), [], 1, (d) => out.push(d.part));
      return out;
    }

    case "table":
    case "array":
    case "underlay":
    case "solid":
    case "surface":
    case "viewport":
      return [nearestSimilarity(e, lin)];
  }
}

/**
 * Does `transformEntityParts` hold this entity EXACTLY under `m` — or does it
 * reach one of the approximations `affineParts` names?
 *
 * ⚠ The list in `affineParts`' header, as a predicate, so a consumer that must
 * not act on an approximation — CAM's profile check, which would cut it — can
 * ask instead of assuming. A reflection and any similarity are exact for every
 * type; the rest is per type and says the same thing the header does.
 */
export function placedExactly(e: Entity, m: Mat): boolean {
  const lin = isMirrored(m) ? compose(FLIP_X, m) : m;
  if (isSimilarity(lin)) return true;
  switch (e.type) {
    case "spline":
      return !!e.nurbs || (e.startTangent === undefined && e.endTangent === undefined);
    case "polyline":
      // A WIDTH has no single factor under a stretch, straight spans or not.
      return (e.width ?? 0) === 0;
    case "region":
      return e.loops.every((loop) => loop.every((v) => (v.bulge ?? 0) === 0));
    case "hatch":
      return e.patternName.toUpperCase() === "SOLID";
    case "table":
    case "array":
    case "underlay":
    case "solid":
    case "surface":
    case "viewport":
      return false;
    default:
      return true;
  }
}

/** A polyline under a stretch — see `affineParts`. */
function polylineUnder(e: Extract<Entity, { type: "polyline" }>, lin: Mat, det: number): Entity[] {
  const p = (q: Point): Point => applyToPoint(lin, q);
  const width = e.width === undefined ? undefined : e.width * Math.sqrt(det);
  if (e.vertices.every((v) => (v.bulge ?? 0) === 0)) {
    return [{ ...e, vertices: e.vertices.map((v) => ({ ...p(v), bulge: 0 })), width }];
  }
  if ((e.width ?? 0) > 0) {
    // The wide case keeps ONE polyline — see `affineParts`. Tessellated through
    // `projectBy`, which already answers "a polyline under an affine map" this way.
    // `projectBy` spends the entity's plane (it is a projection); a block part
    // keeps its own, so the two fields go back on as they were.
    const { normal: _n, elevation: _z, ...faceted } = projectBy({ ...e, width: undefined }, lin) as typeof e;
    return [
      {
        ...faceted,
        width,
        ...(e.normal ? { normal: e.normal } : {}),
        ...(e.elevation !== undefined ? { elevation: e.elevation } : {}),
      },
    ];
  }
  const out: Entity[] = [];
  let run: Point[] = [];
  const flush = () => {
    if (run.length > 1) {
      out.push({ ...e, vertices: run.map((q) => ({ ...q, bulge: 0 })), closed: false, width: undefined });
    }
    run = [];
  };
  for (const seg of polylineSegments(e)) {
    if (!seg.arc) {
      if (!run.length) run.push(p(seg.a));
      run.push(p(seg.b));
      continue;
    }
    flush();
    const { vertices: _v, closed: _c, width: _w, type: _t, ...base } = e;
    const a = seg.arc;
    out.push({
      ...base,
      type: "ellipse",
      ...transformEllipse(
        { center: a.center, major: pt(a.radius, 0), ratio: 1, startParam: a.startAngle, endParam: a.endAngle },
        lin,
      ),
    });
  }
  flush();
  return out;
}

/**
 * A text's glyph FRAME under a stretch, re-read as a height, a turn, a width
 * factor and a slant.
 *
 * The frame's two columns are what one text-height along the baseline and one
 * up become on the page: `h·s·x̂` and `h·(k·x̂ + ŷ)` in the text's own turned
 * axes. Mapped, they are a general pair; split as `R(θ')·[[a, b], [0, c]]` — a
 * QR factorisation, with `c > 0` because the determinant is positive — the new
 * text has height `c`, turn `θ'`, stretch `a/c` and lean `b/c`. That is ezdxf's
 * TEXT rule (`text.py`: width, height and oblique all recomputed under a
 * non-uniform scale), in the frame Draft stores.
 *
 * ⚠ A WRAP width is a world length along the baseline, so it scales by the
 * baseline's stretch — the renderer measures a line in the stretched frame.
 */
function textUnder(e: Extract<Entity, { type: "text" }>, lin: Mat): Entity {
  const dir = (v: Point): Point => ({ x: v.x * lin.a + v.y * lin.c, y: v.x * lin.b + v.y * lin.d });
  const s = e.stretch ?? 1;
  const k = e.lean ?? 0;
  const x = { x: Math.cos(e.rotation), y: Math.sin(e.rotation) };
  const y = { x: -x.y, y: x.x };
  const col1 = dir({ x: x.x * e.height * s, y: x.y * e.height * s });
  const col2 = dir({ x: (x.x * k + y.x) * e.height, y: (x.y * k + y.y) * e.height });
  const a = Math.hypot(col1.x, col1.y);
  if (!(a > 0)) return { ...e, at: applyToPoint(lin, e.at) };
  const ux = { x: col1.x / a, y: col1.y / a };
  const b = col2.x * ux.x + col2.y * ux.y;
  const c = ux.x * col2.y - ux.y * col2.x;
  const along = Math.hypot(dir(x).x, dir(x).y);
  const stretch = a / c;
  const lean = b / c;
  const { stretch: _s, lean: _k, ...rest } = e;
  return {
    ...rest,
    at: applyToPoint(lin, e.at),
    height: c,
    rotation: Math.atan2(col1.y, col1.x),
    ...(e.wrapWidth === undefined ? {} : { wrapWidth: e.wrapWidth * along }),
    // Sparse, as the fields are: a stretch that composed back to 1 leaves none.
    ...(Math.abs(stretch - 1) > 1e-12 ? { stretch } : {}),
    ...(Math.abs(lean) > 1e-12 ? { lean } : {}),
  };
}

/**
 * A NESTED reference's placement under a stretch, or null when no placement
 * can express it.
 *
 * A reference is `fromTRS(at, θ, {x, y})`: a turn and a scale PER AXIS. Its
 * image under the parent's map is still one of those exactly when the images of
 * its two axes stay PERPENDICULAR — always for a parent turn or uniform scale,
 * and for a stretch only when the child is square to it (0°, 90°, …). A child
 * turned 45° inside a `{x:2, y:1}` parent is a SHEAR, and no reference holds a
 * shear; the caller expands it instead. `flattenBlockRef` never asks this — it
 * composes matrices down the tree — so the question only arises for EXPLODE,
 * which keeps a nested reference AS a reference where it can.
 */
function refUnder(ref: BlockRefEntity, lin: Mat): BlockRefEntity | null {
  const place = compose(fromTRS(ref.at, ref.rotation, ref.scale), lin);
  const sx = Math.hypot(place.a, place.b);
  const sy = Math.hypot(place.c, place.d);
  if (!(sx > 0) || !(sy > 0)) return null;
  const cos = (place.a * place.c + place.b * place.d) / (sx * sy);
  if (Math.abs(cos) > 1e-12) return null;
  const det = place.a * place.d - place.b * place.c;
  return {
    ...ref,
    at: { x: place.e, y: place.f },
    rotation: Math.atan2(place.b, place.a),
    scale: { x: sx, y: det < 0 ? -sy : sy },
    cachedBounds: undefined,
  };
}

/**
 * One drawn part of a reference, with every reference that placed it.
 *
 * ⚠⚠ **The OWNERS are what §7.4's ByBlock resolves through, and the outermost
 * alone is not enough.** A part set to ByBlock inside a definition takes the
 * reference that placed IT — which, in a nested block, is the inner reference,
 * and only if THAT one is ByBlock too does it reach the outer. The renderer
 * used to hand every part the outermost reference's appearance, so an inner
 * reference coloured pink drew its ByBlock parts in the outer's colour.
 *
 * Outermost first. The first owner is the reference that was walked, exactly as
 * it is stored; every later one is a definition-local reference with the
 * layer-0 rule already applied to its layer (see `flattenBlockRef`).
 */
export interface DrawnPart {
  readonly part: Entity;
  readonly owners: readonly BlockRefEntity[];
}

/**
 * Every leaf entity a reference draws, in WORLD coordinates.
 *
 * Nested references are expanded, so the result contains no `blockref` — which
 * is what makes it directly usable by the renderer, by EXPLODE's deep variant,
 * and by hit-testing.
 *
 * ⚠⚠ **§7.4's LAYER-0 RULE is applied here**: a part on layer `0` inside a
 * definition is drawn ON THE REFERENCE'S LAYER — its ByLayer colour, linetype
 * and lineweight, and its visibility, are that layer's. spec.md §7.1 says it
 * twice — layer 0 *"is what every entity falls back to and what block geometry
 * inherits from (§7.4)"*, and RENAME reserves it because *"block geometry drawn
 * on it inherits the layer it is inserted onto"* — and it is the conventional rule and
 * the one every DWG and DXF Draft reads was drawn under. Draft drew such parts
 * in layer 0's own colour, so an imported door on a red layer came in white.
 *
 * It is a rewrite of `layerId` on the way out, and that is deliberate: every
 * consumer of this walk — screen, plot, the 3D panes — already resolves a part
 * through its layer, so re-pointing the layer is the whole of the rule for all
 * of them at once. Nested, it composes: a layer-0 reference inside a layer-0
 * reference inside one on `WALLS` puts its layer-0 parts on `WALLS`.
 */
export function flattenBlockRef(ref: BlockRefEntity, lookup: BlockLookup, depth = 0): Entity[] {
  const out: Entity[] = [];
  const def = lookup(ref.definitionId);
  if (!def) return out;
  walk(ref, lookup, refMatrix(ref, def), [], depth, (d) => out.push(d.part));
  return out;
}

/** `flattenBlockRef`, with each part's OWNERS — for the surfaces that resolve ByBlock. */
export function drawnBlockParts(ref: BlockRefEntity, lookup: BlockLookup): DrawnPart[] {
  const out: DrawnPart[] = [];
  const def = lookup(ref.definitionId);
  if (!def) return out;
  walk(ref, lookup, refMatrix(ref, def), [], 0, (d) => out.push(d));
  return out;
}

/**
 * The one walk, carrying the COMPOSED map down the tree.
 *
 * ⚠⚠ **Matrices compose; placements do not.** This used to transform each
 * nested reference into world coordinates and recurse on the result, which
 * works only while every level is a similarity — the placed reference had to
 * hold the composite as a turn and two scales, and a child turned 45° inside a
 * `{x:2, y:1}` parent is a shear no reference can hold. Composing the matrix
 * holds any chain exactly, and the leaves are transformed once, at the bottom.
 *
 * `world` maps THIS reference's definition coordinates to the world.
 */
function walk(
  ref: BlockRefEntity,
  lookup: BlockLookup,
  world: Mat,
  owners: readonly BlockRefEntity[],
  depth: number,
  emit: (d: DrawnPart) => void,
  /** Each NESTED reference's insertion point, in world — for the Insert snap. */
  onNested?: (at: Point) => void,
): void {
  if (depth >= MAX_DEPTH) return;
  const def = lookup(ref.definitionId);
  // A reference to a definition that is missing draws nothing. It is NOT an
  // error the drawing should refuse to open over: the reference still carries
  // where it was placed, so re-supplying the definition restores it.
  if (!def) return;
  const chain = [...owners, ref];
  const onLayer = <T extends Entity>(child: T): T =>
    child.layerId === DEFAULT_LAYER_ID && ref.layerId !== DEFAULT_LAYER_ID
      ? { ...child, layerId: ref.layerId }
      : child;

  /**
   * §7.5's XCLIP, applied HERE and nowhere else.
   *
   * This function is the one walk that rendering, bounds, hit-testing, crossing
   * selection, snapping and plotting all share, so clipping here clips all six
   * at once — and, more importantly, makes it impossible for them to disagree.
   * A clip applied in the renderer alone would draw a reference that picks and
   * plots unclipped, which is worse than no clip at all.
   *
   * A NESTED reference has already clipped itself in its own recursive call, so
   * a parent clip lands on top of it: the intersection of the two, which is what
   * "limits what part of the reference is shown" has to mean when the reference
   * contains one.
   */
  const clip = ref.clip;
  const boundary =
    clip && clip.enabled && isUsableLoop(clip.loop) ? clip.loop.map((q) => applyToPoint(world, q)) : null;
  const out = boundary
    ? (d: DrawnPart) => {
        for (const piece of clipEntity(d.part, boundary)) emit({ part: piece, owners: d.owners });
      }
    : emit;

  // §17.6: what a COMPONENT draws is what its graph makes at this reference's
  // parameter values. An ordinary block returns its stored entities untouched.
  // Decided here because this is the one walk all six consumers share — the
  // same argument XCLIP and attribute substitution make.
  for (const child of componentContents(def, ref)) {
    if (child.type === "blockref") {
      const nestedDef = lookup(child.definitionId);
      if (!nestedDef) continue;
      const nested = onLayer(child);
      onNested?.(applyToPoint(world, nested.at));
      walk(nested, lookup, compose(refMatrix(nested, nestedDef), world), chain, depth + 1, out, onNested);
      continue;
    }
    // Null is §7.4's INVISIBLE attribute: it contributes nothing to any of the
    // six jobs this walk feeds, which is exactly what "invisible" has to mean.
    const drawn = withAttributeValue(child, ref);
    if (!drawn) continue;
    for (const part of transformEntityParts(onLayer(drawn), world, lookup)) out({ part, owners: chain });
  }
}

/**
 * The world insertion point of every reference NESTED inside this one, at any
 * depth — what the Insert snap offers inside a block, through the same walk and
 * the same composed maps as the geometry, so the two cannot disagree about
 * where an inner symbol sits.
 */
export function nestedInsertionPoints(ref: BlockRefEntity, lookup: BlockLookup): Point[] {
  const out: Point[] = [];
  const def = lookup(ref.definitionId);
  if (!def) return out;
  walk(ref, lookup, refMatrix(ref, def), [], 0, () => {}, (at) => out.push(at));
  return out;
}

/**
 * §7.4's ATTRIBUTE substitution, applied in the one walk (spec.md §7.4).
 *
 * A text inside a definition carrying a TAG is a placeholder; what a given
 * reference draws in its place is that reference's value for the tag, or the
 * placeholder's own content as the default. Doing it HERE rather than in the
 * renderer is the same argument XCLIP makes two lines below: this function is what
 * rendering, bounds, hit-testing, crossing selection, snapping and plotting all
 * read, so a room number substituted here is the same room number in all six —
 * and, more to the point, they cannot disagree about it.
 *
 * **It may return NULL**, which is §7.4's invisible mode — see below.
 *
 * **The tag is DROPPED on the way out.** What leaves this walk is what is DRAWN,
 * and a drawn attribute is ordinary text: it no longer knows it was a placeholder,
 * which is what lets `Drawing.displayed` show the tag for the one case that still
 * does — a placeholder being authored, before any block contains it.
 *
 * ⚠ **Exported because EXPLODE has its own walk, and legitimately so**: it goes
 * ONE level down and leaves nested references as references, where this one
 * recurses. Two walks, but they must not be two answers about what a placeholder
 * says — a room tag exploded has to keep saying 204. A test found that it did not.
 */
export function withAttributeValue(child: Entity, ref: BlockRefEntity): Entity | null {
  if (child.type !== "text" || !child.tag) return child;
  const { tag, attMode, attInvisible, ...rest } = child;

  // §7.4's INVISIBLE mode. Applied HERE, which is what makes it mean what it
  // says: this walk is everything that is DRAWN, so an invisible attribute is
  // absent from the render, the bounds, the hit test, the crossing selection,
  // the snapping and the plot at once. Hiding it in the renderer alone would
  // leave a reference whose extents and pickbox covered text nobody can see.
  //
  // ⚠ It is invisible in a REFERENCE, not while it is being authored: a loose
  // placeholder still draws (its TAG, via `asAuthored`), because a drafter
  // cannot sweep into a block a thing they cannot see.
  if (attInvisible) return null;

  return { ...rest, content: attributeValueOf(child, ref) };
}

/**
 * What a reference SAYS for a placeholder — §7.4's value rule, by itself.
 *
 * ⚠ **Split out because a THIRD reader arrived**: the DXF writer has to put the
 * value in an ATTRIB, and it needs the TAG and the MODES too, which the walk
 * above deliberately drops on its way to "what is drawn". Re-deriving the
 * `?? default` there would have been a second copy of this rule — the shape the
 * draw walk and EXPLODE's walk already came close to disagreeing over, and a test
 * caught them. One rule, three readers.
 *
 * §7.4's CONSTANT mode: the definition's content, whatever the reference says.
 * Asked here rather than trusted to INSERT never storing one, because a value can
 * also arrive from a hand-edited file, a DXF, or a tag that became constant after
 * references already carried a value for it — and "constant" has to mean constant
 * in the drawing, not merely in the prompt.
 */
export function attributeValueOf(
  child: Extract<Entity, { type: "text" }>,
  ref: BlockRefEntity,
): string {
  if (child.attMode === "constant" || !child.tag) return child.content;
  /**
   * ⚠⚠ **BY PLACEHOLDER FIRST, THEN BY TAG.** A definition may hold several
   * ATTDEFs sharing one tag — a title block's revision rows are exactly that,
   * measured at 43 placeholders under 13 tags in `basement_v1.dxf` — and a
   * map keyed only by tag gives every one of them the SAME value. Draft drew
   * four identical revision rows, and drew a room tag's `BATH` twice where the
   * file has it once and blank once.
   *
   * ⚠ **The tag lookup is the MIGRATION, not a fallback for tidiness.** Every
   * `.amdr` written before today keys by tag, and `reviveEntity` cannot convert
   * them: it receives an entity and has no block table, so it cannot know which
   * placeholder a tag meant. This line is the one place where the definition IS
   * in scope, so the conversion lives here — which is why the shape needed no
   * migration at all. See `blockScale` in `amdr.ts` for the migration this one
   * deliberately is not.
   *
   * ⚠ A key that resolves to neither is a placeholder the reference has no
   * value for, which is the definition's own default — unchanged behaviour.
   */
  return ref.attributes?.[child.id] ?? ref.attributes?.[child.tag] ?? child.content;
}

/**
 * A reference's clip boundary in WORLD coordinates, or null when it has none,
 * has switched it off, or the boundary is too degenerate to bound anything.
 *
 * Exported because the renderer draws the frame while the reference is selected
 * and XCLIP re-picks against it, and all three must be looking at the same
 * polygon — the clip a drafter can SEE has to be the clip that cuts.
 */
export function worldClipLoop(
  ref: BlockRefEntity,
  def: BlockDefinition | undefined,
): Point[] | null {
  const clip = ref.clip;
  if (!clip || !clip.enabled || !isUsableLoop(clip.loop)) return null;
  const m = refMatrix(ref, def);
  return clip.loop.map((p) => applyToPoint(m, p));
}

/**
 * A reference's world-space bounds, or null when it resolves to no geometry.
 *
 * Callers cache this on the entity: the headless entity module has no definition
 * table, so `entityBounds` cannot compute it and reads the cache instead.
 */
export function blockRefBounds(
  ref: BlockRefEntity,
  lookup: BlockLookup,
  /**
   * How one placed part is bounded. ⚠ `Drawing` passes its own, which can see
   * the style tables: a text inside a block is measured in ITS style and a
   * dimension inside one is boxed by what it draws — `entityBounds` alone sees
   * neither, and a block holding an overflowing note or a dimension's number
   * framed without them.
   */
  partBounds: (e: Entity) => Bounds = entityBounds,
): Bounds | null {
  const parts = flattenBlockRef(ref, lookup);
  if (!parts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const part of parts) {
    const b = partBounds(part);
    if (
      !Number.isFinite(b.minX) ||
      !Number.isFinite(b.minY) ||
      !Number.isFinite(b.maxX) ||
      !Number.isFinite(b.maxY)
    ) {
      continue;
    }
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/**
 * Pick a reference by its GEOMETRY, not by its bounding box.
 *
 * An L-shaped block picks in the arms and not in the empty corner, which is what
 * a drafter expects — box picking makes large symbols swallow clicks meant for
 * whatever sits inside their extents.
 */
export function blockRefHitTest(
  ref: BlockRefEntity,
  lookup: BlockLookup,
  p: Point,
  tol: number,
  /**
   * How one placed part is hit. ⚠ `Drawing` passes its own, which measures a
   * text part in its own style (`blockRefBounds`'s `partBounds`, for picking).
   */
  partHit: (e: Entity, p: Point, tol: number) => boolean = hitTest,
): boolean {
  return flattenBlockRef(ref, lookup).some((part) => partHit(part, p, tol));
}

/** Crossing selection against the reference's real geometry, for the same reason. */
export function blockRefIntersectsBox(
  ref: BlockRefEntity,
  lookup: BlockLookup,
  box: Bounds,
): boolean {
  return flattenBlockRef(ref, lookup).some((part) => intersectsBox(part, box));
}

/** The insertion point, and the definition's transformed corners, as grips. */
export function blockRefGrips(ref: BlockRefEntity): Point[] {
  // One grip, at the insertion point. A block is a fixed-ratio object: dragging
  // a corner would be SCALE, which is a command, not a grip edit — the same rule
  // text follows (spec.md §6.11).
  return [{ ...ref.at }];
}

/** Where a definition-local point lands in the world. */
export function toWorld(ref: BlockRefEntity, def: BlockDefinition | undefined, p: Point): Point {
  return applyToPoint(refMatrix(ref, def), p);
}
