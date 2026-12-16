import type { Drawing } from "../engine/scene/drawing";
import { solidFacesOf, type SurfaceEntity } from "../engine/scene/entity";
import { meshableSolids } from "../engine/export/meshContent";
import {
  emptyMeshReport,
  facetIsReal,
  finalizeMeshBodies,
  type MeshBodies,
  type MeshBodyRead,
} from "./meshImport";
import { readZipEntries } from "./zipRead";
import { zipStore } from "./zipStore";
import { t } from "../i18n/t";

export type ThreeMfRefusal = "not3mf" | "corruptZip" | "empty";

export type ThreeMfOutcome =
  | { readonly ok: true; readonly value: MeshBodies; readonly unit: string }
  | { readonly ok: false; readonly refusal: ThreeMfRefusal };

const TOLERANCE = 0.005;

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? "") : null;
}

function parseTransformMatrix(raw: string | null): number[] | null {
  if (!raw) return null;
  const nums = raw.trim().split(/\s+/).map(Number);
  if (nums.length !== 12 || !nums.every(Number.isFinite)) return null;
  return nums;
}

function apply3mfTransform(
  m: readonly number[] | null,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  if (!m) return [x, y, z];
  return [
    x * m[0]! + y * m[3]! + z * m[6]! + m[9]!,
    x * m[1]! + y * m[4]! + z * m[7]! + m[10]!,
    x * m[2]! + y * m[5]! + z * m[8]! + m[11]!,
  ];
}

interface Parsed3mfObject {
  readonly id: string;
  readonly name: string;
  readonly verts: readonly number[];
  readonly tris: readonly number[];
}

/**
 * Parse a 3D Manufacturing Format (`.3mf`) OPC/ZIP container into Draft `MeshBodies`.
 * Reuses `zipRead` and `finalizeMeshBodies` with zero third-party dependencies.
 */
export async function read3mf(bytes: Uint8Array): Promise<ThreeMfOutcome> {
  const zip = await readZipEntries(bytes);
  if (!zip.ok) {
    return {
      ok: false,
      refusal: zip.refusal === "notZip" ? "not3mf" : "corruptZip",
    };
  }

  let modelEntry: Uint8Array | null = null;
  for (const [name, content] of zip.entries) {
    const lower = name.toLowerCase();
    if (lower === "3d/3dmodel.model" || lower.endsWith(".model")) {
      modelEntry = content;
      if (lower === "3d/3dmodel.model") break;
    }
  }
  if (!modelEntry) return { ok: false, refusal: "not3mf" };

  const xml = new TextDecoder("utf-8").decode(modelEntry);
  const modelMatch = /<model\b([^>]*)>/i.exec(xml);
  const unit = (modelMatch ? attr(modelMatch[1] ?? "", "unit") : null) ?? "millimeter";

  const objectById = new Map<string, Parsed3mfObject>();
  const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
  let objMatch: RegExpExecArray | null;
  while ((objMatch = objRe.exec(xml)) !== null) {
    const objTag = objMatch[1] ?? "";
    const objId = attr(objTag, "id") ?? String(objectById.size + 1);
    const objName = attr(objTag, "name") ?? `3mf_${objId}`;
    const inner = objMatch[2] ?? "";
    const meshMatch = /<mesh\b[^>]*>([\s\S]*?)<\/mesh>/i.exec(inner);
    if (!meshMatch) continue;
    const meshXml = meshMatch[1] ?? "";

    const verts: number[] = [];
    const vertRe = /<vertex\b([^>]*)\/?>/gi;
    let vm: RegExpExecArray | null;
    while ((vm = vertRe.exec(meshXml)) !== null) {
      const a = vm[1] ?? "";
      const x = Number(attr(a, "x"));
      const y = Number(attr(a, "y"));
      const z = Number(attr(a, "z"));
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        verts.push(x, y, z);
      }
    }

    const tris: number[] = [];
    const triRe = /<triangle\b([^>]*)\/?>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = triRe.exec(meshXml)) !== null) {
      const a = tm[1] ?? "";
      const v1 = Number(attr(a, "v1"));
      const v2 = Number(attr(a, "v2"));
      const v3 = Number(attr(a, "v3"));
      const nVerts = verts.length / 3;
      if (
        Number.isInteger(v1) &&
        Number.isInteger(v2) &&
        Number.isInteger(v3) &&
        v1 >= 0 &&
        v2 >= 0 &&
        v3 >= 0 &&
        v1 < nVerts &&
        v2 < nVerts &&
        v3 < nVerts
      ) {
        tris.push(v1, v2, v3);
      }
    }

    if (verts.length > 0 && tris.length > 0) {
      objectById.set(objId, { id: objId, name: objName, verts, tris });
    }
  }

  const report = emptyMeshReport();
  const bodies: MeshBodyRead[] = [];

  const pushBodyFromObject = (obj: Parsed3mfObject, m: readonly number[] | null) => {
    const verts: number[] = [];
    for (let i = 0; i < obj.verts.length; i += 3) {
      const [tx, ty, tz] = apply3mfTransform(
        m,
        obj.verts[i]!,
        obj.verts[i + 1]!,
        obj.verts[i + 2]!,
      );
      verts.push(tx, ty, tz);
    }
    const tris: number[] = [];
    for (let i = 0; i < obj.tris.length; i += 3) {
      const a = obj.tris[i]!;
      const b = obj.tris[i + 1]!;
      const c = obj.tris[i + 2]!;
      const coords = [
        verts[a * 3]!, verts[a * 3 + 1]!, verts[a * 3 + 2]!,
        verts[b * 3]!, verts[b * 3 + 1]!, verts[b * 3 + 2]!,
        verts[c * 3]!, verts[c * 3 + 1]!, verts[c * 3 + 2]!,
      ];
      if (!facetIsReal(null, coords, report)) continue;
      tris.push(a, b, c);
    }
    if (tris.length > 0) {
      bodies.push({
        closed: false,
        name: obj.name,
        mesh: { verts, tris },
        triangles: tris.length / 3,
      });
    }
  };

  const buildMatch = /<build\b[^>]*>([\s\S]*?)<\/build>/i.exec(xml);
  let placedAny = false;
  if (buildMatch) {
    const itemRe = /<item\b([^>]*)\/?>/gi;
    let im: RegExpExecArray | null;
    while ((im = itemRe.exec(buildMatch[1] ?? "")) !== null) {
      const attrs = im[1] ?? "";
      const objId = attr(attrs, "objectid");
      const obj = objId ? objectById.get(objId) : undefined;
      if (!obj) continue;
      placedAny = true;
      pushBodyFromObject(obj, parseTransformMatrix(attr(attrs, "transform")));
    }
  }

  if (!placedAny) {
    for (const obj of objectById.values()) pushBodyFromObject(obj, null);
  }

  if (bodies.length === 0) return { ok: false, refusal: "empty" };
  const outcome = finalizeMeshBodies(bodies, report);
  if (!outcome.ok) return { ok: false, refusal: "empty" };
  return { ok: true, value: outcome.value, unit };
}

const num = (v: number): string => {
  const r = Number(v.toFixed(6));
  return Object.is(r, -0) ? "0" : String(r);
};

export interface ThreeMfExportResult {
  readonly bytes: Uint8Array;
  readonly report: {
    readonly solids: number;
    readonly triangles: number;
    readonly degraded: string[];
  };
}

/** Export visible solids and surfaces in `drawing` to a valid `.3mf` OPC/ZIP archive. */
export function export3mf(
  drawing: Drawing,
  unit: "millimeter" | "inch" = "millimeter",
): ThreeMfExportResult {
  const solids = meshableSolids(drawing);
  const surfaces = [...drawing.modelSpace().all()].filter(
    (e): e is SurfaceEntity => e.type === "surface" && drawing.visible(e) && e.faces.length > 0,
  );

  const objectXmls: string[] = [];
  const buildItems: string[] = [];
  let totalTriangles = 0;
  let nextObjId = 1;

  const addMeshObject = (verts: readonly number[], tris: readonly number[], name?: string) => {
    if (verts.length === 0 || tris.length === 0) return;
    const objId = nextObjId++;
    const vXml: string[] = [];
    for (let i = 0; i < verts.length; i += 3) {
      vXml.push(
        `          <vertex x="${num(verts[i]!)}" y="${num(verts[i + 1]!)}" z="${num(verts[i + 2]!)}" />`,
      );
    }
    const tXml: string[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      tXml.push(
        `          <triangle v1="${tris[i]}" v2="${tris[i + 1]}" v3="${tris[i + 2]}" />`,
      );
      totalTriangles++;
    }
    const nameAttr = name ? ` name="${name.replace(/"/g, "&quot;")}"` : "";
    objectXmls.push(
      [
        `      <object id="${objId}" type="model"${nameAttr}>`,
        "        <mesh>",
        "          <vertices>",
        ...vXml,
        "          </vertices>",
        "          <triangles>",
        ...tXml,
        "          </triangles>",
        "        </mesh>",
        "      </object>",
      ].join("\n"),
    );
    buildItems.push(`    <item objectid="${objId}" />`);
  };

  for (const solid of solids) {
    const posIndex = new Map<string, number>();
    const verts: number[] = [];
    const tris: number[] = [];
    const intern = (x: number, y: number, z: number): number => {
      const k = [num(x), num(y), num(z)].join(",");
      const existing = posIndex.get(k);
      if (existing !== undefined) return existing;
      const idx = verts.length / 3;
      verts.push(x, y, z);
      posIndex.set(k, idx);
      return idx;
    };
    for (const face of solidFacesOf(solid, TOLERANCE)) {
      if (face.length < 3) continue;
      const a = intern(face[0]!.x, face[0]!.y, face[0]!.z);
      for (let i = 1; i + 1 < face.length; i++) {
        const b = intern(face[i]!.x, face[i]!.y, face[i]!.z);
        const c = intern(face[i + 1]!.x, face[i + 1]!.y, face[i + 1]!.z);
        if (a !== b && b !== c && a !== c) tris.push(a, b, c);
      }
    }
    addMeshObject(verts, tris, `solid_${solid.id}`);
  }

  for (const surf of surfaces) {
    for (const face of surf.faces) {
      addMeshObject(face.mesh.verts, face.mesh.tris, surf.name || undefined);
    }
  }

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n' +
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />\n' +
    '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />\n' +
    "</Types>\n";

  const relsXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
    '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />\n' +
    "</Relationships>\n";

  const modelXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n` +
    "  <resources>\n" +
    objectXmls.join("\n") +
    (objectXmls.length ? "\n" : "") +
    "  </resources>\n" +
    "  <build>\n" +
    buildItems.join("\n") +
    (buildItems.length ? "\n" : "") +
    "  </build>\n" +
    "</model>\n";

  const enc = new TextEncoder();
  const bytes = zipStore([
    { name: "[Content_Types].xml", bytes: enc.encode(contentTypesXml) },
    { name: "_rels/.rels", bytes: enc.encode(relsXml) },
    { name: "3D/3dmodel.model", bytes: enc.encode(modelXml) },
  ]);

  return {
    bytes,
    report: {
      solids: solids.length + surfaces.length,
      triangles: totalTriangles,
      degraded: [t("export.mesh.parametricLost")],
    },
  };
}
