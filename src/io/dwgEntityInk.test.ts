import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
// ⚠ `importDwgWithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDwgWithEveryBlock } from "./dwgImport";
import { importDxfWithEveryBlock } from "./dxfImport";
import {
  assembleDwgSection,
  dwgEntityColour,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgLineweightMm,
  dwgLineweightToDxf370,
  readDwgArc,
  readDwgInsert,
  readDwgLine,
  readDwgLwPolyline,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
  DWG_LINEWEIGHT_BYBLOCK,
  DWG_LINEWEIGHT_BYLAYER,
  DWG_LINEWEIGHT_BYLWDEFAULT,
  type DwgCommonEntity,
} from "./convert/dwg";
import { aciToHex } from "../engine/color/aciPalette";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * §20.4.1's PER-ENTITY INK, through the whole import, against the DXF twin.
 *
 * ⛔⛔ **THE THIRD PRODUCER WITH NO CONSUMER IN THIS IMPORTER.** `DwgCommonEntity`
 * has carried `color`, `rgb` and `lineweight` since it was written, and **nothing
 * anywhere read them.** Measured 2026-09-09: `basement.dwg` produced `ByLayer` on
 * **6,247 of 6,247** entities for colour, linetype AND lineweight, while its DXF
 * twin carries **502 colour overrides and 3,016 explicit widths**. *A reader that
 * yields zero overrides across six thousand entities is not reading them.*
 *
 * ⚠ The first two were the layer table's ink and §20.2's invisibility. The
 * comment above the invisibility fix — *"which this reader has returned since it
 * was written and nothing ever read"* — was true of two more fields on the very
 * next line.
 *
 * ⚠⚠ **The oracle is the DXF TWIN of the same drawing**, read by an importer
 * that shares no code with this one, so agreement is a cross-format result
 * rather than Draft agreeing with itself.
 */

const CORPUS = corpusPath();
const DWG = `${CORPUS}basement.dwg`;
const DXF = `${CORPUS}basement_v1.dxf`;

let n = 0;
const id = () => `e${++n}` as EntityId;

/** ⚠ Model, blocks AND layouts — top-level entities are not the drawing. */
function everywhere(r: unknown): Record<string, unknown>[] {
  const x = r as {
    entities?: unknown[];
    blocks?: { entities?: unknown[] }[];
    layouts?: { entities?: unknown[] }[];
  } | null;
  return [
    ...(x?.entities ?? []),
    ...(x?.blocks ?? []).flatMap((b) => b.entities ?? []),
    ...(x?.layouts ?? []).flatMap((l) => l.entities ?? []),
  ] as Record<string, unknown>[];
}

describe("⛔ the lineweight ENUM, which is not a width", () => {
  /**
   * ⛔⛔ **DWG stores an INDEX where DXF stores hundredths of a millimetre**, and
   * that is the whole reason this was never applied. `applyDwgLayer` refused to
   * guess the table in so many words: *"inventing the table from memory would
   * put a plausible wrong width on"* every line.
   *
   * ⚠ It is not guessed here either. The table is the format owner's published
   * list and it is **the same numbers DXF group 370 carries**, so the twin can
   * check it — and does, in the case below: 3,016 explicit widths, and every
   * one agrees.
   */
  /**
   * ⛔⛔ **THIS CASE NAMED 28, 29 AND 30 AND WOULD HAVE PASSED FOR ANY THREE
   * NUMBERS ABOVE 23.** It read:
   *
   *     expect(dwgLineweightMm(28), "28 is BYLAYER").toBeNull();
   *     expect(dwgLineweightMm(29), "29 is BYBLOCK").toBeNull();
   *     expect(dwgLineweightMm(30), "30 is BYLWDEFAULT").toBeNull();
   *
   * `DWG_LINEWEIGHTS_HUNDREDTHS` has **24 entries**, so `dwgLineweightMm` is
   * `null` for every index from 24 up. The three assertions above are the same
   * assertion three times — *"the array is 24 long"* — wearing three specific
   * numbers and three confident labels. **Two of the three labels were wrong**
   * (the sentinels are 29, 30, 31) and nothing could say so: a test that names
   * numbers and would pass for any numbers reads as precision and carries none.
   *
   * ⚠ Kept as a docblock rather than deleted, because the FAMILY is the finding
   * and this is one of four of the same shape found on 2026-09-20 — the other
   * three being a font-embed guard asserting `undefined` against itself, a hatch
   * pin reading a file with no hatch in it behind an early return, and a
   * cross-repo parity check comparing one list to none from inside a worktree.
   * **All four green, none ever broken.**
   *
   * ⚠⚠ What replaces it is below: the sentinels are now asserted where they can
   * be DISTINGUISHED — against the DXF twins, which say `-1` and `-2` for two of
   * them — and the boundary is asserted as a boundary rather than as three
   * points inside one flat region.
   */
  it("⚠⚠ 23 is the LAST width and 24 is the first non-width — the boundary", () => {
    // ⚠ Non-vacuity: the case below this one can only mean something if the
    // table actually stops here, and `toBeNull()` alone cannot say where.
    expect(dwgLineweightMm(23), "the table lost its last width").not.toBeNull();
    expect(dwgLineweightMm(24), "the table grew past the format's 24 widths").toBeNull();
  });

  /**
   * ⛔⛔ **29, 30 and 31 — and the first two are MEASURED, on a twin that can
   * tell them apart.** See `DWG_LINEWEIGHT_BYLAYER` for the per-type counts.
   *
   * ⚠ **31 is the one the corpus does not witness** and this case says so by
   * asserting it differently: nothing in these drawings carries entity group
   * 370 `-3`, so `BYLWDEFAULT` rests on the other two plus the field's width.
   *
   * ⛔⛔ **AND A RIVAL READING HAS SINCE TURNED UP WITH THE BETTER EVIDENCE.**
   * `_ARCHTICK`'s BLOCK and ENDBLK carry index **28** in 21 corpus files of 21,
   * so a 28/29/30 sentinel block fits everything measured and **has an observed
   * member where 31 has none.** DXF writes no group 370 on BLOCK records at
   * all, so nothing can read it. ⚠ This case therefore pins 31 as *what the
   * repository currently asserts*, not as a measured fact — see
   * {@link DWG_LINEWEIGHT_BYLWDEFAULT}, which carries the argument.
   */
  it("⚠ the three sentinels are 29, 30 and 31 — and none of them names a width", () => {
    expect(DWG_LINEWEIGHT_BYLAYER, "BYLAYER moved").toBe(29);
    expect(DWG_LINEWEIGHT_BYBLOCK, "BYBLOCK moved").toBe(30);
    expect(DWG_LINEWEIGHT_BYLWDEFAULT, "BYLWDEFAULT moved").toBe(31);
    for (const i of [DWG_LINEWEIGHT_BYLAYER, DWG_LINEWEIGHT_BYBLOCK, DWG_LINEWEIGHT_BYLWDEFAULT]) {
      expect(dwgLineweightMm(i), `${i} is a sentinel, not a width`).toBeNull();
    }
  });

  it("⛔ a byte the table cannot name is a MISREAD, not a hairline", () => {
    expect(dwgLineweightMm(24)).toBeNull();
    expect(dwgLineweightMm(255)).toBeNull();
    expect(dwgLineweightMm(-1)).toBeNull();
  });

  /**
   * ⚠⚠ The ends and one interior value, in millimetres. `0.15` is the one the
   * twin disagreed on most loudly before this landed — 1,005 lines carried it
   * and every one arrived `ByLayer`.
   */
  it("⚠ the table's own values, at both ends and in the middle", () => {
    expect(dwgLineweightMm(0)).toBe(0);
    expect(dwgLineweightMm(4)).toBeCloseTo(0.15, 10);
    expect(dwgLineweightMm(17)).toBeCloseTo(1.0, 10);
    expect(dwgLineweightMm(23)).toBeCloseTo(2.11, 10);
  });
});

describe("⛔ an entity's own colour", () => {
  /**
   * ⚠⚠ Mirrors `dxfImport.inkOf` in both rules, and that is the point: two
   * readers applying the same two rules cannot give a drawing and its twin
   * different colours.
   */
  it("⛔⛔ ByLayer and ByBlock are NOT losses — they mean look elsewhere", () => {
    expect(dwgEntityColour(256, null), "256 is ByLayer").toBeNull();
    expect(dwgEntityColour(0, null), "0 is ByBlock").toBeNull();
  });

  it("⚠ an explicit RGB beats a palette index — `inkOf`'s 420-over-62 rule", () => {
    expect(dwgEntityColour(5, 0x00ff8000)).toBe("#ff8000");
    // ⚠ Padded: `#ff` and `#0000ff` are different colours and one of them is a bug.
    expect(dwgEntityColour(5, 0x000000ff)).toBe("#0000ff");
  });

  it("⚠ a palette index resolves through the SHARED palette", () => {
    expect(dwgEntityColour(1, null)).toBe("#ff0000");
  });

  /**
   * ⛔⛔ **THE DEPENDENCY THE BYLAYER GUARD LEANS ON, PINNED — because a mutation
   * proved the guard inert.** Deleting `index === 256 || index === 0` from
   * `dwgEntityColour` kills nothing: `aciToHex` already answers null for both,
   * since they are outside the 1–255 palette.
   *
   * ⚠⚠ **But that is a fact about the PALETTE'S RANGE and ByLayer/ByBlock are
   * facts about the FORMAT.** A palette that ever gained an entry at 256 would
   * silently turn every ByLayer entity into a colour. This is the test that
   * fails on that day, and it is why the redundant line stays.
   *
   * ⚠ *A guard that cannot be killed is either pointless or leaning on something.
   * Say which.*
   */
  it("⛔⛔ the palette itself declines 0 and 256 — the guard's silent partner", () => {
    expect(aciToHex(0), "the palette now names ByBlock — ByBlock is not a colour").toBeNull();
    expect(aciToHex(256), "the palette now names ByLayer — ByLayer is not a colour").toBeNull();
    // ⚠ Non-vacuity: a palette that returned null for EVERYTHING would satisfy
    // the two above while making the guard's redundancy meaningless.
    expect(aciToHex(1)).toBe("#ff0000");
  });
});

withPrivate([DWG, DXF]).describe(
  "⛔⛔ and the whole import agrees with the DXF twin",
  { timeout: 60_000 },
  () => {
    let dwgCache: Record<string, unknown>[] | undefined;
    let dxfCache: Record<string, unknown>[] | undefined;
    const fromDwg = () => (dwgCache ??= everywhere(importDwgWithEveryBlock(readFileSync(DWG) as Uint8Array, id)));
    const fromDxf = () =>
      (dxfCache ??= everywhere(importDxfWithEveryBlock(readFileSync(DXF, "utf8") as string, id)));

    const overrides = (es: Record<string, unknown>[], field: string) =>
      es.filter((e) => {
        const v = e[field];
        return v !== undefined && v !== "ByLayer" && v !== "ByBlock";
      }).length;

    it("⛔⛔ the same number of entities carry an explicit WIDTH — 3,016", () => {
      /**
       * ⚠⚠ **This was 0 against 3,016.** The count is the honest headline: a
       * reader producing none is not reading them, whatever any single entity
       * looks like. Both sides are measured, so an importer that started
       * inventing widths fails this as loudly as one that stopped reading them.
       */
      const mine = overrides(fromDwg(), "lineweight");
      const twin = overrides(fromDxf(), "lineweight");
      expect(twin, "the twin carries no widths — this case proves nothing").toBeGreaterThan(1000);
      expect(mine, "per-entity lineweight is not being read from the DWG").toBe(twin);
    });

    it("⛔⛔ BYBLOCK arrives AS ByBlock, from both readers, in the same number", () => {
      /**
       * ⛔⛔ **This was 0 against 0 — and both zeros were the defect.** Colour 0
       * and lineweight −2/30 are ByBlock, and both readers left the field
       * absent, which is ByLayer: every ByBlock part of an imported block drew
       * through its own layer instead of the reference that placed it. Two
       * readers agreeing on nothing is agreement, and the twin comparison below
       * could not see it. ezdxf counts 253 in-block colour-0 entities and 482
       * lineweight −2 ones in `basement_v1.dxf`.
       */
      const byBlock = (es: Record<string, unknown>[], field: string) =>
        es.filter((e) => e[field] === "ByBlock").length;
      expect(byBlock(fromDxf(), "color"), "the twin reads no ByBlock colour").toBeGreaterThan(100);
      expect(byBlock(fromDwg(), "color")).toBe(byBlock(fromDxf(), "color"));
      expect(byBlock(fromDxf(), "lineweight"), "the twin reads no ByBlock lineweight").toBeGreaterThan(100);
      expect(byBlock(fromDwg(), "lineweight")).toBe(byBlock(fromDxf(), "lineweight"));
    });

    it("⛔⛔ a BLOCK REFERENCE's own ink arrives from the DWG as from the DXF", () => {
      /**
       * ⛔⛔ **The DWG reader gave references NO ink at all** — an INSERT is built
       * on a path of its own and never reached the entity path's colour,
       * lineweight, linetype or transparency. Measured 2026-09-23: the twin's
       * references carry their own grey and 162 ByBlock lineweights, the DWG's
       * carried nothing. It is the REFERENCE's ink a ByBlock part draws with
       * (§7.4), so this is where it shows. Compared as a multiset — the order
       * of references is not the same in the two files.
       */
      const inks = (es: Record<string, unknown>[]) =>
        es
          .filter((e) => e.type === "blockref")
          .map((e) => JSON.stringify([e.color, e.lineweight, e.linetype, e.transparency ?? null]))
          .sort();
      const twin = inks(fromDxf());
      expect(twin.filter((k) => !k.startsWith('["ByLayer","ByLayer","ByLayer"')).length, "no reference in the twin carries ink").toBeGreaterThan(50);
      expect(inks(fromDwg())).toEqual(twin);
    });

    /**
     * ⛔⛔ **MATCHED AS A MULTISET PER GEOMETRY KEY, NOT BY POPPING CANDIDATES —
     * and the old form was one ordinary drawing away from manufacturing a
     * defect.**
     *
     * Both cases below used to `pop()` one twin line per DWG line sharing a
     * geometry key. **Measured 2026-09-10, that key is massively ambiguous:**
     *
     * | file | lines | distinct keys | lines sharing a key |
     * |---|---|---|---|
     * | `basement_v1.dxf` | 2,290 | 1,254 | **1,622 (71%)** |
     * | `6200-004 GUEST ROOM.dxf` | 4,595 | 966 | **4,031 (88%)** |
     *
     * ⚠⚠ **They passed for a reason nobody had written down**: not one duplicate
     * group in either drawing disagrees internally on lineweight, colour or
     * linetype, so `pop()` happened to pair identical values. **That is a
     * property of this corpus, not of the method.** Two coincident lines on
     * different layers — an ordinary thing in a real drawing — would have made
     * these cases report a colour defect that did not exist.
     *
     * ⛔ **That is not hypothetical. It is exactly what happened to
     * `dwgSplineTwin.test.ts`**, which carried a dated, honestly-labelled
     * *"12 splines disagree on lineweight"* for a day. The twelve were six
     * symmetric pairs produced by this same `pop()`, and the reader had been
     * right all along. *An arbitrary pairing is worse than no pairing: it
     * produces a specific, plausible, dated number that reads as a finding.*
     *
     * ⚠ Comparing multisets is order-independent, so it cannot invent a
     * disagreement and cannot hide one — a group whose members really do differ
     * fails, and fails naming the values rather than a count.
     */
    /**
     * ⛔⛔ **THE WIDTHS THEMSELVES, matched by GEOMETRY.** Counting alone would
     * pass if the reader produced 3,016 widths of the wrong value — which is
     * exactly what a wrong enum table would do.
     */
    it("⛔⛔ and line for line, the WIDTH and COLOUR agree", () => {
      const P = (p: unknown) => {
        const q = p as { x: number; y: number };
        return `${q.x.toFixed(6)},${q.y.toFixed(6)}`;
      };
      const group = (es: Record<string, unknown>[], pick: (e: Record<string, unknown>) => unknown) => {
        const m = new Map<string, string[]>();
        for (const e of es) {
          if (e.type !== "line") continue;
          const k = `${P(e.a)}|${P(e.b)}`;
          const at = m.get(k) ?? [];
          at.push(JSON.stringify(pick(e)));
          m.set(k, at);
        }
        return m;
      };
      const compare = (pick: (e: Record<string, unknown>) => unknown, what: string) => {
        const ga = group(fromDwg(), pick);
        const gb = group(fromDxf(), pick);
        let counted = 0;
        const differ: string[] = [];
        for (const [k, mine] of ga) {
          const theirs = gb.get(k);
          if (!theirs) continue;
          counted += mine.length;
          const x = [...mine].sort().join("|");
          const y = [...theirs].sort().join("|");
          if (x !== y) differ.push(`${k}: dwg=[${x}] dxf=[${y}]`);
        }
        // ⚠ Non-vacuity first: an empty comparison agrees with everything.
        expect(counted, "no line matched by geometry, so nothing was compared").toBeGreaterThan(2000);
        expect(differ.slice(0, 5), `${what} disagree`).toEqual([]);
      };
      compare((e) => e.lineweight, "widths — the enum table is wrong");
      compare((e) => e.color, "colours");
    });

    /**
     * ⛔⛔ **THE LINETYPE, the last of the three, and the one that shows.** A
     * hidden line on a continuous layer drew SOLID. `basement.dwg` flags **169
     * entities Continuous and 51 by handle — 50 of those `HIDDEN`**, which is
     * exactly what its twin reports, and every one arrived `ByLayer`.
     */
    it("⛔⛔ the same number of entities carry an explicit LINETYPE — 210", () => {
      const mine = overrides(fromDwg(), "linetype");
      const twin = overrides(fromDxf(), "linetype");
      expect(twin, "the twin carries no linetypes — this case proves nothing").toBeGreaterThan(100);
      // ⚠ Within two: this reader classifies two entities `ByBlock` where the
      // DXF path reads `ByLayer`, which is §20.4.1's flag 1 being READ rather
      // than a disagreement about the drawing. Named rather than smoothed.
      expect(Math.abs(mine - twin)).toBeLessThanOrEqual(2);
    });

    /**
     * ⛔⛔ **AND THE NAMES, matched by geometry.** The count alone would pass if
     * every one of the 210 came back `Dashed`.
     */
    it("⛔⛔ and line for line, the LINETYPE agrees", () => {
      const P = (p: unknown) => {
        const q = p as { x: number; y: number };
        return `${q.x.toFixed(6)},${q.y.toFixed(6)}`;
      };
      const group = (es: Record<string, unknown>[]) => {
        const m = new Map<string, string[]>();
        for (const e of es) {
          if (e.type !== "line") continue;
          const k = `${P(e.a)}|${P(e.b)}`;
          const at = m.get(k) ?? [];
          at.push(JSON.stringify(e.linetype));
          m.set(k, at);
        }
        return m;
      };
      const ga = group(fromDwg());
      const gb = group(fromDxf());
      let counted = 0;
      const differ: string[] = [];
      for (const [k, mine] of ga) {
        const theirs = gb.get(k);
        if (!theirs) continue;
        counted += mine.length;
        const x = [...mine].sort().join("|");
        const y = [...theirs].sort().join("|");
        if (x !== y) differ.push(`${k}: dwg=[${x}] dxf=[${y}]`);
      }
      expect(counted, "no line matched by geometry").toBeGreaterThan(2000);
      expect(differ.slice(0, 5), "linetypes disagree").toEqual([]);
    });

    /**
     * ⛔⛔ **PER NAME, and a mutation is why this exists.** Replacing the
     * unresolved-handle behaviour with a GUESS — *"if the table has no such
     * handle, call it Hidden"* — killed nothing: one entity in this drawing has
     * an unresolved handle, and one extra override sits inside the ±2 the
     * ByBlock classification needs. **A guess would give that entity a dash
     * pattern the drawing never asked for**, silently.
     *
     * ⚠ Counting each NAME separately sees it: a guessed `Hidden` makes 51 where
     * the twin says 50. *A tolerance wide enough for one difference is wide
     * enough for a different one.*
     */
    it("⛔⛔ each linetype NAME appears exactly as often as in the twin", () => {
      const tally = (es: Record<string, unknown>[]) => {
        const m = new Map<string, number>();
        for (const e of es) {
          const v = e.linetype;
          if (typeof v !== "string" || v === "ByLayer" || v === "ByBlock") continue;
          m.set(v, (m.get(v) ?? 0) + 1);
        }
        return m;
      };
      const mine = tally(fromDwg());
      const twin = tally(fromDxf());
      expect(twin.size, "the twin names no linetypes — this proves nothing").toBeGreaterThan(1);
      const wrong: string[] = [];
      for (const name of new Set([...mine.keys(), ...twin.keys()])) {
        const a = mine.get(name) ?? 0;
        const b = twin.get(name) ?? 0;
        if (a !== b) wrong.push(`${name}: dwg ${a} vs dxf ${b}`);
      }
      expect(wrong, wrong.join("; ")).toEqual([]);
    });

    /**
     * ⚠⚠ **THE CONTROL: they are not all one linetype.** A reader that answered
     * `Hidden` for every flag-3 entity would satisfy both cases above on this
     * file, because `HIDDEN` is 50 of its 51.
     */
    it("⚠⚠ more than one linetype name arrives", () => {
      const names = new Set(
        fromDwg()
          .map((e) => e.linetype)
          .filter((v) => typeof v === "string" && v !== "ByLayer"),
      );
      expect(names.size, "every override came back the same name").toBeGreaterThan(1);
    });

    /**
     * ⚠⚠ **THE CONTROL, and it is what says the widths are not all one value.**
     * A table mapping every index to 0.15 would satisfy both cases above on this
     * file, because 0.15 is much the commonest width in it.
     */
    it("⚠⚠ the widths are not all one number", () => {
      const seen = new Set(
        fromDwg()
          .map((e) => e.lineweight)
          .filter((v) => typeof v === "number"),
      );
      expect(seen.size, "every entity got the same width — the table is a constant").toBeGreaterThan(
        2,
      );
    });
  },
);

/* ------------------------------------------------------------------ *
 * The sentinels, measured — §20.4.1's index against §7.3's group 370
 * ------------------------------------------------------------------ */

/**
 * ⛔⛔ **WHAT 29 AND 30 MEAN, ASSERTED WHERE THE TWO CAN BE TOLD APART.**
 *
 * ⚠⚠ **Neither importer can do it**, which is why this reads raw bytes on both
 * sides rather than driving `importDwg`/`importDxf` like the block above:
 * `dwgLineweightMm` answers `null` for 29 and 30 alike, and `dxfImport.inkOf`
 * drops every negative group 370 (`if (n >= 0)`). **A comparison through either
 * one is a comparison of two nulls** — precisely the blindness that let this
 * repository call 29 `BYBLOCK` for a day.
 *
 * ⚠ So the oracle is structural: §20.4.1's lineweight `RC` off the wire, against
 * the twin's group 370 off the text, bucketed per entity TYPE so a count cannot
 * be met by borrowing from another type.
 *
 * ⚠⚠ **Measured 2026-09-20 — twelve cells, 11,532 entities, AC1024 and AC1032,
 * every one exact:**
 *
 * | file | LINE | ARC | LWPOLYLINE | INSERT |
 * |---|---|---|---|---|
 * | `basement` | 4×1005 29×965 30×320 | 4×20 29×418 | 4×210 29×407 | 29×68 30×162 |
 * | `6200-004 GUEST ROOM` | 4×4020 29×563 30×12 | 4×80 29×138 | 4×840 29×848 | 29×303 30×6 |
 * | `Amalagtive_template` | 4×1005 29×192 30×12 | 4×20 29×53 | 4×210 29×147 | 29×12 30×6 |
 *
 * against `370 15` ↔ index 4, group 370 ABSENT ↔ index 29, `370 -2` ↔ index 30.
 *
 * ⛔ **And this is what settles §9's `CELWEIGHT`.** The header packs it as
 * `FLAGS & 0x001F`, which reads **29 in all 21 files of the corpus** while all
 * three twins say `$CELWEIGHT -1`. That was recorded three separate times as an
 * unresolved off-by-one between the mask and the enum. **There was never a
 * disagreement**: 29 IS `BYLAYER`, `BYLAYER` IS −1, and the wrong half was this
 * repository's own sentinel table. See `dwgHeaderSection.ts`.
 */
const TWINS = [
  { dwg: `${CORPUS}basement.dwg`, dxf: `${CORPUS}basement_v1.dxf` },
  { dwg: realName(`${CORPUS}6200-004 GUEST ROOM.dwg`), dxf: realName(`${CORPUS}6200-004 GUEST ROOM.dxf`) },
  { dwg: `${CORPUS}Amalagtive_template.dwt`, dxf: `${CORPUS}Amalagtive_template.dxf` },
] as const;

/** §20.3's fixed type codes for the four entities both readers agree on. */
const TYPES: readonly [string, number, (d: Uint8Array, a: boolean, b: boolean) => { common: DwgCommonEntity } | null][] = [
  ["LINE", 0x13, readDwgLine],
  ["ARC", 0x11, readDwgArc],
  ["LWPOLYLINE", 0x4d, readDwgLwPolyline],
  ["INSERT", 0x07, readDwgInsert],
];

/** Every §20.4.1 lineweight index this drawing carries, per entity type. */
function dwgIndices(path: string): Map<string, Map<number, number>> {
  const bytes = readFileSync(path) as Uint8Array;
  const version = new TextDecoder("latin1").decode(bytes.subarray(0, 6));
  const out = new Map<string, Map<number, number>>();
  const system = readDwgSystemHeader(bytes);
  if (!system) return out;
  const pages = readDwgPageMap(bytes, system.pageMapAddress);
  const page = pages?.find((p) => p.number === system.sectionMapId);
  if (!pages || !page) return out;
  const sections = readDwgSectionMap(bytes, page.address);
  const objectSection = sections?.find((x) => x.name === "AcDb:AcDbObjects");
  const handleSection = sections?.find((x) => x.name === "AcDb:Handles");
  if (!objectSection || !handleSection) return out;
  const objects = assembleDwgSection(bytes, pages, objectSection);
  const handles = assembleDwgSection(bytes, pages, handleSection);
  if (!objects || !handles) return out;
  const map = readDwgObjectMap(handles);
  if (!map) return out;
  const r2010 = dwgIsR2010Plus(version);
  const r2013 = dwgIsR2013Plus(version);
  for (const [label, type, read] of TYPES) {
    const hist = new Map<number, number>();
    for (const row of map) {
      const pre = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, r2010);
      if (!pre || pre.type !== type) continue;
      const end = Math.min(row.offset + pre.size + 16, objects.length);
      const r = read(objects.subarray(row.offset, end), r2010, r2013);
      // ⚠ The reader refuses a type it does not own, so a null here is an
      // object this walk should not have offered it — not a width of zero.
      if (!r) continue;
      hist.set(r.common.lineweight, (hist.get(r.common.lineweight) ?? 0) + 1);
    }
    out.set(label, hist);
  }
  return out;
}

/**
 * The twin's group 370 per entity type — `null` for the group being ABSENT.
 *
 * ⚠⚠ **Absent is the ByLayer case and it is NOT the same as `370 -1`.** The
 * reference application omits the group entirely rather than writing −1, so a
 * scan that only collected the 370s it found would see 1,005 lines in
 * `basement_v1.dxf` and miss 1,285.
 */
function dxfLineweights(path: string): Map<string, Map<number | null, number>> {
  const text = readFileSync(path, "utf8") as string;
  const lines = text.split("\n");
  const out = new Map<string, Map<number | null, number>>();
  const wanted = new Set(TYPES.map(([label]) => label));
  let type: string | null = null;
  let lw: number | null = null;
  const flush = () => {
    if (type === null || !wanted.has(type)) return;
    const hist = out.get(type) ?? new Map<number | null, number>();
    hist.set(lw, (hist.get(lw) ?? 0) + 1);
    out.set(type, hist);
  };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i]!.trim();
    const value = lines[i + 1]!.trim();
    if (code === "0") {
      flush();
      type = value;
      lw = null;
    } else if (code === "370" && type !== null) {
      lw = Number(value);
    }
  }
  flush();
  return out;
}

withPrivate(TWINS.flatMap((t) => [t.dwg, t.dxf])).describe(
  "⛔⛔ 29 is BYLAYER and 30 is BYBLOCK — against the twins, per entity type",
  { timeout: 120_000 },
  () => {
    for (const twin of TWINS) {
      const name = twin.dwg.slice(CORPUS.length);
      it(`⛔ ${name}: every index accounts for exactly its group-370 bucket`, () => {
        const mine = dwgIndices(twin.dwg);
        const theirs = dxfLineweights(twin.dxf);
        const rows: string[] = [];
        const wrong: string[] = [];
        let compared = 0;
        for (const [label] of TYPES) {
          const indices = mine.get(label) ?? new Map<number, number>();
          const widths = theirs.get(label) ?? new Map<number | null, number>();
          for (const [index, count] of indices) {
            /**
             * ⚠ The whole claim: `dwgLineweightToDxf370` gives the index's DXF
             * spelling, and BYLAYER's `-1` is written in an ENTITY by omitting
             * the group altogether. ⚠⚠ That omission is the difference between
             * this oracle and the header's — `$CELWEIGHT -1` IS written — and
             * it is why `null` is substituted for `-1` here and nowhere else.
             */
            const group370 = dwgLineweightToDxf370(index);
            if (group370 === null) {
              /**
               * ⛔⛔ **AN INDEX THE TABLE CANNOT NAME IS A FAILURE HERE, NOT AN
               * "absent" BUCKET — and this arm exists because the first draft
               * of this case went BLIND under mutation.** It read
               * `index === DWG_LINEWEIGHT_BYLAYER ? null : group370`, so moving
               * `DWG_LINEWEIGHT_BYLAYER` to 28 moved BOTH sides at once: index
               * 29 stopped being ByLayer AND stopped having a spelling, landed
               * in the same `null` bucket, and all three cross-format cases went
               * on passing. *A property test borrows its terms from the thing it
               * is testing* — the mutant died elsewhere, so the blindness would
               * have shipped behind a green kill.
               */
              wrong.push(`${label}: index ${index} on ${count} entities names no width and no sentinel`);
              compared += count;
              continue;
            }
            // ⚠ An ENTITY spells ByLayer by omitting group 370 altogether. The
            // header does NOT — `$CELWEIGHT -1` is written — which is why this
            // substitution lives here and not in `dwgLineweightToDxf370`.
            const spelling: number | null = group370 === -1 ? null : group370;
            const twinCount = widths.get(spelling) ?? 0;
            compared += count;
            rows.push(`${label} ${index}×${count} ↔ 370 ${spelling ?? "absent"}×${twinCount}`);
            if (twinCount !== count) {
              wrong.push(`${label}: index ${index} on ${count} here, 370 ${spelling ?? "absent"} on ${twinCount} in the twin`);
            }
          }
        }
        // ⚠ Non-vacuity first: an empty walk agrees with everything, and this
        // file has been bitten by exactly that — see the docblock above.
        expect(compared, `${name}: nothing was compared`).toBeGreaterThan(1000);
        expect(wrong, `${rows.join("; ")}`).toEqual([]);
      });
    }

    /**
     * ⛔⛔ **THE CONTROL, and it is what makes the cases above refutable.**
     * If 29 and 30 occurred in equal numbers, swapping their meanings would
     * still pass everywhere. They do not: `basement.dwg`'s LINEs are 965 and
     * 320, and its INSERTs 68 and 162 — so the swap fails on both, in opposite
     * directions.
     */
    it("⛔⛔ swapping BYLAYER and BYBLOCK would be CAUGHT — they are not equinumerous", () => {
      const mine = dwgIndices(TWINS[0]!.dwg);
      for (const label of ["LINE", "INSERT"]) {
        const hist = mine.get(label)!;
        const byLayer = hist.get(DWG_LINEWEIGHT_BYLAYER) ?? 0;
        const byBlock = hist.get(DWG_LINEWEIGHT_BYBLOCK) ?? 0;
        expect(byLayer, `${label}: no BYLAYER entity — the swap is untestable`).toBeGreaterThan(0);
        expect(byBlock, `${label}: no BYBLOCK entity — the swap is untestable`).toBeGreaterThan(0);
        expect(byLayer, `${label}: equal counts, so a swap passes`).not.toBe(byBlock);
      }
    });

    /**
     * ⛔ **BYLWDEFAULT IS UNWITNESSED, AND THIS CASE SAYS SO OUT LOUD** rather
     * than leaving the absence to be discovered as an agreement. *A measured
     * absence decays silently*: the day a drawing arrives with an entity set to
     * Default, this goes red and the third sentinel can stop being an inference.
     */
    it("⛔ no entity in any twin carries `370 -3` — 31 is still inferred", () => {
      const seen: string[] = [];
      for (const twin of TWINS) {
        for (const [label, hist] of dxfLineweights(twin.dxf)) {
          if ((hist.get(-3) ?? 0) > 0) seen.push(`${twin.dxf.slice(CORPUS.length)} ${label}`);
        }
      }
      expect(seen, "a witness for BYLWDEFAULT has arrived — wire it and delete this").toEqual([]);
    });
  },
);
