import {
  ACAD_DEFAULTS,
  acadMapDefaults,
  acadMaterialDefaults,
  mapIsStated,
  type AcadMap,
  type AcadMapChannel,
  type AcadMaterial,
  type MaterialLoss,
} from "./acadMaterial";

/**
 * DXF's `MATERIAL` object as {@link AcadMaterial} — both directions.
 *
 * ## ⚠⚠ THE RECORD REUSES ITS GROUP CODES, SO IT IS READ BY POSITION
 *
 * The DXF reference gives `MATERIAL` one field list in which **the same code
 * means different things at different depths**: `270`/`271`/`272` are the bump
 * map's projection, tiling and transform AND, later, the luminance mode, the
 * normal-map method and the global-illumination mode; `42`/`72`/`3`/`73`/`74`/
 * `75`/`43` are the diffuse map AND the normal map; `273` is the refraction map's
 * source and the final-gather mode. A code → field map picks one meaning for
 * every occurrence.
 *
 * So the record is walked in order against {@link SLOTS}, the reference's own
 * order: each tag fills the first unfilled slot AT OR AFTER the last one filled
 * that has its code. A writer that omits defaults — the reference application
 * omits nearly everything — still lands every stated code where it belongs,
 * because the cursor only moves forward.
 *
 * ⚠ **ezdxf 1.4.4 reads this record with a code map** and gets
 * `specular_color_method` as `73` (the reference says `76`), so the guard asks
 * ezdxf only what it models correctly and reads the rest of the raw tags itself
 * — see `tools/ezdxfMaterialOracle.py`.
 */

type Field =
  | ["name"]
  | ["description"]
  | ["method" | "factor" | "value", "ambient" | "diffuse" | "specular"]
  | ["blend" | "source" | "file" | "projection" | "tiling" | "autoTransform" | "matrix", AcadMapChannel]
  | ["gloss"]
  | ["opacity"]
  | ["refractionIndex"]
  | ["reflectivity"]
  | ["channelFlags"]
  | ["normalMap"]
  | ["procedural"]
  | ["advanced"];

interface Slot {
  code: number;
  field: Field;
}

const colorSlots = (c: "ambient" | "diffuse" | "specular", method: number, factor: number, value: number): Slot[] => [
  { code: method, field: ["method", c] },
  { code: factor, field: ["factor", c] },
  { code: value, field: ["value", c] },
];

/** Blend, source, file, projection, tiling, transform, matrix — one map's codes, in order. */
const mapSlots = (m: AcadMapChannel, codes: readonly [number, number, number, number, number, number, number]): Slot[] => [
  { code: codes[0], field: ["blend", m] },
  { code: codes[1], field: ["source", m] },
  { code: codes[2], field: ["file", m] },
  { code: codes[3], field: ["projection", m] },
  { code: codes[4], field: ["tiling", m] },
  { code: codes[5], field: ["autoTransform", m] },
  { code: codes[6], field: ["matrix", m] },
];

/**
 * The DXF reference's field order for `AcDbMaterial`.
 *
 * ⚠ The tail after the refraction map is the reference application's rendering
 * settings — colour bleed, indirect bump, reflectance and transmittance scales,
 * two-sided, luminance, the normal map, global illumination and final gather,
 * procedural map tables, translucence, self-illumination, the illumination
 * model — read so the cursor keeps its place and REPORTED by name, not carried.
 * `468` reflectivity and `94` channel flags, the two Draft keeps, are there
 * too.
 */
const SLOTS: readonly Slot[] = [
  { code: 1, field: ["name"] },
  { code: 2, field: ["description"] },
  ...colorSlots("ambient", 70, 40, 90),
  ...colorSlots("diffuse", 71, 41, 91),
  ...mapSlots("diffuse", [42, 72, 3, 73, 74, 75, 43]),
  { code: 44, field: ["gloss"] },
  ...colorSlots("specular", 76, 45, 92),
  ...mapSlots("specular", [46, 77, 4, 78, 79, 170, 47]),
  ...mapSlots("reflection", [48, 171, 6, 172, 173, 174, 49]),
  { code: 140, field: ["opacity"] },
  ...mapSlots("opacity", [141, 175, 7, 176, 177, 178, 142]),
  ...mapSlots("bump", [143, 179, 8, 270, 271, 272, 144]),
  { code: 145, field: ["refractionIndex"] },
  ...mapSlots("refraction", [146, 273, 9, 274, 275, 276, 147]),
  ...[460, 461, 462, 463, 290, 464, 270].map((code): Slot => ({ code, field: ["advanced"] })),
  ...[271, 465, 42, 72, 3, 73, 74, 75, 43].map((code): Slot => ({ code, field: ["normalMap"] })),
  ...[293, 272, 273].map((code): Slot => ({ code, field: ["advanced"] })),
  ...[300, 291, 271, 469, 301, 292, 62, 420, 430, 270].map((code): Slot => ({ code, field: ["procedural"] })),
  ...[148, 90].map((code): Slot => ({ code, field: ["advanced"] })),
  { code: 468, field: ["reflectivity"] },
  { code: 93, field: ["advanced"] },
  { code: 94, field: ["channelFlags"] },
];

/** The codes that open or belong to a procedural map's value table, which repeats. */
const PROCEDURAL = new Set([300, 291, 469, 301, 292, 62, 420, 430]);

export interface DxfMaterialRead {
  material: AcadMaterial;
  /** What the record holds that Draft does not carry — `MaterialLoss` members. */
  losses: Set<MaterialLoss>;
  /** The `ACAD_XDICTIONARY` handle, when the record has one. */
  xdictionary: string | null;
}

/**
 * One `MATERIAL` record, from the pairs AFTER its `100 AcDbMaterial` marker.
 *
 * ⚠ A number that does not parse keeps the field's default — the record's
 * other fields are still the drafter's, and a material is not refused for one
 * bad value. The pair list is the importer's ordered `pairs`, never its
 * code → values map, for the reason the module header gives.
 */
export function readDxfMaterial(pairs: readonly { code: number; value: string }[]): DxfMaterialRead {
  const a = acadMaterialDefaults("");
  const losses = new Set<MaterialLoss>();
  let xdictionary: string | null = null;
  const matrices = new Map<AcadMapChannel, number[]>();
  const filled = new Set<number>();
  let cursor = 0;
  let inBody = false;
  let inXdict = false;

  const map = (m: AcadMapChannel): AcadMap => (a.maps[m] ??= acadMapDefaults());
  const num = (v: string, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  for (const { code, value } of pairs) {
    // The object's own header: its dictionary pointers come before the marker.
    if (!inBody) {
      if (code === 102) inXdict = value.trim() === "{ACAD_XDICTIONARY";
      else if (code === 360 && inXdict) xdictionary = value.trim().toUpperCase();
      if (code === 100 && value.trim() === "AcDbMaterial") inBody = true;
      continue;
    }
    if (code === 1001) break; // xdata: not the object's fields
    if (PROCEDURAL.has(code)) {
      losses.add("proceduralMap");
      continue;
    }
    /**
     * ⚠⚠ **ezdxf's spelling of the specular colour method: `73` straight after
     * the gloss.** ezdxf 1.4.4 declares the field as group 73 where the reference
     * says 76, and writes it on EVERY material it saves — measured in
     * `ezdxf-materials-R2010.dxf`. Read by position it would be the NORMAL MAP's
     * 73, far down the record, and the cursor jumping there lost every field
     * after it: Glass's opacity came back 1. Nothing legitimate is a 73 at that
     * position — the diffuse map's is before the gloss and the normal map's
     * follows its own 42/72/3 — so it is read as what ezdxf meant.
     */
    if (code === 73 && SLOTS[cursor]?.field[0] === "gloss" && filled.has(cursor)) {
      a.specular.method = num(value, ACAD_DEFAULTS.method);
      continue;
    }
    // A matrix keeps its slot until it has sixteen values.
    let at = -1;
    for (let i = cursor; i < SLOTS.length; i++) {
      const s = SLOTS[i]!;
      if (s.code !== code) continue;
      if (s.field[0] === "matrix") {
        const got = matrices.get(s.field[1] as AcadMapChannel);
        if (got && got.length >= 16) continue;
      } else if (filled.has(i)) {
        continue;
      }
      at = i;
      break;
    }
    if (at < 0) {
      // Out of the reference's order, or a code it does not list: not guessed at.
      losses.add("advanced");
      continue;
    }
    cursor = at;
    const field = SLOTS[at]!.field;
    if (field[0] !== "matrix") filled.add(at);
    switch (field[0]) {
      case "name":
        a.name = value;
        break;
      case "description":
        a.description = value;
        break;
      case "method":
        a[field[1]].method = num(value, ACAD_DEFAULTS.method);
        break;
      case "factor":
        a[field[1]].factor = num(value, ACAD_DEFAULTS.factor);
        break;
      case "value":
        a[field[1]].value = num(value, 0) | 0;
        break;
      case "blend":
        map(field[1]).blend = num(value, ACAD_DEFAULTS.blend);
        break;
      case "source":
        map(field[1]).source = num(value, ACAD_DEFAULTS.source);
        break;
      case "file":
        map(field[1]).file = value;
        break;
      case "projection":
        map(field[1]).projection = num(value, ACAD_DEFAULTS.projection);
        break;
      case "tiling":
        map(field[1]).tiling = num(value, ACAD_DEFAULTS.tiling);
        break;
      case "autoTransform":
        map(field[1]).autoTransform = num(value, ACAD_DEFAULTS.autoTransform);
        break;
      case "matrix": {
        const list = matrices.get(field[1]) ?? [];
        list.push(num(value, 0));
        matrices.set(field[1], list);
        map(field[1]);
        break;
      }
      case "gloss":
        a.gloss = num(value, ACAD_DEFAULTS.gloss);
        break;
      case "opacity":
        a.opacity = num(value, ACAD_DEFAULTS.opacity);
        break;
      case "refractionIndex":
        a.refractionIndex = num(value, ACAD_DEFAULTS.refractionIndex);
        break;
      case "reflectivity":
        a.reflectivity = num(value, 0);
        break;
      case "channelFlags":
        a.channelFlags = num(value, ACAD_DEFAULTS.channelFlags);
        break;
      case "normalMap":
        // ⚠ Only a normal map with an IMAGE is lost: ezdxf writes the normal
        // map's defaults on every material, and a mapper placing nothing is the
        // imageless case `threeDmLossesOf` does not report either.
        if (code === 3 && value.trim()) losses.add("normalMap");
        break;
      case "procedural":
        losses.add("proceduralMap");
        break;
      case "advanced":
        losses.add("advanced");
        break;
    }
  }
  for (const [m, list] of matrices) {
    // ⚠ A short matrix is damage, not a transform: it is dropped and REPORTED
    // rather than padded into a plausible one.
    if (list.length === 16) map(m).matrix = list;
    else losses.add("textureMapping");
  }
  return { material: a, losses, xdictionary };
}

/**
 * A number as the DXF text that reads back as the SAME double.
 *
 * ⚠⚠ **Not `DxfWriter.push`'s nine decimals.** Those are right for coordinates
 * and would turn `Global`'s `0.0208000000566244` into `0.0208` — every real
 * material measured holds that number, so the round trip would have changed the
 * one value the corpus has. `String(n)` is the shortest text that parses back
 * exactly; only its exponent form is expanded, for readers that predate one.
 */
export function exactDecimal(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toFixed(1);
  const s = String(n);
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const [, sign, lead, frac = "", expText] = m;
  const exp = Number(expText);
  const digits = lead! + frac;
  // ⚠ Concatenated, not templated: `drafterFacingCensus` reads a template's
  // CODE as words (`sign`, `repeat`, `digits`) and counted these two number
  // formats as English a drafter reads. They are digits.
  if (exp < 0) return sign + "0." + "0".repeat(-exp - 1) + digits;
  const whole = digits.padEnd(exp + 1, "0");
  const rest = digits.slice(exp + 1);
  return sign + whole.slice(0, exp + 1) + (rest ? "." + rest : ".0");
}

/** An integer group as text. */
const int = (n: number): string => String(Math.trunc(n));

/**
 * The `AcDbMaterial` subclass's pairs, AFTER its `100` marker, in the
 * reference's order — **only what differs from {@link ACAD_DEFAULTS}**, which
 * is the reference application's own habit: its three materials state their
 * name, their channel flags and `Global`'s four matrices, and nothing else.
 *
 * ⚠ A colour VALUE is written only when its channel overrides the object's
 * colour. The reference application writes none where it uses the object's
 * (method 0), and a value there is one nothing draws with.
 */
export function dxfMaterialPairs(a: AcadMaterial): [number, string][] {
  const out: [number, string][] = [[1, a.name]];
  const real = (code: number, v: number, fallback: number): void => {
    if (v !== fallback) out.push([code, exactDecimal(v)]);
  };
  const intg = (code: number, v: number, fallback: number): void => {
    if (v !== fallback) out.push([code, int(v)]);
  };
  const color = (c: AcadMaterial["ambient"], codes: readonly [number, number, number]): void => {
    intg(codes[0], c.method, ACAD_DEFAULTS.method);
    real(codes[1], c.factor, ACAD_DEFAULTS.factor);
    if (c.method !== 0 && c.value !== null) out.push([codes[2], int(c.value)]);
  };
  const mapOut = (m: AcadMapChannel, codes: readonly [number, number, number, number, number, number, number]): void => {
    const map = a.maps[m];
    if (!map || !mapIsStated(map)) return;
    real(codes[0], map.blend, ACAD_DEFAULTS.blend);
    intg(codes[1], map.source, ACAD_DEFAULTS.source);
    if (map.file) out.push([codes[2], map.file]);
    intg(codes[3], map.projection, ACAD_DEFAULTS.projection);
    intg(codes[4], map.tiling, ACAD_DEFAULTS.tiling);
    intg(codes[5], map.autoTransform, ACAD_DEFAULTS.autoTransform);
    if (map.matrix) for (const v of map.matrix) out.push([codes[6], exactDecimal(v)]);
  };
  if (a.description) out.push([2, a.description]);
  color(a.ambient, [70, 40, 90]);
  color(a.diffuse, [71, 41, 91]);
  mapOut("diffuse", [42, 72, 3, 73, 74, 75, 43]);
  real(44, a.gloss, ACAD_DEFAULTS.gloss);
  color(a.specular, [76, 45, 92]);
  mapOut("specular", [46, 77, 4, 78, 79, 170, 47]);
  mapOut("reflection", [48, 171, 6, 172, 173, 174, 49]);
  real(140, a.opacity, ACAD_DEFAULTS.opacity);
  mapOut("opacity", [141, 175, 7, 176, 177, 178, 142]);
  mapOut("bump", [143, 179, 8, 270, 271, 272, 144]);
  real(145, a.refractionIndex, ACAD_DEFAULTS.refractionIndex);
  mapOut("refraction", [146, 273, 9, 274, 275, 276, 147]);
  if (a.reflectivity !== null) out.push([468, exactDecimal(a.reflectivity)]);
  // ⚠ ALWAYS — every real material measured states it, 63 or not.
  out.push([94, int(a.channelFlags)]);
  return out;
}
