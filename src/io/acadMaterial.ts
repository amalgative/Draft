import {
  ON_MATERIAL_DEFAULTS,
  type Material,
  type MaterialColor,
  type MaterialMapper,
  type MaterialTexture,
  type TextureSlot,
} from "../engine/scene/material";
import { aciToHex } from "../engine/color/aciPalette";
import { t, type Params } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";

/**
 * The DWG/DXF MATERIAL object — the one place that speaks it, for BOTH doors.
 *
 * `docs/internal/MATERIALS_SCOPE.md` §8. DXF (`dxfImport.ts`, `engine/export/dxf.ts`) and DWG
 * (`dwgMaterial.ts`) spell the object differently — group codes against a bit
 * stream — and hold the SAME fields, so each door reads its spelling into an
 * {@link AcadMaterial} and this module alone turns that into Draft's `Material`
 * and back. A drawing saved both ways therefore carries one reading of its
 * materials, and a DXF material reaches a DWG writer without passing through
 * the other door's encoding.
 *
 * ## ⚠⚠ THE FIELDS ARE THE DXF REFERENCE'S, NOT THE CORPUS'S
 *
 * Every real DWG/DXF material measured — `ByBlock`, `ByLayer` and `Global`, the
 * three every drawing has, in five of the real drawings and three corpus ones —
 * holds nothing but its name, its channel flags and (`Global`) four mapper
 * matrices. **A model shaped from them would have three fields.** So, as slice 1
 * did with `ON_Material`, what exists is decided by the format's definition —
 * the `MATERIAL` object's group codes — and the corpus only confirms the readers.
 */

/** The MATERIAL object's six map channels, in the order the object stores them. */
export const ACAD_MAP_CHANNELS = ["diffuse", "specular", "reflection", "opacity", "bump", "refraction"] as const;
export type AcadMapChannel = (typeof ACAD_MAP_CHANNELS)[number];

/**
 * Which of Draft's texture slots each DWG/DXF channel IS.
 *
 * ⚠ Four have a slot that does the same job in openNURBS too — a reflection map
 * is an environment map, an opacity map is openNURBS's transparency/opacity
 * slot (one code, 3) — so a DXF texture reaches a 3DM export on the slot the
 * 3DM authoring application reads it from. `specular` and `refraction` have no
 * openNURBS code at all.
 */
export const SLOT_OF_CHANNEL: Readonly<Record<AcadMapChannel, TextureSlot>> = {
  diffuse: "diffuse",
  specular: "specular",
  reflection: "environment",
  opacity: "transparency",
  bump: "bump",
  refraction: "refraction",
};

/** One of the three colour channels: DXF 70/40/90, 71/41/91, 76/45/92. */
export interface AcadColorChannel {
  /** 0 *"use current color"* (the object's), 1 *"override current color"*. */
  method: number;
  factor: number;
  /** An `AcCmEntityColor` word, or `null` when the object states none. */
  value: number | null;
}

/** One map: its blend factor, source, file, and mapper. */
export interface AcadMap {
  blend: number;
  /** 0 the current scene, 1 an image file, 2 a procedural map. */
  source: number;
  file: string;
  /** 1 planar, 2 box, 3 cylinder, 4 sphere. */
  projection: number;
  /** 1 tile, 2 crop, 3 clamp. */
  tiling: number;
  autoTransform: number;
  /** Row-major, or `null` when the object states none (the identity). */
  matrix: number[] | null;
}

export interface AcadMaterial {
  name: string;
  description: string;
  ambient: AcadColorChannel;
  diffuse: AcadColorChannel;
  specular: AcadColorChannel;
  /** DXF 44, 0–1. */
  gloss: number;
  /** DXF 140, 0–1: 1 is opaque. */
  opacity: number;
  /** DXF 145. */
  refractionIndex: number;
  /** DXF 468, or `null` when unstated. */
  reflectivity: number | null;
  /** A channel is present when the object states ANY of its map's fields. */
  maps: Partial<Record<AcadMapChannel, AcadMap>>;
  /** DXF 94. */
  channelFlags: number;
}

/**
 * The defaults a reader assumes for what an object leaves out, and a writer
 * leaves out when it holds them — the reference application's own habit,
 * measured: its three materials omit every one of these codes.
 *
 * ⚠ Taken from ezdxf 1.4.4's `acdb_material` definition, the independent reader
 * the guard uses, so an omitted code means the same thing to both sides.
 */
export const ACAD_DEFAULTS = {
  method: 0,
  factor: 1,
  blend: 1,
  source: 1,
  projection: 1,
  tiling: 1,
  autoTransform: 1,
  gloss: 0.5,
  opacity: 1,
  refractionIndex: 1,
  channelFlags: 63,
} as const;

export const IDENTITY16: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** An empty material of the format's defaults — what a reader fills in. */
export function acadMaterialDefaults(name: string): AcadMaterial {
  const channel = (): AcadColorChannel => ({ method: ACAD_DEFAULTS.method, factor: ACAD_DEFAULTS.factor, value: null });
  return {
    name,
    description: "",
    ambient: channel(),
    diffuse: channel(),
    specular: channel(),
    gloss: ACAD_DEFAULTS.gloss,
    opacity: ACAD_DEFAULTS.opacity,
    refractionIndex: ACAD_DEFAULTS.refractionIndex,
    reflectivity: null,
    maps: {},
    channelFlags: ACAD_DEFAULTS.channelFlags,
  };
}

export function acadMapDefaults(): AcadMap {
  return {
    blend: ACAD_DEFAULTS.blend,
    source: ACAD_DEFAULTS.source,
    file: "",
    projection: ACAD_DEFAULTS.projection,
    tiling: ACAD_DEFAULTS.tiling,
    autoTransform: ACAD_DEFAULTS.autoTransform,
    matrix: null,
  };
}

/**
 * ## THE THREE RESERVED NAMES
 *
 * `ByLayer` and `ByBlock` are not materials — they are what an object's
 * reference SAYS when it inherits, exactly as a colour's `ByLayer` is. They are
 * never put in Draft's table: a reference to `ByLayer` is Draft's absent
 * `material`, and one to `ByBlock` is `BY_BLOCK`. `Global` IS a material — the
 * default every layer names — and is kept like any other.
 */
export const ACAD_BY_LAYER = "ByLayer";
export const ACAD_BY_BLOCK = "ByBlock";
export const ACAD_GLOBAL = "Global";

/**
 * The id a DWG or DXF material gets in Draft's table.
 *
 * ⚠ **The NAME, prefixed — and names are unique in the format**: a material is
 * an entry in the `ACAD_MATERIAL` dictionary, keyed by name. So re-importing the
 * same drawing lands on the same ids, and the prefix keeps them apart from a 3DM
 * material's UUID. ⚠ Case is kept: the dictionary is case-insensitive in the
 * reference application, and folding case here would merge two names another
 * writer kept apart.
 */
export const acadMaterialId = (name: string): string => `acad:${name}`;

/**
 * What a material held that the door it is passing through cannot carry —
 * one vocabulary for every importer and exporter, each REPORTING the members it
 * met by name (rule 4 of the task, `docs/internal/MATERIALS_SCOPE.md` §8.4).
 */
export type MaterialLoss =
  // A 3DM material's own fields, leaving for DWG or DXF.
  | "pbr"
  | "emission"
  | "reflectionColor"
  | "transparentColor"
  | "fresnel"
  | "glossiness"
  | "disableLighting"
  | "textureSlot"
  | "texturePlacement"
  | "textureOff"
  // The DWG/DXF material's own fields, leaving for 3DM.
  | "objectColor"
  | "channelStrength"
  | "textureMapping"
  | "description"
  | "channelsOff"
  // What a DWG material cannot be WRITTEN with — its layout is measured only where the real drawings have data.
  | "colors"
  | "textureFiles"
  | "reflectivity"
  // What a DWG/DXF material holds that Draft does not READ.
  | "proceduralMap"
  | "normalMap"
  | "advanced"
  | "textureTiling"
  | "colorIndex"
  | "unreadSettings";

/**
 * Each loss's name, written OUT — a key assembled from the loss is invisible to
 * `i18n.test.ts` and would be reported unused (the reason `THREE_DM_LOSS`
 * gives).
 */
const LOSS_KEY: Readonly<Record<MaterialLoss, StringKey>> = {
  pbr: "material.loss.pbr",
  emission: "material.loss.emission",
  reflectionColor: "material.loss.reflectionColor",
  transparentColor: "material.loss.transparentColor",
  fresnel: "material.loss.fresnel",
  glossiness: "material.loss.glossiness",
  disableLighting: "material.loss.disableLighting",
  textureSlot: "material.loss.textureSlot",
  texturePlacement: "material.loss.texturePlacement",
  textureOff: "material.loss.textureOff",
  objectColor: "material.loss.objectColor",
  channelStrength: "material.loss.channelStrength",
  textureMapping: "material.loss.textureMapping",
  description: "material.loss.description",
  channelsOff: "material.loss.channelsOff",
  colors: "material.loss.colors",
  textureFiles: "material.loss.textureFiles",
  reflectivity: "material.loss.reflectivity",
  proceduralMap: "material.loss.proceduralMap",
  normalMap: "material.loss.normalMap",
  advanced: "material.loss.advanced",
  textureTiling: "material.loss.textureTiling",
  colorIndex: "material.loss.colorIndex",
  unreadSettings: "material.loss.unreadSettings",
};

/**
 * The losses as ONE sentence's list — `{what}` in each door's frame.
 *
 * ⚠ In the vocabulary's order, not the order met, so the same drawing gives the
 * same sentence however its materials are ordered.
 */
export function materialLossSentence(frame: StringKey, losses: ReadonlySet<MaterialLoss>, params?: Params): string {
  return t(frame, { ...params, what: materialLossList(losses) });
}

/**
 * The `{what}` alone — for a caller that writes its own `t(…)` call, which is
 * what `echoInventory.test.ts` can see: it reads an echo's FIRST token, and
 * `ctx.echo(materialLossSentence(…))` looks exactly like hard-coded English.
 */
export function materialLossList(losses: ReadonlySet<MaterialLoss>): string {
  const order = Object.keys(LOSS_KEY) as MaterialLoss[];
  return order
    .filter((l) => losses.has(l))
    .map((l) => t(LOSS_KEY[l]))
    .join(t("material.loss.separator"));
}

// ── colour words ────────────────────────────────────────────────────────────

/** `AcCmEntityColor`'s method byte for a true colour. */
const BY_RGB = 0xc2;
/** …and for a palette index. */
const BY_ACI = 0xc3;

/**
 * An `AcCmEntityColor` word as a colour.
 *
 * ⚠ The word is SIGNED in a DXF (the reference application writes `-1023410177`
 * for white), so it is read unsigned first. A palette index is kept as its RGB
 * and REPORTED (`colorIndex`): the colour is right and the fact that it was an
 * index is not kept — writing it back gives a true colour.
 */
export function colorOfWord(word: number): { color: MaterialColor | null; indexed: boolean } {
  const u = word >>> 0;
  const method = u >>> 24;
  if (method === BY_RGB) {
    return {
      color: { r: ((u >> 16) & 0xff) / 255, g: ((u >> 8) & 0xff) / 255, b: (u & 0xff) / 255, a: 1 },
      indexed: false,
    };
  }
  if (method === BY_ACI) {
    const hex = aciToHex(u & 0xff);
    if (!hex) return { color: null, indexed: true };
    const n = parseInt(hex.slice(1), 16);
    return { color: { r: ((n >> 16) & 0xff) / 255, g: ((n >> 8) & 0xff) / 255, b: (n & 0xff) / 255, a: 1 }, indexed: true };
  }
  return { color: null, indexed: true };
}

/** A colour as the SIGNED word the reference application writes. */
export function wordOfColor(c: MaterialColor): number {
  const b = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  return ((BY_RGB << 24) | (b(c.r) << 16) | (b(c.g) << 8) | b(c.b)) | 0;
}

// ── DWG/DXF → Draft ─────────────────────────────────────────────────────────

const PROJECTIONS = { 1: "planar", 2: "box", 3: "cylinder", 4: "sphere" } as const;
const TILINGS = { 1: "tile", 2: "crop", 3: "clamp" } as const;
const PROJECTION_CODE = { planar: 1, box: 2, cylinder: 3, sphere: 4 } as const;
const TILING_CODE = { tile: 1, crop: 2, clamp: 3 } as const;

const isIdentity = (m: readonly number[] | null): boolean => !m || m.every((v, i) => v === IDENTITY16[i]);

/**
 * The colours a channel gets when the object states none — the reference
 * application's white for the diffuse channel (the `-1023410177` ezdxf
 * assumes), openNURBS's own defaults for the other two, since nothing the
 * reference application draws reads them.
 */
const UNSTATED = {
  ambient: { r: 0, g: 0, b: 0, a: 1 },
  diffuse: { r: 1, g: 1, b: 1, a: 1 },
  specular: { r: 1, g: 1, b: 1, a: 1 },
} as const;

/**
 * Draft's `Material` from the DWG/DXF one — **field by field, no spread**, for
 * `readThreeDmMaterial`'s reason: a field `Material` gains later is a compile
 * error here until somebody says how a DWG/DXF material supplies it.
 *
 * ⚠ **Two conversions, both measured, neither exact for every double:**
 * - `shine = gloss × 255` — slot 1's rule, *"a 0–1 source converts once on the
 *   way IN"*. Measured over 100,001 evenly spaced glosses, `g × 255 / 255`
 *   differs from `g` in **388**, by one unit in the last place.
 * - `transparency = 1 − opacity` — exact for every opacity from 0.5 to 1
 *   (Sterbenz: the subtraction is exact there, so the return trip is too).
 *   Below 0.5, `1 − opacity` is rounded once, into [0.5, 1), so the return is
 *   off by at most half that ulp, **2^−54** — measured: **33,330 of 100,001**
 *   differ, the largest by exactly 2^−54, which for opacity 0.1 is TWO of its
 *   own ulps (0.1 → 0.09999999999999998). The guard asserts both bounds rather
 *   than hiding them in a tolerance, and pins the 0.1 case.
 */
export function materialFromAcad(
  a: AcadMaterial,
  losses: Set<MaterialLoss>,
  /**
   * ⚠ Which DOOR — the panel's provenance label (`Material.source`). A
   * parameter rather than a default, so neither door can forget to say it:
   * absent `source` means "not recorded", and every DXF material landed with
   * none until the two branches met (`docs/internal/MATERIALS_SCOPE.md` §9.1 asked for it).
   */
  source: "dxf" | "dwg",
): Material {
  const color = (channel: AcadColorChannel, unstated: MaterialColor): MaterialColor => {
    if (channel.value === null) return { ...unstated };
    const read = colorOfWord(channel.value);
    if (read.indexed) losses.add("colorIndex");
    return read.color ?? { ...unstated };
  };
  const textures: MaterialTexture[] = [];
  for (const channel of ACAD_MAP_CHANNELS) {
    const map = a.maps[channel];
    if (!map) continue;
    // ⚠ A scene or procedural map has no FILE to keep; its settings are in
    // records Draft does not read. Reported, and not faked as an empty image.
    if (map.source !== 1) {
      losses.add("proceduralMap");
      continue;
    }
    const projection = PROJECTIONS[map.projection as keyof typeof PROJECTIONS];
    const tiling = TILINGS[map.tiling as keyof typeof TILINGS];
    if (!projection || !tiling) losses.add("textureMapping");
    const stated =
      map.matrix !== null ||
      map.projection !== ACAD_DEFAULTS.projection ||
      map.tiling !== ACAD_DEFAULTS.tiling ||
      map.autoTransform !== ACAD_DEFAULTS.autoTransform;
    const mapper: MaterialMapper | undefined = stated
      ? {
          projection: projection ?? "planar",
          tiling: tiling ?? "tile",
          autoTransform: map.autoTransform,
          matrix: [...(map.matrix ?? IDENTITY16)],
        }
      : undefined;
    textures.push({
      slot: SLOT_OF_CHANNEL[channel],
      path: map.file,
      enabled: true,
      repeat: { u: 1, v: 1 },
      offset: { u: 0, v: 0 },
      rotation: 0,
      ...(map.blend !== ACAD_DEFAULTS.blend ? { blend: map.blend } : {}),
      ...(mapper ? { mapper } : {}),
    });
  }
  return {
    id: acadMaterialId(a.name),
    name: a.name,
    diffuse: color(a.diffuse, UNSTATED.diffuse),
    ambient: color(a.ambient, UNSTATED.ambient),
    emission: { ...ON_MATERIAL_DEFAULTS.emission },
    specular: color(a.specular, UNSTATED.specular),
    reflection: { ...ON_MATERIAL_DEFAULTS.reflection },
    transparent: { ...ON_MATERIAL_DEFAULTS.transparent },
    shine: a.gloss * 255,
    transparency: 1 - a.opacity,
    reflectivity: a.reflectivity ?? 0,
    indexOfRefraction: a.refractionIndex,
    fresnelIndexOfRefraction: ON_MATERIAL_DEFAULTS.fresnelIndexOfRefraction,
    fresnelReflections: ON_MATERIAL_DEFAULTS.fresnelReflections,
    reflectionGlossiness: ON_MATERIAL_DEFAULTS.reflectionGlossiness,
    refractionGlossiness: ON_MATERIAL_DEFAULTS.refractionGlossiness,
    disableLighting: ON_MATERIAL_DEFAULTS.disableLighting,
    textures,
    ...(a.description ? { description: a.description } : {}),
    channels: {
      ambient: { fromObject: a.ambient.method === 0, factor: a.ambient.factor },
      diffuse: { fromObject: a.diffuse.method === 0, factor: a.diffuse.factor },
      specular: { fromObject: a.specular.method === 0, factor: a.specular.factor },
    },
    channelFlags: a.channelFlags,
    source,
  };
}

// ── Draft → DWG/DXF ─────────────────────────────────────────────────────────

const CHANNEL_OF_SLOT = new Map<TextureSlot, AcadMapChannel>(
  ACAD_MAP_CHANNELS.map((c) => [SLOT_OF_CHANNEL[c], c]),
);

const sameColor = (a: MaterialColor, b: MaterialColor): boolean =>
  a.r === b.r && a.g === b.g && a.b === b.b;

/**
 * The DWG/DXF material from Draft's, and what the conversion could not carry.
 *
 * ⚠ **A loss is recorded only when there is something to lose** — §13.2's rule
 * for every export here. A 3DM field at openNURBS's own default is not a loss,
 * so a DWG or DXF material passing through `.amdr` reports nothing: its
 * 3DM-only fields hold exactly those defaults.
 */
export function acadFromMaterial(m: Material, name: string, losses: Set<MaterialLoss>): AcadMaterial {
  const a = acadMaterialDefaults(name);
  a.description = m.description ?? "";
  const channel = (
    c: { fromObject: boolean; factor: number } | undefined,
    color: MaterialColor,
  ): AcadColorChannel => {
    // ⚠ Absent is a 3DM material's meaning: its own colour, at full strength.
    const fromObject = c?.fromObject ?? false;
    return { method: fromObject ? 0 : 1, factor: c?.factor ?? 1, value: fromObject ? null : wordOfColor(color) };
  };
  a.ambient = channel(m.channels?.ambient, m.ambient);
  a.diffuse = channel(m.channels?.diffuse, m.diffuse);
  a.specular = channel(m.channels?.specular, m.specular);
  a.gloss = m.shine / 255;
  a.opacity = 1 - m.transparency;
  a.refractionIndex = m.indexOfRefraction;
  a.reflectivity = m.reflectivity !== 0 ? m.reflectivity : null;
  a.channelFlags = m.channelFlags ?? ACAD_DEFAULTS.channelFlags;

  for (const tex of m.textures) {
    const channelName = CHANNEL_OF_SLOT.get(tex.slot);
    if (!channelName) {
      losses.add("textureSlot");
      continue;
    }
    if (!tex.enabled) losses.add("textureOff");
    if (tex.repeat.u !== 1 || tex.repeat.v !== 1 || tex.offset.u !== 0 || tex.offset.v !== 0 || tex.rotation !== 0) {
      losses.add("texturePlacement");
    }
    const map = acadMapDefaults();
    map.file = tex.path;
    map.blend = tex.blend ?? ACAD_DEFAULTS.blend;
    if (tex.mapper) {
      map.projection = PROJECTION_CODE[tex.mapper.projection];
      map.tiling = TILING_CODE[tex.mapper.tiling];
      map.autoTransform = tex.mapper.autoTransform;
      map.matrix = [...tex.mapper.matrix];
    }
    a.maps[channelName] = map;
  }

  if (m.pbr) losses.add("pbr");
  if (!sameColor(m.emission, ON_MATERIAL_DEFAULTS.emission)) losses.add("emission");
  if (!sameColor(m.reflection, ON_MATERIAL_DEFAULTS.reflection)) losses.add("reflectionColor");
  if (!sameColor(m.transparent, ON_MATERIAL_DEFAULTS.transparent)) losses.add("transparentColor");
  if (
    m.fresnelReflections !== ON_MATERIAL_DEFAULTS.fresnelReflections ||
    m.fresnelIndexOfRefraction !== ON_MATERIAL_DEFAULTS.fresnelIndexOfRefraction
  ) {
    losses.add("fresnel");
  }
  if (
    m.reflectionGlossiness !== ON_MATERIAL_DEFAULTS.reflectionGlossiness ||
    m.refractionGlossiness !== ON_MATERIAL_DEFAULTS.refractionGlossiness
  ) {
    losses.add("glossiness");
  }
  if (m.disableLighting !== ON_MATERIAL_DEFAULTS.disableLighting) losses.add("disableLighting");
  return a;
}

/** Whether a map says anything a writer must write — see `ACAD_DEFAULTS`. */
export function mapIsStated(map: AcadMap): boolean {
  return (
    map.blend !== ACAD_DEFAULTS.blend ||
    map.source !== ACAD_DEFAULTS.source ||
    map.file !== "" ||
    map.projection !== ACAD_DEFAULTS.projection ||
    map.tiling !== ACAD_DEFAULTS.tiling ||
    map.autoTransform !== ACAD_DEFAULTS.autoTransform ||
    !isIdentity(map.matrix)
  );
}

/**
 * What a 3DM export cannot carry of a DWG/DXF material — the other direction's
 * losses, asked by `threeDmExport.ts`.
 *
 * ⚠ **A map with no IMAGE is not asked about.** `Global`'s four mapper
 * matrices place nothing until an image is assigned, and it is in every
 * drawing — reporting them would put a line on every 3DM export of every
 * drawing that came from a DWG or DXF, which is the warning a drafter learns
 * to skip.
 */
export function threeDmLossesOf(m: Material, losses: Set<MaterialLoss>): void {
  if (m.description) losses.add("description");
  if (m.channelFlags !== undefined && m.channelFlags !== ACAD_DEFAULTS.channelFlags) losses.add("channelsOff");
  const ch = m.channels;
  if (ch) {
    for (const c of [ch.ambient, ch.diffuse, ch.specular]) {
      if (c.fromObject) losses.add("objectColor");
      if (c.factor !== 1) losses.add("channelStrength");
    }
  }
  for (const tex of m.textures) {
    if (!tex.path) continue;
    if (tex.slot === "specular" || tex.slot === "refraction") losses.add("textureSlot");
    if (tex.blend !== undefined && tex.blend !== 1) losses.add("channelStrength");
    if (tex.mapper) losses.add("textureMapping");
  }
}
