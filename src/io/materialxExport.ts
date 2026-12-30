import type { Material } from "../engine/scene/material";
import {
  compileShaderGraphToMaterialPatch,
  encodeRgbaToPngDataUrl,
} from "../engine/render3d/shaderGraph";
import { zipStore, type ZipEntry } from "./zipStore";

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function slugify(name: string): string {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || "material";
}

function dataUrlToBytes(url: string): Uint8Array | null {
  const idx = url.indexOf(";base64,");
  if (!url.startsWith("data:image/") || idx < 0) return null;
  const b64 = url.slice(idx + ";base64,".length);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function solidPngBytes(r: number, g: number, b: number, a = 1): Uint8Array {
  const rgba = new Uint8Array(4 * 4 * 4);
  const rb = Math.max(0, Math.min(255, Math.round(r * 255)));
  const gb = Math.max(0, Math.min(255, Math.round(g * 255)));
  const bb = Math.max(0, Math.min(255, Math.round(b * 255)));
  const ab = Math.max(0, Math.min(255, Math.round(a * 255)));
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = rb;
    rgba[i + 1] = gb;
    rgba[i + 2] = bb;
    rgba[i + 3] = ab;
  }
  const url = encodeRgbaToPngDataUrl(rgba, 4, 4);
  return dataUrlToBytes(url)!;
}

export interface MaterialXExportFiles {
  readonly base?: string;
  readonly roughness?: string;
  readonly metallic?: string;
  readonly normal?: string;
  readonly emission?: string;
}

/**
 * Serialize a Draft `Material` to MaterialX 1.38 XML (`standard_surface` +
 * `surfacematerial`) compatible with Blender, Unreal, Houdini, USD, and Draft's
 * own MaterialX importer (`src/io/pbrPackImport.ts`).
 */
export function exportMaterialToMtlxXml(
  material: Material,
  files: MaterialXExportFiles = {},
): string {
  const slug = slugify(material.name || "material");
  const base = material.pbr?.baseColor ?? material.diffuse;
  const emit = material.pbr?.emission ?? material.emission;
  const rough = material.pbr?.roughness ?? (material.shine > 0 ? 1 - material.shine / 255 : 0.5);
  const metal = material.pbr?.metallic ?? material.reflectivity;
  const opacity = material.pbr?.opacity ?? 1 - material.transparency;
  const clearcoat = material.pbr?.clearcoat ?? 0;

  const lines: string[] = [
    '<?xml version="1.0"?>',
    '<materialx version="1.38">',
    `  <nodegraph name="NG_${xmlEsc(slug)}">`,
  ];

  const shaderInputs: string[] = [];
  if (files.base) {
    lines.push(
      `    <image name="img_base" type="color3">`,
      `      <input name="file" type="filename" value="${xmlEsc(files.base)}" colorspace="srgb_texture" />`,
      `    </image>`,
      `    <output name="out_base" type="color3" nodename="img_base" />`,
    );
    shaderInputs.push(
      `    <input name="base_color" type="color3" nodegraph="NG_${xmlEsc(slug)}" output="out_base" />`,
    );
  } else {
    shaderInputs.push(
      `    <input name="base_color" type="color3" value="${base.r.toFixed(4)}, ${base.g.toFixed(4)}, ${base.b.toFixed(4)}" />`,
    );
  }

  if (files.roughness) {
    lines.push(
      `    <image name="img_rough" type="float">`,
      `      <input name="file" type="filename" value="${xmlEsc(files.roughness)}" />`,
      `    </image>`,
      `    <output name="out_rough" type="float" nodename="img_rough" />`,
    );
    shaderInputs.push(
      `    <input name="specular_roughness" type="float" nodegraph="NG_${xmlEsc(slug)}" output="out_rough" />`,
    );
  } else {
    shaderInputs.push(
      `    <input name="specular_roughness" type="float" value="${rough.toFixed(4)}" />`,
    );
  }

  if (files.metallic) {
    lines.push(
      `    <image name="img_metal" type="float">`,
      `      <input name="file" type="filename" value="${xmlEsc(files.metallic)}" />`,
      `    </image>`,
      `    <output name="out_metal" type="float" nodename="img_metal" />`,
    );
    shaderInputs.push(
      `    <input name="metalness" type="float" nodegraph="NG_${xmlEsc(slug)}" output="out_metal" />`,
    );
  } else {
    shaderInputs.push(`    <input name="metalness" type="float" value="${metal.toFixed(4)}" />`);
  }

  if (files.normal) {
    lines.push(
      `    <image name="img_normal" type="vector3">`,
      `      <input name="file" type="filename" value="${xmlEsc(files.normal)}" />`,
      `    </image>`,
      `    <normalmap name="nrm" type="vector3">`,
      `      <input name="in" type="vector3" nodename="img_normal" />`,
      `    </normalmap>`,
      `    <output name="out_normal" type="vector3" nodename="nrm" />`,
    );
    shaderInputs.push(
      `    <input name="normal" type="vector3" nodegraph="NG_${xmlEsc(slug)}" output="out_normal" />`,
    );
  }

  if (files.emission) {
    lines.push(
      `    <image name="img_emit" type="color3">`,
      `      <input name="file" type="filename" value="${xmlEsc(files.emission)}" colorspace="srgb_texture" />`,
      `    </image>`,
      `    <output name="out_emit" type="color3" nodename="img_emit" />`,
    );
    shaderInputs.push(
      `    <input name="emission_color" type="color3" nodegraph="NG_${xmlEsc(slug)}" output="out_emit" />`,
      `    <input name="emission" type="float" value="1.0" />`,
    );
  } else if (emit.r > 0 || emit.g > 0 || emit.b > 0) {
    shaderInputs.push(
      `    <input name="emission_color" type="color3" value="${emit.r.toFixed(4)}, ${emit.g.toFixed(4)}, ${emit.b.toFixed(4)}" />`,
      `    <input name="emission" type="float" value="1.0" />`,
    );
  }

  shaderInputs.push(
    `    <input name="opacity" type="color3" value="${opacity.toFixed(4)}, ${opacity.toFixed(4)}, ${opacity.toFixed(4)}" />`,
    `    <input name="coat" type="float" value="${clearcoat.toFixed(4)}" />`,
  );

  lines.push(
    `  </nodegraph>`,
    `  <standard_surface name="SR_${xmlEsc(slug)}" type="surfaceshader">`,
    ...shaderInputs,
    `  </standard_surface>`,
    `  <surfacematerial name="${xmlEsc(slug)}" type="material">`,
    `    <input name="surfaceshader" type="surfaceshader" nodename="SR_${xmlEsc(slug)}" />`,
    `  </surfacematerial>`,
    `</materialx>`,
  );
  return lines.join("\n");
}

/**
 * Bundle a MaterialX 1.38 `.mtlx` document plus baked PNG PBR texture maps
 * (`_diffuse`, `_roughness`, `_metallic`, `_normal`, `_emission`) into a
 * store-only ZIP archive ready for Blender, Unreal, or Draft re-import.
 */
export function exportMaterialPbrZip(
  material: Material,
  texSize = 64,
): { readonly filename: string; readonly bytes: Uint8Array; readonly xml: string; readonly entries: readonly string[] } {
  const slug = slugify(material.name || "material");
  const effective: Material = material.shaderGraph
    ? { ...material, ...compileShaderGraphToMaterialPatch(material.shaderGraph, texSize) }
    : material;

  const findTex = (slot: string) =>
    effective.textures?.find((tx) => tx.slot === slot && tx.enabled !== false)?.path;

  const entries: ZipEntry[] = [];
  const files: { -readonly [K in keyof MaterialXExportFiles]?: string } = {};

  const addMap = (key: keyof MaterialXExportFiles, suffix: string, slot: string, fallback?: Uint8Array) => {
    const raw = findTex(slot);
    const bytes = (raw ? dataUrlToBytes(raw) : null) ?? fallback;
    if (!bytes) return;
    const name = `${slug}_${suffix}.png`;
    files[key] = name;
    entries.push({ name, bytes });
  };

  const base = effective.pbr?.baseColor ?? effective.diffuse;
  addMap("base", "diffuse", "diffuse", solidPngBytes(base.r, base.g, base.b));
  addMap("roughness", "roughness", "pbrRoughness");
  addMap("metallic", "metallic", "pbrMetallic");
  addMap("normal", "normal", "bump");
  addMap("emission", "emission", "pbrEmission");

  const xml = exportMaterialToMtlxXml(effective, files);
  entries.unshift({
    name: `${slug}.mtlx`,
    bytes: new TextEncoder().encode(xml),
  });

  const bytes = zipStore(entries);
  return {
    filename: `${slug}_materialx.zip`,
    bytes,
    xml,
    entries: entries.map((e) => e.name),
  };
}
