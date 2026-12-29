import type { Material, MaterialColor, MaterialPbr, MaterialTexture, TextureSlot } from "../engine/scene/material";
import { TEXTURE_SLOTS } from "../engine/scene/material";
import { newMaterial, newMaterialId } from "../engine/scene/materialEdit";
import { isShaderGraphDoc } from "../engine/render3d/shaderGraph";
import { listDir, readTextFile, writeTextFile } from "../ipc/commands";
import type { DirEntry } from "../ui/common/fileDialogModel";
import { browserDirPath, isBrowserDirPath, parseBrowserDirPath } from "../ipc/browserDirs";

export interface MaterialLibraryHost {
  listDir(path: string): Promise<DirEntry[]>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, contents: string): Promise<void>;
}

const DEFAULT_HOST: MaterialLibraryHost = {
  listDir,
  readTextFile,
  writeTextFile,
};

export interface LibraryMaterialEntry {
  readonly name: string;
  readonly path: string;
  readonly material: Material;
}

const TEXTURE_SLOT_SET = new Set<string>(TEXTURE_SLOTS);

export function isMaterialLibraryFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".ammat.json") || lower.endsWith(".json");
}

export function sanitizeMaterialFilename(name: string): string {
  const stem = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_")
    .replace(/\.+$/g, "");
  const slug = stem || "material";
  return slug + ".ammat.json";
}

export function joinMaterialLibraryPath(folder: string, fileName: string): string {
  if (isBrowserDirPath(folder)) {
    const parsed = parseBrowserDirPath(folder);
    if (parsed) {
      return browserDirPath(
        parsed.id,
        parsed.rootName,
        [...parsed.relSegments.map((s) => decodeURIComponent(s)), fileName],
      );
    }
  }
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  const trimmed = folder.replace(/[/\\]+$/, "");
  return `${trimmed}${sep}${fileName}`;
}

function asColor(raw: unknown, fallback: MaterialColor): MaterialColor {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const obj = raw as Record<string, unknown>;
  const c = (k: keyof MaterialColor, def: number) => {
    const v = Number(obj[k]);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : def;
  };
  return { r: c("r", fallback.r), g: c("g", fallback.g), b: c("b", fallback.b), a: c("a", fallback.a) };
}

function asNum(raw: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseTextures(raw: unknown): MaterialTexture[] {
  if (!Array.isArray(raw)) return [];
  const out: MaterialTexture[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const tx = item as Record<string, unknown>;
    if (typeof tx.slot !== "string" || !TEXTURE_SLOT_SET.has(tx.slot)) continue;
    if (typeof tx.path !== "string" || !tx.path) continue;
    const rep = tx.repeat && typeof tx.repeat === "object" ? (tx.repeat as Record<string, unknown>) : {};
    const off = tx.offset && typeof tx.offset === "object" ? (tx.offset as Record<string, unknown>) : {};
    out.push({
      slot: tx.slot as TextureSlot,
      path: tx.path,
      enabled: typeof tx.enabled === "boolean" ? tx.enabled : true,
      repeat: { u: asNum(rep.u, 1), v: asNum(rep.v, 1) },
      offset: { u: asNum(off.u, 0), v: asNum(off.v, 0) },
      rotation: asNum(tx.rotation, 0),
      ...(tx.blend !== undefined ? { blend: asNum(tx.blend, 1, 0, 1) } : {}),
    });
  }
  return out;
}

function parsePbr(raw: unknown, fallbackDiffuse: MaterialColor): MaterialPbr | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as Record<string, unknown>;
  return {
    baseColor: asColor(p.baseColor, fallbackDiffuse),
    metallic: asNum(p.metallic, 0, 0, 1),
    roughness: asNum(p.roughness, 0.5, 0, 1),
    specular: asNum(p.specular, 0.5, 0, 1),
    specularTint: asNum(p.specularTint, 0, 0, 1),
    subsurface: asNum(p.subsurface, 0, 0, 1),
    subsurfaceScatteringColor: asColor(p.subsurfaceScatteringColor, { r: 1, g: 1, b: 1, a: 1 }),
    subsurfaceScatteringRadius: asNum(p.subsurfaceScatteringRadius, 0, 0),
    anisotropic: asNum(p.anisotropic, 0, 0, 1),
    anisotropicRotation: asNum(p.anisotropicRotation, 0, 0, 1),
    sheen: asNum(p.sheen, 0, 0, 1),
    sheenTint: asNum(p.sheenTint, 0, 0, 1),
    clearcoat: asNum(p.clearcoat, 0, 0, 1),
    clearcoatRoughness: asNum(p.clearcoatRoughness, 0, 0, 1),
    opacity: asNum(p.opacity, 1, 0, 1),
    opacityIor: asNum(p.opacityIor, 1.5, 1),
    opacityRoughness: asNum(p.opacityRoughness, 0, 0, 1),
    emission: asColor(p.emission, { r: 0, g: 0, b: 0, a: 1 }),
  };
}

/** Serialize a Material into a portable `.ammat.json` preset payload. */
export function serializeMaterialPreset(m: Material): string {
  const { id: _ignored, source: _source, ...rest } = m;
  return JSON.stringify(
    {
      kind: "amalgative-material",
      version: 1,
      ...rest,
    },
    null,
    2,
  );
}

/** Parse a `.ammat.json` or JSON material preset file into a fresh Material. Returns null if malformed. */
export function parseMaterialPreset(text: string, fallbackName = "Material"): Material | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const hasMaterialFields =
    obj.kind === "amalgative-material" ||
    typeof obj.diffuse === "object" ||
    typeof obj.pbr === "object";
  if (!hasMaterialFields) return null;

  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : fallbackName;
  const base = newMaterial(newMaterialId(), name);
  const diffuse = asColor(obj.diffuse, base.diffuse);
  const pbr = parsePbr(obj.pbr, diffuse);

  return {
    ...base,
    name,
    diffuse,
    ambient: asColor(obj.ambient, base.ambient),
    emission: asColor(obj.emission, base.emission),
    specular: asColor(obj.specular, base.specular),
    reflection: asColor(obj.reflection, base.reflection),
    transparent: asColor(obj.transparent, base.transparent),
    shine: asNum(obj.shine, base.shine, 0, 255),
    transparency: asNum(obj.transparency, base.transparency, 0, 1),
    reflectivity: asNum(obj.reflectivity, base.reflectivity, 0, 1),
    indexOfRefraction: asNum(obj.indexOfRefraction, base.indexOfRefraction, 1),
    fresnelIndexOfRefraction: asNum(obj.fresnelIndexOfRefraction, base.fresnelIndexOfRefraction, 1),
    fresnelReflections:
      typeof obj.fresnelReflections === "boolean" ? obj.fresnelReflections : base.fresnelReflections,
    reflectionGlossiness: asNum(obj.reflectionGlossiness, base.reflectionGlossiness, 0, 1),
    refractionGlossiness: asNum(obj.refractionGlossiness, base.refractionGlossiness, 0, 1),
    disableLighting: typeof obj.disableLighting === "boolean" ? obj.disableLighting : base.disableLighting,
    textures: parseTextures(obj.textures),
    ...(pbr ? { pbr } : {}),
    ...(typeof obj.description === "string" ? { description: obj.description } : {}),
    ...(isShaderGraphDoc(obj.shaderGraph) ? { shaderGraph: obj.shaderGraph } : {}),
    source: "draft",
  };
}

/** Load all valid `.ammat.json` / `.json` material presets from a folder. */
export async function listMaterialLibrary(
  folder: string,
  host: MaterialLibraryHost = DEFAULT_HOST,
): Promise<LibraryMaterialEntry[]> {
  const dir = folder.trim();
  if (!dir) return [];
  const entries = await host.listDir(dir);
  const files = entries
    .filter((e) => !e.isDir && isMaterialLibraryFilename(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  const out: LibraryMaterialEntry[] = [];
  for (const file of files) {
    try {
      const text = await host.readTextFile(file.path);
      const fallback = file.name.replace(/\.ammat\.json$/i, "").replace(/\.json$/i, "");
      const material = parseMaterialPreset(text, fallback);
      if (material) {
        out.push({ name: material.name, path: file.path, material });
      }
    } catch {
      // Skip unreadable file so one bad file never hides the library.
    }
  }
  return out;
}

/** Save a material preset into the configured folder (or file name fallback in browser download mode). */
export async function saveMaterialToLibrary(
  folder: string,
  material: Material,
  host: MaterialLibraryHost = DEFAULT_HOST,
): Promise<string> {
  const fileName = sanitizeMaterialFilename(material.name);
  const target = folder.trim() ? joinMaterialLibraryPath(folder, fileName) : fileName;
  await host.writeTextFile(target, serializeMaterialPreset(material));
  return target;
}
