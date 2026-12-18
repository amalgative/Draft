import { describe, expect, it } from "vitest";
import { entityBounds } from "./entity";
import {
  TITLEBLOCK_GENERATED_BY,
  buildTitleblockEntities,
  type TitleblockConfig,
} from "./titleblockBuilder";

const BASE_CONFIG: Omit<TitleblockConfig, "layout"> = {
  paperWidth: 841,
  paperHeight: 594,
  projectName: "Canal Library",
  projectNumber: "CL-2026",
  sheetNumber: "A101",
  sheetTitle: "Level 0 Floor Plan",
  clientName: "Civic Waterfront Trust",
  scale: "1:100",
  drawnBy: "L. Rose",
  issueDate: "2026-12-18",
};

describe("Titleblock template geometry builder", () => {
  it.each(["right", "bottom"] as const)(
    "builds %s strip entities strictly inside paper bounds with metadata labels",
    (layout) => {
      const ents = buildTitleblockEntities({ ...BASE_CONFIG, layout }, "0");
      expect(ents.length).toBeGreaterThanOrEqual(8);
      for (const e of ents) {
        expect(e.generatedBy).toBe(TITLEBLOCK_GENERATED_BY);
        const b = entityBounds(e);
        expect(b.minX).toBeGreaterThan(0);
        expect(b.minY).toBeGreaterThan(0);
        expect(b.maxX).toBeLessThan(BASE_CONFIG.paperWidth);
        expect(b.maxY).toBeLessThan(BASE_CONFIG.paperHeight);
      }

      const texts = ents
        .filter((e) => e.type === "text")
        .map((e) => e.content)
        .join(" ");
      expect(texts).toContain("Canal Library");
      expect(texts).toContain("A101");
      expect(texts).toContain("Level 0 Floor Plan");
      expect(texts).toContain("1:100");
    },
  );
});
