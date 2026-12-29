import { t, tPlural } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { Entity } from "./entity";
import type { Layer } from "./layer";
import type {
  Material,
  MaterialColor,
  MaterialPbr,
  MaterialSource,
  MaterialTexture,
  TextureSlot,
} from "./material";

/**
 * The RULES behind the Materials panel and `MATERIALASSIGN` — what a new
 * material holds, what a name may be, when one may be deleted, and which
 * objects can carry one (`docs/internal/MATERIALS_SCOPE.md` §9).
 *
 * ⚠⚠ **One module both surfaces ask**, for the reason `layer.ts` exports
 * `newLayerRefusal` and `layerDeleteRefusal`: the Layers panel and `LAYER`
 * once held two copies of the delete rules and they disagreed. A material has
 * a panel, a Properties row and a command, which is three chances to disagree.
 *
 * ⚠ **Nothing here RENDERS anything** — materials stay unrendered by ruling
 * (§6). A colour here is a number a file carries, never a pixel.
 */

/**
 * A fresh material as openNURBS makes one — **measured, not remembered**:
 * `new Material()` on the 3DM library 8.32.2 reads diffuse 126/126/126, ambient
 * and emission black, specular, reflection and transparent white, shine 0,
 * transparency 0, reflectivity 0, IOR 1, Fresnel IOR 1.56, both glossinesses
 * 0, Fresnel reflections and disable-lighting off.
 *
 * ⚠ The FORMAT's defaults rather than invented ones, because the first place a
 * Draft-made material goes is back out through `3DMOUT` — and a material that
 * differs from the format's default only where the drafter changed it is one a
 * user of the 3DM authoring application will read as intended.
 */
export function newMaterial(id: string, name: string): Material {
  const grey = 126 / 255;
  const c = (v: number): MaterialColor => ({ r: v, g: v, b: v, a: 1 });
  return {
    id,
    name,
    diffuse: c(grey),
    ambient: c(0),
    emission: c(0),
    specular: c(1),
    reflection: c(1),
    transparent: c(1),
    shine: 0,
    transparency: 0,
    reflectivity: 0,
    indexOfRefraction: 1,
    fresnelIndexOfRefraction: 1.56,
    fresnelReflections: false,
    reflectionGlossiness: 0,
    refractionGlossiness: 0,
    disableLighting: false,
    textures: [],
    source: "draft",
  };
}

/**
 * A new material's id — a UUID.
 *
 * ⚠⚠ **A UUID because 3DM export keeps a UUID id as the material's own**
 * (`writeThreeDmMaterial`), so a material made here, exported and re-imported
 * REPLACES itself rather than arriving twice. Any other shape lets openNURBS
 * mint one, and the round trip duplicates. `randomUUID` needs a secure context;
 * the fallback is the same v4 layout from `getRandomValues`.
 */
export function newMaterialId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  // Joined rather than templated: the drafter-facing census reads a returned
  // template literal as a sentence, and this is five runs of hex.
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every material called `name`, case-insensitively — there can be several. */
export function materialsNamed(materials: readonly Material[], name: string): Material[] {
  return materials.filter((m) => sameName(m.name, name));
}

/**
 * `Material1`, or the first number after it that is free.
 *
 * ⚠ Canonical, like `nextLayerName`'s `Layer1`: a NAME is data the file keeps,
 * and a French drafter's new material must not be called something an English
 * colleague's `MATERIALASSIGN` cannot type.
 */
export function nextMaterialName(materials: readonly Material[]): string {
  for (let n = 1; ; n++) {
    const candidate = `Material${n}`;
    if (!materialsNamed(materials, candidate).length) return candidate;
  }
}

/**
 * The name a DUPLICATE takes — `Red (2)`, or the first free number.
 *
 * ⚠ Brackets and a digit rather than a word like "copy", for `nextMaterialName`'s
 * reason: the name is stored, and a word would be English in every language.
 */
export function duplicateName(materials: readonly Material[], name: string): string {
  const base = name.replace(/ \(\d+\)$/, "");
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!materialsNamed(materials, candidate).length) return candidate;
  }
}

/**
 * Why `name` cannot be given to a material, or null — for a NEW one (`self`
 * absent) and for a rename (`self` the material being renamed).
 *
 * ⚠⚠ **Duplicates are REFUSED for what a drafter types and KEPT for what a file
 * brought.** `v6_rhino_logo.3dm` holds five materials called `White`, and the
 * table keeps all five — the id is the key, never the name (`material.ts`). But
 * a name is what `MATERIALASSIGN` is typed with, and five `White`s is five
 * answers to one question; a drafter can rename their way OUT of that, and
 * this refuses letting them rename their way further IN.
 *
 * ⚠ Renaming a material to its own name (in any case) is not a clash with
 * itself — `self` is excluded.
 */
export function materialNameRefusal(
  materials: readonly Material[],
  name: string,
  self?: string,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return t("material.validate.needsName");
  const clash = materials.find((m) => m.id !== self && sameName(m.name, trimmed));
  if (clash) return t("material.validate.nameTaken", { name: clash.name });
  return null;
}

/** Everything `materialDeleteRefusal` reads. `Drawing` satisfies it. */
export interface MaterialTable {
  materials(): readonly Material[];
  materialUsage(): ReadonlyMap<string, number>;
  /** ⚠ A LAYER names a material too (`Layer.material`), and so holds it in use. */
  layers(): readonly Pick<Layer, "material">[];
}

/**
 * Why a material cannot be deleted, or null.
 *
 * ⚠⚠ **REFUSED while any object names it — the Layers panel's rule, not a
 * reassign offer.** `layerDeleteRefusal` refuses a layer that still holds
 * objects and says how many; a drafter who wants the material gone reassigns
 * those objects first (`MATERIALASSIGN`, or the panel's Assign), which is two
 * visible steps rather than one step that silently changes objects they were
 * not looking at. A material has one more reason than a layer to refuse:
 * there is no layer 0 to fall back to, so a deleted material would leave every
 * object naming it pointing at nothing.
 */
export function materialDeleteRefusal(table: MaterialTable, id: string): string | null {
  const m = table.materials().find((x) => x.id === id);
  if (!m) return t("material.refuse.noSuch");
  const used = table.materialUsage().get(id) ?? 0;
  if (used > 0) return tPlural("material.refuse.stillUsed", used, { name: m.name });
  /**
   * ⚠ And while a LAYER names it — the objects' rule, one table over. A layer
   * left naming a deleted material would export as `Global` with a loss line
   * on every save, and every object on it that takes its layer's material
   * would have quietly changed. Said with its own sentence, because the place
   * to fix it is the Layers panel, not an object's Properties.
   */
  const layers = table.layers().filter((l) => l.material === id).length;
  if (layers > 0) return tPlural("material.refuse.layerUses", layers, { name: m.name });
  return null;
}

/**
 * One option per material, by id — the Properties row's list and the Layers
 * panel's. ⚠ Names REPEAT — one real model holds five `White`s — so a
 * repeated name carries its position among the same-named, or five identical
 * rows would offer five indistinguishable choices. One function for both
 * lists, so a layer and an object label the same material the same way.
 */
export function materialChoices(materials: readonly Material[]): { value: string; label: string }[] {
  const total = new Map<string, number>();
  for (const m of materials) total.set(m.name.toLowerCase(), (total.get(m.name.toLowerCase()) ?? 0) + 1);
  const seen = new Map<string, number>();
  return materials.map((m) => {
    const k = m.name.toLowerCase();
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { value: m.id, label: (total.get(k) ?? 1) > 1 ? `${m.name} [${n}]` : m.name };
  });
}

/**
 * The material an object is MADE of: its own, or — when it names none — its
 * LAYER's (`Layer.material`), the ByLayer every format means by an absent one.
 * `BY_BLOCK` comes back as itself: what it resolves to is the inserting
 * reference's business, and no surface asks yet.
 *
 * ⚠ Undefined is "none at all", which a DWG or DXF writes as `Global`.
 */
export function effectiveMaterial(
  e: Pick<Entity, "material" | "layerId">,
  layer: (id: string) => Pick<Layer, "material"> | undefined,
): string | undefined {
  return e.material ?? layer(e.layerId)?.material;
}

/**
 * A copy under a fresh id and name, marked as made here.
 *
 * ⚠ `source` becomes `draft`: the copy was made by a drafter, whatever the
 * original arrived in. Textures are copied as PATHS — the same files, which is
 * the external-reference model a texture already has (§3.4).
 */
export function duplicateMaterial(m: Material, id: string, name: string): Material {
  const clone = structuredClone(m) as Material;
  return { ...clone, id, name, source: "draft" };
}

/**
 * The object kinds a material MEANS something on — the ones with a surface.
 *
 * ⚠⚠ **Narrower than what the model allows, and deliberately.** `material` is a
 * field on every entity, and a 3DM import sets it on curves and points because
 * the 3DM format allows that. But a material says what a SURFACE is made of, and
 * offering "Material: Brick" on a line invites a drafter to believe it did
 * something. So new assignments go to solids (meshes are solids here),
 * surfaces and regions; an object that ALREADY names one — an imported curve
 * — can still show it and have it cleared, so nothing a file carried becomes
 * unreachable.
 */
export const MATERIAL_CARRIERS: ReadonlySet<Entity["type"]> = new Set(["solid", "surface", "region"]);

export function canCarryMaterial(e: Entity): boolean {
  return MATERIAL_CARRIERS.has(e.type);
}

/**
 * What assigning `id` (or clearing, for `undefined`) does to `entities`.
 *
 * ⚠ **`skipped` is counted, not dropped silently**: the caller says how many
 * objects could not take a material. Clearing reaches every object that names
 * one, including an imported curve — the way back must not be narrower than
 * the way in. An object already in the asked-for state is left out of
 * `before`/`after`, so a no-op is not an undo step.
 */
export function assignMaterial(
  entities: readonly Entity[],
  id: string | undefined,
): { before: Entity[]; after: Entity[]; skipped: number; unchanged: number } {
  const before: Entity[] = [];
  const after: Entity[] = [];
  let skipped = 0;
  let unchanged = 0;
  for (const e of entities) {
    if (id !== undefined && !canCarryMaterial(e)) {
      skipped++;
      continue;
    }
    if (e.material === id) {
      unchanged++;
      continue;
    }
    before.push(e);
    if (id === undefined) {
      const { material: _gone, ...rest } = e;
      after.push(rest as Entity);
    } else {
      after.push({ ...e, material: id } as Entity);
    }
  }
  return { before, after, skipped, unchanged };
}

/* ── Colours: a flat CHIP, never a render ─────────────────────────────── */

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * `#rrggbb` for a material colour — the swatch and the colour field's value.
 *
 * ⚠ Rounded to 8 bits for DISPLAY only; nothing is written back unless the
 * drafter picks a colour. A 3DM legacy colour is 8-bit already, so for those
 * this is exact both ways (`docs/internal/MATERIALS_SCOPE.md` §7.2, item 7).
 */
export function materialColorHex(c: MaterialColor): string {
  return `#${[c.r, c.g, c.b].map((v) => byte(v).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A picked `#rrggbb` as a material colour, KEEPING the old alpha — the picker
 * has no alpha, and a colour edit must not quietly make a colour opaque.
 * Null for anything that is not six hex digits.
 */
export function hexToMaterialColor(hex: string, keep: MaterialColor): MaterialColor | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  return {
    r: parseInt(m[1]!, 16) / 255,
    g: parseInt(m[2]!, 16) / 255,
    b: parseInt(m[3]!, 16) / 255,
    a: keep.a,
  };
}

/* ── The channels the panel edits ─────────────────────────────────────── */

/**
 * Why a typed number cannot go in a channel, or null. Shared by every numeric
 * row so each range is stated once, beside its field.
 */
export type RangeRule = "unit" | "shine" | "positive" | "nonNegative" | "finite";

export function rangeRefusal(rule: RangeRule, v: number): string | null {
  if (!Number.isFinite(v)) return t("material.validate.number");
  switch (rule) {
    case "unit":
      return v < 0 || v > 1 ? t("material.validate.unit") : null;
    case "shine":
      // openNURBS's own `MaxShine` scale — see `Material.shine`.
      return v < 0 || v > 255 ? t("material.validate.shine") : null;
    case "positive":
      return v <= 0 ? t("material.validate.positive") : null;
    case "nonNegative":
      return v < 0 ? t("material.validate.nonNegative") : null;
    case "finite":
      return null;
  }
}

type ScalarKey =
  | "shine"
  | "transparency"
  | "reflectivity"
  | "indexOfRefraction"
  | "fresnelIndexOfRefraction"
  | "reflectionGlossiness"
  | "refractionGlossiness";
type ColorKey = "diffuse" | "ambient" | "specular" | "emission" | "reflection" | "transparent";
type SwitchKey = "fresnelReflections" | "disableLighting";
type PbrScalarKey = {
  [K in keyof MaterialPbr]: MaterialPbr[K] extends number ? K : never;
}[keyof MaterialPbr];
type PbrColorKey = "baseColor" | "subsurfaceScatteringColor" | "emission";

/**
 * The legacy channels, in the order the panel shows them — every `Material`
 * field a drafter can set that is not identity, provenance or a texture.
 *
 * ⚠⚠ **Keys, not text** — this table is built at MODULE LOAD, and a `t()` here
 * would freeze the labels in the boot language (`LayersPanel`'s `STATES` note).
 * ⚠ `satisfies` over the model's own keys, so a channel renamed in `material.ts`
 * is a compile error here rather than a row that silently edits nothing.
 */
export const COLOR_CHANNELS = [
  { key: "diffuse", labelKey: "material.field.diffuse" },
  { key: "ambient", labelKey: "material.field.ambient" },
  { key: "specular", labelKey: "material.field.specular" },
  { key: "emission", labelKey: "material.field.emission" },
  { key: "reflection", labelKey: "material.field.reflection" },
  { key: "transparent", labelKey: "material.field.transparent" },
] as const satisfies readonly { key: ColorKey; labelKey: StringKey }[];

export const SCALAR_CHANNELS = [
  { key: "shine", labelKey: "material.field.shine", rule: "shine" },
  { key: "transparency", labelKey: "material.field.transparency", rule: "unit" },
  { key: "reflectivity", labelKey: "material.field.reflectivity", rule: "unit" },
  { key: "indexOfRefraction", labelKey: "material.field.ior", rule: "positive" },
  { key: "fresnelIndexOfRefraction", labelKey: "material.field.fresnelIor", rule: "positive" },
  { key: "reflectionGlossiness", labelKey: "material.field.reflectionGloss", rule: "unit" },
  { key: "refractionGlossiness", labelKey: "material.field.refractionGloss", rule: "unit" },
] as const satisfies readonly { key: ScalarKey; labelKey: StringKey; rule: RangeRule }[];

export const SWITCH_CHANNELS = [
  { key: "fresnelReflections", labelKey: "material.field.fresnel" },
  { key: "disableLighting", labelKey: "material.field.disableLighting" },
] as const satisfies readonly { key: SwitchKey; labelKey: StringKey }[];

/**
 * The physically-based half — shown only for a material that HAS one (`pbr`
 * present; see `MaterialPbr` for why absence is the only safe question).
 *
 * ⚠ The panel does not turn a legacy material into a PBR one or back: that is a
 * change of KIND, which `writeThreeDmMaterial` performs with
 * `toPhysicallyBased()`, and a toggle for it would be a one-click way to invent
 * eighteen values nobody chose.
 */
export const PBR_COLOR_CHANNELS = [
  { key: "baseColor", labelKey: "material.pbr.baseColor" },
  { key: "subsurfaceScatteringColor", labelKey: "material.pbr.subsurfaceColor" },
  { key: "emission", labelKey: "material.pbr.emission" },
] as const satisfies readonly { key: PbrColorKey; labelKey: StringKey }[];

export const PBR_SCALAR_CHANNELS = [
  { key: "metallic", labelKey: "material.pbr.metallic", rule: "unit" },
  { key: "roughness", labelKey: "material.pbr.roughness", rule: "unit" },
  { key: "specular", labelKey: "material.pbr.specular", rule: "unit" },
  { key: "specularTint", labelKey: "material.pbr.specularTint", rule: "unit" },
  { key: "subsurface", labelKey: "material.pbr.subsurface", rule: "unit" },
  { key: "subsurfaceScatteringRadius", labelKey: "material.pbr.subsurfaceRadius", rule: "nonNegative" },
  { key: "anisotropic", labelKey: "material.pbr.anisotropic", rule: "unit" },
  { key: "anisotropicRotation", labelKey: "material.pbr.anisotropicRotation", rule: "finite" },
  { key: "sheen", labelKey: "material.pbr.sheen", rule: "unit" },
  { key: "sheenTint", labelKey: "material.pbr.sheenTint", rule: "unit" },
  { key: "clearcoat", labelKey: "material.pbr.clearcoat", rule: "unit" },
  { key: "clearcoatRoughness", labelKey: "material.pbr.clearcoatRoughness", rule: "unit" },
  { key: "opacity", labelKey: "material.pbr.opacity", rule: "unit" },
  { key: "opacityIor", labelKey: "material.pbr.opacityIor", rule: "positive" },
  { key: "opacityRoughness", labelKey: "material.pbr.opacityRoughness", rule: "unit" },
] as const satisfies readonly { key: PbrScalarKey; labelKey: StringKey; rule: RangeRule }[];

/** A PBR patch as a whole-`pbr` patch — the unit `UpdateMaterialCommand` snapshots. */
export function pbrPatch(m: Material, change: Partial<MaterialPbr>): Partial<Material> | null {
  if (!m.pbr) return null;
  return { pbr: { ...structuredClone(m.pbr), ...change } };
}

/**
 * The label for where a material came from, as a catalogue KEY.
 *
 * ⚠ Written out per tag rather than `material.source.${s}`: a templated key has
 * no literal in source, and `i18n.test.ts`'s orphan sweep would stop seeing all
 * six (`drawOrderMessage`'s rule).
 */
export function materialSourceKey(s: MaterialSource | undefined): StringKey {
  switch (s) {
    case "draft":
      return "material.source.draft";
    case "3dm":
      return "material.source.3dm";
    case "dxf":
      return "material.source.dxf";
    case "dwg":
      return "material.source.dwg";
    case "step":
      return "material.source.step";
    case "gltf":
      return "material.source.gltf";
    case "usd":
      return "material.source.usd";
    case "fbx":
      return "material.source.fbx";
    case "mtlx":
      return "material.source.mtlx";
    case undefined:
      return "material.source.unknown";
  }
}

export const ATTACHABLE_TEXTURE_SLOTS: readonly TextureSlot[] = [
  "diffuse",
  "bump",
  "pbrRoughness",
  "pbrMetallic",
  "transparency",
  "pbrEmission",
  "pbrAmbientOcclusion",
] as const;

const cloneTexture = (tx: MaterialTexture): MaterialTexture => ({
  ...tx,
  repeat: { ...tx.repeat },
  offset: { ...tx.offset },
});

/** Return an atomic patch attaching or replacing a texture slot on `m`. */
export function attachTexturePatch(m: Material, tex: MaterialTexture): Partial<Material> {
  return attachTexturesPatch(m, [tex]);
}

/** Return an atomic patch attaching multiple texture slots on `m`. */
export function attachTexturesPatch(
  m: Material,
  list: readonly MaterialTexture[],
): Partial<Material> {
  const next = m.textures.map(cloneTexture);
  for (const tex of list) {
    const copy = cloneTexture(tex);
    const idx = next.findIndex((tx) => tx.slot === copy.slot);
    if (idx >= 0) next[idx] = copy;
    else next.push(copy);
  }
  return { textures: next };
}

/** Update properties on a texture at `index`, returning `null` if out of range. */
export function updateTexturePatch(
  m: Material,
  index: number,
  patch: Partial<MaterialTexture>,
): Partial<Material> | null {
  if (index < 0 || index >= m.textures.length) return null;
  const next = m.textures.map(cloneTexture);
  const cur = next[index]!;
  next[index] = {
    ...cur,
    ...patch,
    repeat: patch.repeat ? { ...patch.repeat } : { ...cur.repeat },
    offset: patch.offset ? { ...patch.offset } : { ...cur.offset },
  };
  return { textures: next };
}

/** Remove the texture entry at `index`, returning `null` if out of range. */
export function removeTexturePatch(m: Material, index: number): Partial<Material> | null {
  if (index < 0 || index >= m.textures.length) return null;
  const next = m.textures.map(cloneTexture);
  next.splice(index, 1);
  return { textures: next };
}
