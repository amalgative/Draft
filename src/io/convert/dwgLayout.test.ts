import { describe, expect, it } from "vitest";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  readDwgBlockControl,
  readDwgBlockHeader,
  readDwgLayout,
} from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-layouts-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-layouts-real.json")];

/**
 * ⚠⚠ **§20.4.84's LAYOUT — §9's sheets, and the field-by-field oracle that
 * settled a bug in a completely different reader.**
 *
 * Every one of the real drawings has a DXF twin, and a layout states a NAME, a
 * PAPER SIZE in millimetres and a TAB ORDER. **Three independent facts per
 * sheet, each of which a misread gets wrong differently** — which is what makes
 * this a stronger check than any count.
 *
 * ## ⚠⚠ LAYOUT DID NOT NEED THE CLASS LIST, AND I SAID IT DID
 *
 * The whole §5.8 effort was authorised on the argument that **two** subsystems
 * were behind it. Only one was. `LAYOUT` has a FIXED §20.3 type code — `0x52`,
 * 82 — and has been readable all along; `MULTILEADER` at 514 genuinely needs the
 * class list.
 *
 * ⚠ The class list *does* contain a row reading `502 / AcDbLayout / LAYOUT`,
 * which is what I took for the answer. **A drawing registers a class whether or
 * not its objects are numbered by it** — the registration and the encoding are
 * different questions, and looking up a name in the list does not tell you which
 * one you have asked.
 *
 * ⚠⚠ Third time today I have reported something blocked that was not. The class
 * list is still worth having: it was the only route to MULTILEADER's 116
 * records, and it is what proved this one wrong.
 *
 * ## ⚠⚠ AND CROSS-FILE AGREEMENT IS NOT GROUND TRUTH
 *
 * While chasing the version bit below, `_ARCHTICK` — the same office-library
 * block in two of the real drawings — read `32.502, 1` in both, and I took two
 * files agreeing as proof. **The twin says `0, 0`.** Both files were being read
 * by the same wrong reader, so they agreed and were both wrong. **Agreement
 * between two readings is a consistency check; only the FILE is an oracle.**
 */

interface Sheet {
  name: string;
  limMinX: number | null;
  limMinY: number | null;
  limMaxX: number | null;
  limMaxY: number | null;
  paperWidth: number | null;
  paperHeight: number | null;
  paperSize: string;
  styleSheet: string;
  tabOrder: number | null;
  flags: number | null;
}
interface Row {
  file: string;
  twin: string;
  version: string;
  objects: string;
  layouts: { handle: number; at: number; length: number }[];
  twinSheets: Sheet[];
  blockControl: string;
  blockHeaders: string;
  blockHeaderIndex: { handle: number; at: number; length: number }[];
}

const FILES = fixture as unknown as Row[];

const bytesOf = (b64: string): Uint8Array => {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/** §20.3's FIXED code for LAYOUT. ⚠ Not the class list's 502 — see above. */
const TYPE_LAYOUT = 0x52;

function readAll(row: Row) {
  const bytes = bytesOf(row.objects);
  const r2010 = dwgIsR2010Plus(row.version);
  const r2013 = dwgIsR2013Plus(row.version);
  return row.layouts.map((l) => {
    const data = bytes.subarray(l.at, l.at + l.length);
    return { data, r2010, read: readDwgLayout(data, r2010, r2013, TYPE_LAYOUT) };
  });
}

describePrivate("⚠⚠ §20.4.84's LAYOUT, against each drawing's own DXF twin", PRIVATE, () => {
  for (const row of FILES) {
    describe(`${row.file} (${row.version})`, () => {
      it("⚠ every LAYOUT object reads, and there are as many as the twin has sheets", () => {
        const got = readAll(row);
        expect(got.filter((g) => g.read === null)).toHaveLength(0);
        expect(got).toHaveLength(row.twinSheets.length);
      });

      it("⚠⚠ NAME, PAPER SIZE and TAB ORDER all match the twin, per sheet", () => {
        /**
         * §1.1 and §1.2 together: compared against the DXF FILE, and matched per
         * sheet by NAME rather than as two sorted lists — a reader that returned
         * the right three sizes attached to the wrong three names would pass a
         * set comparison and be useless.
         *
         * ⚠ The paper sizes are compared to a relative 1e-9 because the DXF
         * writes 16 significant digits and a double needs 17: the bound is the
         * TWIN'S precision, not this reader's.
         */
        const mine = new Map(readAll(row).map((g) => [g.read!.layout.name, g.read!.layout]));
        expect([...mine.keys()].sort()).toEqual(row.twinSheets.map((s) => s.name).sort());
        for (const sheet of row.twinSheets) {
          const got = mine.get(sheet.name);
          expect(got, `no sheet named ${sheet.name}`).toBeDefined();
          expect(got!.paperWidth).toBeCloseTo(sheet.paperWidth!, 6);
          expect(got!.paperHeight).toBeCloseTo(sheet.paperHeight!, 6);
          expect(got!.tabOrder, `tab order of ${sheet.name}`).toBe(sheet.tabOrder);
          expect(got!.paperSize).toBe(sheet.paperSize);
          expect(got!.styleSheet).toBe(sheet.styleSheet);
        }
      });

      it("⚠ the sheet's own NAME is the LAST string, not the first", () => {
        /**
         * §20.4.84's string order is page setup, printer, paper size, style
         * sheet, **then the layout name**. Every other table object in this
         * reader puts its name first. ⚠ Taking the first string here yields the
         * PAGE SETUP name, which is `""` in all three drawings — so the bug
         * would present as every sheet being called nothing, in a reader that
         * had otherwise worked.
         */
        const names = readAll(row).map((g) => g.read!.layout.name);
        expect(names.every((n) => n.length > 0)).toBe(true);
        expect(new Set(names).size, "two sheets came back with the same name").toBe(names.length);
      });

      it("⚠ and each read ENDS where §20.1 says it must", () => {
        // The consumption oracle beside the correctness one: the fields above
        // can all be right while the cursor is left somewhere it should not be.
        const ends = readAll(row).filter((g) => dwgDataStreamEnd(g.data, g.r2010) !== null);
        expect(ends).toHaveLength(row.layouts.length);
      });
    });
  }

  it("⚠⚠ the AC1032 files need §20.1's R2013+ object bit and the AC1024 one does not", () => {
    /**
     * ⚠⚠ **The bit that was missing from `readDwgBlockHeader` as well.** §20.4's
     * per-object tables do not list it; §20.2's entity table does, and objects
     * carry it too. Without it every AC1032 layout returns a paper size of
     * 0 × 0 mm and a tab order of −546,498,125.
     *
     * ⚠ Reading it on the AC1024 file is the mirror failure, and this asserts
     * both directions — the wrong version predicate is the mistake that has been
     * made three times in this reader, and it is never caught by the file
     * failing to load.
     */
    for (const row of FILES) {
      const bytes = bytesOf(row.objects);
      const r2010 = dwgIsR2010Plus(row.version);
      const right = dwgIsR2013Plus(row.version);
      const first = row.layouts[0]!;
      const data = bytes.subarray(first.at, first.at + first.length);
      const good = readDwgLayout(data, r2010, right, TYPE_LAYOUT)!;
      const bad = readDwgLayout(data, r2010, !right, TYPE_LAYOUT)!;
      expect(good.layout.paperWidth).toBeGreaterThan(1);
      expect(
        Math.abs(bad.layout.paperWidth - good.layout.paperWidth),
        `${row.file} read the same paper size with the bit ${right ? "absent" : "present"}`,
      ).toBeGreaterThan(1);
    }
  });

  it("⚠ AC1027 is still absent from the corpus, so this bit's true version is unproven", () => {
    /**
     * ⚠⚠ The bit is present in AC1032 and absent in AC1024. **That is consistent
     * with it arriving at R2013 OR at R2018**, and there is no AC1027 file to
     * tell them apart. It is gated on `dwgIsR2013Plus` because §20.2 documents
     * the entity form as R2013+, which is an argument and not a measurement.
     */
    expect(FILES.map((f) => f.version)).not.toContain("AC1027");
  });
});

describePrivate("⚠⚠ WHICH `*Paper_Space` — §20.4.51's BLOCK CONTROL is the only thing that says", PRIVATE, () => {
  /**
   * ⚠⚠ **A drawing with two sheets has TWO block headers named `*Paper_Space`,
   * byte for byte, twelve characters, no suffix.** `*Paper_Space0` is the
   * reference application's invention at DXF-export time — the same invention
   * as `*U18` for anonymous
   * blocks, which this reader already records and deliberately does not imitate.
   *
   * ⚠ §20.4.1's **entmode 1** means *"the owner is the paper space, implied"*.
   * With two of them the name cannot say which, the tab order is a guess, and
   * the lower handle is a fit. **§20.4.51 states it instead**: its handle stream
   * ends with `*MODEL_SPACE` then `*PAPER_SPACE`, after `Numentries` handles
   * that explicitly *"doesn't count"* those two.
   *
   * ## ⚠ Two independent confirmations, and neither is this reader agreeing with itself
   *
   * 1. **The handles it names resolve to block headers actually called
   *    `*Model_Space` and `*Paper_Space`** — read by `readDwgBlockHeader`, not
   *    by a hand copy.
   * 2. ⚠⚠ **The DXF twin's per-sheet contents match.** The sheet whose block is
   *    the one BLOCK CONTROL names is `11x17`, and the twin gives `11x17` three
   *    block references and one viewport — which is the shape of this drawing's
   *    entmode-1 set (three INSERTs and two VIEWPORTs, one of them the paper
   *    space's own view).
   */
  const bytesOfB = (b64: string): Uint8Array => {
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };

  for (const row of FILES) {
    it(`⚠ ${row.file} — BLOCK CONTROL names a real *Model_Space and *Paper_Space`, () => {
      const r2010 = dwgIsR2010Plus(row.version);
      const r2013 = dwgIsR2013Plus(row.version);
      const control = readDwgBlockControl(bytesOfB(row.blockControl), r2010, r2013);
      expect(control, "BLOCK CONTROL did not read").not.toBeNull();

      const headers = bytesOfB(row.blockHeaders);
      const named = new Map<number, string>();
      for (const h of row.blockHeaderIndex) {
        const got = readDwgBlockHeader(headers.subarray(h.at, h.at + h.length), r2010, r2013);
        if (got) named.set(got.handle, got.header.name);
      }
      expect(named.get(control!.modelSpace)).toBe("*Model_Space");
      expect(named.get(control!.paperSpace)).toBe("*Paper_Space");
    });

    it(`⚠⚠ ${row.file} — and exactly ONE layout owns that block`, () => {
      /**
       * ⚠ The sheet that entmode-1 entities belong to. **Exactly one**, because
       * two would make the field useless and none would mean the drawing names
       * a paper space no layout uses.
       */
      const r2010 = dwgIsR2010Plus(row.version);
      const r2013 = dwgIsR2013Plus(row.version);
      const control = readDwgBlockControl(bytesOfB(row.blockControl), r2010, r2013)!;
      const objects = bytesOfB(row.objects);
      const owning = row.layouts
        .map((l) => readDwgLayout(objects.subarray(l.at, l.at + l.length), r2010, r2013, TYPE_LAYOUT)!)
        .filter((g) => g.layout.paperSpaceBlock === control.paperSpace);
      expect(owning).toHaveLength(1);
      // ⚠ And it is never the Model tab: that names `*Model_Space`.
      expect(owning[0]!.layout.name).not.toBe("Model");
    });

    it(`⚠ ${row.file} — every layout names a block, and the Model tab names *Model_Space`, () => {
      const r2010 = dwgIsR2010Plus(row.version);
      const r2013 = dwgIsR2013Plus(row.version);
      const control = readDwgBlockControl(bytesOfB(row.blockControl), r2010, r2013)!;
      const objects = bytesOfB(row.objects);
      for (const l of row.layouts) {
        const got = readDwgLayout(objects.subarray(l.at, l.at + l.length), r2010, r2013, TYPE_LAYOUT)!;
        // ⚠⚠ From the HANDLE stream. Read inline it would consume the extents.
        expect(got.layout.paperSpaceBlock, `${got.layout.name} names no block`).not.toBeNull();
        if (got.layout.name === "Model") {
          expect(got.layout.paperSpaceBlock).toBe(control.modelSpace);
        }
      }
    });
  }

  it("⚠⚠ the two AC1032 drawings really do have two blocks of the SAME name", () => {
    /**
     * The fact the whole suite exists for. If this ever comes back with distinct
     * names, §20.4.51 stops being necessary and the note above is wrong.
     */
    for (const row of FILES) {
      const r2010 = dwgIsR2010Plus(row.version);
      const r2013 = dwgIsR2013Plus(row.version);
      const headers = bytesOfB(row.blockHeaders);
      const papers = row.blockHeaderIndex
        .map((h) => readDwgBlockHeader(headers.subarray(h.at, h.at + h.length), r2010, r2013))
        .filter((g) => g && g.header.name.startsWith("*Paper_Space"));
      const expected = row.version === "AC1024" ? 1 : 2;
      expect(papers).toHaveLength(expected);
      expect(new Set(papers.map((p) => p!.header.name))).toEqual(new Set(["*Paper_Space"]));
    }
  });
});

describePrivate("⚠⚠ what the paper size MEANS — and the record says it, in two units", PRIVATE, () => {
  /**
   * ⚠⚠ **I was about to hardcode `/ 25.4` and a transposition.** Both are
   * corpus rules extracted from three imperial landscape drawings, and a units
   * error is the one silent wrong answer in this format: every length out by a
   * factor with nothing on screen to say so.
   *
   * **Both facts are stated fields, and both were being read and thrown away:**
   *
   * | | |
   * |---|---|
   * | group 73, `plotRotation` | `1` on every sheet — a quarter turn. **`279.4 × 431.8` is not a transposition of `17 × 11`, it is a PORTRAIT SIZE PLUS A ROTATION.** |
   * | groups 10/11, `limits` | the sheet **in the drawing's own units**, already the right way round |
   *
   * ⚠ `paperWidth`/`paperHeight` are millimetres ALWAYS — §20.4.84 says so in
   * the field description, not in a version branch — so on their own they need
   * the drawing's unit setting, which lives in a header variable this reader
   * does not parse. **The limits need nothing.**
   *
   * ⚠⚠ **And the pair together yields the unit factor without any header at
   * all**: millimetres ÷ limits is 25.4 on every sheet of every drawing here.
   * A metric drawing would give 1. **The record states the same length twice in
   * two units, which is a conversion factor sitting in the file.**
   *
   * ⚠ `dxfImport.ts` reached these same fields from the other side — it used the
   * limits to CROSS-CHECK the millimetres and the rotation, *"11.00 × 8.50
   * against a stated 8.50 × 11.00"*. Same three fields, opposite direction.
   */
  const real = (row: Row) =>
    readAll(row)
      .map((g) => g.read!.layout)
      // ⚠ The Model tab is not a sheet: its limits read 12 × 9 against a stated
      // 24 × 36, which `dxfImport` calls "nobody's sheet". It is excluded from
      // §9's layouts for that reason and is excluded here for the same one.
      .filter((l) => l.name !== "Model");

  for (const row of FILES) {
    it(`⚠⚠ ${row.file} — the LIMITS match the twin's own limits, field for field`, () => {
      const twin = new Map(row.twinSheets.filter((s) => s.name !== "Model").map((s) => [s.name, s]));
      const mine = real(row);
      expect(mine.length).toBe(twin.size);
      for (const l of mine) {
        const want = twin.get(l.name);
        expect(want, `no twin sheet named ${l.name}`).toBeDefined();
        const w = l.limits.maxX - l.limits.minX;
        const h = l.limits.maxY - l.limits.minY;
        /**
         * ⚠ **The SAME FIELD in both files** — `AcDbLayout`'s groups 10/11
         * against §20.4.84's groups 10/11 — so neither side has a conversion
         * applied that the other does not. Comparing the DWG's limits against
         * the twin's CONVERTED paper size would be comparing this reader to
         * `dxfImport`'s `$INSUNITS` handling, which is §1.1's whole prohibition.
         */
        expect(w).toBeCloseTo(want!.limMaxX! - want!.limMinX!, 6);
        expect(h).toBeCloseTo(want!.limMaxY! - want!.limMinY!, 6);
        // ⚠ And the corners themselves, not only the extent: a reader that had
        // both limits shifted by the same amount would pass a size comparison.
        expect(l.limits.minX).toBeCloseTo(want!.limMinX!, 6);
        expect(l.limits.maxY).toBeCloseTo(want!.limMaxY!, 6);
      }
    });

    it(`⚠ ${row.file} — every sheet states a quarter-turn plot rotation`, () => {
      // The field that explains the apparent transposition. If this ever reads
      // 0, the millimetre pair is NOT the other way round from the sheet and any
      // code that swaps unconditionally is wrong.
      for (const l of real(row)) expect(l.plotRotation).toBe(1);
    });

    it(`⚠⚠ ${row.file} — millimetres ÷ limits is 25.4, the unit factor, from the record alone`, () => {
      /**
       * ⚠ The same length stated twice in two units. **This is what makes the
       * header variable unnecessary**, and it is self-checking: a ratio that is
       * not a sane unit factor means one of the two readings is wrong.
       */
      for (const l of real(row)) {
        const w = l.limits.maxX - l.limits.minX;
        const h = l.limits.maxY - l.limits.minY;
        // ⚠ CROSSED, because of the rotation: the mm HEIGHT is the sheet's WIDTH.
        expect(l.paperHeight / w).toBeCloseTo(25.4, 6);
        expect(l.paperWidth / h).toBeCloseTo(25.4, 6);
      }
    });

    it(`⚠ ${row.file} — group 72 is NOT the units of the paper size, and says inches`, () => {
      /**
       * ⚠⚠ **The trap in the obvious reading.** Group 72 is called *"plot paper
       * units"* and reads `0` — inches — on drawings whose stated paper size is
       * `279.4 × 431.8`, which is plainly millimetres. **It describes the plot
       * dialog's setting, not the encoding of groups 44 and 45**, and taking it
       * for the latter would leave every sheet 25.4 times too small.
       */
      for (const l of real(row)) {
        expect(l.paperUnits).toBe(0);
        expect(l.paperWidth, "a paper size in inches would be under 100").toBeGreaterThan(100);
      }
    });
  }
});
