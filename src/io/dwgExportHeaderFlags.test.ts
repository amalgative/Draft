import { describe, expect, it } from "vitest";
import { DWG_EXPORT_HEADER_VALUES, DWG_EXPORT_HEADER_STRINGS } from "./dwgExportHeader";
import { dwgHeaderFlags } from "./convert/dwgHeaderSection";
import { DWG_LINEWEIGHT_BYLAYER } from "./convert/dwg";

/**
 * ⛔⛔ **THE PAIR THAT MADE THE REFERENCE APPLICATION REFUSE EVERY DWG DRAFT
 * EVER WROTE.**
 *
 * `FLAGS`'s `0x2000` bit is `PSTYLEMODE`. Clear means **named** plot style mode
 * — a drawing that declares it uses a named plot style table — and `STYLESHEET`
 * is the field that names that table.
 *
 * The exporter's defaults are `Amalagtive_template.dwt`'s, decoded wholesale.
 * That template is in named mode with a real `.stb`, and `STYLESHEET` is
 * deliberately emptied here because the template's value is an absolute path
 * inside one person's Windows profile. ⚠⚠ **Both decisions were right alone and
 * wrong together**: the result declared named plot styles and supplied no
 * table, and the reference application raised *"Could not open plot style
 * dictionary"* as a modal at load, before the command line was live.
 *
 * ⚠ The dictionary was never at fault. `dwgObjectWriters.test.ts` re-encodes
 * 100+ real DICTIONARY and 23 real ACDBPLACEHOLDER objects byte-for-byte
 * against the reference application's own — **an error message names what
 * failed to LOAD, not what was wrong.**
 *
 * ⛔ **Nothing pinned the constant before.** `dwgHeaderSection.test.ts` checks
 * the READER's unpacking against the DXF twins; the exporter's number was bare,
 * and a bare number changing back would go unnoticed exactly as it did the
 * first time. This asserts the MEANING, through the same unpacker a reader
 * uses, so the pin survives the constant being rewritten in any equivalent form.
 */
describe("⛔ the exported header's plot style mode", () => {
  const flags = dwgHeaderFlags(DWG_EXPORT_HEADER_VALUES["FLAGS"] as number);

  it("⛔⛔ is COLOUR-DEPENDENT, which is the mode that needs no .stb", () => {
    expect(
      flags.pstylemode,
      "PSTYLEMODE is clear, so this drawing declares NAMED plot style mode and needs a plot style table. If STYLESHEET is still empty, the reference application will refuse the file at load with 'Could not open plot style dictionary'. See the docblock on FLAGS.",
    ).toBe(true);
  });

  it("⛔ and the pair holds: an empty STYLESHEET is only legal in that mode", () => {
    // ⚠ The rule, not the two current values — either may move, but not alone.
    const sheet = DWG_EXPORT_HEADER_STRINGS["STYLESHEET"] ?? "";
    expect(
      sheet === "" ? flags.pstylemode : true,
      "STYLESHEET is empty while PSTYLEMODE declares named plot styles — these two are one decision and have been edited apart",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **`celweightIndex: 29` BELOW IS `BYLAYER`, AND FOR A DAY NOBODY HERE
   * KNEW THAT.** This file, `dwgHeaderSection.ts` and `dwgHeaderSection.test.ts`
   * each recorded that the number is 29 and the twins say `-1`; none said what
   * 29 meant, and `dwgLineweightMm`'s table named 28. Settled 2026-09-20 from
   * the entity side — see `DWG_LINEWEIGHT_BYLAYER`.
   *
   * ⚠ Asserted by NAME as well as by value, on this file's own rule: *"asserts
   * the MEANING, through the same unpacker a reader uses, so the pin survives
   * the constant being rewritten in any equivalent form."* The bare `29` in the
   * table below is exactly the bare number that rule exists to distrust.
   */
  it("⛔ the exported CELWEIGHT is ByLayer — a new drawing overrides no width", () => {
    expect(flags.celweightIndex).toBe(DWG_LINEWEIGHT_BYLAYER);
  });

  /**
   * ⚠ The other seven flags are the template's and must not have moved: this
   * change was one bit, and a wholesale re-copy of the table would be a
   * different change wearing the same diff.
   */
  it("⚠ changes NOTHING else the template set", () => {
    expect({ ...flags, pstylemode: false }).toEqual({
      celweightIndex: 29,
      endcaps: 0,
      joinstyle: 0,
      lwdisplay: false,
      xedit: true,
      extnames: true,
      pstylemode: false,
      olestartup: false,
    });
  });
});
