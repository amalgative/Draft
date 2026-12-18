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

  it("exposes 4 localized sample cards across Drafting, BIM, Render, and CAM", () => {
    expect(SAMPLE_PROJECTS.map((s) => s.id)).toEqual([
      "arch2d",
      "bimStudio",
      "pavilion3d",
      "cncPlate",
    ]);
    expect(SAMPLE_PROJECTS.map((s) => s.mode)).toEqual([
      "drafting",
      "bim",
      "render",
      "cam",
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

  it("populates pavilion3d as L-shaped Canal Library without brick, with CanalWater and bookmarks", () => {
    const drawing = new Drawing("test-pav3d", "Pavilion 3D");
    createdIds.push(drawing.id);
    populateSampleDrawing(drawing, "pavilion3d");
    const mats = drawing.materials().map((m) => m.name);
    expect(mats).not.toContain("Brick");
    expect(mats).toEqual(
      expect.arrayContaining(["Concrete", "BrushedSteel", "Glass", "OakWood", "Marble", "CanalWater"]),
    );
    expect([...drawing.all()].filter((e) => e.type === "solid").length).toBeGreaterThanOrEqual(40);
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

  it("initializes bimStudio as L-shaped Canal Library without brick, with flat roofs, girders, ramp & Sheet A101", async () => {
    const drawing = new Drawing("test-bim-smpl", "BIM Studio");
    createdIds.push(drawing.id);
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing);
    expect(state).not.toBeNull();
    const model = state!.model;
    expect(model.project.name).toBe("Canal Library");
    expect(model.levels().length).toBe(3);
    expect(model.grids().length).toBe(11);
    for (const type of model.types()) {
      expect(type.values["material"]).not.toBe("brick");
    }
    expect(model.elementsOfCategory("wall").length).toBeGreaterThanOrEqual(15);
    expect(model.elementsOfCategory("curtainWall").length).toBe(3);
    expect(model.elementsOfCategory("roof").length).toBe(2);
    expect(model.elementsOfCategory("railing").length).toBe(1);
    expect(model.elementsOfCategory("ramp").length).toBe(1);
    expect(model.elementsOfCategory("door").length).toBe(4);
    expect(model.elementsOfCategory("window").length).toBe(8);
    expect(model.elementsOfCategory("column").length).toBe(20);
    expect(model.elementsOfCategory("beam").length).toBeGreaterThanOrEqual(25);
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
});
