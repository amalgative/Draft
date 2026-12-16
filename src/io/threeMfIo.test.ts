import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { export3mf, read3mf } from "./threeMfIo";
import { sniff } from "./convert/sniff";
import { zipStore } from "./zipStore";

describe("3MF parser, writer, and format sniff", () => {
  it("exports solids to 3MF ZIP archive, sniffs as 3mf, and re-imports meshes", async () => {
    const drawing = new Drawing("d1", "BoxModel");
    const box: SolidEntity = {
      id: "s1",
      type: "solid",
      at: pt(0, 0),
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 8, height: 6 },
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    };
    drawing.add(box);

    const out = export3mf(drawing, "millimeter");
    expect(out.report.solids).toBe(1);
    expect(out.report.triangles).toBeGreaterThanOrEqual(12);

    // Sniffs as 3mf from bytes alone even without extension
    expect(sniff(out.bytes).format).toBe("3mf");

    const parsed = await read3mf(out.bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.unit).toBe("millimeter");
    expect(parsed.value.bodies).toHaveLength(1);
    expect(parsed.value.report.triangles).toBe(out.report.triangles);
  });

  it("applies 3MF build item transform matrices during import", async () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<model unit="inch">' +
      "<resources>" +
      '<object id="1" name="Tri"><mesh><vertices>' +
      '<vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="2" z="0"/>' +
      '</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>' +
      "</resources>" +
      '<build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 30"/></build>' +
      "</model>";
    const archive = zipStore([
      { name: "3D/3dmodel.model", bytes: new TextEncoder().encode(xml) },
    ]);

    const res = await read3mf(archive);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.unit).toBe("inch");
    expect(res.value.bodies[0]!.mesh.verts.slice(0, 3)).toEqual([10, 20, 30]);
    expect(res.value.bodies[0]!.mesh.verts.slice(3, 6)).toEqual([12, 20, 30]);
  });

  it("refuses non-3mf ZIP archives", async () => {
    const plainZip = zipStore([{ name: "hello.txt", bytes: new TextEncoder().encode("hi") }]);
    const res = await read3mf(plainZip);
    expect(res).toEqual({ ok: false, refusal: "not3mf" });
  });
});
