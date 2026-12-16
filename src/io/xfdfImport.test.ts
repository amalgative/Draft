import { describe, expect, it } from "vitest";
import {
  drawingUnitsPerPdfPoint,
  importMarkupsFromText,
  parseRedlineMarkupJson,
  parseXfdfXml,
  REDLINE_MARKUPS_COLOR,
} from "./xfdfImport";

const SAMPLE_XFDF = `<?xml version="1.0" encoding="UTF-8"?>
<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">
  <annots>
    <square page="0" rect="72,72,216,144" title="Reviewer" state="Open" color="#e11d48">
      <contents>Verify footing width</contents>
    </square>
    <circle page="0" rect="72,72,144,144" title="Sam" />
    <line page="0" start="72,72" end="216,72" />
    <polygon page="0" rect="0,0,72,72">
      <vertices>0,0;72,0;72,72;0,72</vertices>
    </polygon>
    <ink page="0">
      <gesture>0,0;36,36;72,0</gesture>
    </ink>
  </annots>
</xfdf>`;

describe("xfdfImport", () => {
  it("parses XFDF XML annotations and scales PDF points to drawing units", () => {
    const items = parseXfdfXml(SAMPLE_XFDF);
    expect(items).toHaveLength(5);
    expect(items[0]).toMatchObject({
      kind: "square",
      author: "Reviewer",
      status: "Open",
      text: "Verify footing width",
      color: "#e11d48",
    });

    let seq = 0;
    const out = importMarkupsFromText(SAMPLE_XFDF, {
      nextId: () => `e${++seq}`,
      layerId: "layer-redline",
      baseUnit: "inches",
      pageFilter: 0,
    });
    expect(out.count).toBe(5);
    expect(out.authors).toEqual(["Reviewer", "Sam"]);
    // square + square mtext + circle + circle author note + line + polygon + ink
    expect(out.entities.some((e) => e.type === "polyline" && e.closed)).toBe(true);
    expect(out.entities.some((e) => e.type === "circle" && Math.abs(e.radius - 0.5) < 1e-6)).toBe(true);
    expect(out.entities.some((e) => e.type === "line")).toBe(true);
    expect(
      out.entities.some((e) => e.type === "text" && e.content.includes("Reviewer [Open]: Verify footing width")),
    ).toBe(true);
  });

  it("parses Redline Huddle / Plan Room markup JSON exports", () => {
    const json = JSON.stringify({
      markups: [
        {
          kind: "callout",
          author: "Alex",
          comment: "Add fire damper",
          vertices: [
            { x: 0, y: 0 },
            { x: 72, y: 72 },
            { x: 144, y: 72 },
          ],
        },
      ],
    });
    const parsed = parseRedlineMarkupJson(JSON.parse(json));
    expect(parsed).toHaveLength(1);
    let seq = 0;
    const out = importMarkupsFromText(json, {
      nextId: () => `m${++seq}`,
      layerId: "layer-redline",
      baseUnit: "millimeters",
    });
    expect(out.count).toBe(1);
    expect(drawingUnitsPerPdfPoint("millimeters")).toBeCloseTo(25.4 / 72, 6);
    expect(out.entities[0]?.color).toBe(REDLINE_MARKUPS_COLOR);
    expect(out.entities.some((e) => e.type === "text" && e.content.includes("Add fire damper"))).toBe(true);
  });
});
