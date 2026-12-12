import {
  chamferMesh,
  edgesOfFace,
  EDGELESS_SOLIDS,
  facesOfEdge,
  KNOWN_UNFILLETABLE,
  MESH_BODIES,
  taggedSolidMesh,
  tolerance,
  type RefusalKey,
  type Tolerance,
} from "@amalgative/geometry-kernel";
import { fromKernelFrame, toKernelSolid } from "./fillet";
/** Re-exported: it moved to `fillet.ts` so both operations read one answer. */
export { kernelFrameShift } from "./fillet";
import { applyTilt, featureEdges, meshFaces, type ChamferParams, type MeshCache, type Point3, type SolidPrimitive } from "./solid";
import type { Entity, SolidEntity } from "./entity";
import { solidKindTermOf, type SolidKindTerm } from "./solidKindTerm";

/**
 * §16.13's CHAMFER on a solid — bevelling edges flat, evaluated by the geometry
 * kernel's `chamferMesh`.
 *
 * ⚠⚠ **`fillet.ts`'s stance, copied: Draft decides WHETHER, the kernel computes
 * WHAT.** What Draft can answer from the kind alone — a mesh body, a body with no
 * edge, a kind the kernel has never been handed — is answered here before the
 * kernel is asked anything, and every refusal the kernel DOES make is mapped onto
 * Draft's own catalogue sentence rather than surfaced raw.
 *
 * ⚠⚠ **The selection is the kernel's, by ID, never by geometry.** A drafter's pick
 * becomes a kernel `EdgeId` by asking which of the kernel's own TAGGED segments
 * (`taggedSolidMesh().edges`) it lies on — for a rim, which circle those segments
 * are inscribed in — and a face becomes a `FaceId` by the kernel's `facesOfEdge`.
 * No pick compares normals or centroids: the ids are the kernel's names for its
 * own faces, and they do not depend on the tessellation tolerance.
 *
 * ## ⚠⚠ The wedge is NOT in Draft's frame, and fillet's result shows it
 *
 * The kernel builds a wedge with its corner at the origin — x in [0, L], y in
 * [0, W] — and Draft's wedge is CENTRED on its base point like every other
 * prism. Measured on 2026-10-03 by comparing the corner sets of
 * `taggedSolidMesh` and Draft's own `solidFaces` for each kind: box, pyramid,
 * frustum and extrusion agree exactly; the wedge is off by (L/2, W/2). So every
 * kernel position is mapped by `fromKernelFrame` before Draft sees it.
 * ⚠ `filletSolidMesh` did not do this, so a filleted wedge landed half a length
 * and half a width away from the wedge it replaced. The map now lives in
 * `fillet.ts` and both read it — and FILLET's census found a second kind,
 * the revolution, which the kernel stands upright where Draft lays it down.
 *
 * ## ⚠⚠ Round edges (2026-10-27): a rim is ONE edge drawn as many segments
 *
 * The public kernel (`ea9a1c7`) chamfers the RIMS of a cylinder, a cone and a
 * revolution: a corner of the meridian profile, cut straight and revolved. Faces
 * are `-z`, `+z` and `side` (cylinder, cone) or `s{i}` (revolution segment
 * `i → i+1`); rims are `-z`/`+z` and `r{i}`. Three things a flat-faced body never
 * asked of this file follow from a rim being a CIRCLE the kernel hands over as a
 * polygon of segments that all carry the same id:
 *
 * - **The tessellation matters now** (`toleranceFor`): a rim's polygon is the only
 *   approximation, so its sector count is fixed relative to the body's own radius
 *   — scale-invariant, as `meshTolerance` makes a fillet's.
 * - **A pick is matched to the CIRCLE, not the polygon** (`edgeAtPoint`): Draft
 *   draws a rim at ITS display tolerance, a polygon inscribed in the same circle
 *   with other corners, so a point on a drawn rim can lie well inside the
 *   kernel's polygon. And every kernel segment ends where the next of the SAME
 *   rim begins — which the corner rule, written for boxes, would have called a
 *   corner almost everywhere along it.
 * - **MIRROR re-finds names by what a reflection keeps** (`mirroredChamferSelection`):
 *   a rim's first segment is not where the mirrored rim's first segment is.
 *
 * ⚠ The kernel pinned before the switch (`83a6704`) refuses every round edge as a
 * gap (`filletSolidNotPrimitive`), and that refusal is still mapped onto Draft's
 * sentence here — nothing in this file pre-refuses a round kind.
 */

/** Why a solid's edges cannot be chamfered, as a catalogue key Draft owns. */
export type ChamferRefusal =
  /** A boolean, fillet, chamfer or import: its parameters went into its mesh. */
  | { readonly key: "chamferSolid.refuse.isMesh" }
  /** A sphere or torus: smooth all over — never, not "not yet". */
  | { readonly key: "chamferSolid.refuse.hasNoEdge"; readonly kind: SolidKindTerm }
  /**
   * A gap: sweep, loft, a tapered or sheared extrusion — and, on a kernel that
   * cannot chamfer round edges (`kernelChamfersRoundEdges`), a cylinder, cone or
   * revolution too. ⚠ `kind` is a TERM, said through `solidKindName` — never the id.
   */
  | { readonly key: "chamferSolid.refuse.notPrimitive"; readonly kind: SolidKindTerm }
  /**
   * ⚠ `fillet.ts`'s note on its own `unknownKind` applies: this covers a kind the
   * kernel has never seen AND a kind Draft could not convert (a solid read with
   * its geometry missing). Both are drift, and the sentence says neither.
   */
  | { readonly key: "chamferSolid.refuse.unknownKind"; readonly kind: SolidKindTerm }
  /** An extrusion whose profile turns inward: a chamfer there ADDS material. */
  | { readonly key: "chamferSolid.refuse.concave" }
  /**
   * A revolution's INSIDE rim — a corner where its section turns inward. The same
   * kernel refusal as `concave`, and its own sentence: `concave`'s names an
   * extrusion, and is said of a whole solid, where this is said of one rim of a
   * solid whose other rims may bevel.
   */
  | { readonly key: "chamferSolid.refuse.concaveRim" }
  /** An edge that does not border the base face, or a name the body does not have. */
  | { readonly key: "chamferSolid.refuse.edgeNotOnBase" }
  | { readonly key: "chamferSolid.refuse.noEdge" }
  /** The bevel would swallow a whole face — the distances stopped describing a chamfer. */
  | { readonly key: "chamferSolid.refuse.tooLarge"; readonly dBase: number; readonly dOther: number }
  | { readonly key: "chamferSolid.refuse.distanceNotPositive" };

/**
 * The kernel's refusal keys, mapped onto Draft's.
 *
 * ⚠⚠ Keyed by the kernel's own `RefusalKey` union, as `fillet.ts`'s table is and
 * for its reason: a renamed kernel key is a BUILD error here rather than a
 * refusal that silently falls through to `unknownKind`. And as there, there is
 * no default — an unmapped key IS drift, and is reported as `unknownKind`.
 */
const KERNEL_REFUSALS: Partial<Record<RefusalKey, ChamferRefusal["key"]>> = {
  "geometry.refuse.filletSolidIsMesh": "chamferSolid.refuse.isMesh",
  "geometry.refuse.filletSolidNotPrimitive": "chamferSolid.refuse.notPrimitive",
  "geometry.refuse.filletSolidHasNoEdge": "chamferSolid.refuse.hasNoEdge",
  "geometry.refuse.filletSolidUnknownKind": "chamferSolid.refuse.unknownKind",
  "geometry.refuse.filletConcaveEdgeUnsupported": "chamferSolid.refuse.concave",
  "geometry.refuse.filletEdgeNotFound": "chamferSolid.refuse.edgeNotOnBase",
  "geometry.refuse.filletEdgeNotSelected": "chamferSolid.refuse.noEdge",
  "geometry.refuse.filletWouldSelfIntersect": "chamferSolid.refuse.tooLarge",
  "geometry.refuse.filletRadiusNotPositive": "chamferSolid.refuse.distanceNotPositive",
};

/**
 * A kernel refusal as Draft's, for the solid `p` — with the distances `d` when
 * the call that was refused had any.
 *
 * ⚠⚠ **No distances, no `tooLarge`.** `d` defaulted to `NaN` until 2026-10-20,
 * so a "would cut a whole face away" refusal from a call made WITHOUT distances
 * would have quoted *"A chamfer of NaN on the base surface…"* — FILLETSOLID's
 * `NaN` defect, waiting. No call reaches it today (the kernel says it only from
 * `chamferMesh`, which is always handed both), so it is made unrepresentable
 * rather than tested for: a sentence about distances nobody gave is a refusal
 * this build cannot explain, which is what `unknownKind` reports.
 */
export function mapChamferRefusal(
  r: { key?: unknown },
  p: SolidPrimitive,
  d?: { readonly dBase: number; readonly dOther: number },
): ChamferRefusal {
  // ⚠ The cast is at the boundary, where the value really is an unknown string.
  const mapped = KERNEL_REFUSALS[String(r.key ?? "") as RefusalKey];
  switch (mapped) {
    case "chamferSolid.refuse.notPrimitive":
    case "chamferSolid.refuse.hasNoEdge":
      // ⚠ Draft's TERM, not the kernel's "chamfered cylinder": the sentence is
      // Draft's and says which of the drafter's solids it means — and a tapered
      // extrusion is named as one (`solidKindTermOf`), as the kernel names it.
      return { key: mapped, kind: solidKindTermOf(p) };
    case "chamferSolid.refuse.tooLarge":
      return d
        ? { key: mapped, dBase: d.dBase, dOther: d.dOther }
        : { key: "chamferSolid.refuse.unknownKind", kind: solidKindTermOf(p) };
    case "chamferSolid.refuse.unknownKind":
    case undefined:
      return { key: "chamferSolid.refuse.unknownKind", kind: solidKindTermOf(p) };
    case "chamferSolid.refuse.concave":
      // ⚠ A revolution's inside RIM, not "this extrusion's profile": the kernel
      // says one key for both, and only the kind tells them apart.
      return p.kind === "revolution" ? { key: "chamferSolid.refuse.concaveRim" } : { key: mapped };
    default:
      return { key: mapped };
  }
}

type KernelSolid = NonNullable<ReturnType<typeof toKernelSolid>>;

/**
 * The tolerance a flat-faced body is chamfered at.
 *
 * ⚠ Its tessellation half is IRRELEVANT to a flat-faced body and that is why it
 * is a constant there: one polygon per face whatever the tolerance, and the ids
 * are documented as stable across it. The modelling half is the kernel's own
 * floor; the kernel scales its clip epsilon with the model. A ROUND body is not
 * flat-faced, and gets `toleranceFor`'s instead.
 */
const TOL: Tolerance = (() => {
  const t = tolerance(1e-9, 1e-3);
  if (!t.ok) throw new Error("chamfer: the fixed tolerance was refused");
  return t.value;
})();

/** The kinds whose edges are RIMS — circles about an axis — when the kernel chamfers them. */
const ROUND_KINDS: ReadonlySet<string> = new Set(["cylinder", "cone", "revolution"]);

/**
 * How many sectors a round body's rims are cut into: 5° each.
 *
 * ⚠⚠ **A COUNT, not a length, and that is a safety property** — `meshTolerance`'s
 * argument in `fillet.ts`, made again. The kernel's own `1e-3` above, applied to
 * a round body, gave 158 sectors to a 5-unit cylinder, 1,571 to a 500-unit one
 * and the kernel's cap of 4,096 to a tank drawn in millimetres — a mesh that is
 * stored in the file, compared vertex by vertex on OPEN and rebuilt on every
 * hover of a source edit. Relative to the body's own radius the count cannot run
 * away, and a chamfered cylinder looks equally round at every size.
 *
 * ⚠ EVEN on purpose: MIRROR reflects a revolution across a plane through its axis
 * (`mirrorPrimitive`), which maps an even ring of sectors onto itself.
 */
export const ROUND_SECTORS = 72;

/**
 * The tolerance `p` is chamfered at: `TOL`, or — for a round body — the
 * tessellation that cuts its widest rim into `ROUND_SECTORS`.
 *
 * ⚠ The kernel's rule is `n = ⌈π / acos(1 − t/ρ)⌉`, so `t = ρ(1 − cos(π/(N − ½)))`
 * lands HALF a sector inside `N` and rounds up to it, whichever way the last bit
 * of `acos` falls. Null when the body has no usable radius (a solid read with its
 * geometry missing), which `kernelSolidFor` reports as `unknownKind`.
 */
function toleranceFor(solid: KernelSolid): Tolerance | null {
  if (!ROUND_KINDS.has(solid.kind)) return TOL;
  const rho =
    solid.kind === "cylinder"
      ? solid.radius
      : solid.kind === "cone"
        ? Math.max(solid.radius, solid.topRadius)
        : solid.kind === "revolution"
          ? solid.section.reduce((m, q) => Math.max(m, q.rho), -Infinity)
          : NaN;
  const t = tolerance(TOL.modelling, rho * (1 - Math.cos(Math.PI / (ROUND_SECTORS - 0.5))));
  return t.ok ? t.value : null;
}

/**
 * Whether the INSTALLED kernel bevels a round edge — asked of it once, with a
 * cylinder's top rim, and remembered.
 *
 * ⚠⚠ **A question about the dependency, asked of the dependency.** The kernel
 * pinned before the switch to the public one (`83a6704`) refuses every rim as a
 * gap, and `ea9a1c7` bevels it; Draft says which solids CAN be chamfered in the
 * gap sentence (`chamferRefusalMessage`), and that list must be true of the
 * kernel actually installed — a list that named cylinders while the kernel
 * refused them would contradict the refusal it ends. ⚠ After the switch this is
 * always true and the old-kernel sentence is never said.
 */
export function kernelChamfersRoundEdges(): boolean {
  roundEdges ??= chamferMesh({ kind: "cylinder", radius: 1, height: 1 }, { base: "+z", edges: ["+z"] }, 0.1, 0.1, TOL).ok;
  return roundEdges;
}
let roundEdges: boolean | undefined;

/**
 * Draft's solid as the kernel's, or why it cannot be chamfered — decided from the
 * KIND, before any geometry is asked for.
 */
function kernelSolidFor(
  p: SolidPrimitive,
): { ok: true; solid: KernelSolid; tol: Tolerance } | { ok: false; refusal: ChamferRefusal } {
  /**
   * ⚠ `chamfer` is Draft's kind, and was not on the kernel's `MESH_BODIES` until
   * the public kernel (`ea9a1c7`) put it there — so it is named beside it rather
   * than left to fall through to `unknownKind` on the kernel pinned before: a
   * chamfered body chamfered again is a MESH question, not drift.
   */
  if ((MESH_BODIES as readonly string[]).includes(p.kind) || p.kind === "chamfer") {
    return { ok: false, refusal: { key: "chamferSolid.refuse.isMesh" } };
  }
  if ((EDGELESS_SOLIDS as readonly string[]).includes(p.kind)) {
    return { ok: false, refusal: { key: "chamferSolid.refuse.hasNoEdge", kind: solidKindTermOf(p) } };
  }
  const solid = toKernelSolid(p);
  if (solid) {
    const tol = toleranceFor(solid);
    return tol ? { ok: true, solid, tol } : { ok: false, refusal: { key: "chamferSolid.refuse.unknownKind", kind: solidKindTermOf(p) } };
  }
  // A kind Draft cannot hand over. The kernel's own gap list says which of
  // those is a GAP; anything else is drift.
  if ((KNOWN_UNFILLETABLE as readonly string[]).includes(p.kind)) {
    return { ok: false, refusal: { key: "chamferSolid.refuse.notPrimitive", kind: solidKindTermOf(p) } };
  }
  return { ok: false, refusal: { key: "chamferSolid.refuse.unknownKind", kind: solidKindTermOf(p) } };
}

/** A solid's chamferable topology, in DRAFT's local frame. */
export interface ChamferTopology {
  readonly positions: readonly Point3[];
  readonly triangles: readonly (readonly [number, number, number])[];
  /** `faceOf[t]` is the kernel `FaceId` of triangle `t`. */
  readonly faceOf: readonly string[];
  /** Every edge as the kernel names it, with its segment. */
  readonly edges: readonly { readonly id: string; readonly segment: readonly [number, number] }[];
}

const inDraftFrame = (ps: readonly Point3[], p: SolidPrimitive): Point3[] => ps.map((q) => fromKernelFrame(p, q));

export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: ChamferRefusal };

/**
 * The solid's faces and edges as the kernel names them — what a picker maps a
 * pick onto, and the answer to "can this solid be chamfered at all", asked
 * BEFORE any prompt that could not succeed.
 */
export function chamferTopology(p: SolidPrimitive): Outcome<ChamferTopology> {
  const hit = topologies.get(p);
  if (hit) return hit;
  const k = kernelSolidFor(p);
  const made: Outcome<ChamferTopology> = !k.ok
    ? k
    : (() => {
        const tagged = taggedSolidMesh(k.solid, k.tol);
        if (!tagged.ok) return { ok: false, refusal: mapChamferRefusal(tagged.refusal, p) };
        const { mesh, faceOf, edges } = tagged.value;
        return { ok: true, value: { positions: inDraftFrame(mesh.positions, p), triangles: mesh.triangles, faceOf, edges } };
      })();
  topologies.set(p, made);
  return made;
}

/**
 * Topologies by primitive — `edgePick.ts`'s cache, for its reason: a primitive is
 * REPLACED when a solid changes, never edited in place, so a changed body is a new
 * key and the stale one is collected with it.
 *
 * ⚠ Needed since round bodies: CHAMFERSOLID's hover asks for the topology of every
 * pickable solid on every mouse move, and a revolution of a 120-point section is
 * 8,714 corners — 22 ms to build, each move, each solid (measured 2026-10-27).
 */
const topologies = new WeakMap<SolidPrimitive, Outcome<ChamferTopology>>();

/** The two faces an edge separates — what Next cycles between. */
export function facesOfChamferEdge(p: SolidPrimitive, edge: string): Outcome<readonly [string, string]> {
  const k = kernelSolidFor(p);
  if (!k.ok) return k;
  const r = facesOfEdge(k.solid, edge, k.tol);
  return r.ok ? { ok: true, value: r.value } : { ok: false, refusal: mapChamferRefusal(r.refusal, p) };
}

/** Every edge bordering a face — what Loop selects. */
export function edgesOfChamferFace(p: SolidPrimitive, face: string): Outcome<readonly string[]> {
  const k = kernelSolidFor(p);
  if (!k.ok) return k;
  const r = edgesOfFace(k.solid, face, k.tol);
  return r.ok ? { ok: true, value: r.value } : { ok: false, refusal: mapChamferRefusal(r.refusal, p) };
}

export interface ChamferResult {
  /** The bevelled body, in Draft's local frame, as `MeshCache`. */
  readonly mesh: MeshCache;
  /** Enclosed volume, from the mesh. */
  readonly volume: number;
  /** The kernel's answer for the chamfered body's faces and edges. */
  readonly topology: ChamferTopology;
}

/**
 * The solid `p` with `edges` of face `base` bevelled — `dBase` across the base
 * face, `dOther` across each edge's other face.
 *
 * ⚠ Distances are checked HERE first: a non-positive one is a sentence Draft can
 * say with no kernel present, and the kernel's own check stays mapped behind it.
 */
export function chamferSolidMesh(
  p: SolidPrimitive,
  base: string,
  edges: readonly string[] | "loop",
  dBase: number,
  dOther: number,
): Outcome<ChamferResult> {
  if (!(dBase > 0) || !(dOther > 0) || !Number.isFinite(dBase) || !Number.isFinite(dOther)) {
    return { ok: false, refusal: { key: "chamferSolid.refuse.distanceNotPositive" } };
  }
  const k = kernelSolidFor(p);
  if (!k.ok) return k;
  const r = chamferMesh(k.solid, { base, edges }, dBase, dOther, k.tol);
  if (!r.ok) return { ok: false, refusal: mapChamferRefusal(r.refusal, p, { dBase, dOther }) };
  const positions = inDraftFrame(r.value.mesh.positions, p);
  const mesh = flatten(positions, r.value.mesh.triangles);
  return {
    ok: true,
    value: {
      mesh,
      volume: meshVolume(mesh),
      topology: { positions, triangles: r.value.mesh.triangles, faceOf: r.value.faceOf, edges: r.value.edges },
    },
  };
}

function flatten(positions: readonly Point3[], triangles: readonly (readonly [number, number, number])[]): MeshCache {
  const verts: number[] = [];
  for (const q of positions) verts.push(q.x, q.y, q.z);
  const tris: number[] = [];
  for (const t of triangles) tris.push(t[0], t[1], t[2]);
  return { verts, tris };
}

/** The volume a closed, outward-wound mesh encloses (divergence theorem). */
export function meshVolume(m: MeshCache): number {
  let six = 0;
  const v = (i: number) => [m.verts[i * 3], m.verts[i * 3 + 1], m.verts[i * 3 + 2]] as const;
  for (let t = 0; t + 2 < m.tris.length; t += 3) {
    const [ax, ay, az] = v(m.tris[t]);
    const [bx, by, bz] = v(m.tris[t + 1]);
    const [cx, cy, cz] = v(m.tris[t + 2]);
    six += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

// ── World frame: what a pick is in, and what a highlight is drawn in ─────────

/** A point of the solid's LOCAL frame, where the solid stands in the world. */
export function localToWorld(e: SolidEntity, q: Point3): Point3 {
  const baseZ = e.elevation ?? 0;
  const [[w]] = applyTilt(
    meshFaces({ verts: [q.x, q.y, q.z], tris: [0, 0, 0] }, e.at, baseZ, e.rotation ?? 0),
    e.at,
    baseZ,
    e.tilt,
  );
  return w;
}

const segmentDistance = (p: Point3, a: Point3, b: Point3): { d: number; t: number } => {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const len2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / len2)) : 0;
  const q = { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t };
  return { d: Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), t };
};

/** What a world point picks on one solid: an edge, a corner, or nothing. */
export type EdgePick =
  | { readonly kind: "edge"; readonly id: string; readonly distance: number }
  /** On two or more edges at once — a corner says nothing about which. */
  | { readonly kind: "corner"; readonly distance: number }
  | { readonly kind: "none" };

/** A round solid's rim: the circle its kernel segments are inscribed in, in Draft's LOCAL frame. */
interface RimCircle {
  readonly id: string;
  readonly centre: Point3;
  /** A unit vector along the solid's axis. */
  readonly axis: Point3;
  readonly radius: number;
}

/**
 * The rims of a round solid, from its kernel topology — or empty for any other kind.
 *
 * ⚠ The axis is the KIND's, in Draft's frame: local Z for a cylinder and a cone,
 * local X for a revolution, which the kernel stands upright on its own Z and
 * `fromKernelFrame` lays back down. Each rim's centre is the mean of its polygon's
 * corners, which a regular polygon puts on the axis; its radius is a corner's
 * distance from that centre, since every corner the kernel makes lies ON the circle.
 */
function rimCircles(kind: string, topo: ChamferTopology): RimCircle[] {
  if (!ROUND_KINDS.has(kind)) return [];
  const axis = kind === "revolution" ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const corners = new Map<string, Set<number>>();
  for (const edge of topo.edges) {
    const set = corners.get(edge.id) ?? new Set<number>();
    set.add(edge.segment[0]).add(edge.segment[1]);
    corners.set(edge.id, set);
  }
  const out: RimCircle[] = [];
  for (const [id, set] of corners) {
    const ps = [...set].map((i) => topo.positions[i]);
    const centre = {
      x: ps.reduce((s, q) => s + q.x, 0) / ps.length,
      y: ps.reduce((s, q) => s + q.y, 0) / ps.length,
      z: ps.reduce((s, q) => s + q.z, 0) / ps.length,
    };
    out.push({ id, centre, axis, radius: ps.reduce((s, q) => s + dist3(q, centre), 0) / ps.length });
  }
  return out;
}

/**
 * How far INSIDE its circle a point on a drawn rim can lie: the sagitta of the
 * coarsest polygon Draft ever draws a circle as (`circleSegments`' floor of 8).
 */
const DRAWN_SAG = 1 - Math.cos(Math.PI / 8);

/**
 * How far a WORLD point is from a rim, or null when it is further than `tol`.
 *
 * ⚠⚠ **Inward by up to the drawn polygon's sag is ON the rim.** Draft draws a rim
 * as a polygon inscribed in the circle at ITS display tolerance — the 3D pane's
 * changes with the zoom, a Ctrl+clicked edge's was the pane's at the time — and
 * the pane hands a pick as the point ON the drawn segment under the cursor
 * (`pickSolidEdge`). That point lies inside the circle by as much as the drawn
 * polygon's sag, which on a cylinder far from the camera is more than the pick
 * tolerance — measured against the kernel's own segments, such a click on the
 * rim found nothing there. Outward, and along the axis, the tolerance is `tol`.
 */
function rimDistance(e: SolidEntity, rim: RimCircle, world: Point3, tol: number): number | null {
  const c = localToWorld(e, rim.centre);
  const tip = localToWorld(e, { x: rim.centre.x + rim.axis.x, y: rim.centre.y + rim.axis.y, z: rim.centre.z + rim.axis.z });
  const len = dist3(tip, c);
  const a = { x: (tip.x - c.x) / len, y: (tip.y - c.y) / len, z: (tip.z - c.z) / len };
  const v = { x: world.x - c.x, y: world.y - c.y, z: world.z - c.z };
  const along = v.x * a.x + v.y * a.y + v.z * a.z;
  const radial = Math.hypot(v.x - along * a.x, v.y - along * a.y, v.z - along * a.z);
  const out = radial - rim.radius;
  const off = out >= 0 ? out : Math.max(0, -out - rim.radius * DRAWN_SAG);
  const d = Math.hypot(along, off);
  return d <= tol ? d : null;
}

/**
 * The kernel edge a WORLD point lies on, within `tol`.
 *
 * ⚠⚠ **Matched against the kernel's own tagged segments**, transformed to where
 * the solid stands — so a hit IS an `EdgeId`, as `taggedSolidMesh` intends.
 * A point within `tol` of an edge's END is on every edge meeting at that corner,
 * and is reported as a corner rather than resolved by whichever edge happens to
 * be listed first.
 *
 * ⚠⚠ **A round solid's rims are matched as CIRCLES** (`rimDistance`), never as
 * their segments: a rim has no corner — its segments end only at the next of the
 * same rim — and the rim Draft draws is not the kernel's polygon. Nearest rim wins.
 */
export function edgeAtPoint(e: SolidEntity, topo: ChamferTopology, world: Point3, tol: number): EdgePick {
  const rims = rimCircles(e.primitive.kind, topo);
  if (rims.length) {
    let near: { id: string; d: number } | null = null;
    for (const rim of rims) {
      const d = rimDistance(e, rim, world, tol);
      if (d !== null && (!near || d < near.d)) near = { id: rim.id, d };
    }
    return near ? { kind: "edge", id: near.id, distance: near.d } : { kind: "none" };
  }
  const pts = topo.positions.map((q) => localToWorld(e, q));
  let best: { id: string; d: number; nearEnd: boolean } | null = null;
  for (const edge of topo.edges) {
    const a = pts[edge.segment[0]];
    const b = pts[edge.segment[1]];
    const { d } = segmentDistance(world, a, b);
    if (d > tol) continue;
    const nearEnd =
      Math.hypot(world.x - a.x, world.y - a.y, world.z - a.z) <= tol ||
      Math.hypot(world.x - b.x, world.y - b.y, world.z - b.z) <= tol;
    if (!best || d < best.d) best = { id: edge.id, d, nearEnd };
  }
  if (!best) return { kind: "none" };
  if (best.nearEnd) return { kind: "corner", distance: best.d };
  return { kind: "edge", id: best.id, distance: best.d };
}

/**
 * One edge's segments in the world, for a highlight — EVERY one carrying its id.
 *
 * ⚠ A box edge is one segment and a rim is a ring of them: the first segment
 * found, which was all this drew while every edge was a box's, is a 5° sliver
 * of a rim.
 */
export function edgeInWorld(e: SolidEntity, topo: ChamferTopology, id: string): [Point3, Point3][] {
  return topo.edges
    .filter((x) => x.id === id)
    .map((x) => [localToWorld(e, topo.positions[x.segment[0]]), localToWorld(e, topo.positions[x.segment[1]])]);
}

/**
 * A face's OUTLINE in the world — the edges used by exactly one of its own
 * triangles — for highlighting the base surface.
 *
 * ⚠ The face is chosen by the kernel's `faceOf` tag, not by any test on its
 * normal: two coplanar faces stay two faces here, as they are to the kernel.
 */
export function faceOutlineInWorld(e: SolidEntity, topo: ChamferTopology, face: string): [Point3, Point3][] {
  const count = new Map<string, [number, number]>();
  const seen = new Map<string, number>();
  topo.triangles.forEach((tri, t) => {
    if (topo.faceOf[t] !== face) return;
    for (let i = 0; i < 3; i++) {
      const a = tri[i];
      const b = tri[(i + 1) % 3];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
      count.set(k, [a, b]);
    }
  });
  const out: [Point3, Point3][] = [];
  for (const [k, n] of seen) {
    if (n !== 1) continue;
    const [a, b] = count.get(k)!;
    out.push([localToWorld(e, topo.positions[a]), localToWorld(e, topo.positions[b])]);
  }
  return out;
}

/**
 * The chamfered body's plan silhouette in its LOCAL plan frame — what
 * `ChamferParams.plan` caches.
 *
 * ⚠ Local, UNROTATED: `solidFootprint` turns a cached plan by the entity's
 * `rotation` itself (`toWorld(at, rotation, loop)`), so a plan derived from the
 * already-rotated world faces would be turned twice.
 */
export function chamferPlan(mesh: MeshCache): { x: number; y: number }[][] {
  const local = meshFaces(mesh, { x: 0, y: 0 }, 0, 0);
  return featureEdges(local, { x: 0, y: 0, z: 1 }).map((edge) => edge.map((q) => ({ x: q.x, y: q.y })));
}

// ── Following the source (decided 2026-10-20) ───────────────────────────────

/**
 * The source's faces as the kernel names them, sorted — what
 * `ChamferParams.sourceFaces` records — or null when it cannot be chamfered.
 */
export function chamferFaceSet(p: SolidPrimitive): string[] | null {
  const topo = chamferTopology(p);
  return topo.ok ? [...new Set(topo.value.faceOf)].sort() : null;
}

const sameFaces = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((f, i) => f === b[i]);

/** Why a chamfer did, or did not, follow its source. */
export type ChamferFollow =
  | { readonly kind: "follows"; readonly mesh: MeshCache }
  /** Made before the record existed, or its record distrusted on OPEN. */
  | { readonly kind: "unrecorded" }
  /** The source has different faces now, so the names may mean other edges. */
  | { readonly kind: "facesChanged" }
  /** Same faces, and the kernel refused the bevel on the edited source. */
  | { readonly kind: "refused"; readonly refusal: ChamferRefusal };

/**
 * The chamfer `p`, made again on `source` — the regenerate's one question,
 * asked by `rederivedFromSources` and by SOURCECLOSE when it says what happened.
 *
 * ⚠⚠ **The bevel is NEVER moved to another edge.** `base` and `edges` are the
 * kernel's NAMES (`s2|top`), and a source edit that adds or removes a side
 * renumbers them: `s2` is then a different side, and the kernel would bevel it
 * without complaint. So the names are used only while the source still has
 * exactly the faces they were true of (`sourceFaces`), and a chamfer with no
 * record is never made again from them at all.
 */
export function chamferAgain(p: ChamferParams, source: SolidPrimitive): ChamferFollow {
  if (!p.sourceFaces) return { kind: "unrecorded" };
  const faces = chamferFaceSet(source);
  if (!faces || !sameFaces(faces, p.sourceFaces)) return { kind: "facesChanged" };
  const made = chamferSolidMesh(source, p.base, p.edges, p.dBase, p.dOther);
  return made.ok ? { kind: "follows", mesh: made.value.mesh } : { kind: "refused", refusal: made.refusal };
}

const dist3 = (a: Point3, b: Point3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The size of a set of points, for a tolerance in their own units. */
function extentOf(ps: readonly Point3[]): number {
  let s = 0;
  for (const q of ps) s = Math.max(s, Math.abs(q.x), Math.abs(q.y), Math.abs(q.z));
  return s;
}

/**
 * What a reflection keeps of a set of segments or triangles: where their weight
 * sits, and how much of it there is.
 */
interface Signature {
  readonly at: Point3;
  readonly size: number;
}

/**
 * An edge as a reflection carries it: the LENGTH-weighted centroid of all its
 * segments, and its length.
 *
 * ⚠⚠ **Every segment, not the first.** A box edge is one segment, so its
 * midpoint was enough and was what this used. A rim is a ring of them, and the
 * reflection of its first segment is the mirrored rim's LAST — so looking the
 * reflected midpoint up among the first segments found no rim at all, and every
 * mirrored round chamfer lost its record. The centroid of a whole ring is its
 * centre on the axis, which a reflection through the axis keeps; the length
 * tells a tube's inner rim from its outer one at the same height.
 */
function edgeSignature(topo: ChamferTopology, id: string): Signature | null {
  let size = 0;
  const at = { x: 0, y: 0, z: 0 };
  for (const e of topo.edges) {
    if (e.id !== id) continue;
    const [a, b] = [topo.positions[e.segment[0]], topo.positions[e.segment[1]]];
    const len = dist3(a, b);
    at.x += (len * (a.x + b.x)) / 2;
    at.y += (len * (a.y + b.y)) / 2;
    at.z += (len * (a.z + b.z)) / 2;
    size += len;
  }
  return size > 0 ? { at: { x: at.x / size, y: at.y / size, z: at.z / size }, size } : null;
}

/**
 * A face as a reflection carries it: its area-weighted centroid, and its area.
 *
 * ⚠ The AREA is new with round faces: every face of a revolution has its
 * centroid ON the axis, and a tube's inner and outer walls share one.
 */
function faceSignature(topo: ChamferTopology, face: string): Signature | null {
  let w = 0;
  const c = { x: 0, y: 0, z: 0 };
  topo.triangles.forEach((tri, t) => {
    if (topo.faceOf[t] !== face) return;
    const [a, b, d] = tri.map((i) => topo.positions[i]);
    const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const v = { x: d.x - a.x, y: d.y - a.y, z: d.z - a.z };
    const area = Math.hypot(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x) / 2;
    c.x += (area * (a.x + b.x + d.x)) / 3;
    c.y += (area * (a.y + b.y + d.y)) / 3;
    c.z += (area * (a.z + b.z + d.z)) / 3;
    w += area;
  });
  return w > 0 ? { at: { x: c.x / w, y: c.y / w, z: c.z / w }, size: w } : null;
}

/**
 * `base` and `edges` named again on the source as MIRROR left it.
 *
 * ⚠⚠ **By geometry, the way a pick becomes a name**: each named edge's and the
 * base face's signature — where it sits and how big it is — is carried through
 * the reflection the SOURCE took in its own frame (local Y, or local X for the
 * one kind `mirrorPrimitive` turns half round) and looked up among the mirrored
 * source's own kernel topology. A reflection maps faces onto faces and edges
 * onto edges, so each is found; null if any is not, or is matched by more than
 * one — an ambiguity is not a name. The base is looked for only among the faces
 * of the first re-found edge, which it borders by construction.
 *
 * ⚠ Until 2026-10-20 the names were carried across unchanged, and after a
 * mirror named the face the bevel was on BEFORE it (`+y` where it was now on
 * `-y`). Nothing read them then; the regenerate does now.
 *
 * ⚠ A round source's names come back UNCHANGED — a cylinder, a cone and a
 * revolution are each their own reflection across a plane through their axis —
 * and that is a result of the lookup, not a short cut around it: the mirrored
 * source is looked at like any other.
 */
export function mirroredChamferSelection(
  before: SolidPrimitive,
  after: SolidPrimitive,
  halfTurn: boolean,
  base: string,
  edges: readonly string[],
): { base: string; edges: string[] } | null {
  const t0 = chamferTopology(before);
  const t1 = chamferTopology(after);
  if (!t0.ok || !t1.ok) return null;
  const flip = (q: Point3): Point3 => (halfTurn ? { x: -q.x, y: q.y, z: q.z } : { x: q.x, y: -q.y, z: q.z });
  const tol = 1e-6 * Math.max(extentOf(t0.value.positions), 1e-9);
  /** The one name in `names` whose signature is `want`'s, reflected — or null. */
  const lookUp = (want: Signature, names: Iterable<string>, sig: (n: string) => Signature | null): string | null => {
    const at = flip(want.at);
    const hits = [...names].filter((n) => {
      const s = sig(n);
      return s !== null && dist3(s.at, at) <= tol && Math.abs(s.size - want.size) <= 1e-6 * want.size;
    });
    return hits.length === 1 ? hits[0] : null;
  };
  const out: string[] = [];
  const names = [...new Set(t1.value.edges.map((e) => e.id))];
  for (const id of edges) {
    const s = edgeSignature(t0.value, id);
    const hit = s && lookUp(s, names, (n) => edgeSignature(t1.value, n));
    if (!hit) return null;
    out.push(hit);
  }
  const c = faceSignature(t0.value, base);
  if (!c) return null;
  const bordering = out.length ? facesOfChamferEdge(after, out[0]) : null;
  const faces = bordering?.ok ? bordering.value : new Set(t1.value.faceOf);
  const newBase = lookUp(c, faces, (f) => faceSignature(t1.value, f));
  return newBase === null ? null : { base: newBase, edges: out };
}

/** Do two meshes hold the same points, each within a hair of one in the other? */
function sameBody(a: MeshCache, b: MeshCache): boolean {
  const pts = (m: MeshCache): Point3[] =>
    Array.from({ length: Math.floor(m.verts.length / 3) }, (_, i) => ({ x: m.verts[3 * i], y: m.verts[3 * i + 1], z: m.verts[3 * i + 2] }));
  const [pa, pb] = [pts(a), pts(b)];
  if (!pa.length || !pb.length) return false;
  const tol = 1e-6 * Math.max(extentOf(pa), 1e-9);
  /**
   * ⚠ Through a grid of `tol`-sized cells, each point looked for in its own cell and
   * the 26 around it — the same answer as testing every pair, which is what this did.
   * A box has eight corners; a chamfered revolution of a 120-point section has 8,786,
   * and every pair took 2.7 s on OPEN, for ONE chamfer (measured 2026-10-27).
   */
  const cell = (v: number) => Math.floor(v / tol);
  const grid = (ps: Point3[]) => {
    const g = new Map<string, Point3[]>();
    for (const q of ps) {
      const k = `${cell(q.x)},${cell(q.y)},${cell(q.z)}`;
      const list = g.get(k);
      if (list) list.push(q);
      else g.set(k, [q]);
    }
    return g;
  };
  const covered = (from: Point3[], to: Point3[]) => {
    const g = grid(to);
    return from.every((p) => {
      const [i, j, k] = [cell(p.x), cell(p.y), cell(p.z)];
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++)
          for (let dk = -1; dk <= 1; dk++) {
            if (g.get(`${i + di},${j + dj},${k + dk}`)?.some((q) => dist3(p, q) <= tol)) return true;
          }
      return false;
    });
  };
  return covered(pa, pb) && covered(pb, pa);
}

/**
 * Every chamfer in `entities` whose record OPEN cannot trust, with its record
 * dropped — so it keeps its body until it is chamfered again.
 *
 * ⚠⚠ **What an OLDER build may have done to a file this one wrote.** The
 * record is a field an older build ignores and re-saves (`amdr.ts`'s criterion
 * for not bumping the format), and an older build neither re-names the edges on
 * MIRROR nor makes the chamfer again when the source is edited. Either leaves a
 * record that SAYS the names are true of the source's faces while the body says
 * otherwise — and the next MOVE of the pair, which replaces the source, would
 * bevel the reflected edge, or re-shape the body from an edit it never saw. So
 * the record is believed only where the body IS the chamfer made again on the
 * source as it stands; anywhere else it is dropped, which is the
 * pre-2026-10-20 behaviour, and the safe one.
 *
 * ⚠ A body moved off its source on its own (a grip MIRROR, a grip SCALE) fails
 * the same check and loses its record too: it has already come apart from its
 * source, and keeping its body is what an older build would do with it anyway.
 * The source is looked for in the SAME list, as the other OPEN repairs do.
 */
export function distrustStaleChamferRecords(entities: readonly Entity[]): { entities: Entity[]; distrusted: number } {
  const byId = new Map<string, Entity>();
  for (const e of entities) if (e && typeof e === "object") byId.set(e.id, e);
  let distrusted = 0;
  const out = entities.map((e) => {
    if (!e || e.type !== "solid" || e.primitive?.kind !== "chamfer" || !e.primitive.sourceFaces) return e;
    const p = e.primitive;
    const s = byId.get(p.sourceId);
    const again = s && s.type === "solid" && p.mesh && Array.isArray(p.mesh.verts) ? chamferAgain(p, s.primitive) : null;
    if (again?.kind === "follows" && sameBody(again.mesh, p.mesh)) return e;
    distrusted++;
    const { sourceFaces: _dropped, ...rest } = p;
    return { ...e, primitive: rest };
  });
  return { entities: out, distrusted };
}
