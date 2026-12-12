import { describe, expect, it } from "vitest";
import { exportDwg } from "./dwgExport";
import {
  assembleDwgSection,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  readDwgLayer,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "./convert/dwg";
import { DWG_TYPE_LAYER } from "./convert/dwgTableObjects";
import { makeLayer } from "../engine/scene/layer";
import { createDrawing } from "../engine/scene/drawing";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
const R2018 = privateJson("dwg-layers-real.json") as {
  version: string;
  objects: string;
  layers: { at: number; length: number }[];
  twinFlags: unknown;
};
const R2010 = privateJson("dwg-r2010-real.json") as { version: string };
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-layers-real.json"), extractPath("dwg-r2010-real.json")];

/**
 * §20.4.54's `Values` — the two bits every real layer sets and Draft wrote on
 * none of them.
 *
 * ⛔⛔⛔ **2026-09-24: THE CONSTANT IS `0x03E0`, THE LINEWEIGHT WINDOW READING
 * 31 — `BYLWDEFAULT` — AND THE QUESTION BELOW IS ANSWERED.** `readDwgLayer`
 * read an `Xdep` bit the record does not have, so `Values` came out one bit
 * late with its high byte cut off into *"seven unnamed bits"* `0000011`. Read
 * at its true position, "bits 6 and 7 of 0xC0" plus those seven bits are
 * `0x03E0`: every one of the 848 corpus layers carries `BYLWDEFAULT`, exactly
 * what their twins' `370 -3` says. The bytes Draft writes did not change. The
 * table and values below are the misread word's, kept as measured.
 *
 * ⛔⛔ **EVERY LAYER DRAFT WROTE WAS UNLIKE EVERY LAYER THE REFERENCE APPLICATION
 * WRITES**, in a field it reads and Draft cannot see. Measured 2026-09-20 over
 * every LAYER object in all 21 corpus files, and over Draft's own committed
 * sample:
 *
 * | | layers | distinct `Values` | bits 6&7 |
 * |---|---|---|---|
 * | reference application | 848 | `{192, 208, 210, 224, 226, 232, 240, 242}` | **848 of 848** |
 * | Draft, before | 3 | `{32, 48, 2}` | **0 of 3** |
 *
 * Every corpus value is `0xC0` plus the same three flags this writer already
 * packed — so the constant rides on frozen layers, locked layers and
 * non-plotting layers alike and **does not vary with anything a drafter sets.**
 *
 * ⚠⚠ **THIS FILE DOES NOT CLAIM TO KNOW WHAT BITS 6 AND 7 MEAN, and the name
 * of the thing it pins is chosen so nobody can quote it as if it did.** Read
 * as §20.4.54's lineweight window (bits 6..10) the pattern is the value `3`;
 * `readDwgLayer` refutes reading that as the entity enum's `BYLWDEFAULT`,
 * because **no five-bit window of any of these 848 layers reads 31** and 31 is
 * what `BYLWDEFAULT` is. *That question is open and this does not close it.*
 *
 * ⚠ What IS claimed is narrow and measured: a layer whose DXF twin says
 * `370 -3` carries this pattern, 848 times out of 848 — and every layer Draft
 * writes is a default-lineweight layer, since `dwgExport` notes
 * `layerLineweight` as approximated for any that is not. **Draft writes what a
 * default-lineweight layer looks like, which is what its layers are.**
 *
 * ⛔ The witness below WAS a committed fixture, so it ran on a machine that had
 * never seen the real drawings. A justification that only exists where the corpus
 * exists is a justification most runs cannot check — and this repository has
 * shipped a reader whose evidence skipped to green everywhere it mattered.
 *
 * ⚠⚠ **2026-10-10: that fixture is a real drawing's data and moved to the private
 * root for the open-source release**, so this block now skips without it.
 *
 * ⛔ **And the public reference-application files say "constant" was a fact about
 * that corpus.**
 * The library model (`fixtures/dwg/`, `realDrawingsOutCoverage.test.ts`) has
 * layers of eleven lineweights, and bits 5–9 of `Values` are the lineweight index:
 * `0x03e0` is `31`, the DEFAULT, and only default-lineweight layers carry it. Every
 * layer below has the default, so the claim holds for them — and for every layer Draft
 * writes, as the note above says — but not for a layer with its own lineweight.
 */

const decode = (blob: string, version: string, rows: readonly { at: number; length: number }[]) => {
  // ⚠ `atob`, not `Buffer` — `Buffer` runs under vitest and is not typed here,
  // so a version of this file using it passes 6/6 while `tsc` rejects it.
  const bin = atob(blob);
  const OBJ = new Uint8Array(bin.length);
  for (let i = 0; i < OBJ.length; i++) OBJ[i] = bin.charCodeAt(i);
  return rows
    .map((l) =>
      readDwgLayer(
        OBJ.subarray(l.at, l.at + l.length),
        dwgIsR2010Plus(version),
        dwgIsR2013Plus(version),
      ),
    )
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .map((r) => r.layer.values);
};

/** `BYLWDEFAULT` in §20.4.54's lineweight window — see the 2026-09-24 note. */
const CONSTANT = 0x03e0;

describePrivate("⛔⛔ the two bits every real layer sets", PRIVATE, () => {
  const real = [
    { label: "basement.dwg (AC1032), 108 layers", values: decode(R2018.objects, R2018.version, R2018.layers) },
    {
      label: "6200-004 GUEST ROOM.dwg (AC1024), 558 layers",
      values: decode(
        (R2010 as unknown as { layerObjects: string }).layerObjects,
        R2010.version,
        (R2010 as unknown as { layers: { at: number; length: number }[] }).layers,
      ),
    },
  ];

  for (const f of real) {
    it(`⚠⚠ THE WITNESS — every layer of ${f.label} carries them`, () => {
      // ⚠ Guards the guard: a decode that yielded nothing would pass a
      // `.every()` silently, which is how a vacuous assertion looks green.
      expect(f.values.length, "the fixture decoded no layers at all").toBeGreaterThan(50);
      const without = f.values.filter((v) => (v & CONSTANT) !== CONSTANT);
      expect(without, "real layers missing BYLWDEFAULT").toEqual([]);
    });
  }

  it("⚠ and they are a CONSTANT — present whatever the drafter's flags say", () => {
    const all = real.flatMap((f) => f.values);
    // The flags this writer packs: frozen 0x01, locked 0x08, plot 0x10, and
    // §20.4.54's frozen-in-new-viewports at 0x04.
    const varying = new Set(all.map((v) => v & 0x1d));
    expect(varying.size, "the flags must actually vary, or the constant proves nothing").toBeGreaterThan(1);
    expect([...new Set(all.map((v) => v & CONSTANT))]).toEqual([CONSTANT]);
  });
});

describe("⛔ and now Draft writes them too", () => {
  // ⚠ Layer `0` comes with the drawing; the other two are added, exactly as
  // `dwgExport.test.ts`'s sample does it. Entities are not needed — this is
  // about the LAYER table, and a drawing with none still writes all three.
  const drawing = () => {
    const d = createDrawing();
    const walls = makeLayer("WALLS", "#ff0000");
    walls.locked = true;
    d.addLayer(walls);
    const hidden = makeLayer("FROZEN-LAYER", "#00ff00");
    hidden.frozen = true;
    hidden.plot = false;
    d.addLayer(hidden);
    return d;
  };

  const written = () => {
    const out = exportDwg(drawing(), { now: new Date(Date.UTC(2026, 0, 1)) });
    const bytes = out.bytes!;
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const grab = (name: string) =>
      assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
    const objects = grab("AcDb:AcDbObjects");
    const rows = readDwgObjectMap(grab("AcDb:Handles"))!;
    const out2: { name: string; values: number }[] = [];
    for (const row of rows) {
      const pre = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true);
      if (!pre || pre.type !== DWG_TYPE_LAYER) continue;
      const end = Math.min(row.offset + pre.size + 16, objects.length);
      const r = readDwgLayer(objects.subarray(row.offset, end), true, true);
      if (r) out2.push({ name: r.layer.name, values: r.layer.values });
    }
    return out2;
  };

  it("⛔⛔ every layer Draft writes carries BYLWDEFAULT", () => {
    const layers = written();
    expect(layers.length, "the export produced no LAYER objects to check").toBe(3);
    expect(layers.filter((l) => (l.values & CONSTANT) !== CONSTANT)).toEqual([]);
  });

  /**
   * ⚠⚠ **THE HALF A CONSTANT COULD BREAK.** `0xC0` sits directly above the
   * flag bits, and the whole reason `readDwgLayer` found the plot flag at bit
   * 5 is that this record has been off by one before — *"553 of 553 the wrong
   * way round"*. A test that only asserted the constant would pass just as
   * happily if adding it had displaced the flags it rides on.
   */
  it("⛔⛔ and the drafter's own flags still come back unchanged", () => {
    const by = new Map(written().map((l) => [l.name, l.values]));
    expect([...by.keys()].sort()).toEqual(["0", "FROZEN-LAYER", "WALLS"]);
    // 0: plots, not frozen, not locked.          0x3E0 | 0x10
    expect(by.get("0")).toBe(0x3f0);
    // WALLS: locked and plots.                   0x3E0 | 0x10 | 0x08
    expect(by.get("WALLS")).toBe(0x3f8);
    // FROZEN-LAYER: frozen and does NOT plot.    0x3E0 | 0x01
    expect(by.get("FROZEN-LAYER")).toBe(0x3e1);
  });

  /**
   * ⛔⛔ **THIS ASSERTED THE WRONG THING FIRST, AND THE TEST CAUGHT IT.** It
   * read *"each written value is one the corpus actually contains"* against
   * the corpus's eight, and **`FROZEN-LAYER` failed it at `0xC2`** — frozen,
   * unlocked, non-plotting. That combination occurs nowhere in 848 real
   * layers, which is a gap in the corpus and not a defect in the writer: the
   * corpus witnesses 8 of the 16 flag combinations, and a drawing is free to
   * contain any of them.
   *
   * ⚠ *An observed SET is not the set of legal values*, and asserting
   * membership in it turns a sample into a specification. What can be asserted
   * is the shape: the constant, plus flags, and nothing else.
   */
  it("⛔ no stray bit rides along — the constant, the four flags, nothing more", () => {
    // frozen 0x01, frozen-in-new-viewports 0x04, locked 0x08, plot 0x10.
    const FLAGS = 0x1d;
    const stray = written().filter((l) => (l.values & ~FLAGS) !== CONSTANT);
    expect(stray, "a written layer carries a bit outside the constant and the flags").toEqual([]);
  });

  /**
   * ⚠ The three values Draft now writes, named. Two of them (`0x3F0`, `0x3F8`)
   * ARE in the corpus's eight; `0x3E1` is the combination the corpus does not
   * happen to contain. Pinned so the distinction stays visible rather than
   * being rediscovered as a failure.
   */
  it("⚠ and two of the three are values the reference application is observed to write", () => {
    // The corpus's eight, read at the true position (the misread word's
    // `{192, 208, 210, 224, 226, 232, 240, 242}`).
    const CORPUS_VALUES = [0x3e0, 0x3e8, 0x3e9, 0x3f0, 0x3f1, 0x3f4, 0x3f8, 0x3f9];
    const seen = written().map((l) => l.values);
    expect(seen.filter((v) => CORPUS_VALUES.includes(v)).sort((a, b) => a - b)).toEqual([0x3f0, 0x3f8]);
    expect(seen.filter((v) => !CORPUS_VALUES.includes(v))).toEqual([0x3e1]);
  });
});
