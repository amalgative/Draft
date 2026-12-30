import { pt, type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type LineEntity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import { profileBase } from "../scene/profile";
import { toLocal } from "../scene/solid";
import { DETACHED_PROFILE } from "../geometry/transform";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

interface StructMaterialProps {
  readonly eMpa: number;
  readonly fyMpa: number;
  readonly densityKgM3: number;
}

export const STRUCT_MATERIALS: Readonly<Record<string, StructMaterialProps>> = {
  steel: { eMpa: 200_000, fyMpa: 250, densityKgM3: 7850 },
  timber: { eMpa: 11_000, fyMpa: 24, densityKgM3: 520 },
  clt: { eMpa: 12_000, fyMpa: 22, densityKgM3: 500 },
  concrete: { eMpa: 30_000, fyMpa: 30, densityKgM3: 2400 },
  aluminum: { eMpa: 69_000, fyMpa: 160, densityKgM3: 2700 },
};

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface MemberSeg {
  readonly entity: Entity;
  readonly a: Vec3;
  readonly b: Vec3;
}

function extractMemberSegments(entities: readonly Entity[]): MemberSeg[] {
  const out: MemberSeg[] = [];
  for (const e of entities) {
    const z = e.elevation ?? 0;
    if (e.type === "line") {
      if (Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) > 1e-3) {
        out.push({ entity: e, a: { x: e.a.x, y: e.a.y, z }, b: { x: e.b.x, y: e.b.y, z } });
      }
    } else if (e.type === "polyline" && e.vertices.length >= 2) {
      const n = e.closed ? e.vertices.length : e.vertices.length - 1;
      for (let i = 0; i < n; i++) {
        const va = e.vertices[i]!;
        const vb = e.vertices[(i + 1) % e.vertices.length]!;
        if (Math.hypot(vb.x - va.x, vb.y - va.y) > 1e-3) {
          out.push({ entity: e, a: { x: va.x, y: va.y, z }, b: { x: vb.x, y: vb.y, z } });
        }
      }
    }
  }
  return out;
}

/** Solve `A * x = b` via Gaussian elimination with partial pivoting. */
function solveLinearSystem(A: Float64Array, b: Float64Array, n: number): Float64Array {
  const M = new Float64Array(A);
  const rhs = new Float64Array(b);
  for (let k = 0; k < n; k++) {
    let pivotRow = k;
    let pivotVal = Math.abs(M[k * n + k]!);
    for (let r = k + 1; r < n; r++) {
      const v = Math.abs(M[r * n + k]!);
      if (v > pivotVal) {
        pivotVal = v;
        pivotRow = r;
      }
    }
    if (pivotVal < 1e-12) continue;
    if (pivotRow !== k) {
      for (let c = k; c < n; c++) {
        const tmp = M[k * n + c]!;
        M[k * n + c] = M[pivotRow * n + c]!;
        M[pivotRow * n + c] = tmp;
      }
      const tr = rhs[k]!;
      rhs[k] = rhs[pivotRow]!;
      rhs[pivotRow] = tr;
    }
    const diag = M[k * n + k]!;
    for (let r = k + 1; r < n; r++) {
      const factor = M[r * n + k]! / diag;
      if (Math.abs(factor) < 1e-15) continue;
      M[r * n + k] = 0;
      for (let c = k + 1; c < n; c++) {
        M[r * n + c] = M[r * n + c]! - factor * M[k * n + c]!;
      }
      rhs[r] = rhs[r]! - factor * rhs[k]!;
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = rhs[r]!;
    for (let c = r + 1; c < n; c++) sum -= M[r * n + c]! * x[c]!;
    const diag = M[r * n + r]!;
    x[r] = Math.abs(diag) > 1e-12 ? sum / diag : 0;
  }
  return x;
}

/** Map utilization ratio `0..1+` into green (<0.5) -> amber (0.75) -> red (>=1.0). */
export function utilizationRgb(ratio: number): { readonly kind: "rgb"; readonly r: number; readonly g: number; readonly b: number } {
  const c = Math.max(0, Math.min(1.2, ratio));
  if (c <= 0.65) {
    const f = c / 0.65;
    return {
      kind: "rgb",
      r: Math.round(34 + (245 - 34) * f),
      g: Math.round(197 + (158 - 197) * f),
      b: Math.round(94 + (11 - 94) * f),
    };
  }
  const f = Math.min(1, (c - 0.65) / 0.35);
  return {
    kind: "rgb",
    r: Math.round(245 + (239 - 245) * f),
    g: Math.round(158 + (68 - 158) * f),
    b: Math.round(11 + (68 - 11) * f),
  };
}

function stripPolygon(a: Point, b: Point, halfW: number): Point[] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return null;
  const nx = (-dy / len) * halfW;
  const ny = (dx / len) * halfW;
  return [
    pt(a.x + nx, a.y + ny),
    pt(b.x + nx, b.y + ny),
    pt(b.x - nx, b.y - ny),
    pt(a.x - nx, a.y - ny),
  ];
}

/**
 * 3D Structural Frame Analysis & Load-Path Utilization nodes (Wave v6):
 * `supportPoint`, `pointLoad`, `frameAnalyze`, `beamUtilization`.
 */
export const STRUCT_ANALYSIS_NODE_TYPES: readonly NodeType[] = [
  {
    type: "supportPoint",
    inputs: [point("point")],
    outputs: [point("support")],
    params: { fixity: "pinned" },
    run: ({ inputs }) => {
      const pts = (inputs.point?.items ?? []) as Point[];
      return {
        outputs: { support: value("point", pts.map((p) => pt(p.x, p.y))) },
        truncated: false,
      };
    },
  },
  {
    type: "pointLoad",
    inputs: [point("point")],
    outputs: [point("at"), num("loadKn")],
    params: { fzKn: -50, fxKn: 0, fyKn: 0 },
    run: ({ inputs, params }) => {
      const pts = (inputs.point?.items ?? []) as Point[];
      if (pts.length === 0) {
        return {
          outputs: { at: value("point", []), loadKn: value("number", []) },
          truncated: false,
        };
      }
      const fz = Number(params.fzKn ?? -50);
      const fx = Number(params.fxKn ?? 0);
      const fy = Number(params.fyKn ?? 0);
      const mag = Math.hypot(fx, fy, fz) * (fz < 0 ? -1 : 1);
      return {
        outputs: {
          at: value("point", pts.map((p) => pt(p.x, p.y))),
          loadKn: value("number", pts.map(() => Math.round(mag * 100) / 100)),
        },
        truncated: false,
      };
    },
  },
  {
    type: "frameAnalyze",
    inputs: [curve("members"), point("supports"), point("loadAt"), num("loadKn")],
    outputs: [
      num("deflectionMm"),
      num("utilizationPct"),
      num("maxDeflectionMm"),
      num("maxUtilizationPct"),
    ],
    params: { material: "steel", depthMm: 300, widthMm: 150, uniformLoadKnM: 12 },
    run: ({ inputs, params }) => {
      const entities = (inputs.members?.items ?? []) as Entity[];
      const segs = extractMemberSegments(entities);
      if (segs.length === 0) {
        return {
          outputs: {
            deflectionMm: value("number", []),
            utilizationPct: value("number", []),
            maxDeflectionMm: value("number", []),
            maxUtilizationPct: value("number", []),
          },
          truncated: false,
        };
      }

      const matKey = String(params.material ?? "steel").toLowerCase();
      const mat = STRUCT_MATERIALS[matKey] ?? STRUCT_MATERIALS.steel!;
      const depth = Math.max(40, Number(params.depthMm ?? 300));
      const width = Math.max(20, Number(params.widthMm ?? 150));
      const uniformKnM = Math.max(0, Number(params.uniformLoadKnM ?? 12));

      // Section properties (rectangular or hollow-equivalent box/I approximation).
      const areaMm2 = width * depth;
      const inertiaMm4 = (width * Math.pow(depth, 3)) / 12;
      const sectionModMm3 = (width * Math.pow(depth, 2)) / 6;

      // Merge endpoints into unique joints within 25 mm tolerance.
      const joints: Vec3[] = [];
      const findOrAddJoint = (p: Vec3): number => {
        for (let i = 0; i < joints.length; i++) {
          const j = joints[i]!;
          if (Math.hypot(j.x - p.x, j.y - p.y, j.z - p.z) <= 25) return i;
        }
        joints.push(p);
        return joints.length - 1;
      };

      const memberJoints = segs.map((s) => ({
        i: findOrAddJoint(s.a),
        j: findOrAddJoint(s.b),
        len: Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z),
      }));

      // Determine whether elevation axis is Z (3D) or Y (planar 2D elevation).
      const zValues = joints.map((j) => j.z);
      const zSpan = Math.max(...zValues) - Math.min(...zValues);
      const useZGravity = zSpan > 1;
      const yValues = joints.map((j) => j.y);
      const ySpan = Math.max(...yValues) - Math.min(...yValues);
      const gravAxis = useZGravity ? 2 : ySpan > 1 ? 1 : 2;

      // Mark supported joints.
      const supportPts = (inputs.supports?.items ?? []) as Point[];
      const supported = new Set<number>();
      for (const sp of supportPts) {
        for (let ji = 0; ji < joints.length; ji++) {
          const j = joints[ji]!;
          if (Math.hypot(j.x - sp.x, j.y - sp.y) <= 50) supported.add(ji);
        }
      }
      if (supported.size === 0) {
        // Default boundary conditions: lowest elevation joints, or outermost X joints if all coplanar.
        if (useZGravity) {
          const minZ = Math.min(...zValues);
          joints.forEach((j, idx) => {
            if (Math.abs(j.z - minZ) <= 50) supported.add(idx);
          });
        } else {
          const minY = Math.min(...yValues);
          const atMinY = joints
            .map((j, idx) => ({ j, idx }))
            .filter(({ j }) => Math.abs(j.y - minY) <= 50);
          if (atMinY.length >= 2 && ySpan > 50) {
            for (const item of atMinY) supported.add(item.idx);
          } else {
            // Horizontal plan beam/frame: support extreme X ends.
            const xs = joints.map((j) => j.x);
            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            joints.forEach((j, idx) => {
              if (Math.abs(j.x - minX) <= 50 || Math.abs(j.x - maxX) <= 50) supported.add(idx);
            });
          }
        }
      }

      const nJoints = joints.length;
      const dof = nJoints * 3;
      const K = new Float64Array(dof * dof);
      const F = new Float64Array(dof);

      // Assemble 3-DOF translational stiffness (axial + transverse bending shear).
      const addK = (r: number, c: number, val: number) => {
        K[r * dof + c] = K[r * dof + c]! + val;
      };

      const selfWeightNPerMm = (areaMm2 * 1e-6 * mat.densityKgM3 * 9.81) / 1000;
      const totalWPerMm = uniformKnM + selfWeightNPerMm; // N/mm (since 1 kN/m === 1 N/mm)

      for (const m of memberJoints) {
        const a = joints[m.i]!;
        const b = joints[m.j]!;
        const L = Math.max(10, m.len);
        const cx = (b.x - a.x) / L;
        const cy = (b.y - a.y) / L;
        const cz = (b.z - a.z) / L;
        const dir = [cx, cy, cz];

        const kAxial = (mat.eMpa * areaMm2) / L; // N/mm
        const kTrans = (12 * mat.eMpa * inertiaMm4) / Math.pow(L, 3); // N/mm

        for (let p = 0; p < 3; p++) {
          for (let q = 0; q < 3; q++) {
            const delta = p === q ? 1 : 0;
            const kpq = kAxial * dir[p]! * dir[q]! + kTrans * (delta - dir[p]! * dir[q]!);
            const ip = m.i * 3 + p;
            const iq = m.i * 3 + q;
            const jp = m.j * 3 + p;
            const jq = m.j * 3 + q;
            addK(ip, iq, kpq);
            addK(jp, jq, kpq);
            addK(ip, jq, -kpq);
            addK(jp, iq, -kpq);
          }
        }

        // Tributary gravity load on both ends.
        const halfLoadN = 0.5 * totalWPerMm * L;
        F[m.i * 3 + gravAxis] = F[m.i * 3 + gravAxis]! - halfLoadN;
        F[m.j * 3 + gravAxis] = F[m.j * 3 + gravAxis]! - halfLoadN;
      }

      // Apply external point loads (in kN -> N).
      const loadPts = (inputs.loadAt?.items ?? []) as Point[];
      const loadVals = (inputs.loadKn?.items ?? []) as number[];
      for (let li = 0; li < loadPts.length; li++) {
        const lp = loadPts[li]!;
        const kn = Number(loadVals[li] ?? loadVals[0] ?? -50);
        const fN = kn * 1000;
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let ji = 0; ji < joints.length; ji++) {
          const d = Math.hypot(joints[ji]!.x - lp.x, joints[ji]!.y - lp.y);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = ji;
          }
        }
        if (bestIdx >= 0) {
          F[bestIdx * 3 + gravAxis] = F[bestIdx * 3 + gravAxis]! + fN;
        }
      }

      // Small regularization for numerical stability on unbraced 2D/3D frames.
      let maxDiag = 1;
      for (let d = 0; d < dof; d++) {
        const v = Math.abs(K[d * dof + d]!);
        if (v > maxDiag) maxDiag = v;
      }
      const reg = maxDiag * 1e-7;
      for (let d = 0; d < dof; d++) K[d * dof + d] = K[d * dof + d]! + reg;

      // Enforce support boundary conditions (zero displacement at supported joints).
      for (const ji of supported) {
        for (let axis = 0; axis < 3; axis++) {
          const idx = ji * 3 + axis;
          for (let c = 0; c < dof; c++) {
            K[idx * dof + c] = 0;
            K[c * dof + idx] = 0;
          }
          K[idx * dof + idx] = 1;
          F[idx] = 0;
        }
      }

      const U = solveLinearSystem(K, F, dof);

      const deflections: number[] = [];
      const utilizations: number[] = [];
      let maxDefl = 0;
      let maxUtil = 0;

      for (const m of memberJoints) {
        const a = joints[m.i]!;
        const b = joints[m.j]!;
        const L = Math.max(10, m.len);
        const cx = (b.x - a.x) / L;
        const cy = (b.y - a.y) / L;
        const cz = (b.z - a.z) / L;

        const uix = U[m.i * 3]!;
        const uiy = U[m.i * 3 + 1]!;
        const uiz = U[m.i * 3 + 2]!;
        const ujx = U[m.j * 3]!;
        const ujy = U[m.j * 3 + 1]!;
        const ujz = U[m.j * 3 + 2]!;

        const dAxial = (ujx - uix) * cx + (ujy - uiy) * cy + (ujz - uiz) * cz;
        const axialForceN = Math.abs((mat.eMpa * areaMm2 * dAxial) / L);

        // Component of member perpendicular to gravity determines bending span.
        const horizRatio = gravAxis === 2 ? Math.hypot(cx, cy) : Math.hypot(cx, cz);
        const wPerp = totalWPerMm * horizRatio;
        const midspanDefl = (5 * wPerp * Math.pow(L, 4)) / (384 * mat.eMpa * inertiaMm4);
        const nodalDefl = Math.max(Math.hypot(uix, uiy, uiz), Math.hypot(ujx, ujy, ujz));
        const deflMm = Math.round((nodalDefl + midspanDefl) * 100) / 100;

        // Bending moment M = w * L^2 / 8 + transverse shear frame moment.
        const mBendingNmm = (wPerp * L * L) / 8;
        const sigmaAxial = axialForceN / areaMm2;
        const sigmaBend = mBendingNmm / sectionModMm3;
        const utilPct = Math.round(((sigmaAxial + sigmaBend) / mat.fyMpa) * 1000) / 10;

        deflections.push(deflMm);
        utilizations.push(utilPct);
        if (deflMm > maxDefl) maxDefl = deflMm;
        if (utilPct > maxUtil) maxUtil = utilPct;
      }

      return {
        outputs: {
          deflectionMm: value("number", deflections),
          utilizationPct: value("number", utilizations),
          maxDeflectionMm: value("number", [Math.round(maxDefl * 100) / 100]),
          maxUtilizationPct: value("number", [Math.round(maxUtil * 10) / 10]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "beamUtilization",
    inputs: [curve("members"), num("utilizationPct")],
    outputs: [curve("heatmap"), sol("tubes")],
    params: { sectionMm: 180, limitPct: 100 },
    run: ({ inputs, params, nextId, layerId }) => {
      const entities = (inputs.members?.items ?? []) as Entity[];
      const segs = extractMemberSegments(entities);
      if (segs.length === 0) {
        return {
          outputs: { heatmap: value("curve", []), tubes: value("solid", []) },
          truncated: false,
        };
      }
      const utils = (inputs.utilizationPct?.items ?? []) as number[];
      const sectionMm = Math.max(40, Number(params.sectionMm ?? 180));
      const limitPct = Math.max(10, Number(params.limitPct ?? 100));

      const heatmap: (LineEntity | PolylineEntity)[] = [];
      const tubes: SolidEntity[] = [];

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i]!;
        const util = Number(utils[i] ?? utils[0] ?? 40);
        const rgb = utilizationRgb(util / limitPct);
        const hex = `#${[rgb.r, rgb.g, rgb.b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
        heatmap.push({
          id: nextId(),
          type: "line",
          layerId,
          ...DEFAULT_APPEARANCE,
          ...(seg.a.z !== 0 ? { elevation: seg.a.z } : {}),
          color: hex,
          a: pt(seg.a.x, seg.a.y),
          b: pt(seg.b.x, seg.b.y),
        });
        const strip = stripPolygon(pt(seg.a.x, seg.a.y), pt(seg.b.x, seg.b.y), sectionMm * 0.5);
        if (strip) {
          const at = profileBase(strip);
          tubes.push({
            id: nextId(),
            type: "solid",
            layerId,
            ...DEFAULT_APPEARANCE,
            elevation: seg.a.z,
            color: hex,
            at,
            rotation: 0,
            primitive: {
              kind: "extrusion",
              profileId: DETACHED_PROFILE,
              loop: toLocal(at, 0, strip),
              height: sectionMm,
            },
          });
        }
      }

      return {
        outputs: {
          heatmap: value("curve", heatmap),
          tubes: value("solid", tubes),
        },
        truncated: false,
      };
    },
  },
];
