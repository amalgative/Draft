import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type LineEntity, type SolidEntity } from "../engine/scene/entity";
import { buildInteractivePresentationHtml, extractPresentationEdges } from "./webPresentExport";

describe("webPresentExport (Single-File Offline Interactive HTML Deck)", () => {
  it("extracts 3D wireframe edges and emits a self-contained zero-CDN HTML deck", () => {
    const line: LineEntity = {
      id: "l1",
      type: "line",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      color: "#a78bfa",
      a: { x: 0, y: 0 },
      b: { x: 5000, y: 0 },
    };
    const box: SolidEntity = {
      id: "s1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      color: "#38bdf8",
      at: { x: 2500, y: 2500 },
      rotation: 0,
      primitive: { kind: "box", length: 2000, width: 2000, height: 3000 },
    };

    const edges = extractPresentationEdges([line, box]);
    // 1 line + 12 box edges = 13
    expect(edges).toHaveLength(13);

    const html = buildInteractivePresentationHtml({
      title: "Canal Library <Review>",
      entities: [line, box],
      exportedAt: "2026-12-30",
    });

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Canal Library &lt;Review&gt;");
    expect(html).toContain("Offline 3D Deck");
    expect(html).toContain("Section Z");
    // Must contain zero external CDN links
    expect(html).not.toMatch(/https?:\/\//);
  });
});
