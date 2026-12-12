import { describe, expect, it } from "vitest";
// ⚠ The same escape hatch, for the same reason, as `dxfHatchOracle.test.ts`:
// this repo has NO `@types/node` and `tsconfig.json` is a DOM config.
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { importDxf, plainFromMText } from "./dxfImport";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dxf-mleader-real.dxf"), extractPath("dxf-mleader-real.expected.json")];

/**
 * DXF MULTILEADER import, as §8.11's LEADER dimensions (spec.md §13.2).
 *
 * ⚠⚠ **Held to the same standard as HATCH and DIMENSION: an INDEPENDENT
 * implementation.** The expectations in `draft-fixtures/dxf-mleader-real.expected.json`
 * come from **ezdxf 1.4.4** reading the original drawing, not from this importer
 * and not from the DXF specification. Across all three real files that is
 * **129 leader lines, and every arrow point, bend, landing length, note, text
 * height and layer agreed** — measured before this fixture was cut down.
 *
 * ⚠ **The extraction was PROVEN faithful** — and is no longer hermetic: it is a
 * real drawing's data, so since 2026-10-10 it lives under the private root
 * (`src/testing/privateRoot.ts`) and this file SKIPS without it. Five MULTILEADER
 * records are lifted verbatim out of `6200-004 GUEST ROOM.dxf` (indices 0, 2, 3,
 * 19 and 88) into a 15 KB DXF; ezdxf reading the fixture returns the same text,
 * char height, bends, doglegs and vertices as ezdxf reading the 30 MB original.
 * They were chosen to cover what the population actually varies over: one with
 * TWO leaders, one whose single leader has THREE leader lines, one carrying
 * MTEXT formatting codes, and two more text heights.
 *
 * ⚠⚠ **The reason this entity needs an ordered pair stream, worse than HATCH.**
 * `CONTEXT_DATA{`, `LEADER{` and `LEADER_LINE{` nest three deep and reuse group
 * codes at every level: `10`/`20` is the content base point, then the last leader
 * point, then a leader-line vertex; `40` is the content scale and then the dogleg
 * length; and **`304` is both the note's text and the literal `LEADER_LINE{` that
 * opens a nesting level**. A flattened code map cannot separate any of them, and
 * the failure would be a note attached to the wrong arrow.
 */

const FIXTURE = extractPath("dxf-mleader-real.dxf");

type Ez = {
  handle: string;
  layer: string;
  text: string | null;
  charHeight: number;
  contextScale: number;
  arrowSize: number;
  landingGap: number;
  leaders: { bend: [number, number]; dogleg: number; lines: [number, number][][] }[];
};

// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const expected = (privateJson("dxf-mleader-real.expected.json") ?? []) as Ez[];

type Leader = {
  dimType: string;
  origin1: { x: number; y: number };
  origin2: { x: number; y: number };
  textOverride?: string;
  overrides?: Record<string, number>;
  layerId: string;
};

const result = () => {
  let n = 0;
  return importDxf(readFileSync(FIXTURE, "latin1"), () => `e${++n}`);
};

const leaders = () =>
  result().entities.filter(
    (e) => e.type === "dimension" && (e as unknown as Leader).dimType === "leader",
  ) as unknown as Leader[];

/**
 * ezdxf's side flattened into the SAME shape Draft produces — one row per leader
 * LINE, the note on the first only.
 *
 * ⚠⚠ **This is the population check**, and it is written out rather than assumed
 * because four separate measurement errors in this repo's DXF work were two lists
 * that were not the same list. An mleader with three leader lines is three leader
 * dimensions, so comparing 5 records against 7 entities pairwise would look like
 * a defect in the importer.
 */
const flattened = expected.flatMap((m) => {
  const rows: { arrow: [number, number]; bend: [number, number]; dogleg: number; text: string; height: number; layer: string }[] = [];
  for (const ld of m.leaders) {
    for (const line of ld.lines) {
      rows.push({
        arrow: line[0],
        bend: ld.bend,
        dogleg: ld.dogleg,
        text: rows.length === 0 ? plainFromMText(m.text ?? "") : "",
        height: m.charHeight,
        layer: m.layer,
      });
    }
  }
  return rows;
});

describePrivate("DXF MULTILEADER import, against an independent implementation", PRIVATE, () => {
  it("produces one leader dimension per leader LINE, not per record", () => {
    expect(expected.length).toBe(5);
    // 5 records, 8 leader lines — the difference is the whole point of the check.
    expect(flattened.length).toBe(8);
    expect(leaders().length).toBe(flattened.length);
  });

  it("no longer reports MULTILEADER as unsupported", () => {
    const r = result();
    expect([...r.unsupported.keys()]).not.toContain("MULTILEADER");
    expect(r.skipped).toBe(0);
  });

  flattened.forEach((want, i) => {
    describe(`leader line ${i} (${want.text || "no note"})`, () => {
      it("points its arrow where the file does", () => {
        const got = leaders()[i];
        expect(got.origin1.x).toBeCloseTo(want.arrow[0], 9);
        expect(got.origin1.y).toBeCloseTo(want.arrow[1], 9);
      });

      it("bends where the file does", () => {
        const got = leaders()[i];
        expect(got.origin2.x).toBeCloseTo(want.bend[0], 9);
        expect(got.origin2.y).toBeCloseTo(want.bend[1], 9);
      });

      /**
       * ⚠⚠ **The landing length and the text height ride as per-entity
       * OVERRIDES**, because the file states them per mleader and Draft's style
       * would otherwise supply its own. A note that took Draft's default landing
       * would sit away from the line that leads to it, and one that took Draft's
       * default height would be wrong by a factor of up to twelve on these
       * sheets — 4.5 against 2.5 — on every note at once, which reads as a
       * different drawing rather than as a bug.
       */
      it("carries the file's own landing length and text height", () => {
        const got = leaders()[i];
        expect(got.overrides?.leaderLanding).toBeCloseTo(want.dogleg, 9);
        expect(got.overrides?.textHeight).toBeCloseTo(want.height, 9);
      });

      /**
       * ⚠ **The note goes on the FIRST leader line only.** An mleader with three
       * lines is one note against three things, and repeating the words three
       * times says something the drawing does not.
       */
      it("carries the note, and only once per record", () => {
        expect(leaders()[i].textOverride ?? "").toBe(want.text);
      });

      it("lands on the layer the record names", () => {
        expect(leaders()[i].layerId).toBe(want.layer);
      });
    });
  });

  /**
   * ⚠ **The context SCALE is recorded and deliberately NOT applied.** These five
   * records carry scales of 4, 16 and 48 beside char heights of 0.375, 1.5 and
   * 4.5 — and the drawn text height is the char height, full stop. Applying the
   * scale would import a 4.5 note at 216 units. Checked against ezdxf's own
   * rendering, which emits TEXT of height 0.375 for the 0.375 × 4.0 record.
   */
  it("does not multiply the stated sizes by the context scale", () => {
    const scales = expected.map((m) => m.contextScale);
    expect(scales).toContain(48);
    expect(new Set(scales).size).toBeGreaterThan(1);
    for (const got of leaders()) {
      expect(got.overrides?.textHeight).toBeLessThan(5);
    }
  });
});
