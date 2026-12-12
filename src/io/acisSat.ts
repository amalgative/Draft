import type { AcisModel, AcisRecord, AcisValue } from "./acisSab";

/**
 * An ACIS **text** save file (SAT) as the SAME records `acisSab.ts` makes of a
 * binary one — so `acisBrep.ts` states either as STEP without knowing which it
 * was handed.
 *
 * Where SAT text is met in the reference application's files:
 *
 * - **DXF R2000–R2010** (AC1015–AC1024): a 3DSOLID / REGION / BODY / SURFACE
 *   carries its model as group 1 lines (group 3 continuing a long one) in its
 *   `AcDbModelerGeometry` subclass, ENCODED — see `decodeSatCipher`.
 * - **DWG before R2004**: the same text, encoded the same way, inside the
 *   object (the published DWG specification's 3DSOLID record). ⚠ An R2004 DWG of the
 *   library model holds SAB there instead (`ACIS BinaryFile`, measured 819 of 819).
 *
 * ## ⚠⚠ SOURCES, AND WHICH PARTS EACH ONE SETTLES
 *
 * 1. **Spatial Corp., *SAT Format D 7.0*, Chapter 2** — the source
 *    `acisSab.ts` names. SAT and SAB are one format in two encodings: a header,
 *    then records of an identifier, fields and a `#` terminator; `$n` is a
 *    pointer to record n, `@n` a string of n characters, `{`/`}` a subtype.
 * 2. **Two real files of the library model from the reference application,
 *    2026-09-24** — every layout fact below is MEASURED on them, not taken from a
 *    document:
 *    - `2010_Library_final_model.dxf` (AC1024): **839 models, version 21500**,
 *      `asmheader` first, every record `attrib id pattern …`;
 *    - `2000_Library_final_model.dwg` (AC1015): **819 models, version 400** —
 *      no entity id, no pattern pointer, no edge parameters, header strings
 *      and record strings with no `@`.
 * 3. **ezdxf 1.4.4** (MIT), READ as a cross-check and not copied: its feature
 *    table puts the entity id and the pattern pointer at version 700
 *    (`Features.ENTITY_TAGS`, `Features.PATTERN`) and the edge parameters at
 *    500 (`TOL_MODELING`), which both files above agree with at their ends.
 *
 * Written from the published format description and real files only; no other
 * implementation, and no modeller SDK, was read or used.
 *
 * ## ⚠⚠ THE RECORDS COME OUT IN SAB'S LAYOUT
 *
 * `acisBrep.ts` reads fields BY INDEX, measured on SAB version 22300. Text of
 * another version lays some records out differently, so this reader puts each
 * record it knows into that layout — and says, per record, what it added:
 *
 * | record | SAB 22300 | SAT 21500 (DXF 2010) | SAT 400 (DWG 2000) | here |
 * |---|---|---|---|---|
 * | every one | `attrib id pattern …` | same | `attrib …` | before 700, an id of −1 and (all but `transform`) a null pattern are INSERTED |
 * | `vertex` | `edge int point` | same | `edge point` | the int, when absent, is INSERTED as 0 — nothing reads it |
 * | `edge` | `v0 t0 v1 t1 coedge curve sense convexity` | same | `v0 v1 coedge curve sense` | the parameters, when absent, are INSERTED as NaN — nothing reads them |
 * | `coedge` | `next prev partner edge sense loop int pcurve` | `… loop pcurve` | same as 21500 | left as the text has it: `acisBrep` reads no field past `sense` |
 *
 * ⚠ Those insertions are decided by the SHAPE of the record, not by trusting
 * a version number alone: a `vertex` whose field after `edge` is already a
 * number keeps it. And a known record whose fields are not the kinds its layout
 * needs — a word where a pointer belongs — refuses the WHOLE model (`layout`),
 * because every later index would be off by one.
 *
 * ## ⚠⚠ THREE KINDS OF NUMBER IN TEXT, ONE IN EACH SLOT
 *
 * SAB tags a position as ONE value of three doubles, a vector likewise, and a
 * logical as a tag. Text writes three numbers and a word. So a known record's
 * slots are read by its layout: three numbers → one position or vector, a
 * `forward`/`reversed` → a logical, `0` in a double's slot → the double 0. Every
 * record this reader does not know (attributes, spline data) keeps its tokens
 * one for one — nothing downstream reads them.
 *
 * ⚠ **Which word is TRUE is SAB's measured storage** (`acisSab.ts`): `reversed`
 * (face and coedge sense, measured), `double` (sidedness, measured), `F` (a
 * finite interval end, measured), `rotate` (measured). The rest pair the same
 * way — `in`, `reflect`, `shear`, `reverse_v`, `reverse_u` TRUE — and none of
 * them changes a shape `acisBrep` builds except `reflect` and `shear`, which it
 * refuses when TRUE.
 */

export type SatRefusal =
  /** No SAT header: not four numbers, three counted strings and three numbers. */
  | "notSat"
  /** The text stops inside a token or a record. */
  | "truncated"
  /** A logical slot holds a word this reader does not know. */
  | "unknownToken"
  /** A known record's fields are not the kinds its layout needs. */
  | "layout"
  /**
   * The text ends short of its records: fewer than the header's count, or —
   * when the header counts none — no `End-of-ACIS-data` / `End-of-ASM-data`.
   */
  | "noEndMarker";

/**
 * The CHARACTER TRANSFORM the reference application applies to SAT text in a DXF's
 * group 1/3 lines and in a pre-R2004 DWG's 3DSOLID: every printable character `c`
 * other than a space is stored as `159 − c`.
 *
 * Sources: the format's published DWG specification, 3DSOLID record
 * (the "encrypted" SAT blocks, `159 − c`); ezdxf 1.4.4 (MIT)
 * `ezdxf/tools/crypt.py`, read as a cross-check — its XOR-0x5F table is the
 * same map over printable ASCII. MEASURED on the two library files: 839 and 819
 * models decode to a header, records and an end marker.
 *
 * ⚠ **Only 33–126 are mapped**, the range the map sends to itself. A space stays
 * a space; a line break between records stays a line break (measured: the
 * R2000 DWG keeps 0x0A unencoded between records); anything else passes through.
 *
 * ⚠⚠ **A DXF adds one more layer, and it is the CALLER's.** `A` encodes to `^`,
 * which is DXF's escape character, so a DXF writes it as `^ ` (caret, space).
 * Undo that first (`dxfImport.ts` does); a DWG has no such layer.
 */
export function decodeSatCipher(encoded: string): string {
  let out = "";
  for (let i = 0; i < encoded.length; i++) {
    const c = encoded.charCodeAt(i);
    out += c >= 33 && c <= 126 ? String.fromCharCode(159 - c) : encoded[i];
  }
  return out;
}

/** One lexical token of SAT text. */
type Token =
  | { k: "ptr"; v: number }
  | { k: "int"; v: number; raw: string }
  | { k: "dbl"; v: number; raw: string }
  | { k: "str"; v: string }
  | { k: "word"; v: string }
  | { k: "{" }
  | { k: "}" };

/**
 * Words that are logicals, and which side each is. See the header.
 *
 * ⚠ A `Map`, not an object literal read with `in`: `"constructor" in {}` is
 * true, so a record word spelled like an Object property would have read as a
 * logical.
 */
const LOGICAL: ReadonlyMap<string, boolean> = new Map(Object.entries({
  forward: false,
  reversed: true,
  single: false,
  double: true,
  out: false,
  in: true,
  I: false,
  F: true,
  no_rotate: false,
  rotate: true,
  no_reflect: false,
  reflect: true,
  no_shear: false,
  shear: true,
  forward_v: false,
  reverse_v: true,
  forward_u: false,
  reverse_u: true,
}));

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const INTEGER = /^[+-]?\d+$/;

/**
 * Read a SAT model, or say why not. `text` is DECODED — see `decodeSatCipher`.
 *
 * ⚠⚠ **All or nothing**, `readSab`'s rule: a model that stops early, or whose
 * known record is laid out other than this reader knows, is refused whole.
 */
export function readSat(text: string): { ok: true; value: AcisModel } | { ok: false; refusal: SatRefusal } {
  let at = 0;
  const n = text.length;
  const space = (c: string) => c === " " || c === "\t" || c === "\r" || c === "\n";
  const skip = () => {
    while (at < n && space(text[at]!)) at++;
  };
  /** One whitespace-delimited word, or null at the end. `#` ends a word. */
  const word = (): string | null => {
    skip();
    if (at >= n) return null;
    const start = at;
    if (text[at] === "#") {
      at++;
      return "#";
    }
    while (at < n && !space(text[at]!) && text[at] !== "#") at++;
    return text.slice(start, at);
  };
  /**
   * A counted string: an optional `@`, the count, ONE space, then exactly that
   * many characters — which may themselves hold spaces (`@5 grid ` is five).
   */
  const counted = (lead: string): string | null => {
    const count = Number(lead.startsWith("@") ? lead.slice(1) : lead);
    if (!Number.isInteger(count) || count < 0) return null;
    if (text[at] !== " " && count > 0) return null;
    at++;
    if (at + count > n) return null;
    const s = text.slice(at, at + count);
    at += count;
    return s;
  };

  // ── the header: four numbers, three counted strings, three numbers ──
  const head: number[] = [];
  for (let i = 0; i < 4; i++) {
    const w = word();
    if (w === null || !INTEGER.test(w)) return { ok: false, refusal: "notSat" };
    head.push(Number(w));
  }
  const strings: string[] = [];
  for (let i = 0; i < 3; i++) {
    const w = word();
    const s = w === null ? null : counted(w);
    if (s === null) return { ok: false, refusal: "notSat" };
    strings.push(s);
  }
  const units: number[] = [];
  for (let i = 0; i < 3; i++) {
    const w = word();
    if (w === null || !NUMBER.test(w)) return { ok: false, refusal: "notSat" };
    units.push(Number(w));
  }
  const version = head[0]!;

  // ── the records ──
  const records: { type: string; tokens: Token[] }[] = [];
  let ended = false;
  for (;;) {
    let w = word();
    if (w === null) break;
    if (/^End-of-(ACIS|ASM)-data$/.test(w)) {
      ended = true;
      break;
    }
    // ⚠ A record may open with its own sequence number, `-0 body …`.
    if (/^-\d+$/.test(w)) {
      w = word();
      if (w === null) return { ok: false, refusal: "truncated" };
    }
    const type = w;
    const tokens: Token[] = [];
    for (;;) {
      const t = word();
      if (t === null) return { ok: false, refusal: "truncated" };
      if (t === "#") break;
      if (t === "{" || t === "}") tokens.push({ k: t });
      else if (/^\$-?\d+$/.test(t)) tokens.push({ k: "ptr", v: Number(t.slice(1)) });
      else if (/^@\d+$/.test(t)) {
        const s = counted(t);
        if (s === null) return { ok: false, refusal: "truncated" };
        tokens.push({ k: "str", v: s });
      } else if (INTEGER.test(t)) tokens.push({ k: "int", v: Number(t), raw: t });
      else if (NUMBER.test(t)) tokens.push({ k: "dbl", v: Number(t), raw: t });
      else tokens.push({ k: "word", v: t });
    }
    records.push({ type, tokens });
  }
  /**
   * ⚠⚠ **The reference application writes NO end marker in these files** —
   * measured: none of the 839 models in the R2010 DXF, and not the R2000 DWG's
   * first either; the text simply stops after the last record. What says it is
   * complete is the HEADER's record count (173 there, and 173 records). So the
   * count is the check when the header states one, and the marker only when it
   * states 0 — as ezdxf's writer does (`n_records` 0, "not required").
   */
  const declared = head[1]!;
  if (declared > 0 ? records.length !== declared : !ended) return { ok: false, refusal: "noEndMarker" };

  const out: AcisRecord[] = [];
  for (const r of records) {
    const fields = normalise(r.type, r.tokens, version);
    if (typeof fields === "string") return { ok: false, refusal: fields };
    out.push({ type: r.type, fields });
  }
  return {
    ok: true,
    value: {
      magic: "SAT",
      version,
      entityCount: head[2]!,
      product: strings[0]!,
      writer: strings[1]!,
      millimetresPerUnit: units[0]!,
      resabs: units[1]!,
      resnor: units[2]!,
      records: out,
    },
  };
}

/**
 * A record's layout after its prefix, one letter per slot:
 * `p` pointer, `i` int, `d` double, `P` position, `V` vector (three numbers
 * each), `l` logical word, `e` an interval END (a logical, then a double when it
 * is `F`), `*` everything after, one for one.
 *
 * ⚠ Only the records `acisBrep.ts` reads. Fields past the last one it reads end
 * in `*`, so a version that appends a field is not refused for it.
 */
const LAYOUT: Readonly<Record<string, string>> = {
  body: "ppp*",
  lump: "ppp*",
  shell: "ppppp*",
  face: "pppppll*",
  loop: "ppp*",
  coedge: "pppplp*",
  point: "P*",
  "plane-surface": "PVVl*",
  "cone-surface": "PVVdeeddd*",
  "sphere-surface": "PdVVl*",
  "straight-curve": "PVee*",
  "ellipse-curve": "PVVdee*",
  // ⚠ `transform` carries no pattern pointer: rows, translation, scale, then
  // rotate / reflect / shear. The translation is a VECTOR, as SAB tags it.
  transform: "VVVVdlll*",
};

/**
 * The records that carry a PATTERN pointer after the id from version 700 on —
 * the ones `LAYOUT` names, and the kinds `acisBrep` refuses by name, whose
 * type is all it reads. ⚠ Attributes are not listed: nothing reads their
 * fields, so nothing is inserted into them.
 */
const PATTERNED = new Set([
  "body", "lump", "shell", "subshell", "face", "loop", "coedge", "edge", "vertex", "point", "wire",
  "plane-surface", "cone-surface", "sphere-surface", "torus-surface", "spline-surface",
  "straight-curve", "ellipse-curve", "intcurve-curve", "pcurve",
]);

/** The value a token is when no layout says otherwise — one for one. */
function plain(t: Token): AcisValue {
  switch (t.k) {
    case "ptr": return { t: "pointer", v: t.v };
    case "int": return { t: "int", v: t.v };
    case "dbl": return { t: "double", v: t.v };
    case "str": return { t: "string", v: t.v };
    case "word": {
      const v = LOGICAL.get(t.v);
      return v === undefined ? { t: "string", v: t.v } : { t: "logical", v };
    }
    default: return { t: t.k };
  }
}

/** One record's tokens as SAB-layout fields, or the refusal. See the header. */
function normalise(type: string, tokens: readonly Token[], version: number): AcisValue[] | SatRefusal {
  let k = 0;
  const fields: AcisValue[] = [];
  const take = (): Token | undefined => tokens[k++];
  const num = (t: Token | undefined): number | null => (t && (t.k === "int" || t.k === "dbl") ? t.v : null);

  // ── the prefix: attribute, id, pattern ──
  const attrib = take();
  if (attrib?.k !== "ptr") return "layout";
  fields.push({ t: "pointer", v: attrib.v });
  if (version >= 700) {
    const id = take();
    if (id?.k !== "int") return "layout";
    fields.push({ t: "int", v: id.v });
  } else fields.push({ t: "int", v: -1 });
  if (PATTERNED.has(type)) {
    if (version >= 700) {
      const pattern = take();
      if (pattern?.k !== "ptr") return "layout";
      fields.push({ t: "pointer", v: pattern.v });
    } else fields.push({ t: "pointer", v: -1 });
  }

  // ── the two records whose shape changed between versions ──
  const peek = () => tokens[k];
  let layout = LAYOUT[type];
  if (type === "vertex") {
    const edge = take();
    if (edge?.k !== "ptr") return "layout";
    fields.push({ t: "pointer", v: edge.v });
    if (peek()?.k === "int") fields.push({ t: "int", v: (take() as { v: number }).v });
    else fields.push({ t: "int", v: 0 });
    layout = "p*";
  } else if (type === "edge") {
    for (let end = 0; end < 2; end++) {
      const v = take();
      if (v?.k !== "ptr") return "layout";
      fields.push({ t: "pointer", v: v.v });
      const t = num(peek());
      if (t !== null) {
        k++;
        fields.push({ t: "double", v: t });
      } else fields.push({ t: "double", v: NaN });
    }
    layout = "ppl*";
  }
  if (!layout) {
    for (; k < tokens.length; k++) fields.push(plain(tokens[k]!));
    return fields;
  }

  for (const slot of layout) {
    if (slot === "*") {
      for (; k < tokens.length; k++) fields.push(plain(tokens[k]!));
      break;
    }
    if (slot === "p") {
      const t = take();
      if (t?.k !== "ptr") return "layout";
      fields.push({ t: "pointer", v: t.v });
    } else if (slot === "i") {
      const t = take();
      if (t?.k !== "int") return "layout";
      fields.push({ t: "int", v: t.v });
    } else if (slot === "d") {
      const v = num(take());
      if (v === null) return "layout";
      fields.push({ t: "double", v });
    } else if (slot === "P" || slot === "V") {
      const x = num(take());
      const y = num(take());
      const z = num(take());
      if (x === null || y === null || z === null) return "layout";
      fields.push({ t: slot === "P" ? "position" : "vector", v: [x, y, z] });
    } else if (slot === "l" || slot === "e") {
      const t = take();
      if (t?.k !== "word") return "layout";
      const v = LOGICAL.get(t.v);
      if (v === undefined) return "unknownToken";
      fields.push({ t: "logical", v });
      if (slot === "e" && v) {
        const d = num(take());
        if (d === null) return "layout";
        fields.push({ t: "double", v: d });
      }
    }
  }
  return fields;
}
