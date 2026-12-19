import type { Point } from "../geometry/vec";
import type { SurfaceFace } from "./surface";
import type { Point3 } from "../geometry/plane";
import { insetLoop, taperInset } from "./taper";
import { alignSections, stackRefusal } from "./loft";

/**
 * Parametric solids (spec.md §16.9, §16.10).
 *
 * **The parametric history IS the definition.** A solid is a primitive kind
 * with parameters, and its mesh is derived from that — never the other way
 * round. Nothing here stores triangles: they are regenerated on demand, which
 * is what makes a solid editable by grip and by the Properties palette, and what
 * lets a file be re-tessellated finer by a later build without loss (§16.9).
 *
 * This is also the same shape §3.10's dependency graph wants. A primitive
 * depends on nothing, so it is the easy case; an extrusion (§16.11) will depend
 * on its profile exactly as a dimension depends on the geometry it measures.
 */

/**
 * A point on a half-section: how far ALONG the axis, and how far OUT from it.
 *
 * `t` rather than `z` because the axis is no longer always vertical. A sphere and
 * a torus turn about Z; §16.11's REVOLVE turns about a line in the drawing plane,
 * and both are the same two numbers once the axis has a frame of its own.
 */
/**
 * ⚠⚠ **Branded so that the AXIAL and RADIAL coordinates cannot be swapped.**
 *
 * A revolved half-section carries two numbers that mean entirely different
 * things, and for the whole life of this type they were both `number` — so
 * `{t: p.r, r: p.t}` compiled, and so did every transposition downstream of it.
 * That is not hypothetical: the seam to the geometry kernel had exactly this bug
 * in `{x, y}` form, producing a solid of the right size, closed, and the wrong
 * shape, with nothing able to disagree.
 *
 * ⚠ The marker is REQUIRED, not optional. An optional marker leaves plain
 * `number` assignable to the brand and the whole construction evaporates
 * silently — which is worse than not doing it, because the type would look like
 * a guarantee.
 *
 * ⚠ And it is a string literal rather than a `unique symbol` deliberately.
 * `unique symbol` brands are nominal, so a `Radial` here and a `Radial` in the
 * geometry kernel would be unrelated types and Draft would have to IMPORT the
 * kernel's — coupling this file, which describes what a solid IS, to a package
 * that only matters when someone fillets one. A structural marker is identical
 * by shape across package boundaries with no import at all.
 */
export type Axial = number & { readonly __unit: "axial" };
export type Radial = number & { readonly __unit: "radial" };

export interface ProfilePoint {
  /** Distance ALONG the axis from its origin. */
  t: Axial;
  /** Distance OUT FROM the axis. Never negative after `orientedProfile`. */
  r: Radial;
}

/**
 * The one place a pair of raw numbers becomes a `ProfilePoint`.
 *
 * ⚠⚠ **The casts live here and nowhere else, and that is the entire discipline.**
 * A general-purpose `radial(n)` helper anyone may call is not a guard — it is a
 * cast with a nice name, and `radial(p.t)` compiles exactly as well as
 * `radial(p.r)`. Concentrating them means the unchecked step happens once, in a
 * function whose arguments say what they are, instead of at every site that
 * builds a section.
 *
 * ⚠⚠ **Named arguments, not positional, and that is not a style preference.**
 * The existing sections in this file are written `{r: …, t: …}` — radial FIRST —
 * while the natural positional order here is axial first. Converting nine of
 * those by position is exactly the transposition this whole type exists to
 * prevent, committed while doing the prevention. Named arguments make each
 * conversion mechanical and checkable by eye.
 *
 * ⚠ It still does NOT make construction safe: both parameters are numbers and a
 * caller can label them wrongly. What it makes safe is everything AFTERWARDS —
 * every conversion, comparison and mapping downstream, which is where the real
 * bug lived.
 */
export const profilePoint = (p: {
  readonly alongAxis: number;
  readonly outFromAxis: number;
}): ProfilePoint => ({
  t: p.alongAxis as Axial,
  r: p.outFromAxis as Radial,
});

/** Box: a rectangular prism, `length` along local X and `width` along local Y. */
export interface BoxParams {
  readonly kind: "box";
  length: number;
  width: number;
  height: number;
}

/**
 * Cylinder: a circular prism. `radius` in plan, `height` along local Z.
 *
 * The first CURVED solid, and the one that forces §16.9's tessellation
 * question: its edges are drawn faceted, but its bounds, its pick and its snaps
 * are computed from the true circle. Facets are a display artefact and must not
 * leak into anything a drafter measures.
 */
export interface CylinderParams {
  readonly kind: "cylinder";
  radius: number;
  height: number;
}

/**
 * Cone: a circular base tapering to `topRadius` (spec.md §16.10).
 *
 * `topRadius === 0` is a true cone and `> 0` a frustum — the **Top radius**
 * keyword, stored rather than baked, so a cone can become a frustum by editing
 * one parameter instead of being redrawn.
 */
export interface ConeParams {
  readonly kind: "cone";
  radius: number;
  topRadius: number;
  height: number;
}

/**
 * Pyramid: a regular `sides`-gon base tapering to `topRadius` (spec.md §16.10).
 *
 * `radius` is the CIRCUMradius — centre to vertex. The command's
 * Inscribed/Circumscribed keyword converts an apothem into one at input time, so
 * the stored parameter is a single unambiguous number rather than a number plus
 * a flag saying how to read it.
 */
export interface PyramidParams {
  readonly kind: "pyramid";
  sides: number;
  radius: number;
  topRadius: number;
  height: number;
}

/**
 * Wedge: a box cut diagonally — spec.md §16.10's "slopes down along its length
 * from the first corner". The high edge is at local −X, so a command that wants
 * the slope the other way rotates by π rather than storing a direction flag.
 *
 * The odd one out among the prisms: its top is an EDGE, not a loop, so it
 * cannot be swept from the base the way the four below are.
 */
export interface WedgeParams {
  readonly kind: "wedge";
  length: number;
  width: number;
  height: number;
}

/**
 * Extrusion: a closed 2D profile swept along local Z (spec.md §16.11).
 *
 * **The first solid that is an OPERATION rather than a primitive**, and the
 * shape §16.9 promised: it has inputs instead of dimensions, and its history —
 * "this profile, by this height" — IS the definition. `profileId` is the input,
 * and `loop` is a CACHE of the resolved profile that §3.10's graph refreshes
 * whenever the profile changes, exactly as a hatch caches its boundary loops and
 * a dimension caches its measurement.
 *
 * The cache is in the solid's LOCAL frame — relative to `at`, unrotated — so an
 * extrusion moves, turns and scales like every other solid rather than being a
 * special case in four transforms. `Drawing` re-derives it in the same frame,
 * which is what keeps the two from drifting apart.
 */
export interface ExtrusionParams {
  readonly kind: "extrusion";
  /**
   * The profile this solid is derived from. A plain id, not a reference — the
   * graph stores edges by id so they survive save and load (`plan.md` §3.11),
   * and `EntityId` is not imported here because `entity.ts` imports THIS module.
   */
  profileId: string;
  /**
   * The resolved profile, closed, in the solid's local frame. Regenerable from
   * `profileId`, and at a finer tolerance later — which is §16.9's promise that
   * a file can be re-tessellated without loss as long as its history is intact.
   */
  loop: Point[];
  height: number;
  /**
   * §16.11's **Direction**: how far the top slides in plan from the base, in the
   * solid's own local frame. ABSENT means straight up, which is every extrusion
   * made before this existed and most made since.
   *
   * A SHEAR, not a tilt, and the difference is the whole point: the base stays
   * exactly where the profile was drawn and the top translates, so the two ends
   * stay parallel and the same size. An orientation (§16.13) would move the base
   * too, which is not what a drafter naming a direction is asking for — and it
   * is why this could not simply reuse the tilt that landed with ROTATE3D.
   */
  slide?: Point;
  /**
   * §16.11's **Taper**: the angle, in radians, by which the section shrinks over
   * the height. Negative grows it.
   *
   * An ANGLE and not the offset it produces, because the offset depends on the
   * height and the height is a parameter a drafter can change afterwards —
   * PRESSPULL does exactly that. Stored as the angle, the draft stays the draft.
   *
   * Sparse, like `slide`: absent is a straight prism, and an extrusion that never
   * asked for a taper compares equal to one made before this existed.
   */
  taper?: number;
  /**
   * §16.11's BOUNDED AREA: this extrusion was made from a region a click fell
   * inside, not from an object.
   *
   * Present INSTEAD of a usable `profileId` — a region extrusion is detached in
   * exactly the sense `DETACHED_PROFILE` means, because there is no one object to
   * point at. That is not a shortcoming to be fixed later; it is what §7.6 found
   * out about pick-point boundaries and wrote down: "its boundary belongs to no
   * single entity, so associativity cannot be a lookup". So it is not a lookup
   * here either — the search is RE-RUN from the stored click, which is what makes
   * a massed room follow the wall that moved.
   *
   * The walls are not consumed, for the same reason §16.11 leaves a SWEEP's path
   * visible: they are drawing content in their own right, and a plan whose walls
   * vanished into the massing would be a plan destroyed by pressing it.
   */
  region?: RegionSource;
}

/**
 * Where a region extrusion came from: the click, and what to watch.
 *
 * Two fields that cannot be set independently of each other, so one object
 * rather than two sparse fields on the params — an extrusion carrying a pick
 * with no trigger list would look associative and never fire.
 */
export interface RegionSource {
  /**
   * The click, in the solid's own LOCAL frame — exactly as `loop` is, and for a
   * reason the world frame gets wrong. A region solid has no consumed profile
   * for a transform to carry along, so a click stored in WORLD coordinates stays
   * behind when the solid is moved, and the next regenerate drags the body back
   * onto the room it came from. Local, it travels with `at` for free and a solid
   * moved off its plan simply finds nothing there and keeps its last good shape.
   */
  pick: Point;
  /**
   * What a change to must re-run the search. A REGION rather than a list of
   * boundary objects — anything overlapping the area can change it — and
   * over-broad on purpose, exactly as §7.6's pick-point hatch is: a solid that
   * regenerates when it need not have costs nothing, and one that misses a
   * trigger is massing left standing where a wall used to be.
   */
  sourceIds: string[];
}

/**
 * The primitives that are ONE construction: a closed base loop swept to a top
 * loop scaled about the same centre. Scale 1 gives a prism, 0 an apex, anything
 * between a frustum — so a box, a cylinder, a cone and a pyramid differ only in
 * their base loop and that one number.
 *
 * Unified deliberately rather than written four times: a fix to the sweep —
 * winding, a negative height, cap fanning — has to reach all four, and four
 * near-copies is how one of them silently keeps the bug.
 */
export type RingPrimitive =
  | BoxParams
  | CylinderParams
  | ConeParams
  | PyramidParams
  | ExtrusionParams;

/**
 * Sphere: the first primitive that is not a sweep at all (spec.md §16.10).
 *
 * Its silhouette closes on itself, so there is no base loop to sweep and no top
 * loop to sweep it to. It is a surface of REVOLUTION — a half-section turned
 * about the vertical axis — which is the construction a torus wants too.
 */
export interface SphereParams {
  readonly kind: "sphere";
  radius: number;
}

/**
 * Torus: a tube of `tubeRadius` whose centreline is a circle of `radius`
 * (spec.md §16.10's "overall radius → tube radius").
 *
 * `radius` is centre-to-TUBE-CENTRE, as the conventional torus's is, so the body reaches
 * `radius + tubeRadius` and its hole is `radius − tubeRadius` across. The other
 * primitive that is a revolve, and the one with a HOLE — which is why plan
 * footprints have to be loops rather than a loop.
 */
export interface TorusParams {
  readonly kind: "torus";
  radius: number;
  tubeRadius: number;
}

/**
 * Revolution: a closed 2D profile turned a full circle about a line in its own
 * plane (spec.md §16.11).
 *
 * The second OPERATION solid, and it reuses everything EXTRUDE established — a
 * §3.10 edge to its profile, a consumed source, a cache re-derived in the solid's
 * own frame. What differs is only the frame: `at` is the axis ORIGIN and
 * `rotation` is the axis DIRECTION, so the section below is expressed relative to
 * the axis and is untouched by moving or turning the solid.
 *
 * The section crossing its own axis is refused at input (§16.11) — the result
 * would be self-intersecting and no mesh boolean could be trusted with it — so
 * `r` here is never negative.
 */
export interface RevolutionParams {
  readonly kind: "revolution";
  profileId: string;
  /**
   * The profile in AXIS-LOCAL coordinates: `t` along the axis from its origin,
   * `r` out from it. Closed, and cached exactly as an extrusion's loop is.
   */
  section: ProfilePoint[];
}

/**
 * Sweep: a closed 2D profile carried along a path (spec.md §16.11).
 *
 * The third operation solid, and the first with TWO inputs — a profile and a
 * path — which is where §3.10's graph starts earning its generality: the solid
 * declares two edges and the one recompute pass regenerates it when either end
 * moves. A per-feature observer would have needed a second mechanism here.
 *
 * **The path is NOT consumed.** §16.11 consumes the profile, and says nothing
 * about the path — and a path is usually drawing content in its own right: a
 * centreline, a route, a handrail. Leaving it visible is also what makes the
 * association reachable today, since editing it is the one way to watch the solid
 * follow without a source-edit state.
 */
export interface SweepParams {
  readonly kind: "sweep";
  profileId: string;
  pathId: string;
  /**
   * The profile in its own 2D frame, relative to its base point. When aligned,
   * `x` runs ACROSS the path and `y` out of the drawing plane.
   */
  section: Point[];
  /** Cached path stations in the solid's LOCAL frame, as an extrusion's loop is. */
  path: Point[];
  pathClosed: boolean;
  /** §16.11's Alignment: is the section turned perpendicular to the path? */
  aligned: boolean;
  /**
   * §16.11's **Base point**: which point of the profile rides the path.
   *
   * In the SECTION's own frame, and stored rather than folded into `section`
   * because the section is re-derived from the profile on every regenerate — an
   * offset baked into the cache would be lost the first time the profile moved,
   * and silently, which is the worst way for it to go.
   *
   * Absent means the profile's own base point, which is what §16.11's default is.
   */
  basePoint?: Point;
  /**
   * §16.11's **Scale**: the factor the section reaches at the END of the path,
   * interpolated from 1 at the start. A taper.
   *
   * Sparse, like every other optional here: absent is 1, and a sweep that never
   * asked for a taper stores nothing and compares equal to one made before this
   * existed.
   */
  scale?: number;
  /**
   * §16.11's **Twist**: the total angle, in radians, the section turns through
   * between the start of the path and its end.
   *
   * Rotation IN THE SECTION'S OWN 2D FRAME, which is what makes this one
   * parameter rather than two. Aligned, that frame is (across, up) about the
   * tangent, so the section spirals along the path; unaligned it is the flat
   * drawing plane, so the section spins about the vertical. Both are "the
   * section turns as it travels", and neither needed a second construction.
   */
  twist?: number;
  /**
   * An ALIGNED sweep's **roll**: the bearing, in radians, of the drawn profile's
   * axis that becomes the section's `x` (ACROSS the path), measured in the
   * solid's own frame from its local X. `section` already holds the profile read
   * along it; this is what the REGENERATE needs to read it the same way again.
   *
   * ⚠⚠ Why it exists (fix/066-tilted-followups, decided 2026-10-06). A section was
   * read off the profile's own plane axes, so:
   * - a profile drawn on a UCS turned 30° in its plane was swept ROLLED 30°,
   *   because the plane's X is not the frame's X (set here at creation to the
   *   UCS's in-plane angle);
   * - a sweep ROTATEd with its profile and path regenerated with its section
   *   rolled by the turn, because the profile turned and nothing else did;
   * - a sweep MIRRORED with them regenerated with its section the wrong hand
   *   round, because a reflection cannot be read off a reflected profile without
   *   knowing it was one (`mirrorPrimitive` sets `π − roll`).
   *
   * ABSENT IS 0, and on a sweep made before this existed with its body never
   * turned, 0 reads the section exactly as it always was. Unaligned sweeps
   * carry none: their section is placed flat in plan, unturned, as before.
   */
  roll?: number;
}

/**
 * One cross-section of a loft: which outline it came from, that outline, and how
 * high it sits.
 *
 * The three travel together rather than in parallel arrays because they are
 * per-section facts that must not fall out of step — and because a section whose
 * source has gone keeps its cached loop on its own, exactly as a whole detached
 * extrusion does, instead of shifting every later section down by one.
 */
export interface LoftSection {
  /**
   * The cross-section this ring is derived from. A plain id, for the reason
   * `ExtrusionParams.profileId` is one.
   */
  id: string;
  /** The resolved outline, closed, in the solid's local frame. */
  loop: Point[];
  /**
   * Height above the solid's own elevation — a DIMENSION, not a position.
   *
   * Captured from the section's elevation when the loft is made and thereafter
   * the solid's own parameter, exactly as an extrusion's `height` is: §6.4's
   * uniform SCALE scales it (a lofted block scaled 2× has to get taller), and
   * elevation is deliberately not scaled, so a height derived afresh from the
   * sources on every regenerate could not do both.
   */
  z: number;
}

/**
 * Loft: a solid through a stack of cross-sections (spec.md §16.11).
 *
 * The fourth operation solid, and the one that shows §3.10's graph was worth
 * generalising: a sweep declares two edges to its inputs, and a loft declares as
 * many as it has sections. Nothing in the graph, the recompute pass, the consumed
 * sources or the transforms needed a line for the difference.
 *
 * **Ruled only** — straight between one section and the next, which is what
 * §16.11 says ships. Smooth lofting wants a surface representation Draft does not
 * have (§16.17).
 */
export interface LoftParams {
  readonly kind: "loft";
  /** In the order they were picked; §16.11's "cross-sections in order". */
  sections: LoftSection[];
}

/**
 * §16.12's three operations, and §16.13's cut.
 *
 * **SLICE belongs here because a cut IS a boolean**: keeping one side of a plane
 * is intersecting the body with a half-space, which is why it produces the same
 * kind of thing — a mesh with a history — and why it needs no primitive of its
 * own. The kernel implements it that way too.
 */
export type BooleanOp = "union" | "subtract" | "intersect" | "slice";

/**
 * A cutting plane, in the solid's own local frame (§16.13's SLICE).
 *
 * The kept side is the one the normal points INTO, which is what makes **Both**
 * two ordinary slices with opposite normals rather than a third case.
 */
export interface CutPlane {
  /** Unit normal. */
  normal: Point3;
  /** Distance from the local origin along the normal. */
  offset: number;
}

/**
 * A triangle mesh in a solid's own local frame: flat xyz triples, and triangle
 * corner indices into them.
 *
 * PLAIN ARRAYS rather than the typed arrays a kernel hands back, because an
 * entity is saved with `JSON.stringify` (§13.1) and a `Float32Array` serialises
 * to an object with numeric keys that will not load back as an array.
 */
export interface MeshCache {
  verts: number[];
  tris: number[];
}

/**
 * Boolean: a solid made by combining others (spec.md §16.12).
 *
 * **The first solid whose cache is a MESH rather than a curve**, and §16.9 says
 * why that is not a retreat: "a boolean result is exact only to the tessellation
 * of its operands, and its faces are meshes with no memory of the curves that
 * produced them". Re-running it at a finer tolerance means regenerating the
 * OPERANDS finer and evaluating again — which the history here makes possible,
 * and which is exactly what the graph edge to each operand is for.
 *
 * The plan outline is cached beside the mesh because it cannot be recovered from
 * it cheaply or exactly: a cut cylinder's silhouette is neither operand's
 * outline, and the only thing that knows it is the kernel, which is asynchronous.
 * Both are in the solid's local frame, as every other operation solid's cache is.
 */
export interface BooleanParams {
  readonly kind: "boolean";
  op: BooleanOp;
  /**
   * The solids this was made from, in the order the operation reads them. A
   * SLICE has exactly one.
   */
  operandIds: string[];
  /**
   * SLICE's cutting plane, in this solid's own local frame — absent for the
   * other three operations, stored sparsely for the reason `elevation` is.
   *
   * In the LOCAL frame so that moving or turning a sliced body leaves the cut
   * where it was made, exactly as the mesh beside it does. A uniform SCALE
   * scales the offset with the body; a MIRROR reflects the normal.
   */
  plane?: CutPlane;
  /**
   * How many LEADING operands form the body being cut into.
   *
   * Only SUBTRACT distinguishes its operands — §16.12 prompts for the solids to
   * subtract *from* and then those to subtract, both plural, so each side is a
   * group that is unioned before the cut. Union and intersection treat every
   * operand alike and ignore this.
   *
   * Stored rather than assumed to be 1, because the recompute pass has to make
   * the same split the command made: a boolean that re-evaluated with a
   * different grouping would quietly become a different body on the next edit.
   */
  targets: number;
  mesh: MeshCache;
  /** The result's plan outline — loops, since a cut body can have holes. */
  plan: Point[][];
}

/**
 * Fillet: a solid whose edges have been rounded (spec.md §16.13).
 *
 * ⚠⚠ **A filleted box is not a box, so it cannot stay one** — its edges are no
 * longer the intersections of its faces, and every consumer that derives an edge
 * from `length`/`width`/`height` would be describing a body that is not there.
 * Like `boolean` it caches a MESH; unlike `boolean` it keeps the parameters that
 * produced it, because a fillet has two a drafter will want to change.
 *
 * ⚠ `sourceId` and `radius` are kept for the same reason `BooleanParams` keeps
 * `operandIds`: re-running at a finer tolerance means regenerating from the
 * SOURCE, and a fillet whose radius could not be edited would make the drafter
 * undo back past it to change a number. The source is consumed, not erased —
 * exactly as a boolean's operands are — so it is still there to regenerate from.
 *
 * ⚠ The plan outline is cached beside the mesh because it cannot be recovered
 * from the source's: rounding an edge changes the silhouette, which is the whole
 * visible point of the operation.
 */
export interface FilletParams {
  readonly kind: "fillet";
  /** The solid this was made from. Consumed, so still present to regenerate from. */
  sourceId: string;
  /** ⚠ In drawing units, not a fraction — §16.13's limit is an absolute length. */
  radius: number;
  mesh: MeshCache;
  /** The result's silhouette. Loops, since a filleted body can have holes. */
  plan: Point[][];
}

/**
 * Chamfer: a solid whose edges have been bevelled flat (spec.md §16.13).
 *
 * `fillet`'s shape, for `fillet`'s reasons: a chamfered box is not a box, so it
 * caches a MESH, and it keeps what produced it so the source can be chamfered
 * again rather than undone past.
 *
 * ⚠ **The selection is a BASE FACE and two distances**, because a two-distance
 * chamfer only means something relative to a face: `dBase` is measured across
 * `base` and `dOther` across each edge's other face. Swapping them is a
 * different body, so both are stored, and the face they are measured from with
 * them. `base` and `edges` are the geometry kernel's ids (`+z`, `-x+z`,
 * `s0|top`), which do not depend on the tessellation tolerance.
 */
export interface ChamferParams {
  readonly kind: "chamfer";
  /** The solid this was made from. Consumed, so still present to chamfer again. */
  sourceId: string;
  /** The face `dBase` lies on — a kernel `FaceId`. */
  base: string;
  /** The bevelled edges, every one bordering `base` — kernel `EdgeId`s. */
  edges: string[];
  /** ⚠ Both LENGTHS in drawing units, so a scale must scale them. */
  dBase: number;
  dOther: number;
  mesh: MeshCache;
  /** The result's silhouette. */
  plan: Point[][];
  /**
   * ⚠⚠ **The SOURCE's faces, as the kernel names them, when `base` and `edges`
   * were last true of it** — sorted (`chamferFaceSet`). What lets the chamfer
   * FOLLOW its source (decided 2026-10-20) without ever moving the bevel to
   * another edge: the names are the kernel's (`s2|top`), and a source edit that
   * adds or removes a side RENUMBERS them, so a regenerate is made only while
   * the source still has exactly these faces. Otherwise the last body is kept.
   *
   * ⚠ ABSENT on a chamfer made before 2026-10-20, and on one whose record OPEN
   * found it could not trust (`distrustStaleChamferRecords`): such a chamfer
   * keeps its body until it is chamfered again — nothing says what its names
   * meant. Optional rather than a format bump: an older build ignores the field
   * and re-saves it, and OPEN re-checks it against the body (`spec.md` §16.13b).
   *
   * ⚠ The one edit this cannot see: two that add a side in one place and remove
   * one elsewhere leave the same faces under shifted numbers.
   */
  sourceFaces?: string[];
}

/**
 * Imported: a body read from a file, whose definition IS its mesh.
 *
 * ⚠⚠ **The THIRD mesh body, after `boolean` and `fillet`, and it is the first
 * with no parametric history AT ALL.** A boolean can be regenerated from its
 * operands and a fillet from its source; an import can be regenerated only from
 * the file, which may not be there. §16.9's "the parametric history IS the
 * definition" does not describe this kind, and saying so plainly is better than
 * pretending the mesh is a cache of something.
 *
 * ⚠ **`closed` is the FILE's claim, carried rather than derived.** STEP
 * distinguishes a closed solid from an open shell, and an open shell is not a
 * lesser solid — it has no inside, so it has no volume, and asking for one gets
 * a meaningless answer rather than a bad one. Deriving it here from the mesh
 * would be a second opinion that could disagree with the file.
 */
export interface ImportedParams {
  readonly kind: "imported";
  /**
   * The exact surfaces this body's faces lie on, when they were read.
   *
   * ⚠⚠ **The "both" ruling, the solid half**: a solid keeps the surfaces its
   * faces were read from, so a cylinder stays a cylinder of a stated radius even
   * though the mesh is what gets drawn. **Optional because a solid built by
   * BOX or EXTRUDE has no file behind it** — absent means "never had any", not
   * "lost them".
   *
   * ⚠ The mesh remains the source of truth for DRAWING. These are what the mesh
   * approximates, carried so the approximation can be improved, reported on, or
   * exported without going back to the file.
   */
  readonly faces?: readonly SurfaceFace[];
  /**
   * The body's entity id in the source file.
   *
   * ⚠⚠ **This is what lets faces be matched to a body BY ID rather than by
   * order.** Every fixture in this repository is a single body, so matching by
   * order passes every test here and pairs the wrong faces with the wrong body
   * on the first assembly a supplier sends — a drawing that is wrong about
   * itself with nothing failing.
   *
   * ⚠ Optional: a solid from BOX or EXTRUDE has no file behind it.
   */
  readonly sourceId?: number;
  /** The body's triangles, in the solid's own local frame. */
  mesh: MeshCache;
  /**
   * The plan silhouette, cached for the reason `BooleanParams.plan` is: nothing
   * downstream can recover a mesh body's outline cheaply or exactly.
   */
  plan: Point[][];
  /** The file this came from, for a drafter who needs to know what it is. */
  file: string;
  /** The body's name in that file, which STEP often leaves empty. */
  name: string;
  /** The file's own CLOSED_SHELL claim. An open shell has no volume. */
  closed: boolean;
}

/** Every primitive §16.10 and §16.11 offer. */
export type SolidPrimitive =
  | ImportedParams
  | RingPrimitive
  | WedgeParams
  | SphereParams
  | TorusParams
  | RevolutionParams
  | SweepParams
  | LoftParams
  | BooleanParams
  | FilletParams
  | ChamferParams;

export interface SolidEntityFields {
  readonly type: "solid";
  /**
   * The solid's base point in world XY, and the point the command prompted for.
   * Its Z is the entity's `elevation` (§16.1) — a solid sits on the construction
   * plane like everything else, rather than carrying a redundant third ordinate
   * of its own.
   *
   * For the prismatic primitives this is the centre of the BASE. For SPHERE and
   * TORUS it is the true CENTRE, so half the body sits below the construction
   * plane: §16.10's table prompts both for a *centre*, and moving the picked
   * point somewhere the drafter did not click in order to satisfy the section's
   * "the base sits on it" preamble would be the more surprising of the two.
   */
  at: Point;
  /** Rotation about the local Z axis, radians CCW. */
  rotation: number;
  /**
   * The solid's orientation in space, about its own base point (spec.md §16.13).
   *
   * **ABSENT MEANS UPRIGHT**, stored sparsely for exactly the reason `elevation`
   * is: a drawing of upright bodies — which is every drawing so far — carries no
   * field at all, so nothing about its file or its equality changes because
   * tilting exists.
   *
   * It is the answer to a question §16.10, §16.11 and §16.13 all ran into
   * separately and all deferred: CYLINDER's **Axis endpoint** could not stand a
   * cylinder on a slope, EXTRUDE's **Direction** could not push a profile
   * anywhere but along Z, and ROTATE3D had nowhere to put its result. All three
   * wanted the same thing — somewhere to keep an orientation that is not a
   * bearing in plan.
   *
   * A QUATERNION rather than an axis and an angle, because two rotations have to
   * compose: rotating a body about X and then about Y is a third rotation about
   * some other axis entirely, and an axis-angle pair cannot be composed without
   * being converted into one of these first.
   *
   * Applied AFTER `rotation` and about the base point, so the two do not fight:
   * `rotation` remains the plan bearing every §16.10 primitive was built with,
   * and this turns the body as a whole once it is built.
   */
  tilt?: Quaternion;
  primitive: SolidPrimitive;
}

/**
 * A rotation in three dimensions, as a unit quaternion.
 *
 * Plain numbers so it survives `JSON.stringify` (§13.1) — the same constraint
 * that keeps a boolean's mesh in plain arrays.
 */
export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** The rotation that does nothing. */
export const NO_TILT: Quaternion = { x: 0, y: 0, z: 0, w: 1 };

/** A rotation of `angle` about `axis`, which need not be unit. */
export function tiltAbout(axis: Point3, angle: number): Quaternion {
  const len = Math.hypot(axis.x, axis.y, axis.z);
  if (!(len > 0)) return NO_TILT;
  const s = Math.sin(angle / 2) / len;
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) };
}

/**
 * `a` then `b` — the rotation that applies `a` first.
 *
 * The whole reason a quaternion is stored rather than an axis and an angle:
 * turning a body about X and then about Y is a third rotation about some other
 * axis entirely, and there is no way to write that down as a pair without
 * composing here first.
 */
export function tiltThen(a: Quaternion, b: Quaternion): Quaternion {
  return normalise({
    w: b.w * a.w - b.x * a.x - b.y * a.y - b.z * a.z,
    x: b.w * a.x + b.x * a.w + b.y * a.z - b.z * a.y,
    y: b.w * a.y - b.x * a.z + b.y * a.w + b.z * a.x,
    z: b.w * a.z + b.x * a.y - b.y * a.x + b.z * a.w,
  });
}

/**
 * Renormalised on every composition. A quaternion drifts off the unit sphere as
 * rotations accumulate, and an un-normalised one SCALES the body it turns —
 * which looks like a rounding error until a drafter has rotated something twenty
 * times and it is visibly the wrong size.
 */
function normalise(q: Quaternion): Quaternion {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

/**
 * The tilt whose rotation carries the world X, Y and Z axes onto these three —
 * the unit quaternion of the matrix with them as its COLUMNS (Shepperd).
 *
 * ⚠ The three must be an orthonormal RIGHT-handed frame; a left-handed one is a
 * reflection, which no rotation is.
 */
export function tiltOfAxes(c0: Point3, c1: Point3, c2: Point3): Quaternion {
  const [m00, m10, m20] = [c0.x, c0.y, c0.z];
  const [m01, m11, m21] = [c1.x, c1.y, c1.z];
  const [m02, m12, m22] = [c2.x, c2.y, c2.z];
  const trace = m00 + m11 + m22;
  let q: Quaternion;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = { w: s / 4, x: (m21 - m12) / s, y: (m02 - m20) / s, z: (m10 - m01) / s };
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = { w: (m21 - m12) / s, x: s / 4, y: (m01 + m10) / s, z: (m02 + m20) / s };
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = { w: (m02 - m20) / s, x: (m01 + m10) / s, y: s / 4, z: (m12 + m21) / s };
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: s / 4 };
  }
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}

/** Is this the rotation that does nothing? Absent counts. */
export const isUpright = (q: Quaternion | undefined): boolean =>
  !q || (q.x === 0 && q.y === 0 && q.z === 0 && Math.abs(q.w) === 1);

/** Turn a point about the origin. */
function spin(p: Point3, q: Quaternion): Point3 {
  // v + 2q_v × (q_v × v + wv), the standard form — it costs two cross products
  // rather than building a matrix for one point.
  const tx = 2 * (q.y * p.z - q.z * p.y);
  const ty = 2 * (q.z * p.x - q.x * p.z);
  const tz = 2 * (q.x * p.y - q.y * p.x);
  return {
    x: p.x + q.w * tx + (q.y * tz - q.z * ty),
    y: p.y + q.w * ty + (q.z * tx - q.x * tz),
    z: p.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/**
 * World-space geometry turned about the solid's own base point.
 *
 * About `at`/`baseZ` rather than about the world origin, so a tilt does not also
 * move the body — a drafter who tips a column expects it to stay where it is
 * standing.
 */
export function applyTilt(
  loops: readonly Point3[][],
  at: Point,
  baseZ: number,
  tilt: Quaternion | undefined,
): Point3[][] {
  if (isUpright(tilt)) return loops as Point3[][];
  const q = tilt as Quaternion;
  return loops.map((loop) =>
    loop.map((p) => {
      const r = spin({ x: p.x - at.x, y: p.y - at.y, z: p.z - baseZ }, q);
      return { x: r.x + at.x, y: r.y + at.y, z: r.z + baseZ };
    }),
  );
}

/**
 * A point in three dimensions.
 *
 * Solids were the first geometry that needed one and declared it here; it now
 * lives with `Point` in `geometry/plane.ts`, because §16.1's entity plane needs
 * it below the scene layer. Re-exported rather than moved so the several dozen
 * `import { type Point3 } from "./solid"` sites stay right.
 */
export type { Point3 };

/** The eight corners of a box, in world space, base first then top. */
export function boxCorners(
  at: Point,
  baseZ: number,
  rotation: number,
  p: { length: number; width: number; height: number },
): Point3[] {
  const hl = p.length / 2;
  const hw = p.width / 2;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  // Local corners, CCW from the −X/−Y one so the base ring is a proper loop.
  const local: [number, number][] = [
    [-hl, -hw],
    [hl, -hw],
    [hl, hw],
    [-hl, hw],
  ];
  const out: Point3[] = [];
  for (const z of [baseZ, baseZ + p.height]) {
    for (const [lx, ly] of local) {
      out.push({
        x: at.x + lx * cos - ly * sin,
        y: at.y + lx * sin + ly * cos,
        z,
      });
    }
  }
  return out;
}

/**
 * How many segments approximate a full circle at a given tolerance.
 *
 * The sagitta of a chord subtending θ on radius r is r(1 − cos(θ/2)); solving
 * for θ gives the coarsest facetting that stays within `tolerance` of the true
 * curve. Same rule the 2D tessellator uses, so a cylinder and a circle drawn at
 * the same radius do not disagree about how round they are.
 */
export function circleSegments(radius: number, tolerance: number): number {
  if (!(radius > 0) || !(tolerance > 0)) return 8;
  const ratio = 1 - tolerance / radius;
  if (ratio <= -1) return 8;
  const theta = 2 * Math.acos(Math.max(-1, Math.min(1, ratio)));
  return Math.max(8, Math.ceil((2 * Math.PI) / theta));
}

/**
 * A loop of `n` points evenly spaced on a circle, closed by REPEATING the first
 * point rather than recomputing it at 2π — `sin(2π)` is not zero in floating
 * point, and a loop that nearly closes leaves a hairline slit in every shaded
 * face and every exported mesh.
 */
function radialLoop(at: Point, radius: number, n: number, startAngle: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = startAngle + (i / n) * Math.PI * 2;
    out.push({ x: at.x + radius * Math.cos(a), y: at.y + radius * Math.sin(a) });
  }
  out.push(out[0]);
  return out;
}

/** A tessellated circle in the XY plane, closed. */
function circleLoop(at: Point, radius: number, tolerance: number): Point[] {
  return radialLoop(at, radius, circleSegments(radius, tolerance), 0);
}

/**
 * A regular polygon in the XY plane, closed. EXACT at any tolerance — a polygon
 * is not an approximation of anything, which is why a pyramid's bounds and picks
 * may be derived from this loop while a cylinder's may not.
 *
 * The first vertex is straight up (+Y) before `rotation`, matching where
 * the conventional POLYGON puts it when the radius is typed rather than picked.
 */
function polygonLoop(at: Point, radius: number, sides: number, rotation: number): Point[] {
  return radialLoop(at, radius, Math.max(3, Math.round(sides)), Math.PI / 2 + rotation);
}

/**
 * The shared construction of §16.10's prismatic primitives: a closed base loop
 * and how the top relates to it.
 */
interface Ring {
  /** Base loop in world XY, closed — the last point repeats the first. */
  base: Point[];
  /** Top loop scale about the solid's centre. 1 = prism, 0 = apex, else frustum. */
  topScale: number;
  /**
   * An EXPLICIT top loop, parallel to `base` — §16.11's Taper.
   *
   * Present only for a tapered extrusion, and present because a taper is an
   * OFFSET rather than a scale: `topScale` cannot express it, since scaling a
   * rectangle moves its long sides further than its short ones. Where this is
   * set it wins over the scale, and every reader that has a base INDEX to hand
   * passes it so that it can.
   */
  top?: Point[];
  /** Where each of `verticals` ends up on the top, when `top` is set. */
  verticalTops?: Point[];
  /**
   * How far the top ring slides in PLAN from the base — §16.11's Direction.
   *
   * Zero for every §16.10 primitive, which all rise straight up. An oblique
   * extrusion is the one body that does not, and it is a SHEAR rather than a
   * tilt: the base stays exactly where it was drawn and the top translates, so
   * the two ends stay parallel and the same size. Tilting the whole body would
   * move the base, which is not what a drafter asking for a direction wants.
   */
  slide?: Point;
  /**
   * The base points at which a vertical edge is DRAWN — purely a display choice
   * (§16.9), and the reason a cylinder gets four and a box gets four *corners*.
   * A vertical per facet draws a picket fence that hides everything behind it
   * and gets denser as you zoom in.
   */
  verticals: Point[];
}

const scaleAbout = (at: Point, q: Point, s: number): Point => ({
  x: at.x + (q.x - at.x) * s,
  y: at.y + (q.y - at.y) * s,
});

/**
 * Where a base point ends up on the top ring: scaled about the centre, then slid.
 *
 * With an index, an explicit `top` wins — that is a TAPER, which is an offset and
 * not expressible as a scale. Without one the scale is used, which is what every
 * §16.10 primitive wants and what a vertical drawn at an exact quadrant needs.
 */
const topOf = (at: Point, q: Point, ring: Ring, i?: number): Point => {
  if (ring.top && i !== undefined) return ring.top[i];
  const scaled = scaleAbout(at, q, ring.topScale);
  return ring.slide
    ? { x: scaled.x + ring.slide.x, y: scaled.y + ring.slide.y }
    : scaled;
};

/** A taper ratio that survives a zero or nonsense base radius. */
const taper = (radius: number, topRadius: number): number =>
  radius > 0 ? Math.max(0, topRadius) / radius : 0;

/** The four quadrant points of a circle — exact, not taken from the facet loop. */
const quadrants = (at: Point, radius: number): Point[] =>
  [0, 0.25, 0.5, 0.75].map((f) => {
    const a = f * Math.PI * 2;
    return { x: at.x + radius * Math.cos(a), y: at.y + radius * Math.sin(a) };
  });

function ringOf(at: Point, rotation: number, p: RingPrimitive, tolerance: number): Ring {
  switch (p.kind) {
    case "box": {
      const c = boxCorners(at, 0, rotation, p);
      const base = [c[0], c[1], c[2], c[3], c[0]].map((q) => ({ x: q.x, y: q.y }));
      return { base, topScale: 1, verticals: base.slice(0, 4) };
    }
    case "cylinder":
      return {
        base: circleLoop(at, p.radius, tolerance),
        topScale: 1,
        verticals: quadrants(at, p.radius),
      };
    case "cone": {
      // Facetted for the WIDER of the two radii, so a frustum whose top flares
      // out is not drawn coarser than its own base.
      const n = circleSegments(Math.max(p.radius, p.topRadius), tolerance);
      return {
        base: radialLoop(at, p.radius, n, 0),
        topScale: taper(p.radius, p.topRadius),
        verticals: quadrants(at, p.radius),
      };
    }
    case "pyramid": {
      const base = polygonLoop(at, p.radius, p.sides, rotation);
      return {
        base,
        topScale: taper(p.radius, p.topRadius),
        // Every corner: a pyramid IS faceted, so its verticals are real edges
        // rather than the four indicative ones a curved surface gets.
        verticals: base.slice(0, -1),
      };
    }
    case "extrusion": {
      let base = toWorld(at, rotation, p.loop);
      // The slide is a DIRECTION in the local frame, so it turns with the solid
      // and is not moved by it — rotating the point (0,0) with it and taking the
      // difference is the same thing, spelled out.
      const slide = p.slide
        ? {
            x: p.slide.x * Math.cos(rotation) - p.slide.y * Math.sin(rotation),
            y: p.slide.x * Math.sin(rotation) + p.slide.y * Math.cos(rotation),
          }
        : undefined;
      // NORMALISED TO CCW, and not merely defensively. A REFLECTION reverses
      // orientation, so `mirrorEntity` flipping the cached section in local Y
      // leaves a loop that is geometrically right and wound backwards — and the
      // sweep takes its winding from this loop, so the mirrored solid would come
      // out entirely inside out. Correct in wireframe, correct in volume to the
      // sign, and lit from within the moment it is shaded.
      if (area2(base.slice(0, -1)) < 0) base = base.slice().reverse();

      const picks = indicativeVerticalIndices(base);
      const ring: Ring = {
        base,
        topScale: 1,
        slide,
        verticals: picks.map((i) => base[i]),
      };
      if (!p.taper) return ring;

      // §16.11's Taper. The top is the base OFFSET by height·tan(angle), not
      // scaled — see `taper.ts`. A taper that eats the section returns null, and
      // the body falls back to a straight prism: the command refuses the angle up
      // front with a reason, and this path is what a solid does when a LATER edit
      // (a taller height through PRESSPULL, a smaller profile through source
      // edit) makes an angle that was fine no longer possible. Keeping the last
      // good shape is the rule every operation solid follows when its inputs stop
      // working, rather than the body vanishing mid-drag.
      const inset = insetLoop(base, taperInset(p.height, p.taper));
      if (!inset) return ring;
      // Slid AND tapered: the shear moves the whole top, the taper shapes it.
      const top = slide
        ? inset.map((q) => ({ x: q.x + slide.x, y: q.y + slide.y }))
        : inset;
      return { ...ring, top, verticalTops: picks.map((i) => top[i]) };
    }
  }
}

/** Local frame (relative to `at`, unrotated) to world. */
export function toWorld(at: Point, rotation: number, loop: readonly Point[]): Point[] {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return loop.map((q) => ({
    x: at.x + q.x * cos - q.y * sin,
    y: at.y + q.x * sin + q.y * cos,
  }));
}

/** World back to the local frame — the inverse, used when re-deriving the cache. */
export function toLocal(at: Point, rotation: number, loop: readonly Point[]): Point[] {
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  return loop.map((q) => {
    const dx = q.x - at.x;
    const dy = q.y - at.y;
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  });
}

/**
 * Where to draw a vertical on an ARBITRARY profile.
 *
 * A profile is not one kind of thing: a rectangle's four vertices are real
 * corners of the solid and every one deserves an edge, while a circle's are
 * tessellation facets and drawing all of them is the picket fence §16.9 already
 * refused once for the cylinder. Neither "all" nor "four" is right for both.
 *
 * So: a vertical wherever the outline actually TURNS. If that finds fewer than
 * four — a circle, an ellipse, a smoothly curved outline — fall back to four
 * spaced around the loop, which is what reads as a round column.
 */
function indicativeVerticals(base: readonly Point[]): Point[] {
  return indicativeVerticalIndices(base).map((i) => base[i]);
}

/**
 * The same choice, as INDICES into the base.
 *
 * A tapered ring needs them: its top is an explicit loop rather than a scale of
 * the base, so where a vertical ends up can only be found by index.
 */
function indicativeVerticalIndices(base: readonly Point[]): number[] {
  const n = base.length - 1;
  if (n < 3) return base.slice(0, Math.max(0, n)).map((_, i) => i);
  const corners: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turnAt(base, i, n) > CORNER_TURN) corners.push(i);
  }
  if (corners.length >= 4) return corners;
  return [0, 1, 2, 3].map((k) => Math.round((k * n) / 4) % n);
}

/**
 * How sharply the outline turns at vertex `i` of a loop of `n` points, in PLAN.
 *
 * Typed on the x/y pair rather than on `Point`, so a ring of 3D points can be
 * asked the same question — a loft's rings are lifted, and where they turn is
 * still a plan property.
 */
function turnAt(loop: readonly { x: number; y: number }[], i: number, n: number): number {
  const prev = loop[(i + n - 1) % n];
  const here = loop[i];
  const next = loop[(i + 1) % n];
  const a = Math.atan2(here.y - prev.y, here.x - prev.x);
  const b = Math.atan2(next.y - here.y, next.x - here.x);
  let turn = Math.abs(b - a);
  if (turn > Math.PI) turn = 2 * Math.PI - turn;
  return turn;
}

/**
 * How sharply an outline must turn at a vertex for it to count as a corner.
 *
 * 15° is comfortably above the turn of a facet on any circle tessellated to a
 * useful tolerance, and comfortably below the shallowest corner a drafter draws
 * deliberately.
 */
export const CORNER_TURN = (15 * Math.PI) / 180;

/** The loops a ring prism shows in PLAN — the base, plus the top when it differs. */
function ringLoops(at: Point, ring: Ring): Point[][] {
  const loops = [ring.base];
  // The top shows in plan when it is a different size OR somewhere else. An
  // oblique extrusion is the second case: its top is the same outline, offset,
  // and leaving it out would draw a sheared body as an upright one.
  const slid = ring.slide && (ring.slide.x !== 0 || ring.slide.y !== 0);
  if (ring.topScale > 0 && (ring.topScale !== 1 || slid || ring.top)) {
    loops.push(ring.base.map((q, i) => topOf(at, q, ring, i)));
  }
  return loops;
}

const lift = (q: Point, z: number): Point3 => ({ x: q.x, y: q.y, z });

function ringEdges(at: Point, baseZ: number, height: number, ring: Ring): Point3[][] {
  const zTop = baseZ + height;
  const out: Point3[][] = [ring.base.map((q) => lift(q, baseZ))];
  // An apex has no top ring to draw — it is a point, and the verticals below
  // already converge on it.
  if (ring.topScale > 0) {
    out.push(ring.base.map((q, i) => lift(topOf(at, q, ring, i), zTop)));
  }
  ring.verticals.forEach((v, k) => {
    // A vertical is not always a base VERTEX — a cylinder draws four at exact
    // quadrants of the true circle, which are not on its facet loop — so a
    // tapered ring carries where its own verticals go rather than looking them up.
    const top = ring.verticalTops ? ring.verticalTops[k] : topOf(at, v, ring);
    out.push([lift(v, baseZ), lift(top, zTop)]);
  });
  return out;
}

const eqPt = (a: Point, b: Point) =>
  Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** Twice the signed area of a closed loop — positive when wound CCW. */
function area2(ring: readonly Point[]): number {
  // ⚠⚠ About the ring's own first point. Raw shoelace multiplies two absolute
  // coordinates together, so past about 1e9 the products swamp the shape and this
  // returns exactly 0 -- losing the SIGN, which is the only thing it is used for.
  // See `layout.ts:loopArea` for the measurements; eight accumulators in this
  // repository shared the defect.
  if (ring.length < 3) return 0;
  const o = ring[0];
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return sum;
}

/**
 * Is `p` inside triangle abc, OR on its boundary? Used to reject a false ear.
 *
 * **On the boundary counts, and that is the whole point.** A strict test lets an
 * ear through whose edge passes exactly through another vertex — which happens
 * whenever a reflex vertex lands on the diagonal of its own outline, as the apex
 * of a symmetric chevron does. Clipping that ear cuts the polygon THROUGH a
 * vertex, leaving a shape that touches itself, and everything after it
 * triangulates the wrong region: the cap paints across the notch and a second
 * triangle is emitted inside out to cancel it. The signed volume comes out
 * exactly right, so nothing but total triangle area can see it.
 */
function inTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const s = (u: Point, v: Point, w: Point) =>
    (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const d1 = s(a, b, p);
  const d2 = s(b, c, p);
  const d3 = s(c, a, p);
  return (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
}

/**
 * Triangulate a simple polygon by EAR CLIPPING. `ring` is CCW and has no
 * repeated closing point.
 *
 * A fan from a centre point is the obvious thing and is WRONG for a concave
 * outline: the centre of an L-shaped plan falls in the notch, outside the
 * polygon, so the fan paints a triangle straight across the missing corner.
 * Every primitive §16.10 offers is convex, which is why a fan survived until
 * EXTRUDE made an arbitrary profile possible — and why it was found by looking
 * at an L in Top view rather than by any test of the primitives.
 */
function earClip(ring: readonly Point[]): Point[][] {
  const idx = ring.map((_, i) => i);
  const out: Point[][] = [];
  // Bounded rather than `while (idx.length > 3)`: a self-intersecting outline
  // has no ear to find, and an unbounded loop would hang the renderer instead
  // of drawing something merely imperfect.
  let guard = ring.length * ring.length;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = ring[idx[(k + idx.length - 1) % idx.length]];
      const b = ring[idx[k]];
      const c = ring[idx[(k + 1) % idx.length]];
      // Convex at b, for a CCW ring.
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= 0) continue;
      const others = idx.filter((_, j) => j !== k && j !== (k + idx.length - 1) % idx.length && j !== (k + 1) % idx.length);
      if (others.some((j) => inTriangle(ring[j], a, b, c))) continue;
      out.push([a, b, c]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push(idx.map((i) => ring[i]));
  return out;
}

/**
 * A cap, wound so its normal points OUT of the solid: `up` for a cap whose
 * outward direction is +Z, and reversed for one facing −Z.
 *
 * A convex cap of three or four vertices IS a face and is emitted whole, which
 * keeps a box six quads rather than four quads and eight triangles. Anything
 * else is ear-clipped.
 */
function capFaces(at: Point, loop: Point[], z: number, up: boolean): Point3[][] {
  void at;
  // Distinct vertices, and COUNTER-CLOCKWISE BY CONTRACT — `ringOf` guarantees
  // it for every kind, including an extrusion whose cached section a mirror has
  // reversed. Re-checking here would be dead code claiming to matter.
  const ring = loop.slice(0, -1);
  if (ring.length < 3) return [];

  const convexQuad =
    ring.length <= 4 &&
    ring.every((b, i) => {
      const a = ring[(i + ring.length - 1) % ring.length];
      const c = ring[(i + 1) % ring.length];
      return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) >= 0;
    });

  const tris = convexQuad ? [ring] : earClip(ring);
  return tris.map((t) => (up ? t : [...t].reverse()).map((q) => lift(q, z)));
}

/**
 * Faces are built assuming a POSITIVE height and then reversed wholesale when it
 * is negative. A negative height mirrors the solid through its base, which
 * inverts every normal; reversing each loop is that mirror, and doing it in one
 * place is why no per-kind branch has to remember the case.
 */
const orient = (faces: Point3[][], height: number): Point3[][] =>
  height < 0 ? faces.map((f) => [...f].reverse()) : faces;

function ringFaces(at: Point, baseZ: number, height: number, ring: Ring): Point3[][] {
  const zTop = baseZ + height;
  const { base, topScale } = ring;
  const apex = topScale === 0;
  const faces: Point3[][] = [];

  for (let i = 0; i + 1 < base.length; i++) {
    const a = base[i];
    const b = base[i + 1];
    faces.push(
      apex
        ? [lift(a, baseZ), lift(b, baseZ), lift(at, zTop)]
        : [
            lift(a, baseZ),
            lift(b, baseZ),
            lift(topOf(at, b, ring, i + 1), zTop),
            lift(topOf(at, a, ring, i), zTop),
          ],
    );
  }

  faces.push(...capFaces(at, base, baseZ, false));
  if (!apex) {
    faces.push(...capFaces(at, base.map((q, i) => topOf(at, q, ring, i)), zTop, true));
  }
  return orient(faces, height);
}

/** A circle lying in the horizontal plane at `z`. */
function horizontalCircle(at: Point, radius: number, z: number, tolerance: number): Point3[] {
  return circleLoop(at, radius, tolerance).map((q) => lift(q, z));
}

/**
 * A circle standing in the VERTICAL plane through `center` that contains the Z
 * axis and the direction `angle` — a sphere's meridian, and a torus's tube
 * section.
 */
function verticalCircle(
  centre: Point3,
  radius: number,
  angle: number,
  tolerance: number,
): Point3[] {
  const n = circleSegments(radius, tolerance);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out: Point3[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const u = radius * Math.cos(t);
    out.push({
      x: centre.x + u * cos,
      y: centre.y + u * sin,
      z: centre.z + radius * Math.sin(t),
    });
  }
  out.push(out[0]);
  return out;
}

const TAU = Math.PI * 2;

/**
 * Where a revolve turns: the axis, and where the sweep starts from.
 *
 * `ref` is the direction θ = 0 points, so a section at θ = 0 lands exactly where
 * its profile was drawn — which is what makes a partial revolve of a plan look
 * like it grew out of the plan rather than somewhere else.
 */
interface Axis3 {
  origin: Point3;
  /** Unit. */
  dir: Point3;
  /** Unit, perpendicular to `dir`. */
  ref: Point3;
}

const cross3 = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/** The vertical axis through `at` — the frame a sphere and a torus turn about. */
const zAxis = (at: Point, z: number): Axis3 => ({
  origin: { x: at.x, y: at.y, z },
  dir: { x: 0, y: 0, z: 1 },
  ref: { x: 1, y: 0, z: 0 },
});

/**
 * Faces of a surface of REVOLUTION.
 *
 * The second of the two constructions solids are built from, and the reason a
 * sphere and a torus are not bolted onto the ring prism: a sphere's silhouette
 * closes on itself, so it has no base loop, and a torus has a hole, so it has no
 * single loop at all. Generalising the axis brought §16.11's REVOLVE into the
 * same three lines rather than a third bespoke branch.
 *
 * **The profile must be wound COUNTER-CLOCKWISE in the (t, r) plane** — that is
 * what makes the faces come out wound counter-clockwise seen from OUTSIDE, the
 * invariant `solidFaces` promises. Stated as an orientation rather than as "t
 * descends", which was only ever a proxy for it: a sphere's profile runs pole to
 * pole and does descend, but a torus's closes on itself and returns to where it
 * started, so descent says nothing about which way round it went. Both are CCW.
 *
 * A profile point at `r === 0` is on the AXIS: the quad there collapses and a
 * triangle is emitted instead, rather than a zero-area quad that would still
 * export and still shade. A pair of points BOTH on the axis generates nothing at
 * all — that is the closing run of a section that touches its axis, and it has no
 * surface.
 */
function revolveFaces(
  axis: Axis3,
  profile: readonly ProfilePoint[],
  segments: number,
): Point3[][] {
  const bi = cross3(axis.dir, axis.ref);
  const at3 = (p: ProfilePoint, i: number): Point3 => {
    const a = ((i % segments) / segments) * TAU;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return {
      x: axis.origin.x + p.t * axis.dir.x + p.r * (c * axis.ref.x + s * bi.x),
      y: axis.origin.y + p.t * axis.dir.y + p.r * (c * axis.ref.y + s * bi.y),
      z: axis.origin.z + p.t * axis.dir.z + p.r * (c * axis.ref.z + s * bi.z),
    };
  };

  const faces: Point3[][] = [];
  for (let j = 0; j + 1 < profile.length; j++) {
    const upper = profile[j];
    const lower = profile[j + 1];
    if (upper.r === 0 && lower.r === 0) continue;
    for (let i = 0; i < segments; i++) {
      const a = at3(upper, i);
      const d = at3(lower, i);
      if (upper.r === 0) faces.push([a, d, at3(lower, i + 1)]);
      else if (lower.r === 0) faces.push([a, d, at3(upper, i + 1)]);
      else faces.push([a, d, at3(lower, i + 1), at3(upper, i + 1)]);
    }
  }

  return faces;
}


/**
 * A sphere's half-section, north pole to south.
 *
 * The poles are written as EXACT zeros rather than computed: `Math.sin(Math.PI)`
 * is 1.2e-16, not 0, so a computed south pole would be a hair off the axis and
 * `revolveFaces` would emit a sliver quad there instead of the triangle a cap
 * needs.
 *
 * Latitude bands are half the longitude count — the standard ratio, because a
 * band spans half the angle a segment does at the equator, so equal counts would
 * tessellate the poles twice as finely as they earn.
 */
function sphereProfile(radius: number, tolerance: number): ProfilePoint[] {
  const bands = Math.max(2, Math.ceil(circleSegments(radius, tolerance) / 2));
  const out: ProfilePoint[] = [profilePoint({ alongAxis: radius, outFromAxis: 0 })];
  for (let i = 1; i < bands; i++) {
    const phi = (i / bands) * Math.PI;
    out.push(profilePoint({ alongAxis: radius * Math.cos(phi), outFromAxis: radius * Math.sin(phi) }));
  }
  out.push(profilePoint({ alongAxis: -radius, outFromAxis: 0 }));
  return out;
}

/**
 * A torus's half-section: the tube circle itself, closed.
 *
 * Swept CLOCKWISE in the (r, z) half-plane — `z` negated — so the profile
 * descends from its outer point, which is `revolveFaces`'s winding contract.
 * Sweeping it the intuitive way turns the whole torus inside out, and in a
 * wireframe that is completely invisible.
 */
function torusProfile(radius: number, tubeRadius: number, tolerance: number): ProfilePoint[] {
  const n = circleSegments(tubeRadius, tolerance);
  const out: ProfilePoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(
      profilePoint({
        alongAxis: -tubeRadius * Math.sin(a),
        outFromAxis: radius + tubeRadius * Math.cos(a),
      }),
    );
  }
  out.push(out[0]);
  return out;
}

/**
 * A revolution's frame: `at` is the axis ORIGIN and `rotation` its DIRECTION,
 * both in the drawing plane, with θ = 0 pointing along the in-plane perpendicular
 * so the section at θ = 0 lands exactly where its profile was drawn.
 *
 * `ref` being the in-plane perpendicular is also what makes MIRROR work for free.
 * A reflection maps the frame to the reflected one and leaves the handedness of
 * (dir, ref, bitangent) unchanged, so a full revolve mirrors correctly from `at`
 * and `rotation` alone — no winding fix, unlike an extrusion's chiral section.
 */
function revolutionAxis(at: Point, baseZ: number, rotation: number): Axis3 {
  return {
    origin: { x: at.x, y: at.y, z: baseZ },
    dir: { x: Math.cos(rotation), y: Math.sin(rotation), z: 0 },
    ref: { x: -Math.sin(rotation), y: Math.cos(rotation), z: 0 },
  };
}

/** The section, swept to angle `theta`, in world space. */
function sectionAt(axis: Axis3, section: readonly ProfilePoint[], theta: number): Point3[] {
  const bi = cross3(axis.dir, axis.ref);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return section.map((p) => ({
    x: axis.origin.x + p.t * axis.dir.x + p.r * (c * axis.ref.x + s * bi.x),
    y: axis.origin.y + p.t * axis.dir.y + p.r * (c * axis.ref.y + s * bi.y),
    z: axis.origin.z + p.t * axis.dir.z + p.r * (c * axis.ref.z + s * bi.z),
  }));
}

/** The extent of a section, in its own (t, r) coordinates. */
function sectionExtent(section: readonly ProfilePoint[]) {
  return {
    minT: Math.min(...section.map((p) => p.t)),
    maxT: Math.max(...section.map((p) => p.t)),
    maxR: Math.max(...section.map((p) => p.r)),
  };
}

/**
 * What a revolution shows in PLAN: the section as drawn, and its mirror on the
 * far side of the axis.
 *
 * Both are real curves on the body — a full revolve passes through each — and
 * together they bound its plan extent exactly, which is what the bounds below
 * rely on. They are NOT the projected silhouette of a section whose radius rises
 * and falls: that is an envelope, and computing it is recorded as a gap rather
 * than approximated here.
 */
function revolutionLoops(at: Point, rotation: number, p: RevolutionParams): Point[][] {
  const axis = revolutionAxis(at, 0, rotation);
  return [0, Math.PI].map((theta) =>
    sectionAt(axis, p.section, theta).map((q) => ({ x: q.x, y: q.y })),
  );
}

/**
 * The unit tangent at every path station, MITRED at interior vertices.
 *
 * Averaging the two incident segment directions bisects the corner, which is what
 * keeps a swept section from kinking at a polyline vertex. A perfect reversal
 * averages to zero and has no bisector; the incoming direction stands in, because
 * a 180° switchback is a degenerate path rather than a frame to solve.
 */
function pathTangents(points: readonly Point[], closed: boolean): Point[] {
  const n = points.length;
  const seg: Point[] = [];
  const dir = (a: Point, b: Point): Point => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };
  for (let i = 0; i + 1 < n; i++) seg.push(dir(points[i], points[i + 1]));
  if (closed) seg.push(dir(points[n - 1], points[0]));

  return points.map((_, i) => {
    const into = i === 0 ? (closed ? seg[seg.length - 1] : seg[0]) : seg[i - 1];
    const outOf = i === n - 1 ? (closed ? seg[seg.length - 1] : seg[n - 2]) : seg[i];
    const x = into.x + outOf.x;
    const y = into.y + outOf.y;
    const len = Math.hypot(x, y);
    return len > 1e-9 ? { x: x / len, y: y / len } : { ...into };
  });
}

/**
 * The section placed at every station along the path.
 *
 * **The frame has no torsion, and that is a gift of §16.1's world model.** Every
 * Draft path is PLANAR — geometry holds a plane and a distance from it, not a
 * third ordinate per vertex — so the frame at any station is the tangent, the
 * in-plane perpendicular, and world Z. There is no Frenet frame to transport, no
 * accumulated roll to correct, and no degenerate case at an inflection. A 3D path
 * would need all three; this one needs none of them.
 */
function sweepRings(
  points: readonly Point[],
  closed: boolean,
  section: readonly Point[],
  baseZ: number,
  aligned: boolean,
  along?: SweepAlong,
): Point3[][] {
  const at = sectionsAlong(points, closed, section, along);
  if (!aligned) {
    // Carried, not turned: the section keeps the orientation it was drawn in,
    // which is what §16.11's Alignment = No means.
    return at.map((ring, i) =>
      ring.map((q) => ({ x: points[i].x + q.x, y: points[i].y + q.y, z: baseZ })),
    );
  }
  const tan = pathTangents(points, closed);
  return at.map((ring, i) => {
    const nx = -tan[i].y;
    const ny = tan[i].x;
    return ring.map((q) => ({
      x: points[i].x + q.x * nx,
      y: points[i].y + q.x * ny,
      z: baseZ + q.y,
    }));
  });
}

/** §16.11's Base point, Scale and Twist, which are the three of them together. */
export interface SweepAlong {
  basePoint?: Point;
  scale?: number;
  twist?: number;
}

/** Is there anything here to do? */
const plainSweep = (a?: SweepAlong): boolean =>
  !a || (!a.basePoint && (a.scale === undefined || a.scale === 1) && !a.twist);

/**
 * The section as it stands at each station: re-anchored, tapered and turned.
 *
 * All three of §16.11's remaining keywords are transformations of the SECTION in
 * its own 2D frame, applied before it is placed — which is why none of them
 * needed a change to the frame, and why they compose without knowing about each
 * other. That is also the reason twist works whether or not the sweep is aligned:
 * the frame differs, the rotation within it does not.
 *
 * Interpolated by ARC LENGTH rather than by station index. Stations are sampled
 * to a tolerance, so a curved stretch carries far more of them per unit length
 * than a straight one — a twist spread evenly over the indices would do most of
 * its turning in the curves, which is not what "twist 90° along this path" means.
 */
function sectionsAlong(
  points: readonly Point[],
  closed: boolean,
  section: readonly Point[],
  along?: SweepAlong,
): Point[][] {
  // The overwhelmingly common case, and worth not paying for: an untapered,
  // unturned sweep hands back the same section at every station.
  if (plainSweep(along)) return points.map(() => section as Point[]);

  const base = along?.basePoint;
  const anchored = base ? section.map((q) => ({ x: q.x - base.x, y: q.y - base.y })) : section;
  const endScale = along?.scale ?? 1;
  const twist = along?.twist ?? 0;

  const t = arcFractions(points, closed);
  return t.map((u) => {
    const s = 1 + (endScale - 1) * u;
    const a = twist * u;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return anchored.map((q) => {
      // Scale about the anchor, then turn about it. The anchored point is the one
      // riding the path, so it is the one that must not move — which it cannot,
      // being the origin of both operations.
      const x = q.x * s;
      const y = q.y * s;
      return { x: x * cos - y * sin, y: x * sin + y * cos };
    });
  });
}

/** How far along the path each station is, from 0 to 1. */
function arcFractions(points: readonly Point[], closed: boolean): number[] {
  const run: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    run.push(run[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  // A closed path's last station is not its end — the ring closes back to the
  // first — so the total includes the returning segment. Without it a closed
  // sweep would reach its full twist one segment early and then step back to
  // zero across the seam.
  const last = points[points.length - 1];
  const total =
    run[run.length - 1] +
    (closed ? Math.hypot(points[0].x - last.x, points[0].y - last.y) : 0);
  return total > 1e-12 ? run.map((d) => d / total) : run.map(() => 0);
}

/**
 * The plan outline of a sweep: the path offset to each extreme of the section's
 * ACROSS-path coordinate.
 *
 * Exact for bounds, which is the property that matters: at any one station the
 * body spans a straight segment in plan, and a segment's extreme along any
 * direction is at one of its ends, never in between. So these two curves contain
 * every extreme the body has.
 */
function sweepPlanLoops(
  points: readonly Point[],
  closed: boolean,
  section: readonly Point[],
  aligned: boolean,
  along?: SweepAlong,
): Point[][] {
  const at = sectionsAlong(points, closed, section, along);
  if (!aligned) {
    // Unturned, the section lies flat, so its own outline is the plan at each
    // station — the body is a smear of that outline along the path.
    return at.map((ring, i) =>
      [...ring, ring[0]].map((q) => ({ x: points[i].x + q.x, y: points[i].y + q.y })),
    );
  }
  const tan = pathTangents(points, closed);
  // The across-extent is taken PER STATION rather than once for the whole
  // section, because a tapered or twisted sweep does not have one: a section
  // scaled to a tenth at the far end spans a tenth of the width there, and a
  // fixed extent would report the body a full width wide along its whole length.
  // Still exact, and for the same reason as before — in plan the body spans a
  // straight segment at each station, and a segment's extreme along any direction
  // is at one of its ends.
  const sides: [Point[], Point[]] = [[], []];
  at.forEach((ring, i) => {
    const xs = ring.map((q) => q.x);
    const nx = -tan[i].y;
    const ny = tan[i].x;
    for (const [k, u] of [Math.min(...xs), Math.max(...xs)].entries()) {
      sides[k].push({ x: points[i].x + u * nx, y: points[i].y + u * ny });
    }
  });
  return sides.map((side) => (closed ? [...side, side[0]] : side));
}

/** A sweep's path stations in world space, from its local cache. */
const sweepPath = (at: Point, rotation: number, p: SweepParams): Point[] =>
  twistStations(toWorld(at, rotation, p.path), p.pathClosed, p.twist);

/** No cell of a twisted sweep turns more than this — §16.9's faceting rule. */
const TWIST_STEP = (5 * Math.PI) / 180;

/**
 * Extra stations along a TWISTED path, so the turn is resolved rather than
 * happening in one step.
 *
 * A sweep's stations come from the path's own tessellation, and a straight line
 * has exactly two — which is right for an untwisted sweep, where every cell is
 * planar and two stations describe the body exactly. Twisted, that same pair
 * describes an ANTIPRISM: one ruled cell doing the whole turn, visibly faceted
 * and measurably short of the volume a twisted prism has. So a twist is faceted
 * on the same terms §16.9 sets for a cylinder — a display artefact of a body that
 * is still defined by its parameters, refined to a fixed angular step.
 *
 * Subdivided by DISTANCE along each segment, which is the same measure the twist
 * itself is interpolated by, so the inserted stations land exactly where they are
 * needed. They are collinear with the segment they split, so no tangent changes
 * and nothing downstream sees a new corner.
 */
function twistStations(points: Point[], closed: boolean, twist?: number): Point[] {
  if (!twist) return points;
  const cells = closed ? points.length : points.length - 1;
  if (cells < 1) return points;
  // How many sub-cells each existing cell needs, if the twist were spread evenly
  // over them. Uniform rather than per-cell-by-length: a path whose cells are
  // already fine gets one each, and the cost of being generous on a long cell is
  // a few triangles.
  const per = Math.max(1, Math.ceil(Math.abs(twist) / cells / TWIST_STEP));
  if (per === 1) return points;

  const out: Point[] = [];
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  if (!closed) out.push(points[points.length - 1]);
  return out;
}

/**
 * A loft's cross-sections in world space, each closed and wound COUNTER-CLOCKWISE.
 *
 * Normalised for the same reason `ringOf` normalises an extrusion's cached loop,
 * and it is not defensive: a MIRROR reverses orientation, so a reflected section
 * is geometrically right and wound backwards, and every face below takes its
 * winding from these loops. A mirrored loft would come out entirely inside out —
 * correct in wireframe, correct in volume to the sign, and lit from within the
 * moment it is shaded.
 */
function loftLoops(at: Point, rotation: number, p: LoftParams): Point[][] {
  return p.sections.map((s) => {
    const loop = toWorld(at, rotation, s.loop);
    return area2(loop.slice(0, -1)) < 0 ? loop.slice().reverse() : loop;
  });
}

/**
 * The loft's sections resolved into world loops AND into the stitchable rings
 * that join them.
 *
 * The two are different things and both are needed. The LOOPS are the sections
 * themselves — what the pane draws, what plan bounds are taken from, and what the
 * end caps are triangulated from, so that a square section caps as a square
 * rather than as the resampled ring it is stitched by. The RINGS are those same
 * outlines resampled onto one shared correspondence (`alignSections`), which is
 * the only way outlines with different vertex counts can be joined at all.
 *
 * Null when a section is degenerate, which callers treat the way a revolve
 * treats a profile that has moved across its axis: keep the last good geometry
 * rather than emptying the solid.
 */
function loftStack(
  at: Point,
  baseZ: number,
  rotation: number,
  p: LoftParams,
): { loops: Point[][]; rings: Point3[][] } | null {
  const loops = loftLoops(at, rotation, p);
  // A stack of one is refused by `alignSections` along with every other
  // degenerate case, rather than checked for twice.
  const aligned = alignSections(loops);
  if (!aligned) return null;
  return {
    loops,
    rings: aligned.map((ring, i) => ring.map((q) => lift(q, baseZ + p.sections[i].z))),
  };
}

/**
 * Which indices of the correspondence to run a longitudinal edge through.
 *
 * The same question `indicativeVerticals` answers for one outline, asked across
 * all of them: an index earns an edge if ANY section actually turns there. A
 * lofted square keeps its four corner lines even where it meets a circle, and a
 * circle-to-circle loft has no corners at all and falls back to four spaced
 * runs — which is what reads as a round form, and what stops a pair of
 * tessellated sections drawing the picket fence §16.9 refused for the cylinder.
 */
function loftLongitudinals(rings: readonly Point3[][]): number[] {
  const n = rings[0].length;
  const keep = new Set<number>();
  for (const ring of rings) {
    for (let i = 0; i < n; i++) {
      if (turnAt(ring, i, n) > CORNER_TURN) keep.add(i);
    }
  }
  if (keep.size >= 4) return [...keep].sort((a, b) => a - b);
  return [0, 1, 2, 3].map((k) => Math.round((k * n) / 4) % n);
}

/**
 * A cached mesh's triangles in world space.
 *
 * The one primitive whose geometry is not recomputed from parameters, so this is
 * where its frame is applied instead: `at` and `baseZ` place it, `rotation`
 * turns it about its own Z. That is what lets a boolean result MOVE, TURN and
 * SCALE like every other solid rather than being a special case in four
 * transforms — the same property the cached section gives an extrusion.
 */
export function meshFaces(
  mesh: MeshCache,
  at: Point,
  baseZ: number,
  rotation: number,
): Point3[][] {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const vertex = (v: number): Point3 => {
    const x = mesh.verts[v * 3];
    const y = mesh.verts[v * 3 + 1];
    return {
      x: at.x + x * cos - y * sin,
      y: at.y + x * sin + y * cos,
      z: baseZ + mesh.verts[v * 3 + 2],
    };
  };
  const out: Point3[][] = [];
  for (let i = 0; i + 2 < mesh.tris.length; i += 3) {
    out.push([vertex(mesh.tris[i]), vertex(mesh.tris[i + 1]), vertex(mesh.tris[i + 2])]);
  }
  return out;
}

/**
 * The edges of a face set worth drawing: creases, boundaries, and — when a view
 * direction is given — silhouettes.
 *
 * A mesh has no curves to take edges from, so neither of the obvious answers
 * works — every triangle edge is the picket fence §16.9 refused for the cylinder,
 * many times over, and the plan outline alone is not a 3D wireframe at all. An
 * edge shared by two triangles whose normals differ by more than a crease angle
 * is what a drafter reads as an edge: a cut through a box shows its new corners,
 * and a cut through a cylinder shows the rim without drawing every facet.
 *
 * An edge belonging to ONE triangle is drawn whatever its angle. It is a hole in
 * the surface, which should not happen in a body the kernel accepted — and if one
 * ever does, seeing it is the point.
 */
export function featureEdges(
  faces: readonly Point3[][],
  /**
   * Where the viewer is, when there is one. Given, the SILHOUETTE is included —
   * every edge where a face pointing this way meets one pointing away — which is
   * a view-dependent question and so has no answer without it.
   */
  toward?: Point3,
): Point3[][] {
  const edges = edgeAdjacency(faces);
  const out: Point3[][] = [];
  for (const { a, b, normals } of edges) {
    // An edge with ONE face is a hole in the surface. It should not occur in a
    // closed body, and seeing it when it does is the point.
    if (normals.length === 1) {
      out.push([a, b]);
      continue;
    }
    const [m, n] = normals;
    const crease = isCrease(m, n);
    const silhouette = toward !== undefined && facesPart(m, n, toward);
    if (crease || silhouette) out.push([a, b]);
  }
  return out;
}

/**
 * Every undirected edge of a face set, with the normals of the faces that use
 * it — the one walk `featureEdges` and `smoothEdges` both read.
 */
function edgeAdjacency(
  faces: readonly Point3[][],
): { a: Point3; b: Point3; normals: Point3[] }[] {
  const key = (p: Point3) => `${p.x},${p.y},${p.z}`;
  const edges = new Map<string, { a: Point3; b: Point3; normals: Point3[] }>();
  for (const f of faces) {
    if (f.length < 3) continue;
    const n = faceNormal(f);
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const ka = key(a);
      const kb = key(b);
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const found = edges.get(id);
      if (found) found.normals.push(n);
      else edges.set(id, { a, b, normals: [n] });
    }
  }
  return [...edges.values()];
}

/** Two faces meet at an edge a drafter reads as a corner (`CORNER_TURN`). */
const isCrease = (m: Point3, n: Point3): boolean =>
  m.x * n.x + m.y * n.y + m.z * n.z < Math.cos(CORNER_TURN);

/**
 * One face looks toward the viewer and the other away — the edge is on the
 * SILHOUETTE.
 *
 * Compared as two BOOLEANS rather than as a product, and the difference is not
 * cosmetic. A facet lying exactly edge-on to the viewer faces neither way — its
 * facing is zero — so a `facing × facing < 0` test fails on BOTH of its edges
 * and the silhouette disappears for that stretch. It happens whenever the view
 * lands mid-facet, which for a cylinder is most directions. Counting zero as
 * away-facing puts the outline on the last edge that really does face the
 * viewer.
 */
const facesPart = (m: Point3, n: Point3, toward: Point3): boolean =>
  m.x * toward.x + m.y * toward.y + m.z * toward.z > 0 !==
  n.x * toward.x + n.y * toward.y + n.z * toward.z > 0;

/** An edge between two faces that meet SMOOTHLY, with both faces' normals. */
export interface SmoothEdge {
  a: Point3;
  b: Point3;
  m: Point3;
  n: Point3;
}

/**
 * The edges of a face set where two faces meet SMOOTHLY (within
 * `SILHOUETTE_TURN`) — the only edges a silhouette can add, since a genuine
 * corner is drawn anyway.
 *
 * Split from `silhouetteOfSmooth` so the expensive half — walking every face —
 * is done once per body, and only the cheap half runs as the camera turns
 * (`render3d/wireframe.ts`'s `silhouetteOf`).
 */
export function smoothEdges(faces: readonly Point3[][]): SmoothEdge[] {
  const edges = edgeAdjacency(faces);
  const out: SmoothEdge[] = [];
  const sharp = Math.cos(SILHOUETTE_TURN);
  for (const { a, b, normals } of edges) {
    if (normals.length !== 2) continue;
    const [m, n] = normals;
    if (m.x * n.x + m.y * n.y + m.z * n.z >= sharp) out.push({ a, b, m, n });
  }
  return out;
}

/**
 * How sharply two faces may meet and still be one SMOOTH surface, for the
 * silhouette — deliberately looser than `CORNER_TURN`.
 *
 * ⚠ A cylinder tessellated coarsely has facets exactly 15° apart, which
 * `CORNER_TURN` calls corners — and a cylinder does not DRAW its facet edges
 * (its wireframe is two rims and four indicative lines, §16.9), so a silhouette
 * built only from edges under 15° lost the cylinder's sides entirely at a coarse
 * zoom. 45° keeps an octagon-tessellated round smooth, and still leaves out every
 * genuine corner a body draws anyway (a box's 90°).
 */
export const SILHOUETTE_TURN = Math.PI / 4;

/**
 * The SILHOUETTE a set of smooth edges adds, seen from `toward` — every smooth
 * edge where one face looks at the viewer and the other away. The same test
 * `featureEdges` applies (`facesPart`), so a preview and the scene cannot draw
 * two different outlines of one body.
 */
export function silhouetteOfSmooth(edges: readonly SmoothEdge[], toward: Point3): Point3[][] {
  const out: Point3[][] = [];
  for (const e of edges) if (facesPart(e.m, e.n, toward)) out.push([e.a, e.b]);
  return out;
}

/** The unit normal of a planar face, from its first three distinct corners. */
function faceNormal(f: readonly Point3[]): Point3 {
  const u = { x: f[1].x - f[0].x, y: f[1].y - f[0].y, z: f[1].z - f[0].z };
  const v = { x: f[2].x - f[0].x, y: f[2].y - f[0].y, z: f[2].z - f[0].z };
  const n = cross3(u, v);
  const len = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / len, y: n.y / len, z: n.z / len };
}

/**
 * A wedge's five defining points: the base ring, and the two top points above
 * the local −X edge. Everything the wedge draws and shades comes from these.
 */
function wedgeGeometry(at: Point, baseZ: number, rotation: number, p: WedgeParams) {
  const c = boxCorners(at, baseZ, rotation, p);
  // c[0..3] is the base ring CCW from local (−X,−Y); c[4..7] is the same ring
  // lifted. A wedge keeps only the two lifted points above the local −X edge.
  return { base: [c[0], c[1], c[2], c[3]], t0: c[4], t3: c[7] };
}

/**
 * The edges a solid draws as, in world space, as 3D polylines.
 *
 * Plain data and no three.js, for the same reason as the wireframe builder: what
 * a solid looks like is testable without a GPU.
 *
 * `tolerance` is world-space and only affects CURVED primitives. It is a
 * parameter rather than a stored field so the caller can facet finely when the
 * solid fills the view and coarsely when it does not — the same contract
 * `flatten` has.
 */
export function solidEdges(
  at: Point,
  baseZ: number,
  rotation: number,
  p: SolidPrimitive,
  tolerance = 0.1,
): Point3[][] {
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "extrusion":
      return ringEdges(at, baseZ, p.height, ringOf(at, rotation, p, tolerance));

    case "wedge": {
      const { base, t0, t3 } = wedgeGeometry(at, baseZ, rotation, p);
      const [c0, c1, c2, c3] = base;
      // Nine edges, which is what a triangular prism has: the base ring, the
      // single top EDGE, two true verticals at the high end, and the two slope
      // lines running down to the low end.
      return [
        [c0, c1, c2, c3, c0],
        [t0, t3],
        [c0, t0],
        [c3, t3],
        [t0, c1],
        [t3, c2],
      ];
    }

    case "sphere": {
      // THREE great circles — an equator and two meridians — which is what a
      // drafter reads as a sphere and what the conventional wireframe shows. A full
      // latitude/longitude grid at the tessellation density would be the picket
      // fence the cylinder already refused (§16.9).
      const c = { x: at.x, y: at.y, z: baseZ };
      return [
        horizontalCircle(at, p.radius, baseZ, tolerance),
        verticalCircle(c, p.radius, 0, tolerance),
        verticalCircle(c, p.radius, Math.PI / 2, tolerance),
      ];
    }

    case "sweep": {
      const points = sweepPath(at, rotation, p);
      const rings = sweepRings(points, p.pathClosed, p.section, baseZ, p.aligned, p);
      const closedSection = [...p.section, p.section[0]];
      const out: Point3[][] = [];
      // A section ring at each END, and at each CORNER of the path — not at every
      // station, which on a tessellated arc is the picket fence §16.9 already
      // refused once.
      const corners = new Set<number>([0, rings.length - 1]);
      const tan = pathTangents(points, p.pathClosed);
      for (let i = 1; i + 1 < tan.length; i++) {
        const dot = tan[i - 1].x * tan[i + 1].x + tan[i - 1].y * tan[i + 1].y;
        if (dot < Math.cos(CORNER_TURN)) corners.add(i);
      }
      for (const i of [...corners].sort((a, b) => a - b)) {
        out.push([...rings[i], rings[i][0]]);
      }
      // ...and a LONGITUDINAL line through every section vertex, which is what
      // makes a pipe read as following the path rather than as a stack of rings.
      for (let k = 0; k + 1 < closedSection.length; k++) {
        const run = rings.map((ring) => ring[k]);
        if (p.pathClosed) run.push(run[0]);
        out.push(run);
      }
      return out;
    }

    case "boolean":
    // ⚠ A fillet is a mesh body too, and every mesh-derived answer below is the
    // same for both. Falling through rather than repeating the body, so the two
    // cannot drift apart silently.
    case "fillet":
    case "chamfer":
    // ⚠ And an import is the third. It joins the fall-through rather than
    // repeating the body for the same reason — what a mesh looks like does not
    // depend on where the mesh came from.
    case "imported":
      return featureEdges(meshFaces(p.mesh, at, baseZ, rotation));

    case "loft": {
      const stack = loftStack(at, baseZ, rotation, p);
      if (!stack) return [];
      // Every section as drawn, at its own height — the body's real edges, and
      // the outlines a drafter picked. Not the resampled rings: those carry extra
      // points borrowed from the other sections, which are on the outline rather
      // than corners of it.
      const out = stack.loops.map((loop, i) =>
        loop.map((q) => lift(q, baseZ + p.sections[i].z)),
      );
      // ...and a run from bottom to top through the correspondence, which is what
      // makes a stack of outlines read as one body rather than as loose contours.
      for (const k of loftLongitudinals(stack.rings)) {
        out.push(stack.rings.map((ring) => ring[k]));
      }
      return out;
    }

    case "revolution": {
      const axis = revolutionAxis(at, baseZ, rotation);
      const { maxR } = sectionExtent(p.section);
      const n = circleSegments(maxR, tolerance);
      // FOUR section outlines, at the quadrants — the same choice the cylinder
      // made and for the same reason: one per facet is a picket fence.
      const out = [0, 0.25, 0.5, 0.75].map((f) => sectionAt(axis, p.section, f * TAU));
      // ...plus a circle at each CORNER of the section, which are the body's real
      // circular edges. A smoothly curved section has none, and then the four
      // outlines alone are what reads as a turned form.
      const flat = p.section.map((q) => ({ x: q.t, y: q.r }));
      for (const c of indicativeVerticals(
        eqPt(flat[0], flat[flat.length - 1]) ? flat : [...flat, flat[0]],
      )) {
        if (!(c.y > 0)) continue;
        const circle: Point3[] = [];
        for (let i = 0; i <= n; i++) {
          circle.push(
            sectionAt(axis, [profilePoint({ alongAxis: c.x, outFromAxis: c.y })], (i / n) * TAU)[0],
          );
        }
        out.push(circle);
      }
      return out;
    }

    case "torus": {
      const out = [horizontalCircle(at, p.radius + p.tubeRadius, baseZ, tolerance)];
      // The hole's own silhouette — but only when there IS a hole. A tube fatter
      // than the ring closes it, and drawing an inner circle then would draw a
      // rim that does not exist.
      if (p.radius > p.tubeRadius) {
        out.push(horizontalCircle(at, p.radius - p.tubeRadius, baseZ, tolerance));
      }
      // Four tube sections at the quadrants, for the same reason a cylinder gets
      // four verticals rather than one per facet.
      for (const f of [0, 0.25, 0.5, 0.75]) {
        const a = f * Math.PI * 2;
        const centre = {
          x: at.x + p.radius * Math.cos(a),
          y: at.y + p.radius * Math.sin(a),
          z: baseZ,
        };
        out.push(verticalCircle(centre, p.tubeRadius, a, tolerance));
      }
      return out;
    }
  }
}

/**
 * The solid's footprint in the XY plane — what the 2D pane draws and picks.
 *
 * Several LOOPS, not one. A cone frustum shows its base and its top as
 * concentric circles in plan, and returning only the outer one would draw a
 * frustum as a cylinder and leave its top edge unsnappable.
 */
export function solidFootprint(
  at: Point,
  rotation: number,
  p: SolidPrimitive,
  tolerance = 0.1,
): Point[][] {
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "extrusion":
      return ringLoops(at, ringOf(at, rotation, p, tolerance));

    case "wedge": {
      // A rectangle: the top edge projects exactly onto the base's −X edge, so
      // in plan a wedge and a box of the same size are the same outline.
      const { base } = wedgeGeometry(at, 0, rotation, p);
      return [[...base, base[0]].map((q) => ({ x: q.x, y: q.y }))];
    }

    case "sweep":
      return sweepPlanLoops(
        sweepPath(at, rotation, p),
        p.pathClosed,
        p.section,
        p.aligned,
        p,
      );

    case "boolean":
    case "fillet":
    case "chamfer":
    case "imported":
      // The kernel's own projection of the result, cached when it was evaluated.
      // Nothing here could recompute it: a cut cylinder's silhouette is neither
      // operand's outline, and the only thing that knows it is asynchronous.
      return p.plan.map((loop) => toWorld(at, rotation, loop));

    case "loft":
      // Every section, which between them bound the body's plan extent EXACTLY.
      // The argument is the sweep's: a ruled line from a point of one section to
      // a point of the next projects to a straight segment in plan, and a
      // segment's extreme along any direction is at one of its ends. So every
      // extreme the body has is on one of these loops — nothing between two
      // sections reaches outside them.
      return loftLoops(at, rotation, p);

    case "revolution":
      return revolutionLoops(at, rotation, p);

    case "sphere":
      // Its plan silhouette is the great circle, which is also its equator.
      return [circleLoop(at, p.radius, tolerance)];

    case "torus": {
      const loops = [circleLoop(at, p.radius + p.tubeRadius, tolerance)];
      // The HOLE. This is the case that makes footprints loops rather than one
      // loop: a torus drawn in plan as a filled-looking disc is a different
      // object, and its inner rim is a real edge a drafter will snap to.
      if (p.radius > p.tubeRadius) {
        loops.push(circleLoop(at, p.radius - p.tubeRadius, tolerance));
      }
      return loops;
    }
  }
}

const extentsOf = (loops: Point[][]): { minX: number; minY: number; maxX: number; maxY: number } | null => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const loop of loops) {
    for (const q of loop) {
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
      any = true;
    }
  }
  return any ? { minX, minY, maxX, maxY } : null;
};

const meshPlanBounds = (
  at: Point,
  rotation: number,
  verts: readonly number[],
): { minX: number; minY: number; maxX: number; maxY: number } | null => {
  if (verts.length < 3) return null;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (let i = 0; i + 2 < verts.length; i += 3) {
    const lx = verts[i]!;
    const ly = verts[i + 1]!;
    const wx = at.x + lx * cos - ly * sin;
    const wy = at.y + lx * sin + ly * cos;
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
    any = true;
  }
  return any ? { minX, minY, maxX, maxY } : null;
};

/**
 * The solid's EXACT plan extent.
 *
 * Deliberately not derived from `solidFootprint` for CURVED kinds: that is
 * tessellated, so its extent falls inside the true circle by up to the sagitta.
 * Bounds drive ZOOM EXTENTS and the R-tree, and geometry that indexes slightly
 * smaller than it draws is a picking bug that only appears at some zooms (§16.9
 * — facets are a display artefact and must not leak into anything measured).
 *
 * A box, a wedge and a pyramid have no such problem: their outlines are polygons,
 * which are exact at any tolerance, so deriving from them is not a shortcut.
 */
export function solidPlanBounds(
  at: Point,
  rotation: number,
  p: SolidPrimitive,
): { minX: number; minY: number; maxX: number; maxY: number } {
  switch (p.kind) {
    case "box":
    case "wedge":
    case "pyramid":
    case "extrusion":
    case "revolution":
    case "sweep":
    case "loft": {
      const b = extentsOf(solidFootprint(at, rotation, p));
      return b ?? { minX: at.x, minY: at.y, maxX: at.x, maxY: at.y };
    }
    case "boolean":
    case "fillet":
    case "chamfer":
    case "imported": {
      // Exact, not a shortcut. These outlines ARE polygons — and a cached section
      // is not an approximation of the solid, it is the solid's own definition, so
      // its extent is the true one by construction.
      // When `plan` is empty (e.g. imported OBJ/STL/ACIS bodies with no projected
      // outline), fall back to the mesh vertices' world XY bounds so R-tree
      // indexing, picking and Zoom Extents never see `Infinity`.
      const b = extentsOf(solidFootprint(at, rotation, p));
      if (b) return b;
      const mb = meshPlanBounds(at, rotation, p.mesh.verts);
      return mb ?? { minX: at.x, minY: at.y, maxX: at.x, maxY: at.y };
    }

    case "cylinder":
      // A circle is rotation-invariant, so `rotation` genuinely does not apply.
      return {
        minX: at.x - p.radius,
        minY: at.y - p.radius,
        maxX: at.x + p.radius,
        maxY: at.y + p.radius,
      };

    case "cone": {
      // The WIDER of the two circles: a frustum may flare outward, and bounding
      // it by the base alone would clip its own top edge out of the index.
      const r = Math.max(p.radius, Math.max(0, p.topRadius));
      return { minX: at.x - r, minY: at.y - r, maxX: at.x + r, maxY: at.y + r };
    }

    case "sphere":
      return {
        minX: at.x - p.radius,
        minY: at.y - p.radius,
        maxX: at.x + p.radius,
        maxY: at.y + p.radius,
      };

    case "torus": {
      // The OUTER reach. A torus's bounds are not its `radius` — that is the
      // centreline, and half the tube sits outside it.
      const r = p.radius + p.tubeRadius;
      return { minX: at.x - r, minY: at.y - r, maxX: at.x + r, maxY: at.y + r };
    }


  }
}

/** Is `q` within `tol` of any of these loops? */
function nearLoops(loops: Point[][], q: Point, tol: number): boolean {
  for (const f of loops) {
    for (let i = 0; i + 1 < f.length; i++) {
      const a = f[i];
      const b = f[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2)) : 0;
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if (Math.hypot(q.x - px, q.y - py) <= tol) return true;
    }
  }
  return false;
}

/**
 * Is `q` within `tol` of the solid's plan OUTLINE? Exact, not tessellated, for
 * the same reason as the bounds above.
 */
export function solidOutlineHit(
  at: Point,
  rotation: number,
  p: SolidPrimitive,
  q: Point,
  tol: number,
): boolean {
  switch (p.kind) {
    case "box":
    case "wedge":
    case "pyramid":
    case "extrusion":
    case "sweep":
    case "loft":
    case "boolean":
    case "fillet":
    case "chamfer":
    case "imported":
      // Polygon outlines — exact as drawn, so the picked loops are the true ones.
      return nearLoops(solidFootprint(at, rotation, p), q, tol);

    case "cylinder":
      // The TRUE circle, as spec.md §5.3's circle picks by its perimeter.
      return Math.abs(Math.hypot(q.x - at.x, q.y - at.y) - p.radius) <= tol;

    case "cone": {
      const d = Math.hypot(q.x - at.x, q.y - at.y);
      // Both true circles: a point exactly on a frustum's top edge, between two
      // facets, must still pick it.
      return (
        Math.abs(d - p.radius) <= tol || (p.topRadius > 0 && Math.abs(d - p.topRadius) <= tol)
      );
    }

    case "revolution":
      // Against the two section curves the pane actually DRAWS, so what picks and
      // what is visible agree. A revolve's true plan silhouette is an envelope,
      // which is not computed (recorded as a gap in spec.md §16.11).
      return nearLoops(revolutionLoops(at, rotation, p), q, tol);

    case "sphere":
      return Math.abs(Math.hypot(q.x - at.x, q.y - at.y) - p.radius) <= tol;

    case "torus": {
      const d = Math.hypot(q.x - at.x, q.y - at.y);
      // Both true circles, and the inner one only when the hole exists.
      return (
        Math.abs(d - (p.radius + p.tubeRadius)) <= tol ||
        (p.radius > p.tubeRadius && Math.abs(d - (p.radius - p.tubeRadius)) <= tol)
      );
    }
  }
}

/**
 * Scale every DIMENSION of a primitive uniformly (spec.md §6.4, §16.13).
 *
 * Per-kind rather than a spread over "the numeric fields", so adding a
 * primitive cannot silently forget one — the compiler asks. A pyramid is the
 * case that proves it: `sides` is a COUNT, and a spread would have scaled a
 * hexagon into a 12-gon.
 */
export function scalePrimitive(p: SolidPrimitive, factor: number): SolidPrimitive {
  switch (p.kind) {
    case "box":
    case "wedge":
      return {
        ...p,
        length: p.length * factor,
        width: p.width * factor,
        height: p.height * factor,
      };
    case "cylinder":
      return { ...p, radius: p.radius * factor, height: p.height * factor };
    case "cone":
      return {
        ...p,
        radius: p.radius * factor,
        topRadius: p.topRadius * factor,
        height: p.height * factor,
      };
    case "pyramid":
      return {
        ...p,
        radius: p.radius * factor,
        topRadius: p.topRadius * factor,
        height: p.height * factor,
      };
    case "sphere":
      return { ...p, radius: p.radius * factor };
    case "torus":
      return { ...p, radius: p.radius * factor, tubeRadius: p.tubeRadius * factor };
    case "sweep":
      // Both the section and the path: a sweep's size is the product of the two,
      // so scaling one alone would change the shape rather than its size.
      return {
        ...p,
        section: p.section.map((q) => ({ x: q.x * factor, y: q.y * factor })),
        path: p.path.map((q) => ({ x: q.x * factor, y: q.y * factor })),
        // The base point is a DISTANCE in the section's frame and scales with it.
        // The taper factor and the twist angle are a ratio and an angle, and
        // neither has a length to scale — a body scaled 3× is three times the
        // size and exactly as tapered and as twisted as it was.
        basePoint: p.basePoint && { x: p.basePoint.x * factor, y: p.basePoint.y * factor },
      };
    case "revolution":
      // Both coordinates: `t` is a distance along the axis and `r` a distance out
      // from it, so a uniform scale scales both. Scaling only `r` would stretch
      // the body into a shape the profile never had.
      return {
        ...p,
        section: p.section.map((q) =>
          profilePoint({ alongAxis: q.t * factor, outFromAxis: q.r * factor }),
        ),
      };
    case "imported":
      // ⚠ Vertices and plan, and NOT the file's units. A scale is a drafter
      // resizing this body in their drawing; the file it came from is unchanged
      // and will import at its own size again. There is nothing to keep in step.
      return {
        ...p,
        mesh: { ...p.mesh, verts: p.mesh.verts.map((v) => v * factor) },
        plan: p.plan.map((loop) => loop.map((q) => ({ x: q.x * factor, y: q.y * factor }))),
      };

    case "boolean":
      // Every vertex and the cached plan with it. A boolean's operands are
      // carried along by the transform commands and scale too, so a regenerate
      // would agree — but a scale has to be right for a result whose operands
      // have since been erased, exactly as a detached extrusion's does.
      return {
        ...p,
        mesh: { ...p.mesh, verts: p.mesh.verts.map((v) => v * factor) },
        plan: p.plan.map((loop) => loop.map((q) => ({ x: q.x * factor, y: q.y * factor }))),
        // A SLICE's plane scales with the body: its normal is a direction and is
        // untouched, its offset is a DISTANCE and is not. Left alone, a scaled
        // slice would re-cut through the middle of nowhere the next time its
        // source changed.
        plane: p.plane && { ...p.plane, offset: p.plane.offset * factor },
      };

    case "fillet":
      /**
       * ⚠⚠ **Deliberately NOT falling through to `boolean` above**, though the
       * mesh and plan are handled identically. A fillet carries a `radius`, and
       * a radius is a LENGTH: scaling the body 3× without it leaves a record
       * claiming a 2 mm round on a body whose rounds are 6 mm. The next
       * regenerate would then quietly undo the scale on exactly that feature.
       *
       * This is `loft`'s height and `pyramid`'s `sides` argument again — a
       * spread copies every field and is right only when no field is a
       * dimension. Here one is.
       */
      return {
        ...p,
        radius: p.radius * factor,
        mesh: { ...p.mesh, verts: p.mesh.verts.map((v) => v * factor) },
        plan: p.plan.map((loop) => loop.map((q) => ({ x: q.x * factor, y: q.y * factor }))),
      };

    case "chamfer":
      // ⚠ `fillet`'s argument, twice: BOTH distances are lengths. The face and
      // edge ids are names, not dimensions, and ride along unchanged.
      return {
        ...p,
        dBase: p.dBase * factor,
        dOther: p.dOther * factor,
        edges: [...p.edges],
        ...(p.sourceFaces ? { sourceFaces: [...p.sourceFaces] } : {}),
        mesh: { ...p.mesh, verts: p.mesh.verts.map((v) => v * factor) },
        plan: p.plan.map((loop) => loop.map((q) => ({ x: q.x * factor, y: q.y * factor }))),
      };

    case "loft":
      // Every section's outline AND its height above the base. The height is the
      // one a purely 2D reading would forget, and forgetting it would scale a
      // lofted block in plan while leaving it exactly as tall as it was.
      return {
        ...p,
        sections: p.sections.map((s) => ({
          ...s,
          loop: s.loop.map((q) => ({ x: q.x * factor, y: q.y * factor })),
          z: s.z * factor,
        })),
      };
    case "extrusion":
      // The cached loop is scaled here as well as being re-derived from the
      // scaled profile afterwards. Redundant only while the profile is still
      // there: a DETACHED extrusion — one whose source has gone — has nothing to
      // re-derive from, and would otherwise scale its height and keep its old
      // section.
      return {
        ...p,
        height: p.height * factor,
        loop: p.loop.map((q) => ({ x: q.x * factor, y: q.y * factor })),
        // The slide is a distance like the height, so it scales with the body.
        // Left alone, a scaled oblique extrusion would lean less and less.
        slide: p.slide && { x: p.slide.x * factor, y: p.slide.y * factor },
        // §16.11's region pick is a POSITION in the same local frame as the
        // loop, so it scales with it. Left alone, a solid scaled up keeps a
        // click that has since drifted outside its own outline, and the next
        // regenerate finds whatever region that landed in.
        region: p.region && {
          ...p.region,
          pick: { x: p.region.pick.x * factor, y: p.region.pick.y * factor },
        },
      };
  }
}

/**
 * Move the face at the far end of the solid from its base, by `distance` along
 * that face's own outward normal — §16.11's PRESSPULL, applied to a solid.
 *
 * Positive PULLS, so the body grows; negative PRESSES, so it shrinks. Measuring
 * along the face's normal rather than along world Z is what makes those two words
 * mean what they say for a solid built downward, where growing is downward too.
 *
 * A REASON rather than a null for the solids this cannot apply to, and the answer
 * is decided per kind rather than defaulted: a sphere has no flat face to press,
 * and a revolve's or a sweep's far end is not a face parallel to the construction
 * plane at all, so there is nothing the 2D pane could be pointing at. Guessing at
 * "the nearest parameter" for those would be a different command wearing this
 * one's name.
 */
export function pressPullTop(
  p: SolidPrimitive,
  distance: number,
): { primitive: SolidPrimitive } | { refusal: string } {
  /** Grown along its own direction, or a reason it cannot be. */
  const along = (extent: number): { to: number } | { refusal: string } => {
    const to = extent + Math.sign(extent) * distance;
    // Pressing a face past the base does not make a solid the other way up — it
    // makes one turned inside out through geometry that is no longer there.
    // Landing exactly ON the base is caught by the same test, `Math.sign(0)`
    // being 0 and so equal to neither direction.
    if (Math.sign(to) !== Math.sign(extent)) {
      return { refusal: "that would press the face through the solid's own base." };
    }
    return { to };
  };

  switch (p.kind) {
    case "box":
    case "wedge":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "extrusion": {
      // Everything with a HEIGHT: the top face is exactly that parameter, so
      // pressing it is the parametric edit §16.9 promises and not a mesh one.
      const next = along(p.height);
      return "refusal" in next ? next : { primitive: { ...p, height: next.to } };
    }

    case "loft": {
      // The top face IS the last cross-section, so pressing it moves that section
      // and leaves every outline alone — which is the loft's own definition of
      // what its top is.
      const zs = p.sections.map((s) => s.z);
      const next = along(zs[zs.length - 1] - zs[0]);
      if ("refusal" in next) return next;
      const moved = zs.slice(0, -1).concat(zs[0] + next.to);
      // The same rule creation enforces: a stack that doubles back is a body that
      // passes through itself, and pressing a top section down past the one below
      // it is exactly how a drafter would get there.
      const why = stackRefusal(moved);
      if (why) return { refusal: why };
      return {
        primitive: {
          ...p,
          sections: p.sections.map((s, i) => ({ ...s, z: moved[i] })),
        },
      };
    }

    case "fillet":
      // ⚠ Its own sentence, not the boolean one. A fillet DOES have parameters,
      // so "it has none" would be false — what it lacks is a top face to press,
      // because pressing one would have to re-round every edge that met it.
      return {
        refusal:
          "a filleted body cannot be pressed — its faces are rounded into one another. Press the solid it was made from and the fillet follows.",
      };

    case "chamfer":
      // ⚠ Not the fillet sentence. A chamfer follows its source since
      // 2026-10-20 — but only while the source keeps the same faces, and one
      // made before then never does — so "the chamfer follows" would be a
      // promise this cannot always keep. Chamfering again always works.
      return {
        refusal:
          "a chamfered body cannot be pressed — every bevel meeting the face would have to be cut again. Press the solid it was made from, then chamfer that.",
      };

    case "imported":
      // ⚠ Unlike a boolean, there is nothing to press instead — a boolean names
      // its operands and a fillet its source, and an import names a FILE, which
      // is not an object in this drawing. So the refusal ends rather than
      // redirecting, which is the honest shape for it.
      return {
        refusal:
          "an imported body has no parameters to press — it is a mesh read from a file.",
      };

    case "boolean":
      // True, and useful rather than a shrug: a boolean has no parameters
      // because it IS a mesh, but it does have operands, and the graph makes the
      // result follow when one of them changes.
      return {
        refusal:
          "a boolean result has no parameters to press — it is a mesh. Press one of the solids it was made from and the result follows.",
      };
    case "sphere":
      return { refusal: "a sphere has no flat face to press — every point of it curves away." };
    case "torus":
      return { refusal: "a torus has no flat face to press." };
    case "revolution":
      return {
        refusal:
          "a revolve has no top face — its ends are its own section, turned. Edit the profile to change it.",
      };
    case "sweep":
      return {
        refusal:
          "a sweep has no top face — its ends are its section, standing across the path. Edit the path to change its extent.",
      };
  }
}

/**
 * The solid's FACES, as world-space loops of 3 or 4 points.
 *
 * Used by DXF export today (§16.16 writes faceted 3DFACEs) and by §16.7's
 * shaded styles when they land — which is why it lives here rather than inside
 * the exporter. Curved primitives are faceted at `tolerance`, and §16.9's
 * warning applies: a boolean or a measurement taken off these facets is exact
 * only to the tessellation. Nothing measures them; the exporter states the loss.
 *
 * **Every face is wound counter-clockwise seen from OUTSIDE the solid**, at any
 * height sign. Shading needs a normal per face and deriving one from an
 * inconsistent winding is impossible, so the invariant is established here while
 * there are five primitives rather than retrofitted once a lit view shows some
 * faces inside out.
 */
export function solidFaces(
  at: Point,
  baseZ: number,
  rotation: number,
  p: SolidPrimitive,
  tolerance = 0.1,
): Point3[][] {
  switch (p.kind) {
    case "box":
    case "cylinder":
    case "cone":
    case "pyramid":
    case "extrusion":
      return ringFaces(at, baseZ, p.height, ringOf(at, rotation, p, tolerance));

    case "wedge": {
      const { base, t0, t3 } = wedgeGeometry(at, baseZ, rotation, p);
      const [c0, c1, c2, c3] = base;
      return orient(
        [
          [c3, c2, c1, c0], // base, facing down
          [c3, c0, t0, t3], // the vertical back, at the high end
          [c1, c2, t3, t0], // the slope
          [c0, c1, t0], // the −Y side triangle
          [c2, c3, t3], // the +Y side triangle
        ],
        p.height,
      );
    }

    case "sphere":
      return revolveFaces(
        zAxis(at, baseZ),
        sphereProfile(p.radius, tolerance),
        circleSegments(p.radius, tolerance),
      );

    case "sweep": {
      const rings = sweepRings(
        sweepPath(at, rotation, p),
        p.pathClosed,
        p.section,
        baseZ,
        p.aligned,
        p,
      );
      const faces: Point3[][] = [];
      const m = p.section.length;
      const last = p.pathClosed ? rings.length : rings.length - 1;
      for (let i = 0; i < last; i++) {
        const a = rings[i];
        const b = rings[(i + 1) % rings.length];
        for (let k = 0; k < m; k++) {
          const k2 = (k + 1) % m;
          // The same order a prism's side takes — around the near ring, then
          // across and back along the far one. (perpendicular, Z, tangent) is
          // right-handed, so a counter-clockwise section swept along the tangent
          // winds outward exactly as a CCW base extruded along +Z does.
          faces.push([a[k], a[k2], b[k2], b[k]]);
        }
      }
      // Caps only on an OPEN path — a closed sweep is a ring with no ends.
      // Ear-clipped, so a concave section caps correctly here too.
      if (!p.pathClosed) {
        // Triangulated over INDICES rather than over the points themselves: the
        // clipper returns the very objects it was given, so matching them back by
        // identity would work and would break the moment anything copied them.
        const tagged = p.section.map((q, i) => ({ x: q.x, y: q.y, i }));
        const ccw = area2(tagged) < 0 ? [...tagged].reverse() : tagged;
        for (const t of earClip(ccw) as { x: number; y: number; i: number }[][]) {
          const near = rings[0];
          const far = rings[rings.length - 1];
          // The near end faces BACK along the path and the far end forward, so
          // one of the two is reversed.
          faces.push([...t].reverse().map((q) => near[q.i]));
          faces.push(t.map((q) => far[q.i]));
        }
      }
      return faces;
    }

    case "boolean":
    case "fillet":
    case "chamfer":
    case "imported":
      return meshFaces(p.mesh, at, baseZ, rotation);

    case "loft": {
      const stack = loftStack(at, baseZ, rotation, p);
      if (!stack) return [];
      const { loops, rings } = stack;
      const n = rings[0].length;
      const faces: Point3[][] = [];
      for (let i = 0; i + 1 < rings.length; i++) {
        const lower = rings[i];
        const upper = rings[i + 1];
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n;
          // The very order a prism's side takes — around the lower ring, then
          // across and back along the upper one. A ring prism IS a loft of two
          // rings, so a loft that wound its sides any other way would disagree
          // with every §16.10 primitive about which side of a face is outside.
          faces.push([lower[k], lower[k2], upper[k2], upper[k]]);
        }
      }
      // Capped from the SECTIONS rather than from the resampled rings, so a
      // square end caps as a square. Ear-clipped, so a concave section caps
      // correctly here too.
      const first = p.sections[0];
      const last = p.sections[p.sections.length - 1];
      faces.push(...capFaces(at, loops[0], baseZ + first.z, false));
      faces.push(...capFaces(at, loops[loops.length - 1], baseZ + last.z, true));
      // A stack that DESCENDS is the ascending one mirrored through its base,
      // which inverts every normal — the same case a negative height is for a
      // prism, handled in the same one place.
      return orient(faces, last.z - first.z);
    }

    case "revolution":
      return revolveFaces(
        revolutionAxis(at, baseZ, rotation),
        // No re-orientation needed, and that is provable rather than hopeful:
        // `profileLoop` hands back a counter-clockwise outline, and projecting it
        // onto the axis frame is a ROTATION, which preserves orientation. So a
        // section is CCW in (t, r) by the time it gets here, which is exactly
        // `revolveFaces`'s contract.
        p.section,
        circleSegments(sectionExtent(p.section).maxR, tolerance),
      );

    case "torus":
      return revolveFaces(
        zAxis(at, baseZ),
        torusProfile(p.radius, p.tubeRadius, tolerance),
        // Faceted for the OUTER circle, which is the longest one the sweep has
        // to follow — using the centreline would under-facet the outside.
        circleSegments(p.radius + p.tubeRadius, tolerance),
      );
  }
}
