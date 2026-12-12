import type { Point } from "../geometry/vec";
import { isWorldNormal, place, planeFrame, sameNormal, type Point3 } from "../geometry/plane";
import { profileBase, sectionFrame } from "./profile";
import { normalOf, type Entity, type SolidEntity } from "./entity";
import { applyTilt, isUpright, tiltOfAxes, tiltThen, type Quaternion } from "./solid";

/**
 * A solid BUILT in a plane's own coordinates, put on that plane (spec.md
 * §16.10: "created on the construction plane — the base sits on it, and height
 * runs along UCS Z"; §16.11: a profile's solid starts where the profile is).
 *
 * Every builder makes its body as if the plane were the plan: `at` in the
 * plane's own coordinates, height along local Z, any lean already in `tilt`.
 * Placing it is the plane's frame applied to all of that — the base point goes
 * through `place` (the frame every planar entity on that plane stores its
 * coordinates in), and the frame's rotation is composed AFTER the body's own
 * tilt. `rotation` is untouched: it is a bearing in the body's own frame, which
 * turns with it.
 *
 * ⚠ `elevation` is along the plane's normal — the meaning a planar entity's
 * has. A body that lands at world Z 0 carries no elevation field, as every
 * other solid at Z 0 does.
 *
 * ⚠⚠ **ONE function for both doors.** `ctx.commit` puts a NEW primitive on a
 * tilted UCS through here (`stamp.ts`), and EXTRUDE, REVOLVE, SWEEP, LOFT and
 * PRESSPULL put a solid on its PROFILE's plane through here — they commit
 * through `ctx.modify`, which stamps nothing. Until fix/066-extrude-tilted only
 * the first door existed, so a profile drawn on a 30° roof extruded to an
 * UPRIGHT body standing in plan at the profile's in-plane coordinates.
 *
 * On the world plane it returns the solid untouched, so a plan drawing's
 * solids are exactly what they were.
 */
export function solidOnPlane(e: SolidEntity, normal: Point3, elevation: number): SolidEntity {
  if (isWorldNormal(normal)) return e;
  const f = planeFrame(normal);
  const w = place(e.at, f, elevation);
  const frame = tiltOfAxes(f.x, f.y, f.z);
  const tilt = isUpright(e.tilt) ? frame : tiltThen(e.tilt as Quaternion, frame);
  const { normal: _n, ...rest } = e;
  const out: SolidEntity = { ...rest, at: { x: w.x, y: w.y }, tilt };
  if (w.z === 0) delete out.elevation;
  else out.elevation = w.z;
  return out;
}

/**
 * A solid made from `source` (a profile, a path, a loft section), put on the
 * source's own plane at the source's own elevation — `solidOnPlane` for the
 * operation solids of §16.11.
 */
export const solidOnSourcePlane = (e: SolidEntity, source: Entity): SolidEntity =>
  solidOnPlane(e, normalOf(source), source.elevation ?? 0);

/**
 * Points in a planar `source`'s own coordinates, as the solid `e`'s builders
 * read their inputs: in the solid's UNTILTED frame, where `at` and `rotation`
 * are measured — so `toLocal(e.at, e.rotation, …)` and `sectionOf(…, e.at,
 * e.rotation)` work on the answer exactly as they always have.
 *
 * ⚠⚠ **What §16.11's regenerate needs once a solid can be tilted.** It re-read
 * a profile's in-plane coordinates as if they were the solid's plan, which is
 * true only while both are flat. A solid put on its profile's tilted plane by
 * `solidOnPlane` has `at` in the WORLD and the profile's coordinates in the
 * PLANE, so the two are carried into one frame: the source's points into the
 * world (`place`), then back by the solid's tilt about its own base point. Any
 * offset along the solid's local Z — a section above the base — is dropped,
 * because what the builder takes is a plan loop; the loft keeps its own
 * section heights.
 *
 * ⚠ **An UPRIGHT solid reads the coordinates as they are**, exactly as before —
 * and that is what keeps a file saved by an earlier build unchanged. Such a
 * build left a tilted profile's solid upright, standing in plan at the profile's
 * in-plane coordinates; reading those through the world here would move that
 * body somewhere new on the first edit of its profile, which is a repair, and a
 * repair is not this function's to make.
 */
/**
 * A SWEEP's section, read off its profile — ONE function for SWEEP's creation
 * and §16.11's regenerate, so the two cannot read it differently.
 *
 * Unaligned: the profile's own points about its base point, as always.
 *
 * Aligned, the profile is read in the SOLID's frame, turned by its `rotation`
 * and `roll` (`SweepParams.roll`), and centred on the base point THERE — the
 * bounds centre of a turned outline is not the turned bounds centre, so it is
 * taken in the frame the section lives in. Read in the solid's frame only
 * when the profile and the path lie on parallel planes, which is every plan
 * sweep and every sweep drawn on one UCS: otherwise the solid's frame is the
 * path's plane and the profile is not in it, and its own coordinates turned
 * by `roll` alone are the only reading there is.
 *
 * ⚠ Turned by nothing at all when the angle is exactly 0 and the body upright,
 * so a sweep made before `roll` existed, never turned, reads its section to
 * the bit as before.
 *
 * `extra` are further points in the profile's own coordinates (§16.11's Base
 * point, picked) read into the same frame.
 */
export function sweepSectionOf(
  e: SolidEntity,
  profile: Entity,
  path: Entity,
  loop: readonly Point[],
  extra: readonly Point[] = [],
): { section: Point[]; extra: Point[] } {
  const p = e.primitive;
  const aligned = p.kind === "sweep" ? p.aligned : true;
  const roll = p.kind === "sweep" ? (p.roll ?? 0) : 0;
  if (!aligned) {
    const base = profileBase(loop);
    const off = (q: Point) => ({ x: q.x - base.x, y: q.y - base.y });
    return { section: sectionFrame(loop, false), extra: extra.map(off) };
  }
  // The closing repeat dropped by `sectionFrame`'s own rule, so the two agree.
  const distinct = loop.slice(0, sectionFrame(loop, true).length);
  const parallel = sameNormal(normalOf(profile), normalOf(path));
  const angle = (parallel ? e.rotation : 0) + roll;
  const read = (pts: readonly Point[]) => (parallel ? intoSolidFrame(e, profile, pts) : (pts as Point[]));
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  const turn = (q: Point): Point => (angle === 0 ? q : { x: q.x * c - q.y * s, y: q.x * s + q.y * c });
  const turned = read(distinct).map(turn);
  const base = profileBase(turned);
  const off = (q: Point) => ({ x: q.x - base.x, y: q.y - base.y });
  return { section: turned.map(off), extra: read(extra).map(turn).map(off) };
}

export function intoSolidFrame(e: SolidEntity, source: Entity, pts: readonly Point[]): Point[] {
  if (isUpright(e.tilt)) return pts as Point[];
  const f = planeFrame(normalOf(source));
  const elev = source.elevation ?? 0;
  const q = e.tilt as Quaternion;
  const back: Quaternion = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const world = pts.map((p) => place(p, f, elev));
  const [untilted] = applyTilt([world], e.at, e.elevation ?? 0, back);
  return untilted.map((p) => ({ x: p.x, y: p.y }));
}
