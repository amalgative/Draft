import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { History } from "../commands/history";
import {
  GDT_SYMBOLS,
  buildFcfBlockEntities,
  drawGdtSymbolPrimitives,
  encodeFcfDxfString,
  insertFcfBlock,
  measureFcfFrame,
  parseFcfDxfString,
} from "./fcf";

describe("gdt feature control frame", () => {
  it("generates vector primitives for all 14 ASME Y14.5 symbols", () => {
    let i = 0;
    const nextId = () => `s-${++i}`;
    for (const sym of GDT_SYMBOLS) {
      const ents = drawGdtSymbolPrimitives(sym, 0, 0, 1, "0", nextId);
      expect(ents.length, `${sym} should emit vector entities`).toBeGreaterThanOrEqual(1);
    }
  });

  it("builds multi-row FCF frame entities with diameter and material modifiers", () => {
    let i = 0;
    const spec = {
      height: 0.125,
      rows: [
        {
          symbol: "position" as const,
          diameter: true,
          tolerance: "0.05",
          modifier: "M" as const,
          datum1: "A",
          datum2: "B",
          datum2Mod: "M" as const,
          datum3: "C",
        },
        {
          symbol: "perpendicularity" as const,
          tolerance: "0.02",
          datum1: "A",
        },
      ],
    };
    const ents = buildFcfBlockEntities(spec, () => `fcf-${++i}`);
    const texts = ents.filter((e) => e.type === "text").map((e) => e.content);
    expect(texts).toContain("Ø0.05");
    expect(texts).toContain("0.02");
    expect(texts).toContain("A");
    expect(texts).toContain("B");
    expect(texts).toContain("C");
    expect(texts).toContain("M");

    const dims = measureFcfFrame(spec);
    expect(dims.height).toBeCloseTo(0.5);
    expect(dims.width).toBeGreaterThan(1.0);
  });

  it("round-trips through DXF AcDbFcf %%v encoding", () => {
    const spec = {
      rows: [
        {
          symbol: "position" as const,
          diameter: true,
          tolerance: "0.05",
          modifier: "M" as const,
          datum1: "A",
          datum2: "B",
          datum2Mod: "L" as const,
          datum3: "C",
        },
      ],
    };
    const encoded = encodeFcfDxfString(spec);
    expect(encoded).toContain("{\\Fgdt;j}");
    expect(encoded).toContain("%%v");
    const parsed = parseFcfDxfString(encoded);
    expect(parsed.rows[0]).toEqual(spec.rows[0]);
  });

  it("inserts named GDT_FCF_1 block and BlockRefEntity with clean undo/redo", () => {
    const d = new Drawing("d1", "d1");
    const history = new History();
    let i = 0;
    const { def, ref } = insertFcfBlock(
      d,
      { rows: [{ symbol: "flatness", tolerance: "0.01" }] },
      { x: 10, y: 20 },
      () => `g-${++i}`,
      history,
    );
    expect(def.name).toBe("GDT_FCF_1");
    expect(d.get(ref.id)?.type).toBe("blockref");
    expect(d.block(def.id)).toBeDefined();

    history.undo();
    expect(d.get(ref.id)).toBeUndefined();
    expect(d.block(def.id)).toBeUndefined();

    history.redo();
    expect(d.get(ref.id)).toBeDefined();
    expect(d.block(def.id)).toBeDefined();
  });
});
