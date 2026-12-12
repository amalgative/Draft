import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dxfImportPatterns.test.ts
import { readFileSync } from "node:fs";
import { DwgBits } from "./dwgBits";
import { readDwgBlockHeader } from "./dwg";
// ⚠ `…WithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDxfWithEveryBlock } from "../dxfImport";
import { JOB, corpusPath, describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
const tableFixture = privateJson("dwg-tables-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-tables-real.json")];

/**
 * ⛔⛔⛔ **`readDwgBlockHeader` CONSUMED TWO BITS A BLOCK_HEADER DOES NOT CARRY,
 * AND EVERY FIELD AFTER THE FLAG RUN WAS TWO BITS LATE.**
 *
 * The symptom was the base point: **227 of the corpus's 231 non-xref block
 * headers read a float like `5.38e-284` or `1.37e-304`**, and `dwg.ts`'s own
 * note recorded the consequences without naming the cause — *"`Insert Count`
 * runs away"*, *"the owned count comes out 0 for almost every block"*.
 *
 * §20.4.52 opens a table record `64-flag B`, `xrefindex+1 BS`, `Xdep B`. **A
 * real BLOCK_HEADER carries only the `BS`.** The `64-flag` is §20.1's
 * XDictionary-missing flag under the per-record table's name and the prologue
 * had already spent it; `Xdep` a LAYER carries and this record does not.
 *
 * ## ⚠⚠ WHY THIS FILE EXISTS RATHER THAN A LINE IN AN EXISTING ONE
 *
 * `dwgTableObjects.test.ts` decodes these same 231 objects and re-encodes them
 * to identical bytes — but with **its own** decoder, and it says so: *"`dwg.ts`
 * is NOT edited here."* It therefore stayed green for as long as the shipping
 * reader was wrong, and its note recorded the disagreement as a standing fact.
 * **Nothing watched the reader Draft actually imports with.** This does.
 *
 * ## ⛔⛔ THE ORACLES, AND THE ONE THAT NEARLY WENT THE OTHER WAY
 *
 * 1. **`importDxf` on the three DXF twins** — the other door, on files the
 *    reference application exported. Below, and it skips when the corpus is
 *    absent.
 * 2. **`ezdxf`, outside this repository entirely** (measured 2026-09-19):
 *    `basement_v1.dxf` 125 BLOCKs, `6200-004 GUEST ROOM.dxf` 98,
 *    `Amalagtive_template.dxf` 30 — **253 of 253 with base point `(0, 0, 0)`**,
 *    and `6200-004`'s five references split **4 overlay, 1 attach**.
 * 3. **`writeDwgBlockHeader`**, whose field list is this one and which puts all
 *    231 back byte for byte.
 *
 * ⚠⚠ **A hand-rolled group-code walk over the same DXFs said the opposite** —
 * *"120 of 125 base points are NOT the origin, `_ARCHTICK` is `[0.5, 0.5, 0]`"*
 * — and it was a bug: it let the group 10 of each ENTITY **inside** a block
 * overwrite the BLOCK's own. It reported a clean cross-file identity and three
 * consistent files, which is exactly what a right answer looks like. *An
 * instrument that agrees with itself across five files is still one instrument.*
 */

interface FixtureItem {
  handle: number;
  kind: string;
  at: number;
  length: number;
}
interface FixtureFile {
  file: string;
  version: string;
  items: FixtureItem[];
  blob: string;
}
const files = tableFixture as unknown as FixtureFile[];

const bytesOf = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

interface Sample {
  file: string;
  version: string;
  handle: number;
  data: Uint8Array;
  r2013Plus: boolean;
}

const SAMPLES: Sample[] = [];
// ⚠ Module level runs even when the suites below skip, so it reads the extract only if it is there.
for (const file of tableFixture === undefined ? [] : files) {
  const blob = bytesOf(file.blob);
  for (const item of file.items) {
    if (item.kind !== "BLOCK_HEADER") continue;
    SAMPLES.push({
      file: file.file,
      version: file.version,
      handle: item.handle,
      // ⚠ The object's own bytes AND its two CRC bytes, as `samples()` slices them.
      data: blob.subarray(item.at, item.at + item.length + 2),
      // ⚠ The boundary `dwgIsR2013Plus` draws. AC1024 is R2010; AC1027 is R2013.
      r2013Plus: file.version !== "AC1024",
    });
  }
}

const read = (s: Sample) => readDwgBlockHeader(s.data, true, s.r2013Plus);
const where = (s: Sample) => `${s.file} BLOCK_HEADER 0x${s.handle.toString(16)}`;
const isOrigin = (p: readonly number[]) => p[0] === 0 && p[1] === 0 && p[2] === 0;

describePrivate("⛔⛔ BLOCK_HEADER's flag run, against 239 real block headers", PRIVATE, () => {
  it("⚠ reads all 239 — five drawings, three format versions", () => {
    expect(SAMPLES.length).toBe(239);
    expect(SAMPLES.filter((s) => read(s) === null)).toEqual([]);
    expect(new Set(SAMPLES.map((s) => s.version))).toEqual(new Set(["AC1024", "AC1027", "AC1032"]));
  });

  it("⛔⛔ puts every non-xref block's base point at the ORIGIN — 231 of 231", () => {
    const wrong = SAMPLES.map(read)
      .filter((r) => r !== null && !r.header.isXref && !isOrigin(r.header.basePoint))
      .map((r) => [r!.header.name, [...r!.header.basePoint]]);
    expect(wrong).toEqual([]);
    expect(SAMPLES.map(read).filter((r) => r !== null && !r.header.isXref)).toHaveLength(231);
  });

  /**
   * ⛔⛔ **THE EIGHT XREF BLOCK HEADERS ARE THE DECLARED EXCEPTION, NOT A
   * LEFTOVER.** §20.4.52's field list does not hold past their flag run —
   * `writeDwgBlockHeader` REFUSES to write one for exactly that reason, citing
   * *"4 decode with two fewer bits after the flags and 4 with a different
   * preview arrangement"*. The flags themselves ARE at a verified position, so
   * `isXref`, `xrefOverlaid` and the string stream's `Xref pname` are good on
   * all eight; the base point after them is not, and this pins that it is the
   * eight and not one more.
   */
  it("⛔ leaves a base point unread on the 8 xrefs, and on no other block", () => {
    const offOrigin = SAMPLES.map(read).filter((r) => r !== null && !isOrigin(r.header.basePoint));
    expect(offOrigin.every((r) => r!.header.isXref)).toBe(true);
    expect(offOrigin).toHaveLength(8);
  });

  /**
   * ⚠⚠ **`DWG_READER` §7f's CONTRADICTION, RESOLVED.** It recorded `Blkisxref`
   * reading **false** on all five of `6200-004`'s references — whose pathnames
   * match the DXF twin character for character — and **true** on a `*U`
   * anonymous block with no path at all, and concluded *"the flags are not
   * trustworthy"*. The flags were fine; the cursor was two bits late.
   */
  it("⛔⛔ sets Blkisxref on exactly the blocks carrying an Xref pname", () => {
    const disagree = SAMPLES.map((s) => ({ s, r: read(s) }))
      .filter(({ r }) => r !== null && r.header.isXref !== (r.header.xrefPath !== ""))
      .map(({ s, r }) => `${where(s)} ${r!.header.name}: isXref=${r!.header.isXref} path=${JSON.stringify(r!.header.xrefPath)}`);
    expect(disagree).toEqual([]);
    expect(SAMPLES.map(read).filter((r) => r!.header.isXref)).toHaveLength(8);
  });

  /**
   * ⛔⛔ **THE `Loaded Bit`, PINNED AS A MEASUREMENT BECAUSE `dwgImport` NO
   * LONGER CARRIES IT.** Until 2026-09-20 the importer wrote
   * `status: loaded ? "loaded" : "unresolved"`. It does not any more — see that
   * file — because **the bit says UNLOADED and `XrefStatus` has no word for it**:
   * its two values report on Draft's OWN read attempt, and an importer makes
   * none.
   *
   * ⚠⚠ **What settled the bit's meaning was the LAYER table, not this run.**
   * Every one of these 8 references contributed xref-dependent layers to its
   * host — 78, 83, 85, 93 and 135 for `6200-004`'s five, 6 each for
   * `basement`'s three — **so all 8 were FOUND AND READ at save time.** Four
   * then read `loaded=false`, and resolved-but-not-loaded is exactly what CAD
   * programs call UNLOADED: symbol tables kept, geometry not drawn, a state a
   * drafter chose.
   * ▶ `importDwg` and `importDxf` split the same 474 dependent layers the same
   * five ways, so the census is two files agreeing rather than one asserting.
   *
   * ⚠ Pinned HERE rather than left in prose so the fact fails when it stops
   * being true. **A third `XrefStatus` value is what would let the door carry
   * it**, and whoever adds one wants this table.
   *
   * ⚠ Anti-vacuity: BOTH values occur, so a reader stuck at either constant is
   * visible. ⛔ And the split is not a second reading of `xrefOverlaid` — it
   * anti-correlates with it 8 for 8 here, which is one office's habit of
   * unloading its overlays and NOT a fact about the format. A file loading an
   * overlay is news, not a refutation.
   */
  it("⛔⛔ reads the Loaded Bit on all 8 references, and both values occur", () => {
    const rows = SAMPLES.map(read)
      .filter((r) => r !== null && r.header.isXref)
      .map((r) => `${r!.header.name}: ${r!.header.loaded ? "loaded" : "NOT loaded"}`)
      .sort();
    expect(rows).toEqual([
      "HMI_Eames_Lounge_Chair_Classic_2D: loaded",
      "HMI_Eames_Lounge_Chair_Tall_2D: loaded",
      "HMI_Eames_Ottoman_2D: loaded",
      "X-3000-002 SLABS4: NOT loaded",
      "X-3500-001 RE: NOT loaded",
      "X-4000-001 MASONRY: NOT loaded",
      realName("X-A200-PLAN-FENWICK: loaded"),
      realName("X-DETAIL-PLAN-FENWICK: NOT loaded"),
    ]);
  });

  it("⚠ names its own anonymous blocks, and only those", () => {
    for (const s of SAMPLES) {
      const h = read(s)!.header;
      const space = h.name.startsWith("*Model_Space") || h.name.startsWith("*Paper_Space");
      expect([where(s), h.name, h.anonymous]).toEqual([
        where(s),
        h.name,
        h.name.startsWith("*") && !space,
      ]);
    }
  });

  /**
   * ⛔⛔⛔ **THE TEETH. Putting EITHER bit back is a different wrong answer, not
   * a smaller one** — which is why "off by about a bit" was never enough to act
   * on, and why this asserts three numbers rather than one.
   *
   * | flag run | non-origin base points, of 231 |
   * |---|---|
   * | `64-flag`, `BS`, `Xdep` — what shipped | **227** |
   * | `64-flag`, `BS` — drop `Xdep` alone | **231** |
   * | `BS`, `Xdep` — drop the `64-flag` alone | **226** |
   * | `BS` — the reader above | **0** |
   *
   * ⚠ This traversal is a copy of the reader's, which makes it a weak oracle on
   * its own. It is not asked to be one: it is asked whether the neighbours are
   * distinguishable, and the reader's own agreement with `importDxf` below is
   * what says which neighbour is right.
   *
   * ⚠⚠ **The population is held FIXED at the 231 the reader calls non-xref.**
   * Letting each variant pick its own — a misaligned run misreads `Blkisxref`
   * too — compares four different denominators and produced `224, 19, 230, 0`,
   * where the `19` is a variant excluding 212 blocks rather than getting them
   * right. *A count whose denominator moves is not a comparison.*
   */
  it("⛔⛔ is a DIFFERENT wrong answer with either bit put back", () => {
    const population = SAMPLES.filter((s) => !read(s)!.header.isXref);
    expect(population).toHaveLength(231);
    const nonOrigin = (before: number, after: number): number => {
      let count = 0;
      for (const s of population) {
        const b = new DwgBits(s.data);
        b.ms();
        b.mc();
        b.bb();
        b.rc();
        b.handle();
        for (let length = b.bs(); length !== 0; length = b.bs()) {
          b.handle();
          for (let k = 0; k < length; k++) b.rc();
        }
        b.bl(); // reactors
        b.b(); // §20.1's XDictionary-missing flag
        if (s.r2013Plus) b.b(); // §20.1's R2013+ `Has DS binary data` bit
        for (let k = 0; k < before; k++) b.b(); // §20.4.52's `64-flag`
        b.bs(); // xrefindex + 1
        for (let k = 0; k < after; k++) b.b(); // §20.4.52's `Xdep`
        b.b(); // anonymous
        b.b(); // hasattrs
        b.b(); // Blkisxref
        b.b(); // xrefoverlaid
        b.b(); // loaded
        b.bl(); // owned object count
        if (!isOrigin(b.bd3())) count++;
      }
      return count;
    };
    expect([nonOrigin(1, 1), nonOrigin(1, 0), nonOrigin(0, 1), nonOrigin(0, 0)]).toEqual([
      227, 231, 226, 0,
    ]);
  });
});

// ──────────────────────────────────────────────────────────────────────────────

/** The three drawings in the fixture that have a DXF twin the reference application exported. */
const TWINS: { dwg: string; dxf: string }[] = [
  { dwg: "basement.dwg", dxf: corpusPath("basement_v1.dxf") },
  { dwg: realName(`${JOB}.dwg`), dxf: corpusPath(`${JOB}.dxf`) },
  { dwg: "Amalagtive_template.dwt", dxf: corpusPath("Amalagtive_template.dxf") },
];

const ids = () => {
  let n = 0;
  return () => `e${++n}`;
};

/**
 * ⛔⛔ **THE CROSS-DOOR ORACLE.** `importDxf` reads the same three drawings
 * through the OTHER door, from files the reference application wrote in a
 * different format. It shares no code with the DWG bit reader above.
 *
 * ⚠ It skips a `*Paper_Space*` block deliberately — those become sheets — so
 * the counts here are of what it carries, not of what the file holds.
 */
describePrivate(
  "⛔⛔ and the reference application's own DXF exports of the same drawings agree",
  [...PRIVATE, ...TWINS.map((t) => t.dxf)],
  () => {
    it("⛔⛔ puts every DXF block's base point at the ORIGIN too", () => {
      let carried = 0;
      const wrong: string[] = [];
      for (const twin of TWINS) {
        const drawing = importDxfWithEveryBlock(readFileSync(twin.dxf, "utf8") as string, ids());
        for (const block of drawing.blocks) {
          carried++;
          if (block.basePoint.x !== 0 || block.basePoint.y !== 0) {
            wrong.push(`${twin.dxf} ${block.name}: ${block.basePoint.x}, ${block.basePoint.y}`);
          }
        }
      }
      expect(wrong).toEqual([]);
      // ⚠ Said as a number so a twin quietly losing its blocks is not a pass.
      expect(carried).toBeGreaterThan(200);
    });

    /**
     * ⚠⚠ **A FIELD THAT WAS UNREADABLE, CHECKED AGAINST THE OTHER DOOR.**
     * `6200-004` holds five references and the DXF splits them four overlay,
     * one attach. `xrefOverlaid` now agrees per NAME — not merely four-and-one,
     * which a coincidence could manage, but the same four.
     */
    it("⛔⛔ agrees with the DXF on WHICH references are overlays", () => {
      for (const twin of TWINS) {
        const drawing = importDxfWithEveryBlock(readFileSync(twin.dxf, "utf8") as string, ids());
        const fromDxf = new Map(
          drawing.blocks
            .filter((b) => b.source)
            .map((b) => [b.name, b.source!.mode] as const),
        );
        const fromDwg = new Map(
          SAMPLES.filter((s) => s.file === twin.dwg)
            .map(read)
            .filter((r) => r !== null && r.header.isXref)
            .map((r) => [r!.header.name, r!.header.xrefOverlaid ? "overlay" : "attach"] as const),
        );
        // ⚠ A DXF export DROPS an unresolved reference entirely — `basement`
        // has three in the DWG and one in its twin — so the DXF's set is a
        // SUBSET, and asking for equality would fail on a fact §7f measured.
        for (const [name, mode] of fromDxf) {
          expect([twin.dwg, name, fromDwg.get(name)]).toEqual([twin.dwg, name, mode]);
        }
      }
    });

    it("⚠ and the twins really do carry the references this compares", () => {
      // Without this the test above passes on an empty map, in silence.
      const modes = TWINS.flatMap((twin) =>
        importDxfWithEveryBlock(readFileSync(twin.dxf, "utf8") as string, ids())
          .blocks.filter((b) => b.source)
          .map((b) => b.source!.mode),
      );
      expect(modes).toHaveLength(6);
      expect(modes.filter((m) => m === "overlay")).toHaveLength(4);
      expect(modes.filter((m) => m === "attach")).toHaveLength(2);
    });
  },
);
