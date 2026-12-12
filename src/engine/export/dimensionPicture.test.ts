import { describe, expect, it } from "vitest";
import { arrowParts, dimensionPicture } from "./dimensionPicture";
import { exportDxf } from "./dxf";
import { createDrawing } from "../scene/drawing";
import { makeDimensionFields } from "../scene/dimension";
import { defaultDimStyles, type ArrowKind } from "../scene/dimStyle";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";

/**
 * ⛔⛔ **EACH ARROWHEAD IS THE SHAPE DRAFT DRAWS** — the list the DXF and DWG
 * writers share. Until 2026-09-23 the DXF wrote a filled triangle for every
 * kind: ticks, open arrows, dots and `none` arrived as solid black triangles.
 * The shapes are `dimensionRenderer.ts`'s and `plotGeometry.ts`'s `arrowPolygon`.
 */
const arrow = (kind: ArrowKind) => ({ at: { x: 10, y: 0 }, angle: 0, kind, size: 3 });

describe("arrowParts — one kind, one shape", () => {
  it("⛔ closed filled: one SOLID, the reference application's — base corners ±size / 6, then the tip twice", () => {
    // Tip at (10, 0) pointing +x: the body runs back to x = 7, ±0.5 across —
    // the reference application's own proportions and corner order, from its 2027
    // release (`arrowhead.ts`). Until 2026-09-24 it was ±1 across, tip first.
    expect(arrowParts(arrow("closed-filled"))).toEqual([
      {
        kind: "solid",
        corners: [
          { x: 7, y: 0.5 },
          { x: 7, y: -0.5 },
          { x: 10, y: 0 },
          { x: 10, y: 0 },
        ],
      },
    ]);
  });

  it("⛔ open: two LINEs, wing to tip to wing — stroked, never filled", () => {
    expect(arrowParts(arrow("open"))).toEqual([
      { kind: "line", a: { x: 7, y: -1 }, b: { x: 10, y: 0 } },
      { kind: "line", a: { x: 10, y: 0 }, b: { x: 7, y: 1 } },
    ]);
  });

  it("⛔ tick: one LINE through the tip at 45°, the renderer's slash", () => {
    expect(arrowParts(arrow("tick"))).toEqual([{ kind: "line", a: { x: 8.5, y: -1.5 }, b: { x: 11.5, y: 1.5 } }]);
  });

  it("⛔ dot: a filled 12-gon of radius size / 3 about the tip, as twelve SOLID triangles", () => {
    const parts = arrowParts(arrow("dot"));
    expect(parts).toHaveLength(12);
    for (const p of parts) {
      expect(p.kind).toBe("solid");
      const c = (p as { corners: { x: number; y: number }[] }).corners;
      expect(c[0]).toEqual({ x: 10, y: 0 });
      for (const q of c.slice(1)) expect(Math.hypot(q.x - 10, q.y)).toBeCloseTo(1, 12);
      expect(c[3]).toEqual(c[2]);
    }
  });

  it("⛔ none: nothing", () => {
    expect(arrowParts(arrow("none"))).toEqual([]);
  });
});

describe("⛔⛔ the DXF draws them — no SOLID for a tick", () => {
  const withArrow = (kind: ArrowKind) => {
    const d = createDrawing((v) => v.toFixed(2));
    d.setDimStyles([{ ...defaultDimStyles()[0]!, arrow: kind }]);
    d.add({
      id: "d",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 20, y: 10 }, { axis: "horizontal", measurement: 40 }),
    } as Entity);
    return d;
  };
  const kindsInBlock = (text: string): string[] => {
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const pairs: [string, string][] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i]!, lines[i + 1]!]);
    const start = pairs.findIndex(([c, v]) => c === "2" && v === "*D1");
    const out: string[] = [];
    for (let i = start + 1; i < pairs.length && !(pairs[i]![0] === "0" && pairs[i]![1] === "ENDBLK"); i++) {
      if (pairs[i]![0] === "0") out.push(pairs[i]![1]);
    }
    return out;
  };

  it("⛔ closed filled: two SOLIDs, as before", () => {
    const kinds = kindsInBlock(exportDxf(withArrow("closed-filled"), "R2000").text);
    expect(kinds.filter((k) => k === "SOLID")).toHaveLength(2);
  });

  it("⛔⛔ tick: no SOLID at all, and two more LINEs than closed filled", () => {
    const tick = kindsInBlock(exportDxf(withArrow("tick"), "R2000").text);
    const filled = kindsInBlock(exportDxf(withArrow("closed-filled"), "R2000").text);
    expect(tick.filter((k) => k === "SOLID")).toHaveLength(0);
    expect(tick.filter((k) => k === "LINE").length).toBe(filled.filter((k) => k === "LINE").length + 2);
  });

  it("⛔ none: no arrowheads at all", () => {
    const kinds = kindsInBlock(exportDxf(withArrow("none"), "R2000").text);
    expect(kinds.filter((k) => k === "SOLID")).toHaveLength(0);
  });

  it("⚠ the picture's parts are what the DXF block holds, one entity each", () => {
    const d = withArrow("open");
    const e = [...d.modelSpace().all()][0] as Parameters<typeof dimensionPicture>[0];
    const picture = dimensionPicture(e, { dimStyle: (id) => d.dimStyle(id), formatMeasurement: d.formatMeasurement })!;
    const kinds = kindsInBlock(exportDxf(d, "R2000").text).filter((k) => k !== "BLOCK");
    expect(kinds).toEqual(picture.parts.map((p) => (p.kind === "text" ? "TEXT" : p.kind.toUpperCase())));
  });
});
