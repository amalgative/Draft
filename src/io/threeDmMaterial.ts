import type {
  Material,
  MaterialColor,
  MaterialPbr,
  MaterialTexture,
  TextureSlot,
} from "../engine/scene/material";

/**
 * Draft's `Material` and openNURBS's `ON_Material`, BOTH DIRECTIONS, in one file.
 *
 * ⚠⚠ **One file so the two halves cannot disagree about a code.** The reader
 * and the writer each need the texture-type table below; two copies of it are
 * how a writer ends up putting a roughness map where the reader looks for a
 * metallic one, with both suites green.
 *
 * ⚠ Names no package, for `threeDmImport.ts`'s reason: `threeDmLoader.ts` is the
 * only module that may, and `lazyDeps.test.ts` holds that line.
 *
 * ## ⛔⛔ THREE BINDING TRAPS, EACH MEASURED ON THE 3DM LIBRARY 8.32.2
 *
 * 1. **`Texture.textureType` takes a NUMBER; `ObjectAttributes.materialSource`
 *    takes the ENUM OBJECT.** Each silently stores 0 when handed the other form:
 *    a texture typed with `TextureType.PBR_Roughness` becomes type `None`, and an
 *    object sourced with the number `1` becomes `MaterialFromLayer` — which then
 *    writes its `materialIndex` as -1. **Opposite conventions one call apart**, so
 *    each is spelled out where it is used.
 * 2. **`setTexture` with a `None`-typed texture REPLACES EVERY TEXTURE** on the
 *    material with that one. Trap 1 produces exactly that texture.
 * 3. **`setTexture` and `setBitmapTextureFilename` return `false` for the
 *    diffuse slot and set it anyway.** A writer that trusted the return value
 *    would report a loss that did not happen.
 */

/**
 * openNURBS's `ON_Texture::TYPE` code for each slot, as the binding's
 * `TextureType` enum numbers them (measured by listing `.value`).
 *
 * ⚠ **Code 27 is absent from the enum**, so a texture of that type cannot be
 * asked for by the reader at all — `getTexture` takes an enum member. Named
 * rather than implied.
 *
 * ⚠ PARTIAL since DWG materials arrived (`docs/internal/MATERIALS_SCOPE.md` §8): their
 * specular and refraction maps are Draft slots openNURBS has no code for.
 */
export const TEXTURE_CODE: Readonly<Partial<Record<TextureSlot, number>>> = {
  diffuse: 1,
  bump: 2,
  transparency: 3,
  environment: 86,
  pbrSubsurface: 10,
  pbrSubsurfaceScattering: 11,
  pbrSubsurfaceScatteringRadius: 12,
  pbrMetallic: 13,
  pbrSpecular: 14,
  pbrSpecularTint: 15,
  pbrRoughness: 16,
  pbrAnisotropic: 17,
  pbrAnisotropicRotation: 18,
  pbrSheen: 19,
  pbrSheenTint: 20,
  pbrClearcoat: 21,
  pbrClearcoatRoughness: 22,
  pbrOpacityIor: 23,
  pbrOpacityRoughness: 24,
  pbrEmission: 25,
  pbrAmbientOcclusion: 26,
  pbrDisplacement: 28,
  pbrClearcoatBump: 29,
};

/** A legacy colour on the binding: 8-bit, as an OBJECT despite the `.d.ts`'s `number[]`. */
export interface ThreeDm8BitColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface ThreeDmTexture {
  fileName: string;
  /** Read: an enum member with `.value`. Write: a NUMBER — see trap 1. */
  textureType: unknown;
  enabled: boolean;
  repeat: number[];
  offset: number[];
  rotation: number;
}

export interface ThreeDmPbr {
  supported: boolean;
  baseColor: MaterialColor;
  metallic: number;
  roughness: number;
  specular: number;
  specularTint: number;
  /** ⛔ Not read or written — the same stored value as `specular`. See `MaterialPbr.specular`. */
  reflectiveIOR: number;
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
  opacityIOR: number;
  opacityRoughness: number;
  emissionColor: MaterialColor;
}

/** The `ON_Material` members both directions touch. */
export interface ThreeDmMaterial {
  id: string;
  name: string;
  diffuseColor: ThreeDm8BitColor;
  ambientColor: ThreeDm8BitColor;
  emissionColor: ThreeDm8BitColor;
  specularColor: ThreeDm8BitColor;
  reflectionColor: ThreeDm8BitColor;
  transparentColor: ThreeDm8BitColor;
  shine: number;
  transparency: number;
  reflectivity: number;
  indexOfRefraction: number;
  fresnelIndexOfRefraction: number;
  fresnelReflections: boolean;
  reflectionGlossiness: number;
  refractionGlossiness: number;
  disableLighting: boolean;
  renderPlugInId: string;
  renderMaterialInstanceId: string;
  getTexture(type: unknown): ThreeDmTexture | null;
  setTexture(texture: ThreeDmTexture): boolean;
  physicallyBased(): ThreeDmPbr;
  toPhysicallyBased(): void;
}

/** The nil UUID — what an unlinked material carries in both of its link fields. */
const NIL = "00000000-0000-0000-0000-000000000000";

const fromByte = (c: ThreeDm8BitColor): MaterialColor => ({
  r: c.r / 255,
  g: c.g / 255,
  b: c.b / 255,
  a: c.a / 255,
});

/**
 * ⚠ ROUNDED — and **not** because the 8-bit trip needs it. Measured: for all 256
 * byte values `v / 255 * 255 === v` exactly, so a 3DM colour comes home exact
 * with or without this (a mutation to `Math.floor` SURVIVES the guard, and that
 * is why). The rounding is for a colour that was never 8-bit — a future DXF or
 * STEP source — where it is the quantisation this format imposes and would be a
 * loss to REPORT. No such source exists yet; `docs/internal/MATERIALS_SCOPE.md` names it for
 * the reader that brings one.
 */
const toByte = (c: MaterialColor): ThreeDm8BitColor => {
  const b = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  return { r: b(c.r), g: b(c.g), b: b(c.b), a: b(c.a) };
};

/** A PBR colour is float32 on both sides; copied, never shared. */
const copy = (c: MaterialColor): MaterialColor => ({ r: c.r, g: c.g, b: c.b, a: c.a });

/** What reading one material cost, for the importer's loss channel. */
export interface MaterialReadLoss {
  /** Linked to a renderer or a render-content definition that is not read. */
  renderContent: boolean;
  /** Textures kept without their wrap mode, mapping channel or blending. */
  textures: number;
}

/**
 * One `ON_Material` as Draft's `Material`.
 *
 * ⚠⚠ **Constructed field by field, with NO SPREAD** — a spread in a record
 * transform is a whitelist of the fields that existed when it was written, and a
 * field added later rides past it unconverted. Written out, a new `Material`
 * field is a compile error here until somebody says how 3DM supplies it.
 *
 * `textureTypes` is the binding's `TextureType` enum: `getTexture` takes a
 * MEMBER of it, not a number.
 */
export function readThreeDmMaterial(
  m: ThreeDmMaterial,
  textureTypes: Record<string, unknown>,
): { material: Material; loss: MaterialReadLoss } {
  const textures: MaterialTexture[] = [];
  const members = Object.values(textureTypes).filter(
    (v): v is { value: number } =>
      typeof v === "object" && v !== null && typeof (v as { value?: unknown }).value === "number",
  );
  for (const slot of Object.keys(TEXTURE_CODE) as TextureSlot[]) {
    const code = TEXTURE_CODE[slot];
    if (code === undefined) continue;
    const member = members.find((v) => v.value === code);
    if (!member) continue;
    const t = m.getTexture(member);
    /**
     * ⚠ The type is checked on what came BACK, not assumed from what was asked:
     * `getTexture(None)` answers with the FIRST texture whatever its type
     * (measured), so a getter that falls back rather than refusing would file a
     * texture under the wrong slot and write it back there.
     */
    if (!t || (t.textureType as { value?: number } | null)?.value !== code) continue;
    textures.push({
      slot,
      path: t.fileName,
      enabled: t.enabled,
      repeat: { u: t.repeat[0] ?? 1, v: t.repeat[1] ?? 1 },
      offset: { u: t.offset[0] ?? 0, v: t.offset[1] ?? 0 },
      rotation: t.rotation,
    });
  }

  const p = m.physicallyBased();
  // ⛔ `supported` FIRST: reading any other member of a non-PBR material's
  // `physicallyBased()` aborts the WebAssembly. See `MaterialPbr`.
  const pbr: MaterialPbr | undefined = p.supported
    ? {
        baseColor: copy(p.baseColor),
        metallic: p.metallic,
        roughness: p.roughness,
        specular: p.specular,
        specularTint: p.specularTint,
        subsurface: p.subsurface,
        subsurfaceScatteringColor: copy(p.subsurfaceScatteringColor),
        subsurfaceScatteringRadius: p.subsurfaceScatteringRadius,
        anisotropic: p.anisotropic,
        anisotropicRotation: p.anisotropicRotation,
        sheen: p.sheen,
        sheenTint: p.sheenTint,
        clearcoat: p.clearcoat,
        clearcoatRoughness: p.clearcoatRoughness,
        opacity: p.opacity,
        opacityIor: p.opacityIOR,
        opacityRoughness: p.opacityRoughness,
        emission: copy(p.emissionColor),
      }
    : undefined;

  const material: Material = {
    id: m.id,
    name: m.name,
    diffuse: fromByte(m.diffuseColor),
    ambient: fromByte(m.ambientColor),
    emission: fromByte(m.emissionColor),
    specular: fromByte(m.specularColor),
    reflection: fromByte(m.reflectionColor),
    transparent: fromByte(m.transparentColor),
    shine: m.shine,
    transparency: m.transparency,
    reflectivity: m.reflectivity,
    indexOfRefraction: m.indexOfRefraction,
    fresnelIndexOfRefraction: m.fresnelIndexOfRefraction,
    fresnelReflections: m.fresnelReflections,
    reflectionGlossiness: m.reflectionGlossiness,
    refractionGlossiness: m.refractionGlossiness,
    disableLighting: m.disableLighting,
    ...(pbr ? { pbr } : {}),
    textures,
    // Provenance for the Materials panel (`docs/internal/MATERIALS_SCOPE.md` §9). Never
    // written back out — `writeThreeDmMaterial` names every field it writes.
    source: "3dm",
  };
  const linked =
    (!!m.renderPlugInId && m.renderPlugInId !== NIL) ||
    (!!m.renderMaterialInstanceId && m.renderMaterialInstanceId !== NIL);
  return { material, loss: { renderContent: linked, textures: textures.length } };
}

/** A UUID the binding will accept as a component id. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Draft's `Material` onto a fresh `ON_Material`.
 *
 * ⚠ Field by field, for `readThreeDmMaterial`'s reason. ⚠ Legacy fields are set
 * BEFORE `toPhysicallyBased()` — measured to leave them untouched — and the PBR
 * members after it, because before it `physicallyBased()` is the object whose
 * members abort the WebAssembly.
 */
export function writeThreeDmMaterial(
  source: Material,
  target: ThreeDmMaterial,
  newTexture: () => ThreeDmTexture,
): void {
  // ⚠ The file's own UUID goes back out when Draft kept one, so re-importing
  // what Draft wrote REPLACES the material rather than duplicating it. A
  // non-UUID id — a future source minting its own — lets openNURBS mint one.
  if (UUID.test(source.id)) target.id = source.id;
  target.name = source.name;
  target.diffuseColor = toByte(source.diffuse);
  target.ambientColor = toByte(source.ambient);
  target.emissionColor = toByte(source.emission);
  target.specularColor = toByte(source.specular);
  target.reflectionColor = toByte(source.reflection);
  target.transparentColor = toByte(source.transparent);
  target.shine = source.shine;
  target.transparency = source.transparency;
  target.reflectivity = source.reflectivity;
  target.indexOfRefraction = source.indexOfRefraction;
  target.fresnelIndexOfRefraction = source.fresnelIndexOfRefraction;
  target.fresnelReflections = source.fresnelReflections;
  target.reflectionGlossiness = source.reflectionGlossiness;
  target.refractionGlossiness = source.refractionGlossiness;
  target.disableLighting = source.disableLighting;

  if (source.pbr) {
    target.toPhysicallyBased();
    const p = target.physicallyBased();
    const s = source.pbr;
    p.baseColor = copy(s.baseColor);
    p.metallic = s.metallic;
    p.roughness = s.roughness;
    p.specular = s.specular;
    p.specularTint = s.specularTint;
    p.subsurface = s.subsurface;
    p.subsurfaceScatteringColor = copy(s.subsurfaceScatteringColor);
    p.subsurfaceScatteringRadius = s.subsurfaceScatteringRadius;
    p.anisotropic = s.anisotropic;
    p.anisotropicRotation = s.anisotropicRotation;
    p.sheen = s.sheen;
    p.sheenTint = s.sheenTint;
    p.clearcoat = s.clearcoat;
    p.clearcoatRoughness = s.clearcoatRoughness;
    p.opacity = s.opacity;
    p.opacityIOR = s.opacityIor;
    p.opacityRoughness = s.opacityRoughness;
    p.emissionColor = copy(s.emission);
  }

  for (const tex of source.textures) {
    const code = TEXTURE_CODE[tex.slot];
    /**
     * ⚠ Two kinds of texture do not go out, and neither is silent:
     * - a slot openNURBS has no code for — a DWG material's specular and refraction
     *   maps (`material.ts`) — which `threeDmLossesOf` REPORTS by name;
     * - a map with NO IMAGE — the reference application's `Global` holds four,
     *   a mapper matrix and nothing to place — which places nothing, so there is
     *   nothing to lose; a texture of an empty path would be a broken link in
     *   the 3DM authoring application.
     */
    if (code === undefined || !tex.path) continue;
    const t = newTexture();
    t.fileName = tex.path;
    // ⛔ A NUMBER — trap 1. The enum member stores `None`, and trap 2 then
    // replaces every texture already on this material with this one.
    t.textureType = code;
    t.enabled = tex.enabled;
    t.repeat = [tex.repeat.u, tex.repeat.v];
    t.offset = [tex.offset.u, tex.offset.v];
    t.rotation = tex.rotation;
    // ⚠ The return value is NOT consulted — trap 3: it says `false` for the
    // diffuse slot it has just set. What proves the write is
    // `threeDmMaterials.test.ts` reading the archive back by type, exactly as
    // the reader will.
    target.setTexture(t);
  }
}
