import { describe, expect, it } from "vitest";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { extractIfcMetadata } from "./ifcMetadata";

const SAMPLE_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('model.ifc','2026-12-15T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#10=IFCPROJECT('0001',$,'Office Project',$,$,'Commercial',$,$,$);
#20=IFCSITE('0002',$,'Main Site',$,$,$,$,'North Parcel',$,$,$,$,$,$);
#30=IFCBUILDING('0003',$,'Building A',$,$,$,$,'HQ Tower',$,$,$,$);
#40=IFCBUILDINGSTOREY('0004',$,'Level 1',$,$,$,$,'Ground Floor',$,0.0);
#50=IFCSPACE('0005',$,'Room 101',$,$,$,$,'Lobby',$,$);
#60=IFCRELAGGREGATES('r1',$,$,$,#10,(#20));
#61=IFCRELAGGREGATES('r2',$,$,$,#20,(#30));
#62=IFCRELAGGREGATES('r3',$,$,$,#30,(#40));
#63=IFCRELAGGREGATES('r4',$,$,$,#40,(#50));
#100=IFCWALL('w1',$,'Exterior Wall W1',$,$,$,$,'W-101',$);
#101=IFCDOOR('d1',$,'Entry Door D1',$,$,$,$,'D-101',$);
#110=IFCRELCONTAINEDINSPATIALSTRUCTURE('c1',$,$,$,(#100,#101),#40);
#200=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('2HR'),$);
#201=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);
#202=IFCPROPERTYSINGLEVALUE('ThermalTransmittance',$,IFCREAL(0.24),$);
#210=IFCPROPERTYSET('p1',$,'Pset_WallCommon',$,(#200,#201,#202));
#220=IFCRELDEFINESBYPROPERTIES('rp1',$,$,$,(#100),#210);
ENDSEC;
END-ISO-10303-21;
`;

describe("extractIfcMetadata", () => {
  it("extracts full spatial hierarchy and linked Pset properties", () => {
    const parsed = parseStepFile(SAMPLE_IFC);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const meta = extractIfcMetadata(parsed.value, "IFC4");
    expect(meta.schema).toBe("IFC4");
    expect(meta.roots).toHaveLength(1);
    const project = meta.roots[0]!;
    expect(project.name).toBe("Office Project");
    expect(project.children[0]?.name).toBe("Main Site");
    const building = project.children[0]!.children[0]!;
    expect(building.name).toBe("Building A");
    const storey = building.children[0]!;
    expect(storey.name).toBe("Level 1");
    expect(storey.elevation).toBe(0);
    expect(storey.elementIds).toEqual([100, 101]);
    expect(storey.children[0]?.name).toBe("Room 101");

    expect(meta.totalPropertySets).toBe(1);
    expect(meta.totalProperties).toBe(3);
    const wall = meta.elements.get(100)!;
    expect(wall.ifcType).toBe("IFCWALL");
    expect(wall.name).toBe("Exterior Wall W1");
    expect(wall.propertySets[0]?.name).toBe("Pset_WallCommon");
    expect(wall.propertySets[0]?.properties).toEqual([
      { name: "FireRating", value: "2HR" },
      { name: "IsExternal", value: "true" },
      { name: "ThermalTransmittance", value: "0.24" },
    ]);
  });
});
