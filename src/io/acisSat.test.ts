import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { decodeSatCipher, readSat } from "./acisSat";
import { readSab } from "./acisSab";
import { acisToStep } from "./acisBrep";

/**
 * ⛔⛔ SAT TEXT — the ACIS model as the reference application writes it in a DXF
 * up to R2010 and in a DWG before R2004 — read into the records `acisSab.ts`
 * makes of SAB.
 *
 * ## ⚠⚠ The oracle is ONE SOLID IN THREE ENCODINGS, all the reference application's
 *
 * `fixtures/sat/` holds the first solid of the library model (handle 30D58)
 * three ways, each cut from a file the reference application wrote
 * (`fixtures/sat/PROVENANCE.md`):
 *
 * - `…-v21500.sat` — SAT version 21500, from `2010_Library_final_model.dxf`,
 *   decoded by ezdxf's own reader (not Draft's cipher);
 * - `…-v400.sat` — SAT version 400, from `2000_Library_final_model.dwg`:
 *   no entity ids, no pattern pointers, no edge parameters;
 * - `….sab` — SAB, from `2018_Library_final_model.dxf`'s ACDSDATA, read by the
 *   binary reader that already places 749 of 749 DWG solids.
 *
 * **The three must state the same STEP, character for character.** A slot read
 * as the wrong kind, a field inserted where none is missing, a word read as the
 * wrong logical — each changes the text. Nothing here is compared with the SAT
 * reader's own output.
 */

const fixture = (name: string) => new URL(`../../fixtures/sat/${name}`, import.meta.url);
const sat21500 = readFileSync(fixture("library-30D58-v21500.sat"), "utf8") as string;
const sat400 = readFileSync(fixture("library-30D58-v400.sat"), "utf8") as string;
const sab = new Uint8Array(readFileSync(fixture("library-30D58.sab")) as ArrayLike<number>);

const read = (text: string) => {
  const r = readSat(text);
  if (!r.ok) throw new Error(`refused: ${r.refusal}`);
  return r.value;
};

describe("⛔ decodeSatCipher — 159 − c over printable characters", () => {
  it("decodes the reference application's own lines: the header and the first record of the library model's R2010 DXF", () => {
    // Group 1 values copied from the file; the right-hand sides are what the
    // SAT they belong to reads (the fixture above, decoded by ezdxf).
    expect(decodeSatCipher("mnjoo nhl m mk")).toBe("21500 173 2 24");
    expect(decodeSatCipher("=0;& {rn rn {rn {m {rn {l |")).toBe("body $-1 -1 $-1 $2 $-1 $3 #");
  });

  it("agrees with ezdxf's independent encoder (crypt.encode), once its DXF caret escape is undone", () => {
    // ezdxf writes `A` as `^ ` — DXF's escape for a literal caret. Undoing that
    // is the DXF reader's layer, so it is undone here by hand.
    expect(decodeSatCipher("9><: {i rn {rn {h 90-(>-; ,6183: _h *1410(1 |")).toBe(
      "face $6 -1 $-1 $7 forward single @7 unknown #",
    );
    expect(decodeSatCipher("^ *+0;:,4 ^ *+0\\^ [".split("^ ").join("^"))).toBe("Autodesk AutoCAD");
  });

  it("leaves a space and a line break alone, and is its own inverse over 33–126", () => {
    expect(decodeSatCipher(" \n\t")).toBe(" \n\t");
    let all = "";
    for (let c = 33; c <= 126; c++) all += String.fromCharCode(c);
    expect(decodeSatCipher(decodeSatCipher(all))).toBe(all);
    // ⚠ And it MOVES every one of them: a pass-through would also be its own inverse.
    expect([...decodeSatCipher(all)].filter((ch, i) => ch === all[i])).toEqual([]);
  });
});

describe("⛔⛔ one solid, three encodings, one STEP", () => {
  it("reads the version-21500 header and records the reference application wrote", () => {
    const m = read(sat21500);
    expect(m.version).toBe(21500);
    expect(m.records).toHaveLength(173);
    expect(m.product).toBe("Autodesk AutoCAD");
    expect(m.writer).toBe("ASM 232.0.1.65535 OSX");
    expect(m.millimetresPerUnit).toBeCloseTo(25.4, 12);
    expect(m.resabs).toBeCloseTo(1e-6, 18);
    expect(m.records[0]!.type).toBe("asmheader");
    expect(m.records[1]).toEqual({
      type: "body",
      fields: [
        { t: "pointer", v: -1 }, { t: "int", v: -1 }, { t: "pointer", v: -1 },
        { t: "pointer", v: 2 }, { t: "pointer", v: -1 }, { t: "pointer", v: 3 },
      ],
    });
  });

  it("reads the version-400 text into the SAME layout — ids and patterns inserted, nothing else", () => {
    const m = read(sat400);
    expect(m.version).toBe(400);
    // No `asmheader` at 400, so one record fewer and every pointer one lower.
    expect(m.records).toHaveLength(172);
    expect(m.records[0]).toEqual({
      type: "body",
      fields: [
        { t: "pointer", v: -1 }, { t: "int", v: -1 }, { t: "pointer", v: -1 },
        { t: "pointer", v: 1 }, { t: "pointer", v: -1 }, { t: "pointer", v: 2 },
      ],
    });
    const vertex = m.records.find((r) => r.type === "vertex")!;
    // attrib, id, pattern, edge, the inserted int, point
    expect(vertex.fields.map((f) => f.t)).toEqual(["pointer", "int", "pointer", "pointer", "int", "pointer"]);
    const edge = m.records.find((r) => r.type === "edge")!;
    expect(edge.fields.slice(3, 10).map((f) => f.t)).toEqual(
      ["pointer", "double", "pointer", "double", "pointer", "pointer", "logical"],
    );
  });

  /**
   * ⚠ Field for field against the SAB, record by record — for the fields a STEP
   * text cannot see: mutation-found, reading `rotate` as FALSE, or a position as
   * a vector, changed no STEP character, because `acisBrep` takes the rotation
   * from the matrix and treats both kinds of triple alike.
   */
  it("⛔ each record acisBrep reads is the SAB's record, field for field", () => {
    const fromSab = readSab(sab);
    if (!fromSab.ok) throw new Error("the SAB fixture did not read");
    const text = read(sat21500);
    expect(text.records.map((r) => r.type)).toEqual(fromSab.value.records.map((r) => r.type));
    const compared = new Set<string>();
    text.records.forEach((r, i) => {
      if (!["body", "lump", "shell", "face", "loop", "vertex", "point", "transform", "plane-surface", "straight-curve"].includes(r.type)) return;
      expect(r, `record ${i} (${r.type})`).toEqual(fromSab.value.records[i]);
      compared.add(r.type);
    });
    expect(compared.size).toBe(10);
  });

  it("⛔⛔ SAT 21500, SAT 400 and SAB state the same STEP, character for character", () => {
    const fromSab = readSab(sab);
    expect(fromSab.ok).toBe(true);
    if (!fromSab.ok) return;
    const a = acisToStep(fromSab.value);
    const b = acisToStep(read(sat21500));
    const c = acisToStep(read(sat400));
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (!a.ok || !b.ok || !c.ok) return;
    expect(b.value.text).toBe(a.value.text);
    expect(c.value.text).toBe(a.value.text);
    // ⚠ And it is a real solid, not an agreement about nothing.
    expect(a.value.closedShells).toBe(1);
    expect(a.value.faces).toBeGreaterThan(6);
  });
});

describe("⛔ refused whole, by reason", () => {
  const box = (body: string, count = 0, end = true) =>
    `700 ${count} 1 0\n@4 test @4 test @0 \n1 1e-06 1e-10\n${body}\n${end ? "End-of-ACIS-data\n" : ""}`;

  it("text that is not SAT", () => {
    expect(readSat("hello world")).toEqual({ ok: false, refusal: "notSat" });
  });

  it("⛔ a model that stops before its header's record count — the reference application writes no end marker", () => {
    const lines = sat21500.trimEnd().split("\n");
    expect(readSat(lines.slice(0, -1).join("\n"))).toEqual({ ok: false, refusal: "noEndMarker" });
  });

  it("with no count in the header, the end marker is what says it is whole", () => {
    expect(readSat(box("body $-1 -1 $-1 $-1 $-1 $-1 #")).ok).toBe(true);
    expect(readSat(box("body $-1 -1 $-1 $-1 $-1 $-1 #", 0, false))).toEqual({ ok: false, refusal: "noEndMarker" });
  });

  it("a record cut off before its #", () => {
    expect(readSat("700 0 1 0\n@1 a @1 b @0 \n1 1 1\nbody $-1 -1 $-1")).toEqual({ ok: false, refusal: "truncated" });
  });

  it("⛔ a sense word this reader does not know is refused, not read as FALSE", () => {
    const face = "face $-1 -1 $-1 $-1 $-1 $-1 $-1 $-1 sideways single #";
    expect(readSat(box(face))).toEqual({ ok: false, refusal: "unknownToken" });
    // ⚠ A word spelled like an Object property is not a logical either.
    expect(readSat(box(face.replace("sideways", "constructor")))).toEqual({ ok: false, refusal: "unknownToken" });
  });

  it("⛔ a known record with a word where its layout needs a pointer refuses the model", () => {
    expect(readSat(box("lump $-1 -1 $-1 forward $-1 $-1 #"))).toEqual({ ok: false, refusal: "layout" });
  });

  it("reads a record's own sequence number, and a counted string holding spaces", () => {
    const r = readSat(box("-0 body $-1 -1 $-1 $-1 $-1 $-1 #\n-1 eye_refinement $-1 -1 @5 grid  1 #"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.records.map((x) => x.type)).toEqual(["body", "eye_refinement"]);
    expect(r.value.records[1]!.fields.slice(2)).toEqual([{ t: "string", v: "grid " }, { t: "int", v: 1 }]);
  });
});
