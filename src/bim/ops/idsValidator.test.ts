import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  exportIdsFindingsToBcf3,
  formatIdsFindingsCsv,
  parseIdsXml,
  starterIdsXml,
  validateBimAgainstIds,
} from "./idsValidator";

describe("buildingSMART IDS 1.0 XML Compliance Validator", () => {
  it("parses starter IDS XML, detects non-compliant BIM elements, and exports BCF 3.0 & CSV", () => {
    const xml = starterIdsXml("commercial_core");
    const specs = parseIdsXml(xml);
    expect(specs.length).toBe(3);

    const model = newBimModel();
    const lv = model.levels()[0]!;
    const wallTypeId = model.mint();
    model.addType({ id: wallTypeId, category: "wall", name: "Wall-200", parameters: [], values: { thickness: 200 } });
    const doorTypeId = model.mint();
    model.addType({ id: doorTypeId, category: "door", name: "Door-900", parameters: [], values: { width: 900 } });

    const wallId = model.mint();
    model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallTypeId,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: { thickness: 200 },
    });

    // Door missing required `mark` attribute
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: doorTypeId,
      host: { kind: "element", id: wallId },
      level: lv.id,
      parameters: {},
    });

    const report = validateBimAgainstIds(model, specs);
    expect(report.specsChecked).toBe(3);
    expect(report.passed).toBe(false);
    expect(report.failureCount).toBe(1);
    expect(report.findings[0]!.specName).toBe("DoorsRequireMark");

    const bcf = JSON.parse(exportIdsFindingsToBcf3(report, "TestProj")) as { topics: unknown[] };
    expect(bcf.topics.length).toBe(1);
    expect(formatIdsFindingsCsv(report)).toContain("DoorsRequireMark");
  });
});
