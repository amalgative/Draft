/**
 * An ACIS **binary** save file (SAB) as records — the model a DWG solid is.
 *
 * ## ⚠⚠ SOURCES, AND WHICH PARTS EACH ONE SETTLES
 *
 * 1. **Spatial Corp., *SAT Format D 7.0*, Chapter 2 "SAT Save File Format"**
 *    (2001; openly distributed, copy at `paulbourke.net/dataformats/sat/`). It
 *    says the file is a header then entity records, each an identifier, the
 *    ENTITY's attribute pointer, then each class's fields from ENTITY down to
 *    the leaf, ending in a terminator; that SAB writes the SAME data with
 *    **binary tags**, and names four: **12 pointer, 15/16 subtype start/end,
 *    17 terminator**. It gives the header's fields (version, record count,
 *    entity count, history flag; product, ACIS version, date; mm per unit,
 *    resabs, resnor) and, by example, the field order of body, lump, shell,
 *    face, loop, coedge, edge, vertex, point, transform, plane, cone and
 *    ellipse records.
 * 2. **The bytes of the library model's `Library_sketch_01.dwg`**, for every other tag.
 *    The tag meanings below that the document does not state were read off
 *    749 models, and the check that they are right is structural: **with them,
 *    749 of 749 models tokenize from the header to their own end marker with no
 *    byte left over and no unknown tag.** A wrong width would desynchronise the
 *    stream within a record.
 *
 * Written from the published format description and real files only; no other
 * implementation, and no modeller SDK, was read or used.
 *
 * ## The tags
 *
 * | tag | width | meaning | source |
 * |---|---|---|---|
 * | 0x04 | 4 | int | measured (header ints, counts) |
 * | 0x06 | 8 | double | measured (25.4, 1e-6, 1e-10 in the header) |
 * | 0x07 | 1+n | string, 1-byte length | measured ("Autodesk AutoCAD") |
 * | 0x08 | 2+n | string, 2-byte length | inferred by analogy; not seen |
 * | 0x0a | 0 | logical TRUE | measured: `rotate` on the 153 transforms whose matrix is not the identity |
 * | 0x0b | 0 | logical FALSE | measured: the other 118, and every `I` (infinite) interval end |
 * | 0x0c | 4 | pointer (record index, −1 null) | **the document: Tag 12** |
 * | 0x0d | 1+n | identifier | measured ("body", "face") |
 * | 0x0e | 1+n | identifier part, joined with `-` | measured ("plane" + "surface") |
 * | 0x0f / 0x10 | 0 | subtype start / end | **the document: Tags 15/16** |
 * | 0x11 | 0 | record terminator | **the document: Tag 17** |
 * | 0x12 | 1+n | string | inferred; not seen |
 * | 0x13 | 24 | position (3 doubles) | measured (a point record's one field) |
 * | 0x14 | 24 | vector (3 doubles) | measured (unit normals) |
 * | 0x15 | 4 | enumeration | measured |
 * | 0x16 | 16 | parameter pair | inferred; not seen |
 * | 0x17 | 8 | 64-bit int | measured (`int64_attrib`, 600 of them) |
 *
 * ⚠ **"TRUE" and "FALSE" are the storage, and each field names its own two
 * words for them** — a face's sense is `forward`/`reversed`, an interval end is
 * `I`/`F`. Which word is TRUE is a fact about the FIELD and is settled where the
 * field is read (`acisBrep.ts`), each against a measurement.
 */

export type AcisValue =
  | { readonly t: "int"; readonly v: number }
  | { readonly t: "double"; readonly v: number }
  | { readonly t: "string"; readonly v: string }
  | { readonly t: "logical"; readonly v: boolean }
  | { readonly t: "pointer"; readonly v: number }
  | { readonly t: "position"; readonly v: readonly [number, number, number] }
  | { readonly t: "vector"; readonly v: readonly [number, number, number] }
  | { readonly t: "enum"; readonly v: number }
  | { readonly t: "pair"; readonly v: readonly [number, number] }
  | { readonly t: "ident"; readonly v: string }
  | { readonly t: "{" }
  | { readonly t: "}" };

/** One entity record: its full save identifier, and its fields in order. */
export interface AcisRecord {
  /** The save identifier, parts joined with `-`: `plane-surface`, `ref_vt-eye-attrib`. */
  readonly type: string;
  readonly fields: readonly AcisValue[];
}

export interface AcisModel {
  /** `ACIS BinaryFile` or `ASM BinaryFile4` — the writer's family; `SAT` for a text model (`acisSat.ts`). */
  readonly magic: string;
  /** The header's four ints: version, record count, entity count, flags. */
  readonly version: number;
  readonly entityCount: number;
  readonly product: string;
  readonly writer: string;
  /** "Number of millimeters represented by each unit in the model." */
  readonly millimetresPerUnit: number;
  readonly resabs: number;
  readonly resnor: number;
  /** Every record after the header, INCLUDING an `asmheader`; pointers index this list. */
  readonly records: readonly AcisRecord[];
}

export type SabRefusal = "notSab" | "truncated" | "unknownTag" | "noEndMarker";

const MAGICS = ["ACIS BinaryFile", "ASM BinaryFile4"] as const;

/**
 * Read a SAB model, or say why not.
 *
 * ⚠⚠ **All or nothing.** A model that stops early, or meets a tag this reader
 * does not know, is refused whole: every field after an unknown tag is at an
 * unknown offset, and a partly read solid is the silently-wrong subset.
 */
export function readSab(bytes: Uint8Array): { ok: true; value: AcisModel } | { ok: false; refusal: SabRefusal } {
  const magic = MAGICS.find((m) => bytes.length >= m.length && ascii(bytes, 0, m.length) === m);
  if (!magic) return { ok: false, refusal: "notSab" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = magic.length;
  if (at + 16 > bytes.length) return { ok: false, refusal: "truncated" };
  const version = view.getInt32(at, true);
  const entityCount = view.getInt32(at + 8, true);
  at += 16;

  /** `null` is a record terminator. */
  const values: (AcisValue | null)[] = [];
  const need = (n: number): boolean => at + n <= bytes.length;
  while (at < bytes.length) {
    const tag = bytes[at++]!;
    switch (tag) {
      case 0x04:
      case 0x0c:
      case 0x15: {
        if (!need(4)) return { ok: false, refusal: "truncated" };
        const v = view.getInt32(at, true);
        at += 4;
        values.push({ t: tag === 0x04 ? "int" : tag === 0x0c ? "pointer" : "enum", v });
        break;
      }
      case 0x17: {
        if (!need(8)) return { ok: false, refusal: "truncated" };
        values.push({ t: "int", v: Number(view.getBigInt64(at, true)) });
        at += 8;
        break;
      }
      case 0x06: {
        if (!need(8)) return { ok: false, refusal: "truncated" };
        values.push({ t: "double", v: view.getFloat64(at, true) });
        at += 8;
        break;
      }
      case 0x07:
      case 0x0d:
      case 0x0e:
      case 0x12: {
        if (!need(1)) return { ok: false, refusal: "truncated" };
        const n = bytes[at++]!;
        if (!need(n)) return { ok: false, refusal: "truncated" };
        const s = ascii(bytes, at, n);
        at += n;
        values.push(tag === 0x0d ? { t: "ident", v: s } : tag === 0x0e ? { t: "ident", v: s + "-" } : { t: "string", v: s });
        break;
      }
      case 0x08: {
        if (!need(2)) return { ok: false, refusal: "truncated" };
        const n = view.getUint16(at, true);
        at += 2;
        if (!need(n)) return { ok: false, refusal: "truncated" };
        values.push({ t: "string", v: ascii(bytes, at, n) });
        at += n;
        break;
      }
      case 0x0a:
      case 0x0b:
        values.push({ t: "logical", v: tag === 0x0a });
        break;
      case 0x0f:
        values.push({ t: "{" });
        break;
      case 0x10:
        values.push({ t: "}" });
        break;
      case 0x11:
        values.push(null);
        break;
      case 0x13:
      case 0x14: {
        if (!need(24)) return { ok: false, refusal: "truncated" };
        const v = [view.getFloat64(at, true), view.getFloat64(at + 8, true), view.getFloat64(at + 16, true)] as const;
        at += 24;
        values.push({ t: tag === 0x13 ? "position" : "vector", v });
        break;
      }
      case 0x16: {
        if (!need(16)) return { ok: false, refusal: "truncated" };
        values.push({ t: "pair", v: [view.getFloat64(at, true), view.getFloat64(at + 8, true)] });
        at += 16;
        break;
      }
      default:
        return { ok: false, refusal: "unknownTag" };
    }
  }

  /**
   * Split at the terminators.
   *
   * ⚠ The header's three strings and three doubles — the SAT header's second
   * and third lines — carry NO terminator in SAB: measured, the first record
   * (`asmheader` in every one of those 749) follows them directly. So they are
   * peeled off the first record, and **record 0 is that record**: a body's
   * `lump` pointer of 3 names the fourth record counting it, which is what
   * every pointer in all 749 models resolves against.
   */
  const raw: AcisValue[][] = [];
  let current: AcisValue[] = [];
  for (const v of values) {
    if (v === null) {
      raw.push(current);
      current = [];
    } else current.push(v);
  }
  // ⚠ The end marker is `End-of-ASM-data` (or `End-of-ACIS-data`) as identifier
  // parts with no terminator after it. Anything else left over is a model that
  // stopped early.
  const tail = current.map((v) => (v.t === "ident" ? v.v : "?")).join("");
  if (!/^End-of-(ASM|ACIS)-data$/.test(tail)) return { ok: false, refusal: "noEndMarker" };

  const first = raw[0] ?? [];
  const head = first.slice(0, 6);
  if (raw.length) raw[0] = first.slice(6);
  const str = (i: number) => {
    const v = head[i];
    return v?.t === "string" ? v.v : "";
  };
  const dbl = (i: number) => {
    const v = head[i];
    return v?.t === "double" ? v.v : NaN;
  };
  const records: AcisRecord[] = raw.map((fields) => {
    let k = 0;
    let type = "";
    while (k < fields.length && fields[k]!.t === "ident") {
      type += (fields[k] as { v: string }).v;
      k++;
    }
    const rest = fields.slice(k);
    /**
     * ⛔⛔ **An older SAB's `vertex` has no int before its point** — the shape
     * `acisSat.ts` already normalises for SAT 400, met here in SAB 20800 (every
     * 3D solid in the library model's 2004 DWG): `[attrib, id, pattern, edge, point]`, where
     * 21200+ writes `[attrib, id, pattern, edge, int, point]`. `acisBrep.ts`
     * reads the point at field 5, so without this 687 of that drawing's 839
     * models were refused at their first vertex. Inserted as 0 — nothing reads
     * it — and, as there, decided by the record's SHAPE: a vertex whose field
     * after the edge is already an int keeps it.
     */
    if (type === "vertex" && rest.length === 5 && rest[3]?.t === "pointer" && rest[4]?.t === "pointer") {
      rest.splice(4, 0, { t: "int", v: 0 });
    }
    return { type, fields: rest };
  });
  return {
    ok: true,
    value: {
      magic,
      version,
      entityCount,
      product: str(0),
      writer: str(1),
      millimetresPerUnit: dbl(3),
      resabs: dbl(4),
      resnor: dbl(5),
      records,
    },
  };
}

function ascii(bytes: Uint8Array, at: number, n: number): string {
  let s = "";
  for (let i = at; i < at + n; i++) s += String.fromCharCode(bytes[i]!);
  return s;
}
