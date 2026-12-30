import {
  ON_MATERIAL_DEFAULTS,
  type Material,
  type MaterialColor,
  type MaterialTexture,
} from "../scene/material";
import type { Entity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import type { BaseUnit } from "../units/units";

export const PROCEDURAL_TEXTURE_IDS = [
  "wood",
  "concrete",
  "brick",
  "brushed",
  "checker",
  "marble",
  "tile",
  "fabric",
  "noise",
  "terrazzo",
  "plaster",
  "asphalt",
  "slate",
  "granite",
] as const;

export type ProceduralTextureId = (typeof PROCEDURAL_TEXTURE_IDS)[number];

export const MATERIAL_PRESET_NAMES = [
  "OakWood",
  "Concrete",
  "Brick",
  "BrushedSteel",
  "Copper",
  "Glass",
  "Checker",
  "Marble",
  "CeramicTile",
  "Fabric",
  "WalnutWood",
  "Limestone",
  "Granite",
  "Terrazzo",
  "Plaster",
  "Asphalt",
  "BlackSteel",
  "Brass",
  "FrostedGlass",
  "Slate",
] as const;

export type MaterialPresetName = (typeof MATERIAL_PRESET_NAMES)[number];

/**
 * Derive world-space box-projection UV scale from the drawing's base unit so
 * procedural architectural textures (~1.2 m per tile) never appear microscopic
 * or stretched on millimeter BIM models or meter/inch CAD drawings.
 */
export function uvScaleForBaseUnit(
  baseUnit: BaseUnit,
  opts?: { isBim?: boolean; extentDiagonal?: number },
): number {
  if (opts?.isBim) return 1 / 1200;
  switch (baseUnit) {
    case "millimeters":
      return 1 / 1200;
    case "centimeters":
      return 1 / 120;
    case "meters":
      return 1 / 1.2;
    case "inches":
      return 1 / 48;
    case "feet":
      return 1 / 4;
    case "unitless":
    default:
      return (opts?.extentDiagonal ?? 0) > 5000 ? 1 / 1200 : 0.08;
  }
}

/**
 * Triplanar box-projection UV generator from world vertex positions & face normals.
 * Chooses `(u, v)` from the two axes orthogonal to the dominant normal axis so
 * horizontal faces project XY, front/back project XZ, and left/right project YZ.
 */
export function generateBoxUVs(
  positions: Float32Array,
  normals: Float32Array,
  scale = 0.08,
): Float32Array {
  const vertexCount = Math.floor(positions.length / 3);
  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    const z = positions[i * 3 + 2]!;
    const nx = Math.abs(normals[i * 3] ?? 0);
    const ny = Math.abs(normals[i * 3 + 1] ?? 0);
    const nz = Math.abs(normals[i * 3 + 2] ?? 1);

    let u: number;
    let v: number;
    if (nx >= ny && nx >= nz) {
      u = y * scale;
      v = z * scale;
    } else if (ny >= nx && ny >= nz) {
      u = x * scale;
      v = z * scale;
    } else {
      u = x * scale;
      v = y * scale;
    }
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  return uvs;
}

/** Resolve explicit entity material, or fall back to its layer material. */
export function resolveEntityMaterial(e: Entity, drawing: Drawing): Material | null {
  if (e.material) {
    const m = drawing.material(e.material);
    if (m) return m;
  }
  const layer = drawing.layer(e.layerId);
  if (layer?.material) {
    const m = drawing.material(layer.material);
    if (m) return m;
  }
  return null;
}

export interface PbrMaterialProps {
  readonly color: MaterialColor;
  readonly emissive: MaterialColor;
  readonly roughness: number;
  readonly metalness: number;
  readonly opacity: number;
  readonly transparent: boolean;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly diffuseTex: MaterialTexture | null;
  readonly roughnessTex: MaterialTexture | null;
  readonly metalnessTex: MaterialTexture | null;
  readonly bumpTex: MaterialTexture | null;
  readonly opacityTex: MaterialTexture | null;
  readonly emissiveTex: MaterialTexture | null;
  readonly aoTex: MaterialTexture | null;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Extract Three.js-ready PBR parameters and enabled texture slots from a Draft Material. */
export function extractPbrProps(
  m: Material,
  defaults: { roughness: number; metalness: number } = { roughness: 0.45, metalness: 0.15 },
): PbrMaterialProps {
  const color = m.pbr?.baseColor ?? m.diffuse;
  const emissive = m.pbr?.emission ?? m.emission;
  const roughness = clamp01(
    m.pbr?.roughness !== undefined
      ? m.pbr.roughness
      : m.shine > 0
        ? 1 - clamp01(m.shine / 255)
        : defaults.roughness,
  );
  const metalness = clamp01(
    m.pbr?.metallic !== undefined
      ? m.pbr.metallic
      : m.reflectivity > 0
        ? m.reflectivity
        : defaults.metalness,
  );
  const opacity = clamp01(
    m.pbr?.opacity !== undefined ? m.pbr.opacity : 1 - clamp01(m.transparency),
  );
  const clearcoat = clamp01(m.pbr?.clearcoat ?? 0);
  const clearcoatRoughness = Math.max(0.04, clamp01(m.pbr?.clearcoatRoughness ?? 0.1));
  const findTex = (slot: MaterialTexture["slot"]): MaterialTexture | null =>
    m.textures.find((t) => t.enabled && t.slot === slot && t.path.trim() !== "") ?? null;

  const opacityTex = findTex("transparency");
  return {
    color,
    emissive,
    roughness,
    metalness,
    opacity,
    transparent: opacity < 0.999 || opacityTex !== null,
    clearcoat,
    clearcoatRoughness,
    diffuseTex: findTex("diffuse"),
    roughnessTex: findTex("pbrRoughness"),
    metalnessTex: findTex("pbrMetallic"),
    bumpTex: findTex("bump") ?? findTex("pbrClearcoatBump"),
    opacityTex,
    emissiveTex: findTex("pbrEmission"),
    aoTex: findTex("pbrAmbientOcclusion"),
  };
}

/** Parse a `procedural:<kind>` texture path. */
export function isProceduralTexturePath(path: string): ProceduralTextureId | null {
  if (!path.startsWith("procedural:")) return null;
  const id = path.slice("procedural:".length).trim().toLowerCase();
  if ((PROCEDURAL_TEXTURE_IDS as readonly string[]).includes(id)) {
    return id as ProceduralTextureId;
  }
  return null;
}

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function wrapInt(n: number, period: number): number {
  const m = n % period;
  return m < 0 ? m + period : m;
}

function periodicNoise(nx: number, ny: number, px: number, py: number): number {
  const sx = nx * px;
  const sy = ny * py;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = wrapInt(ix, px);
  const x1 = wrapInt(ix + 1, px);
  const y0 = wrapInt(iy, py);
  const y1 = wrapInt(iy + 1, py);
  const a = hash2d(x0, y0);
  const b = hash2d(x1, y0);
  const c = hash2d(x0, y1);
  const d = hash2d(x1, y1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function periodicFbm(nx: number, ny: number, px: number, py: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(nx, ny, px * freq, py * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Generate seamless tileable RGBA diffuse, bump, and roughness maps for built-in procedural textures. */
export function generateProceduralTextureData(
  kind: ProceduralTextureId,
  size = 128,
): { diffuse: Uint8Array; bump: Uint8Array; roughness: Uint8Array; size: number } {
  const diffuse = new Uint8Array(size * size * 4);
  const bump = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const idx = (y * size + x) * 4;
      let r = 200;
      let g = 200;
      let b = 200;
      let h = 128;
      let rough = 128;

      if (kind === "wood") {
        // Architectural quarter-sawn oak planks with subtle board joints and organic grain
        const planks = 4;
        const plankIdx = Math.floor(ny * planks);
        const plankY = (ny * planks) % 1;
        const seam = plankY < 0.025;
        const warp = periodicFbm(nx, ny + plankIdx * 0.23, 2, 12, 3) * 0.9;
        const ring = Math.sin((ny * planks * 4 + warp) * Math.PI * 2) * 0.5 + 0.5;
        const fiber = periodicFbm(nx + plankIdx * 0.17, ny, 24, 6, 2);
        const plankTone = (hash2d(plankIdx, 7) - 0.5) * 0.14;
        const shade = Math.max(0, Math.min(1, ring * 0.45 + fiber * 0.55 + plankTone));
        if (seam) {
          r = 92;
          g = 62;
          b = 36;
          h = 58;
          rough = 190;
        } else {
          r = 152 + shade * 54;
          g = 108 + shade * 42;
          b = 64 + shade * 28;
          h = 108 + shade * 78;
          rough = 92 + (1 - shade) * 58;
        }
      } else if (kind === "concrete") {
        // Honed architectural precast panels with subtle form joints & fine aggregate
        const panelSeam = ((nx * 2) % 1) < 0.015 || ((ny * 2) % 1) < 0.015;
        const shade =
          periodicFbm(nx, ny, 4, 4, 3) * 0.68 +
          periodicNoise(nx, ny, 20, 20) * 0.24 +
          hash2d(x, y) * 0.08;
        if (panelSeam) {
          r = 132;
          g = 134;
          b = 136;
          h = 62;
          rough = 228;
        } else {
          const c = 152 + shade * 46;
          r = c;
          g = c + 1;
          b = c + 2;
          h = 92 + shade * 96;
          rough = 188 + (1 - shade) * 44;
        }
      } else if (kind === "brick") {
        // Crisp 8-row x 4-col running bond masonry with tight recessed mortar joints
        const rows = 8;
        const cols = 4;
        const row = Math.floor(ny * rows);
        const rowY = (ny * rows) % 1;
        const shift = (row % 2) * 0.5;
        const colCoord = (nx * cols + shift) % cols;
        const colIdx = Math.floor(colCoord);
        const colX = colCoord % 1;
        const mortar = rowY < 0.09 || colX < 0.045;
        const grain = periodicFbm(nx, ny, 16, 16, 2) * 20;
        if (mortar) {
          r = 204 + grain * 0.25;
          g = 200 + grain * 0.25;
          b = 192 + grain * 0.25;
          h = 60;
          rough = 232;
        } else {
          const tone = hash2d(row, colIdx);
          r = 148 + tone * 26 + grain * 0.45;
          g = 76 + tone * 14 + grain * 0.28;
          b = 58 + tone * 10 + grain * 0.2;
          h = 188 + grain * 0.7;
          rough = 172 + grain * 0.6;
        }
      } else if (kind === "brushed") {
        const streak = periodicFbm(nx, ny, 2, 48, 3);
        const fine = periodicNoise(nx, ny, 4, 96) * 0.22;
        const shade = streak * 0.78 + fine;
        const c = 170 + shade * 58;
        r = c;
        g = c + 4;
        b = c + 9;
        h = 108 + shade * 78;
        rough = 58 + shade * 46;
      } else if (kind === "marble") {
        // Honed Carrara marble: pale alabaster body with crisp thin mineral veins
        const warp =
          periodicFbm(nx, ny, 3, 3, 3) * 0.85 + periodicNoise(nx + 0.3, ny + 0.7, 9, 9) * 0.25;
        const band = Math.abs(Math.sin((nx * 2 + ny * 1 + warp) * Math.PI * 2));
        const vein = Math.pow(band, 0.22);
        const crisp = Math.pow(Math.abs(Math.sin((nx * 3 - ny * 2 + warp * 1.4) * Math.PI * 2)), 0.16);
        const stone = vein * 0.65 + crisp * 0.35;
        r = 188 + stone * 58;
        g = 187 + stone * 57;
        b = 183 + stone * 56;
        h = 122 + stone * 34;
        rough = 36 + (1 - stone) * 65;
      } else if (kind === "tile") {
        const grid = 4;
        const gx = (nx * grid) % 1;
        const gy = (ny * grid) % 1;
        const grout = gx < 0.06 || gy < 0.06;
        const jitter = smoothNoise(nx * 12, ny * 12) * 16;
        if (grout) {
          r = 175;
          g = 174;
          b = 170;
          h = 48;
          rough = 225;
        } else {
          r = 218 + jitter * 0.6;
          g = 224 + jitter * 0.6;
          b = 228 + jitter * 0.5;
          h = 205;
          rough = 48 + jitter * 0.5;
        }
      } else if (kind === "fabric") {
        const warp = Math.sin(nx * Math.PI * 32) * 0.5 + 0.5;
        const weft = Math.sin(ny * Math.PI * 32) * 0.5 + 0.5;
        const thread = ((Math.floor(nx * 16) + Math.floor(ny * 16)) & 1) === 0 ? warp : weft;
        const tone = smoothNoise(nx * 6, ny * 6) * 0.15;
        const shade = thread * 0.8 + tone;
        r = 88 + shade * 78;
        g = 96 + shade * 76;
        b = 112 + shade * 74;
        h = 90 + thread * 120;
        rough = 205 + (1 - thread) * 40;
      } else if (kind === "noise") {
        const n =
          smoothNoise(nx * 6, ny * 6) * 0.5 +
          smoothNoise(nx * 18, ny * 18) * 0.32 +
          smoothNoise(nx * 48, ny * 48) * 0.18;
        const v = 90 + n * 130;
        r = v;
        g = v;
        b = v;
        h = 75 + n * 150;
        rough = 100 + n * 120;
      } else if (kind === "terrazzo") {
        const baseN = periodicFbm(nx, ny, 8, 8, 2);
        r = 216 + baseN * 14;
        g = 212 + baseN * 14;
        b = 204 + baseN * 14;
        h = 148;
        rough = 58 + baseN * 24;
        // Deterministic mineral chips
        const cell = 8;
        const gx = Math.floor(nx * cell);
        const gy = Math.floor(ny * cell);
        const fx = (nx * cell) % 1 - 0.5;
        const fy = (ny * cell) % 1 - 0.5;
        const rad = Math.hypot(fx + (hash2d(gx, gy) - 0.5) * 0.35, fy + (hash2d(gy + 11, gx + 3) - 0.5) * 0.35);
        const chipSize = 0.16 + hash2d(gx + 5, gy + 9) * 0.18;
        if (rad < chipSize) {
          const pick = hash2d(gx * 3, gy * 5);
          if (pick < 0.33) {
            r = 82; g = 86; b = 92; rough = 42; h = 156;
          } else if (pick < 0.66) {
            r = 164; g = 132; b = 104; rough = 46; h = 154;
          } else {
            r = 236; g = 234; b = 228; rough = 38; h = 158;
          }
        }
      } else if (kind === "plaster") {
        const trowel = periodicFbm(nx, ny, 4, 4, 3);
        const fine = periodicNoise(nx, ny, 24, 24);
        const shade = trowel * 0.72 + fine * 0.28;
        r = 212 + shade * 28;
        g = 207 + shade * 27;
        b = 198 + shade * 25;
        h = 104 + shade * 68;
        rough = 195 + (1 - shade) * 38;
      } else if (kind === "asphalt") {
        const macro = periodicFbm(nx, ny, 6, 6, 3);
        const grit = hash2d(x, y);
        const speck = grit > 0.86 ? 34 : 0;
        const c = 44 + macro * 26 + grit * 20 + speck;
        r = c;
        g = c + 1;
        b = c + 3;
        h = 60 + grit * 140;
        rough = 212 + (1 - macro) * 36;
      } else if (kind === "slate") {
        const rows = 6;
        const cols = 3;
        const row = Math.floor(ny * rows);
        const ry = (ny * rows) % 1;
        const cx = (nx * cols + (row % 2) * 0.5) % cols;
        const colIdx = Math.floor(cx);
        const rx = cx % 1;
        const seam = ry < 0.04 || rx < 0.03;
        const grain = periodicFbm(nx + colIdx * 0.19, ny + row * 0.13, 8, 16, 3);
        const tone = hash2d(row, colIdx) * 18;
        if (seam) {
          r = 34; g = 37; b = 42; h = 42; rough = 220;
        } else {
          r = 58 + grain * 26 + tone;
          g = 63 + grain * 27 + tone;
          b = 71 + grain * 29 + tone;
          h = 98 + grain * 102;
          rough = 132 + (1 - grain) * 62;
        }
      } else if (kind === "granite") {
        const n1 = periodicFbm(nx, ny, 10, 10, 3);
        const mica = hash2d(x, y);
        const speck = mica > 0.72 ? 52 : mica < 0.24 ? -44 : 0;
        const baseC = 118 + n1 * 48 + speck;
        r = baseC + 2;
        g = baseC;
        b = baseC - 2;
        h = 96 + n1 * 64 + (mica - 0.5) * 38;
        rough = 52 + (1 - n1) * 58;
      } else {
        const cx = Math.floor(nx * 4);
        const cy = Math.floor(ny * 4);
        const dark = (cx + cy) % 2 === 0;
        r = dark ? 52 : 228;
        g = dark ? 56 : 230;
        b = dark ? 64 : 236;
        h = dark ? 110 : 165;
        rough = dark ? 165 : 85;
      }

      diffuse[idx] = clampByte(r);
      diffuse[idx + 1] = clampByte(g);
      diffuse[idx + 2] = clampByte(b);
      diffuse[idx + 3] = 255;

      const hv = clampByte(h);
      bump[idx] = hv;
      bump[idx + 1] = hv;
      bump[idx + 2] = hv;
      bump[idx + 3] = 255;

      const rv = clampByte(rough);
      roughness[idx] = rv;
      roughness[idx + 1] = rv;
      roughness[idx + 2] = rv;
      roughness[idx + 3] = 255;
    }
  }

  return { diffuse, bump, roughness, size };
}

function color(r: number, g: number, b: number, a = 1): MaterialColor {
  return { r, g, b, a };
}

function makePresetTextures(texId: ProceduralTextureId, bump = true): MaterialTexture[] {
  const base: MaterialTexture = {
    slot: "diffuse",
    path: `procedural:${texId}`,
    enabled: true,
    repeat: { u: 1, v: 1 },
    offset: { u: 0, v: 0 },
    rotation: 0,
  };
  if (!bump) return [base];
  return [
    base,
    {
      slot: "bump",
      path: `procedural:${texId}`,
      enabled: true,
      repeat: { u: 1, v: 1 },
      offset: { u: 0, v: 0 },
      rotation: 0,
    },
  ];
}

/** Construct a ready-to-render Draft PBR Material preset by name. */
export function makePresetMaterial(preset: MaterialPresetName, id: string): Material {
  const base = (
    name: string,
    diffuse: MaterialColor,
    metallic: number,
    roughness: number,
    opts?: { opacity?: number; textures?: MaterialTexture[] },
  ): Material => {
    const opacity = opts?.opacity ?? 1;
    return {
      ...ON_MATERIAL_DEFAULTS,
      id,
      name,
      diffuse,
      ambient: color(diffuse.r * 0.25, diffuse.g * 0.25, diffuse.b * 0.25),
      specular: color(0.85, 0.85, 0.85),
      shine: Math.round((1 - roughness) * 255),
      transparency: 1 - opacity,
      reflectivity: metallic,
      indexOfRefraction: preset === "Glass" ? 1.52 : 1.5,
      pbr: {
        baseColor: diffuse,
        metallic,
        roughness,
        specular: 0.5,
        specularTint: 0,
        subsurface: 0,
        subsurfaceScatteringColor: color(1, 1, 1),
        subsurfaceScatteringRadius: 0,
        anisotropic: preset === "BrushedSteel" ? 0.6 : 0,
        anisotropicRotation: 0,
        sheen: 0,
        sheenTint: 0.5,
        clearcoat: preset === "OakWood" ? 0.25 : 0,
        clearcoatRoughness: 0.15,
        opacity,
        opacityIor: preset === "Glass" ? 1.52 : 1.5,
        opacityRoughness: roughness,
        emission: color(0, 0, 0),
      },
      textures: opts?.textures ?? [],
      source: "draft",
    };
  };

  switch (preset) {
    case "OakWood":
      return base("OakWood", color(0.68, 0.49, 0.31), 0.0, 0.55, {
        textures: makePresetTextures("wood"),
      });
    case "Concrete":
      return base("Concrete", color(0.68, 0.69, 0.7), 0.0, 0.85, {
        textures: makePresetTextures("concrete"),
      });
    case "Brick":
      return base("Brick", color(0.72, 0.4, 0.33), 0.0, 0.8, {
        textures: makePresetTextures("brick"),
      });
    case "BrushedSteel":
      return base("BrushedSteel", color(0.78, 0.81, 0.85), 0.92, 0.28, {
        textures: makePresetTextures("brushed"),
      });
    case "Copper":
      return base("Copper", color(0.88, 0.54, 0.38), 0.95, 0.22);
    case "Glass":
      return base("Glass", color(0.78, 0.91, 0.96), 0.05, 0.06, { opacity: 0.28 });
    case "Checker":
      return base("Checker", color(0.9, 0.9, 0.9), 0.05, 0.5, {
        textures: makePresetTextures("checker", false),
      });
    case "Marble":
      return base("Marble", color(0.94, 0.93, 0.91), 0.0, 0.2, {
        textures: makePresetTextures("marble"),
      });
    case "CeramicTile":
      return base("CeramicTile", color(0.88, 0.9, 0.92), 0.0, 0.18, {
        textures: makePresetTextures("tile"),
      });
    case "Fabric":
      return base("Fabric", color(0.45, 0.48, 0.54), 0.0, 0.88, {
        textures: makePresetTextures("fabric"),
      });
    case "WalnutWood":
      return base("WalnutWood", color(0.36, 0.24, 0.16), 0.0, 0.46, {
        textures: makePresetTextures("wood"),
      });
    case "Limestone":
      return base("Limestone", color(0.84, 0.81, 0.74), 0.0, 0.78, {
        textures: makePresetTextures("plaster"),
      });
    case "Granite":
      return base("Granite", color(0.49, 0.48, 0.47), 0.0, 0.34, {
        textures: makePresetTextures("granite"),
      });
    case "Terrazzo":
      return base("Terrazzo", color(0.85, 0.84, 0.8), 0.0, 0.24, {
        textures: makePresetTextures("terrazzo"),
      });
    case "Plaster":
      return base("Plaster", color(0.89, 0.87, 0.83), 0.0, 0.86, {
        textures: makePresetTextures("plaster"),
      });
    case "Asphalt":
      return base("Asphalt", color(0.22, 0.23, 0.24), 0.0, 0.92, {
        textures: makePresetTextures("asphalt"),
      });
    case "BlackSteel":
      return base("BlackSteel", color(0.14, 0.15, 0.17), 0.92, 0.34, {
        textures: makePresetTextures("brushed"),
      });
    case "Brass":
      return base("Brass", color(0.83, 0.68, 0.34), 0.96, 0.24);
    case "FrostedGlass":
      return base("FrostedGlass", color(0.82, 0.9, 0.94), 0.02, 0.36, { opacity: 0.45 });
    case "Slate":
      return base("Slate", color(0.28, 0.31, 0.35), 0.0, 0.62, {
        textures: makePresetTextures("slate"),
      });
  }
}
