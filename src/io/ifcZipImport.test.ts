import { describe, expect, it } from "vitest";
import { extractIfcFromZip, readIfcBodies } from "./ifcImport";

function buildStoredZip(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // store (method 0)
    lv.setUint32(18, file.data.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true); // store
    cv.setUint32(20, file.data.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, file.data);
    cdParts.push(cdh);
    offset += lfh.length + file.data.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let p = 0;
  for (const part of localParts) {
    out.set(part, p);
    p += part.length;
  }
  for (const part of cdParts) {
    out.set(part, p);
    p += part.length;
  }
  out.set(eocd, p);
  return out;
}

const MINIMAL_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('wall.ifc','2026-12-17T00:00:00',('Draft'),('Amalgative'),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#3=IFCCARTESIANPOINT((0.,0.,0.));
#4=IFCDIRECTION((0.,0.,1.));
#5=IFCDIRECTION((1.,0.,0.));
#6=IFCAXIS2PLACEMENT3D(#3,#4,#5);
#7=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#6,$);
#8=IFCPROJECT('0001',$,'ZipProject',$,$,$,$,(#7),#2);
#9=IFCLOCALPLACEMENT($,#6);
#10=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,400.,200.);
#11=IFCEXTRUDEDAREASOLID(#10,#6,#4,300.);
#12=IFCSHAPEREPRESENTATION(#7,'Body','SweptSolid',(#11));
#13=IFCPRODUCTDEFINITIONSHAPE($,$,(#12));
#14=IFCWALL('0002',$,'Wall-1',$,$,#9,#13,$);
ENDSEC;
END-ISO-10303-21;
`;

describe("IFCZIP extraction & import", () => {
  it("extracts the .ifc payload from a zip container and parses its bodies and metadata", async () => {
    const zipBytes = buildStoredZip([
      { name: "__MACOSX/._wall.ifc", data: new Uint8Array([0, 1]) },
      { name: "models/wall.ifc", data: new TextEncoder().encode(MINIMAL_IFC) },
    ]);
    const extracted = await extractIfcFromZip(zipBytes);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;
    expect(extracted.entryName).toBe("models/wall.ifc");

    let nextId = 1;
    const read = readIfcBodies(extracted.text, () => `e${nextId++}`, "0", 1, { include3D: true });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.entities.length).toBeGreaterThan(0);
    expect(read.value.metadata.schema).toBe("IFC4");
  });

  it("refuses archives with no .ifc entry and corrupt/non-zip byte streams", async () => {
    const noIfc = buildStoredZip([{ name: "readme.txt", data: new TextEncoder().encode("hello") }]);
    expect(await extractIfcFromZip(noIfc)).toEqual({ ok: false, refusal: "noIfcEntry" });
    expect(await extractIfcFromZip(new Uint8Array([1, 2, 3, 4]))).toEqual({ ok: false, refusal: "notZip" });
  });
});
