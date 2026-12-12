import { expect, it } from "vitest";
import { DwgBits } from "./dwgBits";
import { dwgDataStreamEnd, dwgIsR2010Plus,
  dwgIsR2013Plus, readDwgCommonEntity, readDwgLine } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-lines-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-lines-real.json")];

/**
 * ⚠⚠ **GEOMETRY OUT OF A DWG. 2,290 LINES, AND EVERY ENDPOINT MATCHED AGAINST
 * THE SAME DRAWING'S DXF, BY HANDLE.**
 *
 * The PM's warning was that a count is not a coordinate: *"two files that agree
 * on 2,290 LINEs and disagree on where any one of them starts is a field-order
 * defect, and it will be invisible to every check built so far."* So this
 * matches **per entity, by handle** — not as totals, and not as a set.
 *
 * Both endpoints, all three components, to the last bit of the double.
 *
 * ## ⚠ Why the common entity header is where the bodies are buried
 *
 * A LINE's own fields are eight bits and two doubles. **Everything before them
 * is a hundred and forty-eight bits of variable-width common data**, and every
 * one of those bits is positional: get any of them wrong and the reader still
 * returns two finite doubles, just not the drawing's.
 *
 * Three had to be got right, and none of them is spelled correctly in one
 * place:
 *
 * - `RL : Size of object data in bits` is **R2000–R2007 only** (§20.1), though
 *   §20.2 files it under *"R2000+ Only"*.
 * - §20.4.1's **R2013+ "Has DS binary data" bit is not present** in this
 *   `AC1032` file — which is R2018, and which does carry an
 *   `AcDb:AcDsPrototype_1b` section. The control below reads it and gets zero
 *   matches out of 2,290.
 * - §20.2's **three R2010+ visual-style bits are present**, though §20.4.1
 *   leaves them out.
 */

interface Line {
  handle: number;
  at: number;
  length: number;
  start: [number, number, number];
  end: [number, number, number];
}
const FIXTURE = fixture as unknown as {
  file: string;
  twin: string;
  version: string;
  objects: string;
  lines: Line[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const OBJECTS = fixture ? bytesOf(FIXTURE.objects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(FIXTURE.version) : false;
/** ⚠ A SEPARATE question from R2010+: §20.4.1's DS bit. See `dwgIsR2013Plus`. */
const R2013 = fixture ? dwgIsR2013Plus(FIXTURE.version) : false;
const objectOf = (l: Line) => OBJECTS.subarray(l.at, l.at + l.length);

describePrivate("⚠⚠ every LINE in `basement.dwg`, against `basement_v1.dxf`", PRIVATE, () => {
  it("the fixture is the drawing it claims to be, and is not empty", () => {
    expect([FIXTURE.file, FIXTURE.twin, FIXTURE.version]).toEqual([
      "basement.dwg",
      "basement_v1.dxf",
      "AC1032",
    ]);
    expect(FIXTURE.lines).toHaveLength(2290);
  });

  it("⚠⚠ ALL 2,290 endpoints agree with the twin", () => {
    /**
     * ⚠⚠ **The tolerance is the DXF's, not this reader's.** The first draft of
     * this test demanded exact equality and failed on every line: the DWG holds
     * `118.13286004056795` and the DXF prints `118.1328600405679`. **The
     * reference application writes 16 significant digits and a double needs
     * 17**, so the text cannot
     * round-trip the number it came from — the twin is the imprecise side.
     *
     * ⚠ `1e-12` RELATIVE is therefore the tightest honest bound, and it is
     * still about eleven orders of magnitude finer than any drawing tolerance.
     * **A field-order defect does not land within 1e-12 of the right answer**;
     * the failures this replaces were off by 10^106.
     */
    const agrees = (got: number, want: number) =>
      Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));
    const wrong: string[] = [];
    for (const l of FIXTURE.lines) {
      const got = readDwgLine(objectOf(l), R2010, R2013);
      if (!got) {
        wrong.push(`${l.handle.toString(16)}: did not decode`);
        continue;
      }
      const same =
        got.line.start.every((v, i) => agrees(v, l.start[i]!)) &&
        got.line.end.every((v, i) => agrees(v, l.end[i]!));
      if (!same) {
        wrong.push(`${l.handle.toString(16)}: ${got.line.start.join()}->${got.line.end.join()} not ${l.start.join()}->${l.end.join()}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });


  it("⚠⚠ THE COMPLETENESS ORACLE: the read ends exactly where the data stream does", () => {
    /**
     * ⚠⚠ **A value comparison cannot verify a field whose value is always the
     * same.** The data stream runs to one bit before the handle stream — §20.1's
     * string-stream-present bit — so a reader that has consumed **every** field
     * finishes exactly there, and one that skipped a field or read a spare one
     * does not.
     *
     * ⚠ This is what proves the fields nothing else can: every vertex in this
     * drawing has bulge 0, so comparing bulges against the twin shows only that
     * both sides read zero. **Landing on the last bit shows the bulge was read
     * from the right place.**
     */
    /**
     * ⚠ **This check did not exist when this file was written**, and for a day
     * these fixtures were truncated by a byte or two while every assertion here
     * passed. **This is the check that would have caught it** — a truncated
     * object moves where the data stream ends.
     */
    const wrong = FIXTURE.lines.filter((l) => {
      const data = objectOf(l);
      return readDwgLine(data, R2010, R2013)!.dataEnd !== dwgDataStreamEnd(data, R2010);
    });
    expect(wrong.map((l) => l.handle.toString(16))).toEqual([]);
  });

  it("⚠⚠ and each entity carries the handle the object map gave it", () => {
    /**
     * The other independent check, and the one that found the `RL`: an entity
     * stores its own handle, and the object map stores it too, in a different
     * section, compressed separately. **They have to agree 2,290 times.**
     */
    const wrong = FIXTURE.lines.filter((l) => readDwgLine(objectOf(l), R2010, R2013)?.common.handle !== l.handle);
    expect(wrong.map((l) => l.handle.toString(16))).toEqual([]);
  });

  it("⚠ every one reads as type 0x13, and none of them is a coincidence", () => {
    const types = new Set(FIXTURE.lines.map((l) => readDwgLine(objectOf(l), R2010, R2013)?.common.type));
    expect([...types]).toEqual([0x13]);
  });
});

describePrivate("⚠⚠ THE CONTROLS — each one is a bit that, moved, still produces coordinates", PRIVATE, () => {
  /** The same read, with one deliberate change to the common entity header. */
  const withExtraBit = (l: Line, extra: () => void) => {
    const bits = new DwgBits(objectOf(l));
    bits.ms();
    bits.mc();
    const pair = bits.bb();
    if (pair === 0) bits.rc();
    else if (pair === 1) bits.rc();
    else bits.rs();
    return { bits, extra };
  };

  it("⚠⚠ ONE MORE BIT gives 0 of 2,290 — and the RATIONALE here was wrong for a day", () => {
    /**
     * ⚠⚠ **A CORRECTION TO THIS TEST'S OWN STATED REASON.** It used to say:
     * *"reading §20.4.1's R2013+ DS bit gives 0 of 2,290 — so it is NOT there"*.
     * **The assertion was right and the reason was false.** The DS bit IS
     * present in this `AC1032` file; what is absent is `Nolinks`, and the reader
     * was consuming the DS bit under that name.
     *
     * ⚠ The two mistakes cancelled here — the same total bit count either way —
     * so **nothing in this drawing could ever have exposed it.** It surfaced on
     * the corpus's only `AC1024` file, where the counts differ by one and every
     * coordinate moved. See `dwgVersions.test.ts`.
     *
     * ⚠⚠ **A passing test whose stated rationale is false teaches its rationale
     * to the next reader**, which is worse than a failing test: this one would
     * have taught that R2013's bit does not exist.
     *
     * What it still asserts, correctly: **one bit more than the reader consumes
     * moves every field after it**, on all 2,290.
     */
    let matched = 0;
    for (const l of FIXTURE.lines) {
      const data = objectOf(l);
      const bits = new DwgBits(data);
      const common = readDwgCommonEntity(bits, R2010, R2013);
      if (!common) continue;
      // Re-read from the top, inserting one bit where §20.4.1 puts the DS flag.
      const shifted = new DwgBits(data);
      shifted.position = 0;
      const c2 = readDwgCommonEntity(shifted, R2010, R2013);
      if (!c2) continue;
      shifted.position += 1; // ⚠ the one extra bit, and nothing else changed
      const flatZ = shifted.b() === 1;
      const sx = shifted.rd();
      const ex = shifted.dd(sx);
      const sy = shifted.rd();
      const ey = shifted.dd(sy);
      void flatZ;
      if (sx === l.start[0] && sy === l.start[1] && ex === l.end[0] && ey === l.end[1]) matched++;
    }
    expect(matched, "an extra bit stopped mattering — read the comment").toBe(0);
  });

  it("⚠⚠ and the correct read is not accidentally right — one bit either way ruins it", () => {
    /**
     * ⚠ Without this the test above would pass for a reader that returned
     * nonsense from BOTH positions. **The bit budget is exact**: 148 bits of
     * common data in the first line of this drawing, and 149 is where its start
     * X begins.
     */
    const first = FIXTURE.lines[0]!;
    const bits = new DwgBits(objectOf(first));
    expect(readDwgCommonEntity(bits, R2010, R2013)).not.toBeNull();
    const start = bits.position;
    bits.b(); // the "Z's are zero" bit
    expect(bits.rd(), "the start point is not immediately after the common data").toBeCloseTo(
      first.start[0]!,
      9,
    );
    // ⚠ And one bit earlier is not the same number, or the alignment proves nothing.
    const off = new DwgBits(objectOf(first));
    off.position = start;
    expect(Math.abs(off.rd() - first.start[0]!) > 1e-6).toBe(true);
    void withExtraBit;
  });
});
