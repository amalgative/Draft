import { describe, expect, it } from "vitest";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { exportDwg } from "../../io/dwgExport";
import { createDrawing } from "../scene/drawing";
import { BY_BLOCK, DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { t } from "../../i18n/t";
import { pt } from "../geometry/vec";

/**
 * What the WRITERS say about §7.4's ByBlock and a stretched text.
 *
 * ⚠⚠ **ByBlock on the wire is a word, not an omission.** Colour 0 was always
 * written; the lineweight (−2) and linetype (`BYBLOCK`) were dropped, and a
 * dropped field is ByLayer to the reader — so a ByBlock part of a block drew in
 * its own layer's weight and linetype for whoever opened the file. And the
 * readers dropped all three on the way in, so a round trip compared ByLayer to
 * ByLayer and looked clean.
 */

const pairsOf = (text: string): [number, string][] => {
  const lines = text.split(/\r?\n/);
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  return out;
};

/** The group values of the first record of `type`, in order. */
function record(text: string, type: string): Map<number, string> {
  const pairs = pairsOf(text);
  const start = pairs.findIndex(([c, v]) => c === 0 && v === type);
  const m = new Map<number, string>();
  for (let i = start + 1; i < pairs.length && pairs[i][0] !== 0; i++) if (!m.has(pairs[i][0])) m.set(pairs[i][0], pairs[i][1]);
  return m;
}

describe("⛔ ByBlock goes out as ByBlock, and comes back as ByBlock", () => {
  const drawing = () => {
    const d = createDrawing();
    d.setBlock({
      id: "B",
      name: "B",
      basePoint: pt(0, 0),
      entities: [{ ...makeLine("l", pt(0, 0), pt(1, 0), "0"), color: BY_BLOCK, lineweight: BY_BLOCK, linetype: BY_BLOCK } as Entity],
    });
    d.add({ id: "r", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(5, 5)) } as Entity);
    return d;
  };

  it("⚠⚠ all three words are on the wire: 62 0, 370 −2, 6 BYBLOCK", () => {
    const line = record(exportDxf(drawing(), "R2000").text, "LINE");
    expect(line.get(62)).toBe("0");
    expect(line.get(370)).toBe("-2");
    expect(line.get(6)).toBe("BYBLOCK");
  });

  it("⚠⚠ and a round trip keeps all three — it does not compare ByLayer to ByLayer", () => {
    let n = 0;
    const back = importDxf(exportDxf(drawing(), "R2000").text, () => `b${n++}` as never);
    const [l] = back.blocks.find((b) => b.name === "B")!.entities;
    expect([l.color, l.lineweight, l.linetype]).toEqual([BY_BLOCK, BY_BLOCK, BY_BLOCK]);
  });
});

describe("a STRETCHED text — what EXPLODE leaves from a block scaled unequally", () => {
  const stretched = (content: string) => {
    const d = createDrawing();
    // ⚠ Top-anchored, so a multi-line one is an MTEXT: a BASELINE text cannot be
    // one and goes out as TEXT lines, each carrying its 41 and 51.
    d.add({ ...makeText("t", pt(0, 0), content, 1, "0"), vAlign: "top", stretch: 2, lean: 0.25 } as Entity);
    return d;
  };

  it("⚠⚠ a TEXT carries it as its own 41 and 51 — absolute, the style folded in", () => {
    const text = record(exportDxf(stretched("AB"), "R2000").text, "TEXT");
    expect(Number(text.get(41))).toBeCloseTo(2, 12);
    // Standard's width factor is 1 and oblique 0, so tanφ = lean / stretch.
    expect(Number(text.get(51))).toBeCloseTo((Math.atan(0.25 / 2) * 180) / Math.PI, 9);
  });

  it("⚠ an ordinary text writes neither — its bytes are what they were", () => {
    const d = createDrawing();
    d.add(makeText("t", pt(0, 0), "AB", 1, "0"));
    const text = record(exportDxf(d, "R2000").text, "TEXT");
    expect(text.has(41) || text.has(51)).toBe(false);
  });

  it("⚠ an MTEXT has no group for it, so the loss is SAID", () => {
    const { report } = exportDxf(stretched("A\nB"), "R2000");
    expect(report.degraded).toContain(t("dxfExport.degraded.textStretch"));
    expect(exportDxf(stretched("AB"), "R2000").report.degraded).not.toContain(t("dxfExport.degraded.textStretch"));
  });

  it("⚠ the DWG writer counts the same MTEXT loss, and not the TEXT that carries it", () => {
    expect(exportDwg(stretched("A\nB")).approximated.get("textStretch")).toBe(1);
    // ⚠ A BASELINE one — the DWG writer sends even a one-line top-anchored text
    // to MTEXT (`emitText`), so only a baseline text is a TEXT there.
    const plain = createDrawing();
    plain.add({ ...makeText("t", pt(0, 0), "AB", 1, "0"), stretch: 2, lean: 0.25 } as Entity);
    expect(exportDwg(plain).approximated.get("textStretch")).toBeUndefined();
  });
});
