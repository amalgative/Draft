import { describe, expect, it } from "vitest";
import {
  CSI_CATALOG_PRESETS,
  STANDARD_SUBMITTAL_CHIPS,
  buildSubmittalLogCsv,
  computeSpecCompleteness,
  findCsiTemplateForCode,
} from "./csiClauseTemplates";
import { AMSPEC_FORMAT, AMSPEC_SCHEMA_VERSION, type SpecDocument } from "./amspec";

describe("CSI clause templates & submittal log", () => {
  it("provides 24 curated real CSI MasterFormat sections with 3-part clauses and submittals", () => {
    expect(CSI_CATALOG_PRESETS.length).toBe(24);
    expect(STANDARD_SUBMITTAL_CHIPS.length).toBeGreaterThanOrEqual(6);
    for (const preset of CSI_CATALOG_PRESETS) {
      expect(preset.code).toMatch(/^\d{2}\s\d{2}\s\d{2}$/);
      expect(preset.general.length).toBeGreaterThan(10);
      expect(preset.products.length).toBeGreaterThan(10);
      expect(preset.execution.length).toBeGreaterThan(10);
      expect(preset.submittals.length).toBeGreaterThan(0);
    }
  });

  it("matches exact codes first and falls back to division", () => {
    expect(findCsiTemplateForCode("03 30 00")?.title).toBe("Cast-in-Place Concrete");
    expect(findCsiTemplateForCode("08 99 99")?.division).toBe("08");
    expect(findCsiTemplateForCode("99 99 99")).toBeUndefined();
  });

  it("computes completeness and exports a valid Submittal Log CSV", () => {
    const doc: SpecDocument = {
      format: AMSPEC_FORMAT,
      schemaVersion: AMSPEC_SCHEMA_VERSION,
      classification: "csi-masterformat",
      project: { name: "Test Project", number: "T-01" },
      items: [
        {
          id: "s1",
          code: "03 30 00",
          division: "03",
          title: "Cast-in-Place Concrete",
          keynote: "03.30",
          status: "active",
          mode: "threePart",
          parts: { general: "G", products: "P", execution: "E" },
          metadata: { manufacturer: "ACME", product: "Mix 5000", submittals: ["Product Data", "Test Reports"] },
        },
        {
          id: "s2",
          code: "09 29 00",
          division: "09",
          title: "Gypsum Board",
          keynote: "09.29",
          status: "active",
          mode: "outline",
          outlineNotes: "",
          metadata: { submittals: [] },
        },
        {
          id: "s3",
          code: "07 54 00",
          division: "07",
          title: "Roofing",
          keynote: "07.54",
          status: "excluded",
          mode: "outline",
          metadata: { submittals: ["Warranty"] },
        },
      ],
    };

    const summary = computeSpecCompleteness(doc);
    expect(summary.activeCount).toBe(2);
    expect(summary.threePartCount).toBe(1);
    expect(summary.withSubmittalsCount).toBe(1);
    expect(summary.submittalTotal).toBe(2);
    expect(summary.completenessPct).toBe(50);

    const csv = buildSubmittalLogCsv(doc);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("Code,Section,Keynote,Submittal,Manufacturer,Product,Status");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("Product Data");
    expect(lines[2]).toContain("Test Reports");
    expect(csv).not.toContain("Warranty");
  });
});
