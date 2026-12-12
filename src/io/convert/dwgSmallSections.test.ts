import { describe, expect, it } from "vitest";
import {
  DWG_APP_INFO_HISTORY_PREFIX,
  DWG_AUX_HEADER_NARROW_BYTES,
  DWG_AUX_HEADER_WIDE_BYTES,
  DWG_AUX_VERSION_CODES,
  DWG_OBJ_FREE_SPACE_BYTES,
  DWG_PREVIEW_BMP,
  DWG_PREVIEW_END_SENTINEL,
  DWG_PREVIEW_HEADER,
  DWG_PREVIEW_HEADER_BYTES,
  DWG_PREVIEW_PNG,
  DWG_PREVIEW_START_SENTINEL,
  DWG_REV_HISTORY_WORDS,
  DWG_SMALL_SECTIONS_NOT_WRITTEN,
  DWG_SMALL_SECTION_NAMES,
  DWG_SUMMARY_INFO_FIELDS,
  dwgAuxHeaderIsWide,
  readDwgAppInfoHistorySection,
  readDwgAppInfoSection,
  readDwgAuxHeaderSection,
  readDwgFileDepListSection,
  readDwgObjFreeSpaceSection,
  readDwgPreviewSection,
  readDwgRevHistorySection,
  readDwgSummaryInfoSection,
  readDwgTemplateSection,
  writeDwgAppInfoHistorySection,
  writeDwgAppInfoSection,
  writeDwgAuxHeaderSection,
  writeDwgFileDepListSection,
  writeDwgObjFreeSpaceSection,
  writeDwgPreviewSection,
  writeDwgRevHistorySection,
  writeDwgSummaryInfoSection,
  writeDwgTemplateSection,
} from "./dwgSmallSections";
import { describePrivate, extractPath, itPrivate, privateJson, realName } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-small-sections.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-small-sections.json")];

/**
 * ⛔⛔ **THE ORACLE IS THE REFERENCE APPLICATION'S BYTES, AND FIVE CHECKS SIT
 * OUTSIDE THAT.**
 *
 * Every section in the fixture is decoded, fed straight back into its writer and
 * compared **byte for byte** with what the reference application wrote. Nothing
 * in that comparison passes through Draft's judgement of what the bytes ought to
 * be.
 *
 * ▶ And a probe ran this module, unchanged, over every `.dwg`/`.dwt` on this
 * machine: **171 section instances across 21 files, 108,208 bytes, all
 * byte-identical.** That figure is not in this file — the drawings are not in
 * the repository — and it is why the six rows here are a SAMPLE rather than the
 * evidence.
 *
 * ## ⚠⚠ THE CIRCULARITY, NAMED
 *
 * Reader and writer share one description of each layout, so a field decoded at
 * the wrong offset and re-encoded at the same wrong offset cancels — byte
 * equality would still hold and every name would still be wrong. Five things
 * break that circle, and none of them is the round trip:
 *
 * 1. **the file header's byte at 0x11** states the AuxHeader's version field,
 *    from a part of the file `docs/formats/DWG_WRITER_GAPS.md` §2.3 lists as never read;
 * 2. **the file header's preview offset** states where the preview's image
 *    blocks are addressed from — and one drawing puts it at 109,056 where
 *    fifteen say 288 and five say 448, so it is not a constant in disguise;
 * 3. **`AcDb:ObjFreeSpace` repeats the AuxHeader's update date**, two sections
 *    with no shared field, no shared width and no shared offset;
 * 4. **`AcDb:SummaryInfo` repeats it again**, and its created date too, behind
 *    eight strings of variable length that a wrong walk would shift;
 * 5. **the DXF twins** name `$LASTSAVEDBY`, `$MEASUREMENT` and `$TDCREATE` in
 *    text, in a second format written by a second writer.
 *
 * ⚠ Check 5 is the only one that can say a STRING is in the right slot. Two
 * adjacent empty strings swapped re-encode identically and name two different
 * things; `$LASTSAVEDBY` is what puts the account name in the sixth and not the fifth.
 *
 * ## ⚠⚠ WHAT MUTATION SAID, AND WHAT IT SAID ABOUT THE OTHER INSTRUMENTS
 *
 * Eighteen mutants were run against three instruments separately — this file, a
 * whole-corpus round trip over all 21 drawings, and the external oracles with no
 * round trip at all. **This file killed 14 of the 18. The whole-corpus round
 * trip killed 11 — it is blind to three mutants this file catches**, because
 * those three move the reader and the writer together and cancel exactly.
 *
 * ⚠⚠ **The corpus is the larger sample and the weaker instrument here**, and
 * that is worth saying plainly: 108,208 bytes of byte equality cannot see a
 * field that was decoded and re-encoded at the same wrong place.
 *
 * ⚠ **Four mutants survive this file, and three of them survive everything.**
 * `DWG_REV_HISTORY_WORDS`, the free-space value count and the template's
 * measurement are **constant in all 21 files**, so nothing can distinguish a
 * carried value from a hardcoded one; they are named in the module rather than
 * counted as covered. The fourth is `title` and `subject` swapped, and the
 * blindness behind it is measured below.
 *
 * ## ⚠ WHAT THIS FILE DOES NOT COVER
 *
 * `AcDb:Security` and `AcDb:AcDsPrototype_1b`. The first is in no file in the
 * corpus, so there is no oracle; the second is a nested data store whose four
 * irregular files are precisely what a layout-only writer would get wrong. Both
 * reasons are written out in `dwgSmallSections.ts`, and
 * {@link DWG_SMALL_SECTIONS_NOT_WRITTEN} is asserted below so the boundary is a
 * value rather than a paragraph.
 */

interface Row {
  file: string;
  sha256: string;
  version: string;
  why: string;
  headerVersionByte: number;
  headerPreviewOffset: number;
  sections: Record<string, string>;
  twin?: string;
  twinSha256?: string;
  twinLastSavedBy?: string;
  twinMeasurement?: string;
  twinCreated?: string;
}

const FILES = fixture as unknown as Row[];

const bytesOf = (b64: string): Uint8Array => {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/** The first byte that differs, as a sentence, so a failure names a place. */
function firstDifference(mine: Uint8Array, refapp: Uint8Array): string | null {
  if (mine.length !== refapp.length) return `wrote ${mine.length} bytes, the reference application wrote ${refapp.length}`;
  for (let k = 0; k < refapp.length; k++) {
    if (mine[k] !== refapp[k]) {
      return (
        `byte ${k}: wrote 0x${mine[k]!.toString(16).padStart(2, "0")}, ` +
        `the reference application wrote 0x${refapp[k]!.toString(16).padStart(2, "0")}`
      );
    }
  }
  return null;
}

const section = (row: Row, name: string): Uint8Array | null => {
  const b64 = row.sections[name];
  return b64 === undefined ? null : bytesOf(b64);
};

/** Every writer, behind one signature, so the sweep below has nothing to skip. */
const ROUND_TRIPS: Record<string, (bytes: Uint8Array, version: string) => Uint8Array> = {
  "AcDb:AuxHeader": (b, v) => writeDwgAuxHeaderSection(readDwgAuxHeaderSection(b, v)),
  "AcDb:SummaryInfo": (b) => writeDwgSummaryInfoSection(readDwgSummaryInfoSection(b)),
  "AcDb:AppInfo": (b) => writeDwgAppInfoSection(readDwgAppInfoSection(b)),
  "AcDb:AppInfoHistory": (b) => writeDwgAppInfoHistorySection(readDwgAppInfoHistorySection(b)),
  "AcDb:FileDepList": (b) => writeDwgFileDepListSection(readDwgFileDepListSection(b)),
  "AcDb:ObjFreeSpace": (b) => writeDwgObjFreeSpaceSection(readDwgObjFreeSpaceSection(b)),
  "AcDb:Template": (b) => writeDwgTemplateSection(readDwgTemplateSection(b)),
  "AcDb:RevHistory": (b) => writeDwgRevHistorySection(readDwgRevHistorySection(b)),
  "AcDb:Preview": (b) => writeDwgPreviewSection(readDwgPreviewSection(b)),
};

describe("⚠ vacuity — the fixture is six drawings chosen for what each distinguishes", () => {
  itPrivate("is not an empty sweep", PRIVATE, () => {
    expect(FILES).toHaveLength(6);
    expect(FILES.map((f) => f.version).sort()).toEqual(["AC1024", "AC1027", "AC1027", "AC1027", "AC1032", "AC1032"]);
    for (const row of FILES) {
      expect(row.sha256, row.file).toMatch(/^[0-9a-f]{64}$/);
      expect(row.why.length, row.file).toBeGreaterThan(20);
    }
    // ⚠ 50 of the 54 possible section/file pairs. The four absences are the
    // point of two of the rows and are named in their own test below.
    const instances = FILES.reduce((n, r) => n + Object.keys(r.sections).length, 0);
    expect(instances, "section instances under comparison").toBe(50);
    const total = FILES.reduce(
      (n, r) => n + Object.values(r.sections).reduce((m, b) => m + bytesOf(b).length, 0),
      0,
    );
    expect(total, "the corpus under comparison").toBe(55_282);
  });

  itPrivate("⚠⚠ carries the SHORT and ABSENT cases, which is what makes it evidence", PRIVATE, () => {
    // ⚠⚠ A fixture of six typical drawings would confirm a wrong hypothesis at
    // 100%. Each of these is the ONLY file in the corpus that says its thing.
    const byFile = new Map(FILES.map((r) => [r.file, r]));

    const arrow = byFile.get("blocks/AMALGATIVE_Arrow.dwg")!;
    expect(arrow.sections["AcDb:SummaryInfo"], "the short case carries no summary").toBeUndefined();

    const basement = byFile.get("basement.dwg")!;
    expect(basement.sections["AcDb:FileDepList"], "the AC1032 drawing has no dependency list").toBeUndefined();

    const template = byFile.get("Amalagtive_template.dwt")!;
    expect(section(template, "AcDb:Template")!.length, "the only non-empty description").toBe(44);
    for (const row of FILES) {
      if (row === template) continue;
      expect(section(row, "AcDb:Template")!.length, row.file).toBe(6);
    }

    const wide = byFile.get("title blocks/X-TBLK-24x36.dwg")!;
    expect(wide.headerPreviewOffset, "the offset that is neither 288 nor 448").toBe(109_056);
  });

  it("names the two sections nothing here writes", () => {
    // ⚠ The boundary as a value. Widening this list without widening the module
    // is the failure this asserts against.
    expect([...DWG_SMALL_SECTIONS_NOT_WRITTEN]).toEqual(["AcDb:Security", "AcDb:AcDsPrototype_1b"]);
    expect(DWG_SMALL_SECTION_NAMES).toHaveLength(9);
    for (const name of DWG_SMALL_SECTION_NAMES) expect(Object.keys(ROUND_TRIPS)).toContain(name);
  });
});

describePrivate("⛔⛔ the reference application's bytes, re-encoded", PRIVATE, () => {
  for (const row of FILES) {
    for (const name of DWG_SMALL_SECTION_NAMES) {
      const bytes = section(row, name);
      if (bytes === null) continue;
      it(`${row.file} — ${name}, ${bytes.length} bytes`, () => {
        const mine = ROUND_TRIPS[name](bytes, row.version);
        expect(firstDifference(mine, bytes), `${row.file} ${name}`).toBeNull();
      });
    }
  }
});

describePrivate("⚠⚠ the four oracles that are not the round trip", PRIVATE, () => {
  it("the AuxHeader's version is the file header's byte at 0x11 — 6 of 6", () => {
    let checked = 0;
    for (const row of FILES) {
      const aux = readDwgAuxHeaderSection(section(row, "AcDb:AuxHeader")!, row.version);
      // ⚠⚠ `headerVersionByte` comes out of the file header, which this module
      // never touches. A section walked from the wrong offset cannot agree with
      // it by construction.
      expect(aux.version, row.file).toBe(row.headerVersionByte);
      checked++;
    }
    expect(checked).toBe(6);
  });

  it("⚠ and the version field does NOT have to be the file's own generation", () => {
    // ⚠⚠ Two of the six disagree, and both point UP: an AC1024 drawing whose
    // AuxHeader says 31, and an AC1027 whose AuxHeader says 33. That is what
    // proves the width gate is the FILE's version string and not the field —
    // the AC1027 file reporting 33 is still 123 bytes long.
    const disagree = FILES.filter((r) => DWG_AUX_VERSION_CODES[r.version] !== r.headerVersionByte);
    expect(disagree.map((r) => `${r.file} ${r.version}/${r.headerVersionByte}`)).toEqual([
      realName("6200-004 GUEST ROOM.dwg AC1024/31"),
      "blocks/AMALGATIVE DETAIL layers.dwg AC1027/33",
    ]);
    const odd = disagree.find((r) => r.version === "AC1027")!;
    expect(section(odd, "AcDb:AuxHeader")!.length).toBe(DWG_AUX_HEADER_NARROW_BYTES);
    expect(readDwgAuxHeaderSection(section(odd, "AcDb:AuxHeader")!, odd.version).wide).toBe(false);
  });

  it("the preview's image blocks are addressed from the file header's preview offset — 6 of 6", () => {
    let checked = 0;
    for (const row of FILES) {
      const preview = readDwgPreviewSection(section(row, "AcDb:Preview")!);
      expect(preview.at, row.file).toBe(row.headerPreviewOffset);
      checked++;
    }
    expect(checked).toBe(6);
    // ⚠ And the offsets are not one constant wearing a disguise.
    expect(new Set(FILES.map((r) => r.headerPreviewOffset)).size).toBeGreaterThan(1);
  });

  it("ObjFreeSpace repeats the AuxHeader's update date — 6 of 6", () => {
    let checked = 0;
    for (const row of FILES) {
      const aux = readDwgAuxHeaderSection(section(row, "AcDb:AuxHeader")!, row.version);
      const space = readDwgObjFreeSpaceSection(section(row, "AcDb:ObjFreeSpace")!);
      expect(space.updated, row.file).toEqual(aux.updated);
      checked++;
    }
    expect(checked).toBe(6);
    // ⚠ A date that was zero in every file would agree trivially. None is.
    for (const row of FILES) {
      const space = readDwgObjFreeSpaceSection(section(row, "AcDb:ObjFreeSpace")!);
      expect(space.updated.day, row.file).toBeGreaterThan(2_400_000);
      expect(space.updated.milliseconds, row.file).toBeGreaterThan(0);
      expect(space.updated.milliseconds, row.file).toBeLessThan(86_400_000);
    }
  });

  it("SummaryInfo repeats both dates — 5 of the 5 that have one", () => {
    let checked = 0;
    for (const row of FILES) {
      const bytes = section(row, "AcDb:SummaryInfo");
      if (bytes === null) continue;
      const aux = readDwgAuxHeaderSection(section(row, "AcDb:AuxHeader")!, row.version);
      const summary = readDwgSummaryInfoSection(bytes);
      // ⚠⚠ Eight variable-length strings sit in front of these two fields. A
      // walk that mis-counted any one of them would land somewhere else, and
      // this is the check that says it did not.
      expect(summary.created, row.file).toEqual(aux.created);
      expect(summary.updated, row.file).toEqual(aux.updated);
      checked++;
    }
    expect(checked).toBe(5);
  });
});

describePrivate("⚠⚠ the DXF twins — a second format, on the strings a byte comparison cannot place", PRIVATE, () => {
  const twinned = FILES.filter((r) => r.twin);

  it("three of the six carry a twin", () => {
    expect(twinned).toHaveLength(3);
    for (const row of twinned) expect(row.twinSha256, row.file).toMatch(/^[0-9a-f]{64}$/);
  });

  it("⚠⚠ $LASTSAVEDBY names the SIXTH summary string, not the fifth", () => {
    // ⚠⚠ Every drawing in the corpus leaves seven of the eight strings empty
    // and puts exactly one name in the sixth. That places the slot only if
    // something outside says a last-saved-by exists at all — and `$LASTSAVEDBY`
    // is the only header variable in the twin that names a person.
    for (const row of FILES) {
      const bytes = section(row, "AcDb:SummaryInfo");
      if (bytes === null) continue;
      const summary = readDwgSummaryInfoSection(bytes);
      expect([summary.title, summary.subject, summary.author, summary.keywords, summary.comments], row.file).toEqual([
        "",
        "",
        "",
        "",
        "",
      ]);
      expect([summary.revisionNumber, summary.hyperlinkBase], row.file).toEqual(["", ""]);
      expect(summary.lastSavedBy.length, row.file).toBeGreaterThan(0);
    }
    // ⚠⚠ And ONE of the three twinned pairs agrees exactly. The other two do
    // NOT, and that is pinned rather than tolerated: `$LASTSAVEDBY` is rewritten
    // on every save, the twins are later exports, and two of them were made
    // under a different account name. A tolerance here would have hidden the
    // day a real decode started returning the wrong slot.
    //
    // ⚠ The names are a person's account names, so the source pins their SHAPE
    // rather than spelling them (the open-source pass, 2026-10-18): the three
    // twins carry one name; the drawings carry three different ones, of 4, 5 and
    // 5 characters, the last capitalised; and only the first agrees with its twin.
    // A wrong slot reads "" (the five above) or another pair's name, and fails.
    const pairs = twinned
      .filter((r) => r.sections["AcDb:SummaryInfo"])
      .map((r) => [readDwgSummaryInfoSection(section(r, "AcDb:SummaryInfo")!).lastSavedBy, r.twinLastSavedBy!]);
    expect(pairs).toHaveLength(3);
    expect(new Set(pairs.map(([, twin]) => twin)).size, "the twins were all exported under ONE name").toBe(1);
    expect(new Set(pairs.map(([mine]) => mine)).size, "the drawings carry three DIFFERENT names").toBe(3);
    expect(pairs.map(([mine, twin]) => mine === twin)).toEqual([true, false, false]);
    expect(pairs.map(([mine]) => mine!.length)).toEqual([4, 5, 5]);
    expect(pairs.map(([mine]) => /^[A-Z]/.test(mine!))).toEqual([false, false, true]);
    expect(pairs.filter(([mine, twin]) => mine === twin)).toHaveLength(1);
  });

  it("⚠⚠ and 21 of the 28 string pairs are beyond ANY oracle here", () => {
    // ⚠⚠ The blind spot as a number rather than a caveat. Seven of the eight
    // summary strings are empty in every drawing, so of the 28 unordered pairs
    // of slots, 21 hold equal values and swapping either of them changes no
    // byte and contradicts no twin. `$LASTSAVEDBY` reaches the seven pairs that
    // involve the sixth slot; the other 21 are not covered by anything, and
    // saying so is the point of this test.
    for (const row of FILES) {
      const bytes = section(row, "AcDb:SummaryInfo");
      if (bytes === null) continue;
      const summary = readDwgSummaryInfoSection(bytes);
      const values = DWG_SUMMARY_INFO_FIELDS.map((f) => summary[f]);
      let equal = 0;
      for (let a = 0; a < values.length; a++) {
        for (let b = a + 1; b < values.length; b++) if (values[a] === values[b]) equal++;
      }
      expect(equal, row.file).toBe(21);
    }
  });

  it("$MEASUREMENT names the template's trailing short", () => {
    for (const row of twinned) {
      const template = readDwgTemplateSection(section(row, "AcDb:Template")!);
      expect(String(template.measurement), row.file).toBe(row.twinMeasurement);
    }
    // ⚠ All three are 0, so this places the field and cannot distinguish 0 from
    // a constant. Said out loud rather than counted as a stronger result.
    expect(new Set(twinned.map((r) => r.twinMeasurement))).toEqual(new Set(["0"]));
  });

  it("⚠ $TDCREATE agrees to the DAY, and the fraction is a whole number of hours out", () => {
    // ⚠⚠ The twins are LATER exports of the same drawings, and the template's
    // twin is a different drawing altogether, so two of the three are the ones
    // that can be checked. Both agree on the Julian DAY, and both fractions
    // differ by exactly 7 and 8 hours — the drawings are Pacific and one export
    // crossed into daylight time. A field read four bytes early would not be a
    // whole number of hours out; it would be nonsense.
    const hours: number[] = [];
    for (const row of twinned) {
      const aux = readDwgAuxHeaderSection(section(row, "AcDb:AuxHeader")!, row.version);
      const twin = Number(row.twinCreated);
      if (Math.trunc(twin) !== aux.created.day) continue;
      const mine = aux.created.day + aux.created.milliseconds / 86_400_000;
      hours.push(Math.round((mine - twin) * 24));
    }
    expect(hours).toEqual([7, 8]);
  });
});

describePrivate("⚠ the shapes the corpus fixes, and the ones it does not", PRIVATE, () => {
  it("AcDb:RevHistory is the same sixteen bytes everywhere", () => {
    for (const row of FILES) {
      const history = readDwgRevHistorySection(section(row, "AcDb:RevHistory")!);
      expect(history.words, row.file).toEqual(DWG_REV_HISTORY_WORDS);
    }
    // ⚠ Constant in the corpus, and §18 says more words may follow, so the
    // reader takes a length rather than four.
    expect(readDwgRevHistorySection(new Uint8Array(20)).words).toHaveLength(5);
    expect(() => readDwgRevHistorySection(new Uint8Array(18))).toThrow(/whole words/);
  });

  it("AcDb:ObjFreeSpace is 89 bytes and eight 64-bit values", () => {
    for (const row of FILES) {
      const bytes = section(row, "AcDb:ObjFreeSpace")!;
      expect(bytes.length, row.file).toBe(DWG_OBJ_FREE_SPACE_BYTES);
      const space = readDwgObjFreeSpaceSection(bytes);
      expect(space.valueCount, row.file).toBe(4);
      expect(space.values, row.file).toEqual([0x32, 0, 0x64, 0, 0x200, 0, 0xffffffff, 0]);
      expect(space.objects, row.file).toBeGreaterThan(0);
    }
    // ⚠⚠ The opening word is zero in 20 of the 21 files, and the one that is not
    // is in this fixture. A writer that treated it as a constant would corrupt
    // that drawing and pass everywhere else.
    const nonZero = FILES.filter((r) => readDwgObjFreeSpaceSection(section(r, "AcDb:ObjFreeSpace")!).unknown !== 0);
    expect(nonZero.map((r) => r.file)).toEqual(["title blocks/X-TBLK-24x36.dwg"]);
    expect(readDwgObjFreeSpaceSection(section(nonZero[0], "AcDb:ObjFreeSpace")!).unknown).toBe(8023);
  });

  it("⚠⚠ the AppInfo entry count is NOT the fixed sequence §16.2 writes out", () => {
    const counts = FILES.map((r) => readDwgAppInfoSection(section(r, "AcDb:AppInfo")!).entries.length);
    // ⚠ Two values in six files. Folding this into a constant reproduces some
    // of the corpus exactly and corrupts the rest — the shape the gaps survey
    // opens by warning about.
    expect(new Set(counts).size).toBeGreaterThan(1);
    for (const row of FILES) {
      const info = readDwgAppInfoSection(section(row, "AcDb:AppInfo")!);
      expect(info.unknown, row.file).toBe(3);
      expect(info.name, row.file).toBe("AppInfoDataList");
      for (const entry of info.entries) expect(entry.checksum.length, row.file).toBe(16);
    }
  });

  it("AcDb:AppInfoHistory is the same layout behind a 32-byte prefix", () => {
    for (const row of FILES) {
      const history = readDwgAppInfoHistorySection(section(row, "AcDb:AppInfoHistory")!);
      expect([...history.prefix], row.file).toEqual([...DWG_APP_INFO_HISTORY_PREFIX]);
      // ⚠ The leading long is 3 in every AppInfo and 0 in every history, which
      // is the one field that tells the two sections apart from inside.
      expect(history.unknown, row.file).toBe(0);
      expect(history.name, row.file).toBe("AppInfoDataList");
    }
  });

  it("⚠⚠ twenty of twenty-one previews use a code §14.2 does not list", () => {
    const codes = new Map<number, string[]>();
    for (const row of FILES) {
      const preview = readDwgPreviewSection(section(row, "AcDb:Preview")!);
      expect(preview.blocks[0].code, row.file).toBe(DWG_PREVIEW_HEADER);
      expect(preview.blocks[0].data.length, row.file).toBe(DWG_PREVIEW_HEADER_BYTES);
      expect(preview.blocks, row.file).toHaveLength(2);
      const code = preview.blocks[1].code;
      if (!codes.has(code)) codes.set(code, []);
      codes.get(code)!.push(row.file);
    }
    // ⚠ Code 6 is a PNG; the ONE file that writes §14.2's code 2 is the AC1024
    // drawing, and it is in this fixture for exactly that reason.
    expect(codes.get(DWG_PREVIEW_BMP)).toEqual([realName("6200-004 GUEST ROOM.dwg")]);
    expect(codes.get(DWG_PREVIEW_PNG)).toHaveLength(5);
    const bmp = FILES.find((r) => r.file === realName("6200-004 GUEST ROOM.dwg"))!;
    const png = FILES.find((r) => r.file === "basement.dwg")!;
    // ⚠ Not a claim about our decode: these are the formats' own magic bytes.
    expect([...readDwgPreviewSection(section(png, "AcDb:Preview")!).blocks[1].data.slice(1, 4)]).toEqual([
      0x50, 0x4e, 0x47,
    ]);
    expect([...readDwgPreviewSection(section(bmp, "AcDb:Preview")!).blocks[1].data.slice(0, 2)]).toEqual([0x28, 0x00]);
  });

  it("the FileDepList feature names are the documented four plus one the corpus adds", () => {
    const seen = new Set<string>();
    let lists = 0;
    for (const row of FILES) {
      const bytes = section(row, "AcDb:FileDepList");
      if (bytes === null) continue;
      lists++;
      const list = readDwgFileDepListSection(bytes);
      for (const feature of list.features) seen.add(feature);
      for (const file of list.files) {
        expect(file.feature, row.file).toBeLessThan(list.features.length);
        expect(file.fingerprint, row.file).toBe("");
      }
    }
    expect(lists).toBe(3);
    // ⚠ §17 lists Acad:XRef, Acad:Image, Acad:PlotConfig and Acad:Text. The
    // corpus never writes the first two and does write a fifth.
    expect([...seen].sort()).toEqual(["Acad:PlotConfig", "Acad:PlotStyle", "Acad:Text"]);
  });
});

describe("⚠ the refusals", () => {
  itPrivate("refuses an AuxHeader whose length and version disagree", PRIVATE, () => {
    const narrow = FILES.find((r) => r.version === "AC1024")!;
    const bytes = section(narrow, "AcDb:AuxHeader")!;
    expect(bytes.length).toBe(DWG_AUX_HEADER_NARROW_BYTES);
    // ⚠⚠ The failure with no symptom: read the narrow form as the wide one and
    // every field past the maintenance version decodes to a plausible number.
    expect(() => readDwgAuxHeaderSection(bytes, "AC1032")).toThrow(/129 bytes/);
    expect(DWG_AUX_HEADER_WIDE_BYTES - DWG_AUX_HEADER_NARROW_BYTES).toBe(6);
  });

  it("refuses a version whose AuxHeader width has never been measured", () => {
    expect(dwgAuxHeaderIsWide("AC1032")).toBe(true);
    expect(dwgAuxHeaderIsWide("AC1027")).toBe(false);
    expect(() => dwgAuxHeaderIsWide("AC1018")).toThrow(/measured/);
  });

  itPrivate("refuses a preview whose sentinels or table do not hold", PRIVATE, () => {
    const row = FILES[0];
    const bytes = section(row, "AcDb:Preview")!;
    const bad = new Uint8Array(bytes);
    bad[0] ^= 0xff;
    expect(() => readDwgPreviewSection(bad)).toThrow(/start sentinel/);
    const tail = new Uint8Array(bytes);
    tail[tail.length - 1] ^= 0xff;
    expect(() => readDwgPreviewSection(tail)).toThrow(/end sentinel/);
    // ⚠ And the declared size is checked against what the blocks actually
    // occupy, which is the field a wrong sentinel arithmetic lands in.
    const size = new Uint8Array(bytes);
    size[16] = (size[16] + 1) & 0xff;
    expect(() => readDwgPreviewSection(size)).toThrow(/declares/);
    expect([...DWG_PREVIEW_START_SENTINEL]).toHaveLength(16);
    expect([...DWG_PREVIEW_END_SENTINEL]).toHaveLength(16);
  });

  itPrivate("refuses a dependency naming a feature past the end of the list", PRIVATE, () => {
    const row = FILES.find((r) => r.sections["AcDb:FileDepList"])!;
    const list = readDwgFileDepListSection(section(row, "AcDb:FileDepList")!);
    expect(() =>
      writeDwgFileDepListSection({
        ...list,
        files: list.files.map((f) => ({ ...f, feature: list.features.length })),
      }),
    ).toThrow(/names feature/);
  });

  itPrivate("refuses a counted string with no terminator, and a checksum of the wrong width", PRIVATE, () => {
    // ⚠ `02 00` claims two code units and supplies two non-zero ones. A reader
    // that trusted the count would hand back a string with a stray character
    // and stay in step, which is the quiet version of this failure.
    expect(() => readDwgTemplateSection(new Uint8Array([2, 0, 0x41, 0, 0x42, 0, 0, 0]))).toThrow(/terminator/);
    expect(() => readDwgTemplateSection(new Uint8Array([0, 0, 0, 0]))).toThrow(/terminator/);
    const info = readDwgAppInfoSection(section(FILES[0], "AcDb:AppInfo")!);
    expect(() =>
      writeDwgAppInfoSection({ ...info, entries: [{ checksum: new Uint8Array(15), value: "x" }] }),
    ).toThrow(/sixteen bytes/);
  });

  itPrivate("refuses a preview with no file offset to address its blocks from", PRIVATE, () => {
    const preview = readDwgPreviewSection(section(FILES[0], "AcDb:Preview")!);
    expect(() => writeDwgPreviewSection({ ...preview, at: -1 })).toThrow(/file offset/);
    expect(() => writeDwgPreviewSection({ at: 0x100, blocks: [] })).toThrow(/at least one block/);
  });

  itPrivate("⚠ the preview moves when the container moves it, and nothing else changes", PRIVATE, () => {
    // ⚠⚠ This is the one field in the nine that a caller must supply from
    // outside, so it gets its own demonstration: the same blocks at a different
    // address produce a different section, differing only in the table.
    const preview = readDwgPreviewSection(section(FILES[0], "AcDb:Preview")!);
    const moved = writeDwgPreviewSection({ ...preview, at: preview.at + 0x20 });
    const here = writeDwgPreviewSection(preview);
    expect(moved.length).toBe(here.length);
    expect(readDwgPreviewSection(moved).at).toBe(preview.at + 0x20);
    let differences = 0;
    for (let k = 0; k < here.length; k++) if (here[k] !== moved[k]) differences++;
    // ⚠ Three bytes, not two: the header block's address is 487 and 487 + 0x20
    // carries into its second byte, while the image block's 567 does not. The
    // count is asserted because it says the two recorded addresses BOTH moved —
    // a writer that shifted only the first would differ by one byte here and
    // produce a preview whose image starts inside its own header.
    expect(differences).toBe(3);
  });
});
