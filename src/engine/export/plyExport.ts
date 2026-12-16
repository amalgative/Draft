import type { Drawing } from "../scene/drawing";
import { solidFacesOf } from "../scene/entity";
import { meshableSolids } from "./meshContent";
import type { MeshExport } from "./mesh";
import { PRODUCT_NAME } from "../../product";
import { t } from "../../i18n/t";

const TOLERANCE = 0.005;

const num = (v: number): string => {
  const r = Number(v.toFixed(6));
  return Object.is(r, -0) ? "0" : String(r);
};

/**
 * ASCII PLY 1.0 export.
 * Converts each visible solid into a deduplicated triangle mesh.
 */
export function exportPly(drawing: Drawing): MeshExport {
  const solids = meshableSolids(drawing);
  const posIndex = new Map<string, number>();
  const vertices: [number, number, number][] = [];
  const faces: [number, number, number][] = [];

  const intern = (x: number, y: number, z: number): number => {
    const key = `${num(x)},${num(y)},${num(z)}`;
    const existing = posIndex.get(key);
    if (existing !== undefined) return existing;
    const id = vertices.length;
    vertices.push([x, y, z]);
    posIndex.set(key, id);
    return id;
  };

  for (const solid of solids) {
    for (const face of solidFacesOf(solid, TOLERANCE)) {
      if (face.length < 3) continue;
      const a = intern(face[0].x, face[0].y, face[0].z);
      for (let i = 1; i + 1 < face.length; i++) {
        const b = intern(face[i].x, face[i].y, face[i].z);
        const c = intern(face[i + 1].x, face[i + 1].y, face[i + 1].z);
        if (a !== b && b !== c && a !== c) faces.push([a, b, c]);
      }
    }
  }

  const lines: string[] = [
    "ply",
    "format ascii 1.0",
    `comment exported by ${PRODUCT_NAME}`,
    `element vertex ${vertices.length}`,
    "property float x",
    "property float y",
    "property float z",
    `element face ${faces.length}`,
    "property list uchar int vertex_indices",
    "end_header",
  ];
  for (const [x, y, z] of vertices) {
    lines.push([num(x), num(y), num(z)].join(" "));
  }
  for (const [a, b, c] of faces) {
    lines.push(["3", a, b, c].join(" "));
  }

  return {
    text: lines.join("\n") + "\n",
    report: {
      solids: solids.length,
      triangles: faces.length,
      degraded: [t("export.mesh.parametricLost"), t("export.mesh.noUnits")],
    },
  };
}
