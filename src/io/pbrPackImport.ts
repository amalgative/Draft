import {
  ON_MATERIAL_DEFAULTS,
  type Material,
  type MaterialColor,
  type MaterialTexture,
  type TextureSlot,
} from "../engine/scene/material";
import { newMaterial, newMaterialId } from "../engine/scene/materialEdit";
import { readZipEntries } from "./zipRead";

/**
 * Drag-and-drop PBR texture pack (`.zip` / multi-file) & MaterialX (`.mtlx`) importer.
 *
 * Recognizes Poly Haven, AmbientCG, Megascans, Blender, and Unreal naming
 * conventions (`_diff`/`_albedo`/`_basecolor`, `_rough`, `_nor_gl`/`_normal`,
 * `_metal`, `_ao`, `_alpha`/`_opacity`, `_emit`), plus zero-dependency XML
 * parsing for MaterialX `standard_surface`, `open_pbr_surface`, and `UsdPreviewSurface`.
 */

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

const SLOT_PATTERNS: readonly { readonly slot: TextureSlot; readonly re: RegExp; readonly priority: number }[] = [
  { slot: "diffuse", re: /(?:^|[_\-\s.])(basecolor|base[_\-\s]?col(?:or)?|albedo|diffuse|diff|col(?:or)?|bc)(?:$|[_\-\s.])/i, priority: 10 },
  { slot: "bump", re: /(?:^|[_\-\s.])(normal[_\-\s]?gl|nor[_\-\s]?gl|normal|nor|nrm|norm)(?:$|[_\-\s.])/i, priority: 20 },
  { slot: "bump", re: /(?:^|[_\-\s.])(normal[_\-\s]?dx|nor[_\-\s]?dx|bump|bmp|height|hgt|disp(?:lacement)?)(?:$|[_\-\s.])/i, priority: 5 },
  { slot: "pbrRoughness", re: /(?:^|[_\-\s.])(roughness|rough|rgh|gloss(?:iness)?)(?:$|[_\-\s.])/i, priority: 10 },
  { slot: "pbrMetallic", re: /(?:^|[_\-\s.])(metallic|metalness|metal|met)(?:$|[_\-\s.])/i, priority: 10 },
  { slot: "pbrAmbientOcclusion", re: /(?:^|[_\-\s.])(ambient[_\-\s]?occlusion|ao|occ|occlusion)(?:$|[_\-\s.])/i, priority: 10 },
  { slot: "transparency", re: /(?:^|[_\-\s.])(opacity|alpha|transp(?:arency)?|mask)(?:$|[_\-\s.])/i, priority: 10 },
  { slot: "pbrEmission", re: /(?:^|[_\-\s.])(emission|emissive|emit|glow)(?:$|[_\-\s.])/i, priority: 10 },
];

function basename(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop() ?? path;
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

function mimeForFilename(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(bin);
}

function toDataUrl(fileName: string, bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  return "data:" + mimeForFilename(fileName) + ";base64," + bytesToBase64(bytes);
}

/** Detect which PBR texture slot a filename represents (Poly Haven / AmbientCG / Megascans / UE). */
export function detectPbrTextureSlot(fileName: string): TextureSlot | null {
  const stem = stripExt(basename(fileName));
  for (const p of SLOT_PATTERNS) {
    if (p.re.test(stem)) return p.slot;
  }
  return null;
}

function slotPriority(fileName: string): number {
  const stem = stripExt(basename(fileName));
  for (const p of SLOT_PATTERNS) {
    if (p.re.test(stem)) return p.priority;
  }
  return 0;
}

/** Infer a human-friendly material name from a list of PBR texture filenames. */
export function inferPackMaterialName(fileNames: readonly string[], fallback = "PBR Material"): string {
  if (fileNames.length === 0) return fallback;
  let stem = stripExt(basename(fileNames[0]!));
  // Strip common resolution tags and slot suffixes iteratively
  stem = stem.replace(/[_\-\s.](?:1k|2k|4k|8k|16k|512|1024|2048|4096)(?=$|[_\-\s.])/gi, "");
  stem = stem.replace(
    /[_\-\s.](?:basecolor|base[_\-\s]?col(?:or)?|albedo|diffuse|diff|col(?:or)?|bc|normal[_\-\s]?gl|nor[_\-\s]?gl|normal[_\-\s]?dx|nor[_\-\s]?dx|normal|nor|nrm|norm|bump|bmp|height|hgt|disp(?:lacement)?|roughness|rough|rgh|gloss(?:iness)?|metallic|metalness|metal|met|ambient[_\-\s]?occlusion|ao|occ|occlusion|opacity|alpha|transp(?:arency)?|mask|emission|emissive|emit|glow)$/gi,
    "",
  );
  stem = stem.replace(/[_\-.]+/g, " ").trim();
  if (!stem) return fallback;
  return stem
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

function parseColorTuple(raw: string | undefined, fallback: MaterialColor): MaterialColor {
  if (!raw) return { ...fallback };
  const nums = raw
    .split(/[,\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
  if (nums.length >= 3) {
    return { r: clamp01(nums[0]!), g: clamp01(nums[1]!), b: clamp01(nums[2]!), a: 1 };
  }
  if (nums.length === 1) {
    const g = clamp01(nums[0]!);
    return { r: g, g, b: g, a: 1 };
  }
  return { ...fallback };
}

function parseAttrMap(tagBody: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagBody)) !== null) {
    attrs[m[1]!] = m[2]!;
  }
  const reSingle = /([A-Za-z_][\w:.-]*)\s*=\s*'([^']*)'/g;
  while ((m = reSingle.exec(tagBody)) !== null) {
    if (!(m[1]! in attrs)) attrs[m[1]!] = m[2]!;
  }
  return attrs;
}

interface MtlxInput {
  readonly name: string;
  readonly value?: string;
  readonly nodename?: string;
  readonly nodegraph?: string;
  readonly output?: string;
}

function extractBlockInputs(blockBody: string): MtlxInput[] {
  const out: MtlxInput[] = [];
  const re = /<input\b([^>]*?)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(blockBody)) !== null) {
    const attrs = parseAttrMap(m[1]!);
    if (!attrs.name) continue;
    out.push({
      name: attrs.name,
      value: attrs.value,
      nodename: attrs.nodename,
      nodegraph: attrs.nodegraph,
      output: attrs.output,
    });
  }
  return out;
}

function buildImageLookup(siblingImages?: ReadonlyMap<string, Uint8Array>): Map<string, { name: string; bytes: Uint8Array }> {
  const lookup = new Map<string, { name: string; bytes: Uint8Array }>();
  if (!siblingImages) return lookup;
  for (const [rawName, bytes] of siblingImages) {
    const base = basename(rawName).toLowerCase();
    lookup.set(base, { name: rawName, bytes });
    lookup.set(rawName.replace(/\\/g, "/").toLowerCase(), { name: rawName, bytes });
  }
  return lookup;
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

/**
 * Parse a MaterialX (`.mtlx`) XML document into one or more Draft PBR `Material`s.
 * Pure regex/token XML reader — works identically in browser and Node without `DOMParser`.
 */
export function parseMaterialX(
  xmlText: string,
  siblingImages?: ReadonlyMap<string, Uint8Array>,
  fallbackName = "MaterialX",
): Material[] {
  const imgLookup = buildImageLookup(siblingImages);
  const resolveImg = (fileRef: string | undefined): string | null => {
    if (!fileRef) return null;
    const norm = fileRef.replace(/\\/g, "/").toLowerCase();
    const hit = imgLookup.get(norm) ?? imgLookup.get(basename(norm));
    if (!hit) return null;
    return toDataUrl(hit.name, hit.bytes);
  };

  // Map image / tiledimage node name -> file attribute value
  const imageNodeFiles = new Map<string, string>();
  const imgNodeRe = /<(?:tiledimage|image)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:tiledimage|image)>)/gi;
  let im: RegExpExecArray | null;
  while ((im = imgNodeRe.exec(xmlText)) !== null) {
    const attrs = parseAttrMap(im[1]!);
    if (!attrs.name) continue;
    const inputs = im[2] ? extractBlockInputs(im[2]) : [];
    const fileInput = inputs.find((inp) => inp.name === "file")?.value;
    if (fileInput) imageNodeFiles.set(attrs.name, fileInput);
  }

  // Map nodegraph output name -> image file attribute (when nodegraph wraps tiledimage/image)
  const outputFileByKey = new Map<string, string>();
  const ngRe = /<nodegraph\b([^>]*)>([\s\S]*?)<\/nodegraph>/gi;
  let ngm: RegExpExecArray | null;
  while ((ngm = ngRe.exec(xmlText)) !== null) {
    const ngAttrs = parseAttrMap(ngm[1]!);
    const ngName = ngAttrs.name ?? "";
    const outRe = /<output\b([^>]*?)\/?>/gi;
    let om: RegExpExecArray | null;
    while ((om = outRe.exec(ngm[2]!)) !== null) {
      const oa = parseAttrMap(om[1]!);
      if (!oa.name || !oa.nodename) continue;
      const fileRef = imageNodeFiles.get(oa.nodename);
      if (fileRef) {
        outputFileByKey.set(ngName + ":" + oa.name, fileRef);
        outputFileByKey.set(oa.name, fileRef);
      }
    }
  }

  const findImageRefForInput = (inp: MtlxInput | undefined): string | undefined => {
    if (!inp) return undefined;
    if (inp.nodename) return imageNodeFiles.get(inp.nodename);
    if (inp.nodegraph && inp.output) {
      return outputFileByKey.get(inp.nodegraph + ":" + inp.output) ?? outputFileByKey.get(inp.output);
    }
    if (inp.output) return outputFileByKey.get(inp.output);
    return undefined;
  };

  // Optional surfacematerial -> shader node display names
  const matNameByShader = new Map<string, string>();
  const smRe = /<surfacematerial\b([^>]*)>([\s\S]*?)<\/surfacematerial>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = smRe.exec(xmlText)) !== null) {
    const sa = parseAttrMap(sm[1]!);
    if (!sa.name) continue;
    for (const inp of extractBlockInputs(sm[2]!)) {
      if (inp.nodename) matNameByShader.set(inp.nodename, sa.name);
    }
  }

  const materials: Material[] = [];
  const shaderRe = /<(standard_surface|open_pbr_surface|UsdPreviewSurface)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let sh: RegExpExecArray | null;
  let seq = 1;
  while ((sh = shaderRe.exec(xmlText)) !== null) {
    const attrs = parseAttrMap(sh[2]!);
    const inputs = sh[3] ? extractBlockInputs(sh[3]) : [];
    const byName = new Map<string, MtlxInput>();
    for (const inp of inputs) byName.set(inp.name, inp);

    const shaderName = attrs.name ?? "";
    const matName = matNameByShader.get(shaderName) ?? (shaderName || fallbackName + (seq > 1 ? " " + seq : ""));
    seq++;

    const baseInp = byName.get("base_color") ?? byName.get("diffuseColor");
    const metalInp = byName.get("metalness") ?? byName.get("metallic");
    const roughInp = byName.get("specular_roughness") ?? byName.get("roughness");
    const emitColInp = byName.get("emission_color") ?? byName.get("emissiveColor");
    const emitWtInp = byName.get("emission");
    const opacInp = byName.get("opacity");
    const transInp = byName.get("transmission") ?? byName.get("transmission_weight");
    const coatInp = byName.get("coat") ?? byName.get("clearcoat");
    const coatRoughInp = byName.get("coat_roughness") ?? byName.get("clearcoatRoughness");
    const iorInp = byName.get("specular_ior") ?? byName.get("ior");
    const normInp = byName.get("normal");

    const base = newMaterial(newMaterialId(), matName.replace(/_/g, " "));
    const diffuse = parseColorTuple(baseInp?.value, { r: 0.72, g: 0.72, b: 0.72, a: 1 });
    const metallic = clamp01(metalInp?.value !== undefined ? Number(metalInp.value) : 0);
    const roughness = clamp01(roughInp?.value !== undefined ? Number(roughInp.value) : 0.5);
    const emitWt = emitWtInp?.value !== undefined ? Number(emitWtInp.value) : 1;
    const rawEmit = parseColorTuple(emitColInp?.value, { r: 0, g: 0, b: 0, a: 1 });
    const emission: MaterialColor = {
      r: clamp01(rawEmit.r * (Number.isFinite(emitWt) ? emitWt : 1)),
      g: clamp01(rawEmit.g * (Number.isFinite(emitWt) ? emitWt : 1)),
      b: clamp01(rawEmit.b * (Number.isFinite(emitWt) ? emitWt : 1)),
      a: 1,
    };
    const opacityVal =
      opacInp?.value !== undefined
        ? parseColorTuple(opacInp.value, { r: 1, g: 1, b: 1, a: 1 }).r
        : transInp?.value !== undefined
          ? 1 - clamp01(Number(transInp.value))
          : 1;
    const opacity = clamp01(opacityVal);
    const clearcoat = clamp01(coatInp?.value !== undefined ? Number(coatInp.value) : 0);
    const clearcoatRoughness = clamp01(coatRoughInp?.value !== undefined ? Number(coatRoughInp.value) : 0.15);
    const ior = Math.max(1, iorInp?.value !== undefined && Number.isFinite(Number(iorInp.value)) ? Number(iorInp.value) : 1.5);

    const textures: MaterialTexture[] = [];
    const pushSlot = (slot: TextureSlot, inp: MtlxInput | undefined) => {
      const url = resolveImg(findImageRefForInput(inp));
      if (url && !textures.some((tx) => tx.slot === slot)) textures.push(makeTex(slot, url));
    };
    pushSlot("diffuse", baseInp);
    pushSlot("pbrRoughness", roughInp);
    pushSlot("pbrMetallic", metalInp);
    pushSlot("bump", normInp);
    pushSlot("pbrEmission", emitColInp);
    pushSlot("transparency", opacInp);

    materials.push({
      ...ON_MATERIAL_DEFAULTS,
      ...base,
      diffuse,
      ambient: { r: diffuse.r * 0.25, g: diffuse.g * 0.25, b: diffuse.b * 0.25, a: 1 },
      emission,
      shine: Math.round((1 - roughness) * 255),
      reflectivity: metallic,
      transparency: 1 - opacity,
      indexOfRefraction: ior,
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
        clearcoatRoughness,
        opacity,
        opacityIor: ior,
        opacityRoughness: roughness,
        emission,
      },
      source: "mtlx",
    });
  }

  return materials;
}

/**
 * Create Draft PBR `Material`(s) from extracted filename+bytes entries
 * (either from a `.zip` PBR pack or multi-file drop / file chooser).
 */
export function importPbrPackFromEntries(
  entries: readonly { readonly name: string; readonly bytes: Uint8Array }[],
  packName?: string,
): Material[] {
  const mtlxFiles = entries.filter((e) => e.name.toLowerCase().endsWith(".mtlx"));
  const imageMap = new Map<string, Uint8Array>();
  const imageEntries: { name: string; bytes: Uint8Array }[] = [];

  for (const e of entries) {
    if (IMAGE_EXT_RE.test(e.name) && e.bytes.byteLength > 0 && e.bytes.byteLength <= MAX_IMAGE_BYTES) {
      imageMap.set(e.name, e.bytes);
      imageEntries.push({ name: e.name, bytes: e.bytes });
    }
  }

  if (mtlxFiles.length > 0) {
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const parsed: Material[] = [];
    for (const mf of mtlxFiles) {
      const xml = decoder.decode(mf.bytes);
      const fallback = stripExt(basename(mf.name)) || packName || "MaterialX";
      parsed.push(...parseMaterialX(xml, imageMap, fallback));
    }
    if (parsed.length > 0) return parsed;
  }

  if (imageEntries.length === 0) return [];

  const chosenBySlot = new Map<TextureSlot, { name: string; bytes: Uint8Array; priority: number }>();
  const unmatched: { name: string; bytes: Uint8Array }[] = [];

  for (const img of imageEntries) {
    const slot = detectPbrTextureSlot(img.name);
    if (!slot) {
      unmatched.push(img);
      continue;
    }
    const pri = slotPriority(img.name);
    const prev = chosenBySlot.get(slot);
    if (!prev || pri > prev.priority) {
      chosenBySlot.set(slot, { name: img.name, bytes: img.bytes, priority: pri });
    }
  }

  // Single unmatched image still makes a usable diffuse textured material.
  if (chosenBySlot.size === 0 && unmatched.length === 1) {
    chosenBySlot.set("diffuse", { ...unmatched[0]!, priority: 1 });
  }
  if (chosenBySlot.size === 0) return [];

  const textures: MaterialTexture[] = [];
  for (const [slot, item] of chosenBySlot) {
    const url = toDataUrl(item.name, item.bytes);
    if (url) textures.push(makeTex(slot, url));
  }
  if (textures.length === 0) return [];

  const name = inferPackMaterialName(
    [...chosenBySlot.values()].map((v) => v.name),
    packName ? stripExt(basename(packName)).replace(/[_\-.]+/g, " ") : "PBR Material",
  );
  const base = newMaterial(newMaterialId(), name);
  const diffuse = { r: 1, g: 1, b: 1, a: 1 };
  const metallic = chosenBySlot.has("pbrMetallic") ? 1 : 0;
  const roughness = chosenBySlot.has("pbrRoughness") ? 0.65 : 0.55;

  return [
    {
      ...ON_MATERIAL_DEFAULTS,
      ...base,
      diffuse,
      ambient: { r: 0.25, g: 0.25, b: 0.25, a: 1 },
      shine: Math.round((1 - roughness) * 255),
      reflectivity: metallic,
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
        clearcoat: 0,
        clearcoatRoughness: 0.15,
        opacity: 1,
        opacityIor: 1.5,
        opacityRoughness: roughness,
        emission: { r: 0, g: 0, b: 0, a: 1 },
      },
      source: "draft",
    },
  ];
}

/** Unpack a `.zip` PBR texture pack (or MaterialX bundle) into Draft `Material`(s). */
export async function importPbrPackZip(bytes: Uint8Array, fileName?: string): Promise<Material[]> {
  const res = await readZipEntries(bytes);
  if (!res.ok) return [];
  const entries: { name: string; bytes: Uint8Array }[] = [];
  for (const [name, data] of res.entries) {
    entries.push({ name, bytes: data });
  }
  return importPbrPackFromEntries(entries, fileName);
}

/** Read browser `File` objects (`.zip`, `.mtlx`, and/or PBR texture maps) into Draft `Material`(s). */
export async function importPbrFromBrowserFiles(files: readonly File[]): Promise<Material[]> {
  const out: Material[] = [];
  const looseEntries: { name: string; bytes: Uint8Array }[] = [];

  for (const f of files) {
    const lower = f.name.toLowerCase();
    const buf = new Uint8Array(await f.arrayBuffer());
    if (lower.endsWith(".zip")) {
      out.push(...(await importPbrPackZip(buf, f.name)));
    } else if (lower.endsWith(".mtlx") || IMAGE_EXT_RE.test(lower)) {
      looseEntries.push({ name: f.name, bytes: buf });
    }
  }

  if (looseEntries.length > 0) {
    out.push(...importPbrPackFromEntries(looseEntries));
  }
  return out;
}
