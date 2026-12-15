import type { Point3 } from "../engine/geometry/plane";
import type { Point } from "../engine/geometry/vec";
import type { SolidEntity, SurfaceEntity } from "../engine/scene/entity";
import {
  applyTilt,
  meshFaces,
  solidFaces,
  type BoxParams,
  type ConeParams,
  type CylinderParams,
  type ExtrusionParams,
  type PyramidParams,
  type Quaternion,
  type SolidPrimitive,
  type SphereParams,
  type TorusParams,
  type WedgeParams,
} from "../engine/scene/solid";
import { surfaceWorldLoops, type SurfaceFace } from "../engine/scene/surface";

/** Minimal Part 21 emission contract supplied by `stepExport.ts`. */
export interface StepPart21Writer {
  add(body: string): number;
  real(x: number): string;
  str(s: string): string;
  compressKnots(knots: readonly number[]): { values: number[]; multiplicities: number[] };
}

export interface NurbsSurfacePayload {
  readonly degreeU: number;
  readonly degreeV: number;
  readonly knotsU: readonly number[];
  readonly knotsV: readonly number[];
  readonly controls: readonly (readonly Point3[])[];
  readonly weights?: readonly (readonly number[])[];
}

export type BrepLossReason = "solidFaceted" | "surfaceFaceted";

export interface BrepEmitResult {
  readonly ids: number[];
  readonly loss?: BrepLossReason;
}

interface FrameTransform {
  readonly at: Point;
  readonly baseZ: number;
  readonly cosR: number;
  readonly sinR: number;
  readonly tilt?: Quaternion;
}

const ref = (id: number): string => "#" + String(id);
const tuple = (items: readonly (string | number)[]): string => "(" + items.join(",") + ")";
const refList = (ids: readonly number[]): string => tuple(ids.map(ref));
const rec = (tag: string, ...args: readonly (string | number)[]): string => tag + tuple(args);
const complex = (parts: readonly string[]): string => "( " + parts.join(" ") + " )";

function makeTransform(
  at: Point,
  elevation: number | undefined,
  rotation: number,
  tilt: Quaternion | undefined,
): FrameTransform {
  return {
    at,
    baseZ: elevation ?? 0,
    cosR: Math.cos(rotation),
    sinR: Math.sin(rotation),
    tilt,
  };
}

function spinVec(p: Point3, q: Quaternion): Point3 {
  const tx = 2 * (q.y * p.z - q.z * p.y);
  const ty = 2 * (q.z * p.x - q.x * p.z);
  const tz = 2 * (q.x * p.y - q.y * p.x);
  return {
    x: p.x + q.w * tx + (q.y * tz - q.z * ty),
    y: p.y + q.w * ty + (q.z * tx - q.x * tz),
    z: p.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function toWorldPoint(t: FrameTransform, p: Point3): Point3 {
  const rx = t.at.x + p.x * t.cosR - p.y * t.sinR;
  const ry = t.at.y + p.x * t.sinR + p.y * t.cosR;
  const rz = t.baseZ + p.z;
  const local = { x: rx, y: ry, z: rz };
  if (!t.tilt) return local;
  return applyTilt([[local]], t.at, t.baseZ, t.tilt)[0]![0]!;
}

function toWorldDir(t: FrameTransform, d: Point3): Point3 {
  const v = {
    x: d.x * t.cosR - d.y * t.sinR,
    y: d.x * t.sinR + d.y * t.cosR,
    z: d.z,
  };
  const spun = t.tilt ? spinVec(v, t.tilt) : v;
  const len = Math.hypot(spun.x, spun.y, spun.z);
  return len > 0 ? { x: spun.x / len, y: spun.y / len, z: spun.z / len } : { x: 0, y: 0, z: 1 };
}

function sub3(a: Point3, b: Point3): Point3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross3(a: Point3, b: Point3): Point3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot3(a: Point3, b: Point3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize3(v: Point3): Point3 | null {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-12 ? { x: v.x / len, y: v.y / len, z: v.z / len } : null;
}

function dist3(a: Point3, b: Point3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function pt3(out: StepPart21Writer, p: Point3): number {
  return out.add(rec("CARTESIAN_POINT", "''", tuple([out.real(p.x), out.real(p.y), out.real(p.z)])));
}

function dir3(out: StepPart21Writer, d: Point3): number {
  return out.add(rec("DIRECTION", "''", tuple([out.real(d.x), out.real(d.y), out.real(d.z)])));
}

function emitLineCurve(out: StepPart21Writer, p: Point3, dir: Point3): number {
  const vecId = out.add(rec("VECTOR", "''", ref(dir3(out, dir)), "1."));
  return out.add(rec("LINE", "''", ref(pt3(out, p)), ref(vecId)));
}

function emitOrientedEdge(out: StepPart21Writer, edgeCurveId: number, forward: boolean): number {
  return out.add(rec("ORIENTED_EDGE", "''", "*", "*", ref(edgeCurveId), forward ? ".T." : ".F."));
}

function emitOuterBound(out: StepPart21Writer, orientedEdgeIds: readonly number[]): number {
  const el = out.add(rec("EDGE_LOOP", "''", refList(orientedEdgeIds)));
  return out.add(rec("FACE_OUTER_BOUND", "''", ref(el), ".T."));
}

function axisPlacement(out: StepPart21Writer, origin: Point3, axis: Point3, refX: Point3): number {
  const z = normalize3(axis) ?? { x: 0, y: 0, z: 1 };
  const proj = dot3(refX, z);
  const ortho = normalize3({
    x: refX.x - proj * z.x,
    y: refX.y - proj * z.y,
    z: refX.z - proj * z.z,
  });
  const x =
    ortho ??
    normalize3(cross3(Math.abs(z.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }, z)) ??
    { x: 1, y: 0, z: 0 };
  return out.add(rec("AXIS2_PLACEMENT_3D", "''", ref(pt3(out, origin)), ref(dir3(out, z)), ref(dir3(out, x))));
}

interface PolyShellBuilder {
  addFace(loop: readonly Point3[], planeOrigin?: Point3, planeNormal?: Point3, refX?: Point3): void;
  buildClosed(name: string): number | null;
  buildOpen(name: string): number | null;
}

function createPolyShellBuilder(out: StepPart21Writer, weldTol = 1e-9): PolyShellBuilder {
  const verts: Point3[] = [];
  const vpIds: number[] = [];
  const vertIndex = new Map<string, number>();
  const edgeIds = new Map<string, number>();
  const faces: {
    readonly loop: number[];
    readonly origin: Point3;
    readonly normal: Point3;
    readonly refX: Point3;
  }[] = [];

  const inv = 1 / weldTol;
  const internVertex = (p: Point3): number => {
    const key = [Math.round(p.x * inv), Math.round(p.y * inv), Math.round(p.z * inv)].join(":");
    const hit = vertIndex.get(key);
    if (hit !== undefined) return hit;
    const idx = verts.length;
    verts.push(p);
    vpIds.push(out.add(rec("VERTEX_POINT", "''", ref(pt3(out, p)))));
    vertIndex.set(key, idx);
    return idx;
  };

  const edgeFor = (a: number, b: number): { id: number; forward: boolean } | null => {
    if (a === b) return null;
    const forward = a < b;
    const lo = forward ? a : b;
    const hi = forward ? b : a;
    const key = String(lo) + ":" + String(hi);
    let id = edgeIds.get(key);
    if (id === undefined) {
      const pa = verts[lo]!;
      const pb = verts[hi]!;
      const dir = normalize3(sub3(pb, pa));
      if (!dir) return null;
      const lineId = emitLineCurve(out, pa, dir);
      id = out.add(rec("EDGE_CURVE", "''", ref(vpIds[lo]!), ref(vpIds[hi]!), ref(lineId), ".T."));
      edgeIds.set(key, id);
    }
    return { id, forward };
  };

  const addFace = (
    loop: readonly Point3[],
    planeOrigin?: Point3,
    planeNormal?: Point3,
    refX?: Point3,
  ): void => {
    const cleaned: number[] = [];
    for (const p of loop) {
      const idx = internVertex(p);
      if (cleaned.length === 0 || cleaned[cleaned.length - 1] !== idx) cleaned.push(idx);
    }
    if (cleaned.length > 1 && cleaned[0] === cleaned[cleaned.length - 1]) cleaned.pop();
    if (cleaned.length < 3) return;

    let normal = planeNormal;
    if (!normal) {
      const nAccum = { x: 0, y: 0, z: 0 };
      for (let i = 0; i < cleaned.length; i++) {
        const p0 = verts[cleaned[i]!]!;
        const p1 = verts[cleaned[(i + 1) % cleaned.length]!]!;
        nAccum.x += (p0.y - p1.y) * (p0.z + p1.z);
        nAccum.y += (p0.z - p1.z) * (p0.x + p1.x);
        nAccum.z += (p0.x - p1.x) * (p0.y + p1.y);
      }
      normal = normalize3(nAccum) ?? undefined;
      if (!normal) return;
    }
    const origin = planeOrigin ?? verts[cleaned[0]!]!;
    const rx = refX ?? normalize3(sub3(verts[cleaned[1]!]!, verts[cleaned[0]!]!)) ?? { x: 1, y: 0, z: 0 };
    faces.push({ loop: cleaned, origin, normal, refX: rx });
  };

  const emitFaces = (): number[] | null => {
    if (faces.length === 0) return null;
    const faceIds: number[] = [];
    for (const f of faces) {
      const oeIds: number[] = [];
      for (let i = 0; i < f.loop.length; i++) {
        const a = f.loop[i]!;
        const b = f.loop[(i + 1) % f.loop.length]!;
        const e = edgeFor(a, b);
        if (!e) return null;
        oeIds.push(emitOrientedEdge(out, e.id, e.forward));
      }
      if (oeIds.length < 3) return null;
      const fb = emitOuterBound(out, oeIds);
      const plane = out.add(rec("PLANE", "''", ref(axisPlacement(out, f.origin, f.normal, f.refX))));
      faceIds.push(out.add(rec("ADVANCED_FACE", "''", refList([fb]), ref(plane), ".T.")));
    }
    return faceIds;
  };

  return {
    addFace,
    buildClosed(name: string): number | null {
      const faceIds = emitFaces();
      if (!faceIds) return null;
      const shell = out.add(rec("CLOSED_SHELL", "''", refList(faceIds)));
      return out.add(rec("MANIFOLD_SOLID_BREP", out.str(name), ref(shell)));
    },
    buildOpen(name: string): number | null {
      const faceIds = emitFaces();
      if (!faceIds) return null;
      const shell = out.add(rec("OPEN_SHELL", "''", refList(faceIds)));
      return out.add(rec("SHELL_BASED_SURFACE_MODEL", out.str(name), refList([shell])));
    },
  };
}

function signedVolume(faces: readonly (readonly Point3[])[]): number {
  let vol6 = 0;
  for (const f of faces) {
    if (f.length < 3) continue;
    const a = f[0]!;
    for (let i = 1; i + 1 < f.length; i++) {
      const b = f[i]!;
      const c = f[i + 1]!;
      vol6 += dot3(a, cross3(b, c));
    }
  }
  return vol6 / 6;
}

function loopArea2D(pts: readonly Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function emitFacetedSolid(out: StepPart21Writer, entity: SolidEntity, name: string): number | null {
  const localFaces = solidFaces({ x: 0, y: 0 }, 0, 0, entity.primitive);
  if (localFaces.length < 4) return null;
  const vol = signedVolume(localFaces);
  const flip = vol < 0;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const builder = createPolyShellBuilder(out, 1e-8);
  for (const lf of localFaces) {
    const oriented = flip ? [...lf].reverse() : lf;
    builder.addFace(oriented.map((p) => toWorldPoint(t, p)));
  }
  return builder.buildClosed(name);
}

function emitBox(out: StepPart21Writer, entity: SolidEntity, p: BoxParams, name: string): number | null {
  const { length, width, height } = p;
  if (!(length > 0) || !(width > 0) || !(Math.abs(height) > 0)) return null;
  const z0 = height < 0 ? height : 0;
  const z1 = height < 0 ? 0 : height;
  const hx = length / 2;
  const hy = width / 2;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const wp = (x: number, y: number, z: number) => toWorldPoint(t, { x, y, z });
  const c000 = wp(-hx, -hy, z0);
  const c100 = wp(hx, -hy, z0);
  const c110 = wp(hx, hy, z0);
  const c010 = wp(-hx, hy, z0);
  const c001 = wp(-hx, -hy, z1);
  const c101 = wp(hx, -hy, z1);
  const c111 = wp(hx, hy, z1);
  const c011 = wp(-hx, hy, z1);
  const b = createPolyShellBuilder(out);
  b.addFace([c000, c010, c110, c100]);
  b.addFace([c001, c101, c111, c011]);
  b.addFace([c000, c100, c101, c001]);
  b.addFace([c110, c010, c011, c111]);
  b.addFace([c010, c000, c001, c011]);
  b.addFace([c100, c110, c111, c101]);
  return b.buildClosed(name);
}

function emitWedge(out: StepPart21Writer, entity: SolidEntity, p: WedgeParams, name: string): number | null {
  const localFaces = solidFaces({ x: 0, y: 0 }, 0, 0, p);
  if (localFaces.length < 5) return null;
  const flip = signedVolume(localFaces) < 0;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const b = createPolyShellBuilder(out);
  for (const f of localFaces) {
    const seq = flip ? [...f].reverse() : f;
    b.addFace(seq.map((pt) => toWorldPoint(t, pt)));
  }
  return b.buildClosed(name);
}

function emitPyramid(out: StepPart21Writer, entity: SolidEntity, p: PyramidParams, name: string): number | null {
  if (p.sides < 3 || !(p.radius > 0) || !(Math.abs(p.height) > 0) || p.topRadius < 0) return null;
  const z0 = p.height < 0 ? p.height : 0;
  const z1 = p.height < 0 ? 0 : p.height;
  const r0 = p.height < 0 ? p.topRadius : p.radius;
  const r1 = p.height < 0 ? p.radius : p.topRadius;
  if (!(r0 > 0) && !(r1 > 0)) return null;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const ring = (r: number, z: number): Point3[] =>
    Array.from({ length: p.sides }, (_, i) => {
      const a = (i * Math.PI * 2) / p.sides;
      return toWorldPoint(t, { x: r * Math.cos(a), y: r * Math.sin(a), z });
    });

  const b = createPolyShellBuilder(out);
  if (r0 > 0 && r1 > 0) {
    const bot = ring(r0, z0);
    const top = ring(r1, z1);
    b.addFace([...bot].reverse());
    b.addFace(top);
    for (let i = 0; i < p.sides; i++) {
      const j = (i + 1) % p.sides;
      b.addFace([bot[i]!, bot[j]!, top[j]!, top[i]!]);
    }
  } else if (r0 > 0) {
    const bot = ring(r0, z0);
    const apex = toWorldPoint(t, { x: 0, y: 0, z: z1 });
    b.addFace([...bot].reverse());
    for (let i = 0; i < p.sides; i++) {
      const j = (i + 1) % p.sides;
      b.addFace([bot[i]!, bot[j]!, apex]);
    }
  } else {
    const top = ring(r1, z1);
    const apex = toWorldPoint(t, { x: 0, y: 0, z: z0 });
    b.addFace(top);
    for (let i = 0; i < p.sides; i++) {
      const j = (i + 1) % p.sides;
      b.addFace([apex, top[j]!, top[i]!]);
    }
  }
  return b.buildClosed(name);
}

function emitExtrusion(out: StepPart21Writer, entity: SolidEntity, p: ExtrusionParams, name: string): number | null {
  if (p.loop.length < 3 || !(Math.abs(p.height) > 0) || p.slide || (p.taper && Math.abs(p.taper) > 1e-12)) {
    return null;
  }
  const pts2 = [...p.loop];
  if (pts2.length > 1 && Math.hypot(pts2[0]!.x - pts2[pts2.length - 1]!.x, pts2[0]!.y - pts2[pts2.length - 1]!.y) < 1e-9) {
    pts2.pop();
  }
  if (pts2.length < 3) return null;
  const area = loopArea2D(pts2);
  if (Math.abs(area) < 1e-12) return null;
  const ccw = area > 0 ? pts2 : [...pts2].reverse();
  const z0 = p.height < 0 ? p.height : 0;
  const z1 = p.height < 0 ? 0 : p.height;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const bot = ccw.map((pt) => toWorldPoint(t, { x: pt.x, y: pt.y, z: z0 }));
  const top = ccw.map((pt) => toWorldPoint(t, { x: pt.x, y: pt.y, z: z1 }));
  const b = createPolyShellBuilder(out);
  b.addFace([...bot].reverse());
  b.addFace(top);
  for (let i = 0; i < bot.length; i++) {
    const j = (i + 1) % bot.length;
    b.addFace([bot[i]!, bot[j]!, top[j]!, top[i]!]);
  }
  return b.buildClosed(name);
}

function emitCylinder(out: StepPart21Writer, entity: SolidEntity, p: CylinderParams, name: string): number | null {
  const { radius, height } = p;
  if (!(radius > 0) || !(Math.abs(height) > 0)) return null;
  const z0 = height < 0 ? height : 0;
  const z1 = height < 0 ? 0 : height;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const wPos = (x: number, y: number, z: number) => toWorldPoint(t, { x, y, z });
  const wAxis = toWorldDir(t, { x: 0, y: 0, z: 1 });
  const wRefX = toWorldDir(t, { x: 1, y: 0, z: 0 });
  const wNegZ = toWorldDir(t, { x: 0, y: 0, z: -1 });

  const cBot = wPos(0, 0, z0);
  const cTop = wPos(0, 0, z1);
  const vpB0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, wPos(radius, 0, z0)))));
  const vpB1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, wPos(-radius, 0, z0)))));
  const vpT0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, wPos(radius, 0, z1)))));
  const vpT1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, wPos(-radius, 0, z1)))));

  const botPlace = axisPlacement(out, cBot, wAxis, wRefX);
  const topPlace = axisPlacement(out, cTop, wAxis, wRefX);
  const botCapPlace = axisPlacement(out, cBot, wNegZ, wRefX);
  const cylSurf = out.add(rec("CYLINDRICAL_SURFACE", "''", ref(botPlace), out.real(radius)));
  const botPlane = out.add(rec("PLANE", "''", ref(botCapPlace)));
  const topPlane = out.add(rec("PLANE", "''", ref(topPlace)));

  const botCirc = out.add(rec("CIRCLE", "''", ref(botPlace), out.real(radius)));
  const topCirc = out.add(rec("CIRCLE", "''", ref(topPlace), out.real(radius)));
  const seamLine0 = emitLineCurve(out, wPos(radius, 0, z0), wAxis);
  const seamLine1 = emitLineCurve(out, wPos(-radius, 0, z0), wAxis);

  const eBPos = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpB1), ref(botCirc), ".T."));
  const eBNeg = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpB0), ref(botCirc), ".T."));
  const eTPos = out.add(rec("EDGE_CURVE", "''", ref(vpT0), ref(vpT1), ref(topCirc), ".T."));
  const eTNeg = out.add(rec("EDGE_CURVE", "''", ref(vpT1), ref(vpT0), ref(topCirc), ".T."));
  const eV0 = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpT0), ref(seamLine0), ".T."));
  const eV1 = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpT1), ref(seamLine1), ".T."));

  const oe = (edgeId: number, forward: boolean) => emitOrientedEdge(out, edgeId, forward);
  const side1Fb = emitOuterBound(out, [oe(eBPos, true), oe(eV1, true), oe(eTPos, false), oe(eV0, false)]);
  const side2Fb = emitOuterBound(out, [oe(eBNeg, true), oe(eV0, true), oe(eTNeg, false), oe(eV1, false)]);
  const topFb = emitOuterBound(out, [oe(eTPos, true), oe(eTNeg, true)]);
  const botFb = emitOuterBound(out, [oe(eBNeg, false), oe(eBPos, false)]);

  const side1 = out.add(rec("ADVANCED_FACE", "''", refList([side1Fb]), ref(cylSurf), ".T."));
  const side2 = out.add(rec("ADVANCED_FACE", "''", refList([side2Fb]), ref(cylSurf), ".T."));
  const topCap = out.add(rec("ADVANCED_FACE", "''", refList([topFb]), ref(topPlane), ".T."));
  const botCap = out.add(rec("ADVANCED_FACE", "''", refList([botFb]), ref(botPlane), ".T."));

  const shell = out.add(rec("CLOSED_SHELL", "''", refList([side1, side2, topCap, botCap])));
  return out.add(rec("MANIFOLD_SOLID_BREP", out.str(name), ref(shell)));
}

function emitCone(out: StepPart21Writer, entity: SolidEntity, p: ConeParams, name: string): number | null {
  const { radius, topRadius, height } = p;
  if (radius < 0 || topRadius < 0 || !(Math.abs(height) > 0)) return null;
  const absH = Math.abs(height);
  const z0 = height < 0 ? height : 0;
  const z1 = height < 0 ? 0 : height;
  const rBot = height < 0 ? topRadius : radius;
  const rTop = height < 0 ? radius : topRadius;
  if (!(rBot > 0) && !(rTop > 0)) return null;
  if (Math.abs(rBot - rTop) < 1e-12) {
    return emitCylinder(out, entity, { kind: "cylinder", radius: rBot, height }, name);
  }

  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const wPos = (x: number, y: number, z: number) => toWorldPoint(t, { x, y, z });
  const wPosZ = toWorldDir(t, { x: 0, y: 0, z: 1 });
  const wNegZ = toWorldDir(t, { x: 0, y: 0, z: -1 });
  const wRefX = toWorldDir(t, { x: 1, y: 0, z: 0 });

  const flaresUp = rTop > rBot;
  const surfOrigin = flaresUp ? wPos(0, 0, z0) : wPos(0, 0, z1);
  const surfAxis = flaresUp ? wPosZ : wNegZ;
  const surfR = flaresUp ? rBot : rTop;
  const semiAngle = Math.atan2(Math.abs(rTop - rBot), absH);
  const coneSurf = out.add(
    rec("CONICAL_SURFACE", "''", ref(axisPlacement(out, surfOrigin, surfAxis, wRefX)), out.real(surfR), out.real(semiAngle)),
  );

  const oe = (edgeId: number, forward: boolean) => emitOrientedEdge(out, edgeId, forward);
  const faceIds: number[] = [];

  if (rBot > 0 && rTop > 0) {
    const cBot = wPos(0, 0, z0);
    const cTop = wPos(0, 0, z1);
    const botPlace = axisPlacement(out, cBot, wPosZ, wRefX);
    const topPlace = axisPlacement(out, cTop, wPosZ, wRefX);
    const botPlane = out.add(rec("PLANE", "''", ref(axisPlacement(out, cBot, wNegZ, wRefX))));
    const topPlane = out.add(rec("PLANE", "''", ref(topPlace)));

    const pB0 = wPos(rBot, 0, z0);
    const pB1 = wPos(-rBot, 0, z0);
    const pT0 = wPos(rTop, 0, z1);
    const pT1 = wPos(-rTop, 0, z1);
    const vpB0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pB0))));
    const vpB1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pB1))));
    const vpT0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pT0))));
    const vpT1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pT1))));

    const d0 = normalize3(sub3(pT0, pB0));
    const d1 = normalize3(sub3(pT1, pB1));
    if (!d0 || !d1) return null;

    const botCirc = out.add(rec("CIRCLE", "''", ref(botPlace), out.real(rBot)));
    const topCirc = out.add(rec("CIRCLE", "''", ref(topPlace), out.real(rTop)));
    const l0 = emitLineCurve(out, pB0, d0);
    const l1 = emitLineCurve(out, pB1, d1);

    const eBPos = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpB1), ref(botCirc), ".T."));
    const eBNeg = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpB0), ref(botCirc), ".T."));
    const eTPos = out.add(rec("EDGE_CURVE", "''", ref(vpT0), ref(vpT1), ref(topCirc), ".T."));
    const eTNeg = out.add(rec("EDGE_CURVE", "''", ref(vpT1), ref(vpT0), ref(topCirc), ".T."));
    const eS0 = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpT0), ref(l0), ".T."));
    const eS1 = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpT1), ref(l1), ".T."));

    faceIds.push(
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBPos, true), oe(eS1, true), oe(eTPos, false), oe(eS0, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBNeg, true), oe(eS0, true), oe(eTNeg, false), oe(eS1, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eTPos, true), oe(eTNeg, true)])]), ref(topPlane), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBNeg, false), oe(eBPos, false)])]), ref(botPlane), ".T.")),
    );
  } else if (rBot > 0) {
    const cBot = wPos(0, 0, z0);
    const apex = wPos(0, 0, z1);
    const botPlace = axisPlacement(out, cBot, wPosZ, wRefX);
    const botPlane = out.add(rec("PLANE", "''", ref(axisPlacement(out, cBot, wNegZ, wRefX))));
    const pB0 = wPos(rBot, 0, z0);
    const pB1 = wPos(-rBot, 0, z0);
    const vpB0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pB0))));
    const vpB1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pB1))));
    const vpApex = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, apex))));
    const d0 = normalize3(sub3(apex, pB0));
    const d1 = normalize3(sub3(apex, pB1));
    if (!d0 || !d1) return null;

    const botCirc = out.add(rec("CIRCLE", "''", ref(botPlace), out.real(rBot)));
    const l0 = emitLineCurve(out, pB0, d0);
    const l1 = emitLineCurve(out, pB1, d1);

    const eBPos = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpB1), ref(botCirc), ".T."));
    const eBNeg = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpB0), ref(botCirc), ".T."));
    const eS0 = out.add(rec("EDGE_CURVE", "''", ref(vpB0), ref(vpApex), ref(l0), ".T."));
    const eS1 = out.add(rec("EDGE_CURVE", "''", ref(vpB1), ref(vpApex), ref(l1), ".T."));

    faceIds.push(
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBPos, true), oe(eS1, true), oe(eS0, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBNeg, true), oe(eS0, true), oe(eS1, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eBNeg, false), oe(eBPos, false)])]), ref(botPlane), ".T.")),
    );
  } else {
    const cTop = wPos(0, 0, z1);
    const apex = wPos(0, 0, z0);
    const topPlace = axisPlacement(out, cTop, wPosZ, wRefX);
    const topPlane = out.add(rec("PLANE", "''", ref(topPlace)));
    const pT0 = wPos(rTop, 0, z1);
    const pT1 = wPos(-rTop, 0, z1);
    const vpT0 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pT0))));
    const vpT1 = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pT1))));
    const vpApex = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, apex))));
    const d0 = normalize3(sub3(pT0, apex));
    const d1 = normalize3(sub3(pT1, apex));
    if (!d0 || !d1) return null;

    const topCirc = out.add(rec("CIRCLE", "''", ref(topPlace), out.real(rTop)));
    const l0 = emitLineCurve(out, apex, d0);
    const l1 = emitLineCurve(out, apex, d1);

    const eTPos = out.add(rec("EDGE_CURVE", "''", ref(vpT0), ref(vpT1), ref(topCirc), ".T."));
    const eTNeg = out.add(rec("EDGE_CURVE", "''", ref(vpT1), ref(vpT0), ref(topCirc), ".T."));
    const eS0 = out.add(rec("EDGE_CURVE", "''", ref(vpApex), ref(vpT0), ref(l0), ".T."));
    const eS1 = out.add(rec("EDGE_CURVE", "''", ref(vpApex), ref(vpT1), ref(l1), ".T."));

    faceIds.push(
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eS1, true), oe(eTPos, false), oe(eS0, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eS0, true), oe(eTNeg, false), oe(eS1, false)])]), ref(coneSurf), ".T.")),
      out.add(rec("ADVANCED_FACE", "''", refList([emitOuterBound(out, [oe(eTPos, true), oe(eTNeg, true)])]), ref(topPlane), ".T.")),
    );
  }

  const shell = out.add(rec("CLOSED_SHELL", "''", refList(faceIds)));
  return out.add(rec("MANIFOLD_SOLID_BREP", out.str(name), ref(shell)));
}

function emitSphere(out: StepPart21Writer, entity: SolidEntity, p: SphereParams, name: string): number | null {
  if (!(p.radius > 0)) return null;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const center = toWorldPoint(t, { x: 0, y: 0, z: 0 });
  const axis = toWorldDir(t, { x: 0, y: 0, z: 1 });
  const refX = toWorldDir(t, { x: 1, y: 0, z: 0 });
  const surf = out.add(rec("SPHERICAL_SURFACE", "''", ref(axisPlacement(out, center, axis, refX)), out.real(p.radius)));
  const pole = toWorldPoint(t, { x: 0, y: 0, z: p.radius });
  const vp = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, pole))));
  const vloop = out.add(rec("VERTEX_LOOP", "''", ref(vp)));
  const fb = out.add(rec("FACE_BOUND", "''", ref(vloop), ".T."));
  const af = out.add(rec("ADVANCED_FACE", "''", refList([fb]), ref(surf), ".T."));
  const shell = out.add(rec("CLOSED_SHELL", "''", refList([af])));
  return out.add(rec("MANIFOLD_SOLID_BREP", out.str(name), ref(shell)));
}

function emitTorus(out: StepPart21Writer, entity: SolidEntity, p: TorusParams, name: string): number | null {
  if (!(p.tubeRadius > 0) || !(p.radius > p.tubeRadius)) return null;
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const center = toWorldPoint(t, { x: 0, y: 0, z: 0 });
  const axis = toWorldDir(t, { x: 0, y: 0, z: 1 });
  const refX = toWorldDir(t, { x: 1, y: 0, z: 0 });
  const surf = out.add(
    rec("TOROIDAL_SURFACE", "''", ref(axisPlacement(out, center, axis, refX)), out.real(p.radius), out.real(p.tubeRadius)),
  );
  const seamPt = toWorldPoint(t, { x: p.radius + p.tubeRadius, y: 0, z: 0 });
  const vp = out.add(rec("VERTEX_POINT", "''", ref(pt3(out, seamPt))));
  const vloop = out.add(rec("VERTEX_LOOP", "''", ref(vp)));
  const fb = out.add(rec("FACE_BOUND", "''", ref(vloop), ".T."));
  const af = out.add(rec("ADVANCED_FACE", "''", refList([fb]), ref(surf), ".T."));
  const shell = out.add(rec("CLOSED_SHELL", "''", refList([af])));
  return out.add(rec("MANIFOLD_SOLID_BREP", out.str(name), ref(shell)));
}

export function emitSolidBrep(out: StepPart21Writer, entity: SolidEntity): BrepEmitResult | null {
  const p: SolidPrimitive = entity.primitive;
  const name = p.kind;
  let id: number | null = null;
  let loss: BrepLossReason | undefined;

  switch (p.kind) {
    case "box":
      id = emitBox(out, entity, p, name);
      break;
    case "cylinder":
      id = emitCylinder(out, entity, p, name);
      break;
    case "cone":
      id = emitCone(out, entity, p, name);
      break;
    case "sphere":
      id = emitSphere(out, entity, p, name);
      break;
    case "torus":
      id = emitTorus(out, entity, p, name);
      break;
    case "wedge":
      id = emitWedge(out, entity, p, name);
      break;
    case "pyramid":
      id = emitPyramid(out, entity, p, name);
      break;
    case "extrusion":
      id = emitExtrusion(out, entity, p, name);
      if (id === null) {
        id = emitFacetedSolid(out, entity, name);
        if (id !== null) loss = "solidFaceted";
      }
      break;
    default:
      id = emitFacetedSolid(out, entity, name);
      if (id !== null) loss = "solidFaceted";
      break;
  }
  return id === null ? null : loss ? { ids: [id], loss } : { ids: [id] };
}

function extractNurbsPayload(raw: unknown): NurbsSurfacePayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const candidate =
    obj.kind === "nurbs" && obj.surface && typeof obj.surface === "object"
      ? (obj.surface as Record<string, unknown>)
      : obj;
  if (
    typeof candidate.degreeU !== "number" ||
    typeof candidate.degreeV !== "number" ||
    !Array.isArray(candidate.knotsU) ||
    !Array.isArray(candidate.knotsV) ||
    !Array.isArray(candidate.controls)
  ) {
    return null;
  }
  const controls = candidate.controls as readonly (readonly Point3[])[];
  if (controls.length < candidate.degreeU + 1 || !controls[0] || controls[0].length < candidate.degreeV + 1) {
    return null;
  }
  return {
    degreeU: candidate.degreeU,
    degreeV: candidate.degreeV,
    knotsU: candidate.knotsU as readonly number[],
    knotsV: candidate.knotsV as readonly number[],
    controls,
    weights: Array.isArray(candidate.weights)
      ? (candidate.weights as readonly (readonly number[])[])
      : undefined,
  };
}

function emitNurbsCurve3D(
  out: StepPart21Writer,
  degree: number,
  controls: readonly Point3[],
  knots: readonly number[],
  weights: readonly number[] | undefined,
): number {
  const cList = refList(controls.map((p) => pt3(out, p)));
  const { values, multiplicities } = out.compressKnots(knots);
  const kTuple = tuple(values.map((v) => out.real(v)));
  const mTuple = tuple(multiplicities);
  const rational = weights?.some((w) => w !== 1) ?? false;
  if (!rational) {
    return out.add(
      rec("B_SPLINE_CURVE_WITH_KNOTS", "''", degree, cList, ".UNSPECIFIED.", ".F.", ".U.", mTuple, kTuple, ".UNSPECIFIED."),
    );
  }
  const wTuple = tuple(weights!.map((w) => out.real(w)));
  return out.add(
    complex([
      "BOUNDED_CURVE()",
      rec("B_SPLINE_CURVE", degree, cList, ".UNSPECIFIED.", ".F.", ".U."),
      rec("B_SPLINE_CURVE_WITH_KNOTS", mTuple, kTuple, ".UNSPECIFIED."),
      "CURVE()",
      "GEOMETRIC_REPRESENTATION_ITEM()",
      rec("RATIONAL_B_SPLINE_CURVE", wTuple),
      rec("REPRESENTATION_ITEM", "''"),
    ]),
  );
}

function emitNurbsSurfaceStep(out: StepPart21Writer, n: NurbsSurfacePayload, t: FrameTransform): number {
  const worldRows = n.controls.map((row) => row.map((p) => toWorldPoint(t, p)));
  const rowRefs = tuple(worldRows.map((row) => refList(row.map((p) => pt3(out, p)))));
  const uComp = out.compressKnots(n.knotsU);
  const vComp = out.compressKnots(n.knotsV);
  const uMult = tuple(uComp.multiplicities);
  const vMult = tuple(vComp.multiplicities);
  const uKnots = tuple(uComp.values.map((v) => out.real(v)));
  const vKnots = tuple(vComp.values.map((v) => out.real(v)));
  const rational = n.weights?.some((row) => row.some((w) => w !== 1)) ?? false;

  if (!rational) {
    return out.add(
      rec(
        "B_SPLINE_SURFACE_WITH_KNOTS",
        "''",
        n.degreeU,
        n.degreeV,
        rowRefs,
        ".UNSPECIFIED.",
        ".F.",
        ".F.",
        ".F.",
        uMult,
        vMult,
        uKnots,
        vKnots,
        ".UNSPECIFIED.",
      ),
    );
  }
  const wRows = tuple(n.weights!.map((row) => tuple(row.map((w) => out.real(w)))));
  return out.add(
    complex([
      "BOUNDED_SURFACE()",
      rec("B_SPLINE_SURFACE", n.degreeU, n.degreeV, rowRefs, ".UNSPECIFIED.", ".F.", ".F.", ".F."),
      rec("B_SPLINE_SURFACE_WITH_KNOTS", uMult, vMult, uKnots, vKnots, ".UNSPECIFIED."),
      "GEOMETRIC_REPRESENTATION_ITEM()",
      rec("RATIONAL_B_SPLINE_SURFACE", wRows),
      rec("REPRESENTATION_ITEM", "''"),
      "SURFACE()",
    ]),
  );
}

function ringMatchesNaturalPatchCorners(ring: readonly Point3[], c00: Point3, c10: Point3, c11: Point3, c01: Point3): boolean {
  if (ring.length < 4 || ring.length > 5) return false;
  const pts = ring.length === 5 && dist3(ring[0]!, ring[4]!) < 1e-6 ? ring.slice(0, 4) : ring;
  if (pts.length !== 4) return false;
  const corners = [c00, c10, c11, c01];
  return corners.every((c) => pts.some((p) => dist3(p, c) <= 1e-4));
}

function buildPolylineEdgeLoop(out: StepPart21Writer, ring: readonly Point3[]): number | null {
  const cleaned: Point3[] = [];
  for (const p of ring) {
    if (cleaned.length === 0 || dist3(cleaned[cleaned.length - 1]!, p) > 1e-9) cleaned.push(p);
  }
  if (cleaned.length > 1 && dist3(cleaned[0]!, cleaned[cleaned.length - 1]!) <= 1e-9) cleaned.pop();
  if (cleaned.length < 3) return null;

  const vIds = cleaned.map((p) => out.add(rec("VERTEX_POINT", "''", ref(pt3(out, p)))));
  const oeIds: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const a = cleaned[i]!;
    const b = cleaned[(i + 1) % cleaned.length]!;
    const d = normalize3(sub3(b, a));
    if (!d) return null;
    const lineId = emitLineCurve(out, a, d);
    const ecId = out.add(rec("EDGE_CURVE", "''", ref(vIds[i]!), ref(vIds[(i + 1) % vIds.length]!), ref(lineId), ".T."));
    oeIds.push(emitOrientedEdge(out, ecId, true));
  }
  return out.add(rec("EDGE_LOOP", "''", refList(oeIds)));
}

function emitUntrimmedNurbsBoundaryLoop(
  out: StepPart21Writer,
  n: NurbsSurfacePayload,
  t: FrameTransform,
): number | null {
  const rows = n.controls.map((row) => row.map((p) => toWorldPoint(t, p)));
  const nu = rows.length;
  const nv = rows[0]!.length;

  const boundaries: {
    readonly degree: number;
    readonly controls: Point3[];
    readonly knots: readonly number[];
    readonly weights?: number[];
    readonly reverseKnots: boolean;
  }[] = [
    {
      degree: n.degreeU,
      controls: rows.map((row) => row[0]!),
      knots: n.knotsU,
      weights: n.weights?.map((row) => row[0]!),
      reverseKnots: false,
    },
    {
      degree: n.degreeV,
      controls: [...rows[nu - 1]!],
      knots: n.knotsV,
      weights: n.weights ? [...n.weights[nu - 1]!] : undefined,
      reverseKnots: false,
    },
    {
      degree: n.degreeU,
      controls: rows.map((row) => row[nv - 1]!).reverse(),
      knots: n.knotsU,
      weights: n.weights?.map((row) => row[nv - 1]!).reverse(),
      reverseKnots: true,
    },
    {
      degree: n.degreeV,
      controls: [...rows[0]!].reverse(),
      knots: n.knotsV,
      weights: n.weights ? [...n.weights[0]!].reverse() : undefined,
      reverseKnots: true,
    },
  ];

  const active = boundaries.filter((b) => {
    const first = b.controls[0]!;
    return b.controls.some((p) => dist3(p, first) > 1e-8);
  });
  if (active.length === 0) return null;

  const startVpIds: number[] = [];
  const segments: { curveId: number; sIdx: number; eIdx: number }[] = [];
  for (let i = 0; i < active.length; i++) {
    const b = active[i]!;
    const startPt = b.controls[0]!;
    let sIdx = -1;
    if (i > 0) {
      const prevEnd = active[i - 1]!.controls[active[i - 1]!.controls.length - 1]!;
      if (dist3(prevEnd, startPt) <= 1e-6) {
        sIdx = segments[i - 1]!.eIdx;
      }
    }
    if (sIdx < 0) {
      sIdx = startVpIds.length;
      startVpIds.push(out.add(rec("VERTEX_POINT", "''", ref(pt3(out, startPt)))));
    }
    segments.push({ curveId: -1, sIdx, eIdx: -1 });
  }
  for (let i = 0; i < active.length; i++) {
    const seg = active[i]!;
    const nextIdx = (i + 1) % active.length;
    const endPt = seg.controls[seg.controls.length - 1]!;
    const nextStart = active[nextIdx]!.controls[0]!;
    if (dist3(endPt, nextStart) <= 1e-6) {
      segments[i]!.eIdx = segments[nextIdx]!.sIdx;
    } else {
      const eIdx = startVpIds.length;
      startVpIds.push(out.add(rec("VERTEX_POINT", "''", ref(pt3(out, endPt)))));
      segments[i]!.eIdx = eIdx;
    }
    let curveKnots = seg.knots;
    if (seg.reverseKnots) {
      const reversed = seg.knots.map((k) => -k).reverse();
      const minK = reversed[0]!;
      curveKnots = reversed.map((k) => k - minK);
    }
    segments[i]!.curveId = emitNurbsCurve3D(out, seg.degree, seg.controls, curveKnots, seg.weights);
  }

  const oeIds = segments.map((s) => {
    const ec = out.add(rec("EDGE_CURVE", "''", ref(startVpIds[s.sIdx]!), ref(startVpIds[s.eIdx]!), ref(s.curveId), ".T."));
    return emitOrientedEdge(out, ec, true);
  });
  return out.add(rec("EDGE_LOOP", "''", refList(oeIds)));
}

function emitNurbsFace(out: StepPart21Writer, face: SurfaceFace, t: FrameTransform, entity: SurfaceEntity): number | null {
  const payload = extractNurbsPayload(face.surface);
  if (!payload) return null;

  const rows = payload.controls;
  const c00 = rows[0]![0]!;
  const c10 = rows[rows.length - 1]![0]!;
  const c11 = rows[rows.length - 1]![rows[0]!.length - 1]!;
  const c01 = rows[0]![rows[0]!.length - 1]!;

  const useNaturalPatchBoundary =
    face.rings.length === 0 ||
    (face.rings.length === 1 && ringMatchesNaturalPatchCorners(face.rings[0]!, c00, c10, c11, c01));

  const boundIds: number[] = [];
  if (useNaturalPatchBoundary) {
    const loopId = emitUntrimmedNurbsBoundaryLoop(out, payload, t);
    if (loopId === null) return null;
    boundIds.push(out.add(rec("FACE_OUTER_BOUND", "''", ref(loopId), ".T.")));
  } else {
    const worldRings = surfaceWorldLoops(entity, face.rings);
    for (let i = 0; i < worldRings.length; i++) {
      const loopId = buildPolylineEdgeLoop(out, worldRings[i]!);
      if (loopId === null) continue;
      boundIds.push(out.add(rec(i === 0 ? "FACE_OUTER_BOUND" : "FACE_BOUND", "''", ref(loopId), ".T.")));
    }
    if (boundIds.length === 0) return null;
  }

  const surfId = emitNurbsSurfaceStep(out, payload, t);
  return out.add(rec("ADVANCED_FACE", "''", refList(boundIds), ref(surfId), ".T."));
}

export function emitSurfaceBrep(out: StepPart21Writer, entity: SurfaceEntity): BrepEmitResult | null {
  const t = makeTransform(entity.at, entity.elevation, entity.rotation, entity.tilt);
  const exactFaceIds: number[] = [];
  const facetBuilder = createPolyShellBuilder(out, 1e-8);
  let facetCount = 0;

  for (const face of entity.faces) {
    const exactId = emitNurbsFace(out, face, t, entity);
    if (exactId !== null) {
      exactFaceIds.push(exactId);
      continue;
    }
    const localTris = meshFaces(face.mesh, { x: 0, y: 0 }, 0, 0);
    const worldTris = surfaceWorldLoops(entity, localTris);
    for (const tri of worldTris) {
      facetBuilder.addFace(tri);
      facetCount++;
    }
  }

  const ids: number[] = [];
  if (exactFaceIds.length > 0) {
    const open = out.add(rec("OPEN_SHELL", "''", refList(exactFaceIds)));
    ids.push(out.add(rec("SHELL_BASED_SURFACE_MODEL", out.str(entity.name || "surface"), refList([open]))));
  }
  let loss: BrepLossReason | undefined;
  if (facetCount > 0) {
    const facetModel = facetBuilder.buildOpen(entity.name || "surface");
    if (facetModel !== null) {
      ids.push(facetModel);
      loss = "surfaceFaceted";
    }
  }
  if (ids.length === 0) return null;
  return loss ? { ids, loss } : { ids };
}
