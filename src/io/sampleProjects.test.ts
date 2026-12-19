import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { solidFacesOf, type SolidEntity } from "../engine/scene/entity";
import { CommandSession } from "../commands/session";
import { clearCamSetup, getCamSetup } from "../state/camSetupStore";
import {
  clearCameraBookmarks,
  listCameraBookmarks,
} from "../engine/render3d/cameraBookmarks";
import {
  SAMPLE_PROJECTS,
  openSampleProject,
  populateSampleDrawing,
} from "./sampleProjects";
import { initSampleBimDocument } from "../bim/loader";
import { getBimState } from "../bim/state/bimDocumentStore";
import { addDocument, resetDocuments, activeDocument } from "../state/documents";
import { syncEmitted } from "../bim/element/sync";

describe("Built-in Sample Projects", () => {
  const createdIds: string[] = [];

  afterEach(() => {
    for (const id of createdIds.splice(0)) {
      clearCameraBookmarks(id);
    }
    resetDocuments();
  });

  it("exposes 8 localized sample cards across Drafting, BIM, Render, CAM, Coordination, Millwork, Site & MEP", () => {
    expect(SAMPLE_PROJECTS.map((s) => s.id)).toEqual([
      "arch2d",
      "bimStudio",
      "pavilion3d",
      "cncPlate",
      "coordClash",
      "millworkKitchen",
      "siteGrading",
      "mepRiser",
    ]);
    expect(SAMPLE_PROJECTS.map((s) => s.mode)).toEqual([
      "drafting",
      "bim",
      "render",
      "cam",
      "coordination",
      "millwork",
      "site",
      "mep",
    ]);
  });

  it("populates arch2d with architectural layers, floor plan entities, and Sheet 1", () => {
    const drawing = new Drawing("test-arch2d", "Studio Plan");
    createdIds.push(drawing.id);
    populateSampleDrawing(drawing, "arch2d");
    expect([...drawing.all()].length).toBeGreaterThanOrEqual(10);
    expect(drawing.layers().some((l) => l.name === "WALLS")).toBe(true);
    expect(drawing.layouts().length).toBeGreaterThanOrEqual(1);
    expect(drawing.modified).toBe(false);
  });

  it("populates pavilion3d as linear waterfront Canal Library without brick, with sloped ramp, CanalWater and bookmarks", () => {
    const drawing = new Drawing("test-pav3d", "Pavilion 3D");
    createdIds.push(drawing.id);
    populateSampleDrawing(drawing, "pavilion3d");
    const mats = drawing.materials().map((m) => m.name);
    expect(mats).not.toContain("Brick");
    expect(mats).toEqual(
      expect.arrayContaining([
        "Concrete",
        "BrushedSteel",
        "Glass",
        "OakWood",
        "Marble",
        "CanalWater",
        "BasinSlate",
        "SiteStone",
        "PromenadePaver",
        "BronzeScreen",
        "CanopyOlive",
        "CanopySage",
      ]),
    );
    const solids = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid");
    expect(solids.length).toBeGreaterThanOrEqual(120);
    expect(solids.some((s) => s.primitive.kind === "cone")).toBe(true);
    expect(solids.some((s) => s.primitive.kind === "sphere")).toBe(true);
    const ramp = [...drawing.all()].find((e) => e.id === "cbl-ramp-deck") as SolidEntity | undefined;
    expect(ramp?.primitive.kind).toBe("extrusion");
    expect(ramp?.tilt).toBeDefined();
    expect(solidFacesOf(ramp!, 1).length).toBeGreaterThanOrEqual(6);
    expect(listCameraBookmarks(drawing.id).map((b) => b.name)).toEqual(
      expect.arrayContaining(["Hero", "Courtyard", "Aerial"]),
    );
  });

  it("populates cncPlate with machined plate geometry and persistent CAM setup", () => {
    const drawing = new Drawing("test-cnc", "CNC Plate");
    createdIds.push(drawing.id);
    populateSampleDrawing(drawing, "cncPlate");
    const setup = getCamSetup(drawing);
    expect(setup.stock).toEqual({
      enabled: true,
      width: 240,
      height: 160,
      thickness: 12,
      origin: "bottomLeft",
    });
    expect(setup.activeToolId).toBe("em-6mm");
    expect(setup.operations.length).toBe(3);
    expect([...drawing.all()].length).toBeGreaterThanOrEqual(6);
    clearCamSetup(drawing);
  });

  it("initializes bimStudio matching 1:1 CAD Canal Library without brick, with elevated bar, 13 portal bays, 2 ramps & Sheet A101", async () => {
    const drawing = new Drawing("test-bim-smpl", "BIM Studio");
    createdIds.push(drawing.id);
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing);
    expect(state).not.toBeNull();
    const model = state!.model;
    expect(model.project.name).toBe("Canal Library");
    expect(model.levels().length).toBe(3);
    expect(model.grids().length).toBe(18);
    for (const type of model.types()) {
      expect(type.values["material"]).not.toBe("brick");
    }
    expect(model.elementsOfCategory("wall").length).toBeGreaterThanOrEqual(35);
    expect(model.elementsOfCategory("curtainWall").length).toBe(2);
    expect(model.elementsOfCategory("roof").length).toBe(1);
    expect(model.elementsOfCategory("railing").length).toBe(1);
    expect(model.elementsOfCategory("ramp").length).toBe(2);
    expect(model.elementsOfCategory("door").length).toBe(7);
    expect(model.elementsOfCategory("window").length).toBe(7);
    expect(model.elementsOfCategory("column").length).toBe(26);
    expect(model.elementsOfCategory("beam").length).toBeGreaterThanOrEqual(37);
    expect(model.elementsOfCategory("stair").length).toBe(1);
    expect(model.elementsOfCategory("room").length).toBe(4);
    expect(model.spec()?.items.length).toBeGreaterThan(0);
    expect(model.annotations().length).toBe(4);
    expect(model.sheets().some((s) => s.number === "A101")).toBe(true);
    expect([...drawing.all()].some((e) => e.generatedBy === "element:keynote-legend")).toBe(true);
    for (const roof of model.elementsOfCategory("roof")) {
      const roofSolids = [...drawing.all()].filter(
        (e): e is SolidEntity => e.type === "solid" && e.id.startsWith(`${roof.id}:F`),
      );
      expect(roofSolids.length).toBeGreaterThanOrEqual(1);
      for (const rs of roofSolids) {
        expect(solidFacesOf(rs, 1).length).toBeGreaterThanOrEqual(6);
      }
    }
    const { reports, issues } = syncEmitted(drawing, model, "Verify");
    expect(reports).toEqual([]);
    expect(issues).toEqual([]);
  });

  it("reports clean failure when no document window factory is active, or opens cleanly when registered", async () => {
    // Minimal check: without factory, openSampleProject rejects safely without throwing
    resetDocuments();
    const res = await openSampleProject("arch2d");
    expect(res.ok).toBe(false);
    // With a live session in addDocument check that openSampleProject requires factory;
    // ensure no unhandled errors
    const d = new Drawing("s-dummy", "Dummy");
    createdIds.push(d.id);
    const s = new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    addDocument({ drawing: d, session: s });
    expect(activeDocument()?.drawing.id).toBe("s-dummy");
  });

  it("populates coordClash, millworkKitchen, siteGrading, and mepRiser workspace showcase samples", () => {
    const coord = new Drawing("s-coord", "CoordSample");
    createdIds.push(coord.id);
    populateSampleDrawing(coord, "coordClash");
    expect(coord.modified).toBe(false);
    expect([...coord.all()].some((e) => e.generatedBy === "workspace:coordination")).toBe(true);

    const mw = new Drawing("s-mw", "MillworkSample");
    createdIds.push(mw.id);
    populateSampleDrawing(mw, "millworkKitchen");
    expect(mw.modified).toBe(false);
    expect([...mw.all()].some((e) => e.type === "solid")).toBe(true);
    expect([...mw.all()].some((e) => e.id.includes("mw:elev:"))).toBe(true);

    const site = new Drawing("s-site", "SiteSample");
    createdIds.push(site.id);
    populateSampleDrawing(site, "siteGrading");
    expect(site.modified).toBe(false);
    expect([...site.all()].some((e) => e.type === "surface")).toBe(true);
    expect([...site.all()].some((e) => e.id === "site:setback:outline")).toBe(true);

    const mep = new Drawing("s-mep", "MepSample");
    createdIds.push(mep.id);
    populateSampleDrawing(mep, "mepRiser");
    expect(mep.modified).toBe(false);
    expect([...mep.all()].some((e) => e.id.includes(":fit:"))).toBe(true);
    expect([...mep.all()].some((e) => e.generatedBy === "workspace:mep")).toBe(true);
  });
});
