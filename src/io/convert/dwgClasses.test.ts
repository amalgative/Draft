import { describe, expect, it } from "vitest";
import { readDwgClasses } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-classes-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-classes-real.json")];

/**
 * ⚠⚠ **§5.8's CLASS LIST — the section that decides what every object type code
 * at or above 500 MEANS, and the one thing standing between this reader and two
 * whole subsystems.**
 *
 * §20.3 gives fixed codes to LINE, ARC, MTEXT and about eighty others. Anything
 * the format owner added later — `LAYOUT`, `MULTILEADER`, `SCALE`, every associative
 * dimension — is numbered from 500 upwards **per drawing**, and this list is the
 * only thing that says which number is which. Without it those objects can be
 * counted and not identified.
 *
 * ⚠ **What it unblocks, measured before it was written:** `6200-004 GUEST
 * ROOM.dwg` is missing 125 model-space entities against its DXF twin, and 116 of
 * them are `MULTILEADER`.
 *
 * ⚠⚠ **`LAYOUT` was the other half of that argument and it was WRONG** — it has
 * a fixed §20.3 code, `0x52`, and never needed this list. See
 * `dwgLayout.test.ts`. **The list still earned its place on MULTILEADER alone,
 * and it is what proved the LAYOUT claim wrong.**
 *
 * ## ⚠⚠ THE FIRST ATTEMPT DRIFTED AFTER NINE RECORDS, AND THE REASON IS PROSE
 *
 * The names were read INLINE. The budget is about 78 bits per record and that
 * consumed nearly 100. **§5.8 says so in its opening sentence** — *"It contains
 * a new string stream for unicode string"* — while its field table marks the
 * three names `TU` and says nothing about where `TU` lives. **The blocker was
 * one line of prose above the table, and it took the table nine records to say
 * so.**
 *
 * ## ⚠ AND THE HEADER IS NOT WHAT §5.8 PRINTS
 *
 * §5.8 lists sentinel, `RL`, `RL`, `BL`, `B`. **All three drawings carry THREE
 * `RL`s**, the middle one zero. Reading two puts the `BL` 32 bits early and
 * returns a maximum class number of 2,670,838 — **a number so wrong it is
 * obviously wrong, which is the only reason it was cheap.** The version bug this
 * morning returned plausible coordinates and cost a day.
 */

interface Row {
  file: string;
  version: string;
  section: string;
  highTypeCensus: Record<string, number>;
}

const FILES = fixture as unknown as Row[];

const bytesOf = (b64: string): Uint8Array => {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

const read = (r: Row) => readDwgClasses(bytesOf(r.section))!;

describePrivate("⚠⚠ §5.8's class list resolves, in every drawing to hand", PRIVATE, () => {
  it("⚠ the corpus is AC1032 and AC1024 — there is no AC1027, and that is stated", () => {
    /**
     * ⚠⚠ Today produced two version defects in one file, both from a predicate
     * that was right on the drawings to hand. **`AC1027` (R2013) has no witness
     * here at all**, so this section is verified on R2010 and R2018 and is
     * untested on the version between them.
     */
    expect(FILES.map((f) => f.version).sort()).toEqual(["AC1024", "AC1032", "AC1032"]);
    expect(FILES).toHaveLength(3);
  });

  for (const row of FILES) {
    describe(`${row.file} (${row.version})`, () => {
      it("⚠ reads at all", () => {
        expect(readDwgClasses(bytesOf(row.section))).not.toBeNull();
      });

      it("⚠⚠ class numbers run CONSECUTIVELY from 500, with no gaps", () => {
        /**
         * The first oracle. A drifting read produces a scatter of large numbers;
         * §5.8's list is dense from 500 to the maximum the header states, so a
         * gap of one is a read that has come apart.
         */
        const numbers = [...read(row).keys()].sort((a, b) => a - b);
        expect(numbers[0]).toBe(500);
        expect(numbers).toEqual(numbers.map((_, i) => 500 + i));
        // The counts, stated: 287 classes in the AC1032 files, 283 in the AC1024.
        expect(numbers.length).toBe(row.version === "AC1024" ? 283 : 287);
      });

      it("⚠ every itemClassId is 0x1F2 or 0x1F3, which is all §5.8 allows", () => {
        // The second oracle, and the cheapest: the field has exactly two legal
        // values — entity-producing and object-producing — so anything else is
        // a misaligned read that happened to stay in range.
        const ids = new Set([...read(row).values()].map((c) => c.itemClassId));
        expect([...ids].sort()).toEqual([0x1f2, 0x1f3]);
      });

      it("⚠⚠ every name is printable ASCII — a stream one bit out is not", () => {
        /**
         * The third oracle, and the one that caught the §20.1 backwards
         * mechanism being wrong for this section: it located a stream whose
         * contents decoded to CJK and lone surrogates. **Text that is merely
         * present is not text that was read correctly.**
         */
        const bad = [...read(row).values()].filter(
          (c) => !/^[\x20-\x7e]*$/.test(c.appName + c.cppClassName + c.dxfName),
        );
        expect(bad.map((c) => c.number)).toEqual([]);
      });

      it("⚠ LAYOUT and MULTILEADER resolve, and to the same numbers in each file", () => {
        const byDxf = new Map([...read(row).values()].map((c) => [c.dxfName, c]));
        expect(byDxf.get("LAYOUT")?.number).toBe(502);
        expect(byDxf.get("LAYOUT")?.cppClassName).toBe("AcDbLayout");
        expect(byDxf.get("MULTILEADER")?.number).toBe(514);
        expect(byDxf.get("MULTILEADER")?.cppClassName).toBe("AcDbMLeader");
        // ⚠ §5.8's split: a leader is an ENTITY and a layout is an OBJECT, which
        // is also the difference between "draws" and "does not".
        expect(byDxf.get("MULTILEADER")?.itemClassId).toBe(0x1f2);
        expect(byDxf.get("LAYOUT")?.itemClassId).toBe(0x1f3);
      });

      it("⚠⚠ THE NUMBERS PREDICT THE OBJECT MAP — the only oracle about the drawing", () => {
        /**
         * ⚠⚠ **The three above say the read is self-consistent. This one says it
         * is about the file.** Every type code of 500 or more in the object map
         * must name a class this list holds — and if the list were internally
         * tidy but offset by one, every one of those codes would resolve to the
         * wrong name while all three earlier checks still passed.
         */
        const classes = read(row);
        const codes = Object.keys(row.highTypeCensus).map(Number);
        expect(codes.length).toBeGreaterThan(200);
        expect(codes.filter((c) => !classes.has(c))).toEqual([]);
      });
    });
  }

  it("⚠⚠ and MULTILEADER's count matches the DXF twin's record count", () => {
    /**
     * ⚠ The measurement this whole section was authorised for. `6200-004 GUEST
     * ROOM.dwg` is 125 model-space entities short of its twin, and its object map
     * holds **116 objects of type 514** against the twin's **116 MULTILEADER
     * entities**. Exactly equal.
     *
     * ⚠⚠ **It was first reported as 116 against 117, with the odd one explained
     * away as a paper-space copy.** There is no odd one: the count came from
     * `grep -c "^MULTILEADER$"`, which counts the `CLASS` DECLARATION in the
     * DXF's own class table alongside the 116 entities. **A bare token search
     * counts a type's definition as an instance of it** — and rather than check,
     * I supplied a reason for the difference. *A discrepancy of one is exactly
     * the size that invites an explanation instead of a recount.*
     *
     * **A class number that resolved to the wrong name would not land ON a count
     * taken from a different file by a different reader.**
     */
    const bed = FILES.find((f) => f.version === "AC1024")!;
    expect(bed.highTypeCensus["514"]).toBe(116);
    // ⚠ The control: basement is an AC1032 file with only a couple, and the
    // same class number has to be right there too or the agreement above is a
    // coincidence about one drawing.
    const basement = FILES.find((f) => f.file === "basement.dwg")!;
    expect(basement.highTypeCensus["514"]).toBe(2);
  });

  it("⚠ a section without §5.8's sentinel is refused rather than guessed at", () => {
    const bytes = bytesOf(FILES[0]!.section);
    const wrong = bytes.slice();
    wrong[0] = 0x00;
    expect(readDwgClasses(wrong)).toBeNull();
    expect(readDwgClasses(new Uint8Array(8))).toBeNull();
  });
});
