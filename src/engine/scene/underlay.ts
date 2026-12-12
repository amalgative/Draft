import type { Point } from "../geometry/vec";
import type { XClip } from "./xclip";

/**
 * The UNDERLAY entity (spec.md §7.5b).
 *
 * "A sheet of paint you trace over, held as one object." It is a reference to an
 * external file like §7.5's xref — the paint stays in the other file and the
 * drawing holds a pointer, a placement and a clip.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE A MEASUREMENT RULED OUT THE ALTERNATIVE.** A dense
 * architectural PDF imports as **177,015 entities and 418,611 vertices**, and
 * Draft holds ~7,000 on screen at 30 fps. Seven thousand is 4% of one sheet, and
 * the lightest cover sheet in the measured set runs at 8.9 fps. §7.5b records
 * that it cannot be encoded away either: of a 56.9 MB sheet, 82% is inherent to
 * having 177,015 entities at 337 bytes each. **The count is the problem, so the
 * fix has to change the count** — which is why this holds no geometry at all.
 *
 * ⚠⚠ **THERE IS NO RASTER FIELD HERE, AND THAT IS LOAD-BEARING.** `amdr.ts`
 * serialises every entity as `JSON.stringify(e)` over the whole object, so any
 * field holding page paint would be written into the drawing file. An
 * `ImageBitmap` would go in as `{}` — silently broken on reload — and an
 * `ImageData` would go in as its `Uint8ClampedArray` expanded to one JSON key
 * per byte, turning a 1000x1000 page into millions of numbered keys in a file
 * that is supposed to hold a pointer. **The cache lives in a WeakMap beside the
 * renderer**, on `flattenCache`'s model: keyed on the entity, holding ONE scale,
 * thrown away when the entity is. That is the §7.5b trade stated as a data
 * structure — a pan is a blit, a zoom is the expensive operation.
 *
 * ⚠ **This module imports nothing from `entity.ts`**, on `tableEntity.ts`'s
 * model, so the switches there can call into it without closing a cycle.
 */

/**
 * Where an underlay's paint comes from.
 *
 * ⚠ **Deliberately NOT `XrefSource`**, though §7.5b says an underlay "clips,
 * detaches and reloads exactly as an xref does". Two of that type's five fields
 * could only ever hold one value here: `mode` distinguishes attach from overlay,
 * which is a rule about what happens when a reference is nested, and `via` is
 * the nesting chain. **An underlay cannot nest** — nothing inside a PDF page can
 * attach anything — so reusing the type would put two fields on every underlay
 * whose value is a permanent lie and which some later reader would switch on.
 * What is genuinely shared is `path`, `status` and `problem`, and those are here
 * spelled the same way so the panel reads them the same way.
 */
export interface UnderlaySource {
  /** The path as given, and what RELOAD re-reads. */
  path: string;
  /**
   * Which PAGE of the file, 1-based.
   *
   * ⚠ **The one field with no xref analogue**, and the reason this type exists
   * rather than a narrowed `XrefSource`. A drawing set arrives as one PDF and a
   * drafter traces sheet A-101 out of forty; attaching "the file" without saying
   * which page would make the common case unreachable.
   */
  page: number;
}

/**
 * ⚠⚠ **THERE IS NO `status` AND NO `problem` HERE, AND THEY WERE REMOVED RATHER
 * THAN NEVER WRITTEN.**
 *
 * The first version copied §7.5's `XrefSource` vocabulary — `"loaded" |
 * "unresolved"` plus the error text — and it was decorative: **the only code in
 * the tree that ever wrote `"unresolved"` was six test files.** An underlay whose
 * PDF moved went on claiming it was loaded, with no error text anywhere, and the
 * first surface to report it would have been a panel reading `loaded` beside a
 * visibly empty frame.
 *
 * ⚠ **The deeper fault is that it was a fact about the WORLD frozen into a
 * DOCUMENT.** A drawing saved while a file server was down would reopen claiming
 * `unresolved` after the file returned, and one saved healthy would reopen
 * claiming `loaded` after the file was deleted. **A stored status cannot be
 * stale if there is no stored status.**
 *
 * ⚠⚠ **And §7.5 is not the precedent it looks like.** An xref probes at OPEN
 * because it MUST — its content *is* the drawing and there is nothing to render
 * until the file is read. **An underlay does not have to**: its placeholder draws
 * with no reader at all. Copying the behaviour would have loaded pdf.js for any
 * drawing containing an underlay, spending the whole +10%-to-+0.63% saving that
 * the dynamic `import()` seam exists for — **for a field nobody had asked to
 * see.** The two cases only look alike; the constraint underneath differs.
 *
 * Whether a page can be read is asked of the reader, at the moment somebody
 * needs the answer, and is never written down.
 *
 * ⚠ **No `SCHEMA_VERSION` bump.** `EntityRow.data` is a `z.string()` blob parsed
 * with a cast, so a file written before this carries the two fields and comes
 * back with them untouched — measured, not assumed: `skipped=0` and the source
 * intact. They are inert, and §17.8's "a file from a newer build comes back out
 * intact" holds in this direction too.
 */

export interface UnderlayEntityFields {
  readonly type: "underlay";
  source: UnderlaySource;
  /** Where the page's lower-left corner lands. */
  at: Point;
  rotation: number;
  /**
   * A UNIFORM scale factor.
   *
   * ⚠ **Uniform on purpose, and recorded as a choice rather than a limit.**
   * §7.4's `BlockScale` was widened to per-axis on 2026-09-05 because its
   * narrowing had been justified by a blocker that had since gone, and the
   * comment there is worth not repeating: the honest form of this decision is
   * what would change it. An underlay is scaled to make a KNOWN DIMENSION on the
   * page measure correctly, which is one number; a second axis is only wanted
   * for an anisotropic scan, and nobody has measured one. **If that measurement
   * arrives this widens, and the raster blit is the only code that cares.**
   */
  scale: number;
  /**
   * The page's size in its own units, recorded at attach.
   *
   * ⚠ **A FACT, not a cache**, and the difference matters. A block reference's
   * `cachedBounds` exists because the headless entity module has no definition
   * table; this exists because the entity module cannot open a PDF **and neither
   * can anything else when the file is missing.** An underlay whose source has
   * gone unresolved must still bound, pick, plot and draw its placeholder in the
   * right place — a drawing whose xref server is down does not rearrange itself.
   * Storing the size is what makes the unresolved case behave.
   */
  size: { width: number; height: number };
  /**
   * §7.5b's FADE: 0 is invisible, 1 is full contrast. Recessive by default.
   *
   * "Traced linework must be readable ON the thing being traced. An underlay at
   * full contrast makes the drafter's own geometry the harder of the two to
   * see, which inverts the purpose."
   *
   * ⚠ **The fade PLOTS too** (PM ruling, 2026-09-06): what you see is what you
   * get, and plotting a background at full contrast would make the plot differ
   * from the screen in exactly the direction that matters. Turning an underlay
   * off for a plot is §7.1's LAYER plot flag, which is where a drafter already
   * looks — there is deliberately no per-underlay no-plot flag, because a second
   * mechanism for one intent is how two settings start disagreeing.
   */
  fade: number;
  /**
   * Is the page REFLECTED across its own Y axis?
   *
   * ⚠⚠ **This field exists because MIRROR would otherwise be silently wrong,
   * and §7.4's `BlockScale` comment records exactly that defect having shipped.**
   * Draft read DXF's uniform scale and applied it to both axes, so "76
   * references across two of the three real drawings are mirrors — `-1/1` — and
   * every one arrived ROTATED instead of reflected, silently." A placement of
   * `at` + `rotation` + a POSITIVE uniform `scale` cannot express a reflection,
   * so `mirrorEntity` would have had a choice between refusing, doing nothing,
   * and producing a rotation that looks plausible and is wrong. **One boolean
   * removes the choice.**
   *
   * ⚠ **A boolean is COMPLETE, which is why it is not a signed scale.** Every
   * orientation-reversing isometry of the plane is a reflection, and every
   * reflection factors as one flip about the page's Y axis followed by a
   * rotation — so `mirrored` and `rotation` together reach every mirrored
   * placement there is. A second signed axis would be a redundant encoding of
   * the same set, and two encodings of one state is how two of them disagree.
   *
   * ABSENT MEANS NOT MIRRORED, stored sparsely like every optional field on
   * `EntityBase`, so an ordinary underlay's row does not mention it.
   *
   * ⚠ When set, `at` is where the page's lower-RIGHT corner lands — the flip is
   * applied before the rotation, in page space, so the origin corner is the one
   * that moves.
   */
  mirrored?: boolean;
  /**
   * The clipping boundary, in the PAGE's own coordinates.
   *
   * §7.5's `XClip` reused whole, and stored in page space for exactly the reason
   * a block reference's is stored in definition space: MOVE, ROTATE and SCALE
   * carry it without any of them being told it exists, because the clip goes
   * through the same map as the paint it clips. World space would have meant a
   * new case in each per-type transform switch, and the fourth one added later
   * would be the one that forgot.
   */
  clip?: XClip;
}

/** §7.5b: recessive by default. */
export const DEFAULT_UNDERLAY_FADE = 0.5;

/** The four corners of the page in PAGE coordinates, before placement. */
export function pageCorners(size: { width: number; height: number }): Point[] {
  return [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: size.width, y: size.height },
    { x: 0, y: size.height },
  ];
}

/**
 * A point in PAGE coordinates, placed into the world.
 *
 * The placement is `at + R(rotation) . scale . F . p`, with `F` the flip about
 * the page's Y axis that `mirrored` selects. **The flip is innermost**, which is
 * what makes `mirrored` a property of the page rather than of the world: a
 * mirrored underlay that is then rotated stays mirrored.
 */
export function placePagePoint(
  e: Pick<UnderlayEntityFields, "at" | "rotation" | "scale" | "mirrored">,
  p: Point,
): Point {
  const c = Math.cos(e.rotation);
  const s = Math.sin(e.rotation);
  const x = (e.mirrored ? -p.x : p.x) * e.scale;
  const y = p.y * e.scale;
  return { x: e.at.x + x * c - y * s, y: e.at.y + x * s + y * c };
}

/**
 * A WORLD point back into PAGE coordinates — `placePagePoint` inverted.
 *
 * ⚠ Extraction needs this and nothing else does yet: `PdfSheet.countIn` and
 * `extractIn` take a rectangle in the PAGE's own units, and a drafter rubber-bands
 * one in the world.
 */
export function unplacePagePoint(
  e: Pick<UnderlayEntityFields, "at" | "rotation" | "scale" | "mirrored">,
  p: Point,
): Point {
  const c = Math.cos(e.rotation);
  const s = Math.sin(e.rotation);
  const dx = p.x - e.at.x;
  const dy = p.y - e.at.y;
  // R(-rotation), then undo the scale, then the flip — which is its own inverse.
  const x = (dx * c + dy * s) / e.scale;
  const y = (-dx * s + dy * c) / e.scale;
  return { x: e.mirrored ? -x : x, y };
}

/**
 * The page-space rectangle covering a world-space one.
 *
 * ⚠⚠ **On a ROTATED underlay this is LARGER than what the drafter drew, and
 * that is a stated limitation rather than a bug to find later.** `countIn` and
 * `extractIn` take an axis-aligned rectangle in page coordinates; a world
 * rectangle over a rotated page is not axis-aligned there, so this is its
 * enclosing box. The consequence is that a rotated underlay extracts a little
 * more than was rubber-banded.
 *
 * ⚠ **Deliberately NOT fixed by filtering the results back down to the world
 * rectangle**, tempting though that is: the cap is applied to what `countIn`
 * reports, so filtering afterwards would make the refusal name a number the
 * drafter would never have received. **A count that does not describe what you
 * get is the worse defect** — it is the one that makes a cap message unusable.
 * An underlay at rotation 0, which is every one placed square to the drawing,
 * is exact.
 */
export function pageRectOf(
  e: Pick<UnderlayEntityFields, "at" | "rotation" | "scale" | "mirrored">,
  a: Point,
  b: Point,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const corners = [
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ].map((q) => unplacePagePoint(e, q));
  const xs = corners.map((q) => q.x);
  const ys = corners.map((q) => q.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/**
 * Recover `rotation` and `mirrored` from the page's placed axis directions.
 *
 * ⚠ **The inverse of `placePagePoint`'s linear part, and it exists so that
 * MIRROR does not have to do trigonometry in `transform.ts`.** Reflecting the
 * three corners that define the frame and reading the placement back off them
 * is correct for any mirror axis without a case analysis — and, unlike a formula
 * for "the reflected rotation", it cannot be right for axis-aligned mirrors and
 * wrong for the rest, which is the shape of fixture blindness this codebase has
 * been bitten by repeatedly.
 *
 * `xdir` and `ydir` need not be normalised; only their directions are read.
 */
export function placementFromAxes(
  xdir: Point,
  ydir: Point,
): { rotation: number; mirrored: boolean } {
  // From the forward model: ydir is always R(rotation) . (0,1) = (-sin, cos),
  // untouched by the flip, so the rotation comes from it alone.
  const rotation = Math.atan2(-ydir.x, ydir.y);
  // ...and the flip is then the handedness of the pair, which is its cross
  // product: +1 unmirrored, -1 mirrored, whatever the rotation.
  return { rotation, mirrored: xdir.x * ydir.y - xdir.y * ydir.x < 0 };
}

/**
 * The page's four corners in WORLD coordinates, counter-clockwise from at.
 *
 * ⚠ **One function, six consumers** — bounds, hit-testing, crossing selection,
 * grips, the plot and the renderer all place the page through this. That is the
 * property `Drawing.displayed` states as a rule: what is drawn, what is bounded
 * and what is clicked cannot disagree. Placing the corners in each of six
 * switches is how the sixth one added later gets the rotation sign wrong, and
 * the resulting entity picks a hand's breadth from where it draws.
 */
export function placedCorners(
  e: Pick<UnderlayEntityFields, "at" | "rotation" | "scale" | "size" | "mirrored">,
): Point[] {
  return pageCorners(e.size).map((p) => placePagePoint(e, p));
}
