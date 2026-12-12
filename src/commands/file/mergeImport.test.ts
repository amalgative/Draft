import { describe, expect, it } from "vitest";
import { mergeDxf, mergeDwg } from "./mergeImport";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { makeLine } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import type { CommandDef } from "../types";

/**
 * The MERGE door, which had no test file at all.
 *
 * ⚠⚠ `mergeDxf` is the ONLY caller of `importDxf` in the app, so every §13.2
 * report a DXF can produce is emitted from here and nothing was asserting that
 * any of them fired. A counter wired to a field nobody echoes reads exactly like
 * a counter wired to a drafter.
 */
const insert = (name: string, sx: number, sy: number): string =>
  ["0", "INSERT", "8", "0", "2", name, "10", "0", "20", "0",
   "41", String(sx), "42", String(sy)].join("\n");

const dxf = (body: string): string =>
  ["0", "SECTION", "2", "ENTITIES", body, "0", "ENDSEC", "0", "EOF"].join("\n");

function run(text: string) {
  const drawing = new Drawing("d", "D");
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${n++}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  const ok = mergeDxf(ctx, text, "DXF");
  return { ok, said };
}

const uneven = (said: { text: string; severity?: string }[]) =>
  said.filter((s) => /scale on each axis/.test(s.text));

describe("§13.2 — an unequal block scale is DRAWN now, so nothing is said about it", () => {
  /**
   * ⛔ **These tests asserted the report — "Draft applies one of them to both, so
   * it arrived the wrong shape" — and it was TRUE until 2026-09-23.** The block
   * walk drew `{x:2, y:1}` as a uniform 2 then; it draws the stretch now
   * (`transformEntityParts`), so the sentence would be false and the report was
   * removed with the defect. What stays pinned is the silence, across the three
   * cases that each had a reason to speak once — and that nothing ELSE on the
   * import names the scale, since an echo reworded elsewhere would slip past a
   * test keyed to the old words alone.
   */
  it("⚠⚠ says NOTHING for a genuine 2 by 1 — it arrives the right shape", () => {
    const { ok, said } = run(dxf(insert("A", 2, 1)));
    expect(ok).toBe(true);
    expect(uneven(said)).toEqual([]);
    expect(said.filter((s) => /scale|shape/i.test(s.text))).toEqual([]);
  });

  it("⚠⚠ says NOTHING for a mirror, which is drawn correctly", () => {
    // The removed counter fired here, on 69 of 309 references in one real
    // drawing. That density is what gets a warning switched off.
    expect(uneven(run(dxf(insert("A", -1, 1))).said)).toEqual([]);
  });

  it("says nothing for a uniform scale", () => {
    expect(uneven(run(dxf(insert("A", 2, 2))).said)).toEqual([]);
  });
});

describe("⛔ a DXF dimension at an angle Draft cannot hold is SAID to be approximated", () => {
  // Type 0 at 30°, measuring between (0,0) and (40,10): neither an axis nor
  // the points' own direction. The same record at the points' angle is exact.
  const rotated = (angle: string) =>
    ["0", "DIMENSION", "8", "0", "70", "32", "10", "0", "20", "40",
     "13", "0", "23", "0", "14", "40", "24", "10", "50", angle].join("\n");
  const said = (angle: string) => run(dxf(rotated(angle))).said;

  it("one approximated dimension is one sentence, a notice and not an error", () => {
    const lines = said("30").filter((s) => /measures along an angle/.test(s.text));
    expect(lines.map((s) => s.text)).toEqual([expect.stringContaining("1 dimension measures along an angle")]);
    expect(lines.every((s) => s.severity !== "error")).toBe(true);
  });

  it("⚠ THE CONTROL: a rotated dimension along its own points is exact, and nothing is said", () => {
    const along = String((Math.atan2(10, 40) * 180) / Math.PI);
    expect(said(along).map((s) => s.text).join(" | ")).not.toContain("along an angle");
    expect(said("90").map((s) => s.text).join(" | ")).not.toContain("along an angle");
  });
});

describe("⚠⚠ mergeDwg — the door that did not exist", () => {
  /**
   * ⚠⚠ **`importDwg` HAD NO CALLER IN THE APPLICATION.** Twenty entity types
   * read straight out of the bytes against the format's published specification, three real
   * drawings, a completeness oracle and a 298-line document — all reachable from
   * the tests and from nothing else. A DWG could only be opened by converting it
   * through an EXTERNAL program first, so on a machine without one the import
   * failed outright while a reader that could have opened the file sat in the
   * same build.
   *
   * ⚠ The sweep that finds this is *"which exports have no non-test caller"*,
   * and it is the same shape as `startBridge` having none, recorded eight weeks
   * ago. **Nobody pointed it at `src/io/`.**
   */
  const layer = (id: string) => ({ id, name: id, color: "#fff" }) as never;

  function runDwg(result: Partial<Record<string, unknown>>) {
    const drawing = new Drawing("d", "D");
    const said: { text: string; severity?: string }[] = [];
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `m${n++}`,
      echo: (text: string, severity?: string) => said.push({ text, severity }),
    } as unknown as Parameters<CommandDef["run"]>[0];
    const full = {
      entities: [], blocks: [], layers: [], layouts: [], unmapped: new Map<number, number>(), unmappedNames: new Map<number, string>(),
      // ⚠ `as never` below blinds tsc to a missing field, which is how a REQUIRED
      // one reached RUNTIME as undefined. Listed by hand for that reason.
      unreadable: 0, cyclicReferences: 0, attributesCollapsed: 0, mtextFormatting: 0, linetypeUndefined: 0, viewportFrozenLayers: 0, untestedVersion: null,
      dimensionsApproximated: 0,
      // ⚠ And fix/093's tapered polylines.
      polylineWidthsVarying: 0,
      // ⚠ And 0.6.7's dimension styles — the same hazard a third time.
      dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
      textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
      // ⚠⚠ **The hazard above, caught doing exactly what it describes.** Adding
      // `patterns` to `DwgImportResult` as a REQUIRED field left this literal
      // short of it; `as never` kept tsc quiet and 26 tests died at runtime on
      // `Cannot read properties of undefined`. The fix is here rather than a `?.`
      // in the reader — a caller that forgets a required field is the bug.
      patterns: [],
      solids: { placed: 0, triangles: 0, refused: new Map() },
      // ⚠ And again, 2026-10-02: the DWG door gained its MATERIAL table, and 31
      // tests here died on `result.materials is not iterable` before this line.
      materials: [], materialLosses: new Set(),
      ...result,
      unknownPatterns: new Map<string, number>(),
    };
    const ok = mergeDwg(ctx, full as never, "DWG");
    return { ok, said, drawing };
  }

  const line = (id: string, layerId: string) =>
    makeLine(id as never, { x: 0, y: 0 }, { x: 1, y: 1 }, layerId);

  it("⚠⚠ the entities reach the DRAWING — not just the reader's return value", () => {
    /**
     * ⚠ The assertion is on `drawing`, deliberately. Every count reported about
     * this importer so far has been the READER's, and the two had never been
     * compared because nothing put one into a drawing.
     */
    const { ok, drawing } = runDwg({
      layers: [layer("A-WALL")],
      entities: [line("e1", "A-WALL"), line("e2", "A-WALL")],
    });
    expect(ok).toBe(true);
    expect([...drawing.modelSpace().all()]).toHaveLength(2);
  });

  it("⚠ layers arrive BEFORE the entities that name them", () => {
    // The ordering `mergeDxf` records: an entity naming a layer that is not
    // there yet is the failure this order exists to prevent.
    const { drawing } = runDwg({ layers: [layer("A-WALL")], entities: [line("e1", "A-WALL")] });
    expect(drawing.layer("A-WALL")).toBeDefined();
  });

  it("⚠ an existing layer is NOT overwritten by the file's", () => {
    // Merge, not replace: the drafter's own layer settings win over an imported
    // layer of the same name, which is `mergeDxf`'s rule.
    const drawing = new Drawing("d", "D");
    const said: { text: string; severity?: string }[] = [];
    const ctx = {
      drawing, history: new History(), nextId: () => "x",
      echo: (text: string, severity?: string) => said.push({ text, severity }),
    } as unknown as Parameters<CommandDef["run"]>[0];
    const mine = makeLayer("A-WALL");
    drawing.addLayer(mine);
    mergeDwg(ctx, {
      patterns: [],
      solids: { placed: 0, triangles: 0, refused: new Map() },
      materials: [], materialLosses: new Set(),
      dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
      textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
      entities: [line("e1", "A-WALL")], blocks: [], layers: [layer("A-WALL")], layouts: [],
      unmapped: new Map(), unmappedNames: new Map(), unreadable: 0, cyclicReferences: 0, attributesCollapsed: 0,
      unknownPatterns: new Map<string, number>(),
    } as never, "DWG");
    expect(drawing.layer("A-WALL")).toBe(mine);
  });

  it("⚠⚠ it goes through HISTORY, so a wrong import is one Ctrl+Z away", () => {
    const drawing = new Drawing("d", "D");
    const history = new History();
    const ctx = {
      drawing, history, nextId: () => "x", echo: () => {},
    } as unknown as Parameters<CommandDef["run"]>[0];
    mergeDwg(ctx, {
      patterns: [],
      solids: { placed: 0, triangles: 0, refused: new Map() },
      materials: [], materialLosses: new Set(),
      dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
      textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
      entities: [line("e1", "0")], blocks: [], layers: [], layouts: [],
      unmapped: new Map(), unmappedNames: new Map(), unreadable: 0, cyclicReferences: 0, attributesCollapsed: 0,
      unknownPatterns: new Map<string, number>(),
    } as never, "DWG");
    expect([...drawing.modelSpace().all()]).toHaveLength(1);
    history.undo();
    expect([...drawing.modelSpace().all()], "the import could not be undone").toHaveLength(0);
  });

  it("⚠ a file with nothing in it is REFUSED rather than reported as a success", () => {
    const { ok, said } = runDwg({});
    expect(ok).toBe(false);
    expect(said[0]!.severity).toBe("error");
  });

  it("⛔⛔ 3D solids that were NOT placed are said, BY REASON — on a drawing that also had lines", () => {
    const { ok, said } = runDwg({
      entities: [line("e1", "0")],
      solids: { placed: 5, triangles: 60, refused: new Map([["surfaces", 3], ["notStored", 1]]) },
    });
    expect(ok).toBe(true);
    const text = said.map((s) => s.text);
    expect(text).toContain("3 3D solids and surfaces were not imported: their surfaces are of a kind Draft does not read yet.");
    expect(text).toContain("One 3D solid or surface was not imported: its shape is not stored where Draft reads it.");
  });

  it("⛔⛔ …and on a drawing that is NOTHING BUT refused solids, where the reason matters most", () => {
    const { ok, said } = runDwg({ solids: { placed: 0, triangles: 0, refused: new Map([["curves", 2]]) } });
    expect(ok).toBe(false);
    const line2 = said.find((s) => /3D solids/.test(s.text));
    expect(line2?.text).toBe("2 3D solids and surfaces were not imported: their edges follow curves Draft does not read yet.");
    expect(line2?.severity).toBe("error");
  });

  it("⚠ placed solids alone say nothing extra — the summary already counts them", () => {
    const { said } = runDwg({
      entities: [line("e1", "0")],
      solids: { placed: 749, triangles: 219706, refused: new Map() },
    });
    expect(said.filter((s) => /3D solid/.test(s.text))).toEqual([]);
  });

  it("⚠⚠ §13.2 — unreadable objects and unmapped types are BOTH reported", () => {
    /**
     * ⚠ A counter wired to a field nobody echoes reads exactly like a counter
     * wired to a drafter — this file's own opening argument, and `unmapped` is
     * the largest number this importer produces.
     */
    const { said } = runDwg({
      entities: [line("e1", "0")],
      unreadable: 3,
      // 0x4e HATCH — a real loss. 0x2a DICTIONARY — 1,985 of them, and not one
      // is anything a drafter has or wants. 0x33 LAYER — IMPORTED, and it was
      // being reported as lost.
      unmapped: new Map([[0x4e, 19], [0x2a, 1985], [0x33, 108]]),
    });
    const text = said.map((s) => s.text).join(" | ");
    expect(text).toContain("3 objects");
    expect(text).toContain("0x4e");

    /**
     * ⚠⚠ **The false statement, and it reached a drafter on every DWG.**
     * `unmapped` means "read but not turned into an ENTITY", which is literally
     * true of a LAYER — it becomes a LAYER. Measured across the three real
     * drawings: 108, 558 and 78 layers reported lost against 108, 558 and 78
     * built. **The counter was right and the sentence was wrong.**
     */
    expect(text, "a LAYER was reported as not imported, and layers ARE imported").not.toContain(
      "0x33",
    );

    /**
     * ⚠ 6,980 dictionaries across three drawings — over half the bucket, and
     * nothing a drafter can act on. **A report that is 99% noise teaches them to
     * dismiss the panel**, and then the one line that is true goes with it.
     */
    expect(text, "1,985 dictionaries were listed as losses").not.toContain("0x2a");

    /**
     * ⚠⚠ **NOT an error, and that changed with this fix.** The file read
     * correctly; some of it has no Draft equivalent. `fileImport.echo.hidden`
     * was written as information for the same reason — it names the file as the
     * owner of the situation and gives no advice, because there is none.
     */
    expect(said.filter((s) => /0x/.test(s.text)).every((s) => s.severity !== "error")).toBe(true);
  });

  /**
   * ⛔⛔ **BOTH READERS OR NEITHER.** `fileImport.echo.mtextFormatting` was
   * rendered by the DXF path and not the DWG path, and until 2026-09-10 that
   * was not an oversight in the echo — `dwgTextEntity` never reduced MTEXT, so
   * the DWG reader had nothing to report and shipped the markup into the
   * drawing instead. **The missing echo was the visible end of a corruption.**
   *
   * ⚠ A mutant deleting this echo SURVIVED the reader's own guard, which is
   * what put this case here: `dwgMTextMarkup.test.ts` proves the text is
   * reduced and cannot see whether anybody is told what the reduction cost.
   */
  it("⛔⛔ a DWG that lost inline formatting SAYS so, in the DXF path's words", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], mtextFormatting: 3 });
    const text = said.map((s) => s.text).join(" | ");
    expect(text, "the DWG path lost inline formatting silently").toContain("inline formatting");
    // ⚠ Information, not an error — the words are unchanged and only their size
    // and colour are gone, which is the DXF path's own reasoning at this key.
    expect(said.filter((s) => /inline formatting/.test(s.text)).every((s) => s.severity !== "error")).toBe(true);
  });

  /**
   * ⚠⚠ **THE CONTROL for the case above.** Without it, an echo that fired
   * unconditionally would pass — and a drawing that lost nothing being told it
   * lost formatting is its own defect.
   */
  it("⚠ and a DWG that lost none says nothing about formatting", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], mtextFormatting: 0 });
    expect(said.map((s) => s.text).join(" | ")).not.toContain("inline formatting");
  });

  /**
   * ⛔⛔ **§7.2's REFUSAL, and it has to be REACHABLE or it is the rejected
   * option with extra steps.** A drawing-local linetype draws solid either way;
   * the whole value of the choice made on 2026-09-10 is that the drafter is
   * told, so a mutant deleting this echo must fail something.
   */
  it("⛔⛔ a DWG naming a linetype Draft lacks SAYS so", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], linetypeUndefined: 2 });
    const text = said.map((s) => s.text).join(" | ");
    expect(text, "the drawing's own linetypes vanished silently").toContain("This drawing defines");
    expect(text, "a drafter must be told the lines are all there").toContain("every line is there");
  });

  /**
   * ⛔ **Both readers or neither**, for a ROTATED dimension at an angle Draft's
   * dimensions cannot hold (`readRotatedDimension`): it arrives as the nearest
   * aligned one, and a counter nobody echoes reads exactly like none.
   */
  it("⛔ a DWG whose dimensions came in approximated SAYS so, in the DXF path's words — and one that had none does not", () => {
    const said = (n: number) => runDwg({ entities: [line("e1", "0")], dimensionsApproximated: n }).said;
    const text = said(2).map((s) => s.text).join(" | ");
    expect(text, "the DWG path approximated dimensions silently").toContain("2 dimensions measure along an angle");
    expect(said(2).filter((s) => /measure along an angle/.test(s.text)).every((s) => s.severity !== "error")).toBe(true);
    expect(said(0).map((s) => s.text).join(" | ")).not.toContain("along an angle");
  });

  /**
   * ⛔ **Both readers or neither** (fix/093): a polyline whose width tapers
   * comes in at no width, and a counter nobody echoes reads exactly like none.
   */
  it("⛔ a DWG whose polylines taper SAYS so — a notice — and one with none does not", () => {
    const said = (n: number) => runDwg({ entities: [line("e1", "0")], polylineWidthsVarying: n }).said;
    const lines = said(2).filter((s) => /2 polylines taper/.test(s.text));
    expect(lines, "the DWG path dropped a taper silently").toHaveLength(1);
    expect(lines[0]!.severity).not.toBe("error");
    expect(said(0).map((s) => s.text).join(" | ")).not.toContain("taper");
  });

  it("⛔ and a DXF whose LWPOLYLINE tapers SAYS so, in the same words", () => {
    const { said } = run(
      [
        "0", "SECTION", "2", "ENTITIES",
        "0", "LWPOLYLINE", "8", "0", "90", "2", "70", "0",
        "10", "0", "20", "0", "40", "0", "41", "1",
        "10", "10", "20", "0",
        "0", "ENDSEC", "0", "EOF", "",
      ].join("\n"),
    );
    expect(said.map((s) => s.text).join(" | "), "the DXF path dropped a taper silently").toContain("1 polyline tapers");
  });

  /** ⚠ THE CONTROL — a drawing that lost nothing must not be told it did. */
  it("⚠ and a DWG naming none says nothing about linetypes", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], linetypeUndefined: 0 });
    expect(said.map((s) => s.text).join(" | ")).not.toContain("This drawing defines");
  });

  /**
   * §9. ⛔⛔ **THE DXF PATH RENDERS IT TOO — both readers or neither.** The DWG
   * case below covers `mergeDwg`; this covers `mergeDxf`, and without it a
   * mutant deleting one of the two echoes survives on the other's guard.
   */
  it("⛔⛔ a DXF whose viewport hides a layer SAYS so", () => {
    const { said } = run(
      [
        "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER",
        "0", "LAYER", "5", "AA", "2", "L-ALPHA", "70", "0", "62", "7",
        "0", "ENDTAB", "0", "ENDSEC",
        "0", "SECTION", "2", "ENTITIES",
        "0", "LINE", "8", "0", "10", "0", "20", "0", "30", "0", "11", "1", "21", "1", "31", "0",
        "0", "VIEWPORT", "8", "0", "67", "1",
        "10", "0", "20", "0", "30", "0", "12", "5", "22", "5", "41", "10", "45", "20",
        "331", "AA",
        "0", "ENDSEC", "0", "EOF",
      ].join("\n"),
    );
    expect(said.map((s) => s.text).join(" | ")).toContain("hides 1 layer");
  });

  /**
   * §9. ⛔ A sheet's hidden layers arrive VISIBLE and Draft cannot carry the
   * setting, so the drafter is told. Mutating this gate both ways, as ever.
   */
  it("⛔⛔ a DWG whose viewport hides layers SAYS so", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], viewportFrozenLayers: 3 });
    const text = said.map((s) => s.text).join(" | ");
    expect(text, "the sheet's hidden layers arrived visible in silence").toContain("hides 3 layers");
    // ⚠ The reassurance clause, asserted because it is the half that stops a
    // drafter hunting for damage to their layer settings that never happened.
    expect(text).toContain("Nothing else about those layers changes");
  });

  it("⚠ and a DWG with none says nothing about viewports", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], viewportFrozenLayers: 0 });
    expect(said.map((s) => s.text).join(" | ")).not.toContain("hides");
  });

  /**
   * §13.2. ⛔⛔ **A pre-R2010 file is not refused — it is NAMED.** The reader has
   * a path for it that nothing exercises, and *untested is not broken*, so the
   * drafter gets their drawing and the limit stated.
   */
  it("⛔⛔ a pre-R2010 drawing is named, with its release", () => {
    const { said } = runDwg({
      entities: [line("e1", "0")],
      untestedVersion: { code: "AC1018", release: "2004\u20132006" },
    });
    const text = said.map((s) => s.text).join(" | ");
    expect(text, "the file's own version was not named").toContain("AC1018");
    expect(text, "the release designation was not named").toContain("2004\u20132006");
    // ⚠ The claim must stay weak: "imported without error", never "read in full".
    expect(text).toContain("imported without error");
    expect(text, "the message asserts completeness on the one path nothing verifies").not.toContain(
      "read in full",
    );
  });

  /** ⚠ THE CONTROL — a modern file must not be told its version is untested. */
  it("⚠ and an R2010+ drawing is told nothing about its version", () => {
    const { said } = runDwg({ entities: [line("e1", "0")], untestedVersion: null });
    expect(said.map((s) => s.text).join(" | ")).not.toContain("has ever been checked");
  });

  it("⚠⚠ the four that LOOK like infrastructure and are real losses", () => {
    /**
     * ⚠ Draft HAS draw order, xref clipping, associative dimensions and
     * plotting, and `dwgImport.ts` builds none of them from these records —
     * **checked by grep, not by reading the type names.** Excluding them
     * alongside the dictionaries would have hidden four real losses inside the
     * fix for a false one, which is the failure mode of a tidy-up.
     */
    const { said } = runDwg({
      entities: [line("e1", "0")],
      // ⚠ Class codes are per drawing; 600-603 stand in for whatever this file
      // assigned them, which is the whole reason the filter matches on NAMES.
      unmapped: new Map([[600, 78], [601, 36], [602, 63], [603, 51], [0x2a, 500]]),
      unmappedNames: new Map([
        [600, "SORTENTSTABLE"], [601, "SPATIAL_FILTER"],
        [602, "DIMASSOC"], [603, "PLOTSETTINGS"],
      ]),
    });
    const text = said.map((s) => s.text).join(" | ");
    for (const name of ["SORTENTSTABLE", "SPATIAL_FILTER", "DIMASSOC", "PLOTSETTINGS"]) {
      expect(text, `${name} is a real loss and was filtered out`).toContain(name);
    }
    // ⚠ And the control: the dictionaries beside them are still gone, so this
    // is testing the exclusion list's CONTENTS rather than its existence.
    expect(text).not.toContain("0x2a");
  });

  it("⚠⚠ a class type is matched by NAME, never by its number", () => {
    /**
     * ⚠ `MULTILEADER` is 514 in all three real drawings — **a fact about
     * those drawings, not about the format.** §5.8 assigns codes from 500 up per
     * drawing, so an exclusion list written in numbers reads a different type in
     * the next file, silently and with no failure anywhere.
     */
    const asAec = runDwg({
      entities: [line("e1", "0")],
      unmapped: new Map([[514, 3]]),
      unmappedNames: new Map([[514, "AEC_DISP_REP_WALL_PLAN"]]),
    });
    const asLeader = runDwg({
      entities: [line("e1", "0")],
      unmapped: new Map([[514, 3]]),
      unmappedNames: new Map([[514, "MULTILEADER"]]),
    });
    // Same number, opposite answers — which is only possible if the name decides.
    expect(asAec.said.map((s) => s.text).join(" ")).not.toContain("AEC_DISP_REP_WALL_PLAN");
    expect(asLeader.said.map((s) => s.text).join(" ")).toContain("MULTILEADER");
  });

  it("⚠ a drawing with no sheets says nothing about sheets, rather than zero", () => {
    /**
     * ⚠ This test used to read *"reports NO SHEETS, because a DWG's layouts are
     * not read yet"* — true when LAYOUT was thought to need §5.8's class list.
     * **It has a fixed §20.3 code and never did.** The assertion survives
     * unchanged and its reason is gone: §13.2's rule against a line nobody can
     * act on, not a limitation.
     */
    const { said } = runDwg({ entities: [line("e1", "0")] });
    expect(said[0]!.text).not.toContain("sheet");
  });
});

describe("⚠⚠ the two counters that reached a drafter through NOTHING AT ALL", () => {
  /**
   * ⚠⚠ **Both were counted, carefully, with reasons written beside them — and
   * neither was ever echoed.** `attributesCollapsed` and `cyclicReferences` were
   * computed on every DWG import and discarded, which is the built-and-
   * unreachable shape at its smallest scale, in the same file where it was found
   * at its largest.
   *
   * ⚠ A counter wired to a field nobody echoes reads exactly like a counter
   * wired to a drafter — this file's own opening argument, met twice more.
   */
  const line = (id: string, layerId: string) =>
    makeLine(id as never, { x: 0, y: 0 }, { x: 1, y: 1 }, layerId);

  function lossesFor(result: Record<string, unknown>) {
    const drawing = new Drawing("d", "D");
    const said: { text: string; severity?: string }[] = [];
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `m${n++}`,
      echo: (text: string, severity?: string) => said.push({ text, severity }),
    } as unknown as Parameters<CommandDef["run"]>[0];
    mergeDwg(
      ctx,
      {
        patterns: [],
        solids: { placed: 0, triangles: 0, refused: new Map() },
        materials: [], materialLosses: new Set(),
        dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
        textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
        entities: [line("e1", "0")],
        blocks: [],
        layers: [],
        layouts: [],
        unmapped: new Map<number, number>(), unmappedNames: new Map<number, string>(),
        unreadable: 0,
        cyclicReferences: 0,
        attributesCollapsed: 0,
        unknownPatterns: new Map<string, number>(),
        ...result,
      } as never,
      "DWG",
    );
    return said;
  }

  it("⚠⚠ a collapsed attribute says WHAT WAS LOST, not how many", () => {
    /**
     * ⚠ `dwgImport.ts` made this argument where it counted the loss: *"21
     * attributes collapsed" means nothing to a drafter*. The sentence names the
     * case they actually meet — a title block keeping the first of its shared
     * revision rows — and the count is the measurement behind it.
     */
    const said = lossesFor({ attributesCollapsed: 21 });
    const note = said.find((s) => /attribute value/.test(s.text));
    expect(note, `echoes were: ${said.map((s) => s.text).join(" | ")}`).toBeDefined();
    expect(note!.text).toContain("21");
    expect(note!.text, "the sentence stopped naming the case").toMatch(/revision row/);
    // ⚠ An ERROR: rows the drafter HAD are gone, which is not a notice.
    expect(note!.severity).toBe("error");
  });

  it("⚠ and it is SILENT when nothing collapsed — §13.2's rule against noise", () => {
    // A warning nobody can act on teaches a drafter to ignore the line that
    // matters. `basement.dwg` collapses 10; the template collapses none.
    expect(lossesFor({}).some((s) => /attribute value/.test(s.text))).toBe(false);
  });

  it("⚠⚠ a cyclic reference tells the drafter what it MEANS, not the condition", () => {
    /**
     * ⚠ *A drawing cannot contain itself* is the half that belongs to them. The
     * other half — that a non-zero count here means either a damaged file **or a
     * wrong ownership resolution in this reader** — is ours, and putting it on
     * the command line would hand a drafter a diagnostic about our own code.
     */
    const said = lossesFor({ cyclicReferences: 2 });
    const note = said.find((s) => /contain/.test(s.text));
    expect(note, `echoes were: ${said.map((s) => s.text).join(" | ")}`).toBeDefined();
    expect(note!.text).toContain("2");
    expect(note!.severity).toBe("error");
  });

  it("⚠ zero cyclic references is silent, which is every drawing to hand", () => {
    // All three real drawings are zero. If this ever fires on one of them,
    // the ownership resolution is what to look at first.
    expect(lossesFor({}).some((s) => /contain/.test(s.text))).toBe(false);
  });

  it("⚠⚠ `unmapped` still says NOT SUPPORTED rather than could-not-be-read", () => {
    /**
     * ⚠⚠ **The two are different facts and the difference belongs to the
     * drafter.** `unmapped` records were read correctly and completely; Draft
     * has no equivalent for them. `unreadable` records did not parse. Telling
     * somebody their file could not be read when it was read fine is a false
     * statement about their drawing, and the loss report is the honest part.
     */
    const said = lossesFor({ unmapped: new Map([[0x4e, 19]]) });
    const note = said.find((s) => /0x4e/.test(s.text));
    expect(note).toBeDefined();
    expect(note!.text).toMatch(/not supported/);
    expect(note!.text, "an unmapped record was reported as unreadable").not.toMatch(/could not be read/);
  });
});

describe("⚠⚠ §9's SHEETS reach the drawing — and the loss note they replaced", () => {
  /**
   * ⚠⚠ **A drafter was told their title block was "not supported".** All twelve
   * dropped block references across the two real AC1032 drawings sit on paper
   * sheets, and every one was reported as *"Not imported: 0x7 (12) — not
   * supported"* in a drawing where **224 of 230 came through by the same code**.
   * Both halves were false: INSERT is supported, and they were dropped because
   * this importer carried no sheets.
   *
   * ⚠ A counter and a §13.2 note were added to say that truthfully. **They
   * lived about an hour.** Carrying the sheets makes the loss stop existing, and
   * the note, the counter and its catalogue keys came out together.
   *
   * ⚠⚠ ***Fix first, then see what needs saying.*** The note was not wasted —
   * it was correct while it stood, and the wiring was neither written nor
   * scheduled when it landed — but the ORDER is the lesson: a message built for
   * a defect that is one change away from not existing.
   */
  const line = (id: string, layerId: string) =>
    makeLine(id as never, { x: 0, y: 0 }, { x: 1, y: 1 }, layerId);

  function run(result: Record<string, unknown>) {
    const drawing = new Drawing("d", "D");
    const out: { text: string; severity?: string }[] = [];
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `m${n++}`,
      echo: (text: string, severity?: string) => out.push({ text, severity }),
    } as unknown as Parameters<CommandDef["run"]>[0];
    const history = ctx.history as unknown as History;
    mergeDwg(
      ctx,
      {
        patterns: [],
        solids: { placed: 0, triangles: 0, refused: new Map() },
        materials: [], materialLosses: new Set(),
        dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
        textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
        entities: [line("e1", "0")],
        blocks: [],
        layers: [],
        layouts: [],
        unmapped: new Map<number, number>(), unmappedNames: new Map<number, string>(),
        unreadable: 0,
        cyclicReferences: 0,
        attributesCollapsed: 0,
        unknownPatterns: new Map<string, number>(),
        ...result,
      } as never,
      "DWG",
    );
    return { out, drawing, history };
  }

  const sheet = (name: string, entities: unknown[] = []) => ({
    name,
    paper: { width: 17, height: 11 },
    entities,
  });

  it("⚠⚠ a sheet becomes a LAYOUT, with its geometry in the SHEET'S space", () => {
    /**
     * ⚠ The assertion that matters is the SPACE. `AddEntitiesCommand` without
     * one writes to whatever is on screen, so importing while the model was
     * current put every title block in the middle of the building — the defect
     * `mergeDxf` records and this path inherits by naming the space too.
     */
    const { drawing } = run({ layouts: [sheet("11x17", [line("s1", "0")])] });
    const made = drawing.layoutByName("11x17");
    expect(made, "no sheet was created").toBeDefined();
    expect(made!.paper).toEqual({ width: 17, height: 11 });
    expect([...made!.space.all()]).toHaveLength(1);
    // ⚠ And NOT in model space, which is where it used to land.
    expect([...drawing.modelSpace().all()]).toHaveLength(1);
  });

  it("⚠⚠ it goes through HISTORY — the sheet AND its geometry", () => {
    // Creating a sheet outside undo is the defect §13.1b's page setup had once:
    // Ctrl+Z left the sheet behind and §18's version log never heard about it.
    const { drawing, history } = run({ layouts: [sheet("11x17", [line("s1", "0")])] });
    expect(drawing.layouts()).toHaveLength(1);
    history.undo();
    history.undo();
    expect(drawing.layouts(), "the sheet survived an undo").toHaveLength(0);
  });

  it("⚠ a name collision is SUFFIXED rather than merged into", () => {
    /**
     * ⚠ `mergeDxf`'s rule: a file whose sheet is called "Layout1" arriving in a
     * drawing that already has one would pile a foreign title block on top of
     * the drafter's, in paper coordinates, where it looks like the sheet was
     * always that messy.
     */
    const { drawing } = run({ layouts: [sheet("A"), sheet("A")] });
    expect(drawing.layouts().map((l) => l.name).sort()).toEqual(["A", "A (2)"]);
  });

  it("⚠⚠ and the twelve are NO LONGER REPORTED AS A LOSS, because they arrive", () => {
    /**
     * ⚠ The whole point. `unmapped` must not carry `0x7`, and no sentence about
     * paper space should reach the drafter — the geometry is on a sheet they can
     * open. Measured on all three drawings: **unmapped INSERT is zero.**
     */
    const { out } = run({ layouts: [sheet("11x17", [line("s1", "0")])] });
    expect(out.filter((s) => /paper/i.test(s.text))).toEqual([]);
    expect(out.filter((s) => /0x7\b/.test(s.text))).toEqual([]);
  });

  it("⚠ the summary counts sheets, and says nothing about them when there are none", () => {
    expect(run({ layouts: [sheet("A")] }).out[0]!.text).toContain("1 sheet");
    expect(run({}).out[0]!.text).not.toContain("sheet");
  });
});

/**
 * ⛔⛔ **THE READER KNOWS WHAT IT REFUSED AND ONLY SAID SO WHEN IT ALSO
 * SUCCEEDED.**
 *
 * ⚠⚠ Found by driving `.3dm`: `v7_my_brep.3dm` produced *"That model contained
 * no geometry Draft can read"* while the reader held **the 3DM format's own name
 * and a count for every refused object, two lines away and unused.** The empty branch
 * returned before the report.
 *
 * ⛔ *The information exists, the channel exists, and it was withheld in exactly
 * the case where the drafter most needs it* — when the canvas is empty and the
 * only question is WHY. Compare what the other readers manage on the same
 * question: STEP says *"It contains no solid bodies — an assembly structure or a
 * drawing with no geometry"*.
 *
 * ⚠⚠ **FOUR import paths had the identical shape** — `.3dm`, SVG, `mergeDxf` and
 * `mergeDwg` — so it was fixed as a family. This is the DXF door, which is the
 * one a drafter actually walks through.
 *
 * ⚠ `mergeDwg`'s branch is deliberately NOT the same code: a `DwgImportResult`
 * has no `unsupported` field at all, and writing one cost a `tsc` error rather
 * than a silent wrong answer. It reports `reportableUnmapped` over §20.3 type
 * codes instead — the same pair its success path uses.
 */
describe("⛔⛔ an import that brought NOTHING still names what it refused", () => {
  it("reports the census beside the refusal, not instead of it", () => {
    const { ok, said } = run(dxf(["0", "LIGHT", "8", "0"].join("\n")));
    expect(ok, "the fixture imported something — this case cannot distinguish").toBe(false);

    const refusal = said.find((s) => /no geometry|nothing/i.test(s.text));
    expect(refusal, `echoes were: ${said.map((s) => s.text).join(" | ")}`).toBeDefined();

    // ⚠⚠ The point of the case: the refusal ALONE was the whole message before.
    const census = said.find((s) => /LIGHT/.test(s.text));
    expect(
      census,
      `the refusal named nothing. Echoes were: ${said.map((s) => s.text).join(" | ")}`,
    ).toBeDefined();
    expect(census!.text).toContain("1");
    expect(census!.severity).toBe("error");
  });

  /**
   * ⚠ **The control.** A DXF that brings geometry must NOT gain a second census
   * line from this change — the success path already reports it, and a duplicate
   * would be this fix firing twice.
   */
  it("⚠ does not double-report when the import DID bring something", () => {
    const { ok, said } = run(
      dxf(["0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "0", "0", "LIGHT", "8", "0"].join("\n")),
    );
    expect(ok, "nothing imported — this control cannot distinguish").toBe(true);
    expect(said.filter((s) => /LIGHT/.test(s.text))).toHaveLength(1);
  });
});

/**
 * ⛔⛔ **THE END OF THE CHAIN, WHICH NOTHING WAS WATCHING.** `importDxf` collects
 * the pattern definitions a file carries and `mergeDxf` is what puts them in the
 * drawing — and **deleting that call changed no test in `src/commands` or
 * `src/io`: 2,094 passed without it.** The reader's own tests assert the patterns
 * are on the RESULT, which a consumer that ignores the result passes perfectly.
 *
 * ⚠ Same shape as the defect this session flagged in a peer's work an hour
 * earlier — a complete, correct, fully-tested pipeline with nothing at the far
 * end reading it — arriving in my own commit. **A producer is not a consumer**,
 * and every stage-owned test can be green while the last hop is missing.
 */
describe("⛔ §7.6 — a merged drawing keeps the patterns the file defined", () => {
  const hatch = (name: string, deltaY: number): string =>
    [
      "0", "HATCH", "8", "0",
      "10", "0.0", "20", "0.0", "30", "0.0",
      "2", name,
      "70", "0", "71", "0",
      "91", "1",
      "92", "3", "72", "0", "73", "1", "93", "4",
      "10", "0.0", "20", "0.0",
      "10", "10.0", "20", "0.0",
      "10", "10.0", "20", "10.0",
      "10", "0.0", "20", "10.0",
      "97", "0",
      "75", "1", "76", "1",
      "52", "0.0", "41", "1.0", "77", "0",
      "78", "1",
      // 0°, so groups 45/46 are along/perpendicular without a rotation.
      "53", "0.0", "43", "0.0", "44", "0.0", "45", "0.0", "46", String(deltaY),
    ].join("\n");

  const into = (drawing: Drawing, text: string) => {
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `p${n++}`,
      echo: () => {},
    } as unknown as Parameters<CommandDef["run"]>[0];
    return mergeDxf(ctx, text, "DXF");
  };

  it("⛔ the definition reaches the drawing's own store", () => {
    const d = new Drawing("d", "D");
    expect(into(d, dxf(hatch("MYPAT", 0.125))), "the import refused").toBe(true);
    const got = d.patternDefinition("MYPAT");
    expect(got, "the reader collected it and the merge dropped it").toBeDefined();
    expect(got!.lines).toHaveLength(1);
    expect(Math.abs(got!.lines[0].deltaY)).toBeCloseTo(0.125, 12);
  });

  it("⛔ the drawing's OWN pattern of that name wins", () => {
    // Merge, not replace: a pattern the drafter already has beats an incoming
    // file's reading of the same name, as layers and blocks do.
    const d = new Drawing("d", "D");
    d.setPatternDefinitions([
      { name: "MYPAT", description: "mine", lines: [
        { angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 9, dashes: [] },
      ] },
    ]);
    into(d, dxf(hatch("MYPAT", 0.125)));
    expect(Math.abs(d.patternDefinition("MYPAT")!.lines[0].deltaY), "the drafter's survived").toBe(9);
  });

  it("⛔ an import does not WIPE patterns it does not mention", () => {
    // The failure `setPatternDefinitions(result.patterns)` would have caused:
    // the setter replaces the whole map, so the drafter's unrelated pattern
    // would vanish the moment any file with any pattern was merged.
    const d = new Drawing("d", "D");
    d.setPatternDefinitions([
      { name: "KEEPME", description: "", lines: [
        { angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 3, dashes: [] },
      ] },
    ]);
    into(d, dxf(hatch("OTHER", 0.125)));
    expect(d.patternDefinition("KEEPME"), "an unrelated pattern was deleted").toBeDefined();
    expect(d.patternDefinition("OTHER"), "and the new one still arrived").toBeDefined();
  });
});

/**
 * ⛔⛔ **THE SAME LAST HOP, ON THE OTHER DOOR.** `importDwg` collects the pattern
 * definitions §20.4.75 carries and `mergeDwg` puts them in the drawing. The DXF
 * side of this shipped with nothing watching the final call — commenting it out
 * changed no test — so this half was written at the same time as the wiring
 * rather than after it.
 *
 * ⚠ `DwgHatch.definition`'s own docblock asked for this before either side
 * existed: *"a drawing imported from DXF carries its own patterns and the SAME
 * drawing imported from DWG does not — one file, two doors, different fidelity,
 * and nothing would say so."*
 */
describe("⛔ §7.6 — the DWG door carries its patterns into the drawing too", () => {
  const pat = (name: string, deltaY: number) => ({
    name,
    description: "",
    lines: [{ angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY, dashes: [] }],
  });

  const mergeWith = (patterns: unknown[], seed?: unknown[]) => {
    const drawing = new Drawing("d", "D");
    if (seed) drawing.setPatternDefinitions(seed as never);
    let n = 0;
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `q${n++}`,
      echo: () => {},
    } as unknown as Parameters<CommandDef["run"]>[0];
    mergeDwg(
      ctx,
      {
        patterns,
        solids: { placed: 0, triangles: 0, refused: new Map() },
        materials: [], materialLosses: new Set(),
        dimStyles: [], dimStyleLosses: new Map(), dimStylesUnread: 0,
        textStyles: [], textStyleLosses: new Map(), fontSubstitutions: new Map(),
        entities: [makeLine("e1" as never, { x: 0, y: 0 }, { x: 1, y: 1 }, "0")],
        blocks: [], layers: [], layouts: [],
        unmapped: new Map<number, number>(), unmappedNames: new Map<number, string>(),
        unreadable: 0, cyclicReferences: 0, attributesCollapsed: 0,
        unknownPatterns: new Map<string, number>(),
      } as never,
      "DWG",
    );
    return drawing;
  };

  it("⛔ the definition reaches the drawing's own store", () => {
    const d = mergeWith([pat("MYPAT", 0.125)]);
    const got = d.patternDefinition("MYPAT");
    expect(got, "the reader collected it and the merge dropped it").toBeDefined();
    expect(Math.abs(got!.lines[0].deltaY)).toBeCloseTo(0.125, 12);
  });

  it("⛔ the drawing's OWN pattern of that name wins", () => {
    const d = mergeWith([pat("MYPAT", 0.125)], [pat("MYPAT", 9)]);
    expect(Math.abs(d.patternDefinition("MYPAT")!.lines[0].deltaY), "the drafter's survived").toBe(9);
  });

  it("⛔ an import does not WIPE patterns it does not mention", () => {
    const d = mergeWith([pat("OTHER", 0.125)], [pat("KEEPME", 3)]);
    expect(d.patternDefinition("KEEPME"), "an unrelated pattern was deleted").toBeDefined();
    expect(d.patternDefinition("OTHER"), "and the new one still arrived").toBeDefined();
  });
});

/**
 * ⛔ A DXF's 3D SOLIDS refused by reason — the DWG door's sentence, on BOTH
 * branches of the DXF merge (`echoDwgSolidRefusals`).
 */
describe("⛔ a refused DXF solid is named by its reason, on both branches", () => {
  const solid = ["0", "3DSOLID", "5", "AB", "8", "0", "100", "AcDbModelerGeometry", "290", "0"].join("\n");
  it("when it is ALL the file holds — an error beside the refusal", () => {
    const { ok, said } = run(dxf(solid));
    expect(ok).toBe(false);
    const why = said.filter((s) => /not stored where Draft reads it/.test(s.text));
    expect(why.map((s) => s.severity)).toEqual(["error"]);
    expect(said.filter((s) => /3DSOLID/.test(s.text)), "and never as an unsupported TYPE").toEqual([]);
  });
  it("when the file brought something else — said once", () => {
    const line = ["0", "LINE", "8", "0", "10", "0", "20", "0", "11", "1", "21", "1"].join("\n");
    const { ok, said } = run(dxf([line, solid].join("\n")));
    expect(ok).toBe(true);
    expect(said.filter((s) => /not stored where Draft reads it/.test(s.text))).toHaveLength(1);
  });
});

/**
 * ⛔ A DXF's MESHES (`dxfMesh.ts`) — the three notices `DxfImportResult.meshes`
 * carries, each said by the merge, and none said when it did not happen.
 */
describe("⛔ the mesh notices reach the drafter", () => {
  const tri = (dx: number, extra: string[] = []) =>
    ["0", "3DFACE", "8", "0", ...extra,
     "10", String(dx), "20", "0", "30", "0", "11", String(dx + 1), "21", "0", "31", "0",
     "12", String(dx), "22", "1", "32", "0", "13", String(dx), "23", "1", "33", "0"].join("\n");

  it("a joined face run, a smoothed MESH and an invisible edge are each said once, as notices", () => {
    const mesh = ["0", "MESH", "8", "0", "71", "2", "72", "0", "91", "2", "92", "3",
      "10", "0", "20", "0", "30", "5", "10", "1", "20", "0", "30", "5", "10", "0", "20", "1", "30", "5",
      "93", "4", "90", "3", "90", "0", "90", "1", "90", "2"].join("\n");
    // A face sharing an edge with the first, a LINE ending the run, then a lone
    // face with an invisible edge.
    const shared = ["0", "3DFACE", "8", "0",
      "10", "1", "20", "0", "30", "0", "11", "1", "21", "1", "31", "0",
      "12", "0", "22", "1", "32", "0", "13", "0", "23", "1", "33", "0"].join("\n");
    const line = ["0", "LINE", "8", "0", "10", "0", "20", "0", "11", "1", "21", "1"].join("\n");
    const { ok, said } = run(dxf([tri(0), shared, line, tri(9, ["70", "1"]), mesh].join("\n")));
    expect(ok).toBe(true);
    const notices = said.filter((s) => /smooth|joined|invisible/i.test(s.text));
    expect(notices.map((s) => s.severity)).toEqual([undefined, undefined, undefined]);
    expect(said.filter((s) => /smoothing/.test(s.text))).toHaveLength(1);
    expect(said.filter((s) => /2 3D faces were joined/.test(s.text))).toHaveLength(1);
    expect(said.filter((s) => /invisible/.test(s.text))).toHaveLength(1);
  });

  it("⚠ the control: a lone plain face says none of them", () => {
    const { ok, said } = run(dxf(tri(0)));
    expect(ok).toBe(true);
    expect(said.filter((s) => /smooth|joined|invisible/i.test(s.text))).toEqual([]);
  });
});
