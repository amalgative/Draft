import { describe, expect, it } from "vitest";
import {
  SHIPPED_TEMPLATES,
  buildShippedTemplate,
  dimStyleFor,
  ltscaleFor,
  templateFileName,
} from "./shippedTemplates";
import { LEGACY_HASHES, templatesToWrite, describeRun, type ShippedStamp } from "./ensureShippedTemplates";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { DEFAULT_DIM_STYLE_ID } from "../../engine/scene/dimStyle";
import { serialize, deserialize } from "../../io/amdr";
import { attributeDefsOf } from "../../engine/scene/block";
import { tagProblem } from "../block/attributeCommands";

/**
 * The shipped templates (`spec.md` §13, `docs/internal/TODO.md`).
 *
 * ⚠ **These are drafting claims, not code claims.** "An architectural template
 * whose dimensions read in decimal inches is not an architectural template" is
 * the sentence `docs/internal/TODO.md` used to describe the risk, and it is what most of this
 * file checks — because that is the way a shipped template is wrong while every
 * line of code that made it is right.
 */

const byName = (name: string) => {
  const t = SHIPPED_TEMPLATES.find((x) => x.name === name);
  if (!t) throw new Error(`no template called ${name}`);
  return t;
};

describe("the set itself", () => {
  it("⚠ covers both disciplines across both unit systems", () => {
    // The reason for a SET: the unit system is what a drafter cannot change
    // afterwards, so the axes are discipline × units and every cell is filled.
    expect(SHIPPED_TEMPLATES.map((t) => t.name)).toEqual([
      "Architectural (imperial)",
      "Architectural (metric)",
      "Engineering (imperial)",
      "Engineering (metric)",
    ]);
  });

  it("⚠ gives every template a distinct file name", () => {
    // They are written into one folder; two that collided would leave a drafter
    // with three templates and no error.
    const files = SHIPPED_TEMPLATES.map(templateFileName);
    expect(new Set(files).size).toBe(files.length);
  });

  it("⚠ names a paper size that exists, in its own unit system", () => {
    // `PAPER_SIZES` is in the DRAWING's units — ARCH/ANSI are inches, ISO is
    // millimetres — so a metric template on an ARCH sheet would be a 36-mm-wide
    // page and nothing would fail.
    for (const t of SHIPPED_TEMPLATES) {
      // ⚠ The STOCK, not `.size` — this asserts the KEY EXISTS, and reading
      // `.size` off a missing one throws instead of failing with the name of
      // the template that is wrong.
      expect(PAPER_SIZES[t.paper], t.name).toBeDefined();
      const imperialSheet = t.paper.startsWith("ARCH") || t.paper.startsWith("ANSI");
      const imperialUnits = t.units.baseUnit === "inches" || t.units.baseUnit === "feet";
      expect(imperialSheet, `${t.name}: sheet and units disagree`).toBe(imperialUnits);
    }
  });
});

describe("units say what the template is for", () => {
  it("⚠ the architectural imperial one reads feet and inches", () => {
    // The whole point of the template. `decimalPlaces` is irrelevant to this
    // format; the FORMAT is what makes a dimension read 12'-6 1/2".
    const t = byName("Architectural (imperial)");
    expect(t.units.lengthType).toBe("architectural");
    expect(t.units.baseUnit).toBe("inches");
  });

  it("⚠ and its dimension style does NOT override the format with decimals", () => {
    // `decimalPlaces: null` means "follow the drawing". A number here would
    // print 150.5000 on a template whose entire reason for existing is that it
    // prints 12'-6 1/2" — right code, wrong drawing.
    expect(dimStyleFor(byName("Architectural (imperial)")).decimalPlaces).toBeNull();
  });

  it("⚠ the engineering templates state their own precision", () => {
    // A decimal format follows `UnitSettings.decimalPlaces`, and a machine
    // drawing's tolerance is a decision rather than a default.
    expect(dimStyleFor(byName("Engineering (imperial)")).decimalPlaces).toBe(3);
    expect(dimStyleFor(byName("Engineering (metric)")).decimalPlaces).toBe(2);
  });

  it("⚠ architectural dimensions use a tick and engineering ones an arrowhead", () => {
    // The difference a drafter sees first, and the one no test of the geometry
    // would ever catch.
    expect(byName("Architectural (imperial)").arrow).toBe("tick");
    expect(byName("Architectural (metric)").arrow).toBe("tick");
    expect(byName("Engineering (imperial)").arrow).toBe("closed-filled");
    expect(byName("Engineering (metric)").arrow).toBe("closed-filled");
  });
});

describe("⚠⚠ the plotted size is the fact and the model size is derived", () => {
  it("scales every annotation distance by the template's own scale", () => {
    // 3/32" of text at 1/4" = 1'-0" is 4.5 model inches. Stating 4.5 in the
    // description and 48 as the scale would be one fact written twice, and
    // changing the scale would silently make every annotation wrong.
    const t = byName("Architectural (imperial)");
    const s = dimStyleFor(t);
    expect(t.scaleDenominator).toBe(48);
    expect(s.textHeight).toBeCloseTo((3 / 32) * 48, 10);
    expect(s.arrowSize).toBeCloseTo((1 / 8) * 48, 10);
    expect(s.baselineSpacing).toBeCloseTo((3 / 8) * 48, 10);
  });

  it("leaves a 1:1 template's numbers at their plotted values", () => {
    // A part is modelled in the units it is made in, so nothing is multiplied —
    // and this is the case that would pass vacuously if the scaling were
    // dropped entirely, which is why the 48 above is checked too.
    const s = dimStyleFor(byName("Engineering (metric)"));
    expect(s.textHeight).toBeCloseTo(2.5, 10);
    expect(s.arrowSize).toBeCloseTo(3, 10);
  });

  it("⚠ every distance is scaled, not merely the text height", () => {
    // The failure this guards is a partial conversion: text at the right size
    // beside arrowheads and gaps at 1/48th of theirs.
    const t = byName("Architectural (metric)");
    const s = dimStyleFor(t);
    const a = t.annotation;
    for (const [got, plotted] of [
      [s.textHeight, a.textHeight],
      [s.arrowSize, a.arrowSize],
      [s.extensionOvershoot, a.extensionOvershoot],
      [s.extensionOffset, a.extensionOffset],
      [s.textGap, a.textGap],
      [s.baselineSpacing, a.baselineSpacing],
      [s.centerMarkSize, a.centerMarkSize],
      [s.leaderLanding, a.leaderLanding],
    ] as const) {
      expect(got).toBeCloseTo(plotted * t.scaleDenominator, 10);
    }
  });
});

describe("the drawing a template builds", () => {
  it("⚠ carries its layers, and lands the drafter on one to draw on", () => {
    // A set of layers nobody is standing on is decorative: the first thing a
    // drafter does is draw, and layer "0" is the one no template means.
    for (const t of SHIPPED_TEMPLATES) {
      const d = buildShippedTemplate(t);
      const names = d.layers().map((l) => l.name);
      for (const spec of t.layers) expect(names, t.name).toContain(spec.name);
      expect(d.activeLayer, t.name).toBe(t.layers[0]!.name);
      // "0" survives, because a drawing that leaves the office has to have it.
      expect(names, t.name).toContain("0");
    }
  });

  it("⚠ keeps the linetypes, which are the point of an engineering layer", () => {
    const d = buildShippedTemplate(byName("Engineering (metric)"));
    expect(d.layer("HIDDEN")!.linetype).toBe("Hidden");
    expect(d.layer("CENTER")!.linetype).toBe("Center");
  });

  it("⚠⚠ has exactly ONE sheet, at its own paper size", () => {
    // `createDrawing()` arrives with "Sheet 1" at ARCH-D. Adding a sheet rather
    // than renaming it would ship every metric template with a stray D-size
    // imperial one — and both sheets would be perfectly valid.
    for (const t of SHIPPED_TEMPLATES) {
      const d = buildShippedTemplate(t);
      expect(d.layouts().length, t.name).toBe(1);
      expect(d.layouts()[0]!.paper, t.name).toEqual(PAPER_SIZES[t.paper].size);
    }
  });

  it("⚠ draws the border and title block on the SHEET, not in the model", () => {
    // A title block in model space is the classic mistake: it plots at the
    // viewport's scale and is 48 times too big.
    for (const t of SHIPPED_TEMPLATES) {
      const d = buildShippedTemplate(t);
      const sheet = d.layouts()[0]!;
      expect([...sheet.space.all()].length, t.name).toBeGreaterThan(0);
      expect([...d.all()].length, `${t.name} put geometry in model space`).toBe(0);
    }
  });

  it("⚠ puts the title block inside the paper it is drawn on", () => {
    // Everything here is in paper units and none of it is scaled, so a
    // conversion slipping in shows up as a border off the page.
    for (const t of SHIPPED_TEMPLATES) {
      const d = buildShippedTemplate(t);
      const sheet = d.layouts()[0]!;
      const { width, height } = sheet.paper;
      for (const e of sheet.space.all()) {
        if (e.type !== "line") continue;
        for (const p of [e.a, e.b]) {
          expect(p.x, `${t.name}: off the ${width}-wide page`).toBeGreaterThanOrEqual(0);
          expect(p.x, `${t.name}: off the ${width}-wide page`).toBeLessThanOrEqual(width);
          expect(p.y, `${t.name}: off the ${height}-tall page`).toBeGreaterThanOrEqual(0);
          expect(p.y, `${t.name}: off the ${height}-tall page`).toBeLessThanOrEqual(height);
        }
      }
    }
  });

  it("⚠⚠ carries a linetype scale, or its linetypes are decoration", () => {
    // Found by measuring the canvas: a pattern is stated in DRAWING units, so
    // `Dashed` is a half-inch dash — correct on a bracket and under a pixel on a
    // building, where `dashArrayFor`'s degenerate rule draws it solid. A
    // 400-foot span at 0.09 px/unit painted Continuous, Dashed, Center and Dot
    // byte-identically. LTSCALE is what makes them read, and it is the SAME
    // number the annotation scales by — so a template's dashes cannot disagree
    // with its dimension text.
    for (const t of SHIPPED_TEMPLATES) {
      expect(buildShippedTemplate(t).ltscale, t.name).toBe(ltscaleFor(t));
    }
    // Guarded against passing vacuously: the architectural templates must NOT be
    // 1, or this asserts nothing about the case that was broken.
    expect(buildShippedTemplate(byName("Architectural (imperial)")).ltscale).toBe(48);
    expect(buildShippedTemplate(byName("Architectural (metric)")).ltscale).toBe(2540);
  });

  it("⚠⚠ the four plot the same PHYSICAL dash, across both unit systems", () => {
    /**
     * Decided 2026-08-12. `STANDARD_LINETYPES` carries `acad.lin`'s
     * inch-flavoured proportions, so `Dashed`'s 0.5 is half an inch on an inch
     * drawing and half a MILLIMETRE on a metric one — at equal scale
     * denominators the imperial templates plotted a 3/8" cycle and the metric
     * ones 0.375 mm. What must match is the size on the PAPER, which is the
     * plotted-size principle this whole module is built on.
     */
    const perInch = { inches: 1, millimeters: 25.4 } as Record<string, number>;
    const plottedCycle = (name: string) => {
      const t = byName(name);
      // A pattern cycle in drawing units, taken to the paper: × LTSCALE, then
      // ÷ the scale denominator, then into INCHES so the two systems compare.
      const world = 0.75 * ltscaleFor(t);
      return world / t.scaleDenominator / perInch[t.units.baseUnit]!;
    };
    const arch = plottedCycle("Architectural (imperial)");
    expect(plottedCycle("Architectural (metric)")).toBeCloseTo(arch, 9);
    expect(plottedCycle("Engineering (imperial)")).toBeCloseTo(arch, 9);
    expect(plottedCycle("Engineering (metric)")).toBeCloseTo(arch, 9);
    // Non-vacuous: it is a real length, not zero.
    expect(arch).toBeCloseTo(0.75, 9);
  });

  it("⚠ survives the round trip it will actually take", () => {
    // A template is written with `serialize` and read with `deserialize`; a
    // field that did not survive would be found by a drafter, not here, and
    // `adoptFrom` is where this project has lost a drawing before.
    for (const t of SHIPPED_TEMPLATES) {
      const dto = serialize(buildShippedTemplate(t), t.units);
      const back = deserialize(JSON.parse(JSON.stringify(dto)), "d-test");
      expect(back.units, t.name).toEqual(t.units);
      // ⚠ Through the FILE, because a value that survives `serialize` and is
      // dropped by the reader is the seam this project has lost a drawing at.
      expect(back.drawing.ltscale, t.name).toBe(ltscaleFor(t));
      expect(back.drawing.layouts()[0]!.paper, t.name).toEqual(PAPER_SIZES[t.paper].size);
      expect(back.drawing.dimStyle(DEFAULT_DIM_STYLE_ID).arrow, t.name).toBe(t.arrow);
      expect(back.drawing.dimStyle(DEFAULT_DIM_STYLE_ID).textHeight, t.name).toBeCloseTo(
        dimStyleFor(t).textHeight,
        10,
      );
      for (const spec of t.layers) {
        expect(back.drawing.layers().map((l) => l.name), t.name).toContain(spec.name);
      }
    }
  });
});

/**
 * ⚠⚠ **The choice was "refreshed on update", which OVERWRITES an edited shipped
 * template.** These are the cases that decide when that destruction happens, and
 * they are the reason the rule is a pure function rather than a shape of `if`s
 * around some file writes.
 */
describe("what a run writes", () => {
  const all = SHIPPED_TEMPLATES.map(templateFileName);
  const stamp = (version: string): ShippedStamp => ({ version, names: all });

  it("writes the lot on a first run", () => {
    const { write, replacing } = templatesToWrite("0.1.0", null, []);
    expect(write.length).toBe(SHIPPED_TEMPLATES.length);
    // ⚠ Nothing was replaced. A warning on a run that destroyed nothing is a
    // warning a drafter stops reading.
    expect(replacing).toEqual([]);
  });

  it("⚠⚠ never overwrites on a run with NO stamp, however much is there", () => {
    // A folder holding a file called "Architectural (imperial).amdt" that Draft
    // did not write belongs to somebody. A first run is the worst possible
    // moment to decide otherwise.
    const { write, replacing } = templatesToWrite("0.1.0", null, all);
    expect(write).toEqual([]);
    expect(replacing).toEqual([]);
  });

  it("does nothing when the stamp matches and everything is present", () => {
    expect(templatesToWrite("0.1.0", stamp("0.1.0"), all).write).toEqual([]);
  });

  it("⚠ replaces one a drafter deleted, without touching the others", () => {
    // Same version, so this is not an update — it is a repair, and it must not
    // become an excuse to rewrite the three they edited.
    const gone = all[1]!;
    const present = all.filter((f) => f !== gone);
    const { write, replacing } = templatesToWrite("0.1.0", stamp("0.1.0"), present);
    expect(write.map(templateFileName)).toEqual([gone]);
    expect(replacing).toEqual([]);
  });

  /**
   * ⛔⛔ **THE VERSION NO LONGER DECIDES — and this replaces the pair of cases
   * that asserted it did.**
   *
   * The old rule refreshed when the app version differed from the stamp. It
   * could not fire: `tauri.conf.json` says `0.5.0` and so does the stamp, while
   * `package.json` says `0.5.0-beta.1`, **so no beta bump ever changed it.**
   * Measured on a real install: Engineering templates still named their layer
   * `CENTRE` twenty days after the source renamed it.
   *
   * ⚠ The REASON for the version rule is what these cases now protect: an
   * edited template must never be overwritten. The version was a proxy for that;
   * a hash answers it directly.
   */
  const H_SHIPPED = "aaaaaaaaaaaaaaaa";
  const H_EDITED = "bbbbbbbbbbbbbbbb";
  const H_FRESH = "cccccccccccccccc";
  const stampWith = (hashes: Record<string, string>) => ({
    ...stamp("0.1.0"),
    hashes,
  });
  const mapOf = (v: string) => new Map(all.map((f) => [f, v]));

  it("⛔⛔ refreshes a STALE template this app wrote, and says it replaced it", () => {
    const { write, replacing, kept } = templatesToWrite(
      "0.1.0",
      stampWith(Object.fromEntries(all.map((f) => [f, H_SHIPPED]))),
      all,
      mapOf(H_SHIPPED),
      mapOf(H_FRESH),
    );
    expect(write.length, "same version, and it refreshes anyway — content decides").toBe(
      SHIPPED_TEMPLATES.length,
    );
    expect(replacing).toEqual(all);
    expect(kept).toEqual([]);
    expect(describeRun(write.length, replacing, [])).toContain("replaced");
  });

  /**
   * ⛔⛔ **THE SKIP, GUARDED AS HARD AS THE REFRESH.**
   *
   * A mechanism that refreshed everything would pass the case above. This is the
   * branch the whole thing exists for: a hash that matches nothing this app
   * wrote is a drafter's own work, and it is left alone **even though it is
   * stale** — which is the correct outcome, not a failure to update.
   */
  it("⛔⛔ LEAVES an edited template alone, even though it is out of date", () => {
    const { write, replacing, kept } = templatesToWrite(
      "0.1.0",
      stampWith(Object.fromEntries(all.map((f) => [f, H_SHIPPED]))),
      all,
      mapOf(H_EDITED),
      mapOf(H_FRESH),
    );
    expect(write, "an edited template is a drafter's work, not ours").toEqual([]);
    expect(replacing).toEqual([]);
    expect(kept).toEqual(all);
  });

  it("⚠ does nothing when the file already says what this build would write", () => {
    const { write, kept } = templatesToWrite(
      "0.1.0",
      stampWith(Object.fromEntries(all.map((f) => [f, H_SHIPPED]))),
      all,
      mapOf(H_FRESH),
      mapOf(H_FRESH),
    );
    expect(write, "rewriting it would only reset its timestamp").toEqual([]);
    expect(kept, "and it is not KEPT either — kept means we declined to update it").toEqual([]);
  });

  /**
   * ⚠⚠ **The 0.5.0 bootstrap.** A stamp written before this mechanism has no
   * hashes at all, and those four files are exactly the ones that need refreshing.
   * `LEGACY_HASHES` is what recognises them.
   */
  it("⛔ recognises the 0.5.0 set from LEGACY_HASHES, with no hashes in the stamp", () => {
    /**
     * ⛔⛔ **LITERALS, NOT `LEGACY_HASHES` — the first version of this case fed
     * the constants in as the files it was matching and compared them with
     * themselves.** Changing a constant changed both sides, and a deliberately
     * corrupted value passed all 36 cases. *A round trip compared to itself.*
     *
     * ⚠ These are the hashes measured on 2026-09-10 from the real 0.5.0
     * artefacts. **What this pins is that the constants cannot be edited
     * silently.** It does NOT prove they match the shipped files — nothing here
     * can, because those files exist on a drafter's machine and not in this
     * repository. That claim rests on the measurement recorded at the constant.
     */
    const MEASURED: Record<string, string> = {
      "Architectural (imperial).amdt": "3f1ddc1ffc494c4d",
      "Architectural (metric).amdt": "3f51a1ebfe14d6ad",
      "Engineering (imperial).amdt": "4820d21b5391ce1e",
      "Engineering (metric).amdt": "7cf7fce0537a8754",
    };
    expect(LEGACY_HASHES, "a constant moved — was that deliberate?").toEqual(MEASURED);
    const legacy = new Map(Object.entries(MEASURED));
    const { write, replacing } = templatesToWrite(
      "0.5.0",
      stamp("0.5.0"),
      all,
      legacy,
      mapOf(H_FRESH),
    );
    expect(write.length, "same version — only the hash can tell these are ours").toBe(
      SHIPPED_TEMPLATES.length,
    );
    expect(replacing).toEqual(all);
  });

  /**
   * ⛔ **EVERY FAILURE LANDS HERE, and that is the property that makes this safe
   * to ship.** A file that could not be read, a hash that could not be taken, a
   * legacy constant that is wrong — each produces a MISMATCH, and a mismatch
   * keeps what the drafter has. *No error in this mechanism can overwrite work.*
   */
  it("⛔ a template whose hash could not be taken is KEPT, not overwritten", () => {
    const { write, kept } = templatesToWrite(
      "0.1.0",
      stampWith(Object.fromEntries(all.map((f) => [f, H_SHIPPED]))),
      all,
      new Map(),
      mapOf(H_FRESH),
    );
    expect(write).toEqual([]);
    expect(kept).toEqual(all);
  });

  it("⚠ a missing template is still written, whatever the hashes say", () => {
    const gone = all[1]!;
    const { write, replacing } = templatesToWrite(
      "0.1.0",
      stampWith(Object.fromEntries(all.map((f) => [f, H_SHIPPED]))),
      all.filter((f) => f !== gone),
      mapOf(H_EDITED),
      mapOf(H_FRESH),
    );
    expect(write.map(templateFileName), "a deleted template comes back").toEqual([gone]);
    expect(replacing, "writing it the first time is not a replacement").toEqual([]);
  });

  it("⚠ says nothing at all when nothing was written", () => {
    // This runs at every launch. Most of them have nothing to report, and a
    // startup line that always appears is one nobody reads.
    expect(describeRun(0, [], [])).toBeNull();
  });

  it("⚠ reports a write that failed rather than claiming success", () => {
    expect(describeRun(3, [], ["Engineering (metric)"])).toContain("could not write");
  });
});

/**
 * The title block, as a BLOCK with §7.4 attributes.
 *
 * ⚠⚠ **It was six loose texts**, so a drafter filled a sheet in by
 * double-clicking each label in turn and nothing in the drawing knew that
 * "PROJECT" was a FIELD. The values could not be listed, filled in together, or
 * read off a set of sheets — `ATTEXTRACT` had nothing to extract.
 *
 * ⚠ **The round trip is the half that matters.** A template is written to an
 * `.amdt` and read back before a drafter ever sees it, so a definition that
 * lives only in memory is a title block that arrives empty.
 */
describe("the title block", () => {
  const built = (name: string) => buildShippedTemplate(byName(name));
  /** Everything on the SHEET, which is where a border and a title block live. */
  const sheetOf = (d: ReturnType<typeof built>) => {
    d.setActiveSpace(d.layouts()[0].id);
    return [...d.all()];
  };

  it("⚠⚠ is ONE reference on the sheet, not six texts", () => {
    const d = built("Architectural (imperial)");
    const sheet = sheetOf(d);
    const refs = sheet.filter((e) => e.type === "blockref");
    expect(refs, "the title block is not a block").toHaveLength(1);
    // The labels moved INTO the definition, so the sheet itself carries none.
    expect(
      sheet.filter((e) => e.type === "text"),
      "labels were left loose on the sheet as well",
    ).toHaveLength(0);
    // ⚠ And the border is still loose geometry — it is the paper's edge, not
    // part of the panel, and must survive replacing the title block.
    expect(sheet.filter((e) => e.type === "line").length).toBeGreaterThanOrEqual(4);
  });

  it("⚠⚠ asks for all six fields, in the order they are read", () => {
    const d = built("Architectural (imperial)");
    const def = d.blocks().find((b) => b.name === "TITLE-BLOCK")!;
    expect(def, "no TITLE-BLOCK definition").toBeDefined();
    expect(attributeDefsOf(def).map((a) => a.tag)).toEqual([
      "PROJECT",
      "DRAWING",
      "SCALE",
      "DATE",
      "DRAWN_BY",
      "SHEET",
    ]);
  });

  it("⚠ tags carry no spaces, or nothing can ask for them at a prompt", () => {
    const d = built("Engineering (metric)");
    const def = d.blocks().find((b) => b.name === "TITLE-BLOCK")!;
    for (const a of attributeDefsOf(def)) expect(tagProblem(a.tag)).toBeNull();
  });

  it("⚠⚠ ships BLANK, except the scale it actually knows", () => {
    // A template that ships with "PROJECT" in the project box gets plotted that
    // way: a blank box reads as unfinished and a filled one does not.
    for (const name of SHIPPED_TEMPLATES.map((t) => t.name)) {
      const t = byName(name);
      const def = built(name).blocks().find((b) => b.name === "TITLE-BLOCK")!;
      const byTag = new Map(attributeDefsOf(def).map((a) => [a.tag, a.value]));
      /**
       * ⚠⚠ **Written the way the discipline writes it.** `1:48` is arithmetically
       * right and no imperial architect writes it — that scale is `1/4" = 1'-0"`,
       * and a default every drafter retypes is worse than a blank, because it
       * looks answered. Found by DRIVING a plotted sheet; the ratio was correct,
       * so nothing here would have caught it.
       */
      const imperial = t.units.baseUnit === "inches" || t.units.baseUnit === "feet";
      const expected =
        imperial && t.scaleDenominator > 1 ? `1/4" = 1'-0"` : `1:${t.scaleDenominator}`;
      expect(byTag.get("SCALE"), `${name} did not state its own scale`).toBe(expected);
      for (const tag of ["PROJECT", "DRAWING", "DATE", "DRAWN_BY", "SHEET"]) {
        expect(byTag.get(tag), `${name} shipped ${tag} pre-filled`).toBe("");
      }
    }
  });

  it("⚠⚠ survives the trip through the template FILE", () => {
    // The half a drafter meets. Everything above is true of a drawing in
    // memory; a template is bytes on disk before anyone opens one.
    const before = built("Architectural (metric)");
    const { drawing: after } = deserialize(serialize(before), "reloaded");
    const def = after.blocks().find((b) => b.name === "TITLE-BLOCK");
    expect(def, "the definition did not survive the file").toBeDefined();
    expect(attributeDefsOf(def!).map((a) => a.tag)).toContain("DRAWN_BY");
    const ref = sheetOf(after).find((e) => e.type === "blockref");
    expect(ref, "the reference did not survive the file").toBeDefined();
    // ⚠ And it still points at a definition that EXISTS. A reference whose
    // definition went missing plots as nothing, which reads as a blank corner.
    expect(after.blocks().some((b) => b.id === (ref as { definitionId: string }).definitionId)).toBe(
      true,
    );
  });

  it("⚠ sits on the title layer, like the border it rests on", () => {
    const d = built("Engineering (imperial)");
    const t = byName("Engineering (imperial)");
    const ref = sheetOf(d).find((e) => e.type === "blockref")!;
    expect(ref.layerId).toBe(t.titleLayer);
  });
});
