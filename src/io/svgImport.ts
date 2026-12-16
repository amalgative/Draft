import {
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeSpline,
  type Entity,
  type EntityId, makeText } from "../engine/scene/entity";
import { applyToPoint, compose, IDENTITY, isMirrored, type Mat } from "../engine/geometry/mat";
import { defaultSampleTolerance, sampleBSplineWithin } from "../engine/geometry/bspline";
import type { Point } from "../engine/geometry/vec";
import { SVG_CLIP_UNSUPPORTED, clipEntity, loopOf, type ClipRegion, type ClipShape } from "./svgClip";
import { parseXml, type XmlNode } from "./svgXml";
import { parsePath, type PathSeg, type SubPath } from "./svgPath";

/**
 * SVG import (spec.md §13.2).
 *
 * §13.2's format table asks two questions of every format — *can Draft HOLD what
 * it carries*, and *is there a permissively-licensed reader* — and for SVG the
 * second is "none needed" and the first is **almost yes**. Lines, rectangles,
 * circles, ellipses, polylines and polygons map exactly onto §5's entities. The
 * one that does not is the BÉZIER, and that is the whole of this module's
 * interesting decision.
 *
 * ⚠ **A BÉZIER IS A CONTROL-POINT CURVE AND §5.8's SPLINE IS AN INTERPOLATING
 * ONE.** They are different families, so `svgImport` faces exactly the problem
 * `dxfImport` faces with a NURBS — and takes exactly the same answer, through
 * exactly the same code (`sampleBSpline`), because a second answer to one
 * question is how two importers come to disagree about the same curve:
 *
 *   "Otherwise it is EVALUATED and RESAMPLED, and the result is an
 *    approximation rather than the curve. The alternative — treating control
 *    points as fit points — is the trap this function exists to avoid: it
 *    produces a curve of roughly the right shape that passes through points the
 *    original never touched, and it looks plausible enough that nobody checks."
 *
 * A cubic bézier IS a degree-3 B-spline with knots [0,0,0,0,1,1,1,1], so it goes
 * to that evaluator unchanged — no new mathematics, and the sampling density is
 * the one every other imported curve already gets.
 *
 * ⚠ **THE Y AXIS FLIPS.** SVG's y grows DOWNWARD; §1.1's grows up. The flip is
 * folded into the root transform, so it happens once, in one place, and every
 * coordinate below is in Draft's frame already. Getting this wrong does not
 * produce a subtle error — it produces a drawing that is upside down, which is
 * why it is stated here rather than left in the arithmetic.
 */

export interface SvgImportResult {
  entities: Entity[];
  /** Layer names discovered from groups, in document order. */
  layers: string[];
  /**
   * §13.2's FIRST loss channel: what Draft cannot REPRESENT, by name and count.
   *
   * ⚠ Not the place for a broken record. Reporting a malformed `<rect>` here
   * would tell a drafter *"Draft cannot do rectangles"*, which is false — that
   * is what `skipped` is for.
   */
  unsupported: Map<string, number>;
  /**
   * §13.2's SECOND loss channel: a record this importer could not READ.
   *
   * ⚠⚠ **This channel did not exist until 2026-09-05, and its absence was
   * silent rather than visible.** A `<rect width="abc">`, a `<circle r="-3">`, a
   * one-point `<polyline>` and a malformed path all produced no entity and no
   * report of any kind — the import announced success and the shape was simply
   * gone. None of them is unrepresentable and none of them is an approximation,
   * so neither existing channel could hold them and they fell out of the file.
   *
   * ⚠ Keyed by element name, like `unsupported`, because "3 rects were broken"
   * is what a drafter can act on and "3 records were broken" is not.
   */
  skipped: Map<string, number>;
  /**
   * §13.2's THIRD loss channel: geometry that arrived, but not as the file drew
   * it — usable, with a caveat.
   *
   * ⚠⚠ **This comment described bézier resampling until 2026-09-05, and had
   * been wrong since 2026-09-03**, when béziers began to be PRESERVED rather
   * than sampled. It is on the public result type, so it is what a consumer
   * reads to decide what the number means. Measured, so the correction cannot
   * rot the same way:
   *
   *     cubic bézier ......... 0   preserved exactly
   *     quadratic bézier ..... 0   preserved exactly
   *     true elliptical arc .. 1   sampled; §5.6 holds circular arcs exactly
   *     skewed circle ........ 0   because a skewed circle IS an ellipse exactly
   *
   * ⚠ Distinct from `unsupported`, which is what did NOT arrive, and from
   * `skipped`, which is what could not be read. §13.2 gives the three separate
   * lines because a drafter acts differently on each.
   */
  approximated: number;
  /**
   * ⚠⚠ **§13.2's FOURTH CHANNEL: Draft drew what the source does not show.**
   *
   * The other three describe something that failed to arrive. This is the
   * opposite, and it is the harder one for a drafter to notice — a missing
   * entity is an absence someone eventually looks for, while **extra geometry
   * looks like the drawing**: plausible linework, in a plausible place, on a
   * sheet nobody has seen the original of.
   *
   * ⚠ The test is **"would the source have painted this pixel"**, not "did we
   * parse the element". `<defs>` parses and paints nothing and is not counted;
   * a rect behind an ignored `clip-path` paints only in part, and the part this
   * reader adds is counted here.
   *
   * Keyed by CAUSE — `clip-path`, `mask` — because "we ignored 3 clip paths"
   * is actionable and "3 overdrawn" is not.
   */
  overdrawn: Map<string, number>;
}

/** How each element type is drawn, once its transform is known. */
interface Ctx {
  /**
   * The font state INHERITED from ancestors, because SVG's `font-family` and
   * `font-size` cascade — a `<g font-family="Frutiger">` sets it for every
   * `<text>` inside it, and reading only the element's own attributes would
   * report the default font for most real files.
   *
   * ⚠ Carried the same way the transform is: spread into the child context at
   * each group, so nothing has to walk back up.
   */
  font?: string;
  fontSize?: string;
  /**
   * Family → the id of the text style an imported string lands in.
   *
   * ⚠⚠ **A FUNCTION, not the drawing.** The importer is pure and has no style
   * table; the caller holds one. This is the same choice `PlotContext` makes
   * for the same reason, and its comment says why: every consumer here takes
   * what it needs as a lambda.
   *
   * ⛔ **ABSENT means `<text>` stays unsupported, exactly as before.** So a
   * caller that cannot resolve a style gets today's behaviour rather than a
   * half-built entity, and this change cannot regress the existing path.
   */
  resolveStyle?: (family: string) => string;
  m: Mat;
  layer: string;
  nextId: () => EntityId;
  out: Entity[];
  layers: string[];
  unsupported: Map<string, number>;
  /** §13.2's second channel. A `Map`, so the spread in `walk` shares it. */
  skipped: Map<string, number>;
  /**
   * ⚠⚠ **BOXED, and a plain `number` here is a silent bug.** `walk` spreads the
   * context for every transform group — `const inner: Ctx = { ...ctx, m }` — so
   * a primitive counter is COPIED and every increment below the first group is
   * thrown away. `unsupported` never had this problem because a `Map` is a
   * reference and the spread shares it.
   *
   * ⚠ Written as a box rather than by hoisting the count out of `Ctx`, because
   * the count belongs with the other loss channel and separating them is how
   * the two stop being reported together.
   */
  approximated: { count: number };
  /** §13.2's fourth channel. A `Map`, so the spread in `walk` shares it. */
  overdrawn: Map<string, number>;
  /**
   * The clips in force, outermost first.
   *
   * ⚠ **A LIST, because clipping NESTS by intersection.** A clipped `<g>`
   * holding a clipped child shows only what both admit, and applying the regions
   * in turn is that intersection without a polygon-boolean anywhere.
   */
  clips: readonly ClipRegion[];
  /** Every `<clipPath>` in the document, by id. Built once before the walk. */
  clipPaths: ReadonlyMap<string, XmlNode>;
  /**
   * Inherited `visibility`. ⚠ A `visibility="hidden"` ancestor can be overridden
   * by a descendant's `visibility="visible"`, which `display="none"` cannot —
   * so this is carried rather than treated as a stop.
   */
  hidden: boolean;
}

/**
 * ⚠⚠ **THE RAW READER — a unit suffix is IGNORED here, deliberately, and there
 * are exactly two callers.**
 *
 * The ROOT's `width`/`height`, and an `opacity`. ⛔ **The root is the one place
 * where ignoring `mm` is RIGHT**: §8.1 makes a drawing's units the drafter's
 * business rather than the file's, so `width="210mm"` states the page it was
 * drawn for, not the size Draft should give the geometry. `opacity` has no unit
 * at all. **Everything that is a LENGTH goes through `len` instead.**
 *
 * ⚠ The same suffix means two different things depending on where it sits, and
 * that distinction is what a later tidy-up is most likely to erase.
 */
const num = (v: string | undefined, fallback = 0): number => {
  if (v === undefined) return fallback;
  const m = /^\s*([+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?)/.exec(v);
  return m ? Number(m[1]) : fallback;
};

/**
 * The absolute CSS/SVG units, in user units. **Fixed ratios, decidable from the
 * value alone** — which is exactly what separates them from `em`, `ex` and `%`,
 * whose meaning needs a font or a viewport this reader does not have.
 */
const ABSOLUTE: Readonly<Record<string, number>> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

/**
 * Lengths whose unit this reader cannot resolve, by cause.
 *
 * ⚠ Keyed by the UNIT rather than lumped together: a drafter told *"2 lengths in
 * %"* knows what to look at, and *"2 unresolved lengths"* tells them nothing
 * they can act on.
 */
/**
 * ⛔⛔ **`mask` USED TO BE A BARE STRING LITERAL HERE.**
 *
 * In no constant, exported by nothing, pinned by no test — **one typo from
 * reporting a cause nobody would ever see again**, while every neighbouring
 * cause was pinned. `overdrawnVocabulary.test.ts` now refuses a bare literal
 * anywhere in `src/io/`.
 */
export const SVG_OVERDRAWN = {
  /** A `mask` this reader does not apply, so the element arrives unmasked. */
  mask: "mask",
} as const;

export const SVG_LENGTH_UNRESOLVED = {
  /** `%` — needs the viewport this element is measured against. */
  percent: "length (%)",
  /** `em` — needs the computed font size. */
  em: "length (em)",
  /** `ex` — needs the font's x-height. */
  ex: "length (ex)",
  /** A suffix that is not a unit this reader knows at all. */
  unknown: "length (unit)",
} as const;

/**
 * ⛔⛔ **A LENGTH, WITH ITS UNIT HONOURED — `10mm` is not 10.**
 *
 * This used to read the number and drop the suffix, so `<rect width="10mm">`
 * arrived **10 user units wide instead of 37.795** — a silent 3.78x scale error
 * in a program whose whole job is that a measured number is true. ⚠ **A filled-in
 * clip is visible as a shape; a wrong scale is visible only if you measure.**
 *
 * ⚠ The absolute units are applied because they are fixed ratios. `em`, `ex` and
 * `%` are REPORTED and left as the bare number, on `objectBoundingBox`'s terms:
 * guessing a font size or a viewport would place geometry confidently at the
 * wrong size, which is worse than saying so.
 */
function len(v: string | undefined, ctx: Ctx, fallback = 0): number {
  if (v === undefined) return fallback;
  const m = /^\s*([+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?)\s*([a-zA-Z%]*)/.exec(v);
  if (!m) return fallback;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  if (unit === "") return n;
  const factor = ABSOLUTE[unit];
  if (factor !== undefined) return n * factor;
  if (unit === "%") over(ctx, SVG_LENGTH_UNRESOLVED.percent);
  else if (unit === "em") over(ctx, SVG_LENGTH_UNRESOLVED.em);
  else if (unit === "ex") over(ctx, SVG_LENGTH_UNRESOLVED.ex);
  else over(ctx, SVG_LENGTH_UNRESOLVED.unknown);
  return n;
}

/**
 * The numbers in a whitespace/comma separated list, or **null if any token is
 * not a number**.
 *
 * ⚠⚠ **The null is the entire point, and it is what `.match(/number/g)` cannot
 * express.** Matching numbers out of a string cannot fail — it just returns
 * fewer of them, and the caller has no way to tell a short list from a broken
 * one. That silence is what let a malformed `transform` shift its arguments
 * onto the wrong axis and a `points` list drop an orphan coordinate.
 *
 * ⚠ `svgPath.ts` already had the right shape — a real tokeniser returning null
 * on a non-number — so this is the sibling's design, not a new one. The three
 * number-readers in this directory now agree.
 */
function numberList(raw: string): number[] | null {
  const toks = raw.split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const tok of toks) {
    if (!/^[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?$/.test(tok)) return null;
    out.push(Number(tok));
  }
  return out;
}

/** Is this attribute absent, or a number this reader can use? */
function numeric(v: string | undefined): boolean {
  return v === undefined || /^\s*[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?\s*(px|pt|mm|cm|in|%|em)?\s*$/.test(v);
}

/**
 * `0,0 10,0 10,10` → points, or **null when the list is broken**.
 *
 * ⚠ Broken means a non-numeric token or an ODD number of coordinates. The old
 * reader matched numbers out of the string and silently dropped a trailing
 * orphan, so `points="0,0 10,10 20"` imported as a two-point line and reported
 * nothing — the same silence as the transform above, from the same idiom.
 */
function readPoints(raw: string): Point[] | null {
  const n = numberList(raw);
  if (n === null || n.length % 2 !== 0) return null;
  const out: Point[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push({ x: n[i], y: n[i + 1] });
  return out;
}

/**
 * `transform="translate(2 3) rotate(45)"` as one matrix.
 *
 * Applied LEFT TO RIGHT, which is SVG's order: the leftmost is the outermost,
 * so the rightmost acts first on the geometry.
 */
export function parseTransform(
  raw: string | undefined,
  /** Called with each function this parser could not use, and why. */
  onRejected?: (fn: string, why: "malformed" | "unknown") => void,
): Mat {
  if (!raw) return IDENTITY;
  let m = IDENTITY;
  const fn = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  for (let t = fn.exec(raw); t; t = fn.exec(raw)) {
    const a = numberList(t[2]);
    /**
     * ⚠⚠ **A BAD ARGUMENT USED TO VANISH AND LET THE NEXT ONE TAKE ITS PLACE.**
     *
     * The arguments were collected by matching NUMBERS across the whole list, so
     * a token that was not a number was simply not matched — and every later
     * argument shifted one position left. `translate(bogus,3)` produced output
     * byte-identical to `translate(3,0)`: **a y-translation silently became an
     * x-translation**, the import reported nothing, and the drawing was in the
     * wrong place while looking entirely correct. That is worse than a dropped
     * shape, because there is no absence for a drafter to notice.
     *
     * ⚠ **Counting the arguments does NOT fix it**, which is why this tokenises
     * instead: `translate(5)` is legal SVG meaning `translate(5,0)`, so a count
     * cannot tell one legal argument from two arguments with one broken.
     *
     * ⚠ Verified against every SVG on this machine before changing: the
     * tokeniser and the old regex agree on all 95 transform functions and 187
     * `points` attributes in 83 real files, so this rejects nothing real.
     */
    if (a === null) {
      onRejected?.(t[1], "malformed");
      continue;
    }
    const RAD = Math.PI / 180;
    let step: Mat | null = null;
    switch (t[1]) {
      case "translate":
        step = { a: 1, b: 0, c: 0, d: 1, e: a[0] ?? 0, f: a[1] ?? 0 };
        break;
      case "scale":
        step = { a: a[0] ?? 1, b: 0, c: 0, d: a[1] ?? a[0] ?? 1, e: 0, f: 0 };
        break;
      case "rotate": {
        const r = (a[0] ?? 0) * RAD;
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        const rot: Mat = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
        // The three-argument form rotates ABOUT A POINT, which is a translate
        // either side of the rotation rather than a different rotation.
        // Rotating ABOUT A POINT is a translate to the origin, the rotation,
        // and a translate back — in that order, which in this convention reads
        // outermost-last.
        step =
          a.length >= 3
            ? compose(
                compose({ a: 1, b: 0, c: 0, d: 1, e: -a[1], f: -a[2] }, rot),
                { a: 1, b: 0, c: 0, d: 1, e: a[1], f: a[2] },
              )
            : rot;
        break;
      }
      case "matrix":
        if (a.length >= 6) step = { a: a[0], b: a[1], c: a[2], d: a[3], e: a[4], f: a[5] };
        break;
      case "skewX":
        step = { a: 1, b: 0, c: Math.tan((a[0] ?? 0) * RAD), d: 1, e: 0, f: 0 };
        break;
      case "skewY":
        step = { a: 1, b: Math.tan((a[0] ?? 0) * RAD), c: 0, d: 1, e: 0, f: 0 };
        break;
      default:
        // ⚠ An unknown function is UNSUPPORTED rather than broken — the file is
        // well formed and names something this reader does not implement. It was
        // silently ignored before, which is the same silence in a different
        // channel. `matrix` with fewer than six arguments falls through to
        // `step` staying null below and is malformed, not unknown.
        onRejected?.(t[1], "unknown");
        break;
    }
    // ⚠ `compose(a, b)` applies **a first**. SVG's `transform="T S"` means
    // T(S(p)) — the RIGHTMOST acts first — so each step read goes on the front
    // of what has been accumulated, not the back. Reversed, a `translate` after
    // a `scale` is itself scaled, which imports a drawing in the wrong place and
    // looks like a units problem.
    if (step) m = compose(step, m);
  }
  return m;
}

/** Is this matrix a similarity — rotation, uniform scale, optional mirror? */
export function isSimilarity(m: Mat): boolean {
  const dot = m.a * m.c + m.b * m.d;
  const lenX = Math.hypot(m.a, m.b);
  const lenY = Math.hypot(m.c, m.d);
  const scale = Math.max(lenX, lenY, 1e-12);
  return Math.abs(dot) < 1e-9 * scale * scale && Math.abs(lenX - lenY) < 1e-9 * scale;
}

/**
 * Read an SVG document into entities.
 *
 * `nextId` is the drawing's, so imported entities carry real handles rather than
 * ones that would collide on paste — the same contract `dxfImport` has.
 */
export function importSvg(
  text: string,
  nextId: () => EntityId,
  resolveStyle?: (family: string) => string,
): SvgImportResult | null {
  const root = parseXml(text);
  if (!root || root.name !== "svg") return null;

  const make = (m: Mat, ids: () => EntityId): Ctx => ({
    // ⚠ Threaded from the caller. Absent -> `<text>` stays unsupported.
    resolveStyle,
    m,
    layer: "0",
    nextId: ids,
    out: [],
    layers: [],
    unsupported: new Map(),
    skipped: new Map(),
    approximated: { count: 0 },
    overdrawn: new Map(),
    hidden: false,
    clips: [],
    clipPaths: index,
  });

  /**
   * ⚠ Every `<clipPath>` in the document, found BEFORE the walk, because a
   * `clip-path` may reference a definition that appears later in the file — and
   * SVG explicitly allows that. Resolving as we go would apply a clip or not
   * depending on document order, which is the kind of difference nobody would
   * think to test.
   */
  const index = new Map<string, XmlNode>();
  (function collect(node: XmlNode): void {
    for (const child of node.children) {
      if (child.name === "clipPath" && child.attrs.id) index.set(child.attrs.id, child);
      collect(child);
    }
  })(root);

  const base = rootTransform(root);
  let m = base;
  /**
   * ⚠⚠ **THE ROOT'S OWN `transform`, WHICH WAS DROPPED.**
   *
   * `walk` applies each CHILD's transform, so the root `<svg>`'s own — legal in
   * SVG 2 — reached nothing. The identical `translate(50 0)` moved a drawing
   * when it sat on a `<g>` and did nothing on the root: **a placement error with
   * no channel, which is the shape a drafter cannot see.**
   */
  m = compose(
    parseTransform(root.attrs.transform, () => {}),
    m,
  );

  if (base.f === 0 && base.e === 0 && !root.attrs.viewBox && root.attrs.height === undefined) {
    /**
     * ⚠⚠ **NO viewBox AND NO height: THE FLIP HAD NOTHING TO FLIP ABOUT.**
     *
     * `rootTransform` fell back to `height = 0`, which flips about `y = 0` and
     * puts **the whole drawing below the axis** — the exact outcome that
     * function's own comment calls wrong. Prose describing the failure the code
     * beneath it performs.
     *
     * ⚠ The viewport is genuinely unknown here, so the flip is taken about the
     * CONTENT's own extent instead: a throwaway pass measures where the geometry
     * lands, and the real pass is built to put its bottom edge on the axis —
     * which is what a viewBox would have produced. **The pass is thrown away
     * rather than translated afterwards**, so no entity is built twice and
     * `nextId` is never consumed by a measurement.
     */
    let probeIds = 0;
    const probe = make(m, () => `svg-probe-${++probeIds}` as EntityId);
    walk(root, probe);
    let lowest = Infinity;
    for (const e of probe.out) for (const q of pointsOf(e)) lowest = Math.min(lowest, q.y);
    if (Number.isFinite(lowest)) m = { ...m, f: m.f - lowest };
  }

  const ctx = make(m, nextId);
  walk(root, ctx);
  return {
    entities: ctx.out,
    layers: ctx.layers,
    unsupported: ctx.unsupported,
    skipped: ctx.skipped,
    approximated: ctx.approximated.count,
    overdrawn: ctx.overdrawn,
  };
}

/** Every point an entity was built from, for the extent probe above. */
function pointsOf(e: Entity): readonly Point[] {
  const any = e as unknown as { vertices?: Point[]; center?: Point; at?: Point; start?: Point; end?: Point };
  if (any.vertices) return any.vertices;
  const out: Point[] = [];
  for (const q of [any.center, any.at, any.start, any.end]) if (q) out.push(q);
  return out;
}

/**
 * The root transform: the viewBox, and the Y FLIP.
 *
 * ⚠ **Flipped about the viewBox's own vertical extent**, so the drawing arrives
 * with its top edge at the top and its origin where the viewBox's BOTTOM-LEFT
 * corner was. Flipping about y = 0 instead would be just as "correct" and would
 * put every drawing below the axis, which is not where anybody left it.
 */
function rootTransform(root: XmlNode): Mat {
  const box = (root.attrs.viewBox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const [minX, minY, , height] = box.length === 4 ? box : [0, 0, 0, num(root.attrs.height, 0)];
  // y' = (minY + height) - y  ⇒  a flip and a shift, as one matrix.
  return { a: 1, b: 0, c: 0, d: -1, e: -minX, f: minY + height };
}

function walk(node: XmlNode, ctx: Ctx): void {
  for (const child of node.children) {
    // The CHILD's own transform acts first, then everything it is nested in.
    // ⚠ A transform this parser cannot use is REPORTED rather than quietly
    // becoming the identity. A malformed one leaves the element in the wrong
    // place, which is the loss a drafter is least able to spot.
    const m = compose(
      parseTransform(child.attrs.transform, (fn, why) =>
        why === "malformed" ? skip(ctx, `transform ${fn}()`) : count(ctx, `transform ${fn}()`),
      ),
      ctx.m,
    );
    // ⚠ Font state inherits with the transform: SVG cascades `font-family` and
    // `font-size`, so a `<g font-family="Frutiger">` sets it for every `<text>`
    // inside. An element's own attribute wins over what it inherited.
    const inner: Ctx = {
      ...ctx,
      m,
      font: child.attrs["font-family"] ?? ctx.font,
      fontSize: child.attrs["font-size"] ?? ctx.fontSize,
    };

    /**
     * ⚠⚠ **NOT PAINTED BY ANY VIEWER, AND THEREFORE NOT IMPORTED.**
     *
     * `display="none"`, `style="display:none"` and `opacity="0"` all imported
     * identically to a visible element — **the file says do not show this and it
     * arrived**. §13.2's test is "would the source have painted this pixel", and
     * for all three the answer is no.
     *
     * ⚠ Nothing is reported. This is not `overdrawn` once it is fixed — that
     * channel is for what Draft DID draw — and it is not a loss either, because
     * the drawing does not contain it. **A count here would fire on every
     * export from the AI authoring application with a hidden layer**, which §13.2
     * calls a warning a drafter learns to ignore.
     */
    const style = child.attrs.style ?? "";
    if (child.attrs.display === "none" || /(^|[;\s])display\s*:\s*none/.test(style)) continue;
    if (num(child.attrs.opacity, 1) === 0 || /(^|[;\s])opacity\s*:\s*0(\D|$)/.test(style)) continue;
    /**
     * ⚠ `visibility` is INHERITED and overridable, unlike `display`: a hidden
     * group with a `visibility="visible"` child shows that child. So it is
     * carried in the context and re-read at each level rather than short-
     * circuiting the walk.
     */
    const vis = child.attrs.visibility;
    if (vis === "hidden" || vis === "collapse") inner.hidden = true;
    else if (vis === "visible") inner.hidden = false;

    /**
     * ⚠⚠ **AN IGNORED `clip-path` OR `mask` IS THE FOURTH CHANNEL'S OWN CASE.**
     *
     * Neither is applied — real clipping is separate work — so the element
     * arrives whole and Draft draws what the page does not show. **Counted
     * where it is ignored rather than where the definition sits**, because one
     * `<clipPath>` used by forty elements is forty elements drawn too large.
     */
    const clipRef = child.attrs["clip-path"];
    if (clipRef) {
      const region = resolveClip(clipRef, m, inner);
      // ⚠ A region that resolved is APPLIED and reports nothing; one that did
      // not stays an `overdrawn` entry, named by the reason. A shrinking count
      // must mean fixed, never stopped looking.
      if (region) inner.clips = [...inner.clips, region];
    }
    if (child.attrs.mask) over(inner, SVG_OVERDRAWN.mask);
    /**
     * ⚠ Markers are GEOMETRY a viewer paints — arrowheads on a leader are
     * linework a drafter needs — and none of it arrives. That is a loss and it
     * says so. **Patterns are not reported beside them**: a pattern is PAINT,
     * this reader imports no paint at all, and reporting pattern fills while a
     * flat `fill` goes unmentioned would imply flat fills arrive.
     */
    for (const a of ["marker", "marker-start", "marker-mid", "marker-end"]) {
      if (child.attrs[a]) {
        count(inner, "marker");
        break;
      }
    }

    if (child.name === "switch") {
      /**
       * ⚠⚠ **A `<switch>` PAINTS ONE CHILD; this reader painted them all AND
       * reported the switch as a loss.** Both halves were wrong at once: the
       * alternatives arrived as overlapping geometry, and a `switch` was
       * counted in `unsupported` beside content that had in fact been imported.
       *
       * ⚠ The first child with no requirement this reader cannot meet is taken.
       * `systemLanguage` is not evaluated — there is no locale to test against
       * at import — so the first branch wins, which is what a viewer with no
       * matching language does too.
       */
      const chosen = child.children.find(
        (c) => !c.attrs.requiredFeatures && !c.attrs.requiredExtensions,
      );
      if (chosen) {
        if (!inner.hidden) element(chosen, inner);
        if (!STOPS_DESCENT.has(chosen.name)) walk(chosen, inner);
      }
      continue;
    }

    if (child.name === "g" || child.name === "svg") {
      // ⚠ **A GROUP BECOMES A LAYER when it is named**, because that is what a
      // layer IS in the two editors that write SVG a drafter is likely to be
      // holding: the AI authoring application and Inkscape both express layers as a
      // named `<g>`. An unnamed group is just a transform and contributes no layer.
      const name = child.attrs["inkscape:label"] ?? child.attrs.label ?? child.attrs.id;
      if (name) {
        inner.layer = name;
        if (!ctx.layers.includes(name)) ctx.layers.push(name);
      }
      walk(child, inner);
      continue;
    }
    if (DEFINITIONS.has(child.name)) continue;
    // ⚠ Hidden by an ancestor, but still DESCENDED INTO — a child may set
    // `visibility="visible"` and be painted inside a hidden group.
    if (!inner.hidden) element(child, inner);
    /**
     * ⚠ `<text>` is counted once and NOT descended into. Descending reported
     * `{text: 1, tspan: 3}` — **four losses for one string** — which is the same
     * error as counting show-operators instead of strings: a `tspan` is part of
     * the text already counted, not an independent loss.
     */
    if (!STOPS_DESCENT.has(child.name)) walk(child, inner);
  }
}

function element(node: XmlNode, ctx: Ctx): void {
  const a = node.attrs;
  const p = (x: number, y: number): Point => applyToPoint(ctx.m, { x, y });
  const add = (e: Entity | null): void => {
    emit(e, ctx);
  };

  switch (node.name) {
    case "line": {
      if (!numeric(a.x1) || !numeric(a.y1) || !numeric(a.x2) || !numeric(a.y2)) {
        skip(ctx, "line");
        return;
      }
      /**
       * ⚠⚠ **A ZERO-LENGTH LINE IS KEPT, and the first version of this change
       * dropped it — wrongly.** `dxfImport.ts` guards the degenerate case with
       * "an object a drafter can select and never see", and I carried that rule
       * across without checking that the semantics carried with it. They do not:
       * an SVG line of zero length with `stroke-linecap="round"` **draws a
       * visible dot**, so dropping it loses marks that are on the page.
       *
       * ⚠ Two of this file's own tests caught it, because they use a zero-length
       * line as a POINT PROBE to check where a transform lands. The sibling
       * question finds real defects, and this is the case where the answer was
       * that the sibling is right about DXF and wrong about SVG.
       */
      add(makeLine(ctx.nextId(), p(len(a.x1, ctx), len(a.y1, ctx)), p(len(a.x2, ctx), len(a.y2, ctx)), ctx.layer));
      return;
    }

    case "rect": {
      const x = len(a.x, ctx);
      const y = len(a.y, ctx);
      const w = len(a.width, ctx);
      const h = len(a.height, ctx);
      // ⚠ Zero is a legal no-op in SVG and says "draw nothing"; a NEGATIVE or
      // non-numeric one is an error in SVG's own terms. Only the second is a
      // broken record, so only the second is reported — a rule that fired on
      // both would fire on well-formed files.
      if (!(w > 0) || !(h > 0)) {
        if (w < 0 || h < 0 || !numeric(a.width) || !numeric(a.height)) skip(ctx, "rect");
        return;
      }
      // ⚠ ROUNDED corners are dropped to square ones and REPORTED. Honouring
      // them means four arcs and four lines in a polyline's bulges, which is a
      // real feature rather than a line of code — and a silently square corner
      // on a drawing that had rounded ones is a change nobody is told about.
      if (len(a.rx, ctx) > 0 || len(a.ry, ctx) > 0) count(ctx, "rounded rectangle corners");
      add(
        makePolyline(
          ctx.nextId(),
          [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)].map((q) => ({ ...q, bulge: 0 })),
          true,
          ctx.layer,
        ),
      );
      return;
    }

    case "circle": {
      const r = len(a.r, ctx);
      if (!(r > 0)) {
        if (r < 0 || !numeric(a.r)) skip(ctx, "circle");
        return;
      }
      const centre = p(len(a.cx, ctx), len(a.cy, ctx));
      // Under a NON-uniform transform a circle is an ellipse, and saying so is
      // cheaper than being wrong: the radius vector is transformed and the two
      // axes compared.
      if (isSimilarity(ctx.m)) {
        const edge = p(len(a.cx, ctx) + r, len(a.cy, ctx));
        add(makeCircle(ctx.nextId(), centre, Math.hypot(edge.x - centre.x, edge.y - centre.y), ctx.layer));
      } else {
        add(ellipseUnder(ctx, len(a.cx, ctx), len(a.cy, ctx), r, r));
      }
      return;
    }

    case "ellipse": {
      const rx = len(a.rx, ctx);
      const ry = len(a.ry, ctx);
      if (!(rx > 0) || !(ry > 0)) {
        if (rx < 0 || ry < 0 || !numeric(a.rx) || !numeric(a.ry)) skip(ctx, "ellipse");
        return;
      }
      add(ellipseUnder(ctx, len(a.cx, ctx), len(a.cy, ctx), rx, ry));
      return;
    }

    case "polyline":
    case "polygon": {
      // ⚠ `points` reports its own breakage now: an odd coordinate count or a
      // non-numeric token used to drop silently, the same defect as the
      // transform above wearing different clothes.
      const raw = readPoints(a.points ?? "");
      if (raw === null) {
        skip(ctx, node.name);
        return;
      }
      const pts = raw.map((q) => p(q.x, q.y));
      if (pts.length < 2) {
        if (pts.length === 1) skip(ctx, node.name);
        return;
      }
      add(
        makePolyline(
          ctx.nextId(),
          pts.map((q) => ({ ...q, bulge: 0 })),
          node.name === "polygon",
          ctx.layer,
        ),
      );
      return;
    }

    case "path": {
      const d = a.d ?? "";
      /**
       * ⚠⚠ **"IT DREW NOTHING" CANNOT TELL YOU WHICH OF TWO THINGS HAPPENED**,
       * and until 2026-09-05 this branch reported neither.
       *
       * `d="M 10 10"` is a legal lone move that draws nothing. `d="M 0 0 L
       * totally bogus Z"` is broken and also draws nothing. **Both return one
       * subpath with zero segments**, so nothing about the result separates
       * them — and a broken path therefore imported as a clean success.
       *
       * `parsePath` now says whether its scanner stopped early, which is the one
       * fact that distinguishes them. Verified against the 83 real SVGs on this
       * machine BEFORE the change landed: 166 `d` attributes, and the signal
       * fires on NONE of them.
       */
      let broken = false;
      const subs = parsePath(d, () => {
        broken = true;
      });
      if (broken) {
        skip(ctx, "path");
        // ⚠ The geometry BEFORE the bad token is still kept. `parsePath`'s
        // standing rule is that a path with one malformed command still has the
        // drawing before it, and reporting is not a reason to throw that away.
      }
      // An empty or absent `d` is legal and means "draw nothing", so it is not
      // reported — the distinction is whether the file asked for geometry.
      if (subs.length === 0) {
        if (!broken && d.trim() !== "") skip(ctx, "path");
        return;
      }
      for (const sub of subs) emitSubPath(sub, ctx);
      return;
    }

    case "text": {
      /*
       * ⚠⚠ **NO RESOLVER MEANS TODAY'S BEHAVIOUR, EXACTLY.** The caller supplies
       * one only when it holds a style table, so a caller that cannot resolve a
       * style gets the old unsupported count rather than a half-built entity —
       * which is what makes this change unable to regress the existing path.
       */
      if (!ctx.resolveStyle) {
        count(ctx, node.name);
        return;
      }
      
      // ⚠ `<tspan>`s carry their own runs, and `STOPS_DESCENT` means the walk
      // never reaches them — so the content is gathered here rather than lost.
      const content = textIn(node).replace(/\s+/g, " ").trim();
      if (!content) {
        // An empty `<text>` is a record this importer could not READ, not one it
        // declines to support: `skipped`, not `unsupported`.
        skip(ctx, "text");
        return;
      }
      
      const sizeAttr = a["font-size"] ?? ctx.fontSize;
      const size = len(sizeAttr, ctx);
      if (!(size > 0)) {
        skip(ctx, "text");
        return;
      }
      
      /*
       * ⚠ The HEIGHT is transformed, not taken raw — the same technique the
       * circle uses for its radius: a vector of the font's size is put through
       * the matrix and measured. A `<g transform="scale(2)">` doubles the text
       * with everything else, and reading `font-size` directly would not.
       */
      const x = len(a.x, ctx);
      const y = len(a.y, ctx);
      const at = p(x, y);
      const up = p(x, y - size);
      const right = p(x + size, y);
      const height = Math.hypot(up.x - at.x, up.y - at.y);
      if (!(height > 0)) {
        skip(ctx, "text");
        return;
      }
      const rawRot = Math.atan2(right.y - at.y, right.x - at.x);
      const rotation = Math.abs(rawRot) < 1e-9 ? 0 : rawRot;

      /*
       * ⚠⚠ **A NON-SIMILARITY SHEARS TEXT, AND DRAFT'S TEXT CANNOT SHEAR.** SVG
       * allows `scale(2 1)` on a string; §8.2's text has one height and one
       * rotation. It arrives at the right place and the right size, and the
       * squash is gone — which is the THIRD loss channel's definition exactly:
       * geometry that arrived, but not as the file drew it.
       */
      if (!isSimilarity(ctx.m)) ctx.approximated.count++;

      // `text-anchor` is SVG's spelling of §8.2's horizontal justification.
      const anchor = (a["text-anchor"] ?? "").trim();
      const hAlign = anchor === "middle" ? "center" : anchor === "end" ? "right" : "left";
      const baseline = (a["dominant-baseline"] ?? "").trim();
      const vAlign =
        baseline === "middle" || baseline === "central"
          ? "middle"
          : baseline === "hanging" || baseline === "text-before-edge"
            ? "top"
            : baseline === "text-after-edge" || baseline === "ideographic"
              ? "bottom"
              : "baseline";

      /*
       * ⚠ The family is the element's own or the one it INHERITED — `font-family`
       * cascades in SVG. Empty is legitimate: the file named no font, and the
       * resolver decides what that lands in rather than this guessing.
       */
      const family = (a["font-family"] ?? ctx.font ?? "").trim();
      add(
        makeText(ctx.nextId(), at, content, height, ctx.layer, {
          rotation,
          styleId: ctx.resolveStyle(family),
          hAlign,
          vAlign,
        }),
      );
      return;
    }
    case "image":
    case "use":
      // ⚠ Dropped and REPORTED rather than approximated. §13.2's rule for a lossy
      // import is the DXF writer's read backwards: each loss on its own line, and
      // a clean file reports nothing. Text is the one worth wanting — see the
      // gap §13.2 records, and what would clear it.
      count(ctx, node.name);
      return;

    default:
      /**
       * ⚠⚠ **A CURATED LIST, NOT A BLANKET COUNT, AND THE DIFFERENCE IS THE
       * WHOLE DESIGN.** `<defs>`, `<title>`, `<desc>`, `<style>`, `<script>`,
       * the gradients and the filter primitives draw nothing, and counting them
       * would fire a warning on very nearly every real SVG — which §13.2 says is
       * a warning a drafter learns to ignore, and therefore worse than none.
       *
       * These are the elements that WOULD have put marks on the page. Measured
       * across 83 real SVGs on this machine, exactly two element names outside
       * the handled set draw anything, so this list is short by observation
       * rather than by optimism.
       */
      if (DRAWS_SOMETHING.has(node.name)) count(ctx, node.name);
      return;
  }
}

/**
 * ⚠⚠ **DEFINITIONS: parsed, never painted where they are written.**
 *
 * `mask`, `pattern` and `marker` were absent from this list and **their contents
 * arrived on the sheet as visible linework.** A mask is never painted at all; a
 * pattern tiles inside a fill; a marker repeats at every vertex. **None of the
 * three appears once at its own coordinates**, which is exactly what importing
 * the definition produced.
 *
 * ⚠ `<defs>` was always here and is the control: it proves the mechanism works,
 * and is why the fix is three names rather than new code.
 */
const DEFINITIONS = new Set(["defs", "symbol", "clipPath", "mask", "pattern", "marker"]);

/**
 * Elements counted once, whose children are part of the same thing.
 *
 * ⚠ Descending into `<text>` counted its `tspan`s as separate losses. See `walk`.
 */
const STOPS_DESCENT = new Set(["text"]);

/**
 * Elements this reader does not build, that a viewer would nonetheless paint.
 *
 * ⚠ `tspan` and `textPath` STAY here even though the `{text: 1, tspan: 3}`
 * double-count is fixed. The fix is `STOPS_DESCENT`, not this list: inside a
 * `<text>` they are never reached, and **outside one they are an element
 * somebody put in a drawing and this reader ignores.** Removing them would trade
 * one wrong count for a silent drop.
 *
 * ⚠ `switch` is NOT here. It was, and it was counted as a loss beside branches
 * that had in fact been imported — see `walk`.
 */
const DRAWS_SOMETHING = new Set(["tspan", "textPath", "foreignObject", "altGlyph"]);

/**
 * §13.2's fourth channel: this arrived and the source does not show it.
 *
 * ⚠ A separate function for the same reason as `skip`: choosing the wrong
 * channel should be a visible edit rather than a changed argument. And the
 * direction matters more here than anywhere — `unsupported` tells a drafter to
 * go and redraw something, `overdrawn` tells them to go and DELETE something.
 */
const over = (ctx: Ctx, what: string): void => {
  ctx.overdrawn.set(what, (ctx.overdrawn.get(what) ?? 0) + 1);
};

/**
 * Turn a `clip-path="url(#id)"` into a region, or report why it could not be.
 *
 * ⚠⚠ **The `<clipPath>`'s children go through `element()` — the importer
 * itself — rather than through a second shape parser.** A separate one would
 * agree on the day it was written; a `<clipPath>` holding a shape the importer
 * handles and the clip builder does not is a clip applied with the WRONG
 * boundary, which is worse than not clipping at all.
 *
 * ⚠ The probe consumes throwaway ids, on `rootTransform`'s reason: entity ids
 * must not depend on how many clip paths a file happened to contain.
 */
/**
 * The `clip-rule` this element states, if any.
 *
 * ⚠⚠ **`clip-rule` is a PER-SHAPE, INHERITABLE property, not an attribute of
 * `<clipPath>`.** It may sit on the clip path and be inherited, or on each child
 * individually, and `style="clip-rule:evenodd"` says it as loudly as the
 * attribute does. Returning `undefined` for "did not say" is what lets a child
 * override its parent without a sentinel meaning two things.
 */
function clipRuleOf(n: XmlNode): string | undefined {
  const attr = n.attrs["clip-rule"];
  if (attr) return attr.trim();
  const styled = /(^|[;\s])clip-rule\s*:\s*([a-zA-Z-]+)/.exec(n.attrs.style ?? "");
  return styled?.[2];
}

function resolveClip(ref: string, m: Mat, ctx: Ctx): ClipRegion | null {
  const id = /^\s*url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)\s*$/.exec(ref)?.[1];
  const node = id ? ctx.clipPaths.get(id) : undefined;
  if (!node) {
    over(ctx, SVG_CLIP_UNSUPPORTED.missing);
    return null;
  }
  /**
   * ⚠ `objectBoundingBox` scales the clip to the element's own bounds, which
   * this reader does not compute — and guessing would place a boundary
   * confidently in the wrong place. Reported through the channel rather than
   * described in a comment, so it is counted where it happens.
   */
  if (node.attrs.clipPathUnits === "objectBoundingBox") {
    over(ctx, SVG_CLIP_UNSUPPORTED.units);
    return null;
  }

  let ids = 0;
  const probe: Ctx = {
    ...ctx,
    // The clipPath's own transform, then the referencing element's space.
    m: compose(parseTransform(node.attrs.transform, () => {}), m),
    out: [],
    clips: [],
    nextId: () => `svg-clip-${++ids}` as EntityId,
  };
  /**
   * ⛔⛔ **ONE CHILD IS ONE SHAPE, and its subpaths are decided TOGETHER.**
   *
   * A `<path d="M outer Z M inner Z">` reaches this reader as two polylines, and
   * unioning them was the defect: the frame's hole was filled in and a line
   * across the window survived whole. Grouping the entities each child produced
   * keeps the subpaths together, so the shape's own `clip-rule` can decide
   * between them — while different children are still UNIONED, which is what SVG
   * says a `<clipPath>` of several elements means.
   */
  const inherited = clipRuleOf(node);
  const shapes: ClipShape[] = [];
  let refused = 0;
  let unknown = 0;
  for (const child of node.children) {
    const from = probe.out.length;
    element(child, { ...probe, m: compose(parseTransform(child.attrs.transform, () => {}), probe.m) });
    const rule = clipRuleOf(child) ?? inherited ?? "nonzero";
    if (rule !== "nonzero" && rule !== "evenodd") unknown++;
    const loops: Point[][] = [];
    for (const e of probe.out.slice(from)) {
      const loop = loopOf(e);
      if (loop) loops.push(loop);
      else refused++;
    }
    if (loops.length > 0) shapes.push({ loops, evenOdd: rule === "evenodd" });
  }
  if (refused > 0) over(ctx, SVG_CLIP_UNSUPPORTED.shape);
  /**
   * ⚠ A rule this reader does not know is REPORTED rather than guessed at, on
   * `objectBoundingBox`'s terms: it falls back to `nonzero`, which is the SVG
   * default and the likeliest right answer, and says so rather than letting a
   * confident wrong boundary through in silence.
   */
  if (unknown > 0) over(ctx, SVG_CLIP_UNSUPPORTED.rule);
  // ⚠ An EMPTY clipPath clips everything away, per SVG. That is not a failure
  // and must not be reported as one — but a clipPath whose shapes were all
  // refused is a failure, and the two are told apart above rather than by the
  // shape count.
  if (shapes.length === 0 && refused > 0) return null;
  return { shapes };
}

/**
 * Every character of text under `node`, its `<tspan>`s included.
 *
 * ⚠⚠ **`STOPS_DESCENT` holds `text`, so the walk never reaches a `<tspan>`** —
 * and that is deliberate, because descending counted `{text: 1, tspan: 3}` as
 * FOUR losses for one string. The content still has to be gathered, so it is
 * gathered here rather than by loosening a rule that exists for a good reason.
 *
 * ⚠ Concatenated in document order, which is the order they are painted in.
 */
function textIn(node: XmlNode): string {
  return (node.text ?? "") + node.children.map(textIn).join("");
}

const count = (ctx: Ctx, what: string): void => {
  ctx.unsupported.set(what, (ctx.unsupported.get(what) ?? 0) + 1);
};

/**
 * §13.2's second channel: this record was BROKEN, not unrepresentable.
 *
 * ⚠ Deliberately a separate function rather than a flag on `count`, so that
 * choosing the wrong channel is a visible edit rather than a changed argument.
 */
const skip = (ctx: Ctx, what: string): void => {
  ctx.skipped.set(what, (ctx.skipped.get(what) ?? 0) + 1);
};

/** An ellipse under the current transform, exact when that is a similarity. */
function ellipseUnder(ctx: Ctx, cx: number, cy: number, rx: number, ry: number): Entity | null {
  const centre = applyToPoint(ctx.m, { x: cx, y: cy });
  const xEnd = applyToPoint(ctx.m, { x: cx + rx, y: cy });
  const yEnd = applyToPoint(ctx.m, { x: cx, y: cy + ry });
  const ax = { x: xEnd.x - centre.x, y: xEnd.y - centre.y };
  const ay = { x: yEnd.x - centre.x, y: yEnd.y - centre.y };
  const lx = Math.hypot(ax.x, ax.y);
  const ly = Math.hypot(ay.x, ay.y);
  if (!(lx > 0) || !(ly > 0)) return null;
  // §5.6's ellipse is a MAJOR axis and a ratio, so the longer of the two
  // transformed radii is the major one — and taking the shorter would produce a
  // ratio above 1, which that section's own invariant forbids.
  const major = lx >= ly ? ax : ay;
  const ratio = lx >= ly ? ly / lx : lx / ly;
  return makeEllipse(ctx.nextId(), { center: centre, major, ratio }, ctx.layer);
}

/**
 * One subpath, as the §5 entities it is made of.
 *
 * ⚠ **A subpath is not one entity.** A path of three lines and a curve is a
 * polyline AND a spline in Draft, because §5 has no single entity that is
 * "whatever this stretch happens to be". They are emitted in order, so what
 * arrives is the same picture made of things a drafter can edit — which is what
 * §13.2's "curves map onto §5's entities" means and is the reason a run of
 * straight segments becomes ONE polyline rather than a spline through them.
 */
/**
 * ⚠⚠ **THE ONE DOOR EVERY ENTITY LEAVES BY, so no shape can forget the clip.**
 *
 * Adding a `clip-path` check at each `push` would have covered the shapes that
 * existed when it was written. This module has already been caught once by that
 * shape of mistake — `<mask>`, `<pattern>` and `<marker>` were missing from a
 * list that `<defs>` was in — and the answer there was the same: one place that
 * decides, not one decision per case.
 *
 * ⚠ Clips are applied in TURN, outermost first, which is their intersection.
 */
function emit(e: Entity | null, ctx: Ctx): void {
  if (!e) return;
  let held: Entity[] = [e];
  for (const region of ctx.clips) {
    const next: Entity[] = [];
    for (const candidate of held) {
      const cut = clipEntity(candidate, region);
      if (cut.kind === "keep") {
        next.push(candidate);
      } else if (cut.kind === "drop") {
        // Nothing: the source does not show this, so Draft does not draw it.
      } else if (cut.kind === "unclippable") {
        /**
         * ⚠ Kept AND reported. Dropping it would lose geometry the drawing
         * shows; keeping it silently is the `overdrawn` defect this work
         * exists to remove. The entry names the shape so the count still
         * means "look here".
         */
        over(ctx, SVG_CLIP_UNSUPPORTED.shape);
        next.push(candidate);
      } else {
        if (cut.approximated) ctx.approximated.count++;
        for (const run of cut.runs) {
          next.push(
            makePolyline(
              ctx.nextId(),
              run.map((q) => ({ x: q.x, y: q.y, bulge: 0 })),
              false,
              ctx.layer,
            ),
          );
        }
      }
    }
    held = next;
    if (held.length === 0) return;
  }
  for (const kept of held) ctx.out.push(kept);
}

function emitSubPath(sub: SubPath, ctx: Ctx): void {
  const p = (q: Point): Point => applyToPoint(ctx.m, q);
  let cursor = sub.start;
  /** Straight segments accumulate here until something curved interrupts. */
  let run: Point[] = [sub.start];

  const flushRun = (closed: boolean): void => {
    if (run.length < 2) {
      run = [cursor];
      return;
    }
    const world = run.map(p);
    if (world.length === 2 && !closed) {
      emit(makeLine(ctx.nextId(), world[0], world[1], ctx.layer), ctx);
    } else {
      emit(
        makePolyline(
          ctx.nextId(),
          world.map((q) => ({ ...q, bulge: 0 })),
          closed,
          ctx.layer,
        ),
        ctx,
      );
    }
    run = [cursor];
  };

  for (const seg of sub.segs) {
    if (seg.kind === "line") {
      run.push(seg.to);
      cursor = seg.to;
      continue;
    }
    flushRun(false);
    if (seg.kind === "cubic") {
      emit(cubicSpline(cursor, seg, ctx), ctx);
    } else {
      arcOrSample(cursor, seg, ctx);
    }
    cursor = seg.to;
    run = [cursor];
  }
  // A closed subpath's final leg back to the start is implicit in SVG and
  // explicit in §5.2's `closed` flag, so the run is flushed AS closed rather
  // than by adding a segment nobody wrote.
  flushRun(sub.closed && run.length > 2);
}

/**
 * A cubic bézier as §5.8's spline, through `sampleBSpline`.
 *
 * A cubic bézier IS a degree-3 B-spline with knots [0,0,0,0,1,1,1,1] — that is
 * not an approximation, it is the same curve written the other way — so the
 * evaluator `dxfImport` already uses takes it unchanged. What IS an
 * approximation is storing the result as fit points, and that is the decision
 * quoted at the top of this file rather than a new one.
 */
function cubicSpline(from: Point, seg: Extract<PathSeg, { kind: "cubic" }>, ctx: Ctx): Entity {
  /**
   * ⛔⛔ **PRESERVED since 2026-09-03, and this function said why before it
   * could be.** Its own note already read: *"a cubic bézier IS a degree-3
   * B-spline with knots [0,0,0,0,1,1,1,1] — that is not an approximation, it is
   * the same curve written the other way. What IS an approximation is storing
   * the result as fit points, and that is the decision quoted at the top of this
   * file rather than a new one."*
   *
   * That decision was §5.8's refusal of control-vertex curves, reversed by ruling
   * on the DXF measurement. So the loss this file identified exactly, and could
   * only report, simply stops: **every bézier in every SVG now arrives as the
   * curve the file drew.**
   *
   * ⚠ The CONTROL POINTS go through `ctx.m`, not the samples. An affine map of a
   * Bézier is the Bézier through the mapped controls — exact, and the same
   * reasoning `project.ts` uses for a transform.
   */
  const controls = [from, seg.c1, seg.c2, seg.to].map((q) => applyToPoint(ctx.m, q));
  const knots = [0, 0, 0, 0, 1, 1, 1, 1];
  /**
   * ⚠ `points` is still filled, and is the sampled polyline. It is NOT a second
   * source of truth — no geometry path reads it once `nurbs` is set — but it
   * means anything reading the stored JSON without knowing about `nurbs` gets a
   * curve rather than an empty one.
   */
  const world = sampleBSplineWithin(
    { degree: 3, controls, knots },
    defaultSampleTolerance({ degree: 3, controls, knots }),
  ).points;
  return makeSpline(
    ctx.nextId(),
    { points: world, closed: false },
    ctx.layer,
    { degree: 3, controls, knots },
  );
}

/**
 * An elliptical arc: exact when it is CIRCULAR under a similarity, sampled
 * otherwise.
 *
 * ⚠ **The circular case is not a special case for its own sake** — it is what a
 * rounded rectangle is made of, and rounded rectangles are most of the arcs in
 * most SVG files. A true ELLIPTICAL arc under a general transform is left
 * sampled and reported; what would clear it is the endpoint-to-centre
 * parameterisation of SVG's appendix plus §5.6's start/end params, which is real
 * work for a case a drafter meets far less often.
 */
function arcOrSample(from: Point, seg: Extract<PathSeg, { kind: "arc" }>, ctx: Ctx): void {
  const circular = Math.abs(seg.rx - seg.ry) < 1e-9;
  const solved = circular ? arcCentre(from, seg) : null;
  if (solved && isSimilarity(ctx.m)) {
    const c = applyToPoint(ctx.m, solved.centre);
    const s = applyToPoint(ctx.m, from);
    const e = applyToPoint(ctx.m, seg.to);
    const radius = Math.hypot(s.x - c.x, s.y - c.y);
    if (radius > 0) {
      // ⚠ **SVG's sweep flag is about ITS frame, and the Y flip reverses it.**
      // A positive sweep means increasing angle in SVG's y-down coordinates; a
      // flip turns increasing into decreasing, so the arc Draft stores runs the
      // other way round. `isMirrored` is what asks that question of whatever
      // transform stack the element actually sits under.
      const ccw = seg.sweep !== isMirrored(ctx.m);
      const a0 = Math.atan2(s.y - c.y, s.x - c.x);
      const a1 = Math.atan2(e.y - c.y, e.x - c.x);
      emit(
        makeArc(
          ctx.nextId(),
          {
            center: c,
            radius,
            startAngle: ccw ? a0 : a1,
            endAngle: ccw ? a1 : a0,
          },
          ctx.layer,
        ),
        ctx,
      );
      return;
    }
  }
  /**
   * ⚠⚠ **This was reported through `unsupported`, and that is the wrong
   * channel.** §13.2 separates them because a drafter acts differently on each:
   * `unsupported` is what did NOT arrive, `approximated` is geometry that DID
   * arrive but not as the file drew it. An elliptical arc under a
   * non-similarity transform arrives — sampled. Calling it unsupported told the
   * drafter something was missing when it was there and inexact.
   *
   * ⚠ Found on 2026-09-03 when preserving béziers left `approximated` with no
   * user in this importer at all. **A channel with nothing routed to it is a
   * question worth asking**, and the answer here was that its one real case had
   * been filed under the other heading all along.
   */
  ctx.approximated.count++;
  const pts = sampleArc(from, seg).map((q) => applyToPoint(ctx.m, q));
  if (pts.length >= 2) {
    emit(makeSpline(ctx.nextId(), { points: pts, closed: false }, ctx.layer), ctx);
  }
}

/**
 * SVG's endpoint parameterisation, converted to a centre one (spec F.6.5).
 *
 * ⚠ **Written out in full rather than approximated**, because the first version
 * of this file sampled the arc's CHORD — a straight line between its endpoints —
 * which looks like sampling and is a lie about the geometry. An arc that imports
 * as its own chord is worse than one that refuses.
 *
 * Returns null when the endpoints coincide (SVG says such an arc is omitted
 * entirely) or a radius is zero (SVG says it is a straight line).
 */
export function arcCentre(
  from: Point,
  seg: Extract<PathSeg, { kind: "arc" }>,
): { centre: Point; rx: number; ry: number; theta: number; sweep: number } | null {
  const { to, rotation: phi, largeArc, sweep } = seg;
  let { rx, ry } = seg;
  if (!(rx > 0) || !(ry > 0)) return null;
  if (Math.abs(from.x - to.x) < 1e-12 && Math.abs(from.y - to.y) < 1e-12) return null;

  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;

  // ⚠ **Radii too small to reach are SCALED UP**, which is the specification's
  // rule rather than an error: a file may name radii that cannot span its own
  // endpoints, and SVG says to grow them until they just can. Refusing instead
  // would drop geometry every browser draws.
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const k = Math.sqrt(lambda);
    rx *= k;
    ry *= k;
  }

  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(num / den, 0));
  const cx1 = (factor * rx * y1) / ry;
  const cy1 = (-factor * ry * x1) / rx;

  const centre = {
    x: cos * cx1 - sin * cy1 + (from.x + to.x) / 2,
    y: sin * cx1 + cos * cy1 + (from.y + to.y) / 2,
  };

  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const a = Math.acos(Math.min(1, Math.max(-1, dot / (len || 1))));
    return ux * vy - uy * vx < 0 ? -a : a;
  };
  const sx = (x1 - cx1) / rx;
  const sy = (y1 - cy1) / ry;
  const ex = (-x1 - cx1) / rx;
  const ey = (-y1 - cy1) / ry;
  const theta = angle(1, 0, sx, sy);
  let delta = angle(sx, sy, ex, ey) % (2 * Math.PI);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;

  return { centre, rx, ry, theta, sweep: delta };
}

/**
 * The TRUE arc as points — the ellipse evaluated, not its chord.
 *
 * The density is per-quadrant rather than fixed, so a 20° fillet costs four
 * points and a near-full ellipse gets enough to look round.
 */
function sampleArc(from: Point, seg: Extract<PathSeg, { kind: "arc" }>): Point[] {
  const c = arcCentre(from, seg);
  if (!c) return [from, seg.to];
  const cos = Math.cos(seg.rotation);
  const sin = Math.sin(seg.rotation);
  const steps = Math.max(4, Math.ceil((Math.abs(c.sweep) / (Math.PI / 2)) * 6));
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = c.theta + (c.sweep * i) / steps;
    const ex = c.rx * Math.cos(t);
    const ey = c.ry * Math.sin(t);
    out.push({ x: c.centre.x + cos * ex - sin * ey, y: c.centre.y + sin * ex + cos * ey });
  }
  return out;
}
