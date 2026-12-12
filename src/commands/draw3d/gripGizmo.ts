import type { Point3 } from "../../engine/scene/solid";
import type { SolidGrip } from "../../engine/scene/solidGrips";
import {
  axisVector,
  frameFromDirection,
  frameFromNormal,
  moveDelta,
  type Axis,
  type GizmoFrame,
  type GizmoHandle,
} from "../../engine/render3d/gizmo";
import type { Projector } from "../../engine/render3d/pick3d";
import type { Ray3 } from "../../engine/geometry/plane";
import { bus } from "../../ipc/bus";

/**
 * The GRIP GIZMO — spec.md §16.13 (owner's proposal and rulings, 2026-09-30).
 *
 * Clicking a solid's grip in the 3D pane makes it hot (`solidGripCommand`) AND
 * shows §16.13's selection gizmo AT THE GRIP. The part of the gizmo clicked sets
 * how the grip may move — an AXIS handle along one direction, a PLANE handle
 * within two, the CENTRE free — and the choice holds until changed.
 *
 * The owner's three rulings, and where each lives:
 * 1. **The grip's NATURAL direction is pre-armed** (`naturalGizmo`): a face grip
 *    along its normal, a radius grip along its radius, a height grip up its axis,
 *    a corner grip in its face's plane — so a plain drag behaves as it did.
 * 2. **The FACE frame by default, toggled to the world/UCS** (`frameOf`,
 *    `useWorld`) — by Tab (docs/keymap.md).
 * 3. **A rotate ring or scale cube sets its own axis**: the constraint governs
 *    move-type modes only (`kindOf`).
 *
 * ⚠ **Shared state, not a React ref**, for the reason §2.5's armed snap override
 * is: the command sets it, the pane draws and edits it, and the app's key handler
 * toggles it. Three owners of one fact need one place to hold it.
 */

/** What the gizmo's handles DO in the current grip mode (ruling 3). */
export type GripGizmoKind = "move" | "rotate" | "scale";

export interface GripGizmo {
  /** Where the grip is — the gizmo's origin. */
  readonly origin: Point3;
  /** The frame the grip's own geometry gives it (ruling 2's default). */
  readonly faceFrame: GizmoFrame;
  /** The world/UCS frame, for the toggle. */
  readonly worldFrame: GizmoFrame;
  /** Ruling 2's toggle: false shows `faceFrame`, true `worldFrame`. */
  useWorld: boolean;
  /** The armed constraint (ruling 1: the natural one until a handle is clicked). */
  handle: GizmoHandle;
  /** Arrows, rings or a cube — follows the grip's mode. */
  kind: GripGizmoKind;
}

let current: GripGizmo | null = null;

/** The hot grip's gizmo, or null when no grip is hot. */
export const gripGizmo = (): GripGizmo | null => current;

/** Set (or clear) it, and have the panes redraw their chrome. */
export function setGripGizmo(g: GripGizmo | null): void {
  current = g;
  bus.emit("session:repaint", undefined);
}

/** Arm a handle — a click on the gizmo. */
export function armHandle(h: GizmoHandle): void {
  if (!current) return;
  current.handle = h;
  bus.emit("session:repaint", undefined);
}

/** Ruling 2's toggle between the face frame and the world/UCS frame. */
export function toggleGripFrame(): void {
  if (!current) return;
  current.useWorld = !current.useWorld;
  bus.emit("session:repaint", undefined);
}

/** Update the gizmo's handle shape (arrows, rings, cube) to match the grip's mode. */
export function setGripKind(kind: GripGizmoKind): void {
  if (!current || current.kind === kind) return;
  current.kind = kind;
  bus.emit("session:repaint", undefined);
}

/** The frame the gizmo is drawn and measured in right now. */
export const frameOf = (g: GripGizmo): GizmoFrame => (g.useWorld ? g.worldFrame : g.faceFrame);

/**
 * RULING 1: the frame a grip's own geometry gives it, and the constraint that
 * frame pre-arms — the direction a plain drag already moved it.
 */
export function naturalGizmo(grip: SolidGrip): { frame: GizmoFrame; handle: GizmoHandle } {
  switch (grip.kind) {
    case "face":
    case "height":
      // The normal is the frame's THIRD axis (§16.13: "the blue axis IS press/pull").
      return { frame: frameFromNormal(grip.dir), handle: { kind: "axis", axis: 2 } };
    case "radius":
      // The radius is the frame's FIRST axis — along it, as an edge's frame runs.
      return { frame: frameFromDirection(grip.dir), handle: { kind: "axis", axis: 0 } };
    case "corner":
      // In the top face's plane: the plane handle whose normal is that face's.
      return { frame: frameFromNormal(grip.dir), handle: { kind: "plane", normal: 2 } };
  }
}

const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const scale = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });

/**
 * Where the cursor puts a grip under a MOVE-type constraint: the grip's origin
 * moved by §16.13's own drag arithmetic (`moveDelta`) from the origin's screen
 * position to the cursor's — along the axis, within the plane, or in the view
 * plane for the centre. The gizmo's selection drag and a grip drag cannot then
 * disagree about what a handle means.
 */
export function constrainedPoint(
  g: GripGizmo,
  project: Projector,
  cursor: { x: number; y: number },
): Point3 {
  const o = project(g.origin);
  return add(g.origin, moveDelta(g.handle, g.origin, project, { x: o.x, y: o.y }, cursor, frameOf(g)));
}

/**
 * A world point, made to obey the constraint — an OBJECT SNAP's point, which
 * §16.13 says applies "along the chosen constraint": projected onto the axis,
 * into the plane, or left alone for the free centre.
 */
export function constrainPoint(g: GripGizmo, p: Point3): Point3 {
  const f = frameOf(g);
  const d = sub(p, g.origin);
  if (g.handle.kind === "axis") {
    const a = axisVector(g.handle.axis, f);
    return add(g.origin, scale(a, dot(d, a)));
  }
  if (g.handle.kind === "plane") {
    const n = axisVector(g.handle.normal, f);
    return sub(p, scale(n, dot(d, n)));
  }
  return p;
}

/**
 * The axis a ROTATE turns about (ruling 3): the ring grabbed — an axis handle —
 * or, for a plane handle, that plane's normal; the free centre and the natural
 * default give the frame's third axis, which for a face is its normal.
 */
export function rotationAxis(g: GripGizmo): Point3 {
  const f = frameOf(g);
  if (g.handle.kind === "axis") return axisVector(g.handle.axis, f);
  if (g.handle.kind === "plane") return axisVector(g.handle.normal, f);
  return axisVector(2, f);
}

/**
 * Where a cursor RAY meets the rotation ring's plane — the plane through the grip
 * perpendicular to the rotation axis. Null when the view runs along that plane.
 */
export function ringPoint(g: GripGizmo, ray: Ray3): Point3 | null {
  const n = rotationAxis(g);
  const denom = dot(ray.dir, n);
  if (Math.abs(denom) < 1e-6 * Math.hypot(ray.dir.x, ray.dir.y, ray.dir.z)) return null;
  const t = dot(sub(g.origin, ray.origin), n) / denom;
  return add(ray.origin, scale(ray.dir, t));
}

/**
 * The signed angle, in RADIANS, from `ref` to `p` about `axis` through `origin` —
 * right-handed about the axis, as `tiltAbout` turns.
 */
export function angleAbout(origin: Point3, axis: Point3, ref: Point3, p: Point3): number {
  const a = sub(ref, origin);
  const b = sub(p, origin);
  const n = scale(axis, 1 / (Math.hypot(axis.x, axis.y, axis.z) || 1));
  const ap = sub(a, scale(n, dot(a, n)));
  const bp = sub(b, scale(n, dot(b, n)));
  const c = { x: ap.y * bp.z - ap.z * bp.y, y: ap.z * bp.x - ap.x * bp.z, z: ap.x * bp.y - ap.y * bp.x };
  return Math.atan2(dot(c, n), dot(ap, bp));
}

/** Ruling 3: the handles a mode shows. */
export function kindOf(mode: string): GripGizmoKind {
  if (mode === "rotate" || mode === "rotateFace") return "rotate";
  if (mode === "scale") return "scale";
  return "move";
}

/** The axis a click on a handle arms, for a Rotate: a ring IS an axis. */
export const handleAxis = (h: GizmoHandle): Axis | null =>
  h.kind === "axis" ? h.axis : h.kind === "plane" ? h.normal : null;

/**
 * The three ROTATE rings, sampled in the world — one about each axis of the
 * gizmo's frame, of radius `r`. ONE copy, read by the pane to draw them and to
 * find which one a click landed on, so a ring drawn and a ring hit are the same.
 */
export function gizmoRings(g: GripGizmo, r: number, samples = 48): Point3[][] {
  const f = frameOf(g);
  const o = g.origin;
  return ([0, 1, 2] as const).map((a) => {
    const u = f[(a + 1) % 3];
    const v = f[(a + 2) % 3];
    return Array.from({ length: samples + 1 }, (_, k) => {
      const th = (k / samples) * Math.PI * 2;
      return {
        x: o.x + (u.x * Math.cos(th) + v.x * Math.sin(th)) * r,
        y: o.y + (u.y * Math.cos(th) + v.y * Math.sin(th)) * r,
        z: o.z + (u.z * Math.cos(th) + v.z * Math.sin(th)) * r,
      };
    });
  });
}

/**
 * Which ring a screen point is on (ruling 3: "the ring grabbed sets the axis"),
 * as the axis handle it arms — or null. The nearest within `tolPx`.
 */
export function hitRing(
  g: GripGizmo,
  project: Projector,
  r: number,
  at: { x: number; y: number },
  tolPx: number,
): GizmoHandle | null {
  let best: { axis: Axis; d: number } | null = null;
  gizmoRings(g, r).forEach((ring, axis) => {
    const pts = ring.map(project);
    for (let i = 0; i + 1 < pts.length; i++) {
      const d = segDist(at, pts[i], pts[i + 1]);
      if (d <= tolPx && (!best || d < best.d)) best = { axis: axis as Axis, d };
    }
  });
  const hit = best as { axis: Axis; d: number } | null;
  return hit ? { kind: "axis", axis: hit.axis } : null;
}

function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
