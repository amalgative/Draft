import { describe, expect, it } from "vitest";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { Drawing } from "../../engine/scene/drawing";
import { extractIfcMetadata } from "../../io/ifcMetadata";
import type { CommandContext } from "../types";
import { runIfcBrowser } from "./ifcBrowserCommand";

const IFC_SAMPLE = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('bldg.ifc','2026-12-15T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#10=IFCPROJECT('0001',$,'Project X',$,$,$,$,$,$);
#40=IFCBUILDINGSTOREY('0004',$,'Floor 2',$,$,$,$,$,$,3.5);
#60=IFCRELAGGREGATES('r1',$,$,$,#10,(#40));
#100=IFCWALL('w1',$,'Core Wall',$,$,$,$,'CW-1',$);
#110=IFCRELCONTAINEDINSPATIALSTRUCTURE('c1',$,$,$,(#100),#40);
#200=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('1HR'),$);
#210=IFCPROPERTYSET('p1',$,'Pset_WallCommon',$,(#200));
#220=IFCRELDEFINESBYPROPERTIES('rp1',$,$,$,(#100),#210);
ENDSEC;
END-ISO-10303-21;
`;

describe("ifcBrowserCommand", () => {
  it("reports empty state when active drawing has no IFC metadata", async () => {
    const echoes: string[] = [];
    const ctx = {
      drawing: new Drawing("d1", "Blank"),
      echo: (text: string) => echoes.push(text),
    } as unknown as CommandContext;
    await runIfcBrowser(ctx, () => null);
    expect(echoes).toHaveLength(1);
    expect(echoes[0]).toMatch(/IFC/i);
  });

  it("navigates spatial tree, properties, and class filters", async () => {
    const parsed = parseStepFile(IFC_SAMPLE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const meta = extractIfcMetadata(parsed.value, "IFC4");
    const inputs = ["Spatial", "Properties", "Core Wall", "Filter", "WALL", "Done"];
    let idx = 0;
    const echoes: string[] = [];
    const ctx = {
      drawing: new Drawing("d2", "Model"),
      echo: (text: string) => echoes.push(text),
      getString: async () => ({ kind: "string", value: inputs[idx++] ?? "Done" }),
    } as unknown as CommandContext;

    await runIfcBrowser(ctx, () => ({ file: "/tmp/bldg.ifc", metadata: meta }));
    const joined = echoes.join("\n");
    expect(joined).toContain("[IFCPROJECT] Project X");
    expect(joined).toContain("[IFCBUILDINGSTOREY] Floor 2 @ 3.5");
    expect(joined).toContain("Pset_WallCommon.FireRating = 1HR");
    expect(joined).toContain("#100 [IFCWALL] Core Wall @ Floor 2");
  });
});
