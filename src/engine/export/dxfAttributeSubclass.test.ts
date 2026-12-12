import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, makeText } from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { exportDxf } from "./dxf";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ **EVERY EXPORTED ATTRIBUTE LOST ITS TAG TO A CONFORMING READER, and the
 * comment that should have caught it described an intention instead.**
 *
 * `dxf.ts`'s `SUBCLASS` table says types needing a second `100` marker —
 * *"`ARC` after the radius, `ATTDEF` and `ATTRIB` after the text body — push it
 * themselves"*. `AcDbArc` is pushed. `AcDbAttributeDefinition` and
 * `AcDbAttribute` **never were**, anywhere in the file.
 *
 * In R2000 the subclass marker is what tells a reader which record's fields it
 * is reading. Without the second marker the reader is still inside `AcDbText`
 * when group **2** arrives, so it never sees a TAG — the attribute's NAME.
 *
 * ⛔ **And the consequence is not a nameless attribute, it is NO attribute.**
 * `ezdxf`'s own words: *"Missing mandatory tag attribute, entity ATTDEF(#119)
 * deleted."* It repaired **154** of them on one real drawing (`basement.dwg`
 * exported at R2000) — 105 `ATTDEF` and 49 `ATTRIB`. A title block is made of
 * exactly these, so a recipient who audits the file gets the frame and none of
 * its fields.
 *
 * ⚠⚠ **Draft's own reader could never have found this.** `dxfImport` takes
 * group 2 whatever subclass it appears in — tolerant by design — so a round
 * trip through Draft agrees with itself perfectly. It took an independent
 * reader on a real drawing, which is the reason `npm run dxf:oracle` exists and
 * the reason it is not enough on its own: its samples carry no attributes.
 *
 * ⚠ So this asserts the PROPERTY a conforming reader depends on — that group 2
 * arrives while the current subclass is the attribute one — rather than
 * grepping for a string. A marker written in the wrong PLACE would pass a grep
 * and fail a reader.
 */

const L = "0";

/** The record `type` owns, as (code, value) pairs, with its subclass tracked. */
function record(text: string, type: string): { code: number; value: string; subclass: string }[] {
  const lines = text.split(/\r\n|\n/);
  const out: { code: number; value: string; subclass: string }[] = [];
  let inside = false;
  let subclass = "";
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    const value = lines[i + 1]!.trim();
    if (code === 0) {
      if (inside) break;
      inside = value === type;
      subclass = "";
      continue;
    }
    if (!inside) continue;
    if (code === 100) subclass = value;
    else out.push({ code, value, subclass });
  }
  return out;
}

function withAttributes(): Drawing {
  const d = new Drawing("d1", "D");
  d.setBlock({
    id: "TBLK",
    name: "TBLK",
    basePoint: pt(0, 0),
    entities: [
      makeLine("l", pt(0, 0), pt(4, 0), L),
      // A text carrying a `tag` is what becomes an ATTDEF.
      makeText("w", pt(1, 1), "PROJECT NAME", 2.5, L, { tag: "PROJECT" }),
    ],
  });
  d.add({
    id: d.nextId(),
    layerId: L,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("TBLK", pt(0, 0), { attributes: { PROJECT: "Basement" } }),
  });
  return d;
}

describe("⛔ an exported attribute carries the subclass that makes its TAG readable", () => {
  it("the fixture actually produces both records — the control", () => {
    // Without this, a fixture that silently made no ATTDEF would let every
    // assertion below pass by having nothing to look at.
    const { text } = exportDxf(withAttributes(), "R2000");
    expect(text).toContain("ATTDEF");
    expect(text).toContain("ATTRIB");
  });

  it.each([
    ["ATTDEF", "AcDbAttributeDefinition"],
    ["ATTRIB", "AcDbAttribute"],
  ])("⛔⛔ R2000: %s's tag arrives inside %s", (type, subclass) => {
    const { text } = exportDxf(withAttributes(), "R2000");
    const tag = record(text, type).find((g) => g.code === 2);

    expect(tag, `${type} wrote no group 2 at all`).toBeDefined();
    // ⚠ The property, not the presence of a string: a reader assigns group 2 to
    // whichever subclass is current, so the marker has to be BEFORE the tag.
    expect(
      tag!.subclass,
      `${type}'s tag "${tag!.value}" arrived under "${tag!.subclass}" — a conforming ` +
        `reader does not see a tag there, which is how ezdxf came to repair 154 of them`,
    ).toBe(subclass);
  });

  /**
   * ⚠ R12 has no subclass markers at all, so the fix must not add them there.
   * The same table that was missing two markers must not gain three.
   */
  it.each(["ATTDEF", "ATTRIB"])("⚠ R12: %s carries no subclass marker", (type) => {
    const { text } = exportDxf(withAttributes(), "R12");
    const groups = record(text, type);
    expect(groups.length, `${type} wrote nothing at R12`).toBeGreaterThan(0);
    expect(groups.every((g) => g.subclass === "")).toBe(true);
    // The tag itself is still written — R12 reads it positionally.
    expect(groups.some((g) => g.code === 2)).toBe(true);
  });
});
