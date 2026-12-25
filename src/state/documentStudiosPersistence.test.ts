import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { canonicalDocumentHash, deserialize, serialize } from "../io/amdr";
import { populateSampleDrawing } from "../io/sampleProjects";
import { openBimDocumentInto, serializeBimDocument } from "../bim/loader";
import { createStarterSpecDocument } from "../bim/io/csiStarter";
import { newBimModel, setBimState } from "../bim/state/bimDocumentStore";
import { assignSpecToDrawingMaterial, getCadSpec, getMaterialSpecLinks, setCadSpec } from "./cadSpecStore";
import { addCamOperation, getCamSetup } from "./camSetupStore";
import { collectDocumentStudios, restoreDocumentStudios } from "./documentStudiosPersistence";
import {
  getCamFdmStudioState,
  getCoordinationStudioState,
  getMepStudioState,
  getMillworkStudioState,
  getRenderStudioState,
  getSchedulesStudioState,
  getSheetsStudioState,
  getSiteStudioState,
  updateCamFdmStudioState,
  updateCoordinationStudioState,
  updateMepStudioState,
  updateMillworkStudioState,
  updateRenderStudioState,
  updateSchedulesStudioState,
  updateSheetsStudioState,
  updateSiteStudioState,
} from "./workspaceStudiosStore";

describe("documentStudiosPersistence", () => {
  it("returns undefined for untouched drawings and leaves canonicalDocumentHash identical", () => {
    const clean = new Drawing("clean-doc", "Clean");
    expect(collectDocumentStudios(clean)).toBeUndefined();

    const dtoWithoutArg = serialize(clean);
    const dtoWithCollect = serialize(clean, undefined, undefined, collectDocumentStudios(clean));
    expect("studios" in dtoWithCollect).toBe(false);
    expect(canonicalDocumentHash(dtoWithCollect)).toBe(canonicalDocumentHash(dtoWithoutArg));
  });

  it("round-trips studio state, CAM setup, and CAD spec links through .amdr serialize/deserialize", () => {
    const src = new Drawing("amdr-src", "Studio AMDR");
    updateMepStudioState(src, {
      system: "sanitary",
      slopeRaw: "2",
      runs: [
        {
          id: "run-1",
          name: "SAN-1",
          system: "sanitary",
          profile: "round",
          sizeMm: 100,
          points: [
            { x: 0, y: 0, z: 2400 },
            { x: 4000, y: 0, z: 2320 },
          ],
        },
      ],
    });
    updateCoordinationStudioState(src, { clearanceRaw: "50", includeSame: true });
    updateSiteStudioState(src, { padElevRaw: "102.4", showSlopeHeatmap: true, sbFront: "7500", padMinXFrac: 0.15, padMaxXFrac: 0.65 });
    updateMillworkStudioState(src, { presetId: "base-900", widthRaw: "900", overcut: "dogbone" });
    updateCamFdmStudioState(src, { mode: "cnc", partOverrides: { "p-1": { infillPct: 40 } } });
    updateRenderStudioState(src, { visualStyle: "wireframe", resId: "4k", turntableDeg: 180 });
    updateSchedulesStudioState(src, { bimPresetId: "windows", itemize: false, hiddenCols: ["notes"] });
    updateSheetsStudioState(src, { subView: "sheet", activeId: "sheet-2" });
    addCamOperation(src, {
      kind: "pocket",
      name: "Recess",
      enabled: true,
      toolId: "em-3mm",
      cutDepth: 4,
      stepoverPct: 40,
      tabsCount: 0,
    });
    const specDoc = createStarterSpecDocument("Studio AMDR", "CAD-100");
    setCadSpec(src, specDoc);
    assignSpecToDrawingMaterial(src, "mat-oak", specDoc.items[0]!.id);

    const payload = collectDocumentStudios(src);
    expect(payload).toBeDefined();
    const wire = JSON.parse(JSON.stringify(serialize(src, undefined, undefined, payload))) as unknown;
    const restored = deserialize(wire, "amdr-dst");
    expect(restored.studios).toBeDefined();
    expect(restoreDocumentStudios(restored.drawing, restored.studios)).toBe(true);

    expect(getMepStudioState(restored.drawing).system).toBe("sanitary");
    expect(getMepStudioState(restored.drawing).runs).toHaveLength(1);
    expect(getCoordinationStudioState(restored.drawing).clearanceRaw).toBe("50");
    expect(getSiteStudioState(restored.drawing).padElevRaw).toBe("102.4");
    expect(getSiteStudioState(restored.drawing).showSlopeHeatmap).toBe(true);
    expect(getSiteStudioState(restored.drawing).padMinXFrac).toBe(0.15);
    expect(getMillworkStudioState(restored.drawing).overcut).toBe("dogbone");
    expect(getCamFdmStudioState(restored.drawing).mode).toBe("cnc");
    expect(getCamFdmStudioState(restored.drawing).partOverrides["p-1"]?.infillPct).toBe(40);
    expect(getRenderStudioState(restored.drawing).resId).toBe("4k");
    expect(getRenderStudioState(restored.drawing).turntableDeg).toBe(180);
    expect(getSchedulesStudioState(restored.drawing).bimPresetId).toBe("windows");
    expect(getSchedulesStudioState(restored.drawing).itemize).toBe(false);
    expect(getSchedulesStudioState(restored.drawing).hiddenCols).toEqual(["notes"]);
    expect(getSheetsStudioState(restored.drawing).subView).toBe("sheet");
    expect(getSheetsStudioState(restored.drawing).activeId).toBe("sheet-2");
    expect(getCamSetup(restored.drawing).operations).toHaveLength(1);
    expect(getCadSpec(restored.drawing)?.items.length).toBe(specDoc.items.length);
    expect(getMaterialSpecLinks(restored.drawing)["mat-oak"]).toBe(specDoc.items[0]!.id);
  });

  it("round-trips studios through .ambd serializeBimDocument/openBimDocumentInto", async () => {
    const src = new Drawing("ambd-src", "BIM Source");
    setBimState(src, newBimModel("bimsrc"));
    updateSiteStudioState(src, { padElevRaw: "103.1", showSlopeHeatmap: true });
    updateMepStudioState(src, { system: "hotWater", elevRaw: "2800", show3dPreview: true });

    const json = serializeBimDocument(src, "BIM Source");
    const dst = new Drawing("ambd-dst", "BIM Dest");
    await openBimDocumentInto(dst, json);

    expect(getSiteStudioState(dst).padElevRaw).toBe("103.1");
    expect(getSiteStudioState(dst).showSlopeHeatmap).toBe(true);
    expect(getMepStudioState(dst).system).toBe("hotWater");
    expect(getMepStudioState(dst).show3dPreview).toBe(true);
  });

  it("pre-populates workspaceStudiosStore for starter samples", () => {
    const dCoord = new Drawing("s-coord", "Coord");
    populateSampleDrawing(dCoord, "coordClash");
    expect(getCoordinationStudioState(dCoord).clearanceRaw).toBe("50");
    expect(getCoordinationStudioState(dCoord).clashes.length).toBeGreaterThan(0);

    const dMw = new Drawing("s-mw", "Millwork");
    populateSampleDrawing(dMw, "millworkKitchen");
    expect(getMillworkStudioState(dMw).presetId).toBe("base-900");

    const dSite = new Drawing("s-site", "Site");
    populateSampleDrawing(dSite, "siteGrading");
    expect(getSiteStudioState(dSite).showSlopeHeatmap).toBe(true);
    expect(getSiteStudioState(dSite).sbFront).toBe("4000");

    const dMep = new Drawing("s-mep", "MEP");
    populateSampleDrawing(dMep, "mepRiser");
    expect(getMepStudioState(dMep).runs.length).toBe(3);
  });
});
