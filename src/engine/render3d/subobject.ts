import type { EntityId } from "../scene/entity";
import { solidFacesOf, type SolidEntity } from "../scene/entity";
import { featureEdges, type Point3 } from "../scene/solid";
import { faceNormal } from "./faces";
import type { Projected, Projector } from "./pick3d";
import {
  WORLD_FRAME,
  frameFromDirection,
  frameFromNormal,
  type GizmoFrame,
} from "./gizmo";

/**
 * Subobject selection (spec.md §16.13, plan.md Phase 4.7).
 *
 * "Ctrl+click selects a **face**, **edge** or **vertex** of a solid rather than
 * the whole body; repeated Ctrl+clicks cycle between them where they overlap."
 *
 * **Headless like the rest of `render3d/`**, and it needs only a `Projector` —
 * the same one-way function `pick3d` and `gizmo` take. What a body's faces are,
 * which one a click lands in, and where a gizmo aligned to it would sit are all
 * questions with answers, and none of them wants a WebGL context to ask.
 *
 * **The topology is derived, never stored.** A solid is its parameters and a mesh
 * to draw (§16.9); there is nowhere on it for a face list to live, and a stored
 * one would go stale the moment a parameter changed. So a reference names a face
 * by INDEX into a topology rebuilt on demand — plus the tolerance it was built
 * at, because a cylinder faceted for a distant view and one faceted for a close
 * view do not have the same number of faces, and an index without a tolerance
 * would quietly mean a different face after a zoom.
 *
 * **A FACE is a group of coplanar polygons, not one polygon.** §16.9 tessellates
 * curvature and §16.12's booleans are triangle meshes, so "the top of the box"
 * is two triangles as often as it is one quad — and a drafter who pushes the top
 * of a box and gets half of it has been handed the tessellation as a feature.
 * The grouping rule is not a second opinion about what an edge is: two polygons
 * merge exactly when `featureEdges` does NOT draw the edge between them, so the
 * wireframe on screen and the faces under the cursor are two views of one rule.
 */

export type SubobjectKind = "face" | "edge" | "vertex";

/**
 * A named subobject of a solid.
 *
 * Deliberately no geometry: everything is re-derived through `solidTopology`, so
 * a reference cannot describe a face the body no longer has. One that resolves
 * to nothing is a selection that has gone, which is the honest report.
 */
export interface SubobjectRef {
  readonly entity: EntityId;
  readonly kind: SubobjectKind;
  readonly index: number;
  /** The tessellation tolerance the index counts against. */
  readonly tolerance: number;
}

export interface TopoFace {
  /** The polygons it is made of, as indices into `points`. */
  readonly polys: readonly (readonly number[])[];
  /** Its OUTLINE — the edges used by exactly one of its own polygons. */
  readonly boundary: readonly (readonly [number, number])[];
  /** Every distinct point it uses, which is what an edit moves. */
  readonly points: readonly number[];
  /** Unit normal, pointing OUT of the body (`solidFaces` winds them outward). */
  readonly normal: Point3;
  readonly centroid: Point3;
}

export interface TopoEdge {
  readonly a: number;
  readonly b: number;
}

export interface SolidTopology {
  /** WELDED corner points in world space. Everything else indexes into this. */
  readonly points: readonly Point3[];
  readonly faces: readonly TopoFace[];
  readonly edges: readonly TopoEdge[];
  /** The points an edge ends at — the pickable vertices, in first-seen order. */
  readonly vertices: readonly number[];
}

/** Two world points are the same corner when they are the same numbers. */
const weldKey = (p: Point3): string => `${p.x},${p.y},${p.z}`;

/**
 * How parallel two polygons' normals must be to be one face: about a
 * thousandth of a degree.
 *
 * Tight ON PURPOSE, and it is the only threshold here. What it has to admit is
 * float noise — two triangles of one rectangle, whose Newell normals agree to
 * roughly 1e-15 — and what it has to refuse is the next facet of a curved
 * surface, however finely that surface is tessellated. There is no tolerance
 * between those two that is a matter of taste.
 */
const COPLANAR_DOT = 1 - 1e-9;

const undirected = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/**
 * The faces, edges and vertices of a solid, in world space.
 *
 * Deterministic for a given entity and tolerance — which is what makes an INDEX
 * a usable name for a face. The order is the order `solidFaces` builds its
 * polygons in, which is per-primitive and stable, and nothing here sorts.
 */
export function solidTopology(e: SolidEntity, tolerance: number): SolidTopology {
  const raw = solidFacesOf(e, tolerance);

  // --- weld ---------------------------------------------------------------
  const index = new Map<string, number>();
  const points: Point3[] = [];
  const idOf = (p: Point3): number => {
    const k = weldKey(p);
    const found = index.get(k);
    if (found !== undefined) return found;
    index.set(k, points.length);
    points.push(p);
    return points.length - 1;
  };

  const polys: number[][] = [];
  for (const loop of raw) {
    const ids: number[] = [];
    for (const p of loop) {
      const id = idOf(p);
      // A polygon that visits the same corner twice — which a degenerate facet
      // at the pole of a sphere does — contributes it once.
      if (ids[ids.length - 1] !== id && ids[0] !== id) ids.push(id);
    }
    if (ids.length >= 3) polys.push(ids);
  }

  // --- the drawn edges ------------------------------------------------------
  // `featureEdges` owns the rule for what counts as an edge (a crease, or a
  // boundary). Its answer is re-keyed here rather than re-derived, so the faces
  // below and the wireframe on screen cannot disagree about where one face ends.
  const drawn = new Set<string>();
  const edges: TopoEdge[] = [];
  const vertexSeen = new Set<number>();
  const vertices: number[] = [];
  for (const [a, b] of featureEdges(raw)) {
    const ia = index.get(weldKey(a));
    const ib = index.get(weldKey(b));
    if (ia === undefined || ib === undefined || ia === ib) continue;
    const key = undirected(ia, ib);
    if (drawn.has(key)) continue;
    drawn.add(key);
    edges.push({ a: ia, b: ib });
    for (const v of [ia, ib]) {
      if (!vertexSeen.has(v)) {
        vertexSeen.add(v);
        vertices.push(v);
      }
    }
  }

  // --- merge coplanar polygons into faces -----------------------------------
  //
  // **Grown from a SEED, and every member is tested against the seed** rather
  // than against the neighbour it was reached through. That is not a detail: a
  // transitive rule chains, and a finely tessellated cylinder is a chain of
  // facets each a fraction of a degree from the last — so "merge with my
  // neighbour" would swallow the entire curved side into one face. Pushing that
  // face would translate a whole tube sideways off its own caps.
  //
  // **And COPLANAR means coplanar, not "no edge drawn between them".** The first
  // build used `featureEdges`'s own crease threshold, on the attractive argument
  // that the faces under the cursor and the wireframe on screen should be one
  // rule. They are not one question: an edge is drawn or suppressed to make a
  // curved body READ (§16.9 suppresses a cylinder's facet edges deliberately),
  // and a face is a region that can be moved as a rigid piece. The mutation pass
  // is what turned this up — a survivor about which member supplies the normal,
  // which only survives if a merged face has no disagreement in it to resolve.
  const normals = polys.map((poly) => faceNormal(poly.map((i) => points[i])));

  const owners = new Map<string, number[]>();
  for (let i = 0; i < polys.length; i++) {
    const poly = polys[i];
    for (let k = 0; k < poly.length; k++) {
      const key = undirected(poly[k], poly[(k + 1) % poly.length]);
      const list = owners.get(key);
      if (list) list.push(i);
      else owners.set(key, [i]);
    }
  }

  const groupOf = new Int32Array(polys.length).fill(-1);
  const groups: number[][] = [];
  for (let seed = 0; seed < polys.length; seed++) {
    if (groupOf[seed] !== -1) continue;
    const g = groups.length;
    const members = [seed];
    groupOf[seed] = g;
    const [sx, sy, sz] = normals[seed];
    for (let head = 0; head < members.length; head++) {
      const poly = polys[members[head]];
      for (let k = 0; k < poly.length; k++) {
        const key = undirected(poly[k], poly[(k + 1) % poly.length]);
        for (const other of owners.get(key) ?? []) {
          if (groupOf[other] !== -1) continue;
          const [ox, oy, oz] = normals[other];
          if (sx * ox + sy * oy + sz * oz < COPLANAR_DOT) continue;
          groupOf[other] = g;
          members.push(other);
        }
      }
    }
    groups.push(members);
  }

  const faces: TopoFace[] = [];
  for (const members of groups) {
    const own = members.map((i) => polys[i]);
    const used: number[] = [];
    const seen = new Set<number>();
    for (const poly of own) {
      for (const v of poly) {
        if (!seen.has(v)) {
          seen.add(v);
          used.push(v);
        }
      }
    }
    // The boundary: every edge of a member polygon that no OTHER member shares.
    const count = new Map<string, [number, number]>();
    const times = new Map<string, number>();
    for (const poly of own) {
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const key = undirected(a, b);
        count.set(key, [a, b]);
        times.set(key, (times.get(key) ?? 0) + 1);
      }
    }
    const boundary: [number, number][] = [];
    for (const [key, n] of times) if (n === 1) boundary.push(count.get(key)!);

    // The SEED's normal, which is the one every member was admitted for
    // agreeing with. Averaging them would be a different number by less than
    // `COPLANAR_DOT` allows and would suggest there was a disagreement to
    // resolve; there is not.
    const [nx, ny, nz] = normals[members[0]];

    faces.push({
      polys: own,
      boundary,
      points: used,
      normal: { x: nx, y: ny, z: nz },
      // The mean of the distinct CORNERS, which is the centre for every regular
      // face a primitive has — a box's, a cylinder's cap, a prism's side. It is
      // off-centre for a ragged merged face, and a gizmo origin a few
      // millimetres from the middle of one costs nothing that an area-weighted
      // centroid would buy.
      centroid: mean(used.map((i) => points[i])),
    });
  }

  return { points, faces, edges, vertices };
}

function mean(ps: readonly Point3[]): Point3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of ps) {
    x += p.x;
    y += p.y;
    z += p.z;
  }
  const n = ps.length || 1;
  return { x: x / n, y: y / n, z: z / n };
}

// ── picking ──────────────────────────────────────────────────────────────────

export interface SubobjectHit {
  readonly kind: SubobjectKind;
  readonly index: number;
  /** Depth of the point under the cursor. Smaller is nearer the camera. */
  readonly depth: number;
}

/**
 * The smallest thing first.
 *
 * A vertex lies ON an edge which lies ON a face, so all three are at the same
 * depth under the cursor and ordering by depth alone would be a coin flip
 * between them. Ordering by SIZE is the rule every modeller uses and the one a
 * drafter can predict: the first Ctrl+click gives the most specific thing the
 * cursor is on, and the cycle widens from there.
 */
const KIND_ORDER: Record<SubobjectKind, number> = { vertex: 0, edge: 1, face: 2 };

/**
 * The cycling order, as a comparator.
 *
 * Exported because the pane merges the candidates from every solid under the
 * cursor into ONE stack — "where they overlap" is a question about the scene,
 * not about one body — and a second sort written there would be a second opinion
 * about what comes first.
 */
export const compareSubobjectHits = (
  a: { kind: SubobjectKind; depth: number },
  b: { kind: SubobjectKind; depth: number },
): number => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.depth - b.depth;

/** Distance from a screen point to a screen segment. Shared with `edgePick`. */
export function distToSegment(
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
 * The depth at which a screen point meets a projected polygon, or null when it
 * is outside it.
 *
 * Fan-triangulated and solved by barycentric weights, which is EXACT under the
 * parallel projection §16.5 makes the drafting mode: a plane's depth is affine
 * in screen position there, so interpolating the corners' depths gives the depth
 * of the point on the face and not an approximation of it. Taking the face's
 * centroid depth instead would put a large face in front of a small one it is
 * behind, which is the whole question a cycle in depth order is answering.
 */
export function depthInPolygon(poly: readonly Projected[], at: { x: number; y: number }): number | null {
  for (let i = 1; i + 1 < poly.length; i++) {
    const a = poly[0];
    const b = poly[i];
    const c = poly[i + 1];
    const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(det) < 1e-12) continue;
    const wa = ((b.y - c.y) * (at.x - c.x) + (c.x - b.x) * (at.y - c.y)) / det;
    const wb = ((c.y - a.y) * (at.x - c.x) + (a.x - c.x) * (at.y - c.y)) / det;
    const wc = 1 - wa - wb;
    if (wa < 0 || wb < 0 || wc < 0) continue;
    return wa * a.depth + wb * b.depth + wc * c.depth;
  }
  return null;
}

/**
 * Every subobject under `at`, in cycling order.
 *
 * **A face picks by its INTERIOR**, which is the one place this deliberately
 * differs from `pick3d` — that module picks entities by their EDGES in every
 * visual style, on the grounds that the same click must mean the same thing
 * whatever §16.7 style is current. A face is an AREA, and §16.13 asks for it to
 * be pushed: a drafter pointing at the middle of a wall to push it is pointing
 * at the face, and answering "there is nothing there" in Wireframe would make
 * the feature depend on the style after all.
 */
export function pickSubobjects(
  topo: SolidTopology,
  project: Projector,
  at: { x: number; y: number },
  pickboxPx: number,
): SubobjectHit[] {
  const screen = topo.points.map(project);
  const hits: SubobjectHit[] = [];

  topo.vertices.forEach((v, i) => {
    const s = screen[v];
    if (Math.hypot(at.x - s.x, at.y - s.y) <= pickboxPx) {
      hits.push({ kind: "vertex", index: i, depth: s.depth });
    }
  });

  topo.edges.forEach((e, i) => {
    const a = screen[e.a];
    const b = screen[e.b];
    if (distToSegment(at, a, b) <= pickboxPx) {
      // The depth at the NEAREST point of the segment, as `pick3d` measures it:
      // an edge running away from the camera is nearer at one end than the other.
      const t = paramOnSegment(at, a, b);
      hits.push({ kind: "edge", index: i, depth: a.depth + (b.depth - a.depth) * t });
    }
  });

  topo.faces.forEach((f, i) => {
    let best = Infinity;
    for (const poly of f.polys) {
      const d = depthInPolygon(
        poly.map((p) => screen[p]),
        at,
      );
      if (d !== null && d < best) best = d;
    }
    if (best < Infinity) hits.push({ kind: "face", index: i, depth: best });
  });

  return hits.sort(compareSubobjectHits);
}

/** Where on a screen segment a screen point is nearest, as 0..1. Shared with `edgePick`. */
export function paramOnSegment(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return 0;
  return Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
}

export const subobjectKey = (h: { kind: SubobjectKind; index: number }): string =>
  `${h.kind}:${h.index}`;

/**
 * The next subobject in a cycle of overlapping ones (spec.md §16.13, §3.2).
 *
 * `seen` is what the cycle has already offered. Exhausting the stack starts it
 * over rather than selecting nothing, which is the rule `cycle3d` already
 * follows for whole entities — repeated Ctrl+clicks are a carousel, not a
 * dead end.
 */
export function cycleSubobject<T extends { kind: SubobjectKind; index: number }>(
  hits: readonly T[],
  seen: ReadonlySet<string>,
  /**
   * How a candidate is remembered. Defaulted to the kind and index, which is
   * enough within ONE body — the pane, which merges several, adds the entity id
   * so that two solids' first faces are not one entry.
   */
  key: (h: T) => string = subobjectKey,
): T | null {
  if (!hits.length) return null;
  return hits.find((h) => !seen.has(key(h))) ?? hits[0];
}

// ── what a subobject is, to a gizmo and to an edit ───────────────────────────

/** The points an edit MOVES, as indices into the topology. */
export function subobjectPoints(
  topo: SolidTopology,
  kind: SubobjectKind,
  index: number,
): number[] | null {
  if (kind === "face") {
    const f = topo.faces[index];
    return f ? [...f.points] : null;
  }
  if (kind === "edge") {
    const e = topo.edges[index];
    return e ? [e.a, e.b] : null;
  }
  const v = topo.vertices[index];
  return v === undefined ? null : [v];
}

/**
 * Where a gizmo aligned to this subobject sits, and which way it points —
 * §16.13's "it can be repositioned and re-oriented to align with a face or an
 * edge", which is the half of the gizmo that was waiting on this module.
 *
 * A VERTEX keeps the WORLD frame, and that is a statement rather than a
 * fallback: a point has a position and no direction at all, so any frame given
 * to it would be invented. The world axes are the ones a drafter can predict.
 */
export function subobjectAnchor(
  topo: SolidTopology,
  kind: SubobjectKind,
  index: number,
): { origin: Point3; frame: GizmoFrame } | null {
  if (kind === "face") {
    const f = topo.faces[index];
    return f ? { origin: f.centroid, frame: frameFromNormal(f.normal) } : null;
  }
  if (kind === "edge") {
    const e = topo.edges[index];
    if (!e) return null;
    const a = topo.points[e.a];
    const b = topo.points[e.b];
    return {
      origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 },
      frame: frameFromDirection(sub(b, a)),
    };
  }
  const v = topo.vertices[index];
  return v === undefined ? null : { origin: topo.points[v], frame: WORLD_FRAME };
}

/** What a selected subobject draws as: segments, and the points to mark. */
export function subobjectHighlight(
  topo: SolidTopology,
  kind: SubobjectKind,
  index: number,
): { segments: [Point3, Point3][]; points: Point3[] } {
  if (kind === "face") {
    const f = topo.faces[index];
    if (!f) return { segments: [], points: [] };
    // The OUTLINE, not every member polygon's edges: a merged face drawn with
    // its internal seams is the tessellation showing through the one place the
    // grouping exists to hide it.
    return {
      segments: f.boundary.map(([a, b]) => [topo.points[a], topo.points[b]] as [Point3, Point3]),
      points: [],
    };
  }
  if (kind === "edge") {
    const e = topo.edges[index];
    if (!e) return { segments: [], points: [] };
    return { segments: [[topo.points[e.a], topo.points[e.b]]], points: [] };
  }
  const v = topo.vertices[index];
  return { segments: [], points: v === undefined ? [] : [topo.points[v]] };
}

/**
 * Find the subobject of `kind` whose points are exactly `wanted`.
 *
 * **What keeps a subobject selected across an edit**, and it is an exact lookup
 * rather than a nearest match: an edit produces the moved points itself, so the
 * numbers being searched for are the very numbers that were written. A face that
 * has MERGED with a neighbour — pushed until the two are coplanar — matches
 * nothing and the selection is reported as gone, which is true.
 */
export function refindSubobject(
  topo: SolidTopology,
  kind: SubobjectKind,
  wanted: readonly Point3[],
): number | null {
  const target = [...wanted].map(weldKey).sort().join(";");
  const count = kind === "face" ? topo.faces.length : kind === "edge" ? topo.edges.length : topo.vertices.length;
  for (let i = 0; i < count; i++) {
    const ids = subobjectPoints(topo, kind, i);
    if (!ids || ids.length !== wanted.length) continue;
    if (ids.map((k) => weldKey(topo.points[k])).sort().join(";") === target) return i;
  }
  return null;
}
