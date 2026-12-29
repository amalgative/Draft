import {
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Group,
  type Material as ThreeMaterial,
  type Texture as ThreeTexture,
} from "three";
import { ON_MATERIAL_DEFAULTS, type Material, type MaterialTexture, type TextureSlot } from "../engine/scene/material";
import { newMaterial, newMaterialId } from "../engine/scene/materialEdit";
import { facetIsReal, type MeshBodyRead, type emptyMeshReport } from "./meshImport";
import type { MeshCache } from "../engine/scene/solid";

const MAX_TEXTURE_DIM = 1024;
const MAX_DATA_URL_LEN = 5_500_000;

function extractTextureDataUrl(tex: ThreeTexture | null | undefined): string | null {
  if (!tex) return null;
  const img = tex.image as unknown;
  if (!img || typeof img !== "object") return null;

  // Image element / bitmap with direct data: or http(s): URI
  const maybeSrc = (img as { src?: unknown }).src;
  if (typeof maybeSrc === "string" && /^(data:|https?:)/i.test(maybeSrc)) {
    return maybeSrc.length <= MAX_DATA_URL_LEN ? maybeSrc : null;
  }

  // Canvas drawable in browser
  if (typeof (img as HTMLCanvasElement).toDataURL === "function") {
    try {
      const url = (img as HTMLCanvasElement).toDataURL("image/png");
      return url.length <= MAX_DATA_URL_LEN ? url : null;
    } catch {
      return null;
    }
  }

  // HTMLImageElement / ImageBitmap rasterized into a bounded offscreen canvas
  if (typeof document !== "undefined") {
    const w = Number((img as { width?: number }).width ?? 0);
    const h = Number((img as { height?: number }).height ?? 0);
    if (w > 0 && h > 0) {
      try {
        const scale = Math.min(1, MAX_TEXTURE_DIM / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img as CanvasImageSource, 0, 0, cw, ch);
        const url = canvas.toDataURL("image/png");
        return url.length <= MAX_DATA_URL_LEN ? url : null;
      } catch {
        return null;
      }
    }
  }

  return null;
}

function makeTexEntry(slot: TextureSlot, tex: ThreeTexture | null | undefined): MaterialTexture | null {
  const path = extractTextureDataUrl(tex);
  if (!path) return null;
  return {
    slot,
    path,
    enabled: true,
    repeat: {
      u: Number.isFinite(tex?.repeat?.x) && tex!.repeat.x > 0 ? tex!.repeat.x : 1,
      v: Number.isFinite(tex?.repeat?.y) && tex!.repeat.y > 0 ? tex!.repeat.y : 1,
    },
    offset: {
      u: Number.isFinite(tex?.offset?.x) ? tex!.offset.x : 0,
      v: Number.isFinite(tex?.offset?.y) ? tex!.offset.y : 0,
    },
    rotation: Number.isFinite(tex?.rotation) ? (tex!.rotation * 180) / Math.PI : 0,
    blend: 1,
  };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

export function createThreeMaterialExtractor(source: "usd" | "fbx") {
  const byUuid = new Map<string, Material>();
  const list: Material[] = [];
  let seq = 1;

  const extract = (mat: ThreeMaterial | undefined): string | undefined => {
    if (!mat) return undefined;
    const existing = byUuid.get(mat.uuid);
    if (existing) return existing.id;

    const name = mat.name?.trim() || [source, "mat", String(seq)].join("-");
    seq++;
    const base = newMaterial(newMaterialId(), name);
    base.source = source;

    let color = { r: base.diffuse.r, g: base.diffuse.g, b: base.diffuse.b, a: 1 };
    let emissive = { r: 0, g: 0, b: 0, a: 1 };
    let metallic = 0;
    let roughness = 0.65;
    let opacity = clamp01(typeof mat.opacity === "number" ? mat.opacity : 1);
    let ior = 1.5;
    let clearcoat = 0;
    let clearcoatRoughness = 0.15;
    let sheen = 0;
    const textures: MaterialTexture[] = [];

    const pushTex = (slot: TextureSlot, tex: ThreeTexture | null | undefined) => {
      const entry = makeTexEntry(slot, tex);
      if (entry && !textures.some((tx) => tx.slot === slot)) textures.push(entry);
    };

    if (mat instanceof MeshPhysicalMaterial || mat instanceof MeshStandardMaterial) {
      color = { r: clamp01(mat.color.r), g: clamp01(mat.color.g), b: clamp01(mat.color.b), a: opacity };
      const ei = Number.isFinite(mat.emissiveIntensity) ? mat.emissiveIntensity : 1;
      emissive = {
        r: clamp01(mat.emissive.r * ei),
        g: clamp01(mat.emissive.g * ei),
        b: clamp01(mat.emissive.b * ei),
        a: 1,
      };
      metallic = clamp01(mat.metalness);
      roughness = clamp01(mat.roughness);
      if (mat instanceof MeshPhysicalMaterial) {
        ior = Math.max(1, Number.isFinite(mat.ior) ? mat.ior : 1.5);
        clearcoat = clamp01(mat.clearcoat ?? 0);
        clearcoatRoughness = clamp01(mat.clearcoatRoughness ?? 0.15);
        sheen = clamp01(mat.sheen ?? 0);
      }
      pushTex("diffuse", mat.map);
      pushTex("bump", mat.normalMap ?? mat.bumpMap);
      pushTex("pbrRoughness", mat.roughnessMap);
      pushTex("pbrMetallic", mat.metalnessMap);
      pushTex("pbrAmbientOcclusion", mat.aoMap);
      pushTex("pbrEmission", mat.emissiveMap);
      pushTex("transparency", mat.alphaMap);
    } else if (mat instanceof MeshPhongMaterial) {
      color = { r: clamp01(mat.color.r), g: clamp01(mat.color.g), b: clamp01(mat.color.b), a: opacity };
      emissive = { r: clamp01(mat.emissive.r), g: clamp01(mat.emissive.g), b: clamp01(mat.emissive.b), a: 1 };
      roughness = clamp01(1 - Math.sqrt(Math.min(1, Math.max(0, (mat.shininess ?? 30) / 100))));
      pushTex("diffuse", mat.map);
      pushTex("bump", mat.normalMap ?? mat.bumpMap);
      pushTex("pbrEmission", mat.emissiveMap);
      pushTex("transparency", mat.alphaMap);
    } else if (mat instanceof MeshLambertMaterial) {
      color = { r: clamp01(mat.color.r), g: clamp01(mat.color.g), b: clamp01(mat.color.b), a: opacity };
      emissive = { r: clamp01(mat.emissive.r), g: clamp01(mat.emissive.g), b: clamp01(mat.emissive.b), a: 1 };
      roughness = 0.85;
      pushTex("diffuse", mat.map);
      pushTex("pbrAmbientOcclusion", mat.aoMap);
      pushTex("pbrEmission", mat.emissiveMap);
      pushTex("transparency", mat.alphaMap);
    } else if (mat instanceof MeshBasicMaterial) {
      color = { r: clamp01(mat.color.r), g: clamp01(mat.color.g), b: clamp01(mat.color.b), a: opacity };
      roughness = 0.9;
      pushTex("diffuse", mat.map);
      pushTex("transparency", mat.alphaMap);
    }

    const created: Material = {
      ...ON_MATERIAL_DEFAULTS,
      ...base,
      diffuse: color,
      ambient: { r: color.r * 0.25, g: color.g * 0.25, b: color.b * 0.25, a: 1 },
      emission: emissive,
      shine: Math.round((1 - roughness) * 255),
      reflectivity: metallic,
      transparency: 1 - opacity,
      indexOfRefraction: ior,
      textures,
      pbr: {
        baseColor: color,
        metallic,
        roughness,
        specular: 0.5,
        specularTint: 0,
        subsurface: 0,
        subsurfaceScatteringColor: { r: 1, g: 1, b: 1, a: 1 },
        subsurfaceScatteringRadius: 0,
        anisotropic: 0,
        anisotropicRotation: 0,
        sheen,
        sheenTint: 0.5,
        clearcoat,
        clearcoatRoughness,
        opacity,
        opacityIor: ior,
        opacityRoughness: roughness,
        emission: emissive,
      },
      source,
    };

    byUuid.set(mat.uuid, created);
    list.push(created);
    return created.id;
  };

  return { extract, materials: () => list };
}

function det3(m: ArrayLike<number>): number {
  return (
    m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) -
    m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) +
    m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!)
  );
}

/**
 * Traverse a Three.js `Group` (from `USDLoader` or `FBXLoader`), convert Y-up
 * coordinates back into Draft Z-up (`+X, -Z, +Y`), split multi-material meshes
 * cleanly per material group, and extract referenced Draft PBR materials.
 */
export function extractBodiesFromThreeGroup(
  group: Group,
  source: "usd" | "fbx",
  prefix: string,
  report: ReturnType<typeof emptyMeshReport>,
): { bodies: MeshBodyRead[]; materials: Material[] } {
  group.updateMatrixWorld(true);
  const matExtractor = createThreeMaterialExtractor(source);
  const bodies: MeshBodyRead[] = [];
  let meshIdx = 0;

  group.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const geom = obj.geometry as BufferGeometry | undefined;
    const posAttr = geom?.getAttribute("position");
    if (!posAttr || posAttr.count < 3) return;
    const idxAttr = geom!.getIndex();
    const m = obj.matrixWorld.elements;
    const flipWinding = det3(m) < 0;

    // World vertices rotated from Three.js Y-up into Draft Z-up (+X, -Z, +Y)
    const worldVerts = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const gx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      const gy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      const gz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      worldVerts[i * 3] = gx || 0;
      worldVerts[i * 3 + 1] = -gz || 0;
      worldVerts[i * 3 + 2] = gy || 0;
    }

    const total = idxAttr ? idxAttr.count : posAttr.count;
    const matArr = Array.isArray(obj.material) ? obj.material : [obj.material];
    const groups =
      geom!.groups && geom!.groups.length > 0 && matArr.length > 1
        ? geom!.groups
        : [{ start: 0, count: total, materialIndex: 0 }];

    meshIdx++;
    const baseName = obj.name?.trim() || [prefix, String(meshIdx)].join("-");

    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi]!;
      const threeMat = matArr[grp.materialIndex ?? 0] ?? matArr[0];
      const matId = matExtractor.extract(threeMat);

      const start = Math.max(0, grp.start);
      const end = Math.min(total, grp.start + (Number.isFinite(grp.count) ? grp.count : total));
      const localMap = new Map<number, number>();
      const verts: number[] = [];
      const tris: number[] = [];

      const mapVert = (vi: number): number => {
        const hit = localMap.get(vi);
        if (hit !== undefined) return hit;
        const ni = verts.length / 3;
        verts.push(worldVerts[vi * 3]!, worldVerts[vi * 3 + 1]!, worldVerts[vi * 3 + 2]!);
        localMap.set(vi, ni);
        return ni;
      };

      for (let i = start; i + 2 < end; i += 3) {
        const a = idxAttr ? idxAttr.getX(i) : i;
        const b0 = idxAttr ? idxAttr.getX(i + 1) : i + 1;
        const c0 = idxAttr ? idxAttr.getX(i + 2) : i + 2;
        const b = flipWinding ? c0 : b0;
        const c = flipWinding ? b0 : c0;
        if (a < 0 || b < 0 || c < 0 || a >= posAttr.count || b >= posAttr.count || c >= posAttr.count) {
          continue;
        }
        const coords = [
          worldVerts[a * 3]!, worldVerts[a * 3 + 1]!, worldVerts[a * 3 + 2]!,
          worldVerts[b * 3]!, worldVerts[b * 3 + 1]!, worldVerts[b * 3 + 2]!,
          worldVerts[c * 3]!, worldVerts[c * 3 + 1]!, worldVerts[c * 3 + 2]!,
        ];
        if (!coords.every(Number.isFinite)) {
          report.skipped.set("degenerate facet", (report.skipped.get("degenerate facet") ?? 0) + 1);
          continue;
        }
        if (!facetIsReal(null, coords, report)) continue;
        tris.push(mapVert(a), mapVert(b), mapVert(c));
      }

      if (tris.length > 0) {
        bodies.push({
          closed: false,
          name: groups.length > 1 ? [baseName, String(gi + 1)].join("-") : baseName,
          mesh: { verts, tris } satisfies MeshCache,
          triangles: tris.length / 3,
          ...(matId ? { materialId: matId } : {}),
        });
      }
    }
  });

  return { bodies, materials: matExtractor.materials() };
}
