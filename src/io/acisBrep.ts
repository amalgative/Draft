import type { AcisModel, AcisRecord, AcisValue } from "./acisSab";

/**
 * An ACIS model as a STEP (ISO 10303-21) B-rep — so a DWG solid goes through
 * the SAME reader, mesher and entity builder a STEP solid does.
 *
 * ## ⚠⚠ WHY STEP TEXT, AND NOT A SECOND MESHER
 *
 * An ACIS body and a STEP `MANIFOLD_SOLID_BREP` are the same structure: faces
 * on surfaces, bounded by loops of oriented edges on curves between vertices.
 * Draft already turns the STEP one into solids — `readStepBodies` meshes it in
 * the geometry kernel, `stepEntitiesFor` keeps every face's exact surface and
 * rings — and that path is measured against 53 files. **A second mesher for
 * the same B-rep would be a second place for every defect those files found.**
 * So this writes what the ACIS model SAYS, record for record, in the words the
 * kernel already reads, and adds nothing of its own:
 *
 * ```
 * ACIS                         STEP
 * body → lump → shell          MANIFOLD_SOLID_BREP(CLOSED_SHELL) | SHELL_BASED_SURFACE_MODEL(OPEN_SHELL)
 * face (sense)                 ADVANCED_FACE (same_sense = not reversed)
 * loop                         FACE_BOUND — the kernel picks the outer by area
 * coedge (sense)               ORIENTED_EDGE (orientation = not reversed)
 * edge (sense) + vertex        EDGE_CURVE (same_sense) + VERTEX_POINT
 * plane-surface                PLANE
 * cone-surface, sin = 0        CYLINDRICAL_SURFACE; cos < 0 turns the face (measured)
 * cone-surface, sin ≠ 0        CONICAL_SURFACE, opening the way the face's vertices say  ⚠ unwitnessed
 * sphere-surface               SPHERICAL_SURFACE; a loopless whole sphere as a VERTEX_LOOP
 * torus-surface                TOROIDAL_SURFACE; a loopless whole torus as a VERTEX_LOOP  ⚠ unwitnessed
 * straight-curve               LINE
 * ellipse-curve, ratio 1       CIRCLE
 * ellipse-curve, ratio < 1     ELLIPSE  ⚠ unwitnessed
 * transform                    applied to every position and direction
 * ```
 *
 * ## ⚠⚠ The UNWITNESSED rows (2026-10-02) — read so that a wrong reading REFUSES
 *
 * No file here holds a true cone, a torus or an elliptic edge. Each is read
 * with checks that do not come from this reader's own idea of the layout: every
 * vertex of the face (or edge) must lie on the surface (or curve) written,
 * within ten of the model's own `resabs`; a cone's opening direction is
 * whichever of the two its vertices fit, and a face that fits both or neither
 * is refused; a torus whose tube is wider than its ring (the radii read the
 * wrong way round) is refused; and `dwgSolids.ts` refuses any body holding one
 * that does not mesh consistently oriented with a positive volume, which is
 * what catches a NORMAL read the wrong way. See `dwgSolidsCurved.test.ts`.
 *
 * ## ⚠⚠ EVERYTHING ELSE IS REFUSED BY NAME
 *
 * `spline-surface` and `intcurve-curve` (no witness, and the SAT document
 * shows a B-spline's subtype header but not its knot and control-point data),
 * an elliptic cone or cylinder (no STEP elementary surface), a pointed cone (its
 * vertices cannot say which way it opens), a self-intersecting torus, a
 * reflecting or shearing transform, a subshell, a void — and writing any of
 * those from what it "must" mean is the round trip compared to itself. Each
 * refusal carries the record type, so the drafter is told what was not read.
 *
 * ## The field layouts
 *
 * Every record opens with its attribute pointer and its entity id (the SAT
 * format document's release-7 addition). **Every one except `transform` then
 * carries one more pointer**, which that document predates; it is −1 in all of
 * the 125,000-odd real records and is skipped. After that, the document's own
 * order — measured on `ASM BinaryFile4` version 22300:
 *
 * ```
 * body     lump wire transform
 * lump     next shell body
 * shell    next subshell face wire lump
 * face     next loop shell subshell surface sense(T=reversed) sided(T=double)
 * loop     next coedge face
 * coedge   next prev partner edge sense(T=reversed) loop int pcurve
 * edge     v0 t0 v1 t1 coedge curve sense(T=reversed) convexity
 * vertex   edge int point
 * point    position
 * plane    root normal u-direction reverse_v intervals
 * cone     centre axis major ratio [interval] sin cos u-scale reverse_u intervals
 * sphere   centre radius u-direction pole reverse_v intervals
 * torus    centre axis major minor u-direction reverse_v intervals   ⚠ NOT in the document; checked, see above
 * straight root direction interval
 * ellipse  centre normal major ratio interval
 * transform (no extra pointer) row0 row1 row2 translation scale rotate reflect shear
 * ```
 *
 * ⚠⚠ **TRUE = `reversed` for a face or coedge sense is MEASURED, not read off
 * the document**: with it, every closed body in the library model meshes to a
 * POSITIVE volume; with the other reading every one is inside out. See
 * `dwgSolids.test.ts` and `docs/formats/DWG_SOLIDS_SCOPE.md`.
 *
 * ⚠⚠ **The transform is ROW-VECTOR, `p' = p·R·s + t`, also measured**: of the
 * 153 rotating transforms, the row reading puts every body between z = −32
 * and 452 — a building on its site — and the column reading between −54,243
 * and 16,180.
 */

export type AcisRefusal =
  /** A surface this slice does not read — `spline-surface`, an elliptic cone, a pointed cone, a face off its own surface. */
  | { readonly kind: "surface"; readonly type: string }
  /** A curve this slice does not read — `intcurve-curve`, or an edge whose ends are not on its own curve. */
  | { readonly kind: "curve"; readonly type: string }
  /** A structure this slice does not read: a subshell, a void, a reflecting transform, a dangling pointer. */
  | { readonly kind: "topology"; readonly type: string }
  /** A body with no faces at all — wires only. */
  | { readonly kind: "empty"; readonly type: string };

export interface AcisStep {
  /**
   * The STEP file. ⚠ Declared `MILLI METRE` WHATEVER the model's unit is, so
   * the kernel converts nothing and every coordinate arrives as the model's
   * own number — the DWG importer places every other entity unscaled, and a
   * solid scaled by a different rule would not sit on its own site plan.
   */
  readonly text: string;
  readonly faces: number;
  readonly closedShells: number;
  readonly openShells: number;
  /**
   * The largest radius of any curved surface or circular edge, in the model's
   * units — 0 for a body of planes and lines. The caller sizes its chord
   * tolerance from it; see `dwgSolids.ts`.
   */
  readonly largestRadius: number;
  /** The thinnest torus tube in the body, or `null` for a body with no torus. */
  readonly smallestTube: number | null;
  /**
   * The coarsest chord any torus in the body needs so that it meshes to no
   * more than `TORUS_TRIANGLES` triangles — 0 for a body with no torus. The
   * caller's chord must be at least this.
   */
  readonly torusChord: number;
  /**
   * ⚠⚠ A face or edge was read by a convention no file here witnesses — a
   * true cone, a torus, an ellipse, or a surface whose normal points at its
   * axis. Each is checked against the model's own vertices here; the caller
   * also checks the MESHED body is consistently oriented (`dwgSolids.ts`),
   * which is what catches a normal read the wrong way round.
   */
  readonly inferred: boolean;
}

/** One torus meshes to no more triangles than this; see `torusChord`. */
export const TORUS_TRIANGLES = 100_000;

interface SurfaceWritten {
  readonly id: number;
  /** The ACIS normal points the other way from the STEP surface's: turn the face. */
  readonly flip: boolean;
  /** How far a point is from the surface, where its reading was checked. */
  readonly residual?: (q: V3) => number;
  /** A point on a torus, for a loopless (whole) torus face's VERTEX_LOOP. */
  readonly whole?: V3;
}

interface CurveWritten {
  readonly id: number;
  readonly residual?: (q: V3) => number;
}

type V3 = readonly [number, number, number];

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Write an ACIS model as STEP text, or refuse by name. */
export function acisToStep(model: AcisModel): { ok: true; value: AcisStep } | { ok: false; refusal: AcisRefusal } {
  const recs = model.records;
  const at = (p: number): AcisRecord | null => (p >= 0 && p < recs.length ? recs[p]! : null);
  const fail = (kind: AcisRefusal["kind"], type: string) => ({ ok: false as const, refusal: { kind, type } as AcisRefusal });

  const lines: string[] = [];
  const add = (s: string): number => {
    lines.push(s);
    return lines.length;
  };
  const num = (x: number): string => {
    // ⚠ Part 21 reals need a decimal point; `1` alone reads as an integer.
    const s = Number.isInteger(x) ? `${x}.` : String(x);
    return s.includes("e") && !s.includes(".") ? s.replace("e", ".e") : s;
  };
  const point = (p: V3) => add(`CARTESIAN_POINT('',(${num(p[0])},${num(p[1])},${num(p[2])}))`);
  const direction = (d: V3) => add(`DIRECTION('',(${num(d[0])},${num(d[1])},${num(d[2])}))`);
  const placement = (o: V3, axis: V3, ref: V3) =>
    add(`AXIS2_PLACEMENT_3D('',#${point(o)},#${direction(axis)},#${direction(ref)})`);

  // ── the body and its transform ──
  const body = recs.find((r) => r.type === "body");
  if (!body) return fail("empty", "body");
  const bf = fieldsOf(body);
  const xf = bf.ptr(5) >= 0 ? transformOf(at(bf.ptr(5))) : IDENTITY;
  if (!xf) return fail("topology", "transform");
  const P = (p: V3): V3 => {
    const q = rowTimes(p, xf.rows);
    return [q[0] * xf.scale + xf.t[0], q[1] * xf.scale + xf.t[1], q[2] * xf.scale + xf.t[2]];
  };
  const D = (d: V3): V3 => unit3(rowTimes(d, xf.rows));

  // ── geometry, written once per record ──
  const surfaceIds = new Map<number, SurfaceWritten>();
  const curveIds = new Map<number, CurveWritten>();
  const vertexIds = new Map<number, number>();
  const edgeIds = new Map<number, number>();
  let largestRadius = 0;
  let smallestTube = Infinity;
  let torusChord = 0;
  let inferred = false;
  /**
   * ⚠ How far a vertex may sit off the surface or curve it is stated on and
   * still be ON it — `resabs` is ACIS's own "these two points are one point",
   * in the model's units, and so it scales with the model. Ten of them, for the
   * arithmetic between the stored numbers and the check.
   */
  const resabs = Number.isFinite(model.resabs) && model.resabs > 0 ? model.resabs : 1e-6;
  const onTolerance = 10 * resabs * Math.abs(xf.scale);

  /** Where a vertex record's point is, placed by the body transform. */
  const vertexAt = (vp: number): V3 | null => {
    const v = at(vp);
    if (!v || v.type !== "vertex") return null;
    const pt = at(fieldsOf(v).ptr(5));
    return pt && pt.type === "point" ? P(fieldsOf(pt).v3(3)) : null;
  };
  /** Every vertex a face's loops reach, placed. */
  const faceVertices = (fp: number): V3[] => {
    const out: V3[] = [];
    const face = at(fp);
    if (!face) return out;
    for (let lp = fieldsOf(face).ptr(4), loops = 0; lp >= 0 && loops < 10_000; loops++) {
      const loop = at(lp);
      if (!loop || loop.type !== "loop") break;
      const first = fieldsOf(loop).ptr(4);
      let cp = first;
      for (let guard = 0; guard < 100_000; guard++) {
        const co = at(cp);
        if (!co || co.type !== "coedge") break;
        const e = at(fieldsOf(co).ptr(6));
        if (e && e.type === "edge") {
          for (const end of [fieldsOf(e).ptr(3), fieldsOf(e).ptr(5)]) {
            const q = vertexAt(end);
            if (q) out.push(q);
          }
        }
        cp = fieldsOf(co).ptr(3);
        if (cp === first || cp < 0) break;
      }
      lp = fieldsOf(loop).ptr(3);
    }
    return out;
  };

  const surface = (p: number, fp: number): SurfaceWritten | AcisRefusal => {
    const hit = surfaceIds.get(p);
    if (hit !== undefined) {
      // ⚠ A surface shared by two faces was decided on the first; the second
      // must lie on it too.
      if (hit.residual && faceVertices(fp).some((q) => hit.residual!(q) > onTolerance))
        return { kind: "surface", type: at(p)?.type ?? "surface" };
      return hit;
    }
    const r = at(p);
    if (!r) return { kind: "topology", type: "surface" };
    const f = fieldsOf(r);
    let written: SurfaceWritten;
    if (r.type === "plane-surface") {
      written = { id: add(`PLANE('',#${placement(P(f.v3(3)), D(f.v3(4)), D(f.v3(5)))})`), flip: false };
    } else if (r.type === "cone-surface") {
      const centre = P(f.v3(3));
      const normal = D(f.v3(4));
      const major = f.v3(5);
      const ratio = f.num(6);
      const k = afterInterval(f, 7);
      const sin = f.num(k);
      const cos = f.num(k + 1);
      const r0 = Math.hypot(major[0], major[1], major[2]) * Math.abs(xf.scale);
      // ⚠ An ELLIPTIC cone or cylinder has no STEP elementary surface; and a
      // sine and cosine that are not one angle are not a cone.
      if (ratio !== 1 || !(r0 > 0) || !(Math.abs(Math.hypot(sin, cos) - 1) < 1e-9) || cos === 0)
        return { kind: "surface", type: "cone-surface" };
      /**
       * ⚠⚠ **A NEGATIVE COSINE IS A SURFACE WHOSE NORMAL POINTS AT ITS AXIS** —
       * MEASURED, on the only two in any file here: 3DSOLIDs `30C98` and
       * `30CA4` of the library model (every save of it), each a curved wall
       * between two coaxial cylinders, radius 84 with cosine +1 and radius 60
       * with cosine −1, both faces `forward`. The wall's material is BETWEEN
       * them, so the inner face's outward normal points at the axis. Read with
       * the cosine's sign, both bodies mesh closed and consistently oriented;
       * with it ignored, the inner face points into the wall
       * (`dwgSolidsCurved.test.ts` holds both readings). A STEP elementary
       * surface's normal always points AWAY from its axis, so the face's
       * sense is turned instead.
       */
      const flip = cos < 0;
      if (sin === 0) {
        largestRadius = Math.max(largestRadius, r0);
        if (flip) inferred = true;
        written = {
          id: add(`CYLINDRICAL_SURFACE('',#${placement(centre, normal, D(major))},${num(r0)})`),
          flip,
        };
      } else {
        /**
         * ⚠⚠ **A TRUE CONE — WHICH WAY IT OPENS IS DECIDED BY THE FACE'S OWN
         * VERTICES, NOT BY A SIGN CONVENTION.** No file here holds one, so how
         * ACIS signs the sine is unwitnessed. The geometry is not: the base
         * circle (radius `r0` at `centre`) and the half-angle fix two candidate
         * cones, opening along the normal or against it, and a face's vertices
         * lie on exactly one of them unless every vertex is on the base circle
         * itself. A face that cannot tell — a pointed cone whose only edge is
         * its base — is REFUSED, never guessed.
         */
        inferred = true;
        const tanA = Math.abs(sin) / Math.abs(cos);
        const cone = (axis: V3) => (q: V3): number => {
          const d = sub3(q, centre);
          const h = dot3(d, axis);
          const radial = Math.hypot(d[0] - h * axis[0], d[1] - h * axis[1], d[2] - h * axis[2]);
          const expected = r0 + h * tanA;
          // A point on the other nappe, past the apex, is not on THIS cone.
          return expected < -onTolerance ? Infinity : Math.abs(radial - expected);
        };
        const verts = faceVertices(fp);
        const along = cone(normal);
        const against = cone([-normal[0], -normal[1], -normal[2]]);
        const fitsAlong = verts.length > 0 && verts.every((q) => along(q) <= onTolerance);
        const fitsAgainst = verts.length > 0 && verts.every((q) => against(q) <= onTolerance);
        if (fitsAlong === fitsAgainst) return { kind: "surface", type: "cone-surface" };
        const axis: V3 = fitsAlong ? normal : [-normal[0], -normal[1], -normal[2]];
        for (const q of verts) largestRadius = Math.max(largestRadius, r0 + dot3(sub3(q, centre), axis) * tanA);
        largestRadius = Math.max(largestRadius, r0);
        written = {
          id: add(
            `CONICAL_SURFACE('',#${placement(centre, axis, D(major))},${num(r0)},${num(Math.atan(tanA))})`,
          ),
          flip,
          residual: fitsAlong ? along : against,
        };
      }
    } else if (r.type === "sphere-surface") {
      const radius = f.num(4);
      if (!(radius > 0)) return { kind: "surface", type: "sphere-surface" };
      largestRadius = Math.max(largestRadius, radius * xf.scale);
      written = {
        id: add(`SPHERICAL_SURFACE('',#${placement(P(f.v3(3)), D(f.v3(6)), D(f.v3(5)))},${num(radius * xf.scale)})`),
        flip: false,
      };
    } else if (r.type === "torus-surface") {
      /**
       * ⚠⚠ **A TORUS — ITS FIELD ORDER IS NOT IN THE SOURCE DOCUMENT AND NO
       * FILE HERE HOLDS ONE**, so every reading of it is CHECKED rather than
       * trusted: centre, axis, major radius, minor radius, then the direction
       * `u` starts from — the sphere's order with a second radius. Each field
       * is read by its TYPE, so a layout that differs reads a vector where a
       * number is wanted and refuses. Major and minor swapped would make the
       * tube wider than the ring, which is refused (a self-intersecting
       * "spindle" torus is not read). And every vertex of the face must lie on
       * the tube. A negative minor radius is read as the cylinder's negative
       * cosine is: the normal points into the tube, and the face is turned.
       */
      const centre = P(f.v3(3));
      const axis = D(f.v3(4));
      const majorR = f.num(5) * Math.abs(xf.scale);
      const minorR = f.num(6) * Math.abs(xf.scale);
      const u0 = D(f.v3(7));
      const tube = Math.abs(minorR);
      if (!(majorR > 0) || !(tube > 0) || !(tube < majorR) || !u0.every(Number.isFinite))
        return { kind: "surface", type: "torus-surface" };
      const along = dot3(u0, axis);
      const ref = unit3([u0[0] - along * axis[0], u0[1] - along * axis[1], u0[2] - along * axis[2]]);
      if (!(Math.hypot(ref[0], ref[1], ref[2]) > 0.5)) return { kind: "surface", type: "torus-surface" };
      const residual = (q: V3): number => {
        const d = sub3(q, centre);
        const h = dot3(d, axis);
        const rho = Math.hypot(d[0] - h * axis[0], d[1] - h * axis[1], d[2] - h * axis[2]);
        return Math.abs(Math.hypot(rho - majorR, h) - tube);
      };
      if (faceVertices(fp).some((q) => residual(q) > onTolerance)) return { kind: "surface", type: "torus-surface" };
      inferred = true;
      largestRadius = Math.max(largestRadius, majorR + tube);
      smallestTube = Math.min(smallestTube, tube);
      /**
       * ⚠⚠ **The chord that bounds a torus's triangles.** Facets round a circle
       * of radius ρ at chord c go as π/√(2c/ρ). ⚠ MEASURED 2026-10-02: the
       * kernel meshes a whole torus on a SQUARE grid sized by the RING, not
       * the ring's facets by the tube's — a ring of 10,000 with a tube of 1,
       * chord 0.05, gave **2,000,000 triangles in 70 s**, where a ring-by-tube
       * estimate said 20,000. And the grid is TWICE as fine each way as
       * π/√(2c/ρ) says: at chord 0.987 on that ring the estimate was 223 a
       * side and the kernel made 448 (401,408 triangles). So the bound takes
       * the measured grid, 4π²·(major + tube)/c triangles, and a chord of at
       * least 4π²·(major + tube)/`TORUS_TRIANGLES` caps one torus there
       * whatever its proportions (`dwgSolidsCurved.test.ts` holds three). A
       * thin, wide ring comes in coarse rather than not at all — and a
       * too-fine chord is the shape that once ran a mesher out of memory.
       */
      torusChord = Math.max(torusChord, (4 * Math.PI ** 2 * (majorR + tube)) / TORUS_TRIANGLES);
      written = {
        id: add(`TOROIDAL_SURFACE('',#${placement(centre, axis, ref)},${num(majorR)},${num(tube)})`),
        flip: minorR < 0,
        residual,
        whole: [centre[0] + ref[0] * (majorR + tube), centre[1] + ref[1] * (majorR + tube), centre[2] + ref[2] * (majorR + tube)],
      };
    } else {
      return { kind: "surface", type: r.type };
    }
    surfaceIds.set(p, written);
    return written;
  };

  const curve = (p: number): CurveWritten | AcisRefusal => {
    const hit = curveIds.get(p);
    if (hit !== undefined) return hit;
    const r = at(p);
    if (!r) return { kind: "topology", type: "curve" };
    const f = fieldsOf(r);
    let written: CurveWritten;
    if (r.type === "straight-curve") {
      written = { id: add(`LINE('',#${point(P(f.v3(3)))},#${add(`VECTOR('',#${direction(D(f.v3(4)))},1.)`)})`) };
    } else if (r.type === "ellipse-curve") {
      const major = f.v3(5);
      const ratio = f.num(6);
      const radius = Math.hypot(major[0], major[1], major[2]) * Math.abs(xf.scale);
      if (ratio === 1) {
        largestRadius = Math.max(largestRadius, radius);
        written = { id: add(`CIRCLE('',#${placement(P(f.v3(3)), D(f.v3(4)), D(major))},${num(radius)})`) };
      } else {
        /**
         * ⚠ **An ellipse that is not a circle** — an edge where a plane cuts a
         * column at a slant. None in any file here; but the shape is fixed by
         * its centre, normal, major axis and ratio whichever way it is
         * parametrised, and every vertex on it is checked (`edge` below).
         * `ratio` is minor over major, so it must lie in (0, 1).
         */
        if (!(ratio > 0 && ratio < 1) || !(radius > 0)) return { kind: "curve", type: "ellipse-curve" };
        inferred = true;
        largestRadius = Math.max(largestRadius, radius);
        const centre = P(f.v3(3));
        const normal = D(f.v3(4));
        const xAxis = D(major);
        const yAxis = unit3(cross3(normal, xAxis));
        const minor = radius * ratio;
        written = {
          id: add(`ELLIPSE('',#${placement(centre, normal, xAxis)},${num(radius)},${num(minor)})`),
          residual: (q: V3): number => {
            const d = sub3(q, centre);
            const x = dot3(d, xAxis) / radius;
            const y = dot3(d, yAxis) / minor;
            return Math.max(Math.abs(dot3(d, normal)), Math.abs(Math.hypot(x, y) - 1) * minor);
          },
        };
      }
    } else {
      return { kind: "curve", type: r.type };
    }
    curveIds.set(p, written);
    return written;
  };

  const vertex = (p: number): number | null => {
    const hit = vertexIds.get(p);
    if (hit !== undefined) return hit;
    const v = at(p);
    if (!v || v.type !== "vertex") return null;
    const pt = at(fieldsOf(v).ptr(5));
    if (!pt || pt.type !== "point") return null;
    const id = add(`VERTEX_POINT('',#${point(P(fieldsOf(pt).v3(3)))})`);
    vertexIds.set(p, id);
    return id;
  };

  const edge = (p: number): number | AcisRefusal => {
    const hit = edgeIds.get(p);
    if (hit !== undefined) return hit;
    const e = at(p);
    if (!e || e.type !== "edge") return { kind: "topology", type: "edge" };
    const f = fieldsOf(e);
    const v0 = vertex(f.ptr(3));
    const v1 = vertex(f.ptr(5));
    if (v0 === null || v1 === null) return { kind: "topology", type: "vertex" };
    const c = curve(f.ptr(8));
    if ("kind" in c) return c;
    if (c.residual) {
      // ⚠ An edge whose ends are not on its own curve is not that curve.
      for (const end of [f.ptr(3), f.ptr(5)]) {
        const q = vertexAt(end);
        if (!q || c.residual(q) > onTolerance) return { kind: "curve", type: at(f.ptr(8))?.type ?? "curve" };
      }
    }
    const sameSense = !f.bool(9);
    const id = add(`EDGE_CURVE('',#${v0},#${v1},#${c.id},${sameSense ? ".T." : ".F."})`);
    edgeIds.set(p, id);
    return id;
  };

  // ── topology ──
  const brepIds: number[] = [];
  const openShellIds: number[] = [];
  let faces = 0;
  const seen = new Set<number>();
  for (let lp = bf.ptr(3); lp >= 0; ) {
    const lump = at(lp);
    if (!lump || lump.type !== "lump" || seen.has(lp)) return fail("topology", "lump");
    seen.add(lp);
    const lf = fieldsOf(lump);
    const shellPtr = lf.ptr(4);
    const shell = at(shellPtr);
    if (!shell || shell.type !== "shell") return fail("topology", "shell");
    const sf = fieldsOf(shell);
    // ⚠ A second shell in one lump is a VOID; a subshell nests faces. Neither
    // is in the library model, so neither is guessed at.
    if (sf.ptr(3) >= 0) return fail("topology", "void");
    if (sf.ptr(4) >= 0) return fail("topology", "subshell");

    const faceIds: number[] = [];
    let doubleSided = false;
    /** Coedges per edge, to confirm a closed shell really is closed. */
    const uses = new Map<number, number>();
    for (let fp = sf.ptr(5); fp >= 0; ) {
      const face = at(fp);
      if (!face || face.type !== "face" || seen.has(fp)) return fail("topology", "face");
      seen.add(fp);
      const ff = fieldsOf(face);
      const s = surface(ff.ptr(7), fp);
      if ("kind" in s) return { ok: false, refusal: s };
      // ⚠ A surface whose own normal points the other way from STEP's (a
      // negative cosine or minor radius) turns the face's sense.
      const reversed = ff.bool(8) !== s.flip;
      if (ff.bool(9)) doubleSided = true;

      const bounds: number[] = [];
      for (let loopPtr = ff.ptr(4); loopPtr >= 0; ) {
        const loop = at(loopPtr);
        if (!loop || loop.type !== "loop" || seen.has(loopPtr)) return fail("topology", "loop");
        seen.add(loopPtr);
        const oriented: number[] = [];
        const first = fieldsOf(loop).ptr(4);
        let cp = first;
        let guard = 0;
        do {
          const co = at(cp);
          if (!co || co.type !== "coedge" || ++guard > 100_000) return fail("topology", "coedge");
          const cf = fieldsOf(co);
          const e = edge(cf.ptr(6));
          if (typeof e !== "number") return { ok: false, refusal: e };
          uses.set(cf.ptr(6), (uses.get(cf.ptr(6)) ?? 0) + 1);
          oriented.push(add(`ORIENTED_EDGE('',*,*,#${e},${cf.bool(7) ? ".F." : ".T."})`));
          cp = cf.ptr(3);
        } while (cp !== first && cp >= 0);
        if (cp !== first) return fail("topology", "loop");
        const edgeLoop = add(`EDGE_LOOP('',(${oriented.map((i) => `#${i}`).join(",")}))`);
        bounds.push(add(`FACE_BOUND('',#${edgeLoop},.T.)`));
        loopPtr = fieldsOf(loop).ptr(3);
      }
      if (!bounds.length) {
        // ⚠ A face with no loop is the WHOLE surface — only a sphere or a
        // torus can be that and still be finite. The kernel reads it as a
        // VERTEX_LOOP — at a pole, which is how a STEP writer states a whole
        // sphere, or at any point of a torus, which closes on itself both ways.
        const sr = at(ff.ptr(7))!;
        if (sr.type === "torus-surface" && s.whole) {
          const vp = add(`VERTEX_POINT('',#${point(s.whole)})`);
          bounds.push(add(`FACE_BOUND('',#${add(`VERTEX_LOOP('',#${vp})`)},.T.)`));
        } else {
          if (sr.type !== "sphere-surface") return fail("topology", "face");
          const sfd = fieldsOf(sr);
          const pole = D(sfd.v3(6));
          const c = P(sfd.v3(3));
          const r = sfd.num(4) * xf.scale;
          const vp = add(`VERTEX_POINT('',#${point([c[0] + pole[0] * r, c[1] + pole[1] * r, c[2] + pole[2] * r])})`);
          bounds.push(add(`FACE_BOUND('',#${add(`VERTEX_LOOP('',#${vp})`)},.T.)`));
        }
      }
      faceIds.push(add(`ADVANCED_FACE('',(${bounds.map((i) => `#${i}`).join(",")}),#${s.id},${reversed ? ".F." : ".T."})`));
      faces++;
      fp = ff.ptr(3);
    }
    if (!faceIds.length) return fail("empty", "shell");
    const list = faceIds.map((i) => `#${i}`).join(",");
    /**
     * ⚠⚠ **Closed means single-sided faces AND every edge used exactly twice.**
     * ACIS states no "closed" flag; a sheet is written double-sided — all 600
     * faces of the library model's 18 extruded surfaces are, and none of the
     * 4,369 faces of its 731 solids is. The edge count checks that the solid
     * is not merely claiming it: a single-sided shell with a free edge has no
     * inside, and is placed as a SURFACE rather than as a solid with a hole.
     */
    const closed = !doubleSided && [...uses.values()].every((n) => n === 2);
    if (closed) brepIds.push(add(`MANIFOLD_SOLID_BREP('',#${add(`CLOSED_SHELL('',(${list}))`)})`));
    else openShellIds.push(add(`OPEN_SHELL('',(${list}))`));
    lp = lf.ptr(3);
  }
  if (!brepIds.length && !openShellIds.length) return fail("empty", "lump");
  if (openShellIds.length) add(`SHELL_BASED_SURFACE_MODEL('',(${openShellIds.map((i) => `#${i}`).join(",")}))`);

  const length = add("( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )");
  const angle = add("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )");
  const solidAngle = add("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )");
  /**
   * ⚠ The model's own `resabs`, declared as the file's accuracy — the kernel
   * coarsens its tolerance to it, as it would to any STEP file's. ACIS states
   * it in the model's units, which is what "millimetres" means here.
   */
  const accuracy = Number.isFinite(model.resabs) && model.resabs > 0 ? model.resabs : 1e-6;
  const uncertainty = add(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${num(accuracy)}),#${length},'distance_accuracy_value','')`,
  );
  add(
    `( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${uncertainty})) ` +
      `GLOBAL_UNIT_ASSIGNED_CONTEXT((#${length},#${angle},#${solidAngle})) REPRESENTATION_CONTEXT('','') )`,
  );

  const data = lines.map((l, i) => `#${i + 1}=${l};`).join("\n");
  const text =
    "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\n" +
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n" +
    `${data}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return {
    ok: true,
    value: {
      text,
      faces,
      closedShells: brepIds.length,
      openShells: openShellIds.length,
      largestRadius,
      smallestTube: Number.isFinite(smallestTube) ? smallestTube : null,
      torusChord,
      inferred,
    },
  };
}

interface Transform {
  readonly rows: readonly [V3, V3, V3];
  readonly t: V3;
  readonly scale: number;
}

const IDENTITY: Transform = { rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0], scale: 1 };

/** `p · R` — ACIS's row-vector convention, measured (see the header). */
function rowTimes(p: V3, r: readonly [V3, V3, V3]): V3 {
  return [
    p[0] * r[0][0] + p[1] * r[1][0] + p[2] * r[2][0],
    p[0] * r[0][1] + p[1] * r[1][1] + p[2] * r[2][1],
    p[0] * r[0][2] + p[1] * r[1][2] + p[2] * r[2][2],
  ];
}

function unit3(v: V3): V3 {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : v;
}

function transformOf(r: AcisRecord | null): Transform | null {
  if (!r || r.type !== "transform") return null;
  // ⚠ No extra pointer on a transform: attrib, id, then the matrix.
  const f = r.fields;
  const vec = (i: number): V3 | null => {
    const v = f[i];
    return v && (v.t === "vector" || v.t === "position") ? v.v : null;
  };
  const r0 = vec(2);
  const r1 = vec(3);
  const r2 = vec(4);
  const t = vec(5);
  const s = f[6];
  const reflect = f[8];
  const shear = f[9];
  if (!r0 || !r1 || !r2 || !t || s?.t !== "double") return null;
  // ⚠ Reflection and shear are refused: neither occurs in the witness file.
  if (reflect?.t !== "logical" || reflect.v || shear?.t !== "logical" || shear.v) return null;
  return { rows: [r0, r1, r2], t, scale: s.v };
}

/** Typed reads off one record's fields, with a wrong type reading as a refusal-worthy sentinel. */
function fieldsOf(r: AcisRecord) {
  const f = r.fields;
  return {
    ptr: (i: number): number => {
      const v = f[i];
      return v?.t === "pointer" ? v.v : -2;
    },
    num: (i: number): number => {
      const v = f[i];
      return v?.t === "double" ? v.v : NaN;
    },
    bool: (i: number): boolean => {
      const v = f[i];
      return v?.t === "logical" ? v.v : false;
    },
    v3: (i: number): V3 => {
      const v = f[i];
      return v && (v.t === "position" || v.t === "vector") ? v.v : [NaN, NaN, NaN];
    },
    raw: (i: number): AcisValue | undefined => f[i],
  };
}

/**
 * The index just past a curve's subset interval that starts at `i`.
 *
 * ⚠ Each end is a logical — TRUE for a FINITE end, followed by its value;
 * FALSE for an infinite one (`I` in SAT). Measured: every infinite end in
 * the library model is FALSE, and the 14 finite ellipse ends are TRUE and a double.
 */
function afterInterval(f: ReturnType<typeof fieldsOf>, i: number): number {
  let k = i;
  for (let end = 0; end < 2; end++) {
    const finite = f.raw(k);
    k++;
    if (finite?.t === "logical" && finite.v) k++;
  }
  return k;
}
