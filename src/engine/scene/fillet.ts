import { filletDraftSolid, filletMesh, tolerance, type RefusalKey } from "@amalgative/geometry-kernel";
import { filletLimit } from "../geometry/filletLimit";
import { pointsEqual } from "../geometry/vec";
import type { MeshCache, Point3, SolidPrimitive } from "./solid";
import { uprightTwin } from "./upright";
import { solidKindTermOf, type SolidKindTerm } from "./solidKindTerm";

/** The kernel's filletable solids, as Draft builds them. */
type FilletSolidInput = Parameters<typeof filletMesh>[0];

/**
 * §16.13's FILLET — rounding a solid's edges, evaluated by the geometry kernel.
 *
 * ⚠⚠ **Draft decides WHETHER, the kernel computes WHAT.** The radius limit is
 * answered here by `filletLimit`, from the solid's own dimensions, before the
 * kernel is asked anything. That is not duplication:
 *
 * - *"The kernel said no"* is not a sentence a drafter can act on. A limit Draft
 *   computes can be stated with the number, and names the dimension that binds.
 * - *"The kernel said yes"* is not evidence either. The reference kernel reports
 *   `IsDone()` and a volume of 17740.09 for a fillet that cannot exist on a prism 20 tall
 *   with r = 11, and returns 0.0000 for the same shape built another way. A validity
 *   answer that depends on which library is behind it is not a validity answer.
 *
 * ⚠ So a refusal Draft can make itself is made here, and the kernel's own
 * refusals are mapped rather than surfaced raw — its keys name ITS taxonomy,
 * and a drafter reading Draft should get Draft's sentences.
 */

/** Why a solid cannot be filleted, as a catalogue key Draft owns. */
export type FilletRefusal =
  | { readonly key: "filletSolid.refuse.isMesh" }
  /**
   * ⚠ `kind` is a TERM (`solidKindTermOf`), rendered by `solidKindName` where it
   * is said — never the kind id spliced into English. A tapered extrusion is a
   * `taperedExtrusion` here, which is the kernel's own, more precise, name for it.
   */
  | { readonly key: "filletSolid.refuse.notPrimitive"; readonly kind: SolidKindTerm }
  /**
   * ⚠⚠ **"No edge, ever" — NOT a gap.** A sphere and a closed torus are smooth
   * all over, so filleting one is undefined rather than unbuilt, and no tier
   * will close them. Folding this into `notPrimitive` would file a settled
   * question under "not built yet", which the note on `unknownKind` below
   * explains is how a thing never gets looked at again.
   */
  | { readonly key: "filletSolid.refuse.hasNoEdge"; readonly kind: SolidKindTerm }
  /**
   * ⚠⚠ **This key now covers TWO situations, and its name only says one.**
   *
   * Originally: neither side knows this kind. Since the pin moved to `cc66421`
   * it also covers *Draft's converter lags a kind the kernel DOES know* — a
   * wedge and a pyramid both fillet in the kernel and `toKernelSolid` returns
   * `null` for them. Both are genuinely drift, so the behaviour is right and the
   * NAME is doing double duty; Draft's PM flagged that rather than objecting to
   * it, and it is written here so the next reader is not surprised by a
   * `unknownKind` on a kind the kernel plainly knows.
   *
   * ⚠ The drafter-facing sentence is *"This solid cannot be filleted ({kind})."* — true of
   * both, and deliberately silent about which side is behind, because that is
   * not something a drafter can act on.
   */
  | { readonly key: "filletSolid.refuse.unknownKind"; readonly kind: SolidKindTerm }
  | { readonly key: "filletSolid.refuse.degenerate" }
  | { readonly key: "filletSolid.refuse.radiusNotPositive" }
  /**
   * ⚠⚠ **`limit` is a number Draft COMPUTED, and one the asked radius is over.**
   * The kinds `filletLimit` cannot measure (wedge, pyramid, extrusion,
   * revolution) are refused by the kernel, and this variant used to carry `NaN`
   * for them, so a drafter read *"The largest that does is NaN."* Those, and a
   * radius the kernel refused AT Draft's own limit (a box's half-side exactly,
   * which read *"A radius of 10 does not fit… The largest that does is 10."*),
   * are `radiusDoesNotFit`, which quotes nothing it does not have.
   */
  | { readonly key: "filletSolid.refuse.radiusTooLarge"; readonly asked: number; readonly limit: number }
  | { readonly key: "filletSolid.refuse.radiusDoesNotFit"; readonly asked: number };

export type FilletOutcome =
  | {
      readonly ok: true;
      readonly mesh: MeshCache;
      readonly volume: number;
      readonly area: number;
      /**
       * ⚠⚠ **False when the kernel could not mesh to the tolerance it was asked
       * for**, which §13.2 requires be REPORTED rather than absorbed. The solid
       * is perfectly drawable either way — the flag claims only that the bound
       * was not verified, not that anything is wrong.
       *
       * It did not exist until 2026-09-04. `filletMesh` returned a bare mesh, so
       * a request at a fine tolerance and one at a coarse tolerance came back
       * indistinguishable — the kernel's segment count stops at a cap, and its
       * revolve path gave up after eight passes, and both returned that mesh as
       * a plain success. **An ABSENT signal, found by asking what Draft actually
       * reads off the kernel's results — `.ok`, the refusal and the mesh — and
       * not by anything going wrong.**
       */
      readonly withinTolerance: boolean;
    }
  | { readonly ok: false; readonly refusal: FilletRefusal };

/**
 * The kernel's refusal keys, mapped onto Draft's.
 *
 * ⚠⚠ **A table, not a passthrough, and the three solid refusals mean genuinely
 * different things** — the kernel session split them after a mutant showed one
 * key covering all three changed no behaviour:
 *
 * - `IsMesh` is a **boundary**. A booleaned body's parameters are gone; no later
 *   version of anything brings them back.
 * - `NotPrimitive` is a **gap**. Sphere, torus, wedge, pyramid, sweep, loft — a
 *   name that comes off a list when someone builds it.
 * - `UnknownKind` is **neither**. Draft grew a solid kind the kernel has never
 *   seen, which means the two repositories have drifted and is worth reporting
 *   rather than working around.
 *
 * A default that swallowed an unrecognised key would turn drift into a gap, so
 * there isn't one: an unmapped key is returned as `unknownKind`, which is what
 * an unmapped key actually means.
 */
/**
 * ⚠⚠ **KEYED BY THE KERNEL'S OWN UNION, so a RENAME is a build error.**
 *
 * This was `Record<string, …>`, and a string key accepts anything — so when the
 * kernel renames a refusal, **nothing fails**: not `tsc`, not the suite. The
 * entry simply stops matching, the key falls through to `unknownKind`, and a
 * drafter who filleted an ordinary SPHERE is told *"Draft has a solid kind the
 * kernel has never seen"*. ⚠ **A correct drift report, fired by the drift it
 * exists to report, describing the wrong thing** — and only a test that drove a
 * real refusal through the real kernel would catch it.
 *
 * ⚠ `Partial<Record<…>>` rather than the full `Record`: Draft handles the fillet
 * refusals and not the fifty-odd others, so **coverage is not the property
 * wanted — the KEYS EXISTING is.** That is the opposite call from
 * `rendererCensus`'s, and for the opposite reason: there, every member must be
 * handled; here, every name must be real.
 */
const KERNEL_REFUSALS: Partial<
  Record<RefusalKey, Exclude<FilletRefusal["key"], "filletSolid.refuse.radiusDoesNotFit">>
> = {
  "geometry.refuse.filletSolidIsMesh": "filletSolid.refuse.isMesh",
  "geometry.refuse.filletSolidNotPrimitive": "filletSolid.refuse.notPrimitive",
  /* ⚠ Added when the pin moved to cc66421. The kernel split its gap list on
     2026-09-07 — `sphere` and `torus` came off `KNOWN_UNFILLETABLE` into a new
     `EDGELESS_SOLIDS`, with this key. Draft had never heard of it, so it fell
     through to `unknownKind` exactly as the note below says an unmapped key
     will. The contract behaved as documented; only this table was behind. */
  "geometry.refuse.filletSolidHasNoEdge": "filletSolid.refuse.hasNoEdge",
  "geometry.refuse.filletSolidUnknownKind": "filletSolid.refuse.unknownKind",
  "geometry.refuse.filletSolidDegenerate": "filletSolid.refuse.degenerate",
  "geometry.refuse.filletRadiusNotPositive": "filletSolid.refuse.radiusNotPositive",
  "geometry.refuse.filletRadiusTooLarge": "filletSolid.refuse.radiusTooLarge",
};

/**
 * Tessellation fineness for a filleted body.
 *
 * ⚠ Derived from the RADIUS rather than fixed. A 2 mm fillet and a 2 m one need
 * the same number of facets to look round, and a constant would over-facet the
 * first or visibly polygonise the second — the same argument §5.8's sampler
 * makes for deriving its tolerance from the curve.
 *
 * ⚠⚠ **AND IT IS A SAFETY PROPERTY, which nothing recorded until 2026-09-04.**
 * Dividing by the radius makes the facet count SCALE-INVARIANT: the thing that
 * would make a body need more triangles is the same thing that loosens the
 * tolerance, so the count cannot run away. Measured — a filleted cylinder gives
 * 5408 triangles at every scale from 1e-4 to 1e+4, eight orders of magnitude.
 *
 * The geometry-kernel session drove its mesher to 4.9 million triangles at a
 * fixed fine tolerance and **the process died**: `FATAL ERROR: Ineffective
 * mark-compacts near heap limit`. An OOM is the one failure a caller cannot
 * handle, log or explain, because there is no refusal after it. Draft never
 * reached that, and this rule is the only reason — not a cap, not a check, a
 * formula whose safety was a side effect nobody had written down.
 *
 * **Anyone replacing this with a constant to make tessellation predictable would
 * remove an OOM guard without knowing one was here.** `scaleInvariantMesh` in
 * the tests is what stops that being a comment nobody re-reads. The kernel now
 * caps at a million triangles as well, so the two sides fail at the same size
 * rather than at whichever number each was written with.
 */
export const meshTolerance = (radius: number) => Math.max(radius / 200, 1e-6);

/**
 * §16.13's FILLET of `source`, in its own local frame.
 *
 * ⚠⚠ **A body built DOWNWARD is rounded as its upright twin, mirrored back**
 * (`uprightTwin`). The kernel builds only a positive height and Draft's own
 * limit read a negative one as no size at all, so EXTRUDE −12 then FILLET 1
 * refused a 100 × 50 × 12 slab with *"This solid has no size in at least one
 * direction"* — and so did BOX, CYLINDER, CONE and PYRAMID with a negative
 * height (measured, fix/066-extrude-tilted). Rounding commutes with a mirror,
 * so the twin's fillet with z negated IS the downward body's — and its winding
 * is reversed with it, or the mirror would turn it inside out.
 */
export function filletSolidMesh(source: SolidPrimitive, radius: number, modelling = 1e-9): FilletOutcome {
  const { primitive, mirrored } = uprightTwin(source);
  const out = filletUpright(primitive, radius, modelling);
  return out.ok && mirrored ? { ...out, mesh: mirroredInBase(out.mesh) } : out;
}

/**
 * A mesh mirrored in its local base plane z = 0: every z negated, and every
 * triangle's winding reversed so it still faces OUT. A reflection reverses
 * orientation; without the second half the volume would come back negative.
 */
export function mirroredInBase(m: MeshCache): MeshCache {
  const verts = m.verts.map((v, i) => (i % 3 === 2 ? -v : v));
  const tris: number[] = [];
  for (let t = 0; t + 2 < m.tris.length; t += 3) tris.push(m.tris[t], m.tris[t + 2], m.tris[t + 1]);
  return { verts, tris };
}

function filletUpright(
  p: SolidPrimitive,
  radius: number,
  modelling: number,
): FilletOutcome {
  // ⚠ Draft's own answer FIRST, so the common refusal carries a number the
  // drafter can act on rather than a kernel's key.
  if (!(radius > 0)) return { ok: false, refusal: { key: "filletSolid.refuse.radiusNotPositive" } };
  /**
   * ⚠ A CHAMFERED body is a mesh, and Draft knows it before the kernel does:
   * `chamfer` is a kind Draft added, so it is not on the `MESH_BODIES` of the
   * kernel pinned before the switch (`83a6704`), and the name-only probe below
   * would come back as `unknownKind` — drift, which it is not. Its parameters
   * went into the bevel exactly as a boolean's went into the cut. The public
   * kernel (`ea9a1c7`) lists it, and refuses it as `filletSolidIsMesh` — mapped
   * to this same key — so after the switch this line agrees with the kernel
   * rather than standing in for it.
   */
  if (p.kind === "chamfer") return { ok: false, refusal: { key: "filletSolid.refuse.isMesh" } };
  const limit = filletLimit(p);
  if (limit.kind === "degenerate") {
    return { ok: false, refusal: { key: "filletSolid.refuse.degenerate" } };
  }
  /**
   * ⚠⚠ **Draft pre-checks only the kinds where its limit is MEASURED to agree
   * with the kernel's, and cone is not one of them.**
   *
   * Binary-searching the kernel's own boundary against `filletLimit` on
   * 2026-09-04:
   *
   * | solid | Draft | kernel |
   * |---|---|---|
   * | box 40x30x20 | 10.000000 | 10.000000 |
   * | cylinder r6 h10 | 5.000000 | 5.000000 |
   * | cone 10->2 h20 | 1.354066 | **2.954066** |
   * | cone 10->0 h20 | **16.180340** | 6.180340 |
   *
   * ⚠⚠ **RESOLVED, and Draft was wrong.** `coneAngles` returned the SUPPLEMENT
   * of the interior angle — `PI/2 + alpha` where the cross-section gives
   * `PI/2 - alpha` — so `tan` of half each were reciprocals, which is why the
   * apex answer was 16.18 against 6.18 on a base radius of 10. Fixed, and Draft
   * now matches the reference kernel's measured bracket on both cones to 1e-7. Cone
   * is back in the agreed set.
   *
   * ⚠ I had an EXPLANATION for the frustum half before I had the cause —
   * `FilletedSolid.collapsedFaces` exists, so a face vanishing is legal and my
   * limit looked too strict. That story fitted one of the two cases and was not
   * the reason for either. A narrative that accounts for half a discrepancy is
   * not a diagnosis.
   *
   * ⚠ The deferral was still the right call while it stood: shipping a limit
   * measured to be wrong, on the argument that Draft should own the question,
   * would have been preferring the principle to the number.
   */
  /**
   * ⚠ **Removing this check is currently an EQUIVALENT mutant, and here is the
   * condition under which it stops being one.** For box and cylinder the kernel
   * refuses the same radii to the digit, so Draft's pre-check changes no
   * observable answer and a mutant deleting it survives the whole suite.
   *
   * It is kept because the equivalence is a coincidence of agreement, not a
   * property: it dies the day Draft's limit and the kernel's diverge for either
   * kind — which they already do for cone — or the day Draft has to answer
   * without the kernel present. Recorded rather than removed, because an
   * equivalence that names its expiry is a dated claim a later run collects on,
   * and one that says "cannot matter" is a guess with a comment on it.
   */
  const AGREED: readonly string[] = ["box", "cylinder", "cone"];
  if (limit.kind === "limit" && AGREED.includes(p.kind) && radius > limit.max) {
    return {
      ok: false,
      refusal: { key: "filletSolid.refuse.radiusTooLarge", asked: radius, limit: limit.max },
    };
  }

  const tol = tolerance(modelling, meshTolerance(radius));
  if (!tol.ok) return { ok: false, refusal: { key: "filletSolid.refuse.degenerate" } };

  /**
   * ⚠⚠ **THE KERNEL CATEGORISES THE KIND, not this function, and the order is
   * the whole point.** `filletDraftSolid` takes `{kind, [field]: unknown}` on
   * purpose — it must accept a kind it has never heard of in order to name it —
   * and it distinguishes three refusals that mean different things: a booleaned
   * body is a BOUNDARY, an unfilletable primitive is a GAP, an unrecognised kind
   * is DRIFT.
   *
   * The first version of this asked `toKernelSolid` first and refused anything
   * it could not convert as `notPrimitive`. That collapsed all three into a gap:
   * a booleaned body reported *"the kernel has not got to this shape yet"* when
   * its parameters are gone and no version ever will. **I reintroduced exactly
   * the distinction the kernel session split after a mutant showed one key
   * covering all three changed no behaviour** — and only saw it because a
   * `boolean` fixture printed the wrong category.
   */
  const solid = toKernelSolid(p);

  /**
   * ⚠⚠ **Convert when we can; ask the kernel to CATEGORISE when we cannot.**
   *
   * Both halves were wrong once. Asking `toKernelSolid` first and refusing what
   * it could not convert collapsed the three refusals into one — a booleaned
   * body reported as a gap. Passing Draft's RAW primitive instead broke
   * revolution, whose section is `{t, r}` where the kernel's is `{x, y}`: the
   * kernel correctly refused a section it could not read, and the refusal named
   * the wrong problem.
   *
   * So a kind Draft can convert goes through converted, and a kind it cannot is
   * handed only its NAME — which is all `filletDraftSolid` needs to tell a
   * boundary from a gap from drift, and is the whole reason it takes a loose
   * shape.
   */
  const forCheck: { kind: string; [field: string]: unknown } = solid
    ? { ...solid }
    : { kind: p.kind };
  const measured = filletDraftSolid(forCheck, radius, tol.value);
  if (!measured.ok) {
    /**
     * ⚠⚠⚠ **A `degenerate` refusal on a NAME-ONLY probe says nothing about the
     * drafter's solid — no fields were sent for the kernel to measure.**
     *
     * It means the kernel accepts this KIND and wanted its parameters, so what
     * it has actually reported is that Draft cannot build a solid the kernel
     * CAN fillet. That is drift, and `unknownKind` is the key for it.
     *
     * ⚠ Live since the pin moved to cc66421: `wedge` and `pyramid` came off the
     * kernel's `KNOWN_UNFILLETABLE` on 2026-09-07 because they have edges and it
     * meshes them, but `toKernelSolid` still returns `null` for both. Without
     * this branch a drafter filleting a perfectly well-formed wedge is told
     * *"this solid has no size in at least one direction"* — **false, and
     * unactionable.** The `!solid` check below could never catch it, because the
     * kernel refuses for missing fields BEFORE that line is reached.
     */
    if (!solid && measured.refusal.key === "geometry.refuse.filletSolidDegenerate") {
      return { ok: false, refusal: { key: "filletSolid.refuse.unknownKind", kind: solidKindTermOf(p) } };
    }
    return { ok: false, refusal: mapRefusal(measured.refusal, p, radius) };
  }

  // ⚠ The kernel accepted the KIND but Draft could not build it. That is not a
  // gap — it is this file and the kernel disagreeing about which solids are
  // filletable, which is drift.
  if (!solid) return { ok: false, refusal: { key: "filletSolid.refuse.unknownKind", kind: solidKindTermOf(p) } };

  const mesh = filletMesh(solid, radius, tol.value);
  if (!mesh.ok) return { ok: false, refusal: mapRefusal(mesh.refusal, p, radius) };

  return {
    ok: true,
    mesh: flatten(mesh.value.mesh, p),
    volume: measured.value.volume,
    area: measured.value.area,
    withinTolerance: mesh.value.withinTolerance,
  };
}

/**
 * Draft's primitive as the kernel's, or null where the kernel has no such solid.
 *
 * ⚠ The five it fillets are the five whose parameters mean the same thing on
 * both sides. Everything else returns null and is refused as a GAP — which is
 * the truthful category: a sphere is a shape the kernel has not got to, not a
 * shape Draft failed to describe.
 */
export function toKernelSolid(p: SolidPrimitive): FilletSolidInput | null {
  switch (p.kind) {
    case "box":
      return { kind: "box", length: p.length, width: p.width, height: p.height };
    case "cylinder":
      return { kind: "cylinder", radius: p.radius, height: p.height };
    case "cone":
      return { kind: "cone", radius: p.radius, topRadius: p.topRadius, height: p.height };
    /**
     * ⚠⚠ **Pass-throughs, and the field names matching is NOT why.** This file
     * records a `{t,r}` → `{x,y}` transposition as its most dangerous line — two
     * structurally identical types with swapped meanings, which compiled against
     * both. So the axes were MEASURED, not assumed:
     *
     *     wedge L10 W10 H10   volume 499.897  vs an analytic half-box 500
     *     wedge L20 W10 H10   volume 999.851  area 717.642
     *     wedge L10 W20 H10   volume 999.829  area 776.000
     *
     * ⚠ **Volume alone is blind here** — both asymmetric wedges are 1000, so it
     * cannot see a length/width swap. The AREAS distinguish them, and they match
     * an analytic ramp sloping along LENGTH (723.607 and 782.843, each a little
     * higher because a 0.05 fillet rounds the convex edges away). Draft slopes the
     * same way: `solid.ts` keeps the lifted points *"above the local −X edge"* and
     * `boxCorners` sets `hl = p.length / 2`, so length IS local X on both sides.
     *
     * ⚠ A pyramid's `radius` is the CIRCUMradius in both — `s4 r5 t0 h10` gives
     * 166.616 against an analytic 166.667.
     *
     * ⚠ Neither gains a `filletLimit` case, and that is deliberate rather than
     * missing: `extrusion` and `revolution` are mapped here and already fall to
     * `filletLimit`'s `unknown`, where `filletCommand` sets `max = null`, skips
     * the up-front bound and lets the kernel refuse an over-large radius. An
     * up-front limit for these two would be an improvement, not a prerequisite.
     */
    case "wedge":
      return { kind: "wedge", length: p.length, width: p.width, height: p.height };
    case "pyramid":
      return {
        kind: "pyramid",
        sides: p.sides,
        radius: p.radius,
        topRadius: p.topRadius,
        height: p.height,
      };
    case "extrusion":
      // ⚠⚠ **A solid missing its own geometry must REFUSE, not throw.** Draft's
      // types make `loop` and `section` required, so a well-formed model cannot
      // reach this -- but entities are loaded with `JSON.parse` (§13.1), and a
      // truncated or hand-edited save produces an object that satisfies `kind`
      // and nothing else. Reading `.map` off it crashed the command where every
      // other unsupported input gets a sentence. `null` here becomes a refusal
      // upstream, which is the same answer the drafter would get for a sphere.
      if (!Array.isArray(p.loop)) return null;
      return {
        kind: "extrusion",
        loop: kernelLoop(p.loop),
        height: p.height,
        ...(p.slide ? { slide: { x: p.slide.x, y: p.slide.y } } : {}),
        ...(p.taper === undefined ? {} : { taper: p.taper }),
      };
    /**
     * ⚠⚠ **`r` becomes `rho` and `t` becomes `z` — radial to radial, axial to
     * axial — and this used to be the most dangerous line in the file.**
     *
     * Draft stores a half-section as `{t, r}`: how far ALONG the axis, and how
     * far OUT from it. The kernel took `Vec2` and decided which points lay on
     * the axis with `p.x > tol.modelling`, so its X was the RADIUS and its Y the
     * axial coordinate — **two structurally identical types with transposed
     * meanings.** `{x: q.t, y: q.r}` compiled against BOTH and was silently
     * wrong: it revolved the section turned on its side, producing a solid of
     * the right size that closed and was not the shape anybody asked for, with
     * nothing downstream able to disagree.
     *
     * The kernel session renamed the fields to `{rho, z}` at `spike-4` at my
     * request. ⚠⚠ **It does NOT make the transposition a compile error, and I
     * nearly wrote here that it did.** Checked instead of assumed:
     *
     *     { rho: q.t, z: q.r }   // the swap that matters — tsc ACCEPTS this
     *     { x: q.r, y: q.t }     // the old field names — tsc rejects this
     *
     * Both `t` and `r` are `number`, so putting the axial value in `rho` is
     * structurally valid and always will be. What the rename actually bought is
     * that it broke the BUILD on migration, forcing this seam to be re-derived
     * consciously rather than carried across by pattern-match — real, and not
     * the same as making the error impossible.
     *
     * **The only thing that catches the swap is the revolved-rectangle test**,
     * which requires a revolved rectangle to equal the cylinder it describes.
     * Verified by making the swap and watching that test — and only that test —
     * fail. Nominal types on both sides would close it properly; until then the
     * guard is load-bearing and must not be deleted as redundant.
     *
     * ⚠ Checked by hand against BOTH sides rather than by matching letters:
     * §16.11 says `t` is "along the axis from its origin, `r` out from it", and
     * the kernel says `rho` is "distance OUT FROM the axis" and `z` is "position
     * ALONG" it. `t`/`z` are the axial pair, `r`/`rho` the radial one.
     */
    case "revolution":
      // ⚠ Same guard as `extrusion` above, and for the same reason.
      if (!Array.isArray(p.section)) return null;
      // ⚠⚠ The closing repeat dropped, as `kernelLoop` drops an extrusion's —
      // and for the same reason, found the same way a second time. REVOLVE
      // stores its section CLOSED (`sectionOf` maps every point `profileLoop`
      // gives, the repeat included) and the kernel reads a zero-length side, so
      // FILLET refused EVERY revolved solid REVOLVE made with "This solid has no
      // size in at least one direction" (measured, fix/066-revolve-rebuild).
      // Every revolution fillet test built its section by hand, open.
      {
        const s = p.section;
        const last = s[s.length - 1];
        const closed = s.length > 1 && !!last && pointsEqual({ x: s[0]!.t, y: s[0]!.r }, { x: last.t, y: last.r });
        return { kind: "revolution", section: (closed ? s.slice(0, -1) : s).map((q) => ({ rho: q.r, z: q.t })) };
      }
    default:
      return null;
  }
}

/**
 * An extrusion's stored loop in the KERNEL's form: its closing repeat dropped.
 *
 * ⚠⚠ **The two sides keep a loop differently, and both are right on their own
 * side.** Draft stores it CLOSED — `profileLoop` writes the first point again at
 * the end, `regionSolid` does it through `closeLoop`, and `solid.ts`'s `ringFaces`
 * walks `i + 1 < base.length`, so an open loop there would leave out the last
 * side wall. The kernel walks it MODULO its length, so the repeated point is a
 * side of length zero.
 *
 * Until 2026-10-03 the loop crossed unchanged, and the kernel did what that
 * says: FILLET refused EVERY solid EXTRUDE made (*"This solid has no size in at
 * least one direction"*), and CHAMFER SOLID's topology had a phantom side face
 * `s{n}` with no area — so any bevel touching it *"would cut a whole face
 * away"*, and the bottom rim's edges were tagged to the wrong sides. Nothing
 * failed, because every FILLET and CHAMFER test built its extrusion by hand with
 * an OPEN loop — the kernel's form, which EXTRUDE never stores.
 *
 * ⚠ The closing point is dropped by `pointsEqual`, the rule `profileLoop`
 * closes by, so a loop that misses closing by a rounding error (a tessellated
 * circle, a loop carried through MIRROR or SCALE) is still read as closed. An
 * open loop passes through untouched. Dropping the LAST point keeps every
 * other index where it was, so the kernel's `s{i}` and `v{i}` ids for the
 * sides that exist are the same before and after.
 */
export function kernelLoop(loop: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const out = loop.map((q) => ({ x: q.x, y: q.y }));
  if (out.length > 1 && pointsEqual(out[0]!, out[out.length - 1]!)) out.pop();
  return out;
}

function mapRefusal(r: { key?: unknown }, p: SolidPrimitive, radius: number): FilletRefusal {
  /**
   * ⚠ The cast is at the BOUNDARY, where the value genuinely is an unknown
   * string: this arrives from the kernel at runtime and may be anything,
   * including a key from a version Draft has never seen. **The guarantee lives
   * in the map's declaration above, not here** — a rename fails the build there,
   * and an unrecognised key still lands in the `undefined` branch below, which
   * is what `unknownKind` is for.
   */
  const mapped = KERNEL_REFUSALS[String(r.key ?? "") as RefusalKey];
  switch (mapped) {
    case "filletSolid.refuse.notPrimitive":
    case "filletSolid.refuse.hasNoEdge":
      return { key: mapped, kind: solidKindTermOf(p) };
    case "filletSolid.refuse.unknownKind":
    case undefined:
      // ⚠ An unmapped key IS drift — a refusal this build has never heard of,
      // from a kernel that has moved. Reporting it as a gap would file a
      // disagreement between two repositories under "not built yet".
      return { key: "filletSolid.refuse.unknownKind", kind: solidKindTermOf(p) };
    case "filletSolid.refuse.radiusTooLarge": {
      /**
       * ⚠⚠ The kernel refused a radius Draft's own limit ACCEPTED — which
       * happens wherever Draft has no limit for the kind (`unknown`: a wedge,
       * pyramid, extrusion or revolution), and at a box's or cylinder's limit
       * EXACTLY, where the kernel's bound is strict and Draft's prompt is not.
       *
       * ⚠ Neither has a number that is true to quote. This quoted `NaN` for the
       * first — *"The largest that does is NaN."* — and, for the second, a
       * "largest" equal to the radius just refused. A limit is quoted only when
       * Draft computed one AND the radius is over it; otherwise the refusal
       * says it does not fit and nothing more. The ASKED radius is Draft's own,
       * not read back from the kernel's params, so it cannot be missing either.
       */
      const lim = filletLimit(p);
      return lim.kind === "limit" && radius > lim.max
        ? { key: mapped, asked: radius, limit: lim.max }
        : { key: "filletSolid.refuse.radiusDoesNotFit", asked: radius };
    }
    default:
      return { key: mapped };
  }
}

/**
 * Where the kernel's origin sits in Draft's local frame — the TRANSLATION half
 * of `fromKernelFrame`. Every kind but the wedge is built about the same base
 * point on both sides.
 *
 * ⚠ Written for CHAMFER (2026-10-03), which measured the wedge's corner origin
 * and shifted for it; moved here, beside `toKernelSolid`, so FILLET and CHAMFER
 * read ONE answer. It lived in `chamfer.ts` while `filletSolidMesh` had none,
 * and a filleted wedge landed (L/2, W/2) from the wedge it replaced.
 */
export function kernelFrameShift(p: SolidPrimitive): Point3 {
  return p.kind === "wedge" ? { x: -p.length / 2, y: -p.width / 2, z: 0 } : { x: 0, y: 0, z: 0 };
}

/**
 * A kernel position, in Draft's local frame for the solid `p`.
 *
 * ⚠⚠ **Measured kind by kind on 2026-10-03**, by comparing the bounding box of
 * Draft's own `solidFaces` with the kernel's filleted mesh at a small radius:
 * box, cylinder, cone, pyramid, frustum and a straight extrusion agree; two
 * kinds do not, and neither the same way.
 *
 * - **wedge** — a TRANSLATION. The kernel builds it from its corner, x in
 *   [0, L] and y in [0, W]; Draft centres it. `kernelFrameShift`.
 * - **revolution** — a ROTATION. The kernel revolves `{rho, z}` about its +Z
 *   axis, so its body stands upright; Draft's axis lies IN THE DRAWING PLANE
 *   along local +X (`revolutionAxis`: `dir` (cos, sin, 0), θ = 0 along `ref`,
 *   local +Y). A filleted revolution came back standing on end at the axis
 *   origin, where its source lay on its side. The kernel's (x, y, z) is Draft's
 *   (y, z, x) — axial z → x, θ = 0's x → y — a cyclic permutation, so a proper
 *   rotation: the winding, and so the outward normals and the volume, survive.
 *
 * ⚠ Volume and area cannot see either: both are rigid motions. Only WHERE the
 * body lands can, which is what `fillet.test.ts`'s frame census compares.
 */
export function fromKernelFrame(p: SolidPrimitive, q: Point3): Point3 {
  if (p.kind === "revolution") return { x: q.z, y: q.x, z: q.y };
  const s = kernelFrameShift(p);
  return { x: q.x + s.x, y: q.y + s.y, z: q.z + s.z };
}

/**
 * The kernel's mesh as Draft's, in the source's local frame (`fromKernelFrame`).
 *
 * ⚠ Flat arrays, because that is what `MeshCache` is and what the renderer and
 * the DXF writer already walk. `z` is carried: a filleted solid is the first
 * thing in Draft whose mesh has curvature in elevation as well as in plan.
 */
function flatten(
  m: { positions: readonly Point3[]; triangles: readonly (readonly [number, number, number])[] },
  source: SolidPrimitive,
): MeshCache {
  const verts: number[] = [];
  for (const k of m.positions) {
    const q = fromKernelFrame(source, k);
    verts.push(q.x, q.y, q.z);
  }
  const tris: number[] = [];
  for (const t of m.triangles) tris.push(t[0], t[1], t[2]);
  return { verts, tris };
}
