import type { Material, MaterialColor, MaterialTexture, TextureSlot } from "../scene/material";
import { ON_MATERIAL_DEFAULTS } from "../scene/material";
import {
  generateProceduralTextureData,
  type ProceduralTextureId,
} from "./pbrMaterials";

/**
 * Node-Graph Shader / Material Editor engine.
 *
 * Pure TypeScript + zero external dependencies: compiles a Blender/Unreal-style
 * PBR node graph (`output`, `color`, `value`, `procedural`, `noise`, `checker`,
 * `colorRamp`, `mixColor`, `math`) into a Draft `Material` patch with baked
 * seamless RGBA PNG data-URL textures (works identically in browser & Node).
 */

export const SHADER_NODE_KINDS = [
  "output",
  "color",
  "value",
  "procedural",
  "noise",
  "checker",
  "voronoi",
  "brick",
  "gradient",
  "bumpNormal",
  "triplanar",
  "edgeWear",
  "aoDirt",
  "heightBlend",
  "colorRamp",
  "mixColor",
  "math",
] as const;

export type ShaderNodeKind = (typeof SHADER_NODE_KINDS)[number];

export type ShaderMixMode = "mix" | "multiply" | "add";
export type ShaderMathOp = "add" | "sub" | "mul" | "invert" | "power" | "clamp";
export type ShaderGradientKind = "linear" | "radial" | "diagonal";

export type ShaderPortValue =
  | { readonly type: "color"; readonly r: number; readonly g: number; readonly b: number }
  | { readonly type: "scalar"; readonly v: number };

export interface ShaderNodeParams {
  hex?: string;
  value?: number;
  kind?: ProceduralTextureId;
  scale?: number;
  detail?: number;
  contrast?: number;
  jitter?: number;
  mortar?: number;
  offset?: number;
  gradKind?: ShaderGradientKind;
  angle?: number;
  strength?: number;
  invert?: boolean;
  blendSharpness?: number;
  wearAmount?: number;
  curvatureScale?: number;
  dirtRadius?: number;
  dirtContrast?: number;
  blendContrast?: number;
  heightOffset?: number;
  colorA?: string;
  colorB?: string;
  low?: number;
  high?: number;
  mode?: ShaderMixMode;
  fac?: number;
  op?: ShaderMathOp;
  a?: number;
  b?: number;
  // Output node fallback parameters when an input port is unconnected
  baseColor?: string;
  roughness?: number;
  metallic?: number;
  emission?: string;
  bump?: number;
  opacity?: number;
  clearcoat?: number;
}

export interface ShaderNode {
  readonly id: string;
  readonly kind: ShaderNodeKind;
  readonly x: number;
  readonly y: number;
  readonly params: ShaderNodeParams;
  readonly locked?: boolean;
  readonly group?: string;
}

export interface ShaderEdge {
  readonly id: string;
  readonly fromNode: string;
  readonly fromPort: string;
  readonly toNode: string;
  readonly toPort: string;
}

export interface ShaderGraphDoc {
  readonly version: 1;
  readonly nodes: readonly ShaderNode[];
  readonly edges: readonly ShaderEdge[];
}

export interface ShaderSocketDef {
  readonly port: string;
  readonly kind: "color" | "scalar";
}

export const SHADER_NODE_INPUTS: Readonly<Record<ShaderNodeKind, readonly ShaderSocketDef[]>> = {
  output: [
    { port: "baseColor", kind: "color" },
    { port: "roughness", kind: "scalar" },
    { port: "metallic", kind: "scalar" },
    { port: "emission", kind: "color" },
    { port: "bump", kind: "scalar" },
    { port: "opacity", kind: "scalar" },
    { port: "clearcoat", kind: "scalar" },
  ],
  color: [],
  value: [],
  procedural: [],
  noise: [],
  checker: [],
  voronoi: [],
  brick: [],
  gradient: [],
  bumpNormal: [{ port: "height", kind: "scalar" }],
  triplanar: [{ port: "color", kind: "color" }],
  edgeWear: [{ port: "height", kind: "scalar" }],
  aoDirt: [{ port: "height", kind: "scalar" }],
  heightBlend: [
    { port: "a", kind: "color" },
    { port: "b", kind: "color" },
    { port: "heightA", kind: "scalar" },
    { port: "heightB", kind: "scalar" },
  ],
  colorRamp: [{ port: "fac", kind: "scalar" }],
  mixColor: [
    { port: "fac", kind: "scalar" },
    { port: "a", kind: "color" },
    { port: "b", kind: "color" },
  ],
  math: [
    { port: "a", kind: "scalar" },
    { port: "b", kind: "scalar" },
  ],
};

export const SHADER_NODE_OUTPUTS: Readonly<Record<ShaderNodeKind, readonly ShaderSocketDef[]>> = {
  output: [],
  color: [{ port: "color", kind: "color" }],
  value: [{ port: "value", kind: "scalar" }],
  procedural: [
    { port: "color", kind: "color" },
    { port: "bump", kind: "scalar" },
    { port: "roughness", kind: "scalar" },
  ],
  noise: [{ port: "fac", kind: "scalar" }],
  checker: [
    { port: "color", kind: "color" },
    { port: "fac", kind: "scalar" },
  ],
  voronoi: [
    { port: "fac", kind: "scalar" },
    { port: "edge", kind: "scalar" },
  ],
  brick: [
    { port: "color", kind: "color" },
    { port: "fac", kind: "scalar" },
    { port: "bump", kind: "scalar" },
  ],
  gradient: [
    { port: "color", kind: "color" },
    { port: "fac", kind: "scalar" },
  ],
  bumpNormal: [
    { port: "normal", kind: "color" },
    { port: "bump", kind: "scalar" },
  ],
  triplanar: [
    { port: "color", kind: "color" },
    { port: "fac", kind: "scalar" },
  ],
  edgeWear: [{ port: "mask", kind: "scalar" }],
  aoDirt: [
    { port: "mask", kind: "scalar" },
    { port: "color", kind: "color" },
  ],
  heightBlend: [
    { port: "color", kind: "color" },
    { port: "fac", kind: "scalar" },
  ],
  colorRamp: [{ port: "color", kind: "color" }],
  mixColor: [{ port: "color", kind: "color" }],
  math: [{ port: "value", kind: "scalar" }],
};

export function cloneShaderGraph(graph: ShaderGraphDoc): ShaderGraphDoc {
  return {
    version: 1,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      x: n.x,
      y: n.y,
      params: { ...n.params },
      ...(n.locked ? { locked: true } : {}),
      ...(n.group ? { group: n.group } : {}),
    })),
    edges: graph.edges.map((e) => ({ ...e })),
  };
}

/** True when `raw` looks like a valid `ShaderGraphDoc`. */
export function isShaderGraphDoc(raw: unknown): raw is ShaderGraphDoc {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || !Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) return false;
  const nodeOk = obj.nodes.every((n) => {
    if (!n || typeof n !== "object") return false;
    const o = n as Record<string, unknown>;
    return (
      typeof o.id === "string" &&
      typeof o.kind === "string" &&
      (SHADER_NODE_KINDS as readonly string[]).includes(o.kind) &&
      typeof o.x === "number" &&
      typeof o.y === "number" &&
      Boolean(o.params) &&
      typeof o.params === "object" &&
      (o.locked === undefined || typeof o.locked === "boolean") &&
      (o.group === undefined || typeof o.group === "string")
    );
  });
  if (!nodeOk) return false;
  return obj.edges.every((e) => {
    if (!e || typeof e !== "object") return false;
    const o = e as Record<string, unknown>;
    return (
      typeof o.id === "string" &&
      typeof o.fromNode === "string" &&
      typeof o.fromPort === "string" &&
      typeof o.toNode === "string" &&
      typeof o.toPort === "string"
    );
  });
}

/** Detect whether adding edge `fromNode -> toNode` would introduce a cycle. */
export function wouldCreateCycle(
  edges: readonly ShaderEdge[],
  fromNode: string,
  toNode: string,
): boolean {
  if (fromNode === toNode) return true;
  const stack = [fromNode];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === toNode) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const e of edges) {
      if (e.toNode === cur) stack.push(e.fromNode);
    }
  }
  return false;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function parseHexRgb(hex: string | undefined, fallback: [number, number, number] = [0.7, 0.7, 0.7]): [number, number, number] {
  if (!hex || typeof hex !== "string") return fallback;
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  return fallback;
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => clampByte(v * 255).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b);
}

// ── Deterministic seamless periodic noise ────────────────────────────────────

function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function wrapInt(n: number, p: number): number {
  const m = n % p;
  return m < 0 ? m + p : m;
}

function periodicNoise(u: number, v: number, period: number): number {
  const p = Math.max(1, Math.round(period));
  const sx = u * p;
  const sy = v * p;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = wrapInt(ix, p);
  const x1 = wrapInt(ix + 1, p);
  const y0 = wrapInt(iy, p);
  const y1 = wrapInt(iy + 1, p);
  const a = hash2(x0, y0);
  const b = hash2(x1, y0);
  const c = hash2(x0, y1);
  const d = hash2(x1, y1);
  return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
}

function sampleFbm(u: number, v: number, scale: number, detail: number): number {
  const octaves = Math.max(1, Math.min(6, Math.round(detail)));
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = Math.max(1, Math.round(scale));
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// ── Minimal pure-TS RGBA → PNG data-URL encoder (stored zlib blocks) ─────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32be(v: number): Uint8Array {
  return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.set(u32be(crc), 8 + data.length);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(bin);
}

/** Encode an RGBA byte buffer into a valid PNG `data:image/png;base64,...` URI. */
export function encodeRgbaToPngDataUrl(rgba: Uint8Array, width: number, height: number): string {
  const rowBytes = width * 4 + 1;
  const raw = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowBytes] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * rowBytes + 1);
  }

  // Zlib stream using uncompressed stored deflate blocks (max 65535 bytes each)
  const blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let pos = 2;
  for (let offset = 0; offset < raw.length || offset === 0; offset += 65535) {
    const end = Math.min(raw.length, offset + 65535);
    const len = end - offset;
    const isLast = end >= raw.length ? 1 : 0;
    zlib[pos++] = isLast;
    zlib[pos++] = len & 0xff;
    zlib[pos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[pos++] = nlen & 0xff;
    zlib[pos++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(offset, end), pos);
    pos += len;
    if (end >= raw.length) break;
  }
  zlib.set(u32be(adler32(raw)), pos);

  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(width), 0);
  ihdr.set(u32be(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = pngChunk("IHDR", ihdr);
  const cIdat = pngChunk("IDAT", zlib);
  const cIend = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let p = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    png.set(part, p);
    p += part.length;
  }
  return "data:image/png;base64," + bytesToBase64(png);
}

// ── Graph Evaluation & Compilation ───────────────────────────────────────────

type FieldEval = {
  readonly spatial: boolean;
  readonly sample: (u: number, v: number) => readonly [number, number, number];
};

function constantRgb(r: number, g: number, b: number): FieldEval {
  const c: readonly [number, number, number] = [r, g, b];
  return { spatial: false, sample: () => c };
}

function constantScalar(v: number): FieldEval {
  const c: readonly [number, number, number] = [v, v, v];
  return { spatial: false, sample: () => c };
}

function makeEvaluator(graph: ShaderGraphDoc, procSize: number) {
  const nodeMap = new Map<string, ShaderNode>();
  for (const n of graph.nodes) nodeMap.set(n.id, n);

  const edgeByInput = new Map<string, ShaderEdge>();
  for (const e of graph.edges) {
    edgeByInput.set(e.toNode + ":" + e.toPort, e);
  }

  const procCache = new Map<ProceduralTextureId, ReturnType<typeof generateProceduralTextureData>>();
  const getProc = (kind: ProceduralTextureId) => {
    let cached = procCache.get(kind);
    if (!cached) {
      cached = generateProceduralTextureData(kind, procSize);
      procCache.set(kind, cached);
    }
    return cached;
  };

  const sampleProc = (
    buf: Uint8Array,
    size: number,
    u: number,
    v: number,
    scale: number,
  ): readonly [number, number, number] => {
    const s = Math.max(0.1, scale);
    const px = wrapInt(Math.floor(u * s * size), size);
    const py = wrapInt(Math.floor(v * s * size), size);
    const i = (py * size + px) * 4;
    return [buf[i]! / 255, buf[i + 1]! / 255, buf[i + 2]! / 255];
  };

  const evalInput = (
    nodeId: string,
    port: string,
    fallback: FieldEval,
    visiting: Set<string>,
  ): FieldEval => {
    const edge = edgeByInput.get(nodeId + ":" + port);
    if (!edge) return fallback;
    return evalOutput(edge.fromNode, edge.fromPort, visiting);
  };

  const evalOutput = (
    nodeId: string,
    port: string,
    visiting: Set<string>,
  ): FieldEval => {
    const key = nodeId + ":" + port;
    if (visiting.has(key)) return constantScalar(0.5);
    const node = nodeMap.get(nodeId);
    if (!node) return constantScalar(0.5);

    const next = new Set(visiting);
    next.add(key);

    switch (node.kind) {
      case "color": {
        const [r, g, b] = parseHexRgb(node.params.hex, [0.8, 0.8, 0.8]);
        return constantRgb(r, g, b);
      }
      case "value": {
        const v = Number.isFinite(node.params.value) ? Number(node.params.value) : 0.5;
        return constantScalar(v);
      }
      case "procedural": {
        const kind: ProceduralTextureId = node.params.kind ?? "concrete";
        const scale = Math.max(0.1, Number(node.params.scale ?? 1));
        const gen = getProc(kind);
        const buf =
          port === "bump" ? gen.bump : port === "roughness" ? gen.roughness : gen.diffuse;
        return {
          spatial: true,
          sample: (u, v) => sampleProc(buf, gen.size, u, v, scale),
        };
      }
      case "noise": {
        const scale = Math.max(1, Number(node.params.scale ?? 4));
        const detail = Math.max(1, Math.min(6, Number(node.params.detail ?? 3)));
        const contrast = Math.max(0.1, Number(node.params.contrast ?? 1));
        return {
          spatial: true,
          sample: (u, v) => {
            const raw = sampleFbm(u, v, scale, detail);
            const c = clamp01((raw - 0.5) * contrast + 0.5);
            return [c, c, c];
          },
        };
      }
      case "checker": {
        const scale = Math.max(1, Math.round(Number(node.params.scale ?? 4)));
        const a = parseHexRgb(node.params.colorA, [0.18, 0.2, 0.24]);
        const b = parseHexRgb(node.params.colorB, [0.9, 0.91, 0.93]);
        return {
          spatial: true,
          sample: (u, v) => {
            const cx = Math.floor(u * scale);
            const cy = Math.floor(v * scale);
            const odd = (cx + cy) & 1;
            if (port === "fac") return [odd, odd, odd];
            return odd ? b : a;
          },
        };
      }
      case "voronoi": {
        const scale = Math.max(1, Math.round(Number(node.params.scale ?? 6)));
        const jitter = clamp01(Number(node.params.jitter ?? 0.85));
        return {
          spatial: true,
          sample: (u, v) => {
            const sx = u * scale;
            const sy = v * scale;
            const ix = Math.floor(sx);
            const iy = Math.floor(sy);
            let f1 = 10;
            let f2 = 10;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const cx = wrapInt(ix + dx, scale);
                const cy = wrapInt(iy + dy, scale);
                const px = ix + dx + 0.5 + (hash2(cx * 3 + 11, cy * 7 + 5) - 0.5) * jitter;
                const py = iy + dy + 0.5 + (hash2(cx * 5 + 17, cy * 13 + 3) - 0.5) * jitter;
                const d = Math.hypot(px - sx, py - sy);
                if (d < f1) {
                  f2 = f1;
                  f1 = d;
                } else if (d < f2) {
                  f2 = d;
                }
              }
            }
            const val = port === "edge" ? clamp01(1 - (f2 - f1) * 4) : clamp01(f1);
            return [val, val, val];
          },
        };
      }
      case "brick": {
        const scale = Math.max(1, Math.round(Number(node.params.scale ?? 4)));
        const mortar = Math.max(0.01, Math.min(0.4, Number(node.params.mortar ?? 0.06)));
        const offset = Number(node.params.offset ?? 0.5);
        const cBrick = parseHexRgb(node.params.colorA, [0.58, 0.25, 0.19]);
        const cMortar = parseHexRgb(node.params.colorB, [0.76, 0.75, 0.72]);
        return {
          spatial: true,
          sample: (u, v) => {
            const rowCount = scale * 2;
            const ry = v * rowCount;
            const row = Math.floor(ry);
            const fy = ry - row;
            const rx = u * scale + (row & 1 ? offset : 0);
            const col = Math.floor(rx);
            const fx = rx - col;
            const isMortar = fx < mortar || fx > 1 - mortar || fy < mortar * 1.4 || fy > 1 - mortar * 1.4;
            if (port === "fac" || port === "bump") {
              const s = isMortar ? 0 : 1;
              return [s, s, s];
            }
            if (isMortar) return cMortar;
            const tint = 0.88 + hash2(wrapInt(col, scale) + 19, wrapInt(row, rowCount) + 7) * 0.24;
            return [clamp01(cBrick[0] * tint), clamp01(cBrick[1] * tint), clamp01(cBrick[2] * tint)];
          },
        };
      }
      case "gradient": {
        const gradKind: ShaderGradientKind = node.params.gradKind ?? "linear";
        const angleRad = (Number(node.params.angle ?? 0) * Math.PI) / 180;
        const cA = parseHexRgb(node.params.colorA, [0.16, 0.18, 0.22]);
        const cB = parseHexRgb(node.params.colorB, [0.9, 0.91, 0.93]);
        return {
          spatial: true,
          sample: (u, v) => {
            let fv = u;
            if (gradKind === "radial") {
              fv = clamp01(Math.hypot(u - 0.5, v - 0.5) * 2);
            } else if (gradKind === "diagonal") {
              fv = clamp01((u + v) * 0.5);
            } else {
              const dx = u - 0.5;
              const dy = v - 0.5;
              fv = clamp01(0.5 + dx * Math.cos(angleRad) + dy * Math.sin(angleRad));
            }
            if (port === "fac") return [fv, fv, fv];
            return [
              cA[0] + (cB[0] - cA[0]) * fv,
              cA[1] + (cB[1] - cA[1]) * fv,
              cA[2] + (cB[2] - cA[2]) * fv,
            ];
          },
        };
      }
      case "bumpNormal": {
        const strength = Math.max(0.1, Number(node.params.strength ?? 1.5));
        const invert = Boolean(node.params.invert);
        const hField = evalInput(node.id, "height", constantScalar(0.5), next);
        const eps = 1 / Math.max(16, procSize);
        return {
          spatial: hField.spatial,
          sample: (u, v) => {
            const h0 = hField.sample(u, v)[0];
            if (port === "bump") {
              const b = clamp01(invert ? 1 - h0 : h0);
              return [b, b, b];
            }
            const hx = hField.sample((u + eps) % 1, v)[0] - hField.sample((u - eps + 1) % 1, v)[0];
            const hy = hField.sample(u, (v + eps) % 1)[0] - hField.sample(u, (v - eps + 1) % 1)[0];
            const sign = invert ? -1 : 1;
            const nx = -hx * strength * sign;
            const ny = -hy * strength * sign;
            const nz = 1;
            const inv = 1 / Math.hypot(nx, ny, nz);
            return [nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5];
          },
        };
      }
      case "triplanar": {
        const scale = Math.max(1, Number(node.params.scale ?? 3));
        const sharpness = Math.max(0.5, Math.min(16, Number(node.params.blendSharpness ?? 4)));
        const base = evalInput(
          node.id,
          "color",
          constantRgb(...parseHexRgb(node.params.colorA, [0.68, 0.66, 0.62])),
          next,
        );
        return {
          spatial: true,
          sample: (u, v) => {
            // World-seam-free blended projection mixing 3 offset periodic samples.
            const wx = Math.pow(0.5 + 0.5 * Math.cos(u * Math.PI * 2), sharpness);
            const wy = Math.pow(0.5 + 0.5 * Math.sin(v * Math.PI * 2), sharpness);
            const wz = 0.25;
            const wSum = wx + wy + wz;
            const sx = sampleFbm(u, v, scale, 3);
            const sy = sampleFbm((u + 0.37) % 1, (v + 0.19) % 1, scale, 3);
            const sz = sampleFbm((v + 0.61) % 1, (u + 0.43) % 1, scale, 3);
            const fac = clamp01((sx * wx + sy * wy + sz * wz) / wSum);
            if (port === "fac") return [fac, fac, fac];
            const c = base.sample(u, v);
            const mod = 0.8 + fac * 0.4;
            return [clamp01(c[0] * mod), clamp01(c[1] * mod), clamp01(c[2] * mod)];
          },
        };
      }
      case "edgeWear": {
        const wearAmount = clamp01(Number(node.params.wearAmount ?? 0.55));
        const curvScale = Math.max(0.5, Number(node.params.curvatureScale ?? 3));
        const hField = evalInput(node.id, "height", {
          spatial: true,
          sample: (u, v) => {
            const n = sampleFbm(u, v, 4, 3);
            return [n, n, n];
          },
        }, next);
        const eps = 1 / Math.max(16, procSize);
        return {
          spatial: true,
          sample: (u, v) => {
            const c = hField.sample(u, v)[0];
            const l = hField.sample((u - eps + 1) % 1, v)[0];
            const r = hField.sample((u + eps) % 1, v)[0];
            const d = hField.sample(u, (v - eps + 1) % 1)[0];
            const t = hField.sample(u, (v + eps) % 1)[0];
            const lap = Math.abs(4 * c - (l + r + d + t));
            const mask = clamp01(lap * curvScale * 6 * wearAmount + Math.max(0, c - 0.62) * wearAmount * 1.6);
            return [mask, mask, mask];
          },
        };
      }
      case "aoDirt": {
        const radius = Math.max(1, Math.min(4, Math.round(Number(node.params.dirtRadius ?? 2))));
        const contrast = Math.max(0.2, Number(node.params.dirtContrast ?? 1.5));
        const grime = parseHexRgb(node.params.colorA, [0.16, 0.14, 0.12]);
        const hField = evalInput(node.id, "height", {
          spatial: true,
          sample: (u, v) => {
            const n = sampleFbm(u, v, 5, 3);
            return [n, n, n];
          },
        }, next);
        const eps = radius / Math.max(16, procSize);
        return {
          spatial: true,
          sample: (u, v) => {
            const c = hField.sample(u, v)[0];
            const avg =
              (hField.sample((u - eps + 1) % 1, v)[0] +
                hField.sample((u + eps) % 1, v)[0] +
                hField.sample(u, (v - eps + 1) % 1)[0] +
                hField.sample(u, (v + eps) % 1)[0]) *
              0.25;
            const cavity = Math.max(0, avg - c) * 4 + Math.max(0, 0.45 - c);
            const mask = clamp01(cavity * contrast);
            if (port === "mask") return [mask, mask, mask];
            return [
              grime[0] * mask + (1 - mask),
              grime[1] * mask + (1 - mask),
              grime[2] * mask + (1 - mask),
            ];
          },
        };
      }
      case "heightBlend": {
        const contrast = Math.max(0.02, Math.min(1, Number(node.params.blendContrast ?? 0.2)));
        const offset = Number(node.params.heightOffset ?? 0);
        const a = evalInput(node.id, "a", constantRgb(...parseHexRgb(node.params.colorA, [0.62, 0.56, 0.48])), next);
        const b = evalInput(node.id, "b", constantRgb(...parseHexRgb(node.params.colorB, [0.28, 0.36, 0.24])), next);
        const hA = evalInput(node.id, "heightA", constantScalar(0.5), next);
        const hB = evalInput(node.id, "heightB", {
          spatial: true,
          sample: (u, v) => {
            const n = sampleFbm(u, v, 5, 3);
            return [n, n, n];
          },
        }, next);
        return {
          spatial: a.spatial || b.spatial || hA.spatial || hB.spatial,
          sample: (u, v) => {
            const va = hA.sample(u, v)[0];
            const vb = hB.sample(u, v)[0] + offset;
            const t = clamp01((vb - va) / contrast + 0.5);
            if (port === "fac") return [t, t, t];
            const ca = a.sample(u, v);
            const cb = b.sample(u, v);
            return [
              ca[0] + (cb[0] - ca[0]) * t,
              ca[1] + (cb[1] - ca[1]) * t,
              ca[2] + (cb[2] - ca[2]) * t,
            ];
          },
        };
      }
      case "colorRamp": {
        const fac = evalInput(
          node.id,
          "fac",
          constantScalar(0.5),
          next,
        );
        const cA = parseHexRgb(node.params.colorA, [0.15, 0.16, 0.18]);
        const cB = parseHexRgb(node.params.colorB, [0.85, 0.84, 0.82]);
        const low = Number(node.params.low ?? 0.2);
        const high = Math.max(low + 1e-4, Number(node.params.high ?? 0.8));
        return {
          spatial: fac.spatial,
          sample: (u, v) => {
            const fv = fac.sample(u, v)[0];
            const t = clamp01((fv - low) / (high - low));
            return [
              cA[0] + (cB[0] - cA[0]) * t,
              cA[1] + (cB[1] - cA[1]) * t,
              cA[2] + (cB[2] - cA[2]) * t,
            ];
          },
        };
      }
      case "mixColor": {
        const fac = evalInput(
          node.id,
          "fac",
          constantScalar(clamp01(Number(node.params.fac ?? 0.5))),
          next,
        );
        const a = evalInput(
          node.id,
          "a",
          constantRgb(...parseHexRgb(node.params.colorA, [0.7, 0.7, 0.7])),
          next,
        );
        const b = evalInput(
          node.id,
          "b",
          constantRgb(...parseHexRgb(node.params.colorB, [0.3, 0.3, 0.3])),
          next,
        );
        const mode: ShaderMixMode = node.params.mode ?? "mix";
        return {
          spatial: fac.spatial || a.spatial || b.spatial,
          sample: (u, v) => {
            const fv = clamp01(fac.sample(u, v)[0]);
            const ca = a.sample(u, v);
            const cb = b.sample(u, v);
            if (mode === "multiply") {
              return [
                ca[0] * (1 - fv + fv * cb[0]),
                ca[1] * (1 - fv + fv * cb[1]),
                ca[2] * (1 - fv + fv * cb[2]),
              ];
            }
            if (mode === "add") {
              return [
                clamp01(ca[0] + cb[0] * fv),
                clamp01(ca[1] + cb[1] * fv),
                clamp01(ca[2] + cb[2] * fv),
              ];
            }
            return [
              ca[0] + (cb[0] - ca[0]) * fv,
              ca[1] + (cb[1] - ca[1]) * fv,
              ca[2] + (cb[2] - ca[2]) * fv,
            ];
          },
        };
      }
      case "math": {
        const op: ShaderMathOp = node.params.op ?? "mul";
        const a = evalInput(node.id, "a", constantScalar(Number(node.params.a ?? 0.5)), next);
        const b = evalInput(node.id, "b", constantScalar(Number(node.params.b ?? 0.5)), next);
        return {
          spatial: a.spatial || b.spatial,
          sample: (u, v) => {
            const av = a.sample(u, v)[0];
            const bv = b.sample(u, v)[0];
            let r = av;
            switch (op) {
              case "add": r = av + bv; break;
              case "sub": r = av - bv; break;
              case "mul": r = av * bv; break;
              case "invert": r = 1 - av; break;
              case "power": r = Math.pow(Math.max(0, av), Math.max(0.05, bv)); break;
              case "clamp": r = clamp01(av); break;
            }
            return [r, r, r];
          },
        };
      }
      default:
        return constantScalar(0.5);
    }
  };

  return { evalInput };
}

function bakeField(
  field: FieldEval,
  size: number,
): { mean: [number, number, number]; pngUrl: string | null } {
  if (!field.spatial) {
    const c = field.sample(0.5, 0.5);
    return { mean: [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])], pngUrl: null };
  }
  const rgba = new Uint8Array(size * size * 4);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const c = field.sample(u, v);
      const r = clamp01(c[0]);
      const g = clamp01(c[1]);
      const b = clamp01(c[2]);
      sr += r;
      sg += g;
      sb += b;
      const i = (y * size + x) * 4;
      rgba[i] = clampByte(r * 255);
      rgba[i + 1] = clampByte(g * 255);
      rgba[i + 2] = clampByte(b * 255);
      rgba[i + 3] = 255;
    }
  }
  const count = size * size;
  return {
    mean: [sr / count, sg / count, sb / count],
    pngUrl: encodeRgbaToPngDataUrl(rgba, size, size),
  };
}

function makeTex(slot: TextureSlot, path: string): MaterialTexture {
  return {
    slot,
    path,
    enabled: true,
    repeat: { u: 1, v: 1 },
    offset: { u: 0, v: 0 },
    rotation: 0,
    blend: 1,
  };
}

const toMatColor = (rgb: readonly [number, number, number]): MaterialColor => ({
  r: clamp01(rgb[0]),
  g: clamp01(rgb[1]),
  b: clamp01(rgb[2]),
  a: 1,
});

/**
 * Compile a `ShaderGraphDoc` into a Draft `Material` patch containing PBR values,
 * baked seamless PNG data-URL texture slots, and the persisted `shaderGraph`.
 */
export function compileShaderGraphToMaterialPatch(
  graph: ShaderGraphDoc,
  texSize = 64,
): Partial<Material> {
  const safeSize = Math.max(8, Math.min(256, Math.round(texSize)));
  const outNode = graph.nodes.find((n) => n.kind === "output");
  if (!outNode) {
    return { shaderGraph: cloneShaderGraph(graph) };
  }

  const { evalInput } = makeEvaluator(graph, safeSize);
  const visited = new Set<string>([outNode.id]);

  const baseField = evalInput(
    outNode.id,
    "baseColor",
    constantRgb(...parseHexRgb(outNode.params.baseColor, [0.72, 0.72, 0.72])),
    visited,
  );
  const roughField = evalInput(
    outNode.id,
    "roughness",
    constantScalar(clamp01(Number(outNode.params.roughness ?? 0.5))),
    visited,
  );
  const metalField = evalInput(
    outNode.id,
    "metallic",
    constantScalar(clamp01(Number(outNode.params.metallic ?? 0))),
    visited,
  );
  const emitField = evalInput(
    outNode.id,
    "emission",
    constantRgb(...parseHexRgb(outNode.params.emission, [0, 0, 0])),
    visited,
  );
  const bumpField = evalInput(
    outNode.id,
    "bump",
    constantScalar(clamp01(Number(outNode.params.bump ?? 0))),
    visited,
  );
  const opacityField = evalInput(
    outNode.id,
    "opacity",
    constantScalar(clamp01(Number(outNode.params.opacity ?? 1))),
    visited,
  );
  const coatField = evalInput(
    outNode.id,
    "clearcoat",
    constantScalar(clamp01(Number(outNode.params.clearcoat ?? 0))),
    visited,
  );

  const baseBaked = bakeField(baseField, safeSize);
  const roughBaked = bakeField(roughField, safeSize);
  const metalBaked = bakeField(metalField, safeSize);
  const emitBaked = bakeField(emitField, safeSize);
  const bumpBaked = bakeField(bumpField, safeSize);
  const opacityBaked = bakeField(opacityField, safeSize);
  const coatBaked = bakeField(coatField, safeSize);

  const textures: MaterialTexture[] = [];
  if (baseBaked.pngUrl) textures.push(makeTex("diffuse", baseBaked.pngUrl));
  if (roughBaked.pngUrl) textures.push(makeTex("pbrRoughness", roughBaked.pngUrl));
  if (metalBaked.pngUrl) textures.push(makeTex("pbrMetallic", metalBaked.pngUrl));
  if (emitBaked.pngUrl) textures.push(makeTex("pbrEmission", emitBaked.pngUrl));
  if (bumpBaked.pngUrl) textures.push(makeTex("bump", bumpBaked.pngUrl));
  if (opacityBaked.pngUrl) textures.push(makeTex("transparency", opacityBaked.pngUrl));

  const diffuse = toMatColor(baseBaked.mean);
  const emission = toMatColor(emitBaked.mean);
  const roughness = clamp01(roughBaked.mean[0]);
  const metallic = clamp01(metalBaked.mean[0]);
  const opacity = clamp01(opacityBaked.mean[0]);
  const clearcoat = clamp01(coatBaked.mean[0]);

  return {
    diffuse,
    ambient: toMatColor([diffuse.r * 0.25, diffuse.g * 0.25, diffuse.b * 0.25]),
    emission,
    shine: Math.round((1 - roughness) * 255),
    reflectivity: metallic,
    transparency: 1 - opacity,
    textures,
    pbr: {
      baseColor: diffuse,
      metallic,
      roughness,
      specular: 0.5,
      specularTint: 0,
      subsurface: 0,
      subsurfaceScatteringColor: { r: 1, g: 1, b: 1, a: 1 },
      subsurfaceScatteringRadius: 0,
      anisotropic: 0,
      anisotropicRotation: 0,
      sheen: 0,
      sheenTint: 0.5,
      clearcoat,
      clearcoatRoughness: 0.15,
      opacity,
      opacityIor: 1.5,
      opacityRoughness: roughness,
      emission,
    },
    shaderGraph: cloneShaderGraph(graph),
  };
}

/** Build a preview `Material` combining `base` with the compiled `graph`. */
export function previewMaterialForGraph(base: Material, graph: ShaderGraphDoc): Material {
  const patch = compileShaderGraphToMaterialPatch(graph, 48);
  return {
    ...ON_MATERIAL_DEFAULTS,
    ...base,
    ...patch,
  };
}

/** Build a default editable node graph matching an existing material. */
export function defaultShaderGraphForMaterial(m: Material): ShaderGraphDoc {
  if (m.shaderGraph && isShaderGraphDoc(m.shaderGraph)) {
    return cloneShaderGraph(m.shaderGraph);
  }
  const baseHex = rgbToHex(
    m.pbr?.baseColor.r ?? m.diffuse.r,
    m.pbr?.baseColor.g ?? m.diffuse.g,
    m.pbr?.baseColor.b ?? m.diffuse.b,
  );
  const emitHex = rgbToHex(
    m.pbr?.emission.r ?? m.emission.r,
    m.pbr?.emission.g ?? m.emission.g,
    m.pbr?.emission.b ?? m.emission.b,
  );
  const roughness = m.pbr?.roughness ?? (m.shine > 0 ? 1 - m.shine / 255 : 0.5);
  const metallic = m.pbr?.metallic ?? m.reflectivity;
  const opacity = m.pbr?.opacity ?? 1 - m.transparency;
  const clearcoat = m.pbr?.clearcoat ?? 0;

  return {
    version: 1,
    nodes: [
      { id: "n-col", kind: "color", x: 30, y: 40, params: { hex: baseHex } },
      { id: "n-rough", kind: "value", x: 30, y: 170, params: { value: Number(roughness.toFixed(2)) } },
      { id: "n-metal", kind: "value", x: 30, y: 270, params: { value: Number(metallic.toFixed(2)) } },
      {
        id: "n-out",
        kind: "output",
        x: 340,
        y: 60,
        params: {
          baseColor: baseHex,
          roughness: Number(roughness.toFixed(2)),
          metallic: Number(metallic.toFixed(2)),
          emission: emitHex,
          opacity: Number(opacity.toFixed(2)),
          clearcoat: Number(clearcoat.toFixed(2)),
          bump: 0,
        },
      },
    ],
    edges: [
      { id: "e-1", fromNode: "n-col", fromPort: "color", toNode: "n-out", toPort: "baseColor" },
      { id: "e-2", fromNode: "n-rough", fromPort: "value", toNode: "n-out", toPort: "roughness" },
      { id: "e-3", fromNode: "n-metal", fromPort: "value", toNode: "n-out", toPort: "metallic" },
    ],
  };
}

export const SHADER_GRAPH_TEMPLATE_IDS = [
  "architecturalWood",
  "weatheredConcrete",
  "brushedMetal",
  "frostedGlass",
  "checkeredTile",
] as const;

export type ShaderGraphTemplateId = (typeof SHADER_GRAPH_TEMPLATE_IDS)[number];

export const SHADER_GRAPH_TEMPLATES: Readonly<Record<ShaderGraphTemplateId, ShaderGraphDoc>> = {
  architecturalWood: {
    version: 1,
    nodes: [
      { id: "t-wood", kind: "procedural", x: 20, y: 40, params: { kind: "wood", scale: 1 } },
      { id: "t-tint", kind: "color", x: 20, y: 210, params: { hex: "#6e472b" } },
      { id: "t-mix", kind: "mixColor", x: 240, y: 50, params: { mode: "multiply", fac: 0.35 } },
      { id: "t-out", kind: "output", x: 460, y: 60, params: { roughness: 0.48, metallic: 0, clearcoat: 0.35, opacity: 1 } },
    ],
    edges: [
      { id: "te-1", fromNode: "t-wood", fromPort: "color", toNode: "t-mix", toPort: "a" },
      { id: "te-2", fromNode: "t-tint", fromPort: "color", toNode: "t-mix", toPort: "b" },
      { id: "te-3", fromNode: "t-mix", fromPort: "color", toNode: "t-out", toPort: "baseColor" },
      { id: "te-4", fromNode: "t-wood", fromPort: "bump", toNode: "t-out", toPort: "bump" },
      { id: "te-5", fromNode: "t-wood", fromPort: "roughness", toNode: "t-out", toPort: "roughness" },
    ],
  },
  weatheredConcrete: {
    version: 1,
    nodes: [
      { id: "t-conc", kind: "procedural", x: 20, y: 30, params: { kind: "concrete", scale: 1 } },
      { id: "t-noise", kind: "noise", x: 20, y: 190, params: { scale: 6, detail: 4, contrast: 1.4 } },
      { id: "t-ramp", kind: "colorRamp", x: 240, y: 190, params: { colorA: "#585b5e", colorB: "#cfd1d2", low: 0.25, high: 0.78 } },
      { id: "t-mix", kind: "mixColor", x: 460, y: 50, params: { mode: "multiply", fac: 0.45 } },
      { id: "t-out", kind: "output", x: 680, y: 60, params: { roughness: 0.88, metallic: 0, opacity: 1 } },
    ],
    edges: [
      { id: "te-1", fromNode: "t-noise", fromPort: "fac", toNode: "t-ramp", toPort: "fac" },
      { id: "te-2", fromNode: "t-conc", fromPort: "color", toNode: "t-mix", toPort: "a" },
      { id: "te-3", fromNode: "t-ramp", fromPort: "color", toNode: "t-mix", toPort: "b" },
      { id: "te-4", fromNode: "t-mix", fromPort: "color", toNode: "t-out", toPort: "baseColor" },
      { id: "te-5", fromNode: "t-conc", fromPort: "bump", toNode: "t-out", toPort: "bump" },
      { id: "te-6", fromNode: "t-noise", fromPort: "fac", toNode: "t-out", toPort: "roughness" },
    ],
  },
  brushedMetal: {
    version: 1,
    nodes: [
      { id: "t-br", kind: "procedural", x: 20, y: 40, params: { kind: "brushed", scale: 1 } },
      { id: "t-met", kind: "value", x: 20, y: 200, params: { value: 0.94 } },
      { id: "t-math", kind: "math", x: 240, y: 140, params: { op: "mul", b: 0.65 } },
      { id: "t-out", kind: "output", x: 460, y: 60, params: { baseColor: "#cfd4dc", roughness: 0.25, metallic: 0.94, opacity: 1 } },
    ],
    edges: [
      { id: "te-1", fromNode: "t-br", fromPort: "color", toNode: "t-out", toPort: "baseColor" },
      { id: "te-2", fromNode: "t-br", fromPort: "roughness", toNode: "t-math", toPort: "a" },
      { id: "te-3", fromNode: "t-math", fromPort: "value", toNode: "t-out", toPort: "roughness" },
      { id: "te-4", fromNode: "t-met", fromPort: "value", toNode: "t-out", toPort: "metallic" },
      { id: "te-5", fromNode: "t-br", fromPort: "bump", toNode: "t-out", toPort: "bump" },
    ],
  },
  frostedGlass: {
    version: 1,
    nodes: [
      { id: "t-col", kind: "color", x: 20, y: 40, params: { hex: "#d6edf5" } },
      { id: "t-noise", kind: "noise", x: 20, y: 160, params: { scale: 8, detail: 3, contrast: 0.6 } },
      { id: "t-math", kind: "math", x: 240, y: 160, params: { op: "mul", b: 0.5 } },
      { id: "t-op", kind: "value", x: 240, y: 280, params: { value: 0.42 } },
      { id: "t-out", kind: "output", x: 460, y: 60, params: { baseColor: "#d6edf5", roughness: 0.3, metallic: 0.02, opacity: 0.42 } },
    ],
    edges: [
      { id: "te-1", fromNode: "t-col", fromPort: "color", toNode: "t-out", toPort: "baseColor" },
      { id: "te-2", fromNode: "t-noise", fromPort: "fac", toNode: "t-math", toPort: "a" },
      { id: "te-3", fromNode: "t-math", fromPort: "value", toNode: "t-out", toPort: "roughness" },
      { id: "te-4", fromNode: "t-op", fromPort: "value", toNode: "t-out", toPort: "opacity" },
    ],
  },
  checkeredTile: {
    version: 1,
    nodes: [
      { id: "t-chk", kind: "checker", x: 20, y: 40, params: { colorA: "#2b3038", colorB: "#eceef0", scale: 4 } },
      { id: "t-rgh", kind: "math", x: 240, y: 170, params: { op: "mul", b: 0.25 } },
      { id: "t-out", kind: "output", x: 460, y: 60, params: { roughness: 0.22, metallic: 0, clearcoat: 0.4, opacity: 1 } },
    ],
    edges: [
      { id: "te-1", fromNode: "t-chk", fromPort: "color", toNode: "t-out", toPort: "baseColor" },
      { id: "te-2", fromNode: "t-chk", fromPort: "fac", toNode: "t-rgh", toPort: "a" },
      { id: "te-3", fromNode: "t-rgh", fromPort: "value", toNode: "t-out", toPort: "roughness" },
    ],
  },
};

// ── .shader.txt DSL, lock enforcement & LLM reference ──────────────────────

function fmtShaderVal(v: unknown): string {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(4)));
  if (typeof v === "boolean") return String(v);
  return JSON.stringify(String(v));
}

function stableShaderParamsJson(params: ShaderNodeParams): string {
  const out: Record<string, unknown> = {};
  const rec = params as Record<string, unknown>;
  for (const k of Object.keys(rec).sort()) {
    const v = rec[k];
    if (v !== undefined) out[k] = v;
  }
  return JSON.stringify(out);
}

function incomingShaderEdgesSig(graph: ShaderGraphDoc, nodeId: string): string {
  return graph.edges
    .filter((e) => e.toNode === nodeId)
    .map((e) => `${e.toPort}<=${e.fromNode}.${e.fromPort}`)
    .sort()
    .join("|");
}

/** Print a `ShaderGraphDoc` in compact `.shader.txt` form for AI/MCP/text editing. */
export function printShaderGraph(graph: ShaderGraphDoc): string {
  const lines: string[] = [];
  const inEdges = new Map<string, ShaderEdge[]>();
  for (const e of graph.edges) {
    const arr = inEdges.get(e.toNode) ?? [];
    arr.push(e);
    inEdges.set(e.toNode, arr);
  }
  for (const n of graph.nodes) {
    const parts: string[] = [];
    const rec = n.params as Record<string, unknown>;
    for (const k of Object.keys(rec).sort()) {
      const v = rec[k];
      if (v === undefined) continue;
      parts.push(`${k}: ${fmtShaderVal(v)}`);
    }
    const wired = (inEdges.get(n.id) ?? []).sort((a, b) => a.toPort.localeCompare(b.toPort));
    for (const e of wired) {
      parts.push(`${e.toPort}: ${e.fromNode}.${e.fromPort}`);
    }
    const at = " @ " + Math.round(n.x) + "," + Math.round(n.y);
    const group = n.group ? " [group:" + n.group + "]" : "";
    const lock = n.locked ? " [locked]" : "";
    lines.push([n.id, " = ", n.kind, "(", parts.join(", "), ")", at, group, lock].join(""));
  }
  return lines.join("\n");
}

function parseShaderArgList(raw: string): { key: string; value: string }[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const pairs: { key: string; value: string }[] = [];
  let buf = "";
  let inQuote = false;
  let escape = false;
  const pushOne = (chunk: string): boolean => {
    const c = chunk.trim();
    if (!c) return true;
    const colon = c.indexOf(":");
    if (colon <= 0) return false;
    pairs.push({ key: c.slice(0, colon).trim(), value: c.slice(colon + 1).trim() });
    return true;
  };
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (escape) {
      buf += ch;
      escape = false;
      continue;
    }
    if (ch === "\\" && inQuote) {
      buf += ch;
      escape = true;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
      buf += ch;
      continue;
    }
    if (ch === "," && !inQuote) {
      if (!pushOne(buf)) return null;
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (inQuote || !pushOne(buf)) return null;
  return pairs;
}

/** Parse `.shader.txt` into a validated `ShaderGraphDoc`. */
export function parseShaderGraph(
  text: string,
): { readonly graph: ShaderGraphDoc } | { readonly error: string; readonly line?: number } {
  const nodes: ShaderNode[] = [];
  const pendingEdges: { fromNode: string; fromPort: string; toNode: string; toPort: string; line: number }[] = [];
  const seenIds = new Set<string>();
  const lines = text.split(/\r?\n|;/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let line = lines[i]!.trim();
    if (!line || line.startsWith("#")) continue;

    let locked = false;
    let group: string | undefined;
    // Strip trailing [locked] and [group:Name] tags in either order.
    let changed = true;
    while (changed) {
      changed = false;
      if (line.endsWith("[locked]")) {
        locked = true;
        line = line.slice(0, -"[locked]".length).trim();
        changed = true;
      } else {
        const gm = /\[group:([^\]]+)\]$/.exec(line);
        if (gm) {
          group = gm[1]!.trim() || undefined;
          line = line.slice(0, gm.index).trim();
          changed = true;
        }
      }
    }

    let x = 40 + (nodes.length % 4) * 200;
    let y = 40 + Math.floor(nodes.length / 4) * 160;
    const atMatch = /@\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(line);
    if (atMatch) {
      x = Number(atMatch[1]);
      y = Number(atMatch[2]);
      line = line.slice(0, atMatch.index).trim();
    }

    const head = /^([A-Za-z_][\w-]*)\s*=\s*([A-Za-z_][\w-]*)\s*\(([\s\S]*)\)$/.exec(line);
    if (!head) return { error: "invalid syntax", line: lineNo };
    const id = head[1]!;
    const kindRaw = head[2]!;
    const argsRaw = head[3]!;
    if (!(SHADER_NODE_KINDS as readonly string[]).includes(kindRaw)) {
      return { error: `unknown node kind: ${kindRaw}`, line: lineNo };
    }
    const kind = kindRaw as ShaderNodeKind;
    if (seenIds.has(id)) return { error: `duplicate node: ${id}`, line: lineNo };
    seenIds.add(id);

    const pairs = parseShaderArgList(argsRaw);
    if (!pairs) return { error: "invalid argument list", line: lineNo };

    const validInputs = new Set(SHADER_NODE_INPUTS[kind].map((s) => s.port));
    const params: Record<string, unknown> = {};
    for (const pair of pairs) {
      const ref = /^([A-Za-z_][\w-]*)\.([A-Za-z_][\w-]*)$/.exec(pair.value);
      if (ref && validInputs.has(pair.key)) {
        pendingEdges.push({
          fromNode: ref[1]!,
          fromPort: ref[2]!,
          toNode: id,
          toPort: pair.key,
          line: lineNo,
        });
        continue;
      }
      if (pair.value.startsWith('"') && pair.value.endsWith('"')) {
        try {
          params[pair.key] = JSON.parse(pair.value);
        } catch {
          return { error: `invalid string: ${pair.key}`, line: lineNo };
        }
      } else if (pair.value === "true" || pair.value === "false") {
        params[pair.key] = pair.value === "true";
      } else if (/^-?\d+(?:\.\d+)?$/.test(pair.value)) {
        params[pair.key] = Number(pair.value);
      } else {
        params[pair.key] = pair.value;
      }
    }

    nodes.push({
      id,
      kind,
      x,
      y,
      params: params as ShaderNodeParams,
      ...(locked ? { locked: true } : {}),
      ...(group ? { group } : {}),
    });
  }

  if (nodes.length === 0) return { error: "empty shader graph" };
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edges: ShaderEdge[] = [];
  for (let i = 0; i < pendingEdges.length; i++) {
    const pe = pendingEdges[i]!;
    const src = nodeById.get(pe.fromNode);
    const dst = nodeById.get(pe.toNode);
    if (!src || !dst) return { error: `missing node for edge ${pe.fromNode}.${pe.fromPort}`, line: pe.line };
    if (!SHADER_NODE_OUTPUTS[src.kind].some((s) => s.port === pe.fromPort)) {
      return { error: `unknown output port ${pe.fromNode}.${pe.fromPort}`, line: pe.line };
    }
    if (!SHADER_NODE_INPUTS[dst.kind].some((s) => s.port === pe.toPort)) {
      return { error: `unknown input port ${pe.toNode}.${pe.toPort}`, line: pe.line };
    }
    if (wouldCreateCycle(edges, pe.fromNode, pe.toNode)) {
      return { error: `cycle detected at ${pe.toNode}`, line: pe.line };
    }
    edges.push({
      id: `e-${i + 1}`,
      fromNode: pe.fromNode,
      fromPort: pe.fromPort,
      toNode: pe.toNode,
      toPort: pe.toPort,
    });
  }

  return { graph: { version: 1, nodes, edges } };
}

/** Parse a built-in template id, raw JSON `ShaderGraphDoc`, or `.shader.txt`. */
export function parseShaderGraphInput(
  raw: string,
): { readonly graph: ShaderGraphDoc } | { readonly error: string; readonly line?: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: "empty shader graph" };
  if ((SHADER_GRAPH_TEMPLATE_IDS as readonly string[]).includes(trimmed)) {
    return { graph: cloneShaderGraph(SHADER_GRAPH_TEMPLATES[trimmed as ShaderGraphTemplateId]) };
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!isShaderGraphDoc(parsed)) return { error: "invalid shader graph JSON" };
      return { graph: cloneShaderGraph(parsed) };
    } catch {
      return { error: "invalid JSON" };
    }
  }
  return parseShaderGraph(trimmed);
}

/** Return sorted node IDs if `next` removes, unlocks, modifies, or rewires any `[locked]` node from `before`. */
export function shaderGraphLockViolation(
  before: ShaderGraphDoc | undefined,
  next: ShaderGraphDoc,
): readonly string[] {
  if (!before) return [];
  const locked = before.nodes.filter((n) => n.locked);
  if (locked.length === 0) return [];
  const nextById = new Map(next.nodes.map((n) => [n.id, n]));
  const offenders: string[] = [];
  for (const orig of locked) {
    const nxt = nextById.get(orig.id);
    if (
      !nxt ||
      !nxt.locked ||
      nxt.kind !== orig.kind ||
      stableShaderParamsJson(nxt.params) !== stableShaderParamsJson(orig.params) ||
      incomingShaderEdgesSig(next, orig.id) !== incomingShaderEdgesSig(before, orig.id)
    ) {
      offenders.push(orig.id);
    }
  }
  return offenders.sort();
}

/** Compact `.shader.txt` node & template reference for LLM prompts and MCP clients. */
export function buildShaderGraphLlmReference(): string {
  const rows = SHADER_NODE_KINDS.map((k) => {
    const ins = SHADER_NODE_INPUTS[k].map((s) => `${s.port}:${s.kind}`).join(",") || "-";
    const outs = SHADER_NODE_OUTPUTS[k].map((s) => `${s.port}:${s.kind}`).join(",") || "-";
    return `${k}(${ins})->${outs}`;
  });
  return [
    "Shader .shader.txt: id = kind(param: val, port: src.out) @ x,y [group:Name] [locked]",
    "Kinds: " + rows.join(" | "),
    "Templates: " + SHADER_GRAPH_TEMPLATE_IDS.join(", "),
  ].join("\n");
}
