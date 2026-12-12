import type { Projector } from "./pick3d";
import type { Point3 } from "./wireframe";
import { IDENTITY, place, type Placement } from "../geometry/rigid";
import { tiltAbout, type Quaternion } from "../scene/solid";

/**
 * The 3D gizmo (spec.md §16.13, §15.5).
 *
 * **This is what §15.5 resolves in the 3DM authoring application's favour, and the
 * reason is mechanical rather than diplomatic**: grips (§6.11) are points, and a
 * point drag in a projected view is ambiguous in depth. §16.6's construction-plane
 * rule resolves that ambiguity, but only INTO the plane — which is precisely the
 * constraint a 3D edit needs to escape. So the gizmo names the direction first and
 * reads the drag second, and the ambiguity never arises.
 *
 * **Headless, and it needs only a `Projector`** — the same one-way function
 * `pick3d` takes. Every question here is "given where these world points land on
 * screen, what does this drag mean", which has an answer without a WebGL context
 * anywhere. Nothing unprojects: a screen delta is turned into a world delta by
 * solving in the handle's own frame, which is both exact and testable.
 */

export type GizmoMode = "move" | "rotate" | "scale";

/** The first, second or third direction of the gizmo's FRAME. */
export type Axis = 0 | 1 | 2;

/**
 * The three directions the handles point along — orthonormal and right-handed.
 *
 * **The gizmo used to be nailed to the world axes**, and §16.13's "it can be
 * repositioned and re-oriented to align with a face or an edge" is exactly the
 * sentence that could not be written while `axisVector` returned a world unit
 * vector. So the frame is a PARAMETER now, defaulted to the world, and every
 * caller that does not care is unchanged.
 *
 * That one change is what makes an aligned gizmo useful rather than decorative:
 * with the frame's third direction set to a face's normal, the blue axis handle
 * IS push/pull, and the two plane handles are "slide the face in its own plane"
 * — which is what a drafter reaches for a gizmo on a face to do.
 */
export type GizmoFrame = readonly [Point3, Point3, Point3];

/**
 * ⚠⚠ **A PLANE HANDLE IS NAMED, COLOURED AND POSITIONED BY THREE DIFFERENT
 * RELATIONSHIPS TO THE SAME AXIS, and that is deliberate.** Written down after
 * it was asked, on 2026-09-01, why the red and green squares sit on the opposite
 * side from the red and green bars:
 *
 * - **Named by its NORMAL** — `normal: Axis` below. The red handle is the one
 *   whose normal is X.
 * - **Coloured by that same normal** — the pane renders it `gizmo-plane
 *   axis-${normal}`, sharing the axis palette, so the X-normal handle is red.
 * - **Positioned between the OTHER TWO axes** — `otherAxes(normal)`, so the red
 *   handle sits between the green Y bar and the blue Z bar, away from the red
 *   one.
 * - **And it DRAGS in those other two** — `planeDelta` uses `otherAxes` as well.
 *
 * So the red square is the YZ plane: drag it and Y and Z change while X does
 * not. It looks like a mismatch and is the opposite — the colour names the axis
 * the handle does NOT move along. Other CAD programs' 3DMOVE, Blender and the
 * 3DM authoring application's gumball all do exactly this.
 *
 * ⚠ **A swap here would look entirely plausible**, which is why `gizmo.test.ts`
 * pins the position and the drag against the colour rather than leaving the
 * convention to a comment. It was a comment and nothing else until this note.
 */
export type GizmoHandle =
  | { readonly kind: "axis"; readonly axis: Axis }
  | { readonly kind: "plane"; readonly normal: Axis }
  | { readonly kind: "free" };

/**
 * Move → Rotate → Scale, the same cycle a hot grip runs with Space (§6.11).
 *
 * Deliberately the same gesture as §6.11's, because a drafter who has learned
 * that Space changes what a drag MEANS should not have to learn a second answer
 * in the other pane.
 */
export function nextGizmoMode(m: GizmoMode): GizmoMode {
  return m === "move" ? "rotate" : m === "rotate" ? "scale" : "move";
}

export const GIZMO_MODE_LABEL: Record<GizmoMode, string> = {
  move: "Move",
  rotate: "Rotate",
  scale: "Scale",
};

/** The frame every gizmo had before one could be aligned: world X, Y, Z. */
export const WORLD_FRAME: GizmoFrame = [
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: 0, z: 1 },
];

export const axisVector = (a: Axis, frame: GizmoFrame = WORLD_FRAME): Point3 => frame[a];

const norm = (v: Point3): Point3 | null => {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-12 ? { x: v.x / len, y: v.y / len, z: v.z / len } : null;
};

const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/**
 * A frame whose THIRD direction is `n` — the frame a face gets.
 *
 * The third rather than the first, and that is the whole reason a face's frame
 * is worth building: every §16.10 primitive is a base swept along its own Z, so
 * a drafter who has learned that the blue handle is "up the body" finds it means
 * "out of the face" here without being told.
 *
 * The other two are chosen by a SEED that is never parallel to `n`, which is
 * what stops the frame collapsing on a horizontal face — the case a naive
 * `cross(n, worldZ)` gets wrong, and the commonest face there is.
 */
export function frameFromNormal(n: Point3): GizmoFrame {
  const w = norm(n);
  if (!w) return WORLD_FRAME;
  const seed = Math.abs(w.z) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const u = norm(cross(seed, w)) ?? WORLD_FRAME[0];
  return [u, cross(w, u), w];
}

/**
 * A frame whose FIRST direction is `d` — the frame an edge gets.
 *
 * An edge has one direction and no plane, so the other two are free; they are
 * chosen the same way, and the consequence a drafter sees is that the red handle
 * runs ALONG the edge and the other two run across it.
 */
export function frameFromDirection(d: Point3): GizmoFrame {
  const u = norm(d);
  if (!u) return WORLD_FRAME;
  const seed = Math.abs(u.z) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const w = norm(cross(u, seed)) ?? WORLD_FRAME[2];
  return [u, cross(w, u), w];
}

const add = (p: Point3, v: Point3, k = 1): Point3 => ({
  x: p.x + v.x * k,
  y: p.y + v.y * k,
  z: p.z + v.z * k,
});

/** The two axes that are not `a`, in cyclic order so the frame stays right-handed. */
export const otherAxes = (a: Axis): [Axis, Axis] =>
  [((a + 1) % 3) as Axis, ((a + 2) % 3) as Axis];

/** How far along an axis a handle reaches, and where a plane handle's corner sits. */
export const PLANE_HANDLE_AT = 0.38;

/**
 * **Where the handles ARE**, in the world — one answer, for drawing and for
 * hit-testing both.
 *
 * ⚠⚠ **This existed twice.** `hitHandle` below computed tip and corner
 * positions inline, and `View3D`'s `publishGizmo` computed them again to draw
 * the SVG. The comment above that render says *"positioned from the same
 * projector the hit-test uses — so what a drafter sees and what a click finds
 * cannot disagree"*, and the projector was indeed shared; the POSITIONS were
 * two separate derivations of one formula, which is the way they come to
 * disagree by a factor nobody notices. They agreed. Nothing said they had to.
 *
 * `tips[a]` is the end of axis `a`, and `corners[n]` is the plane handle whose
 * NORMAL is `n` — sitting between the other two axes, which is why the red
 * square is nowhere near the red bar. The pane renders both by index into the
 * shared `axis-${i}` palette, so this array order IS the colour convention.
 */
export function gizmoHandlePoints(
  origin: Point3,
  size: number,
  frame: GizmoFrame = WORLD_FRAME,
): { tips: Point3[]; corners: Point3[] } {
  const axes = [0, 1, 2] as Axis[];
  return {
    tips: axes.map((a) => add(origin, axisVector(a, frame), size)),
    corners: axes.map((n) => {
      const [i, j] = otherAxes(n);
      const k = size * PLANE_HANDLE_AT;
      return add(add(origin, axisVector(i, frame), k), axisVector(j, frame), k);
    }),
  };
}

/** Distance from a screen point to a segment, for hit-testing an axis. */
function distToSegment(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * Which handle a screen point is on, or null.
 *
 * **Centre, then planes, then axes**, and the order is the whole of the
 * behaviour rather than an implementation detail: all three axes converge at the
 * origin, so testing them first would make the centre unreachable — every click
 * near it would land on whichever axis happened to be checked first.
 */
export function hitHandle(
  at: { x: number; y: number },
  origin: Point3,
  size: number,
  project: Projector,
  tolPx: number,
  centreRadiusPx = 9,
  frame: GizmoFrame = WORLD_FRAME,
): GizmoHandle | null {
  const o = project(origin);
  if (Math.hypot(at.x - o.x, at.y - o.y) <= centreRadiusPx) return { kind: "free" };

  // ⚠ The SAME positions the pane draws — see `gizmoHandlePoints`.
  const points = gizmoHandlePoints(origin, size, frame);

  for (let n = 0 as Axis; n < 3; n = (n + 1) as Axis) {
    const corner = project(points.corners[n]);
    if (Math.hypot(at.x - corner.x, at.y - corner.y) <= centreRadiusPx) {
      return { kind: "plane", normal: n };
    }
  }

  let best: { handle: GizmoHandle; d: number } | null = null;
  for (let a = 0 as Axis; a < 3; a = (a + 1) as Axis) {
    const tip = project(points.tips[a]);
    const d = distToSegment(at, o, tip);
    if (d <= tolPx && (!best || d < best.d)) best = { handle: { kind: "axis", axis: a }, d };
  }
  return best?.handle ?? null;
}

/**
 * The world displacement a MOVE drag means.
 *
 * **An axis is solved in SCREEN space**, which is what makes it exact under any
 * projection: the axis's own screen direction is `P(o + e) − P(o)`, so the drag's
 * component along it, divided by that vector's length, is the distance in world
 * units. No unprojection, no depth guess.
 *
 * **A plane is a 2×2 solve** in the same spirit: the two in-plane axes project to
 * two screen vectors, and any screen delta is a combination of them unless the
 * plane is edge-on — which is the degenerate case below.
 *
 * **Edge-on returns ZERO rather than a huge number.** A plane seen edge-on has no
 * unique in-plane answer for a drag across it, and the honest response is not to
 * move: a drafter who has turned a plane away from themselves and drags it is
 * owed nothing happening rather than the model leaping.
 */
export function moveDelta(
  handle: GizmoHandle,
  origin: Point3,
  project: Projector,
  from: { x: number; y: number },
  to: { x: number; y: number },
  frame: GizmoFrame = WORLD_FRAME,
): Point3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const o = project(origin);

  const screenAxis = (v: Point3) => {
    const p = project(add(origin, v));
    return { x: p.x - o.x, y: p.y - o.y };
  };

  if (handle.kind === "axis") {
    const v = axisVector(handle.axis, frame);
    const s = screenAxis(v);
    const len2 = s.x * s.x + s.y * s.y;
    // The axis is pointing straight at the camera: a drag says nothing about how
    // far along it to go, so it says nothing at all.
    if (len2 < 1e-9) return { x: 0, y: 0, z: 0 };
    const t = (dx * s.x + dy * s.y) / len2;
    return { x: v.x * t, y: v.y * t, z: v.z * t };
  }

  if (handle.kind === "free") return viewPlaneDelta(origin, project, dx, dy);

  const [u, w] = otherAxes(handle.normal).map((a) => axisVector(a, frame)) as [Point3, Point3];

  const su = screenAxis(u);
  const sw = screenAxis(w);
  const det = su.x * sw.y - su.y * sw.x;
  if (Math.abs(det) < 1e-9) return { x: 0, y: 0, z: 0 };
  const a = (dx * sw.y - dy * sw.x) / det;
  const b = (su.x * dy - su.y * dx) / det;
  return {
    x: u.x * a + w.x * b,
    y: u.y * a + w.y * b,
    z: u.z * a + w.z * b,
  };
}

/**
 * The FREE centre's displacement: the smallest world move that puts the gizmo
 * under the cursor.
 *
 * **The VIEW plane, not the construction plane**, and the first version got that
 * wrong in a way its own test caught. Tying the centre to §16.6's construction
 * plane is consistent — every other point input in Draft resolves depth that way
 * — but it leaves the handle DEAD in a front or side view, where that plane is
 * edge-on and the 2×2 solve has no answer. Those are working views, and the
 * centre is the handle for "put it over there".
 *
 * So the depth rule here is "do not change depth", which is what dragging an
 * object under the cursor means to a person, and what every gizmo does. The
 * axis and plane handles are where §16.6's precision lives; this one is the
 * rough placement beside them.
 *
 * Solved as the minimum-norm solution of `M p = (dx, dy)`, where `M`'s columns
 * are the world unit axes' screen images — the pseudo-inverse, which exists for
 * any projection that is not degenerate and needs no camera basis to be handed
 * across the boundary.
 */
function viewPlaneDelta(origin: Point3, project: Projector, dx: number, dy: number): Point3 {
  const o = project(origin);
  const cols = ([0, 1, 2] as Axis[]).map((a) => {
    const p = project(add(origin, axisVector(a)));
    return { x: p.x - o.x, y: p.y - o.y };
  });
  let mxx = 0;
  let mxy = 0;
  let myy = 0;
  for (const c of cols) {
    mxx += c.x * c.x;
    mxy += c.x * c.y;
    myy += c.y * c.y;
  }
  const det = mxx * myy - mxy * mxy;
  // A projection that collapses the world to a line — not something a camera
  // produces, but the caller does not have to know that.
  if (Math.abs(det) < 1e-12) return { x: 0, y: 0, z: 0 };
  const a = (myy * dx - mxy * dy) / det;
  const b = (mxx * dy - mxy * dx) / det;
  const k = cols.map((c) => c.x * a + c.y * b);
  return { x: k[0], y: k[1], z: k[2] };
}

/**
 * The angle a ROTATE drag means, about the handle's axis.
 *
 * Measured as the turn swept about the gizmo's projected ORIGIN, which is what a
 * person is doing when they circle a rotation handle. **Signed by the axis's
 * depth**: an axis pointing away from the camera turns the other way on screen,
 * and a rotation that reversed when the model was orbited past edge-on would be
 * the single most disorienting thing a gizmo could do.
 */
export function rotateAngle(
  handle: GizmoHandle,
  origin: Point3,
  project: Projector,
  from: { x: number; y: number },
  to: { x: number; y: number },
  frame: GizmoFrame = WORLD_FRAME,
): number {
  if (handle.kind !== "axis") return 0;
  const o = project(origin);
  const a0 = Math.atan2(from.y - o.y, from.x - o.x);
  const a1 = Math.atan2(to.y - o.y, to.x - o.x);
  const TAU = Math.PI * 2;
  // The short way round, so a drag across the −π/π seam does not spin the body.
  const swept = ((((a1 - a0) % TAU) + TAU * 1.5) % TAU) - Math.PI;
  const tip = project(add(origin, axisVector(handle.axis, frame)));
  // Screen Y grows DOWNWARD, so a positive swept angle is clockwise on screen and
  // therefore negative about an axis pointing at the viewer.
  const towardViewer = tip.depth <= o.depth;
  return towardViewer ? -swept : swept;
}

/**
 * The factor a SCALE drag means.
 *
 * The RATIO of the cursor's distance from the projected origin, which is the one
 * measure that behaves the same whichever handle is dragged and whichever way the
 * model is turned. §6.4 makes SCALE uniform, so there is nothing per-axis to
 * decide here — and a non-uniform scale would turn every circle in a solid's
 * profile into an ellipse, which §7.4 already refuses for blocks.
 *
 * **Never returns zero or a negative**, because both are collapses rather than
 * scales: a drag through the origin would otherwise turn the body inside out on
 * the way past.
 */
export function scaleFactor(
  origin: Point3,
  project: Projector,
  from: { x: number; y: number },
  to: { x: number; y: number },
  minimum = 1e-3,
): number {
  const o = project(origin);
  const r0 = Math.hypot(from.x - o.x, from.y - o.y);
  const r1 = Math.hypot(to.x - o.x, to.y - o.y);
  if (r0 < 1e-6) return 1;
  return Math.max(minimum, r1 / r0);
}

/**
 * The PLACEMENT a drag means — the one thing the pane needs from this module.
 *
 * Returns ALIGN's own `Placement` (`geometry/rigid.ts`), so a gizmo drag and a
 * three-point align commit through the same code and place a selection the same
 * way — 2D geometry turned out of its plane included. Two ways to express a
 * transform would be two places for them to disagree.
 *
 * **Rotation and scale are about the gizmo's ORIGIN, not the world's**, which is
 * what the `move` term carries: a rotation about the origin of the world would
 * send a body across the drawing rather than turning it where it stands.
 */
export function dragPlacement(
  mode: GizmoMode,
  handle: GizmoHandle,
  origin: Point3,
  project: Projector,
  from: { x: number; y: number },
  to: { x: number; y: number },
  frame: GizmoFrame = WORLD_FRAME,
): Placement {
  if (mode === "move") {
    return { ...IDENTITY, move: moveDelta(handle, origin, project, from, to, frame) };
  }

  if (mode === "rotate") {
    const angle = rotateAngle(handle, origin, project, from, to, frame);
    if (!angle) return IDENTITY;
    return rotationAbout(origin, handle.kind === "axis" ? handle.axis : 2, angle, frame);
  }

  const scale = scaleFactor(origin, project, from, to);
  return { ...IDENTITY, scale, move: originFix(origin, IDENTITY.rotation, scale) };
}

/**
 * A turn of `angle` about one of the frame's axes, THROUGH the gizmo's origin.
 *
 * Exported because §16.13's 3DROTATE is "the gizmo, invoked as a command": it
 * names an axis and an angle instead of measuring them off a drag, and
 * everything after that has to be identical or the two would disagree about
 * where the centre of the turn is. The drag reaches this through
 * `dragPlacement`; the command reaches it directly.
 */
export function rotationAbout(
  origin: Point3,
  axis: Axis,
  angle: number,
  frame: GizmoFrame = WORLD_FRAME,
): Placement {
  const rotation = tiltAbout(axisVector(axis, frame), angle);
  return { rotation, move: originFix(origin, rotation, 1), scale: 1 };
}

/** The translation that keeps `origin` fixed under a rotation and a scale. */
function originFix(origin: Point3, rotation: Quaternion, scale: number): Point3 {
  const moved = place(origin, { rotation, move: { x: 0, y: 0, z: 0 }, scale });
  return { x: origin.x - moved.x, y: origin.y - moved.y, z: origin.z - moved.z };
}
