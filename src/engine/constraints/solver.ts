import type { ParamValue } from "../scene/block";
import type {
  ArcEntity,
  CircleEntity,
  EllipseEntity,
  Entity,
  EntityId,
  LineEntity,
  PointEntity,
  PolylineEntity,
} from "../scene/entity";
import type {
  Constraint2D,
  DragTarget,
  PointRef,
  SolveDiagnostics,
  SolveResult,
} from "./types";

interface EntitySlot {
  readonly entity: Entity;
  /** Variable index of a point part in `vars`, or -1. */
  pointVar(ref: PointRef): number;
  /** Variable index of radius in `vars` (`circle` / `arc`), or -1. */
  readonly radiusVar: number;
}

interface Layout {
  readonly slots: ReadonlyMap<EntityId, EntitySlot>;
  readonly vars: Float64Array;
  readonly radiusVars: ReadonlySet<number>;
}

const wrapPi = (a: number): number => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};

/** All entity ids referenced by any constraint in `constraints`. */
export function referencedEntityIds(constraints: readonly Constraint2D[]): Set<EntityId> {
  const ids = new Set<EntityId>();
  const addRef = (r: PointRef) => ids.add(r.entityId);
  for (const c of constraints) {
    switch (c.kind) {
      case "coincident":
      case "horizontal":
      case "vertical":
      case "distance":
      case "dx":
      case "dy":
        addRef(c.a);
        addRef(c.b);
        break;
      case "fix":
        addRef(c.point);
        break;
      case "parallel":
      case "perpendicular":
      case "angle":
        ids.add(c.lineA);
        ids.add(c.lineB);
        break;
      case "collinear":
        addRef(c.point);
        ids.add(c.line);
        break;
      case "equal":
      case "concentric":
      case "tangent":
        ids.add(c.a);
        ids.add(c.b);
        break;
      case "midpoint":
        addRef(c.point);
        addRef(c.a);
        addRef(c.b);
        break;
      case "symmetric":
        addRef(c.a);
        addRef(c.b);
        ids.add(c.axisLine);
        break;
      case "radius":
        ids.add(c.entityId);
        break;
    }
  }
  return ids;
}

/** Substitute parameter values onto dimensional constraints carrying `parameterId`. */
export function resolveConstraintValues(
  constraints: readonly Constraint2D[],
  paramValues?: Readonly<Record<string, ParamValue>>,
): readonly Constraint2D[] {
  if (!paramValues) return constraints;
  return constraints.map((c) => {
    if (!("parameterId" in c) || !c.parameterId) return c;
    const raw = paramValues[c.parameterId];
    if (typeof raw !== "number" || !Number.isFinite(raw)) return c;
    return { ...c, value: raw };
  });
}

function buildLayout(
  referenced: ReadonlySet<EntityId>,
  lookup: (id: EntityId) => Entity | undefined,
): Layout {
  const values: number[] = [];
  const radiusVars = new Set<number>();
  const slots = new Map<EntityId, EntitySlot>();

  for (const id of referenced) {
    const e = lookup(id);
    if (!e) continue;
    switch (e.type) {
      case "line": {
        const i = values.length;
        values.push(e.a.x, e.a.y, e.b.x, e.b.y);
        slots.set(id, {
          entity: e,
          radiusVar: -1,
          pointVar: (r) => (r.part === "start" ? i : r.part === "end" ? i + 2 : -1),
        });
        break;
      }
      case "circle":
      case "arc": {
        const i = values.length;
        values.push(e.center.x, e.center.y, e.radius);
        radiusVars.add(i + 2);
        slots.set(id, {
          entity: e,
          radiusVar: i + 2,
          pointVar: (r) => (r.part === "center" ? i : -1),
        });
        break;
      }
      case "ellipse": {
        const i = values.length;
        values.push(e.center.x, e.center.y);
        slots.set(id, {
          entity: e,
          radiusVar: -1,
          pointVar: (r) => (r.part === "center" ? i : -1),
        });
        break;
      }
      case "point": {
        const i = values.length;
        values.push(e.at.x, e.at.y);
        slots.set(id, {
          entity: e,
          radiusVar: -1,
          pointVar: (r) => (r.part === "position" ? i : -1),
        });
        break;
      }
      case "polyline": {
        const i = values.length;
        for (const v of e.vertices) values.push(v.x, v.y);
        slots.set(id, {
          entity: e,
          radiusVar: -1,
          pointVar: (r) =>
            r.part === "vertex" && r.index >= 0 && r.index < e.vertices.length
              ? i + r.index * 2
              : -1,
        });
        break;
      }
    }
  }
  return { slots, vars: Float64Array.from(values), radiusVars };
}

function pointIdx(layout: Layout, ref: PointRef): number {
  return layout.slots.get(ref.entityId)?.pointVar(ref) ?? -1;
}

function lineIndices(layout: Layout, id: EntityId): readonly [number, number] | null {
  const slot = layout.slots.get(id);
  if (!slot || slot.entity.type !== "line") return null;
  const a = slot.pointVar({ entityId: id, part: "start" });
  const b = slot.pointVar({ entityId: id, part: "end" });
  return a >= 0 && b >= 0 ? [a, b] : null;
}

function circleIndices(layout: Layout, id: EntityId): readonly [number, number] | null {
  const slot = layout.slots.get(id);
  if (!slot || (slot.entity.type !== "circle" && slot.entity.type !== "arc")) return null;
  const c = slot.pointVar({ entityId: id, part: "center" });
  return c >= 0 && slot.radiusVar >= 0 ? [c, slot.radiusVar] : null;
}

function centerIdx(layout: Layout, id: EntityId): number {
  const slot = layout.slots.get(id);
  if (!slot) return -1;
  return slot.pointVar({ entityId: id, part: "center" });
}

type Evaluator = {
  readonly count: number;
  readonly write: (x: Float64Array, out: number[], offset: number) => void;
};

function compileConstraint(
  c: Constraint2D,
  layout: Layout,
): { readonly ok: true; readonly ev: Evaluator } | { readonly ok: false } {
  switch (c.kind) {
    case "coincident": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: {
          count: 2,
          write: (x, out, o) => {
            out[o] = x[a]! - x[b]!;
            out[o + 1] = x[a + 1]! - x[b + 1]!;
          },
        },
      };
    }
    case "fix": {
      const p = pointIdx(layout, c.point);
      if (p < 0) return { ok: false };
      return {
        ok: true,
        ev: {
          count: 2,
          write: (x, out, o) => {
            out[o] = x[p]! - c.x;
            out[o + 1] = x[p + 1]! - c.y;
          },
        },
      };
    }
    case "horizontal": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: { count: 1, write: (x, out, o) => { out[o] = x[a + 1]! - x[b + 1]!; } },
      };
    }
    case "vertical": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: { count: 1, write: (x, out, o) => { out[o] = x[a]! - x[b]!; } },
      };
    }
    case "dx": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: { count: 1, write: (x, out, o) => { out[o] = (x[b]! - x[a]!) - c.value; } },
      };
    }
    case "dy": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: { count: 1, write: (x, out, o) => { out[o] = (x[b + 1]! - x[a + 1]!) - c.value; } },
      };
    }
    case "distance": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (a < 0 || b < 0 || c.value < 0) return { ok: false };
      // If points start identical on a positive distance, perturb slightly so Jacobian != 0.
      if (c.value > 0 && Math.hypot(layout.vars[b]! - layout.vars[a]!, layout.vars[b + 1]! - layout.vars[a + 1]!) < 1e-9) {
        layout.vars[b] = layout.vars[b]! + 1e-4;
      }
      return {
        ok: true,
        ev: {
          count: 1,
          write: (x, out, o) => {
            out[o] = Math.hypot(x[b]! - x[a]!, x[b + 1]! - x[a + 1]!) - c.value;
          },
        },
      };
    }
    case "parallel": {
      const la = lineIndices(layout, c.lineA);
      const lb = lineIndices(layout, c.lineB);
      if (!la || !lb) return { ok: false };
      const [a0, a1] = la;
      const [b0, b1] = lb;
      return {
        ok: true,
        ev: {
          count: 1,
          write: (x, out, o) => {
            const dAx = x[a1]! - x[a0]!;
            const dAy = x[a1 + 1]! - x[a0 + 1]!;
            const dBx = x[b1]! - x[b0]!;
            const dBy = x[b1 + 1]! - x[b0 + 1]!;
            const denom = Math.max(Math.hypot(dAx, dAy), 1e-12) * Math.max(Math.hypot(dBx, dBy), 1e-12);
            out[o] = (dAx * dBy - dAy * dBx) / denom;
          },
        },
      };
    }
    case "perpendicular": {
      const la = lineIndices(layout, c.lineA);
      const lb = lineIndices(layout, c.lineB);
      if (!la || !lb) return { ok: false };
      const [a0, a1] = la;
      const [b0, b1] = lb;
      return {
        ok: true,
        ev: {
          count: 1,
          write: (x, out, o) => {
            const dAx = x[a1]! - x[a0]!;
            const dAy = x[a1 + 1]! - x[a0 + 1]!;
            const dBx = x[b1]! - x[b0]!;
            const dBy = x[b1 + 1]! - x[b0 + 1]!;
            const denom = Math.max(Math.hypot(dAx, dAy), 1e-12) * Math.max(Math.hypot(dBx, dBy), 1e-12);
            out[o] = (dAx * dBx + dAy * dBy) / denom;
          },
        },
      };
    }
    case "angle": {
      const la = lineIndices(layout, c.lineA);
      const lb = lineIndices(layout, c.lineB);
      if (!la || !lb) return { ok: false };
      const [a0, a1] = la;
      const [b0, b1] = lb;
      return {
        ok: true,
        ev: {
          count: 1,
          write: (x, out, o) => {
            const dAx = x[a1]! - x[a0]!;
            const dAy = x[a1 + 1]! - x[a0 + 1]!;
            const dBx = x[b1]! - x[b0]!;
            const dBy = x[b1 + 1]! - x[b0 + 1]!;
            const cross = dAx * dBy - dAy * dBx;
            const dot = dAx * dBx + dAy * dBy;
            out[o] = wrapPi(Math.atan2(cross, dot) - c.value);
          },
        },
      };
    }
    case "collinear": {
      const p = pointIdx(layout, c.point);
      const l = lineIndices(layout, c.line);
      if (p < 0 || !l) return { ok: false };
      const [a, b] = l;
      return {
        ok: true,
        ev: {
          count: 1,
          write: (x, out, o) => {
            const dx = x[b]! - x[a]!;
            const dy = x[b + 1]! - x[a + 1]!;
            const len = Math.max(Math.hypot(dx, dy), 1e-12);
            out[o] = ((x[p]! - x[a]!) * dy - (x[p + 1]! - x[a + 1]!) * dx) / len;
          },
        },
      };
    }
    case "equal": {
      const la = lineIndices(layout, c.a);
      const lb = lineIndices(layout, c.b);
      if (la && lb) {
        const [a0, a1] = la;
        const [b0, b1] = lb;
        return {
          ok: true,
          ev: {
            count: 1,
            write: (x, out, o) => {
              out[o] = Math.hypot(x[a1]! - x[a0]!, x[a1 + 1]! - x[a0 + 1]!) -
                Math.hypot(x[b1]! - x[b0]!, x[b1 + 1]! - x[b0 + 1]!);
            },
          },
        };
      }
      const ca = circleIndices(layout, c.a);
      const cb = circleIndices(layout, c.b);
      if (ca && cb) {
        const [, ra] = ca;
        const [, rb] = cb;
        return {
          ok: true,
          ev: { count: 1, write: (x, out, o) => { out[o] = x[ra]! - x[rb]!; } },
        };
      }
      return { ok: false };
    }
    case "concentric": {
      const ca = centerIdx(layout, c.a);
      const cb = centerIdx(layout, c.b);
      if (ca < 0 || cb < 0) return { ok: false };
      return {
        ok: true,
        ev: {
          count: 2,
          write: (x, out, o) => {
            out[o] = x[ca]! - x[cb]!;
            out[o + 1] = x[ca + 1]! - x[cb + 1]!;
          },
        },
      };
    }
    case "midpoint": {
      const p = pointIdx(layout, c.point);
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      if (p < 0 || a < 0 || b < 0) return { ok: false };
      return {
        ok: true,
        ev: {
          count: 2,
          write: (x, out, o) => {
            out[o] = x[p]! - (x[a]! + x[b]!) / 2;
            out[o + 1] = x[p + 1]! - (x[a + 1]! + x[b + 1]!) / 2;
          },
        },
      };
    }
    case "tangent": {
      const la = lineIndices(layout, c.a);
      const lb = lineIndices(layout, c.b);
      const ca = circleIndices(layout, c.a);
      const cb = circleIndices(layout, c.b);
      if (la && cb) {
        const [a0, a1] = la;
        const [cc, cr] = cb;
        return lineCircleTangent(a0, a1, cc, cr);
      }
      if (lb && ca) {
        const [a0, a1] = lb;
        const [cc, cr] = ca;
        return lineCircleTangent(a0, a1, cc, cr);
      }
      if (ca && cb) {
        const [c1, r1] = ca;
        const [c2, r2] = cb;
        const d0 = Math.hypot(layout.vars[c1]! - layout.vars[c2]!, layout.vars[c1 + 1]! - layout.vars[c2 + 1]!);
        const ext = Math.abs(d0 - (layout.vars[r1]! + layout.vars[r2]!));
        const intl = Math.abs(d0 - Math.abs(layout.vars[r1]! - layout.vars[r2]!));
        const external = ext <= intl;
        return {
          ok: true,
          ev: {
            count: 1,
            write: (x, out, o) => {
              const d = Math.hypot(x[c1]! - x[c2]!, x[c1 + 1]! - x[c2 + 1]!);
              out[o] = external ? d - (x[r1]! + x[r2]!) : d - Math.abs(x[r1]! - x[r2]!);
            },
          },
        };
      }
      return { ok: false };
    }
    case "symmetric": {
      const a = pointIdx(layout, c.a);
      const b = pointIdx(layout, c.b);
      const l = lineIndices(layout, c.axisLine);
      if (a < 0 || b < 0 || !l) return { ok: false };
      const [l0, l1] = l;
      return {
        ok: true,
        ev: {
          count: 2,
          write: (x, out, o) => {
            const dx = x[l1]! - x[l0]!;
            const dy = x[l1 + 1]! - x[l0 + 1]!;
            const len = Math.max(Math.hypot(dx, dy), 1e-12);
            const mx = (x[a]! + x[b]!) / 2;
            const my = (x[a + 1]! + x[b + 1]!) / 2;
            out[o] = ((mx - x[l0]!) * dy - (my - x[l0 + 1]!) * dx) / len;
            out[o + 1] = ((x[b]! - x[a]!) * dx + (x[b + 1]! - x[a + 1]!) * dy) / len;
          },
        },
      };
    }
    case "radius": {
      const ci = circleIndices(layout, c.entityId);
      if (!ci || !(c.value > 0)) return { ok: false };
      const [, rv] = ci;
      return {
        ok: true,
        ev: { count: 1, write: (x, out, o) => { out[o] = x[rv]! - c.value; } },
      };
    }
  }
}

function lineCircleTangent(
  a0: number,
  a1: number,
  cc: number,
  cr: number,
): { readonly ok: true; readonly ev: Evaluator } {
  return {
    ok: true,
    ev: {
      count: 1,
      write: (x, out, o) => {
        const dx = x[a1]! - x[a0]!;
        const dy = x[a1 + 1]! - x[a0 + 1]!;
        const len = Math.max(Math.hypot(dx, dy), 1e-12);
        const signed = ((x[cc]! - x[a0]!) * dy - (x[cc + 1]! - x[a0 + 1]!) * dx) / len;
        out[o] = Math.abs(signed) - x[cr]!;
      },
    },
  };
}

/** Solve linear system `A x = b` (`n × n`) via Gaussian elimination with partial pivoting. */
function solveLinearSystem(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  const mat = new Float64Array(A);
  const rhs = new Float64Array(b);
  for (let k = 0; k < n; k++) {
    let piv = k;
    let best = Math.abs(mat[k * n + k]!);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(mat[i * n + k]!);
      if (v > best) {
        best = v;
        piv = i;
      }
    }
    if (best < 1e-15) return null;
    if (piv !== k) {
      for (let j = k; j < n; j++) {
        const tmp = mat[k * n + j]!;
        mat[k * n + j] = mat[piv * n + j]!;
        mat[piv * n + j] = tmp;
      }
      const tr = rhs[k]!;
      rhs[k] = rhs[piv]!;
      rhs[piv] = tr;
    }
    const diag = mat[k * n + k]!;
    for (let i = k + 1; i < n; i++) {
      const f = mat[i * n + k]! / diag;
      if (f === 0) continue;
      for (let j = k + 1; j < n; j++) mat[i * n + j] -= f * mat[k * n + j]!;
      rhs[i] -= f * rhs[k]!;
    }
  }
  const sol = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = rhs[i]!;
    for (let j = i + 1; j < n; j++) sum -= mat[i * n + j]! * sol[j]!;
    sol[i] = sum / mat[i * n + i]!;
  }
  return sol;
}

/** Modified Gram–Schmidt row rank over the `m × n` hard Jacobian rows. */
function diagnoseRank(
  J: Float64Array,
  hardRows: number,
  n: number,
  rowOwner: readonly number[],
  r: readonly number[],
  constraintIds: readonly string[],
): { rank: number; conflictingIndices: Set<number>; redundantIndices: Set<number> } {
  let maxNorm = 0;
  for (let i = 0; i < hardRows; i++) {
    let s = 0;
    const base = i * n;
    for (let j = 0; j < n; j++) s += J[base + j]! * J[base + j]!;
    maxNorm = Math.max(maxNorm, Math.sqrt(s));
  }
  const rankTol = Math.max(1e-10, 1e-7 * maxNorm);

  const qRows: Float64Array[] = [];
  const independentConstraintRows = new Set<number>();
  const conflictingIndices = new Set<number>();

  for (let i = 0; i < hardRows; i++) {
    const owner = rowOwner[i]!;
    if (Math.abs(r[i]!) > 1e-5) conflictingIndices.add(owner);
    const v = Float64Array.from(J.subarray(i * n, (i + 1) * n));
    for (const q of qRows) {
      let dot = 0;
      for (let j = 0; j < n; j++) dot += v[j]! * q[j]!;
      for (let j = 0; j < n; j++) v[j] -= dot * q[j]!;
    }
    let norm2 = 0;
    for (let j = 0; j < n; j++) norm2 += v[j]! * v[j]!;
    const norm = Math.sqrt(norm2);
    if (norm > rankTol) {
      for (let j = 0; j < n; j++) v[j] /= norm;
      qRows.push(v);
      independentConstraintRows.add(owner);
    }
  }

  const redundantIndices = new Set<number>();
  for (let idx = 0; idx < constraintIds.length; idx++) {
    if (!conflictingIndices.has(idx) && !independentConstraintRows.has(idx)) {
      redundantIndices.add(idx);
    }
  }
  return { rank: qRows.length, conflictingIndices, redundantIndices };
}

function writeUpdatedEntities(layout: Layout, finalVars: Float64Array): Map<EntityId, Entity> {
  const out = new Map<EntityId, Entity>();
  for (const [id, slot] of layout.slots) {
    const e = slot.entity;
    let moved = false;
    const ptAt = (p: PointRef, fallback: { x: number; y: number }) => {
      const idx = slot.pointVar(p);
      if (idx < 0) return fallback;
      const nx = finalVars[idx]!;
      const ny = finalVars[idx + 1]!;
      if (Math.abs(nx - fallback.x) > 1e-12 || Math.abs(ny - fallback.y) > 1e-12) moved = true;
      return { x: nx, y: ny };
    };
    const radAt = (fallback: number) => {
      if (slot.radiusVar < 0) return fallback;
      const nr = finalVars[slot.radiusVar]!;
      if (Math.abs(nr - fallback) > 1e-12) moved = true;
      return nr;
    };

    let next: Entity = e;
    switch (e.type) {
      case "line": {
        const a = ptAt({ entityId: id, part: "start" }, (e as LineEntity).a);
        const b = ptAt({ entityId: id, part: "end" }, (e as LineEntity).b);
        if (moved) next = { ...e, a, b };
        break;
      }
      case "circle": {
        const center = ptAt({ entityId: id, part: "center" }, (e as CircleEntity).center);
        const radius = radAt((e as CircleEntity).radius);
        if (moved) next = { ...e, center, radius };
        break;
      }
      case "arc": {
        const center = ptAt({ entityId: id, part: "center" }, (e as ArcEntity).center);
        const radius = radAt((e as ArcEntity).radius);
        if (moved) next = { ...e, center, radius };
        break;
      }
      case "ellipse": {
        const center = ptAt({ entityId: id, part: "center" }, (e as EllipseEntity).center);
        if (moved) next = { ...e, center };
        break;
      }
      case "point": {
        const at = ptAt({ entityId: id, part: "position" }, (e as PointEntity).at);
        if (moved) next = { ...e, at };
        break;
      }
      case "polyline": {
        const poly = e as PolylineEntity;
        const vertices = poly.vertices.map((v, idx) => {
          const p = ptAt({ entityId: id, part: "vertex", index: idx }, v);
          return p === v ? v : { ...v, x: p.x, y: p.y };
        });
        if (moved) next = { ...poly, vertices };
        break;
      }
    }
    if (moved) out.set(id, next);
  }
  return out;
}

/**
 * Synchronously solve 2D geometric and dimensional constraints over Draft entities.
 * Never mutates input entities; returns updated immutable clones and full DOF/conflict diagnostics.
 */
export function solveConstraints(
  constraints: readonly Constraint2D[],
  lookup: (id: EntityId) => Entity | undefined,
  opts?: {
    readonly paramValues?: Readonly<Record<string, ParamValue>>;
    readonly drag?: DragTarget;
  },
): SolveResult {
  const active = resolveConstraintValues(constraints, opts?.paramValues);
  const referenced = referencedEntityIds(active);
  if (opts?.drag) referenced.add(opts.drag.ref.entityId);

  const layout = buildLayout(referenced, lookup);
  const n = layout.vars.length;

  const compiled: { readonly id: string; readonly ev: Evaluator }[] = [];
  const brokenIds: string[] = [];
  for (const c of active) {
    const res = compileConstraint(c, layout);
    if (!res.ok) brokenIds.push(c.id);
    else compiled.push({ id: c.id, ev: res.ev });
  }

  let hardRows = 0;
  const rowOwner: number[] = [];
  const rowOffsets: number[] = [];
  for (let idx = 0; idx < compiled.length; idx++) {
    rowOffsets.push(hardRows);
    const cnt = compiled[idx]!.ev.count;
    for (let k = 0; k < cnt; k++) rowOwner.push(idx);
    hardRows += cnt;
  }

  const dragIdx = opts?.drag ? pointIdx(layout, opts.drag.ref) : -1;
  const dragW = opts?.drag?.weight ?? 1e-2;
  const totalRows = hardRows + (dragIdx >= 0 ? 2 : 0);

  if (brokenIds.length > 0 && compiled.length === 0) {
    return {
      ok: false,
      entities: new Map(),
      diagnostics: {
        status: "unsolvable",
        dof: n,
        variables: n,
        equations: active.length,
        rank: 0,
        maxResidual: Number.POSITIVE_INFINITY,
        redundantIds: [],
        conflictingIds: brokenIds,
      },
    };
  }

  if (n === 0 || totalRows === 0) {
    return {
      ok: brokenIds.length === 0,
      entities: new Map(),
      diagnostics: {
        status: brokenIds.length ? "unsolvable" : "under-constrained",
        dof: n,
        variables: n,
        equations: 0,
        rank: 0,
        maxResidual: 0,
        redundantIds: [],
        conflictingIds: brokenIds,
      },
    };
  }

  const runLm = (xVec: Float64Array, withDrag: boolean, iters: number): { r: number[]; err2: number; maxHard: number } => {
    const activeRows = withDrag ? totalRows : hardRows;
    const evalRows = (v: Float64Array): { r: number[]; err2: number; maxHard: number } => {
      const r = new Array<number>(activeRows).fill(0);
      for (let idx = 0; idx < compiled.length; idx++) {
        compiled[idx]!.ev.write(v, r, rowOffsets[idx]!);
      }
      if (withDrag && dragIdx >= 0 && opts?.drag) {
        r[hardRows] = dragW * (v[dragIdx]! - opts.drag.target.x);
        r[hardRows + 1] = dragW * (v[dragIdx + 1]! - opts.drag.target.y);
      }
      let err2 = 0;
      let maxHard = 0;
      for (let i = 0; i < activeRows; i++) err2 += r[i]! * r[i]!;
      for (let i = 0; i < hardRows; i++) maxHard = Math.max(maxHard, Math.abs(r[i]!));
      return { r, err2, maxHard };
    };
    const jacRows = (v: Float64Array): Float64Array => {
      const J = new Float64Array(activeRows * n);
      const trial = new Float64Array(v);
      const h = 1e-7;
      for (let j = 0; j < n; j++) {
        const orig = v[j]!;
        trial[j] = orig + h;
        const plus = evalRows(trial).r;
        trial[j] = orig - h;
        const minus = evalRows(trial).r;
        trial[j] = orig;
        const inv2h = 1 / (2 * h);
        for (let i = 0; i < activeRows; i++) {
          J[i * n + j] = (plus[i]! - minus[i]!) * inv2h;
        }
      }
      return J;
    };

    let cur = evalRows(xVec);
    let lambda = 1e-4;
    for (let iter = 0; iter < iters; iter++) {
      if (cur.maxHard < 1e-9 && !withDrag) break;
      const J = jacRows(xVec);
      const JTJ = new Float64Array(n * n);
      const JTr = new Float64Array(n);

      for (let i = 0; i < activeRows; i++) {
        const base = i * n;
        const ri = cur.r[i]!;
        for (let a = 0; a < n; a++) {
          const Jia = J[base + a]!;
          if (Jia === 0) continue;
          JTr[a] -= Jia * ri;
          for (let b = a; b < n; b++) {
            JTJ[a * n + b] += Jia * J[base + b]!;
          }
        }
      }
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < a; b++) JTJ[a * n + b] = JTJ[b * n + a]!;
      }

      let accepted = false;
      while (lambda <= 1e8) {
        const mat = new Float64Array(JTJ);
        for (let a = 0; a < n; a++) {
          mat[a * n + a] = mat[a * n + a]! + lambda * (1 + Math.abs(JTJ[a * n + a]!));
        }
        const step = solveLinearSystem(mat, JTr, n);
        if (!step) {
          lambda *= 10;
          continue;
        }
        let stepNorm = 0;
        const nextX = new Float64Array(xVec);
        for (let j = 0; j < n; j++) {
          const s = step[j]!;
          stepNorm += s * s;
          nextX[j] = xVec[j]! + s;
          if (layout.radiusVars.has(j) && nextX[j]! < 1e-6) nextX[j] = 1e-6;
        }
        const nextEval = evalRows(nextX);
        if (nextEval.err2 < cur.err2) {
          xVec.set(nextX);
          cur = nextEval;
          lambda = Math.max(1e-12, lambda * 0.3);
          accepted = true;
          if (Math.sqrt(stepNorm) < 1e-11 && (!withDrag || cur.maxHard < 1e-9)) iter = iters;
          break;
        }
        lambda *= 5;
      }
      if (!accepted || lambda > 1e8) break;
    }
    return cur;
  };

  const x = new Float64Array(layout.vars);
  let current = runLm(x, dragIdx >= 0, 80);
  if (dragIdx >= 0 && hardRows > 0) {
    // Project onto the exact hard constraint manifold from the dragged basin.
    current = runLm(x, false, 20);
  }

  const finalJ = (() => {
    const J = new Float64Array(hardRows * n);
    const trial = new Float64Array(x);
    const evalHard = (v: Float64Array): number[] => {
      const r = new Array<number>(hardRows).fill(0);
      for (let idx = 0; idx < compiled.length; idx++) {
        compiled[idx]!.ev.write(v, r, rowOffsets[idx]!);
      }
      return r;
    };
    const h = 1e-7;
    for (let j = 0; j < n; j++) {
      const orig = x[j]!;
      trial[j] = orig + h;
      const plus = evalHard(trial);
      trial[j] = orig - h;
      const minus = evalHard(trial);
      trial[j] = orig;
      const inv2h = 1 / (2 * h);
      for (let i = 0; i < hardRows; i++) {
        J[i * n + j] = (plus[i]! - minus[i]!) * inv2h;
      }
    }
    return J;
  })();
  const compiledIds = compiled.map((c) => c.id);
  const { rank, conflictingIndices, redundantIndices } = diagnoseRank(
    finalJ,
    hardRows,
    n,
    rowOwner,
    current.r,
    compiledIds,
  );

  const conflictingIds = [
    ...brokenIds,
    ...[...conflictingIndices].map((i) => compiledIds[i]!),
  ];
  const redundantIds = [...redundantIndices].map((i) => compiledIds[i]!);
  const dof = Math.max(0, n - rank);

  let status: SolveDiagnostics["status"];
  if (conflictingIds.length > 0) {
    status = rank < hardRows ? "over-constrained" : "unsolvable";
  } else if (redundantIds.length > 0) {
    status = "redundant";
  } else if (dof === 0) {
    status = "well-constrained";
  } else {
    status = "under-constrained";
  }

  const ok = conflictingIds.length === 0;
  const entities = ok ? writeUpdatedEntities(layout, x) : new Map<EntityId, Entity>();

  return {
    ok,
    entities,
    diagnostics: {
      status,
      dof,
      variables: n,
      equations: hardRows,
      rank,
      maxResidual: current.maxHard,
      redundantIds,
      conflictingIds,
    },
  };
}
