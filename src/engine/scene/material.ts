/**
 * A MATERIAL — what a surface is made of, held as data and NOT DRAWN.
 *
 * ## ⛔⛔ UNRENDERED ON PURPOSE (ruled 2026-09-20, `docs/internal/MATERIALS_SCOPE.md` §6)
 *
 * Nothing in Draft reads this to draw anything, and nothing should until
 * materials land post-1.0. It exists so that **a file imported today does not
 * lose its materials permanently**: an import is the only moment the data is in
 * reach, and a drawing saved without it cannot get it back later.
 *
 * ## ⚠⚠ SHAPED FROM THE FORMAT, NOT FROM THE CORPUS
 *
 * The corpus holds two distinct materials — `Red` and `White` in
 * `v6_rhino_logo.3dm` — and they differ in six fields. A model designed from
 * them would have six fields. **Every field below is openNURBS's `ON_Material`
 * as the 3DM library's 8.32.2 binding exposes it, measured by enumerating the
 * binding's getters**, so what exists is decided by the format's definition and
 * the corpus only confirms the reader works.
 *
 * ⚠ **Normalised, not per-format.** Colours are 0–1 floats whatever the source
 * stored (3DM's legacy colours are 8-bit, its PBR colours are float32; `shine` is
 * the one exception and says why), and the texture slots have Draft's names
 * rather than openNURBS's type codes — the codes live in
 * `io/threeDmMaterial.ts`, the one place that speaks 3DM. A DXF or STEP
 * reader fills the same shape, and a material from one reaches the other's
 * writer without passing through anybody's private encoding.
 *
 * ## WHAT IS DELIBERATELY NOT HERE
 *
 * - **`previewColor`** — read-only on the binding (measured: assigning it throws
 *   *"Material.previewColor is a read-only property"*). It is derived from the
 *   diffuse colour, so storing it would store state that can disagree with the
 *   field it is derived from.
 * - **`renderPlugInId` / `renderMaterialInstanceId`** — links from this material
 *   to a renderer or to a render-content definition of the 3DM authoring
 *   application, whose own settings are not read. A link to something not
 *   carried is not data; the importer REPORTS every material that had one
 *   instead (`renderContent`).
 * - **Image bytes.** A texture is a PATH, on `IMAGEDEF`'s external-reference
 *   model (§3.4 of the scope): no asset store, and a missing file on another
 *   machine is the same fragility an image already has.
 */

import type { ShaderGraphDoc } from "../render3d/shaderGraph";

/** Linear 0–1 RGBA. `a` is opacity: 1 is opaque. */
export interface MaterialColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * Where a texture plugs into a material, by what it DOES.
 *
 * ⚠ openNURBS's `ON_Texture::TYPE` gives the diffuse map, the "bitmap" map and
 * the PBR base-colour map ONE code (1), and transparency and opacity another (3)
 * — measured on the binding's `TextureType` enum. So those are one slot each
 * here; distinguishing names the format does not distinguish would invent a
 * difference a round trip cannot keep.
 */
export const TEXTURE_SLOTS = [
  "diffuse",
  "bump",
  "transparency",
  "environment",
  "pbrSubsurface",
  "pbrSubsurfaceScattering",
  "pbrSubsurfaceScatteringRadius",
  "pbrMetallic",
  "pbrSpecular",
  "pbrSpecularTint",
  "pbrRoughness",
  "pbrAnisotropic",
  "pbrAnisotropicRotation",
  "pbrSheen",
  "pbrSheenTint",
  "pbrClearcoat",
  "pbrClearcoatRoughness",
  "pbrOpacityIor",
  "pbrOpacityRoughness",
  "pbrEmission",
  "pbrAmbientOcclusion",
  "pbrDisplacement",
  "pbrClearcoatBump",
  /**
   * ⚠ The two DWG map channels openNURBS has no code for (`docs/internal/MATERIALS_SCOPE.md`
   * §8). The other four DWG channels land on the slots above that DO the same job:
   * diffuse → `diffuse`, reflection → `environment`, opacity → `transparency`,
   * bump → `bump`. A 3DM export REPORTS a texture in either of these rather
   * than filing it under a neighbour's code.
   */
  "specular",
  "refraction",
] as const;

export type TextureSlot = (typeof TEXTURE_SLOTS)[number];

/**
 * One texture reference. A PATH and its placement, never the pixels.
 *
 * ⚠⚠ **`repeat`, `offset` and `rotation` are what the binding can read AND
 * write; the file stores a 4×4 matrix.** The binding's helpers decompose that
 * matrix and recompose it, so a ROTATED texture drifts by a few ulps each trip —
 * measured: offset 0.25 at 30° reads back 0.25000000000000017, and a second trip
 * turns repeat 3 into 2.9999999999999996. An unrotated one is exact. The full
 * matrix is reachable only as float32 (`toFloatArray`), which is worse.
 */
export interface MaterialTexture {
  slot: TextureSlot;
  /** As the source file spelled it — possibly a path on somebody else's disk. */
  path: string;
  enabled: boolean;
  repeat: { u: number; v: number };
  offset: { u: number; v: number };
  /** DEGREES — measured: 90 puts `sin = 1` in the binding's matrix. */
  rotation: number;
  /**
   * 0–1: how much of its channel the image supplies — a DWG material's map BLEND
   * FACTOR (DXF 42/46/48/141/143/146). **Absent means 1**, all of it, which is
   * what a 3DM texture always is.
   */
  blend?: number;
  /**
   * How a DWG material lays the image on the surface. **Absent means its defaults** —
   * planar, tiled, no automatic transform, the identity matrix — which is what a
   * texture from any other source is written as.
   *
   * ⚠ Carried beside `repeat`/`offset`/`rotation` and NOT derived from them:
   * the two describe placement in different spaces (a 3D mapper matrix against a
   * 2D texture transform) and **no measurement here relates them**, so turning
   * one into the other would invent a correspondence. A texture from 3DM has
   * only the first; one from DWG or DXF only this. Each exporter REPORTS the one
   * its format cannot hold.
   */
  mapper?: MaterialMapper;
}

/**
 * A DWG material's texture MAPPER — DXF 73/74/75 and the sixteen 43s of a
 * diffuse map, and the same four fields under each other channel's codes.
 *
 * ⚠ **Carried even on a map with NO image.** Every real material measured
 * (`docs/internal/MATERIALS_SCOPE.md` §8) is the reference application's `Global`, whose
 * diffuse, reflection, opacity and bump maps hold a scaled matrix and no file —
 * inert until somebody assigns an image, and the only non-default data those
 * files' materials have.
 */
export interface MaterialMapper {
  projection: "planar" | "box" | "cylinder" | "sphere";
  tiling: "tile" | "crop" | "clamp";
  /**
   * DXF's bit set, kept as the number: 1 no automatic transform, 2 fit the
   * mapper to the object's extents, 4 include the block's transform.
   */
  autoTransform: number;
  /** Sixteen numbers, ROW-MAJOR, in the order DXF writes them. */
  matrix: number[];
}

/**
 * Where one of a DWG material's three colour channels takes its colour from, and how
 * strongly (DXF 70/40 ambient, 71/41 diffuse, 76/45 specular).
 */
export interface MaterialChannel {
  /**
   * ⚠ DXF method 0, *"use current color"* — the OBJECT's colour, not the
   * material's. **All nine channels of every real material measured are this**,
   * so the colour field beside it is not what the reference application draws
   * with. openNURBS has no such switch; a 3DM export REPORTS it.
   */
  fromObject: boolean;
  /** 0–1. */
  factor: number;
}

/**
 * The physically-based half — openNURBS's `ON_PhysicallyBasedMaterial`.
 *
 * ⚠ **Present only when the source material IS physically based.** Asking a
 * non-PBR material for these on the binding does not return defaults: measured,
 * reading `metallic` on one aborts the WebAssembly with *"null function or
 * function signature mismatch"*. Absent here means "not a PBR material", which is
 * the only question that crash leaves safe to ask.
 */
export interface MaterialPbr {
  baseColor: MaterialColor;
  metallic: number;
  roughness: number;
  /**
   * ⛔⛔ **THE ONLY ONE OF THE PAIR, and `reflectiveIOR` IS DELIBERATELY ABSENT.**
   * The binding exposes both and they are ONE stored quantity: measured, setting
   * `specular` 0.45 moves `reflectiveIOR` to 0.1897, and setting `reflectiveIOR`
   * 1.6 reads back as **0.2308** — its getter does not even return what its
   * setter took — while dragging `specular` to 0.6657. Carrying both and
   * writing both back overwrote one with the other and corrupted the pair
   * (measured: 0.45 came home as 4.88). `specular` is the one that reads back
   * what was written, so it is the one kept; `reflectiveIOR` follows from it.
   */
  specular: number;
  specularTint: number;
  subsurface: number;
  subsurfaceScatteringColor: MaterialColor;
  subsurfaceScatteringRadius: number;
  anisotropic: number;
  anisotropicRotation: number;
  sheen: number;
  sheenTint: number;
  clearcoat: number;
  clearcoatRoughness: number;
  opacity: number;
  opacityIor: number;
  opacityRoughness: number;
  emission: MaterialColor;
}

export interface Material {
  /**
   * Draft's key for it — what an entity's `material` names.
   *
   * ⚠ **Not the name.** `v6_rhino_logo.3dm` holds FIVE materials called `White`,
   * each assigned to a different object, so a name cannot be a key without
   * merging five into one. A 3DM material keeps the file's own UUID here, so
   * re-importing the same model replaces rather than duplicates.
   */
  readonly id: string;
  name: string;
  diffuse: MaterialColor;
  ambient: MaterialColor;
  emission: MaterialColor;
  specular: MaterialColor;
  reflection: MaterialColor;
  /** The colour light takes on passing THROUGH it — not how transparent it is. */
  transparent: MaterialColor;
  /**
   * 0–255, openNURBS's own `MaxShine` scale — **the one field NOT normalised to
   * 0–1, and deliberately.** It is a double in the file, not an 8-bit value, and
   * `x / 255 * 255` is not the identity: measured over every hundredth from 0 to
   * 255, **37 of 25,501 come back different**. A colour survives the same trip
   * because it only ever holds the 256 integers, and all 256 happen to come back
   * exact (measured); a shine can hold any double. So the scale is the format's,
   * and a 0–1 source converts once on the way IN, where the loss would be that
   * source's to report.
   */
  shine: number;
  /** 0 opaque to 1 fully transparent. */
  transparency: number;
  /** 0 no reflection to 1 a mirror. */
  reflectivity: number;
  indexOfRefraction: number;
  fresnelIndexOfRefraction: number;
  fresnelReflections: boolean;
  reflectionGlossiness: number;
  refractionGlossiness: number;
  disableLighting: boolean;
  pbr?: MaterialPbr;
  textures: MaterialTexture[];
  /**
   * ## THE DWG HALF — DWG and DXF's `MATERIAL` (`docs/internal/MATERIALS_SCOPE.md` §8)
   *
   * Optional, and absent on a material from 3DM. What a DWG material holds
   * that `ON_Material` does not; the fields both hold are the ones above
   * (colours, `shine` from the gloss, `transparency` from the opacity,
   * `indexOfRefraction`, `reflectivity`, textures).
   */
  /** The DWG material's description (DXF 2). */
  description?: string;
  /** Absent: each channel uses the MATERIAL's colour at full strength — a 3DM material's meaning. */
  channels?: { ambient: MaterialChannel; diffuse: MaterialChannel; specular: MaterialChannel };
  /**
   * DXF 94 — which channels are switched on: 1 diffuse, 2 specular, 4
   * reflection, 8 opacity, 16 bump, 32 refraction, 64 normal map. **Absent
   * means 63**, the six the reference application writes on every real
   * material measured.
   */
  channelFlags?: number;
  /**
   * Where this material came from — the format that carried it in, or `draft`
   * for one a drafter made in the Materials panel (`docs/internal/MATERIALS_SCOPE.md` §9).
   *
   * ⚠ **ABSENT MEANS "NOT RECORDED", never "made in Draft".** Every material
   * imported before 0.6.5 was saved without it, and reading absence as `draft`
   * would tell a drafter that a 3DM material was theirs. The panel says
   * "not recorded" for exactly those.
   *
   * ⚠ Provenance only: nothing is decided by it, and no writer emits it into
   * another format. A reader fills it with its own format's tag.
   */
  source?: MaterialSource;
  /** Optional editable node-graph shader definition that produced this material. */
  shaderGraph?: ShaderGraphDoc;
}

/** openNURBS's own defaults for the fields only a 3DM material states — measured on a `new Material()`. */
export const ON_MATERIAL_DEFAULTS = {
  emission: { r: 0, g: 0, b: 0, a: 1 },
  reflection: { r: 1, g: 1, b: 1, a: 1 },
  transparent: { r: 1, g: 1, b: 1, a: 1 },
  fresnelIndexOfRefraction: 1.56,
  fresnelReflections: false,
  reflectionGlossiness: 0,
  refractionGlossiness: 0,
  disableLighting: false,
} as const;

/**
 * The formats a material can arrive from, plus `draft` for one made here.
 *
 * ⚠ A closed list rather than a free string, so a panel can say each one in
 * the drafter's language — an open string would reach the screen as a token.
 * A reader for a new format adds its tag here and a label beside it.
 */
export const MATERIAL_SOURCES = [
  "draft",
  "3dm",
  "dxf",
  "dwg",
  "step",
  "gltf",
  "usd",
  "fbx",
  "mtlx",
] as const;
export type MaterialSource = (typeof MATERIAL_SOURCES)[number];

const colorCopy = (c: MaterialColor): MaterialColor => ({ r: c.r, g: c.g, b: c.b, a: c.a });

/**
 * A deep copy, so a table never shares a colour object with whoever handed it in.
 *
 * ⚠ The nested objects are rebuilt; the TOP LEVEL is spread, and that is safe
 * here only because nothing is CONVERTED — a copy has no frame or unit for a
 * later field to ride past unconverted. A field that needs converting does not
 * belong in a copy, and a nested object added later is the one thing a spread
 * would SHARE rather than copy — which is why every nested one is named.
 */
export function cloneMaterial(m: Material): Material {
  return {
    ...m,
    diffuse: colorCopy(m.diffuse),
    ambient: colorCopy(m.ambient),
    emission: colorCopy(m.emission),
    specular: colorCopy(m.specular),
    reflection: colorCopy(m.reflection),
    transparent: colorCopy(m.transparent),
    ...(m.pbr
      ? {
          pbr: {
            ...m.pbr,
            baseColor: colorCopy(m.pbr.baseColor),
            subsurfaceScatteringColor: colorCopy(m.pbr.subsurfaceScatteringColor),
            emission: colorCopy(m.pbr.emission),
          },
        }
      : {}),
    textures: m.textures.map((t) => ({
      ...t,
      repeat: { ...t.repeat },
      offset: { ...t.offset },
      ...(t.mapper ? { mapper: { ...t.mapper, matrix: [...t.mapper.matrix] } } : {}),
    })),
    ...(m.channels
      ? {
          channels: {
            ambient: { ...m.channels.ambient },
            diffuse: { ...m.channels.diffuse },
            specular: { ...m.channels.specular },
          },
        }
      : {}),
    ...(m.shaderGraph
      ? {
          shaderGraph: {
            version: m.shaderGraph.version,
            nodes: m.shaderGraph.nodes.map((n) => ({ ...n, params: { ...n.params } })),
            edges: m.shaderGraph.edges.map((e) => ({ ...e })),
          },
        }
      : {}),
  };
}
