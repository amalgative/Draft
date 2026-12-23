import { describe, expect, it } from "vitest";
import { parseStepFile } from "@amalgative/geometry-kernel";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type SolidEntity,
  type ViewportEntity,
} from "../engine/scene/entity";
import { makeViewportFields, PAPER_SIZES } from "../engine/scene/layout";
import { PRESET_VIEWS } from "../engine/render3d/views";
import { viewportViewOf } from "../engine/render/viewportProjection";
import { exportDxf } from "../engine/export/dxf";
import { importDxf } from "./dxfImport";
import { serialize, deserialize } from "./amdr";
import { exportStep } from "./stepExport";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { defaultLevels } from "../bim/element/datum/level";
import { DISTANCE_PARAMETER, HEIGHT_PARAMETER, WIDTH_PARAMETER } from "../bim/element/opening";
import { ensureDefaultElementTypeFromModel } from "../bim/commands/bimTypeUtil";
import { exportModelToIfc4 } from "../bim/io/ifcExport";
import { importIfcToBim } from "../bim/io/ifcToBim";

describe("Track 4C: Real-World Interop & Scale Hardening", () => {
  it("round-trips a mixed 2D/3D drawing with custom DimStyle font and Paper Space 3D viewport through .amdr and DXF", () => {
    const d = new Drawing("interop-1", "Complex");
    d.setLayers(defaultLayers());
    const baseTxt = d.textStyles()[0]!;
    d.setTextStyles([{ ...baseTxt, font: "Georgia, sans-serif", bold: true }]);
    const baseDim = d.dimStyles()[0]!;
    d.setDimStyles([{ ...baseDim, textStyleId: baseTxt.id, arrow: "tick" }]);

    d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 100, y: 0 }, "0"));
    d.add(makeArc(d.nextId(), { center: { x: 50, y: 50 }, radius: 25, startAngle: 0, endAngle: Math.PI }, "0"));
    d.add(makeCircle(d.nextId(), { x: 120, y: 60 }, 15, "0"));
    d.add(
      makePolyline(
        d.nextId(),
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 40, y: 0, bulge: 0.25 },
          { x: 40, y: 40, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    d.add(makeText(d.nextId(), { x: 10, y: 20 }, "Interop Note", 2.5, "0"));

    const sheet = d.addLayout("A101", PAPER_SIZES["ARCH-D"].size);
    const vp: ViewportEntity = {
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields({ x: 18, y: 12 }, 20, 14, { target: { x: 50, y: 25 }, scale: 0.1 }),
      view: viewportViewOf(PRESET_VIEWS.sw.azimuth, PRESET_VIEWS.sw.elevation),
    };
    d.addManyTo(sheet.id, [vp]);

    // .amdr round-trip via adoptFrom
    const json = JSON.stringify(serialize(d));
    const loaded = deserialize(JSON.parse(json), "interop-2");
    const target = new Drawing("interop-2", "Loaded");
    target.adoptFrom(loaded.drawing);
    expect(target.textStyle(baseTxt.id).font).toBe("Georgia, sans-serif");
    expect(target.textStyle(baseTxt.id).bold).toBe(true);
    expect(target.dimStyle(baseDim.id).arrow).toBe("tick");
    expect(target.layouts()).toHaveLength(1);
    const loadedVps = [...target.layouts()[0]!.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
    expect(loadedVps).toHaveLength(1);
    expect(loadedVps[0]!.view?.azimuth).toBeCloseTo(PRESET_VIEWS.sw.azimuth, 6);

    // DXF round-trip
    const dxf = exportDxf(d);
    expect(dxf.text).toContain("EOF");
    expect(dxf.text).not.toContain("NaN");
    const imported = importDxf(dxf.text, () => target.nextId());
    expect(imported.entities.length).toBeGreaterThanOrEqual(4);
  });

  it("exports valid ISO-10303-21 STEP for 3D box solids", () => {
    const d = new Drawing("step-1", "Solids");
    d.setLayers(defaultLayers());
    const solid: SolidEntity = {
      id: d.nextId(),
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 10, y: 5 },
      rotation: 0,
      primitive: { kind: "box", length: 20, width: 10, height: 5 },
    };
    d.add(solid);
    const step = exportStep(d, "millimeters");
    expect(step.text).not.toBeNull();
    expect(step.text!).toContain("ISO-10303-21;");
    expect(step.text!).toContain("DATA;");
    expect(step.text!).toContain("ENDSEC;");
    expect(step.text!).not.toContain("NaN");
    const parsed = parseStepFile(step.text!);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.instances.size).toBeGreaterThan(0);
    }
  });

  it("round-trips a multi-element BIM model through IFC4 export and import", async () => {
    const model = new ElementModel(new IdMinter("ifch"));
    for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
    const g0 = model.levels()[0]!.id;
    const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Ext 200", [], { thickness: 200 });
    const doorType = ensureDefaultElementTypeFromModel(model, "door", "Door 900", [], {
      [WIDTH_PARAMETER]: 900,
      [HEIGHT_PARAMETER]: 2100,
    });
    const wId = model.mint();
    model.addElement({
      id: wId,
      category: "wall",
      typeId: wallType,
      level: g0,
      host: { kind: "level", id: g0 },
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { height: 3000 },
    });
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: doorType,
      level: g0,
      host: { kind: "element", id: wId },
      parameters: { [DISTANCE_PARAMETER]: 3000 },
    });

    const exported = exportModelToIfc4(model);
    expect(exported.step).toContain("IFCWALL");
    expect(exported.step).toContain("IFCDOOR");
    expect(exported.step).not.toContain("NaN");

    const targetModel = new ElementModel(new IdMinter("ifci"));
    for (const l of defaultLevels(() => targetModel.mint())) targetModel.addLevel(l);
    const reimported = await importIfcToBim(targetModel, exported.step);
    expect(reimported.importedElements).toBeGreaterThanOrEqual(1);
    expect(targetModel.elementsOfCategory("wall").length).toBeGreaterThanOrEqual(1);
  });

  it("handles 2,000+ mixed entities with R-tree visibility queries and DXF export cleanly", () => {
    const d = new Drawing("scale-1", "Large");
    d.setLayers(defaultLayers());
    const batch = [];
    for (let i = 0; i < 1000; i++) {
      const x = (i % 50) * 100;
      const y = Math.floor(i / 50) * 100;
      batch.push(makeLine(`ln-${i}`, { x, y }, { x: x + 80, y: y + 40 }, "0"));
      batch.push(makeCircle(`ci-${i}`, { x: x + 40, y: y + 20 }, 15, "0"));
    }
    d.addMany(batch);
    expect([...d.all()]).toHaveLength(2000);

    const visible = d.queryVisible({ minX: 0, minY: 0, maxX: 500, maxY: 500 });
    expect(visible.length).toBeGreaterThan(20);
    expect(visible.length).toBeLessThan(2000);

    const dxf = exportDxf(d);
    expect(dxf.text.length).toBeGreaterThan(10000);
    expect(dxf.text).not.toContain("NaN");
  });
});
