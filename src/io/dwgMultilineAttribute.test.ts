import { describe, expect, it } from "vitest";
import { readDwgAttribute } from "./convert/dwg";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { writeDwgCommon, type DwgWriteCommon } from "./convert/dwgEntityWriter";
import { writeDwgTextBody, type DwgWriteText } from "./convert/dwgEntityWriter2";
import { dwgBitRun } from "./convert/dwgStringStream";
import { dwgAssembleEntity } from "./dwgObjectWriters";
import { dwgAttributeEntity, dwgAttributeValue } from "./dwgImport";
import type { Entity } from "../engine/scene/entity";

/**
 * ⛔⛔ **A DWG's MULTI-LINE ATTRIBUTE, read as the DXF reader reads one**
 * (0.6.7) — `readDwgMultilineAttribute`. It returned `null` before: the
 * attribute was dropped from the drawing while its DXF twin's came in.
 *
 * ## ⚠⚠ The oracle is the SPECIFICATION, and the reader says so
 *
 * No drawing on this machine holds a multi-line attribute (0 of 870 in the
 * corpus) and no tool here writes one into a DWG, so this record is built BY
 * HAND from §20.4.4 and §20.4.46 as printed: the TEXT body, the R2018 type
 * byte (4, an ATTDEF), the embedded MTEXT's fields "starting from the
 * Entmode", the annotative-data size, the unknown short, the flags and the
 * lock bit; the strings in the stream in field order — the first line, the
 * MTEXT's text, the tag, the prompt.
 *
 * - The TEXT and the TAG come from the string stream, where §20.4.4 and
 *   LibreDWG's `dwg.spec` agree on their order: certain without the walk.
 * - The FLAGS are read only if the walk lands on §20.1's boundary — proven
 *   here by a record whose walk does not (a trailing extra byte): its flags
 *   come back 0 and say they were not read, its text still right.
 */

const COMMON = (type: number): DwgWriteCommon => ({
  preamble: { sizeBytes: 0, handleStreamBits: 0 },
  type,
  handle: 0x2a,
  eed: [],
  graphics: null,
  entmode: 2,
  reactors: 0,
  xdicMissing: true,
  hasDsBinaryData: false,
  color: { index: 256, rgb: null, transparency: null, book: false },
  ltypeScale: 1,
  ltypeFlags: 0,
  plotstyleFlags: 0,
  materialFlags: 0,
  shadowFlags: 0,
  visualStyles: [false, false, false],
  invisibleRaw: 0,
  lineweight: 0x1d,
});

const TEXT: DwgWriteText = {
  dataFlags: 117,
  elevation: 0,
  insertion: [10, 20],
  alignment: [11, 21],
  extrusion: [0, 0, 1],
  thickness: 0,
  oblique: 0,
  rotation: 0,
  height: 2.5,
  widthFactor: 1,
  generation: 0,
  hAlign: 0,
  vAlign: 1,
};

const MTEXT = "FIRST LINE\\PSECOND LINE";

/** §20.4.5 ATTDEF (or §20.4.4 ATTRIB), multi-line, R2018 — every field in the specification's order. */
function handAttdef(flags: number, extraByte = false, type: 0x02 | 0x03 = 0x03): Uint8Array {
  const handles = new DwgBitWriter();
  handles.handle(4, 1);
  const definition = type === 0x03;
  return dwgAssembleEntity(
    type,
    (w, preamble) => {
      writeDwgCommon(w, { ...COMMON(type), preamble }, true, true);
      writeDwgTextBody(w, TEXT);
      w.rc(0); // version — R2010+
      w.rc(definition ? 4 : 2); // attribute type: multi-line ATTDEF / ATTRIB — R2018+
      // The embedded MTEXT's common entity data, from the entmode.
      w.bb(2); // entmode
      w.bl(0); // reactors
      w.b(1); // xdic missing
      w.b(0); // has DS data
      w.bs(256); // colour: ByLayer, no flags (ENC)
      w.bd(1); // linetype scale
      w.bb(0);
      w.bb(0);
      w.bb(0);
      w.rc(0); // shadow
      w.b(0);
      w.b(0);
      w.b(0);
      w.bs(0); // invisibility
      w.rc(0x1d); // lineweight
      // §20.4.46.
      w.bd3([10, 20, 0]);
      w.bd3([0, 0, 1]);
      w.bd3([1, 0, 0]);
      w.bd(40); // rect width
      w.bd(0); // rect height
      w.bd(2.5); // text height
      w.bs(7); // attachment
      w.bs(1); // drawing direction
      w.bd(5); // extents height
      w.bd(30); // extents width
      w.bs(1); // linespacing style
      w.bd(1); // linespacing factor
      w.b(0); // unknown
      w.bl(0); // background flags
      w.b(0); // ANNOTATIVE: no redundant fields, no columns
      // §20.4.4's multi-line tail.
      w.bs(0); // annotative data size
      w.bs(0); // unknown (73)
      w.rc(flags);
      w.b(1); // lock position
      if (definition) w.rc(0); // §20.4.5's version byte
      if (extraByte) w.rc(0x5a);
    },
    definition ? ["FIRST LINE", MTEXT, "NOTE", "Note?"] : ["FIRST LINE", MTEXT, "NOTE"],
    dwgBitRun(handles),
  );
}

describe("⛔⛔ §20.4.4's multi-line ATTDEF, by hand", () => {
  it("⛔ the text is the embedded MTEXT's, the tag and prompt the stream's, the flags read on the boundary", () => {
    const read = readDwgAttribute(handAttdef(1 | 8), true, true, true)!;
    expect(read).not.toBeNull();
    expect(read.attribute).toMatchObject({ value: "FIRST LINE", mtext: MTEXT, tag: "NOTE", prompt: "Note?", flags: 9, attributeType: 4 });
    expect(read.attribute.flagsUnread).toBeUndefined();
  });

  it("⛔ and it becomes Draft's attribute text, its two lines — as `dxfImport` makes the DXF twin's", () => {
    const read = readDwgAttribute(handAttdef(1), true, true, true)!;
    const e = dwgAttributeEntity(read.attribute, "0", () => "a") as Entity & { content: string; tag: string; attInvisible?: boolean };
    expect([e.content, e.tag, e.attInvisible]).toEqual(["FIRST LINE\nSECOND LINE", "NOTE", true]);
  });

  it("⛔ an INSERT's multi-line ATTRIB: its VALUE is the embedded MTEXT's words", () => {
    const read = readDwgAttribute(handAttdef(0, false, 0x02), true, true, true)!;
    expect(read.attribute).toMatchObject({ tag: "NOTE", prompt: "", flags: 0, attributeType: 2 });
    expect(read.attribute.flagsUnread).toBeUndefined();
    expect(dwgAttributeValue(read.attribute)).toBe("FIRST LINE\nSECOND LINE");
  });

  it("⚠ a walk that misses the boundary leaves the flags UNREAD — 0, and saying so — and the text still right", () => {
    const read = readDwgAttribute(handAttdef(15, true), true, true, true)!;
    expect(read.attribute).toMatchObject({ mtext: MTEXT, tag: "NOTE", flags: 0, flagsUnread: true });
  });
});
