import type { SolidEntity } from "./entity";
import { boxCorners, isUpright, type Point3 } from "./solid";
import { meshEdit, meshSolid } from "./meshEdit";
import { solidTopology, type SolidTopology } from "../render3d/subobject";
import { frameFromNormal } from "../render3d/gizmo";
import { tiltAbout } from "./solid";
import { turn } from "../geometry/rigid";
import type { Point } from "../geometry/vec";

/**
 * GRIPS ON A SOLID — spec.md §6.11, §16.9, §16.13 (owner, 2026-09-29).
 *
 * A solid used to have one grip, its base point, which only moved it: §16.9 said
 * its parameters were not grip-editable. Now a body offers a grip for each thing
 * a drafter would reach for:
 *
 * - **Box**: an arrow at the centre of every face — dragging it pushes or pulls
 *   that face, the opposite face staying put — and a grip at each TOP corner,
 *   which changes length and width at once.
 * - **Extrusion**: its TOP face, which is its height; the profile is kept, so the
 *   body stays an extrusion.
 * - **Cylinder, cone, pyramid**: a RADIUS grip on the base and a HEIGHT grip on
 *   top. **Sphere**: a radius grip.
 * - **Everything else** (a boolean's result, a fillet, an import, a sweep, a loft,
 *   a revolution, a wedge, a torus): a grip on each of its larger FLAT faces,
 *   which is PRESSPULL on that face — the one edit such a body has, and one that
 *   severs its history exactly as §16.13's subobject edits do.
 *
 * A hot FACE grip also cycles §6.11's modes — Push/Pull (the default), Extrude a
 * new solid from the face, Move, Rotate, Taper and Offset — each an existing
 * SOLIDEDIT/PRESSPULL operation (`meshEdit`), never a new kernel.
 *
 * ⚠ **Pure and headless.** The panes draw these and hit-test them; the edit
 * itself is a command (`commands/draw3d/solidGripCommand.ts`) so it gets the live
 * preview, typed values, snaps and 3D picks every other height prompt has.
 *
 * ⚠ **A TILTED body offers its base grip only**: every formula below measures in
 * the body's upright frame, and a tilt would put each grip somewhere the edit does
 * not act. §16.13's subobject editing still reaches it.
 */

export type SolidGripKind = "face" | "corner" | "radius" | "height";

export interface SolidGrip {
  readonly kind: SolidGripKind;
  /** Stable within one body — `box:+x`, `box:corner:2`, `radius`, `face:7`. */
  readonly id: string;
  /** Where it is drawn, in the WORLD. */
  readonly at: Point3;
  /**
   * The world direction a drag is measured along — a face's outward normal, a
   * radius's outward direction. A corner moves in its plane and ignores it.
   */
  readonly dir: Point3;
  /** Drawn in the 2D pane too: only where the plan says what the grip does. */
  readonly plan: boolean;
  /** For a mesh body's face grip: the topology face it pushes. */
  readonly face?: number;
}

/** §6.11's modes on a hot FACE grip, in cycle order — Push/Pull first (owner's ruling). */
export const FACE_GRIP_MODES = ["pushPull", "extrudeFace", "moveFace", "rotateFace", "taper", "offset"] as const;
export type FaceGripMode = (typeof FACE_GRIP_MODES)[number];
export const nextFaceGripMode = (m: FaceGripMode): FaceGripMode =>
  FACE_GRIP_MODES[(FACE_GRIP_MODES.indexOf(m) + 1) % FACE_GRIP_MODES.length];

const P3 = (p: Point, z: number): Point3 => ({ x: p.x, y: p.y, z });
const UP: Point3 = { x: 0, y: 0, z: 1 };
const DOWN: Point3 = { x: 0, y: 0, z: -1 };

/**
 * The share of a body's surface a flat face must have to earn a grip. A fillet's
 * rounds are dozens of slivers and a grip on each would be a picket fence of
 * arrows; the faces a drafter pushes are the big ones.
 */
const MIN_FACE_SHARE = 0.02;
/** And never more than this many, largest first, whatever the body. */
const MAX_FACE_GRIPS = 24;

/** Every grip a body offers beyond its base point (which `gripEdit.ts` keeps). */
export function solidGrips(e: SolidEntity, tolerance = 0.1): SolidGrip[] {
  // Cached per entity OBJECT: the panes ask on every repaint, and a mesh body's
  // grips cost a topology walk. An edited body is a new object, so a stale entry
  // cannot be read.
  const hit = gripCache.get(e);
  if (hit && hit.tolerance === tolerance) return hit.grips;
  const grips = gripsOf(e, tolerance);
  gripCache.set(e, { tolerance, grips });
  return grips;
}
const gripCache = new WeakMap<SolidEntity, { tolerance: number; grips: SolidGrip[] }>();

function gripsOf(e: SolidEntity, tolerance: number): SolidGrip[] {
  if (!isUpright(e.tilt)) return [];
  const p = e.primitive;
  const z0 = e.elevation ?? 0;
  const r = e.rotation ?? 0;
  const ux = { x: Math.cos(r), y: Math.sin(r) };
  const uy = { x: -Math.sin(r), y: Math.cos(r) };
  const along = (u: Point, k: number): Point => ({ x: e.at.x + u.x * k, y: e.at.y + u.y * k });
  switch (p.kind) {
    case "box": {
      const midZ = z0 + p.height / 2;
      const top = z0 + p.height;
      const faces: SolidGrip[] = [
        { kind: "face", id: "box:+x", at: P3(along(ux, p.length / 2), midZ), dir: P3(ux, 0), plan: true },
        { kind: "face", id: "box:-x", at: P3(along(ux, -p.length / 2), midZ), dir: { x: -ux.x, y: -ux.y, z: 0 }, plan: true },
        { kind: "face", id: "box:+y", at: P3(along(uy, p.width / 2), midZ), dir: P3(uy, 0), plan: true },
        { kind: "face", id: "box:-y", at: P3(along(uy, -p.width / 2), midZ), dir: { x: -uy.x, y: -uy.y, z: 0 }, plan: true },
        { kind: "face", id: "box:+z", at: P3(e.at, top), dir: UP, plan: false },
        { kind: "face", id: "box:-z", at: P3(e.at, z0), dir: DOWN, plan: false },
      ];
      // The TOP corners — the ones a drafter sees from above and from a 3D view.
      const c = boxCorners(e.at, z0, r, p).slice(4, 8);
      const corners = c.map(
        (q, i): SolidGrip => ({ kind: "corner", id: `box:corner:${i}`, at: q, dir: UP, plan: true }),
      );
      return [...faces, ...corners];
    }
    case "extrusion": {
      // The top is the base moved by the slide and the height: its grip is the
      // height, and the profile underneath is untouched.
      const s = p.slide ?? { x: 0, y: 0 };
      const up = p.height >= 0 ? UP : DOWN;
      return [
        {
          kind: "face",
          id: "extrusion:top",
          at: { x: e.at.x + s.x, y: e.at.y + s.y, z: z0 + p.height },
          dir: up,
          plan: false,
        },
      ];
    }
    case "cylinder":
    case "cone":
      return [
        { kind: "radius", id: "radius", at: P3(along(ux, p.radius), z0), dir: P3(ux, 0), plan: true },
        { kind: "height", id: "height", at: P3(e.at, z0 + p.height), dir: p.height >= 0 ? UP : DOWN, plan: false },
      ];
    case "pyramid": {
      // Its first vertex points straight up the plan at rotation 0 (§16.10).
      const a = Math.PI / 2 + r;
      const u = { x: Math.cos(a), y: Math.sin(a) };
      return [
        { kind: "radius", id: "radius", at: P3(along(u, p.radius), z0), dir: P3(u, 0), plan: true },
        { kind: "height", id: "height", at: P3(e.at, z0 + p.height), dir: p.height >= 0 ? UP : DOWN, plan: false },
      ];
    }
    case "sphere":
      return [{ kind: "radius", id: "radius", at: P3(along(ux, p.radius), z0), dir: P3(ux, 0), plan: true }];
    default:
      return meshFaceGrips(e, tolerance);
  }
}

/** Face grips for a body with no parameters to pull: its larger flat faces. */
function meshFaceGrips(e: SolidEntity, tolerance: number): SolidGrip[] {
  const topo = solidTopology(e, tolerance);
  const areas = topo.faces.map((f) => f.polys.reduce((a, poly) => a + polyArea(poly.map((i) => topo.points[i])), 0));
  const total = areas.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return [];
  return topo.faces
    .map((f, i) => ({ f, i, area: areas[i] }))
    .filter((x) => x.area >= total * MIN_FACE_SHARE)
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_FACE_GRIPS)
    .map(({ f, i }) => ({ kind: "face" as const, id: `face:${i}`, at: f.centroid, dir: f.normal, plan: false, face: i }));
}

function polyArea(pts: readonly Point3[]): number {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = sub(pts[i], pts[0]);
    const b = sub(pts[i + 1], pts[0]);
    x += a.y * b.z - a.z * b.y;
    y += a.z * b.x - a.x * b.z;
    z += a.x * b.y - a.y * b.x;
  }
  return Math.hypot(x, y, z) / 2;
}

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

/**
 * A face, radius or height grip dragged `d` along its direction — PUSH/PULL, the
 * default. Null when the body would stop being one (a dimension through zero),
 * which the caller answers by showing nothing and committing nothing.
 *
 * ⚠ A box and an extrusion stay PARAMETRIC: the face moves by changing a number,
 * the opposite face stays where it was, and the body keeps its history. Only a
 * body with no parameters to change is edited as a mesh.
 */
export function pushGrip(e: SolidEntity, grip: SolidGrip, d: number, tolerance = 0.1): SolidEntity | null {
  if (!Number.isFinite(d)) return null;
  const p = e.primitive;
  const positive = (v: number) => v > 1e-9;
  if (p.kind === "box" && grip.kind === "face") {
    const axis = grip.id.slice(4); // "+x", "-y", "+z"…
    const sign = axis[0] === "+" ? 1 : -1;
    if (axis[1] === "z") {
      const height = p.height + d;
      if (!positive(height)) return null;
      // The bottom face moves the BASE down, and the top stays where it was.
      return sign > 0
        ? { ...e, primitive: { ...p, height } }
        : { ...e, elevation: (e.elevation ?? 0) - d, primitive: { ...p, height } };
    }
    const len = axis[1] === "x" ? p.length + d : p.width + d;
    if (!positive(len)) return null;
    // The centre moves half the push, so the OPPOSITE face does not move.
    const at = { x: e.at.x + grip.dir.x * (d / 2), y: e.at.y + grip.dir.y * (d / 2) };
    return {
      ...e,
      at,
      primitive: axis[1] === "x" ? { ...p, length: len } : { ...p, width: len },
    };
  }
  if (p.kind === "extrusion" && grip.kind === "face") {
    // Along the grip's own direction, which points the way the height runs.
    const height = p.height + Math.sign(p.height || 1) * d;
    if (Math.abs(height) < 1e-9 || Math.sign(height) !== Math.sign(p.height || 1)) return null;
    return { ...e, primitive: { ...p, height } };
  }
  if (grip.kind === "height" && "height" in p && typeof p.height === "number") {
    const height = p.height + Math.sign(p.height || 1) * d;
    if (Math.abs(height) < 1e-9 || Math.sign(height) !== Math.sign(p.height || 1)) return null;
    return { ...e, primitive: { ...p, height } as typeof p };
  }
  if (grip.kind === "radius" && "radius" in p && typeof p.radius === "number") {
    const radius = p.radius + d;
    if (!positive(radius)) return null;
    return { ...e, primitive: { ...p, radius } as typeof p };
  }
  if (grip.kind === "face" && grip.face !== undefined) {
    return faceMode(e, grip, "offset", d, tolerance).modified;
  }
  return null;
}

/**
 * A box's TOP-CORNER grip dropped at a plan point: length and width change at
 * once, the OPPOSITE corner staying where it was. Null when the drop crosses the
 * opposite corner on either axis.
 */
export function cornerGrip(e: SolidEntity, grip: SolidGrip, to: Point): SolidEntity | null {
  const p = e.primitive;
  if (p.kind !== "box" || grip.kind !== "corner") return null;
  const i = Number(grip.id.split(":")[2]);
  const corners = boxCorners(e.at, e.elevation ?? 0, e.rotation ?? 0, p).slice(4, 8);
  const opposite = corners[(i + 2) % 4];
  const r = e.rotation ?? 0;
  const ux = { x: Math.cos(r), y: Math.sin(r) };
  const uy = { x: -Math.sin(r), y: Math.cos(r) };
  const own = corners[i];
  // Signed along each local axis, so a corner dragged THROUGH its opposite is
  // refused rather than turned inside out.
  const sx = Math.sign((own.x - opposite.x) * ux.x + (own.y - opposite.y) * ux.y);
  const sy = Math.sign((own.x - opposite.x) * uy.x + (own.y - opposite.y) * uy.y);
  const dx = to.x - opposite.x;
  const dy = to.y - opposite.y;
  const length = sx * (dx * ux.x + dy * ux.y);
  const width = sy * (dx * uy.x + dy * uy.y);
  if (!(length > 1e-9) || !(width > 1e-9)) return null;
  return {
    ...e,
    at: { x: (to.x + opposite.x) / 2, y: (to.y + opposite.y) / 2 },
    primitive: { ...p, length, width },
  };
}

/**
 * The topology face a FACE grip stands for — for the mesh modes below. A box's
 * or extrusion's face is found by its normal and centre; a mesh body's grip
 * carries its index.
 */
export function gripFace(e: SolidEntity, grip: SolidGrip, tolerance = 0.1): { topo: SolidTopology; index: number } | null {
  if (grip.kind !== "face") return null;
  const topo = solidTopology(e, tolerance);
  if (grip.face !== undefined) return topo.faces[grip.face] ? { topo, index: grip.face } : null;
  let best = -1;
  let bestD = Infinity;
  topo.faces.forEach((f, i) => {
    const n = f.normal;
    if (n.x * grip.dir.x + n.y * grip.dir.y + n.z * grip.dir.z < 0.999) return;
    const dd = Math.hypot(f.centroid.x - grip.at.x, f.centroid.y - grip.at.y, f.centroid.z - grip.at.z);
    if (dd < bestD) {
      bestD = dd;
      best = i;
    }
  });
  return best < 0 ? null : { topo, index: best };
}

/**
 * A hot FACE grip in one of §6.11's modes. `value` is a DISTANCE for Push/Pull,
 * Extrude face, Taper and Offset, a world DISPLACEMENT for Move, and an ANGLE in
 * radians for Rotate.
 *
 * `modified` replaces the body; `created` is a NEW body (Extrude face only),
 * the original left as it was. Both null when the edit cannot be made.
 *
 * ⚠ Every mode but Push/Pull edits the body as a MESH (`meshEdit`), which is
 * what SOLIDEDIT does and severs a parametric body's history exactly as it does.
 */
export function faceMode(
  e: SolidEntity,
  grip: SolidGrip,
  mode: FaceGripMode,
  value: number | Point3,
  tolerance = 0.1,
  /**
   * Rotate face's AXIS and the point it passes through, when the GRIP GIZMO's
   * ring chose them (§16.13, ruling 3). Absent: the face frame's first axis,
   * through the face's centre.
   */
  hinge?: Point3,
  through?: Point3,
): { modified: SolidEntity | null; created: SolidEntity | null } {
  const none = { modified: null, created: null };
  if (mode === "pushPull" && typeof value === "number") {
    return { modified: pushGrip(e, grip, value, tolerance), created: null };
  }
  const found = gripFace(e, grip, tolerance);
  if (!found) return none;
  const { topo, index } = found;
  const f = topo.faces[index];
  const targets = new Set(f.points);
  const n = f.normal;
  switch (mode) {
    case "offset": {
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return none;
      return { modified: meshEdit(e, topo, targets, (q) => add(q, scale(n, value))), created: null };
    }
    case "moveFace": {
      if (typeof value === "number") return none;
      return { modified: meshEdit(e, topo, targets, (q) => add(q, value)), created: null };
    }
    case "rotateFace": {
      if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) < 1e-12) return none;
      // A HINGE through the face's centre, along the face's own first axis — the
      // frame the gizmo draws on a selected face (§16.13), so the axis a drafter
      // sees is the one the face turns about.
      const axis = hinge ?? frameFromNormal(n)[0];
      const q = tiltAbout(axis, value);
      const c = through ?? f.centroid;
      return {
        modified: meshEdit(e, topo, targets, (pt) => add(c, turn(sub(pt, c), q))),
        created: null,
      };
    }
    case "taper": {
      // Every corner of the face moves `value` straight toward the face's centre,
      // in the face's plane: the face shrinks (or, negative, grows) and every side
      // meeting it leans — a taper, by a length rather than an angle.
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return none;
      const c = f.centroid;
      for (const i of f.points) {
        const toC = sub(c, topo.points[i]);
        if (Math.hypot(toC.x, toC.y, toC.z) <= value) return none; // collapses the face
      }
      return {
        modified: meshEdit(e, topo, targets, (pt) => {
          const toC = sub(c, pt);
          const len = Math.hypot(toC.x, toC.y, toC.z);
          return len < 1e-12 ? pt : add(pt, scale(toC, value / len));
        }),
        created: null,
      };
    }
    case "extrudeFace": {
      if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) < 1e-9) return none;
      return { modified: null, created: prismFromFace(e, topo, index, value) };
    }
    default:
      return none;
  }
}

/**
 * A NEW body: the face swept `d` along its own outward normal — EXTRUDE FACE.
 *
 * Its bottom is the face turned to look back into the original body, its top is
 * the face moved, and each boundary edge becomes a side quad. Wound outward for
 * either sign of `d`, so a push INTO the body still makes a body rather than one
 * turned inside out.
 */
export function prismFromFace(e: SolidEntity, topo: SolidTopology, index: number, d: number): SolidEntity {
  const f = topo.faces[index];
  const ids = f.points;
  const at = new Map<number, number>();
  ids.forEach((pi, k) => at.set(pi, k));
  const n = f.normal;
  const bottom = ids.map((pi) => topo.points[pi]);
  const top = bottom.map((q) => add(q, scale(n, d)));
  const points = [...bottom, ...top];
  const N = ids.length;
  const polys: number[][] = [];
  for (const poly of f.polys) {
    const b = poly.map((pi) => at.get(pi)!);
    polys.push([...b].reverse()); // the base, looking back into the source
    polys.push(b.map((k) => k + N)); // the top, looking out
  }
  for (const [pa, pb] of f.boundary) {
    const a = at.get(pa)!;
    const b = at.get(pb)!;
    polys.push([a, b, b + N, a + N]);
  }
  const wound = d > 0 ? polys : polys.map((q) => [...q].reverse());
  return meshSolid({ ...e, id: e.id }, points, wound);
}

/** The face's outward normal, for drawing a face grip's arrow. */
export const gripArrowTip = (g: SolidGrip, length: number): Point3 => add(g.at, scale(g.dir, length));
