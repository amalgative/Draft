import type { Drawing } from "../engine/scene/drawing";
import { solidFacesOf, type SolidEntity } from "../engine/scene/entity";
import type { Point3 } from "../engine/scene/solid";
import { meshableSolids } from "../engine/export/meshContent";
import type { MeshExport } from "../engine/export/mesh";
import { PRODUCT_NAME } from "../product";
import { t } from "../i18n/t";

const TOLERANCE = 0.005;

const fmt = (v: number): string => {
  const n = Math.abs(v) < 1e-12 ? 0 : Number(v.toFixed(9));
  return String(n);
};

const posKey = (p: Point3): string => `${fmt(p.x)},${fmt(p.y)},${fmt(p.z)}`;

/** Symmetric involution cipher matching `decodeSatCipher`: printable ASCII 33..126 -> 159 - c. */
export function encodeSatCipher(sat: string): string {
  let out = "";
  for (let i = 0; i < sat.length; i++) {
    const c = sat.charCodeAt(i);
    out += c >= 33 && c <= 126 ? String.fromCharCode(159 - c) : sat[i];
  }
  return out;
}

/** Encode a SAT string into DXF AcDbModelerGeometry group-1 lines (applying `^` -> `^ ` escaping). */
export function encodeSatDxfLines(sat: string): string[] {
  return sat
    .split(/\r\n|\n|\r/)
    .filter((line) => line.length > 0 && !/^End-of-(?:ACIS|ASM)-data$/.test(line))
    .map((line) => encodeSatCipher(line).split("^").join("^ "));
}

function unitNormalOf(face: readonly Point3[]): [number, number, number] | null {
  if (face.length < 3) return null;
  // Newell normal for arbitrary planar polygon
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = face[i]!;
    const b = face[(i + 1) % face.length]!;
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
  }
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-12)) return null;
  return [nx / len, ny / len, nz / len];
}

function orthoRef(n: readonly [number, number, number]): [number, number, number] {
  const trial: [number, number, number] = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const rx = trial[1] * n[2] - trial[2] * n[1];
  const ry = trial[2] * n[0] - trial[0] * n[2];
  const rz = trial[0] * n[1] - trial[1] * n[0];
  const len = Math.hypot(rx, ry, rz) || 1;
  return [rx / len, ry / len, rz / len];
}

function counted(s: string): string {
  return `@${s.length} ${s}`;
}

/**
 * Serialize a closed polyhedral/tessellated `SolidEntity` as an ACIS SAT 700 B-Rep model.
 * Returns `null` if the solid has open boundaries or non-manifold edges.
 */
export function writeAcisSat(solid: SolidEntity, tolerance = TOLERANCE): string | null {
  const rawFaces = solidFacesOf(solid, tolerance);
  if (rawFaces.length < 4) return null;

  const vertCoords: Point3[] = [];
  const vertIndex = new Map<string, number>();
  const internVertex = (p: Point3): number => {
    const k = posKey(p);
    const hit = vertIndex.get(k);
    if (hit !== undefined) return hit;
    const id = vertCoords.length;
    vertCoords.push(p);
    vertIndex.set(k, id);
    return id;
  };

  interface FaceLoopData {
    readonly origin: Point3;
    readonly normal: [number, number, number];
    readonly refDir: [number, number, number];
    readonly vIds: number[];
  }
  const faceLoops: FaceLoopData[] = [];

  for (const rf of rawFaces) {
    const vIds: number[] = [];
    for (const p of rf) {
      const vid = internVertex(p);
      if (vIds.length === 0 || vIds[vIds.length - 1] !== vid) vIds.push(vid);
    }
    if (vIds.length >= 2 && vIds[0] === vIds[vIds.length - 1]) vIds.pop();
    if (vIds.length < 3) continue;
    const normal = unitNormalOf(vIds.map((i) => vertCoords[i]!));
    if (!normal) continue;
    faceLoops.push({
      origin: vertCoords[vIds[0]!]!,
      normal,
      refDir: orthoRef(normal),
      vIds,
    });
  }
  if (faceLoops.length < 4) return null;

  // Build undirected edges + verify closed 2-manifold pairing (each undirected edge seen twice, opposite ways)
  interface EdgeData {
    readonly v0: number;
    readonly v1: number;
    readonly length: number;
    readonly coedges: { faceIdx: number; coIdx: number; reversed: boolean }[];
  }
  const edges: EdgeData[] = [];
  const edgeMap = new Map<string, number>();
  const vertexFirstEdge = new Array<number>(vertCoords.length).fill(-1);

  interface CoedgeMeta {
    readonly faceIdx: number;
    readonly nextLocal: number;
    readonly prevLocal: number;
    readonly edgeIdx: number;
    readonly reversed: boolean;
    partnerGlobal: number;
  }

  const faceCoedges: CoedgeMeta[][] = faceLoops.map((fl, fIdx) => {
    const n = fl.vIds.length;
    const list: CoedgeMeta[] = [];
    for (let i = 0; i < n; i++) {
      const a = fl.vIds[i]!;
      const b = fl.vIds[(i + 1) % n]!;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const eKey = `${lo}|${hi}`;
      let eIdx = edgeMap.get(eKey);
      let reversed = false;
      if (eIdx === undefined) {
        const pa = vertCoords[a]!;
        const pb = vertCoords[b]!;
        eIdx = edges.length;
        edgeMap.set(eKey, eIdx);
        edges.push({
          v0: a,
          v1: b,
          length: Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z),
          coedges: [],
        });
        if (vertexFirstEdge[a] < 0) vertexFirstEdge[a] = eIdx;
        if (vertexFirstEdge[b] < 0) vertexFirstEdge[b] = eIdx;
      } else {
        const e = edges[eIdx]!;
        reversed = e.v0 !== a;
      }
      edges[eIdx]!.coedges.push({ faceIdx: fIdx, coIdx: i, reversed });
      list.push({
        faceIdx: fIdx,
        nextLocal: (i + 1) % n,
        prevLocal: (i - 1 + n) % n,
        edgeIdx: eIdx,
        reversed,
        partnerGlobal: -1,
      });
    }
    return list;
  });

  for (const e of edges) {
    if (e.coedges.length !== 2) return null;
    if (e.coedges[0]!.reversed === e.coedges[1]!.reversed) return null;
  }

  // Assign global record indices:
  // 0: body, 1: lump, 2: shell
  const records: string[] = [];
  const alloc = (): number => {
    records.push("");
    return records.length - 1;
  };

  const bodyPtr = alloc();
  const lumpPtr = alloc();
  const shellPtr = alloc();

  const facePtrs = faceLoops.map(() => alloc());
  const surfPtrs = faceLoops.map(() => alloc());
  const loopPtrs = faceLoops.map(() => alloc());
  const coPtrs: number[][] = faceCoedges.map((fc) => fc.map(() => alloc()));
  const edgePtrs = edges.map(() => alloc());
  const curvePtrs = edges.map(() => alloc());
  const vertPtrs = vertCoords.map(() => alloc());
  const pointPtrs = vertCoords.map(() => alloc());

  // Wire partner coedge pointers
  for (const e of edges) {
    const [c0, c1] = e.coedges;
    const g0 = coPtrs[c0!.faceIdx]![c0!.coIdx]!;
    const g1 = coPtrs[c1!.faceIdx]![c1!.coIdx]!;
    faceCoedges[c0!.faceIdx]![c0!.coIdx]!.partnerGlobal = g1;
    faceCoedges[c1!.faceIdx]![c1!.coIdx]!.partnerGlobal = g0;
  }

  records[bodyPtr] = `body $-1 -1 $-1 $${lumpPtr} $-1 $-1 #`;
  records[lumpPtr] = `lump $-1 -1 $-1 $-1 $${shellPtr} $${bodyPtr} #`;
  records[shellPtr] = `shell $-1 -1 $-1 $-1 $-1 $${facePtrs[0]} $-1 $${lumpPtr} #`;

  for (let i = 0; i < faceLoops.length; i++) {
    const fl = faceLoops[i]!;
    const nextFace = i + 1 < facePtrs.length ? facePtrs[i + 1]! : -1;
    records[facePtrs[i]!] = `face $-1 -1 $-1 $${nextFace} $${loopPtrs[i]} $${shellPtr} $-1 $${surfPtrs[i]} forward single #`;
    records[surfPtrs[i]!] =
      `plane-surface $-1 -1 $-1 ${fmt(fl.origin.x)} ${fmt(fl.origin.y)} ${fmt(fl.origin.z)} ` +
      `${fmt(fl.normal[0])} ${fmt(fl.normal[1])} ${fmt(fl.normal[2])} ` +
      `${fmt(fl.refDir[0])} ${fmt(fl.refDir[1])} ${fmt(fl.refDir[2])} forward_v I I I I #`;
    records[loopPtrs[i]!] = `loop $-1 -1 $-1 $-1 $${coPtrs[i]![0]} $${facePtrs[i]} #`;

    const fCos = faceCoedges[i]!;
    for (let j = 0; j < fCos.length; j++) {
      const c = fCos[j]!;
      const sense = c.reversed ? "reversed" : "forward";
      records[coPtrs[i]![j]!] =
        `coedge $-1 -1 $-1 $${coPtrs[i]![c.nextLocal]} $${coPtrs[i]![c.prevLocal]} ` +
        `$${c.partnerGlobal} $${edgePtrs[c.edgeIdx]} ${sense} $${loopPtrs[i]} $-1 #`;
    }
  }

  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    const p0 = vertCoords[e.v0]!;
    const p1 = vertCoords[e.v1]!;
    const len = e.length || 1;
    const dx = (p1.x - p0.x) / len;
    const dy = (p1.y - p0.y) / len;
    const dz = (p1.z - p0.z) / len;
    const firstCo = e.coedges[0]!;
    const firstCoPtr = coPtrs[firstCo.faceIdx]![firstCo.coIdx]!;
    records[edgePtrs[i]!] =
      `edge $-1 -1 $-1 $${vertPtrs[e.v0]} 0 $${vertPtrs[e.v1]} ${fmt(e.length)} ` +
      `$${firstCoPtr} $${curvePtrs[i]} forward unknown #`;
    records[curvePtrs[i]!] =
      `straight-curve $-1 -1 $-1 ${fmt(p0.x)} ${fmt(p0.y)} ${fmt(p0.z)} ${fmt(dx)} ${fmt(dy)} ${fmt(dz)} I I #`;
  }

  for (let i = 0; i < vertCoords.length; i++) {
    const p = vertCoords[i]!;
    const eIdx = vertexFirstEdge[i]!;
    records[vertPtrs[i]!] = `vertex $-1 -1 $-1 $${edgePtrs[eIdx]} 0 $${pointPtrs[i]} #`;
    records[pointPtrs[i]!] = `point $-1 -1 $-1 ${fmt(p.x)} ${fmt(p.y)} ${fmt(p.z)} #`;
  }

  const lines = [
    "700 0 1 0",
    [counted(PRODUCT_NAME), counted(PRODUCT_NAME), counted("2026-12-15")].join(" "),
    "1 1e-06 1e-10",
    ...records,
    "End-of-ACIS-data",
  ];
  return lines.join("\n") + "\n";
}

/**
 * ACIS SAT (.sat) export of all closed visible solids in the drawing.
 */
export function exportSat(drawing: Drawing): MeshExport {
  const solids = meshableSolids(drawing);
  const satParts: string[] = [];
  const degraded: string[] = [];
  let written = 0;
  let totalFaces = 0;

  for (const solid of solids) {
    const sat = writeAcisSat(solid, TOLERANCE);
    if (!sat) {
      degraded.push(t("export.sat.skippedOpenBody"));
      continue;
    }
    satParts.push(sat);
    written++;
    totalFaces += solidFacesOf(solid, TOLERANCE).length;
  }

  return {
    text: satParts.join("\n"),
    report: {
      solids: written,
      triangles: totalFaces,
      degraded,
    },
  };
}
