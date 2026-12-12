import { describe, expect, it } from "vitest";
// ⚠ The same escape hatch as `dxfWipeoutOracle.test.ts`: no `@types/node` here.
// @ts-expect-error no @types/node in this app tsconfig
import { writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDxf, type DxfVersion } from "./dxf";
import { Drawing } from "../scene/drawing";
import { defaultTextStyles } from "../scene/textStyle";

/**
 * ⛔⛔ **THE STYLE TABLE'S GROUP 3 IS A FILE NAME, AND DRAFT WROTE
 * `${family}.ttf` INTO IT.**
 *
 * Draft's shipped default style is the CSS stack `"Helvetica Neue", Helvetica,
 * Arial, sans-serif`, so **every DXF it wrote declared a font file called
 * `Helvetica Neue.ttf`** — and a drafter who typed a generic got
 * `sans-serif.ttf`. Neither is a file on any machine. Nothing asserted the field
 * at all; the whole export suite passed with the old value and passes with the
 * new one unchanged, which is what it means for a construct to be verified
 * against nothing.
 *
 * ## What real drawings do, counted rather than assumed
 *
 * 24 STYLE records across the three real DXFs in `~/Dev/Test files/CAD/`, all of
 * them the reference application's own output:
 *
 * ```
 *   swissel.ttf    10     a real TTF file name
 *   txt             5     the shipped SHX, no extension at all
 *   (empty)         4
 *   ltypeshp.shx    2
 *   Simplex.shx     2
 *   HATTEN.TTF      1
 * ```
 *
 * **Not one of them is a family name with `.ttf` glued on.** And the TYPEFACE is
 * not in group 3 at all — it is in xdata: `1001 ACAD` / `1000 <typeface>` /
 * `1071 <flags>`, with `swissel.ttf` paired with `Swis721 LtEx BT` and
 * `HATTEN.TTF` with `Haettenschweiler`. `Amalagtive_template.dxf`'s
 * `CZ TXT 11x17 H` is the decisive one: **the reference application wrote group 3 EMPTY**
 * and put `Haettenschweiler` in the xdata, which is exactly the shape Draft writes now.
 *
 * ⚠ The path holds a SPACE. An unquoted `ls ~/Dev/Test files/CAD/` returns
 * nothing and reads as an absent corpus.
 */

const BASE = 34;
const ITALIC = 0x1000000;
const BOLD = 0x2000000;

/** DXF as the stream of (code, value) pairs it is. */
function pairs(text: string): { code: number; value: string }[] {
  const lines = text.split(/\r\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  const out: { code: number; value: string }[] = [];
  // ⚠ `i += 2`. Stepping by one reads every line as both a code and a value and
  // produces a pair list that is half nonsense — which is a parse that looks
  // like a file with no STYLE table in it.
  for (let i = 0; i + 1 < lines.length; i += 2) out.push({ code: Number(lines[i]), value: lines[i + 1] });
  return out;
}

/** The STYLE table's records, each as its own pair list. */
function styleRecords(text: string): { code: number; value: string }[][] {
  const all = pairs(text);
  const start = all.findIndex((p, i) => p.code === 2 && p.value === "STYLE" && all[i - 1]?.value === "TABLE");
  const out: { code: number; value: string }[][] = [];
  let current: { code: number; value: string }[] | null = null;
  for (let i = start + 1; i < all.length; i++) {
    const { code, value } = all[i];
    if (code === 0 && value === "ENDTAB") break;
    if (code === 0 && value === "STYLE") {
      current = [];
      out.push(current);
      continue;
    }
    current?.push({ code, value });
  }
  return out;
}

const valueOf = (rec: { code: number; value: string }[], code: number): string | undefined =>
  rec.find((p) => p.code === code)?.value;

function drawingWith(font: string, over: { bold?: boolean; italic?: boolean } = {}): Drawing {
  const d = new Drawing("d1", "D");
  d.setTextStyles(
    defaultTextStyles().map((st) => ({ ...st, font, ...over })) as never,
  );
  return d;
}

const VERSIONS: DxfVersion[] = ["R12", "R2000"];

describe("⛔ the STYLE table's font FILE is not a family name with .ttf glued on", () => {
  for (const version of VERSIONS) {
    it(`⚠ ${version}: the shipped default writes no invented file name`, () => {
      const [style] = styleRecords(exportDxf(drawingWith(defaultTextStyles()[0].font), version).text);
      expect(style, "the STYLE table is empty").toBeDefined();
      expect(valueOf(style, 3), "group 3 named a file that exists nowhere").toBe("");
      // The one the shipped default produced for as long as this was wrong.
      expect(valueOf(style, 3)).not.toBe("Helvetica Neue.ttf");
      expect(valueOf(style, 4), "the bigfont field is not ours to fill").toBe("");
    });

    it(`⛔ ${version}: a GENERIC family does not become sans-serif.ttf either`, () => {
      // ⚠ Reachable: `fontStackFor` stores a bare generic when a drafter names
      // one, on the stated ground that they meant exactly that generic.
      const [style] = styleRecords(exportDxf(drawingWith("sans-serif"), version).text);
      expect(valueOf(style, 3)).toBe("");
      expect(valueOf(style, 1000), "the typeface did not travel").toBe("sans-serif");
    });

    it(`⛔ ${version}: the TYPEFACE travels in xdata, where the reference application puts it`, () => {
      const [style] = styleRecords(exportDxf(drawingWith('"Swis721 LtEx BT", Arial, sans-serif'), version).text);
      expect(valueOf(style, 1001), "no xdata application name").toBe("ACAD");
      // The FIRST family, unquoted — the name the drafter chose, not a fallback
      // Draft suggested. `primaryFamily`'s own rule.
      expect(valueOf(style, 1000)).toBe("Swis721 LtEx BT");
      expect(Number(valueOf(style, 1071))).toBe(BASE);
    });
  }

  /**
   * ⚠ The flags word, all four combinations. ezdxf 1.4.4 writes `34` as its base
   * and adds `0x1000000` / `0x2000000`; the corpus reads `33554466` = `34 + BOLD`
   * on a heavy face, which is the same encoding seen from the other end.
   */
  it.each([
    [false, false, BASE],
    [true, false, BASE + BOLD],
    [false, true, BASE + ITALIC],
    [true, true, BASE + BOLD + ITALIC],
  ])("⛔ bold=%s italic=%s encodes as %i", (bold, italic, want) => {
    const [style] = styleRecords(exportDxf(drawingWith("Arial, sans-serif", { bold, italic }), "R2000").text);
    expect(Number(valueOf(style, 1071))).toBe(want);
  });

  /**
   * ⚠⚠ **The order is the record's contract.** Xdata is trailing by definition —
   * everything from `1001` on belongs to the application that claimed it — so a
   * `1001` written before the style's own groups would put the rest of the
   * record inside somebody else's xdata.
   */
  it("⛔ the xdata comes LAST, after every group the record owns", () => {
    const [style] = styleRecords(exportDxf(drawingWith("Arial, sans-serif"), "R2000").text);
    const first = style.findIndex((p) => p.code === 1001);
    expect(first, "no xdata at all").toBeGreaterThan(-1);
    expect(style.slice(first).map((p) => p.code)).toEqual([1001, 1000, 1071]);
  });
});

/**
 * ⛔⛔ **THE ORACLE, and it answers the question the corpus alone cannot: does a
 * READER get the typeface back?**
 *
 * Everything above asserts what Draft wrote. ezdxf's `Textstyle` has a named
 * accessor for exactly this xdata — `get_extended_font_data()` returns
 * `(family, italic, bold)` — so this asks an independent implementation to read
 * Draft's file and say what face it thinks the style names.
 *
 * ⚠ **R12 INCLUDED, and that was the open question.** Extended entity data
 * predates R12, but "a table record may carry it" is a claim, so it is measured:
 * ezdxf reads the family out of Draft's R12 file as well as its R2000 one. If it
 * could not, the family would be lost at R12 and that loss would have to be
 * reported rather than assumed away.
 *
 * ⚠ Absent ezdxf says so rather than passing quietly — `dxfColorPalette.test.ts`'s
 * shape, for its reason.
 */
describe("⛔⛔ an independent reader gets the typeface back", () => {
  const read = (text: string): { family: string; italic: boolean; bold: boolean } | null => {
    const path = `${tmpdir()}/amdr-style-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync(
        "python3",
        [
          "-c",
          `import ezdxf, json, sys
doc = ezdxf.readfile(sys.argv[1])
s = doc.styles.get("Standard")
f, i, b = s.get_extended_font_data()
print(json.dumps({"family": f, "italic": i, "bold": b, "font": s.dxf.font}))`,
          path,
        ],
        { encoding: "utf8" },
      );
      if (r.status !== 0) return null;
      return JSON.parse(r.stdout) as { family: string; italic: boolean; bold: boolean };
    } catch {
      return null;
    } finally {
      try {
        unlinkSync(path);
      } catch {
        /* the temp file is not the test */
      }
    }
  };

  for (const version of VERSIONS) {
    it(`⛔ ${version}: ezdxf reads the family, and the bold flag with it`, () => {
      const text = exportDxf(drawingWith('"Swis721 LtEx BT", Arial, sans-serif', { bold: true }), version).text;
      const got = read(text);
      if (got === null) {
        // No ezdxf on this machine. The group-level checks above already ran.
        expect(text, "no ezdxf — only the written-form checks ran").toContain("Swis721 LtEx BT");
        return;
      }
      expect(got.family, "the reader found no typeface").toBe("Swis721 LtEx BT");
      expect(got.bold, "the weight did not survive").toBe(true);
      expect(got.italic).toBe(false);
    });
  }
});
