import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { exportDxf } from "./dxf";
import { makeLayer } from "../scene/layer";

/**
 * ⛔⛔⛔ **`dxf.ts` NAMES THIS AS THE COMMONEST REASON A FILE IS REJECTED, AND
 * NOTHING WAS WATCHING IT.**
 *
 * Two lines above the write, `dxf.ts` says: *"MANDATORY in R2000: the plot-style
 * handle. A LAYER record without one is the single commonest reason a
 * hand-written AC1015 file is rejected."*
 *
 * ⚠⚠ Deleting `w.push(390, "F")` from every LAYER record passed **12,288 tests
 * AND the `ezdxf` oracle — 0 errors, 0 fixes.** Measured 2026-09-19 by the
 * session that wired the oracles in, as a deliberate attempt to prove the new
 * `dxf-oracle` gate step could fail. It could not fail on this.
 *
 * ▶ So this is the guard for a property the source already knew mattered, that
 * no test and no independent reader could see. **A prose claim beside correct
 * code is not a guard** — it is the shape that cost this project months on the
 * DWG terminator, where a comment reading *"strictly optional"* was true of our
 * own decoder and false of the reference application's.
 *
 * ## ⚠ Why an independent reader cannot stand in for this
 *
 * `ezdxf` is permissive by design: it also accepted 40 entities naming a layer
 * the LAYER table never defines, creating them on demand without so much as a
 * fix. **An oracle that repairs is an oracle that cannot see the damage**, which
 * is why the PDF side judges poppler's stderr and why this one is asserted here
 * rather than delegated.
 */

/**
 * ⛔ **The corpus agrees, and that is what makes this a rule rather than a
 * preference.** Measured 2026-09-19 over every `.dxf` in the drawing corpus,
 * counting LAYER records and how many carry group 390:
 *
 * | file | version | LAYER | with 390 |
 * |---|---|---:|---:|
 * | `6200-004 GUEST ROOM.dxf` | AC1032 | 553 | **553** |
 * | `Amalagtive_template.dxf` | AC1032 | 78 | **78** |
 * | `basement_v1.dxf` | AC1027 | 96 | **96** |
 * | nine `gen-*.dxf` | AC1015 | 1 each | **1 each** |
 *
 * **736 of 736, with no exceptions**, and 727 of those from the three drawings
 * the reference application itself wrote. ⚠ The nine AC1015 files are generated
 * rather than the reference application's output, so they corroborate the R2000-era
 * shape without being evidence about the reference application — recorded that way
 * round rather than folded into one number.
 */
describe("⛔⛔ every R2000+ LAYER record carries its plot-style handle", () => {
  /** A drawing with layers that differ in every flag the writer branches on. */
  const drawing = (): Drawing => {
    const d = new Drawing("ps", "PlotStyle");
    const walls = makeLayer("WALLS", "#ff0000");
    walls.locked = true;
    d.addLayer(walls);
    const hidden = makeLayer("HIDDEN", "#00ff00");
    hidden.frozen = true;
    hidden.plot = false;
    d.addLayer(hidden);
    const off = makeLayer("OFF-LAYER", "#0000ff");
    off.on = false;
    d.addLayer(off);
    return d;
  };

  /** Group pairs of a written DXF, as `[code, value]`. */
  const pairs = (text: string): [string, string][] => {
    const lines = text.split("\n").map((l) => l.trim());
    const out: [string, string][] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) out.push([lines[i]!, lines[i + 1]!]);
    return out;
  };

  /** Every LAYER record, as the group pairs between its `0` and the next. */
  const layerRecords = (text: string): [string, string][][] => {
    const recs: [string, string][][] = [];
    let cur: [string, string][] | null = null;
    for (const [code, value] of pairs(text)) {
      if (code === "0") {
        if (cur) recs.push(cur);
        cur = value === "LAYER" ? [] : null;
        continue;
      }
      cur?.push([code, value]);
    }
    if (cur) recs.push(cur);
    return recs;
  };

  it("⛔⛔⛔ R2000 — no LAYER record may be written without group 390", () => {
    const out = exportDxf(drawing(), "R2000", "millimeters");
    const recs = layerRecords(out.text);

    // ⚠ Vacuity: a parser that finds nothing passes an "all of them" assertion
    // for free, and this file's whole subject is a check that could not fail.
    // `0` plus the three added.
    expect(recs.length, "no LAYER records were found — the walk is broken, not the writer").toBe(4);

    const missing = recs
      .filter((r) => !r.some(([code]) => code === "390"))
      .map((r) => r.find(([code]) => code === "2")?.[1] ?? "<unnamed>");
    expect(
      missing,
      "a LAYER record has no plot-style handle. `dxf.ts` calls this the single " +
        "commonest reason a hand-written AC1015 file is rejected, and 736 of 736 " +
        "LAYER records in the drawing corpus carry one. ezdxf will NOT catch this.",
    ).toEqual([]);
  });

  /**
   * ⚠ The handle is the same in all of them and that is deliberate — `F` is the
   * placeholder every layer points at. Pinned so a future change that varies it
   * per layer has to say why.
   */
  it("⚠ the handle is `F` on every layer, not merely present", () => {
    const out = exportDxf(drawing(), "R2000", "millimeters");
    const handles = layerRecords(out.text).map(
      (r) => r.find(([code]) => code === "390")?.[1] ?? "<absent>",
    );
    expect(handles.length).toBe(4);
    expect(new Set(handles)).toEqual(new Set(["F"]));
  });

  /**
   * ⛔ **R12 must NOT carry it**, and this is the arm that stops the fix above
   * from being applied everywhere. Group 390 is an R2000 addition; writing it
   * into an R12 file is a different defect wearing the same diff.
   */
  it("⛔ R12 carries no group 390 at all", () => {
    const out = exportDxf(drawing(), "R12", "millimeters");
    const recs = layerRecords(out.text);
    expect(recs.length, "no LAYER records found in the R12 output").toBeGreaterThan(0);
    const present = recs
      .filter((r) => r.some(([code]) => code === "390"))
      .map((r) => r.find(([code]) => code === "2")?.[1] ?? "<unnamed>");
    expect(present, "R12 has no group 390; writing one is its own defect").toEqual([]);
  });
});
