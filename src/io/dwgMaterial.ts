import { DwgBits } from "./convert/dwgBits";
import type { DwgBitWriter } from "./convert/dwgBitWriter";
import { dwgFormat, readDwgObjectHead, readDwgStringStreamSpan, type DwgFormatArg } from "./convert/dwg";
import {
  ACAD_DEFAULTS,
  IDENTITY16,
  acadMapDefaults,
  acadMaterialDefaults,
  type AcadMap,
  type AcadMapChannel,
  type AcadMaterial,
  type MaterialLoss,
} from "./acadMaterial";

/**
 * DWG's `MATERIAL` — a class object (`AcDbMaterial`, 505 in the real drawings)
 * that the published format description LISTS and does not DESCRIBE.
 *
 * ## ⛔⛔ THE LAYOUT IS MEASURED, AND ONLY AS FAR AS THE BYTES REACH
 *
 * The format description names `MATERIAL` among the class objects (§20.3's
 * list) and gives it no prescription; it documents only the entity's side —
 * §20.4.1's material flags and §20.4.2's `MATERIAL` handle. **So this layout is
 * read off the real files' own bytes** — the three materials every drawing
 * holds, in `fixtures/dwg/library-sketch-solids-AC1032.dwg` and two more
 * real AC1032 drawings, all bit-identical but for the name — and each
 * field is named by the DXF twin's value where one PINS it:
 *
 * | bits | as measured | pinned by |
 * |---|---|---|
 * | `RC`, `BD` | ambient: method 0, factor 1 | DXF 70/40 absent = 0 / 1 |
 * | `RC`, `BD` | diffuse: method 0, factor 1 | DXF 71/41 |
 * | map | diffuse | `Global`'s 16 `BD`s = its DXF 43s, value for value |
 * | `RC`, `BD` | specular: method 0, factor 1 | DXF 76/45 |
 * | map | specular | identity = its absent 47s |
 * | `BD` | 0.5 — the GLOSS, after the specular map (DXF puts 44 before it) | DXF 44's default |
 * | map | reflection | `Global`'s = its DXF 49s |
 * | `BD` | 1 — opacity | DXF 140's default |
 * | map | opacity | `Global`'s = its DXF 142s |
 * | map | bump | `Global`'s = its DXF 144s |
 * | `BD` | 1 — refraction index | DXF 145's default |
 * | map | refraction | identity = its absent 147s |
 * | 4 × `BD` | 0, 0, 0, 0 | — **not pinned** |
 * | `BL` | 63 — channel flags | DXF 94 = 63 |
 * | `BD` | 0 | — **not pinned** |
 *
 * and a MAP is `BD` 1 (read as the blend factor, the first field of every DXF
 * map), three `RC`s reading **2, 1, 1**, the sixteen `BD`s of the mapper matrix
 * (row-major, as DXF), and one more `RC` reading **1** — **0** after the
 * refraction map. The string stream holds **seven** `TU`s: the name, then six
 * that are empty in every material measured — in the reference application's own
 * drawings (item 5).
 *
 * ## ⚠⚠ WHAT IS NOT KNOWN, AND WHAT THE READER DOES ABOUT IT
 *
 * 1. **A colour channel with method ≠ 0** — an override. No material measured
 *    has one, so how its colour VALUE is spelled, and how wide it is, is unknown;
 *    everything after it cannot be located. The reader stops there, keeps the
 *    NAME (the string stream is found from the object's end, not by walking)
 *    and REPORTS the rest (`unreadSettings`).
 * 2. **The map's four `RC`s.** DXF has four small integers per map — source,
 *    projection, tiling, transform — and the defaults all read 1 in ezdxf's
 *    model; the DWG reads 2, 1, 1 and 1-or-0. **Which is which is not pinned**,
 *    so only the witnessed tuples are understood — as "the defaults", which is
 *    what the DXF twin says by omitting all four. Any other tuple is REPORTED.
 * 3. **The empty strings.** Six after the name against DXF's description and six
 *    map files (seven): which these are is not pinned. A non-empty one is
 *    REPORTED rather than filed under a guessed field. ⚠ The COUNT is not fixed
 *    either (item 5), so the reader takes the strings up to the stream's END.
 * 4. **The five unpinned `BD`s.** Zero in every material measured; a non-zero
 *    one is REPORTED.
 * 5. ⛔ **A SECOND SHAPE, measured 2026-10-02 — the reference re-saves.** The
 *    four `refapp-resaved-*-AC1032.dwg` fixtures (Draft's own DWGs, re-saved
 *    by the reference application) hold channel flags **127**, a 1/48 mapper on
 *    all six maps of all three materials, every map's last `RC` **0**, and
 *    **two** strings — the name and one empty. ⚠ It is the SAME LAYOUT, not a
 *    longer one: in all 21 MATERIALs of the seven R2007+ fixtures, both shapes,
 *    the body above ends on exactly the string stream's first bit and the
 *    strings fill it to exactly its last. The first reader assumed SEVEN
 *    strings, read the next bits as text, and reported `unreadSettings` on
 *    every import of every re-saved drawing — a line on Draft's own round trip
 *    through the reference application.
 *
 * ⚠ So the WRITER can write exactly what the reader understands — the
 * witnessed shape, with the pinned fields' values — and REPORTS the rest
 * (`writeDwgMaterialFields`). Its oracle is the real files' bytes: the three real
 * materials re-encode bit for bit (`dwgMaterials.test.ts`).
 */

/** The witnessed map tuple — the three `RC`s before the matrix and the one after. */
const MAP_TUPLE: Readonly<Record<AcadMapChannel, readonly [number, number, number, number]>> = {
  diffuse: [2, 1, 1, 1],
  specular: [2, 1, 1, 1],
  reflection: [2, 1, 1, 1],
  opacity: [2, 1, 1, 1],
  bump: [2, 1, 1, 1],
  refraction: [2, 1, 1, 0],
};

/**
 * How many `TU`s the WRITER puts in the string stream — the reference shape, the
 * name and six empty (item 5: its re-saves hold two, and the reader takes either).
 */
export const DWG_MATERIAL_STRINGS = 7;

/** A sanity bound on the strings one MATERIAL can hold, so a damaged stream cannot spin. */
const MAX_MATERIAL_STRINGS = 64;

export interface DwgMaterialRead {
  material: AcadMaterial;
  losses: Set<MaterialLoss>;
  /** False when the body stopped at a field whose layout is not measured. */
  complete: boolean;
}

/**
 * One `MATERIAL`, from its object bytes — `null` when the frame does not parse,
 * or when the file is older than R2007. See the module header for what is and
 * is not read.
 *
 * ⚠⚠ **The frame is `readDwgObjectHead`'s, not this reader's own.** It was
 * written against the one-boolean API (`r2010Plus`), which read a pre-R2010
 * object with no `RL` after the type — wrong for an R2007 file, whose preamble
 * is pre-R2010 and whose fields are R2007+ (`DwgObjectFormat`). The shared head
 * reads all three; a private copy is how one door ends up reading 2007 files
 * and its twin does not.
 *
 * ⛔ **Pre-R2007 returns `null`, on purpose — and NOT because such files hold
 * none.** The reference application writes its three defaults into a 2000 or
 * 2004 save too
 * (`library-final-model-AC1015.dwg` and `-AC1018.dwg`, handles 96–98, the
 * same as the 2018 save), with the strings inline and a layout that is not this
 * one: the name, then neither six empty strings nor the R2007 body, measured
 * 2026-10-02. Unmeasured, so refused; the caller leaves it in `unmapped`.
 */
export function readDwgMaterial(data: Uint8Array, fmt: DwgFormatArg, r2013Plus: boolean): DwgMaterialRead | null {
  const v = dwgFormat(fmt);
  if (!v.r2007) return null;
  const bits = new DwgBits(data);
  if (!readDwgObjectHead(bits, fmt)) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  bits.b(); // xdic missing — R2004+, and this is R2007+
  if (r2013Plus) bits.b();

  // ⚠ A frame that parsed and has no string stream is not a material with an
  // empty name: the name is what everything downstream keys on.
  const span = readDwgStringStreamSpan(data, fmt);
  if (!span) return null;
  const strings = span.bits;
  const names: string[] = [];
  // ⚠ To the stream's END — seven in the reference drawings, two in the re-saves
  // (item 5). A fixed count read the next bits as text.
  while (strings.position < span.end && names.length < MAX_MATERIAL_STRINGS) names.push(strings.tu());
  if (!names[0]) return null;
  const a = acadMaterialDefaults(names[0]);
  const losses = new Set<MaterialLoss>();
  // ⚠ A string that ran past the stream's end read the size word as text, so
  // it is never empty and is reported here too — a separate position check
  // was written, and a mutant deleting it survived because this one subsumes it.
  if (names.slice(1).some((s) => s !== "")) losses.add("unreadSettings");

  const stop = (): DwgMaterialRead => {
    losses.add("unreadSettings");
    return { material: a, losses, complete: false };
  };
  const channel = (c: "ambient" | "diffuse" | "specular"): boolean => {
    a[c].method = bits.rc();
    a[c].factor = bits.bd();
    return a[c].method === 0;
  };
  const map = (m: AcadMapChannel): void => {
    const read: AcadMap = acadMapDefaults();
    read.blend = bits.bd();
    const tuple = [bits.rc(), bits.rc(), bits.rc()];
    const matrix: number[] = [];
    for (let k = 0; k < 16; k++) matrix.push(bits.bd());
    tuple.push(bits.rc());
    // ⚠ The last `RC` is 0 on every map of the re-saved shape (item 5) — also
    // witnessed, on default materials, so also "the defaults".
    const witnessed = tuple.every((v, i) => v === MAP_TUPLE[m][i] || (i === 3 && v === 0));
    if (!witnessed) losses.add("unreadSettings");
    if (!matrix.every((v, i) => v === IDENTITY16[i])) read.matrix = matrix;
    // ⚠ A map at every default states nothing, as the corpus's DXF of it says
    // nothing — `ByLayer`'s six are these.
    if (read.blend !== ACAD_DEFAULTS.blend || read.matrix) a.maps[m] = read;
  };

  if (!channel("ambient")) return stop();
  if (!channel("diffuse")) return stop();
  map("diffuse");
  if (!channel("specular")) return stop();
  map("specular");
  a.gloss = bits.bd();
  map("reflection");
  a.opacity = bits.bd();
  map("opacity");
  map("bump");
  a.refractionIndex = bits.bd();
  map("refraction");
  const unpinned = [bits.bd(), bits.bd(), bits.bd(), bits.bd()];
  a.channelFlags = bits.bl();
  unpinned.push(bits.bd());
  if (unpinned.some((v) => v !== 0)) losses.add("unreadSettings");
  return { material: a, losses, complete: true };
}

/**
 * The body's fields and its strings — in the witnessed shape, with what that
 * shape cannot hold REPORTED into `losses`.
 *
 * ⛔ **Two callers, and neither writes a material this reports a loss for.**
 * `writeDwgMaterial` (`dwgObjectWriters.ts`) writes the whole object around it
 * and THROWS on a loss; `wholeDwgMaterial` (`dwgExportMaterials.ts`) asks it
 * first, and a material it reports anything for is not written at all (MAT-6).
 * The body is proven against the real files': their three re-encode bit for bit
 * and end where theirs did (`dwgMaterials.test.ts`).
 *
 * ⚠ **A colour override is written as the object's colour (method 0)** and
 * reported (`colors`): its layout is not measured, and a guessed spelling is
 * a file another program may refuse. A texture's FILE, a mapper's projection,
 * tiling or transform, a description and a reflectivity are likewise reported,
 * each by name, because nothing measured says where they go. ⚠ So what this
 * WRITES for a material it reports on is a half material — which is why the
 * export never keeps those bits.
 */
export function writeDwgMaterialFields(w: DwgBitWriter, a: AcadMaterial, losses: Set<MaterialLoss>): string[] {
  const channel = (c: "ambient" | "diffuse" | "specular"): void => {
    if (a[c].method !== 0) losses.add("colors");
    w.rc(0);
    w.bd(a[c].factor);
  };
  const map = (m: AcadMapChannel): void => {
    const read = a.maps[m] ?? acadMapDefaults();
    if (read.file) losses.add("textureFiles");
    if (read.source !== ACAD_DEFAULTS.source) losses.add("proceduralMap");
    if (
      read.projection !== ACAD_DEFAULTS.projection ||
      read.tiling !== ACAD_DEFAULTS.tiling ||
      read.autoTransform !== ACAD_DEFAULTS.autoTransform
    ) {
      losses.add("textureMapping");
    }
    const [t0, t1, t2, t3] = MAP_TUPLE[m];
    w.bd(read.blend);
    w.rc(t0);
    w.rc(t1);
    w.rc(t2);
    for (const v of read.matrix ?? IDENTITY16) w.bd(v);
    w.rc(t3);
  };
  channel("ambient");
  channel("diffuse");
  map("diffuse");
  channel("specular");
  map("specular");
  w.bd(a.gloss);
  map("reflection");
  w.bd(a.opacity);
  map("opacity");
  map("bump");
  w.bd(a.refractionIndex);
  map("refraction");
  for (let k = 0; k < 4; k++) w.bd(0);
  w.bl(a.channelFlags);
  w.bd(0);
  if (a.description) losses.add("description");
  if (a.reflectivity !== null) losses.add("reflectivity");
  return [a.name, ...Array.from({ length: DWG_MATERIAL_STRINGS - 1 }, () => "")];
}
