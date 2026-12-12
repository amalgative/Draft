import { expect, it } from "vitest";
import { dwgObjectCrcBytes } from "./convert/dwgObjectCrc";
import { DWG_DIMSTYLE_FIELDS, readDwgDimStyle, type DwgDimStyle, type DwgDimStyleValue } from "./convert/dwg";
import { writeDwgDimStyle, type DwgWriteDimStyle } from "./dwgObjectWriters";
import { DWG_STANDARD_DIMSTYLE } from "./dwgExportDimensions";
import { describePrivate, extractPath, privateJson, realName } from "../testing/privateFixtures";
const fixture = privateJson("dwg-dimstyles-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-dimstyles-real.json")];

/**
 * ⛔⛔⛔ **EVERY DIMSTYLE IN TWENTY-ONE REAL DRAWINGS — 94 RECORDS — READ, AND
 * WRITTEN BACK BIT FOR BIT.**
 *
 * | version | files | records |
 * |---|---|---|
 * | AC1024 | 1 | 6 |
 * | AC1027 | 18 | 69 |
 * | AC1032 | 2 | 19 |
 *
 * ## THREE ORACLES, NONE OF THEM DRAFT'S
 *
 * 1. **§20.1's completeness boundary.** `readDwgDimStyle`'s traversal has to
 *    end exactly where the string stream begins, and the stream has to hold
 *    exactly five strings. A field skipped, invented or mis-sized lands
 *    elsewhere — that is how §20.4.68's `Xdep` bit and its `BS` colours were
 *    refuted (see `DWG_DIMSTYLE_FIELDS`).
 * 2. **The reference application's bytes.** Each record, decoded and handed
 *    to `writeDwgDimStyle`, must come back identical — body and CRC.
 * 3. **The reference application's DXF of the same drawing.** The three twins
 *    list each style's variables by group code, and only those that differ from
 *    its defaults; the twins' `Standard` records list none. So every decoded
 *    value must equal the twin's where the twin has one and `Standard`'s where
 *    it does not — 25 records, every group.
 *
 * ⚠ A reader and a writer sharing `DWG_DIMSTYLE_FIELDS` cannot disagree about
 * the order with each other; oracles 1 and 3 are what say the order is the
 * reference application's.
 */

interface FixtureItem {
  handle: number;
  at: number;
  length: number;
}
interface FixtureFile {
  file: string;
  version: string;
  items: FixtureItem[];
  blob: string;
  twin: string | null;
  twinDimStyles: Record<string, Record<string, string>> | null;
}
const F = fixture as unknown as { total: number; files: FixtureFile[] };

/** ⚠ `atob`, not `Buffer` — this tsconfig has no `@types/node`. */
const blobOf = (f: FixtureFile): Uint8Array => {
  const bin = atob(f.blob);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const r2013Of = (v: string) => v === "AC1027" || v === "AC1032";

interface Record_ {
  file: FixtureFile;
  item: FixtureItem;
  body: Uint8Array;
  crc: Uint8Array;
  read: NonNullable<ReturnType<typeof readDwgDimStyle>>;
}
// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
const RECORDS: Record_[] = (fixture === undefined ? [] : F.files).flatMap((file) => {
  const blob = blobOf(file);
  return file.items.map((item) => {
    const body = blob.subarray(item.at, item.at + item.length);
    const read = readDwgDimStyle(body, true, r2013Of(file.version));
    if (!read) throw new Error(`${file.file} ${item.handle.toString(16)} did not read`);
    return { file, item, body, crc: blob.subarray(item.at + item.length, item.at + item.length + 2), read };
  });
});

/** The decoded record as the writer's input — nothing chosen, everything carried. */
function writerInputOf(handle: number, d: DwgDimStyle): DwgWriteDimStyle {
  return {
    head: {
      handle,
      eed: d.eed.map((e) => ({ appHandleCode: e.app.code, appHandle: e.app.value, data: e.data })),
      reactors: d.refs.reactors.length,
      xdicMissing: d.xdicMissing,
      r2013Bit: d.r2013Bit,
    },
    owner: d.refs.control,
    reactorRefs: d.refs.reactors,
    xdic: d.refs.xdic,
    name: d.name,
    xrefIndexRaw: d.xrefIndexRaw,
    values: d.values,
    post: d.post,
    altPost: d.altPost,
    altMzs: d.altMzs,
    mzs: d.mzs,
    xrefBlock: d.refs.xrefBlock,
    DIMTXSTY: d.refs.DIMTXSTY,
    DIMLDRBLK: d.refs.DIMLDRBLK,
    DIMBLK: d.refs.DIMBLK,
    DIMBLK1: d.refs.DIMBLK1,
    DIMBLK2: d.refs.DIMBLK2,
    DIMLTYPE: d.refs.DIMLTYPE,
    DIMLTEX1: d.refs.DIMLTEX1,
    DIMLTEX2: d.refs.DIMLTEX2,
  };
}

describePrivate("⛔⛔ the corpus's DIMSTYLE records — what the fixture holds", PRIVATE, () => {
  it("94 records, 21 drawings, three versions — the census, not a sample", () => {
    expect(F.total).toBe(94);
    expect(F.files).toHaveLength(21);
    expect(RECORDS).toHaveLength(94);
    const byVersion: Record<string, number> = {};
    for (const r of RECORDS) byVersion[r.file.version] = (byVersion[r.file.version] ?? 0) + 1;
    expect(byVersion).toEqual({ AC1024: 6, AC1027: 69, AC1032: 19 });
  });

  it("every record's own handle is the one the object map gave it", () => {
    for (const r of RECORDS) expect(r.read.handle).toBe(r.item.handle);
  });
});

describePrivate("⛔⛔ §20.1's completeness boundary — 94 of 94", PRIVATE, () => {
  it("the data stream ends EXACTLY where the string stream begins, on every record", () => {
    const missed = RECORDS.filter((r) => r.read.dataEnd !== r.read.stringStart);
    expect(missed.map((r) => `${r.file.file}:${r.item.handle.toString(16)}`)).toEqual([]);
  });

  it("⚠ and the traversal is not merely the right LENGTH: the names are real names, 94 of 94", () => {
    const names = new Set(RECORDS.map((r) => r.read.dimStyle.name));
    expect([...names].sort()).toEqual([
      "Amalgative Dim",
      "Amalgative Dim 11x17",
      "Amalgative Dim Inches",
      "Amalgative Dim Inches 11x17",
      "Annotative",
      "CZ Dim",
      "CZ Dim 11x17",
      "CZ Dim Inches",
      "CZ Dim Inches 11x17",
      "Standard",
    ]);
  });
});

describePrivate("⛔⛔⛔ every DIMSTYLE re-encoded through writeDwgDimStyle, bit for bit", PRIVATE, () => {
  for (const file of F.files) {
    it(`⛔ ${file.file} (${file.version}) — all ${file.items.length}`, () => {
      for (const r of RECORDS.filter((x) => x.file === file)) {
        const written = writeDwgDimStyle(writerInputOf(r.item.handle, r.read.dimStyle), r2013Of(file.version));
        expect(hex(written), `${file.file} ${r.item.handle.toString(16)} ${r.read.dimStyle.name}`).toBe(hex(r.body));
        expect(hex(dwgObjectCrcBytes(written))).toBe(hex(r.crc));
      }
    });
  }
});

/** A twin group value → the decoded value's spelling, per kind. */
function twinAgrees(kind: string, decoded: DwgDimStyleValue, twin: string): boolean {
  if (kind === "CMC") {
    const rgb = (decoded as { rgb: number }).rgb >>> 0;
    const aci = Number(twin);
    // ⚠ §2.11's markers: 0xC0 ByLayer, 0xC1 ByBlock, 0xC3 an ACI index in the low byte.
    const expected = aci === 256 ? 0xc0000000 : aci === 0 ? 0xc1000000 : (0xc3000000 | aci) >>> 0;
    return rgb === expected;
  }
  return Math.abs((decoded as number) - Number(twin)) < 1e-12;
}

describePrivate("⛔⛔ the reference application's own DXF of the same three drawings agrees, every group of 25 styles", PRIVATE, () => {
  const twinned = RECORDS.filter((r) => r.file.twinDimStyles);
  const standard = RECORDS.find((r) => r.read.dimStyle.name === "Standard")!;

  it("25 twinned records, and every one of them is in its twin", () => {
    expect(twinned).toHaveLength(25);
    for (const r of twinned) expect(r.file.twinDimStyles![r.item.handle.toString(16)], r.read.dimStyle.name).toBeDefined();
  });

  it("⚠ the twins' Standard lists nothing but its name, flags and text style — so it IS the defaults", () => {
    for (const r of twinned.filter((x) => x.read.dimStyle.name === "Standard")) {
      expect(Object.keys(r.file.twinDimStyles![r.item.handle.toString(16)]!).sort()).toEqual(["2", "340", "70"]);
    }
  });

  it("⛔ every variable: the twin's value where it writes one, Standard's where it does not", () => {
    const disagreements: string[] = [];
    let compared = 0;
    for (const r of twinned) {
      const twin = r.file.twinDimStyles![r.item.handle.toString(16)]!;
      for (const [name, kind, group] of DWG_DIMSTYLE_FIELDS) {
        if (group === 0) continue;
        const decoded = r.read.dimStyle.values[name]!;
        const ok =
          twin[group] !== undefined
            ? twinAgrees(kind, decoded, twin[group]!)
            : JSON.stringify(decoded) === JSON.stringify(standard.read.dimStyle.values[name]);
        compared++;
        if (!ok) disagreements.push(`${r.read.dimStyle.name} ${name}: ${JSON.stringify(decoded)} vs ${twin[group] ?? "default"}`);
      }
      expect(r.read.dimStyle.name).toBe(twin[2]);
      expect(r.read.dimStyle.post).toBe(twin[3] ?? "");
      expect(r.read.dimStyle.altPost).toBe(twin[4] ?? "");
    }
    expect(disagreements).toEqual([]);
    expect(compared).toBe(25 * DWG_DIMSTYLE_FIELDS.filter(([, , g]) => g !== 0).length);
  });

  it("⛔ the handles: 340's text style and 341–347's blocks and linetypes are the twin's", () => {
    const slots = [
      [340, "DIMTXSTY"],
      [341, "DIMLDRBLK"],
      [342, "DIMBLK"],
      [343, "DIMBLK1"],
      [344, "DIMBLK2"],
      [345, "DIMLTYPE"],
      [346, "DIMLTEX1"],
      [347, "DIMLTEX2"],
    ] as const;
    for (const r of twinned) {
      const twin = r.file.twinDimStyles![r.item.handle.toString(16)]!;
      for (const [group, slot] of slots) {
        const ref = r.read.dimStyle.refs[slot];
        // ⚠ Code 5, a hard pointer spelled absolutely — every slot of every record.
        expect(ref.code, `${r.read.dimStyle.name} ${slot}`).toBe(5);
        expect(ref.value.toString(16), `${r.read.dimStyle.name} ${slot}`).toBe((twin[group] ?? "0").toLowerCase());
      }
    }
  });
});

describePrivate("⛔⛔ the reference application's Standard — three records, one set of values, and the writer's copy of it", PRIVATE, () => {
  const standards = RECORDS.filter((r) => r.read.dimStyle.name === "Standard");

  it("⛔ the three agree on every variable, 3 of 3", () => {
    expect(standards.map((r) => r.file.file).sort()).toEqual([
      realName("6200-004 GUEST ROOM.dwg"),
      "Amalagtive_template.dwt",
      "basement.dwg",
    ]);
    for (const r of standards.slice(1)) expect(r.read.dimStyle.values).toEqual(standards[0]!.read.dimStyle.values);
  });

  it("⛔⛔ and they are the reference application's documented imperial defaults — an anchor outside this reader", () => {
    // ⚠ The reference application's published defaults for a drawing started in
    // inches: arrows, text and extension beyond the line 0.18, offset 1/16,
    // baseline increment 0.38, centre mark and gap 0.09. A reader that swapped
    // two of these variables would decode them swapped HERE, where the twins
    // cannot help: their Standard records list none of them.
    const v = standards[0]!.read.dimStyle.values;
    expect([v.DIMASZ, v.DIMTXT, v.DIMEXE, v.DIMEXO, v.DIMDLI, v.DIMCEN, v.DIMGAP]).toEqual([
      0.18, 0.18, 0.18, 0.0625, 0.38, 0.09, 0.09,
    ]);
    expect([v.DIMSCALE, v.DIMLFAC, v.DIMTFAC, v.DIMALTF, v.DIMDEC, v.DIMLUNIT, v.DIMTIH, v.DIMTOH]).toEqual([
      1, 1, 1, 25.4, 4, 2, 1, 1,
    ]);
  });

  it("⛔⛔ DWG_STANDARD_DIMSTYLE is those records, variable for variable", () => {
    for (const [name] of DWG_DIMSTYLE_FIELDS) {
      const real = standards[0]!.read.dimStyle.values[name]!;
      const mine = DWG_STANDARD_DIMSTYLE[name]!;
      if (typeof real === "object") {
        expect({ ...(mine as object), rgb: (mine as { rgb: number }).rgb >>> 0 }, name).toEqual({ ...real, rgb: real.rgb >>> 0 });
      } else {
        expect(mine, name).toBe(real);
      }
    }
  });
});

describePrivate("⛔ writeDwgDimStyle refuses what would silently shift a record", PRIVATE, () => {
  const base = writerInputOf(RECORDS[0]!.item.handle, RECORDS[0]!.read.dimStyle);
  const without = (name: string) => {
    const values = { ...base.values };
    delete values[name];
    return values;
  };
  it("a missing variable — every one after it would move", () => {
    // ⚠ The guard's OWN sentence: without it the kind check below still throws,
    // naming DIMGAP a BD — a mutant that deleted this guard survived `/DIMGAP/`.
    expect(() => writeDwgDimStyle({ ...base, values: without("DIMGAP") }, true)).toThrow(/has no DIMGAP; every variable is stored/);
  });
  /**
   * ⚠⚠ **The nine references in their order, which no real record can check**:
   * `DIMBLK1` and `DIMBLK2` are null on all 94, so swapping them writes the
   * same bits — a mutant did, and survived every re-encoding. Distinct values
   * written and read back, by a reader whose order is the twins' (340–347).
   */
  it("⛔ the nine references go out in §20.4.68's order — distinct values, read back", () => {
    const refs = {
      xrefBlock: { code: 5, value: 0x21 },
      DIMTXSTY: { code: 5, value: 0x22 },
      DIMLDRBLK: { code: 5, value: 0x23 },
      DIMBLK: { code: 5, value: 0x24 },
      DIMBLK1: { code: 5, value: 0x25 },
      DIMBLK2: { code: 5, value: 0x26 },
      DIMLTYPE: { code: 5, value: 0x27 },
      DIMLTEX1: { code: 5, value: 0x28 },
      DIMLTEX2: { code: 5, value: 0x29 },
    };
    const back = readDwgDimStyle(writeDwgDimStyle({ ...base, ...refs }, true), true, true)!.dimStyle.refs;
    for (const [slot, ref] of Object.entries(refs)) expect(back[slot as keyof typeof refs], slot).toEqual(ref);
  });
  it("a variable §20.4.68 does not have", () => {
    expect(() => writeDwgDimStyle({ ...base, values: { ...base.values, DIMNOPE: 1 } }, true)).toThrow(/DIMNOPE/);
  });
  it("a colour whose flags announce names nothing here has measured", () => {
    const values = { ...base.values, DIMCLRD: { index: 0, rgb: 0xc1000000, flags: 1 } };
    expect(() => writeDwgDimStyle({ ...base, values }, true)).toThrow(/DIMCLRD/);
  });
  it("a bit that is not 0 or 1, and a number where a colour goes", () => {
    expect(() => writeDwgDimStyle({ ...base, values: { ...base.values, DIMTIH: 2 } }, true)).toThrow(/DIMTIH/);
    expect(() => writeDwgDimStyle({ ...base, values: { ...base.values, DIMCLRT: 7 } }, true)).toThrow(/DIMCLRT/);
  });
});
