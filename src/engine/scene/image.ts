import type { Point } from "../geometry/vec";
import type { XClip } from "./xclip";

/**
 * §7.5c's raster IMAGE — a picture placed in a drawing.
 *
 * ⚠⚠ **A SEPARATE ENTITY RATHER THAN A WIDENED `underlay`, and the cost was
 * measured before it was chosen.** Adding a stub type to the `Entity` union and
 * counting what the compiler demanded gave **32 errors across 17 files** —
 * `transform.ts` 6, `gripEdit.ts` 4, `snap.ts` 2, `trim.ts` 2, `offset.ts` 2 —
 * against **8 non-test files** for making `UnderlaySource` discriminated. The
 * four-times-larger option was taken knowing the number.
 *
 * ⚠ The argument that won it: `rendererCensus`'s `satisfies Record<EntityType,
 * Case>` turns a new union member into a **compile error until every case
 * exists**. A cost that is loud beats a cost that is small, and a widened
 * underlay would have made `page` conditional in eight places where nothing
 * would have failed if one were missed.
 *
 * ## ⚠⚠ WHY THE PLACEMENT IS TWO VECTORS AND NOT ROTATION-PLUS-SCALE
 *
 * §20.4.80 stores `uvec` and `vvec`, and **two vectors carry rotation, per-axis
 * scale, shear AND reflection at once.** Decomposing them into an angle and a
 * uniform factor — which is what `underlay` holds, deliberately — would read a
 * sheared image and give back an unsheared one **with nothing to say so**.
 *
 * ⚠ So they are stored as the format stores them. ROTATE turns both, SCALE
 * scales both, MIRROR negates across the axis: every operation Draft has is a
 * linear map applied to two vectors, and none of them needs to know what the
 * pair decomposes to. **Holding the format's own algebra is what makes the
 * round trip lossless instead of merely plausible.**
 */
export interface ImageEntityFields {
  readonly type: "image";
  /**
   * Which definition this places — §20.4.81's `IMAGEDEF`, shared between
   * placements the way a block definition is.
   *
   * ⚠⚠ **NOT a path.** `underlay` carries its path on the entity, and an image
   * cannot: two `IMAGE`s of one file are **one definition and two placements**,
   * and flattening that would make RELOAD a per-placement operation and a moved
   * file a repair the drafter has to do once per copy.
   */
  definitionId: string;
  /** §20.4.80's `pt0` — where the image's lower-left corner lands. */
  at: Point;
  /**
   * The image's WHOLE width as a world vector — its bottom edge, from `at`.
   *
   * ⚠⚠ **§20.4.80 stores `uvec` PER PIXEL and the pixel count separately. This
   * stores the edge**, which is that vector times the count, and the conversion
   * happens once at the format boundary.
   *
   * ⚠ **The reason is that it makes the entity SELF-CONTAINED**, and the
   * alternative was found by trying it: per-pixel vectors mean every `bounds`,
   * `hitTest`, `grips` and `intersectsBox` call has to look up the definition's
   * pixel size — which is the BLOCK REFERENCE's problem, and `underlay`'s own
   * comment records why it refused to have it: *"an underlay whose source has
   * gone unresolved must still bound, pick, plot and draw its placeholder in the
   * right place. A drawing whose xref server is down does not rearrange
   * itself."* **An image whose file has moved must do the same.**
   *
   * ⚠ `u` and `v` together are the placement's whole linear part, so rotation,
   * per-axis scale, shear and reflection all survive without decomposition.
   */
  u: Point;
  /** The image's whole height as a world vector — its left edge, from `at`. */
  v: Point;
  /**
   * §20.4.80's `brightness`, `contrast` and `fade`, each 0–100.
   *
   * ⚠⚠ **All three, and `underlay` has only `fade`.** Carrying one and dropping
   * two would be a §13.2 loss on every image a drafter had adjusted, and the
   * cheapest way to avoid a loss is not to incur it.
   *
   * ⚠ Defaults are the format's: brightness 50, contrast 50, **fade 0** — an
   * image is NOT recessive by default, unlike an underlay, because it is
   * content rather than something being traced.
   */
  brightness: number;
  contrast: number;
  fade: number;
  /** §20.4.80's `displayprops` bit 1 — is the image drawn at all? */
  shown: boolean;
  /**
   * The clipping boundary in NORMALISED image space — `0,0` at `at`, `1,1` at
   * the far corner.
   *
   * ⚠ §7.5's `XClip` reused whole, and in the image's own space for the reason
   * an underlay's is in page space: MOVE, ROTATE and SCALE carry it without
   * being told it exists.
   *
   * ⚠⚠ **NORMALISED rather than in pixels, for the same reason `u` and `v` are
   * edge vectors**: §20.4.80 gives the boundary in pixel coordinates, and
   * holding it that way would make every clip test look up the definition's
   * pixel size — the lookup this entity is shaped to avoid. **Both conversions
   * happen at the format boundary and nowhere else.**
   *
   * ⚠ **`XClip.loop` is a `Point[]`, so §20.4.80's POLYGON boundary is native**
   * — established rather than assumed. A rectangular boundary is two corners in
   * the file and becomes a four-point loop here.
   *
   * ⛔ **`XClip` has NO inside/outside mode**, and §20.4.80's R2010+ `Clip mode`
   * does. An inverted clip is a §13.2 LOSS and must be reported, not silently
   * read as an ordinary one.
   */
  clip?: XClip;
}

/** §20.4.81's `IMAGEDEF` — one file, however many placements refer to it. */
export interface ImageDefinition {
  id: string;
  /** The path as given, and what RELOAD re-reads. */
  path: string;
  /** §20.4.81's `Imgsize` — the picture's size in PIXELS. */
  size: { width: number; height: number };
  /**
   * ⚠ Recorded at attach for the reason `UnderlayEntityFields.size` is: an image
   * whose file has gone must still bound, pick and plot in the right place. **A
   * drawing whose image server is down does not rearrange itself.**
   */
  loaded: boolean;
}

/** §20.4.80's defaults, which are the format's rather than Draft's. */
export const DEFAULT_IMAGE_BRIGHTNESS = 50;
export const DEFAULT_IMAGE_CONTRAST = 50;
export const DEFAULT_IMAGE_FADE = 0;

/**
 * The four corners of a placed image, in world space, anticlockwise from `at`.
 *
 * ⚠ Derived from `at`, `u` and `v` alone — **no definition lookup**, which is
 * the whole point of storing edge vectors rather than per-pixel ones. Never
 * cached, for §16.1's reason: a stored corner is a second copy of the placement
 * that the next edit can forget to update.
 */
export function imageCorners(e: ImageEntityFields): [Point, Point, Point, Point] {
  return [
    { x: e.at.x, y: e.at.y },
    { x: e.at.x + e.u.x, y: e.at.y + e.u.y },
    { x: e.at.x + e.u.x + e.v.x, y: e.at.y + e.u.y + e.v.y },
    { x: e.at.x + e.v.x, y: e.at.y + e.v.y },
  ];
}
