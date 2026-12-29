import type { Material, MaterialTexture } from "../engine/scene/material";
import {
  ACAD_BY_BLOCK,
  ACAD_BY_LAYER,
  ACAD_GLOBAL,
  IDENTITY16,
  acadFromMaterial,
  acadMaterialDefaults,
  materialFromAcad,
  type AcadMapChannel,
  type AcadMaterial,
  type MaterialLoss,
} from "./acadMaterial";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgFormatOf } from "./convert/dwg";
import type { DwgClassRecord } from "./convert/dwgClassesWriter";
import { readDwgMaterial, writeDwgMaterialFields } from "./dwgMaterial";
import { writeDwgMaterial, type DwgWriteXRecordShort } from "./dwgObjectWriters";

/**
 * ⛔⛔ DWG MATERIALS, WRITTEN — work card MAT-6, `docs/internal/MATERIALS_SCOPE.md` §8.
 *
 * `dwgMaterial.ts` measured the MATERIAL body and proved its field writer
 * against real files' bytes. This is the rest of what a drawing needs around it,
 * and the gate that decides which of the drafter's materials can go out at all.
 *
 * ## ⛔⛔ A MATERIAL IS WRITTEN WHOLE OR NOT AT ALL
 *
 * A material reaches the writer only as a {@link WholeDwgMaterial}, and the one
 * function that makes one — {@link wholeDwgMaterial} — makes one only when:
 *
 * 1. the conversion to the DWG material model loses nothing (`acadFromMaterial`);
 * 2. the measured body can hold every field (`writeDwgMaterialFields` reports
 *    nothing — no colour override, no image file, no description, no
 *    reflectivity, no projection or tiling but the defaults); and
 * 3. **the object, encoded and read back through Draft's own DWG reader, is the
 *    drafter's material again** — field by field, through `readDwgMaterial` and
 *    `materialFromAcad`, the same path an import takes.
 *
 * Otherwise nothing of it is written, and the export REPORTS it with what
 * stopped it. ⚠ The third check is not redundant with the first two: the
 * shared converter writes a channel that takes the object's colour WITHOUT the
 * material's own colour, so a material whose colour differs from the reader's
 * default would otherwise go out and come back a different colour, with every
 * per-field check passing. The body it makes is frozen, so it cannot be edited
 * into a half material after it is judged.
 *
 * ## ⚠⚠ WHAT THE BYTES SAY IS WRITTEN AROUND A MATERIAL
 *
 * Measured 2026-10-02 over every MATERIAL in the seven R2007+ fixtures — 21
 * objects, three of the reference application's own drawings and four of its
 * re-saves of Draft's:
 *
 * | | in all seven |
 * |---|---|
 * | the class row | `ObjectDBX Classes` / `AcDbMaterial` / `MATERIAL`, proxy flags 1153, item class `0x1F3`, version 23, maintenance 14, and an object count equal to the MATERIALs written |
 * | `ACAD_MATERIAL` | named in the root dictionary by a soft-owner (2) entry; owned by the root by a soft pointer (4), with the root as its one reactor; cloning 1, hard-owner 0; entries in name order, soft owner (2) |
 * | each MATERIAL | owned by the dictionary (the shortest spelling, ties relative), the dictionary its one reactor (4, absolute) |
 * | `ByLayer`, `ByBlock`, `Global` | always all three — and the header's `CMATERIAL` names `ByLayer`, its `DICT_MATERIALS` the dictionary, both code 5 |
 * | every LAYER | its material handle names `Global`, code 5 — Draft writes the layer's own (`Layer.material`) when that material is written whole, else `Global` and the loss counted (`layerMaterial`) |
 * | a map with a mapper matrix | one `*TILE` XRECORD for it in the material's extension dictionary — **21 of 21 materials, the set of channels exactly the set of scaled maps**: none on the reference drawings' own `ByLayer`/`ByBlock` (identity maps), four on its `Global` (four scaled), six on every re-saved material (six scaled) |
 * | a `*TILE` XRECORD | two shorts, 270 = 1 and 271 = 1, cloning 1 — all 84 (4 in each of the reference application's own three, 18 in each re-save) |
 * | the extension dictionary | no reactors, cloning 1, hard-owner 1, owned by its material (shortest, ties relative), entries in name order |
 *
 * ⚠ **What is NOT written, and why:**
 * - the ACAD xdata on the reference drawings' own `Global`
 *   (`-1, 3, 0, "", 0, 0`): its meaning is not pinned, and the re-saves write
 *   `Global` without it;
 * - the `FBXASSET` record two re-saves hang on `Global`: an asset link, absent
 *   from the other two re-saves;
 * - per-entity material handles (MAT-7): see `exportDwg`'s `entityMaterial`.
 *
 * ⚠ **The TILE values are witnessed only for the default tiling** — every
 * mapper measured tiles. A mapper that crops or clamps is refused by
 * `writeDwgMaterialFields` (`textureMapping`) before a TILE record is asked for.
 */

declare const WHOLE: unique symbol;

/**
 * A DWG material that the DWG writer can put in a file ENTIRE — made only
 * by {@link wholeDwgMaterial} and {@link dwgReservedMaterial}, and frozen.
 *
 * ⛔ `writeDwgMaterial` takes nothing else, so "write the fields this layout
 * holds and drop the rest" is not a program anybody can write by accident.
 */
export type WholeDwgMaterial = AcadMaterial & { readonly [WHOLE]: true };

/**
 * The class row for `MATERIAL`, as all seven R2007+ fixtures hold it —
 * everything but its number (this writer's first class, 500) and its object
 * count (the MATERIALs written).
 */
export const DWG_MATERIAL_CLASS: Omit<DwgClassRecord, "number" | "numObjects"> = {
  appName: "ObjectDBX Classes",
  cppClassName: "AcDbMaterial",
  dxfName: "MATERIAL",
  proxyFlags: 1153,
  wasAZombie: false,
  itemClassId: 0x1f3,
  dwgVersion: 23,
  maintenanceVersion: 14,
  unknown1: 0,
  unknown2: 0,
};

/**
 * The order the `*TILE` records are ALLOCATED in — the re-saves', the one
 * order measured with all six. ⚠ Not the dictionary's order, which is by name.
 * The reference drawings' own `Global` allocates its four in another order
 * (diffuse, bump, opacity, reflection), so this is a choice between two
 * witnessed orders; nothing reads handle order.
 */
export const DWG_TILE_ORDER: readonly AcadMapChannel[] = [
  "diffuse",
  "bump",
  "specular",
  "reflection",
  "opacity",
  "refraction",
];

/** Each channel's record name in the extension dictionary. */
export const DWG_TILE_NAME: Readonly<Record<AcadMapChannel, string>> = {
  diffuse: "DIFFUSETILE",
  specular: "SPECULARTILE",
  reflection: "REFLECTIONTILE",
  opacity: "OPACITYTILE",
  bump: "BUMPTILE",
  refraction: "REFRACTIONTILE",
};

/** A `*TILE` record's two items, in all 84 measured. */
export const DWG_TILE_ITEMS: readonly DwgWriteXRecordShort[] = [
  { code: 270, value: 1 },
  { code: 271, value: 1 },
];

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

const mint = (a: AcadMaterial): WholeDwgMaterial => deepFreeze(structuredClone(a)) as WholeDwgMaterial;

/** The channels whose map carries a mapper matrix — each gets a `*TILE` record. */
export function dwgMaterialTiles(m: WholeDwgMaterial): AcadMapChannel[] {
  return DWG_TILE_ORDER.filter((c) => {
    const matrix = m.maps[c]?.matrix;
    return !!matrix && !matrix.every((v, i) => v === IDENTITY16[i]);
  });
}

/** One of the three materials every drawing has, at the format's defaults. */
export function dwgReservedMaterial(
  name: typeof ACAD_BY_LAYER | typeof ACAD_BY_BLOCK | typeof ACAD_GLOBAL,
): WholeDwgMaterial {
  return mint(acadMaterialDefaults(name));
}

/** A DWG map's texture at its defaults states nothing — the reader makes none of it. */
const statesNothing = (t: MaterialTexture): boolean =>
  !t.path &&
  t.enabled &&
  t.repeat.u === 1 &&
  t.repeat.v === 1 &&
  t.offset.u === 0 &&
  t.offset.v === 0 &&
  t.rotation === 0 &&
  (t.blend ?? 1) === 1 &&
  (!t.mapper ||
    (t.mapper.projection === "planar" &&
      t.mapper.tiling === "tile" &&
      t.mapper.autoTransform === 1 &&
      t.mapper.matrix.every((v, i) => v === IDENTITY16[i])));

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * How each of `Material`'s fields is held to the read-back, and the loss that
 * names a difference.
 *
 * ⛔ Keyed by EVERY field, so a field `Material` gains later is a compile error
 * here until somebody says how the DWG door carries it.
 *
 * - `identity` — not material data: the id and source are each door's own, the
 *   name is the dictionary's (made unique, and reported, by the plan).
 * - `converted` — `shine` and `transparency` reach the DWG as gloss and opacity,
 *   which read back exactly; the step from them back to Draft's scale is
 *   `materialFromAcad`'s, with its own measured bounds.
 */
const READ_BACK: { readonly [K in keyof Required<Material>]: MaterialLoss | "identity" | "converted" } = {
  id: "identity",
  name: "identity",
  source: "identity",
  shine: "converted",
  transparency: "converted",
  diffuse: "colors",
  ambient: "colors",
  specular: "colors",
  channels: "colors",
  emission: "emission",
  reflection: "reflectionColor",
  transparent: "transparentColor",
  reflectivity: "reflectivity",
  indexOfRefraction: "unreadSettings",
  fresnelIndexOfRefraction: "fresnel",
  fresnelReflections: "fresnel",
  reflectionGlossiness: "glossiness",
  refractionGlossiness: "glossiness",
  disableLighting: "disableLighting",
  pbr: "pbr",
  description: "description",
  channelFlags: "channelsOff",
  textures: "textureMapping",
  shaderGraph: "pbr",
};

/** What `m` would lose between the writer and Draft's own DWG reader. */
function readBackLosses(m: Material, back: Material, losses: Set<MaterialLoss>): void {
  for (const key of Object.keys(READ_BACK) as (keyof Material)[]) {
    const how = READ_BACK[key];
    if (how === "identity" || how === "converted") continue;
    if (key === "textures") {
      const mine = m.textures.filter((t) => !statesNothing(t));
      const slots = mine.map((t) => t.slot);
      // ⚠ Two textures in one channel: the second replaces the first, and that is the loss.
      if (new Set(slots).size !== slots.length) {
        losses.add("textureSlot");
        continue;
      }
      const norm = (t: MaterialTexture) => ({ ...t, blend: t.blend ?? 1 });
      const bySlot = (list: readonly MaterialTexture[]) =>
        [...list].sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0)).map(norm);
      if (!same(bySlot(mine), bySlot(back.textures))) losses.add("textureMapping");
      continue;
    }
    const a =
      key === "description" ? (m.description ?? "")
      : key === "channelFlags" ? (m.channelFlags ?? 63)
      : m[key];
    const b =
      key === "description" ? (back.description ?? "")
      : key === "channelFlags" ? (back.channelFlags ?? 63)
      : back[key];
    if (!same(a, b)) losses.add(how);
  }
}

/** The verdict on one material: whole, or the reasons it is not. */
export type DwgMaterialVerdict =
  | { whole: WholeDwgMaterial; losses: ReadonlySet<MaterialLoss> & { size: 0 } }
  | { whole: null; losses: ReadonlySet<MaterialLoss> };

/**
 * `m` as a DWG material named `name` — whole, or not at all. See the module
 * header for the three checks.
 */
export function wholeDwgMaterial(m: Material, name: string): DwgMaterialVerdict {
  const losses = new Set<MaterialLoss>();
  const acad = acadFromMaterial(m, name, losses);
  // The body's own refusals: what the measured layout has no place for.
  writeDwgMaterialFields(new DwgBitWriter(), acad, losses);
  if (losses.size) return { whole: null, losses };
  const candidate = mint(acad);
  // ⛔ Through the real object writer and the real reader — not a model of them.
  const bytes = writeDwgMaterial(
    {
      head: { handle: 1, eed: [], reactors: 0, xdicMissing: true, r2013Bit: false },
      owner: { code: 4, value: 2 },
      reactorRefs: [],
      xdic: null,
      type: 500,
      material: candidate,
    },
    true,
  );
  const read = readDwgMaterial(bytes, dwgFormatOf("AC1032"), true);
  if (!read || !read.complete || read.losses.size || read.material.name !== name) {
    losses.add("unreadSettings");
    return { whole: null, losses };
  }
  readBackLosses(m, materialFromAcad(read.material, new Set(), "dwg"), losses);
  if (losses.size) return { whole: null, losses };
  return { whole: candidate, losses: losses as ReadonlySet<MaterialLoss> & { size: 0 } };
}

/** One MATERIAL the export writes. */
export interface DwgMaterialEntry {
  /** The dictionary key — unique, case-insensitively. */
  name: string;
  body: WholeDwgMaterial;
  /** The channels that get a `*TILE` record, in allocation order. */
  tiles: readonly AcadMapChannel[];
}

/** What `exportDwg` writes of a drawing's material table, and what it does not. */
export interface DwgMaterialPlan {
  /**
   * In HANDLE order — `ByLayer`, `ByBlock`, `Global`, then the table's in its
   * order: the real files' allocation of the three (both shapes, all seven
   * files).
   */
  entries: readonly DwgMaterialEntry[];
  /** The entry the header's `CMATERIAL` names. */
  byLayer: DwgMaterialEntry;
  /** The entry a LAYER names when it has no material of its own written. */
  global: DwgMaterialEntry;
  /**
   * Each WRITTEN material's entry, by the drafter's material id — what a
   * LAYER naming one points at (`Layer.material`). ⚠ A refused material has
   * no entry, so a layer naming it falls back to `global`, and is reported.
   */
  byMaterialId: ReadonlyMap<string, DwgMaterialEntry>;
  /** The table's materials that could not be written whole, and are not written. */
  refused: number;
  /** Why — the union over the refused. */
  losses: ReadonlySet<MaterialLoss>;
  /** Names a written material was given because another already held its own. */
  renamed: readonly string[];
}

/**
 * The drawing's material table as DWG MATERIALs — or `null` for an empty
 * table, which writes nothing at all: no dictionary, no class, the file it
 * always was.
 *
 * ⚠⚠ **`ByLayer` and `ByBlock` are ALWAYS written, and `Global` when no written
 * material holds the name** — `planMaterials` in the DXF writer, for the same
 * reason: every real drawing has all three, and a LAYER names `Global`.
 * ⚠ Names are unique case-insensitively — the dictionary is — and a written
 * material that had to be renamed is REPORTED. A refused one takes no name.
 */
export function planDwgMaterials(materials: readonly Material[]): DwgMaterialPlan | null {
  if (materials.length === 0) return null;
  const taken = new Set([ACAD_BY_LAYER.toLowerCase(), ACAD_BY_BLOCK.toLowerCase()]);
  const written: DwgMaterialEntry[] = [];
  const byMaterialId = new Map<string, DwgMaterialEntry>();
  const losses = new Set<MaterialLoss>();
  const renamed: string[] = [];
  let refused = 0;
  for (const m of materials) {
    const verdict = wholeDwgMaterial(m, m.name);
    if (!verdict.whole) {
      refused++;
      for (const l of verdict.losses) losses.add(l);
      continue;
    }
    const base = m.name.trim() || "Material";
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    if (name !== m.name) renamed.push(name);
    // ⚠ Judged again under its final name: the name is the one field the
    // dictionary sets, and the verdict's read-back compares it.
    const final = wholeDwgMaterial(m, name);
    if (!final.whole) throw new Error(`material ${name} was whole under its own name and not under its written one`);
    const entry = { name, body: final.whole, tiles: dwgMaterialTiles(final.whole) };
    written.push(entry);
    byMaterialId.set(m.id, entry);
  }
  const byLayer = { name: ACAD_BY_LAYER, body: dwgReservedMaterial(ACAD_BY_LAYER), tiles: [] };
  const byBlock = { name: ACAD_BY_BLOCK, body: dwgReservedMaterial(ACAD_BY_BLOCK), tiles: [] };
  let global = written.find((e) => e.name.toLowerCase() === ACAD_GLOBAL.toLowerCase());
  const rest = written.filter((e) => e !== global);
  if (!global) global = { name: ACAD_GLOBAL, body: dwgReservedMaterial(ACAD_GLOBAL), tiles: [] };
  return {
    entries: [byLayer, byBlock, global, ...rest],
    byLayer,
    global,
    byMaterialId,
    refused,
    losses,
    renamed,
  };
}

/**
 * A dictionary's entries in NAME order — how all 21 measured `ACAD_MATERIAL`
 * entries and every extension dictionary's `*TILE` entries are stored.
 *
 * ⚠ Case-insensitive, as the dictionary is; ties by code unit. The measured
 * names cannot tell the two apart (none differ only by case), so the
 * tie-break is a choice.
 */
export function dwgDictionaryOrder<T extends { name: string }>(entries: readonly T[]): T[] {
  const key = (s: string) => s.toLowerCase();
  return [...entries].sort((a, b) =>
    key(a.name) < key(b.name) ? -1
    : key(a.name) > key(b.name) ? 1
    : a.name < b.name ? -1
    : a.name > b.name ? 1
    : 0,
  );
}
