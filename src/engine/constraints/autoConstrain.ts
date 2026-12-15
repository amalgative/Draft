import { arcEnd, arcStart } from "../geometry/arc";
import { arcOf, type Entity, type EntityId, type LineEntity } from "../scene/entity";
import { solveConstraints } from "./solver";
import type { Constraint2D, PointRef } from "./types";

export interface AutoConstrainOptions {
  readonly distTol?: number;
  readonly angleTolDeg?: number;
}

interface EndpointSample {
  readonly ref: PointRef;
  readonly x: number;
  readonly y: number;
}

function refKey(r: PointRef): string {
  return r.part === "vertex" ? `${r.entityId}:v:${r.index}` : `${r.entityId}:${r.part}`;
}

function unorderedPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function nextGcId(used: Set<string>): string {
  let n = 1;
  while (used.has(`gc${n}`)) n++;
  const id = `gc${n}`;
  used.add(id);
  return id;
}

function extractEndpoints(entities: readonly Entity[]): EndpointSample[] {
  const out: EndpointSample[] = [];
  for (const e of entities) {
    switch (e.type) {
      case "line":
        out.push({ ref: { entityId: e.id, part: "start" }, x: e.a.x, y: e.a.y });
        out.push({ ref: { entityId: e.id, part: "end" }, x: e.b.x, y: e.b.y });
        break;
      case "arc": {
        const a = arcOf(e);
        const s = arcStart(a);
        const en = arcEnd(a);
        out.push({ ref: { entityId: e.id, part: "start" }, x: s.x, y: s.y });
        out.push({ ref: { entityId: e.id, part: "end" }, x: en.x, y: en.y });
        break;
      }
      case "point":
        out.push({ ref: { entityId: e.id, part: "position" }, x: e.at.x, y: e.at.y });
        break;
      case "polyline":
        for (let i = 0; i < e.vertices.length; i++) {
          const v = e.vertices[i]!;
          out.push({ ref: { entityId: e.id, part: "vertex", index: i }, x: v.x, y: v.y });
        }
        break;
    }
  }
  return out;
}

function acuteLineDelta(a: LineEntity, b: LineEntity): number {
  const ax = a.b.x - a.a.x;
  const ay = a.b.y - a.a.y;
  const bx = b.b.x - b.a.x;
  const by = b.b.y - b.a.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la <= 1e-9 || lb <= 1e-9) return NaN;
  const cos = Math.min(1, Math.max(-1, Math.abs(ax * bx + ay * by) / (la * lb)));
  return Math.acos(cos);
}

/**
 * Infer clean, non-redundant 2D geometric constraints (coincident, concentric,
 * horizontal, vertical, parallel, perpendicular) for `entities` relative to
 * `existing` constraints.
 */
export function inferAutoConstraints(
  entities: readonly Entity[],
  existing: readonly Constraint2D[],
  lookup: (id: EntityId) => Entity | undefined,
  opts?: AutoConstrainOptions,
): readonly Constraint2D[] {
  const distTol = opts?.distTol ?? 1e-3;
  const angleTolRad = ((opts?.angleTolDeg ?? 1.5) * Math.PI) / 180;

  const usedIds = new Set(existing.map((c) => c.id));
  const existingCoincident = new Set<string>();
  const existingConcentric = new Set<string>();
  const existingOrthoLines = new Set<EntityId>();
  const existingLinePairs = new Set<string>();

  for (const c of existing) {
    if (c.kind === "coincident") {
      existingCoincident.add(unorderedPairKey(refKey(c.a), refKey(c.b)));
    } else if (c.kind === "concentric") {
      existingConcentric.add(unorderedPairKey(c.a, c.b));
    } else if ((c.kind === "horizontal" || c.kind === "vertical") && c.a.entityId === c.b.entityId) {
      existingOrthoLines.add(c.a.entityId);
    } else if (c.kind === "parallel" || c.kind === "perpendicular") {
      existingLinePairs.add(unorderedPairKey(c.lineA, c.lineB));
    }
  }

  const baseSolve = solveConstraints(existing, lookup);
  if (!baseSolve.ok) return [];
  let prevRedundant = baseSolve.diagnostics.redundantIds.length;
  const accepted: Constraint2D[] = [...existing];
  const added: Constraint2D[] = [];

  const tryAdd = (build: (id: string) => Constraint2D): boolean => {
    const tmp = build(nextGcId(usedIds));
    const trial = [...accepted, tmp];
    const res = solveConstraints(trial, lookup);
    if (!res.ok || res.diagnostics.redundantIds.length > prevRedundant) {
      usedIds.delete(tmp.id);
      return false;
    }
    accepted.push(tmp);
    added.push(tmp);
    prevRedundant = res.diagnostics.redundantIds.length;
    return true;
  };

  // 1. Coincident endpoint clusters
  const pts = extractEndpoints(entities);
  const visited = new Array<boolean>(pts.length).fill(false);
  for (let i = 0; i < pts.length; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const anchor = pts[i]!;
    for (let j = i + 1; j < pts.length; j++) {
      if (visited[j]) continue;
      const other = pts[j]!;
      if (other.ref.entityId === anchor.ref.entityId) continue;
      if (Math.hypot(other.x - anchor.x, other.y - anchor.y) <= distTol) {
        visited[j] = true;
        const pk = unorderedPairKey(refKey(anchor.ref), refKey(other.ref));
        if (!existingCoincident.has(pk)) {
          if (tryAdd((id) => ({ id, kind: "coincident", a: anchor.ref, b: other.ref }))) {
            existingCoincident.add(pk);
          }
        }
      }
    }
  }

  // 2. Concentric circle / arc / ellipse centers
  const centers: { id: EntityId; x: number; y: number }[] = [];
  for (const e of entities) {
    if (e.type === "circle" || e.type === "arc" || e.type === "ellipse") {
      centers.push({ id: e.id, x: e.center.x, y: e.center.y });
    }
  }
  const cVisited = new Array<boolean>(centers.length).fill(false);
  for (let i = 0; i < centers.length; i++) {
    if (cVisited[i]) continue;
    cVisited[i] = true;
    const anchor = centers[i]!;
    for (let j = i + 1; j < centers.length; j++) {
      if (cVisited[j]) continue;
      const other = centers[j]!;
      if (other.id === anchor.id) continue;
      if (Math.hypot(other.x - anchor.x, other.y - anchor.y) <= distTol) {
        cVisited[j] = true;
        const pk = unorderedPairKey(anchor.id, other.id);
        if (!existingConcentric.has(pk)) {
          if (tryAdd((id) => ({ id, kind: "concentric", a: anchor.id, b: other.id }))) {
            existingConcentric.add(pk);
          }
        }
      }
    }
  }

  // 3. Horizontal / Vertical lines
  const lines = entities.filter((e): e is LineEntity => e.type === "line");
  for (const l of lines) {
    if (existingOrthoLines.has(l.id)) continue;
    const dx = l.b.x - l.a.x;
    const dy = l.b.y - l.a.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-9) continue;
    const ang = Math.atan2(Math.abs(dy), Math.abs(dx));
    if (ang <= angleTolRad) {
      if (
        tryAdd((id) => ({
          id,
          kind: "horizontal",
          a: { entityId: l.id, part: "start" },
          b: { entityId: l.id, part: "end" },
        }))
      ) {
        existingOrthoLines.add(l.id);
      }
    } else if (Math.abs(Math.PI / 2 - ang) <= angleTolRad) {
      if (
        tryAdd((id) => ({
          id,
          kind: "vertical",
          a: { entityId: l.id, part: "start" },
          b: { entityId: l.id, part: "end" },
        }))
      ) {
        existingOrthoLines.add(l.id);
      }
    }
  }

  // 4. Parallel / Perpendicular pairs among remaining / angled lines
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i]!;
      const b = lines[j]!;
      if (existingOrthoLines.has(a.id) && existingOrthoLines.has(b.id)) continue;
      const pk = unorderedPairKey(a.id, b.id);
      if (existingLinePairs.has(pk)) continue;
      const delta = acuteLineDelta(a, b);
      if (!Number.isFinite(delta)) continue;
      if (delta <= angleTolRad) {
        if (tryAdd((id) => ({ id, kind: "parallel", lineA: a.id, lineB: b.id }))) {
          existingLinePairs.add(pk);
        }
      } else if (Math.abs(Math.PI / 2 - delta) <= angleTolRad) {
        if (tryAdd((id) => ({ id, kind: "perpendicular", lineA: a.id, lineB: b.id }))) {
          existingLinePairs.add(pk);
        }
      }
    }
  }

  return added;
}
