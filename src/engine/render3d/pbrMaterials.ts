import {
  ON_MATERIAL_DEFAULTS,
  type Material,
  type MaterialColor,
  type MaterialTexture,
} from "../scene/material";
import type { Entity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";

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
] as const;

export type MaterialPresetName = (typeof MATERIAL_PRESET_NAMES)[number];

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
        const warp = smoothNoise(nx * 6, ny * 6) * 1.4;
        const ring = Math.sin((ny * 18 + warp) * Math.PI * 2) * 0.5 + 0.5;
        const streak = smoothNoise(nx * 24, ny * 4);
        const shade = ring * 0.72 + streak * 0.28;
        r = 128 + shade * 68;
        g = 82 + shade * 48;
        b = 42 + shade * 28;
        h = 90 + shade * 110;
        rough = 105 + (1 - shade) * 70;
      } else if (kind === "concrete") {
        const n1 = smoothNoise(nx * 8, ny * 8);
        const n2 = smoothNoise(nx * 24, ny * 24);
        const n3 = hash2d(x, y);
        const shade = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
        const c = 125 + shade * 70;
        r = c;
        g = c + 2;
        b = c + 4;
        h = 70 + shade * 140;
        rough = 195 + (1 - shade) * 50;
      } else if (kind === "brick") {
        const rows = 4;
        const cols = 2;
        const row = Math.floor(ny * rows);
        const rowY = (ny * rows) % 1;
        const shift = (row % 2) * 0.5;
        const colX = (nx * cols + shift) % 1;
        const mortar = rowY < 0.12 || colX < 0.07;
        const jitter = smoothNoise(nx * 16, ny * 16) * 28;
        if (mortar) {
          r = 195 + jitter * 0.4;
          g = 190 + jitter * 0.4;
          b = 180 + jitter * 0.4;
          h = 55;
          rough = 235;
        } else {
          const brickTint = hash2d(row, Math.floor((nx * cols + shift) % cols)) * 22;
          r = 152 + brickTint + jitter * 0.5;
          g = 68 + brickTint * 0.4 + jitter * 0.3;
          b = 52 + jitter * 0.2;
          h = 195 + jitter;
          rough = 175 + jitter * 0.8;
        }
      } else if (kind === "brushed") {
        const streak = smoothNoise(nx * 3.5, ny * 96);
        const fine = hash2d(Math.floor(x / 6), y) * 0.25;
        const shade = streak * 0.75 + fine;
        const c = 155 + shade * 75;
        r = c;
        g = c + 4;
        b = c + 10;
        h = 100 + shade * 95;
        rough = 65 + shade * 55;
      } else if (kind === "marble") {
        const turb = smoothNoise(nx * 5, ny * 5) * 1.2 + smoothNoise(nx * 12, ny * 12) * 0.45;
        const vein = Math.pow(Math.abs(Math.sin((nx * 2 + ny * 1.5 + turb) * Math.PI * 2)), 0.35);
        r = 148 + vein * 94;
        g = 146 + vein * 92;
        b = 142 + vein * 90;
        h = 110 + vein * 50;
        rough = 42 + (1 - vein) * 85;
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
      return base("OakWood", color(0.72, 0.52, 0.34), 0.0, 0.55, {
        textures: makePresetTextures("wood"),
      });
    case "Concrete":
      return base("Concrete", color(0.66, 0.67, 0.68), 0.0, 0.88, {
        textures: makePresetTextures("concrete"),
      });
    case "Brick":
      return base("Brick", color(0.78, 0.45, 0.38), 0.0, 0.82, {
        textures: makePresetTextures("brick"),
      });
    case "BrushedSteel":
      return base("BrushedSteel", color(0.78, 0.81, 0.85), 0.92, 0.28, {
        textures: makePresetTextures("brushed"),
      });
    case "Copper":
      return base("Copper", color(0.88, 0.54, 0.38), 0.95, 0.22);
    case "Glass":
      return base("Glass", color(0.76, 0.9, 0.96), 0.05, 0.06, { opacity: 0.32 });
    case "Checker":
      return base("Checker", color(0.9, 0.9, 0.9), 0.05, 0.5, {
        textures: makePresetTextures("checker", false),
      });
    case "Marble":
      return base("Marble", color(0.92, 0.91, 0.89), 0.0, 0.22, {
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
  }
}
