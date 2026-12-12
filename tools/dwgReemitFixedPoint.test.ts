import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "../src/io/convert/dwg";
import { writeDwgFile, type DwgFileSection } from "../src/io/convert/dwgContainer";
import { readDwgHeaderSection, dwgHeaderFlags } from "../src/io/convert/dwgHeaderSection";

/**
 * ⛔⛔ **READ-THEN-WRITE IS A FIXED POINT, AND NOTHING ASSERTED IT BEFORE.**
 *
 * Reading `samples/draft-written-AC1032.dwg` back through `dwg.ts`, extracting
 * every section, and re-emitting through `writeDwgFile` reproduces the file
 * **byte for byte**. That exercises the reader and the container writer against
 * each other on a real 240 KB file with ten sections.
 *
 * ## ⚠⚠ WHY THIS EXISTS: A REPORTED DEFECT THAT DOES NOT REPRODUCE
 *
 * A diagnostic run on 2026-09-19 reported that re-emitting Draft's own ten
 * sections with nothing added was **not** a no-op — same length, *"2,134 of
 * 240,983 bytes differ, across 173 runs"*. On the path built here it is exactly
 * zero. ⚠ The script that produced that figure was a probe in a deleted
 * worktree and cannot be inspected, so what differed is **not established** —
 * this test does not refute it, it measures the path that exists today.
 *
 * ⛔ **And the figure is easy to manufacture from the harness.** The first
 * version of this file passed the section list straight back in and got 684
 * differing bytes in 164 runs — the same order as the report. The cause was
 * entirely mine: `writeDwgFile` **supplies the nameless first description
 * itself**, so handing it back adds a second one, which is `0x20 + 64` = 96
 * bytes. A plausible non-zero difference here is more likely to be the probe
 * than the writer, and that is the warning worth keeping.
 *
 * ## ⛔ THE ZERO PROVES ITS OWN INSTRUMENT
 *
 * A round trip that returns zero differences is indistinguishable from a
 * comparison that cannot see anything, so the mutation arm below perturbs a
 * section and **requires** the difference to appear. Without it this file would
 * keep passing if the extraction silently produced nothing.
 *
 * ⚠ **This reads the COMMITTED sample, so it also fails on a stale one** — a
 * writer change that was not followed by `DWG_EXPORT_SAMPLE` regeneration shows
 * up here as a round trip that stopped closing. `dwgExport.test.ts`'s freshness
 * guard fails first and says so plainly; if both are red, fix that one.
 */
describe("⛔ read-then-write on Draft's own DWG is a fixed point", () => {
  /**
   * Every section in the sample, decompressed, as `writeDwgFile` takes them.
   *
   * ⚠ The page walk is `assembleDwgSection`'s, not a second one written here.
   * The first version of this file hand-rolled it and was missing that
   * function's own oracle — **the page's encrypted header and the section map
   * must place the page identically**, which a hand walk silently skips.
   */
  function sectionsOf(bytes: Uint8Array): DwgFileSection[] {
    const sys = readDwgSystemHeader(bytes);
    expect(sys, "the sample has no R2004+ system header").not.toBeNull();
    const pages = readDwgPageMap(bytes, sys!.pageMapAddress);
    expect(pages, "the page map did not decode").not.toBeNull();
    // ⚠ NEGATIVE numbers are §4.4's gaps, not pages.
    const live = pages!.filter((p) => p.number > 0);
    const secMapPage = live.find((p) => p.number === sys!.sectionMapId);
    expect(secMapPage, "the section map's own page is not in the page map").toBeDefined();
    const sections = readDwgSectionMap(bytes, secMapPage!.address);
    expect(sections, "the section map did not decode").not.toBeNull();

    // ⛔ The nameless first description is the WRITER's to supply. See above.
    return sections!
      .filter((s) => s.name !== "")
      .map((s) => {
        const data = assembleDwgSection(bytes, live, s);
        expect(data, `${s.name}: the section did not assemble`).not.toBeNull();
        return {
          name: s.name,
          data: data!,
          compressed: s.compressed === 2,
          encrypted: s.encrypted,
          maxPageSize: s.maxPageSize,
        };
      });
  }

  const differences = (a: Uint8Array, b: Uint8Array): number => {
    let n = Math.abs(a.length - b.length);
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++;
    return n;
  };

  const original = new Uint8Array(readFileSync("samples/draft-written-AC1032.dwg"));

  it("⚠ the sample is the ten-section file this expects", () => {
    const names = sectionsOf(original).map((s) => s.name);
    expect(names).toContain("AcDb:Header");
    expect(names).toContain("AcDb:AcDbObjects");
    expect(names.length, `sections: ${names.join(", ")}`).toBeGreaterThanOrEqual(10);
  });

  it("⛔ re-emitting every section reproduces the file byte for byte", () => {
    const again = writeDwgFile({ signature: "AC1032", sections: sectionsOf(original) });
    expect(again.length, "the re-emitted file is a different LENGTH").toBe(original.length);
    expect(
      differences(again, original),
      "read-then-write is no longer a fixed point — see this file's note before assuming the writer moved, because a difference here is most often the extraction above",
    ).toBe(0);
  });

  /**
   * ⛔⛔ **THE FIX, READ BACK OUT OF THE ARTEFACT THAT SHIPS.**
   *
   * `dwgExportHeaderFlags.test.ts` pins the exporter's constant and
   * `dwgExport.test.ts` pins the sample against the writer, and **two tests
   * that chain do not prove the wiring between them.** This decodes the
   * committed file's own `AcDb:Header` and asks it directly.
   *
   * ⚠ Colour-dependent plot style mode is the fix for the reference
   * application's *"Could not open plot style dictionary"* — a modal at load.
   * See the docblock on `FLAGS` in `dwgExportHeader.ts` for the pairing with
   * `STYLESHEET`, which is the other half and must not be edited alone.
   */
  it("⛔ the committed sample itself declares colour-dependent plot style mode", () => {
    const header = sectionsOf(original).find((s) => s.name === "AcDb:Header");
    expect(header, "the sample has no AcDb:Header section").toBeDefined();
    const decoded = readDwgHeaderSection(header!.data, "AC1032");
    const flags = dwgHeaderFlags(decoded.section.values["FLAGS"] as number);
    expect(
      flags.pstylemode,
      "the SHIPPED file declares named plot style mode — this is the file a drafter opens, and with an empty STYLESHEET the reference application refuses it at load",
    ).toBe(true);
    // ⚠ And the other half, read from the same file rather than from the
    // exporter's table: the two are one decision and this is where it lands.
    expect(
      decoded.section.strings["STYLESHEET"],
      "the shipped STYLESHEET is no longer empty — if that is deliberate, PSTYLEMODE is the other half of the change",
    ).toBe("");
  });

  it("⛔ and the comparison can see a difference, so the zero above means something", () => {
    const poked = sectionsOf(original);
    const target = poked.find((s) => s.name === "AcDb:AcDbObjects")!;
    target.data[10] = (target.data[10]! ^ 0xff) & 0xff;
    const again = writeDwgFile({ signature: "AC1032", sections: poked });
    expect(
      differences(again, original),
      "one flipped byte inside a section produced an identical file — the instrument is blind and the zero above proves nothing",
    ).toBeGreaterThan(0);
  });
});
