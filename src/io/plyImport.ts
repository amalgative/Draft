import {
  emptyMeshReport,
  facetIsReal,
  finalizeMeshBodies,
  type MeshBodies,
  type MeshBodyRead,
} from "./meshImport";
import type { MeshCache } from "../engine/scene/solid";

/**
 * Polygon File Format (PLY) importer: ASCII, binary little-endian, and binary big-endian.
 * Zero external dependencies. Never throws on malformed input.
 */

export type PlyRefusal = "notPly" | "unsupportedFormat" | "corruptHeader" | "truncated";

export type PlyOutcome =
  | { readonly ok: true; readonly value: MeshBodies }
  | { readonly ok: false; readonly refusal: PlyRefusal };

type ScalarType =
  | "int8"
  | "uint8"
  | "int16"
  | "uint16"
  | "int32"
  | "uint32"
  | "float32"
  | "float64";

type PlyProperty =
  | { readonly kind: "scalar"; readonly name: string; readonly type: ScalarType }
  | {
      readonly kind: "list";
      readonly name: string;
      readonly countType: ScalarType;
      readonly itemType: ScalarType;
    };

interface PlyElement {
  readonly name: string;
  readonly count: number;
  readonly properties: PlyProperty[];
}

type PlyEncoding = "ascii" | "binary_little_endian" | "binary_big_endian";

const SCALAR_MAP: Record<string, ScalarType> = {
  char: "int8",
  int8: "int8",
  uchar: "uint8",
  uint8: "uint8",
  short: "int16",
  int16: "int16",
  ushort: "uint16",
  uint16: "uint16",
  int: "int32",
  int32: "int32",
  uint: "uint32",
  uint32: "uint32",
  float: "float32",
  float32: "float32",
  double: "float64",
  float64: "float64",
};

const SCALAR_SIZE: Record<ScalarType, number> = {
  int8: 1,
  uint8: 1,
  int16: 2,
  uint16: 2,
  int32: 4,
  uint32: 4,
  float32: 4,
  float64: 8,
};

function readScalar(
  view: DataView,
  offset: number,
  type: ScalarType,
  littleEndian: boolean,
): { value: number; next: number } | null {
  const size = SCALAR_SIZE[type];
  if (offset + size > view.byteLength) return null;
  let value: number;
  switch (type) {
    case "int8":
      value = view.getInt8(offset);
      break;
    case "uint8":
      value = view.getUint8(offset);
      break;
    case "int16":
      value = view.getInt16(offset, littleEndian);
      break;
    case "uint16":
      value = view.getUint16(offset, littleEndian);
      break;
    case "int32":
      value = view.getInt32(offset, littleEndian);
      break;
    case "uint32":
      value = view.getUint32(offset, littleEndian);
      break;
    case "float32":
      value = view.getFloat32(offset, littleEndian);
      break;
    case "float64":
      value = view.getFloat64(offset, littleEndian);
      break;
  }
  return { value, next: offset + size };
}

function findHeaderEnd(bytes: Uint8Array): number {
  const limit = Math.min(bytes.length, 65536);
  let header = "";
  for (let i = 0; i < limit; i++) header += String.fromCharCode(bytes[i]);
  const m = /(?:^|\r\n|\n|\r)end_header(?:\r\n|\n|\r|$)/.exec(header);
  if (!m) return -1;
  return m.index + m[0].length;
}

function parseHeader(headerText: string): { encoding: PlyEncoding; elements: PlyElement[] } | PlyRefusal {
  const lines = headerText.split(/\r\n|\n|\r/);
  if (lines[0]?.trim() !== "ply") return "notPly";

  let encoding: PlyEncoding | null = null;
  const elements: PlyElement[] = [];
  let current: PlyElement | null = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === "end_header") {
      if (line === "end_header") break;
      continue;
    }
    const parts = line.split(/\s+/);
    const kw = parts[0];
    if (kw === "comment" || kw === "obj_info") continue;
    if (kw === "format") {
      const fmt = parts[1];
      if (fmt === "ascii" || fmt === "binary_little_endian" || fmt === "binary_big_endian") {
        encoding = fmt;
      } else {
        return "unsupportedFormat";
      }
      continue;
    }
    if (kw === "element") {
      const count = Number.parseInt(parts[2] ?? "", 10);
      if (!parts[1] || !Number.isFinite(count) || count < 0) return "corruptHeader";
      current = { name: parts[1], count, properties: [] };
      elements.push(current);
      continue;
    }
    if (kw === "property") {
      if (!current) return "corruptHeader";
      if (parts[1] === "list") {
        const countType = SCALAR_MAP[parts[2] ?? ""];
        const itemType = SCALAR_MAP[parts[3] ?? ""];
        const name = parts[4];
        if (!countType || !itemType || !name) return "corruptHeader";
        current.properties.push({ kind: "list", name, countType, itemType });
      } else {
        const type = SCALAR_MAP[parts[1] ?? ""];
        const name = parts[2];
        if (!type || !name) return "corruptHeader";
        current.properties.push({ kind: "scalar", name, type });
      }
    }
  }

  if (!encoding || elements.length === 0) return "corruptHeader";
  return { encoding, elements };
}

function pushPolygon(
  corners: readonly number[],
  verts: readonly number[],
  tris: number[],
  report: ReturnType<typeof emptyMeshReport>,
): void {
  if (corners.length < 3) {
    report.skipped.set("face", (report.skipped.get("face") ?? 0) + 1);
    return;
  }
  const nVerts = verts.length / 3;
  for (const idx of corners) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= nVerts) {
      report.skipped.set("face", (report.skipped.get("face") ?? 0) + 1);
      return;
    }
  }
  for (let i = 1; i + 1 < corners.length; i++) {
    const a = corners[0];
    const b = corners[i];
    const c = corners[i + 1];
    const triCoords = [
      verts[a * 3], verts[a * 3 + 1], verts[a * 3 + 2],
      verts[b * 3], verts[b * 3 + 1], verts[b * 3 + 2],
      verts[c * 3], verts[c * 3 + 1], verts[c * 3 + 2],
    ];
    if (!triCoords.every(Number.isFinite)) {
      report.skipped.set("degenerate facet", (report.skipped.get("degenerate facet") ?? 0) + 1);
      continue;
    }
    if (!facetIsReal(null, triCoords, report)) continue;
    tris.push(a, b, c);
  }
}

export function readPly(bytes: Uint8Array): PlyOutcome {
  const bodyOffset = findHeaderEnd(bytes);
  if (bodyOffset < 0) return { ok: false, refusal: "notPly" };

  let headerStr = "";
  for (let i = 0; i < bodyOffset; i++) headerStr += String.fromCharCode(bytes[i]);
  const parsed = parseHeader(headerStr);
  if (typeof parsed === "string") return { ok: false, refusal: parsed };

  const report = emptyMeshReport();
  const verts: number[] = [];
  const tris: number[] = [];

  if (parsed.encoding === "ascii") {
    const bodyText = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(bodyOffset));
    const lines = bodyText.split(/\r\n|\n|\r/);
    let lineIdx = 0;
    const nextTokens = (): string[] | null => {
      while (lineIdx < lines.length) {
        const line = lines[lineIdx++].trim();
        if (line && !line.startsWith("#")) return line.split(/\s+/);
      }
      return null;
    };

    for (const elem of parsed.elements) {
      const xi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "x");
      const yi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "y");
      const zi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "z");
      const idxProp = elem.properties.findIndex(
        (p) => p.kind === "list" && (p.name === "vertex_indices" || p.name === "vertex_index"),
      );

      for (let r = 0; r < elem.count; r++) {
        const tok = nextTokens();
        if (!tok) return { ok: false, refusal: "truncated" };

        if (elem.name === "vertex" && xi >= 0 && yi >= 0 && zi >= 0) {
          const x = Number.parseFloat(tok[xi] ?? "");
          const y = Number.parseFloat(tok[yi] ?? "");
          const z = Number.parseFloat(tok[zi] ?? "");
          verts.push(x, y, z);
          continue;
        }

        if (elem.name === "face" && idxProp >= 0) {
          // Determine token cursor at idxProp (properties before it may be scalar or list)
          let ti = 0;
          for (let p = 0; p < idxProp; p++) {
            const prop = elem.properties[p];
            if (prop.kind === "scalar") {
              ti += 1;
            } else {
              const cnt = Number.parseInt(tok[ti] ?? "0", 10);
              ti += 1 + (Number.isFinite(cnt) && cnt > 0 ? cnt : 0);
            }
          }
          const cnt = Number.parseInt(tok[ti++] ?? "", 10);
          if (!Number.isFinite(cnt) || cnt < 0 || ti + cnt > tok.length) {
            report.skipped.set("face", (report.skipped.get("face") ?? 0) + 1);
            continue;
          }
          const corners: number[] = [];
          for (let k = 0; k < cnt; k++) corners.push(Number.parseInt(tok[ti + k] ?? "", 10));
          pushPolygon(corners, verts, tris, report);
        }
      }
    }
  } else {
    const littleEndian = parsed.encoding === "binary_little_endian";
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = bodyOffset;

    for (const elem of parsed.elements) {
      const xi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "x");
      const yi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "y");
      const zi = elem.properties.findIndex((p) => p.kind === "scalar" && p.name === "z");
      const idxProp = elem.properties.findIndex(
        (p) => p.kind === "list" && (p.name === "vertex_indices" || p.name === "vertex_index"),
      );

      for (let r = 0; r < elem.count; r++) {
        let vx = 0;
        let vy = 0;
        let vz = 0;
        let faceCorners: number[] | null = null;

        for (let pi = 0; pi < elem.properties.length; pi++) {
          const prop = elem.properties[pi];
          if (prop.kind === "scalar") {
            const read = readScalar(view, offset, prop.type, littleEndian);
            if (!read) return { ok: false, refusal: "truncated" };
            offset = read.next;
            if (elem.name === "vertex") {
              if (pi === xi) vx = read.value;
              else if (pi === yi) vy = read.value;
              else if (pi === zi) vz = read.value;
            }
          } else {
            const cntRead = readScalar(view, offset, prop.countType, littleEndian);
            if (!cntRead || cntRead.value < 0) return { ok: false, refusal: "truncated" };
            offset = cntRead.next;
            const nItems = cntRead.value;
            const collect = elem.name === "face" && pi === idxProp;
            const corners = collect ? new Array<number>(nItems) : null;
            for (let k = 0; k < nItems; k++) {
              const itemRead = readScalar(view, offset, prop.itemType, littleEndian);
              if (!itemRead) return { ok: false, refusal: "truncated" };
              offset = itemRead.next;
              if (corners) corners[k] = itemRead.value;
            }
            if (corners) faceCorners = corners;
          }
        }

        if (elem.name === "vertex" && xi >= 0 && yi >= 0 && zi >= 0) {
          verts.push(vx, vy, vz);
        } else if (elem.name === "face" && faceCorners) {
          pushPolygon(faceCorners, verts, tris, report);
        }
      }
    }
  }

  const bodies: MeshBodyRead[] =
    tris.length > 0
      ? [
          {
            closed: false,
            name: "ply",
            mesh: {
              verts,
              tris,
            } satisfies MeshCache,
            triangles: tris.length / 3,
          },
        ]
      : [];

  return finalizeMeshBodies(bodies, report) as PlyOutcome;
}
