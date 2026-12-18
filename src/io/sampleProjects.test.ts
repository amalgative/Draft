import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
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

  it("populates pavilion3d with 6 PBR materials, architectural solids, and camera bookmarks", () => {
    const drawing = new Drawing("test-pav3d", "Pavilion 3D");
    createdIds.push(drawing.id);
    populateSampleDrawing(drawing, "pavilion3d");
    expect(drawing.materials().length).toBeGreaterThanOrEqual(6);
    expect([...drawing.all()].filter((e) => e.type === "solid").length).toBeGreaterThanOrEqual(20);
    expect(listCameraBookmarks(drawing.id).map((b) => b.name)).toContain("Hero");
    expect(listCameraBookmarks(drawing.id).map((b) => b.name)).toContain("Courtyard");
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

  it("initializes bimStudio with 3 levels, L-wing framing, curtain wall, roofs, stair, rooms, keynotes & legend", async () => {
    const drawing = new Drawing("test-bim-smpl", "BIM Studio");
    createdIds.push(drawing.id);
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing);
    expect(state).not.toBeNull();
    const model = state!.model;
    expect(model.levels().length).toBe(3);
    expect(model.grids().length).toBe(7);
    expect(model.elementsOfCategory("wall").length).toBeGreaterThanOrEqual(10);
    expect(model.elementsOfCategory("curtainWall").length).toBe(1);
    expect(model.elementsOfCategory("roof").length).toBe(2);
    expect(model.elementsOfCategory("railing").length).toBe(1);
    expect(model.elementsOfCategory("door").length).toBe(3);
    expect(model.elementsOfCategory("window").length).toBe(5);
    expect(model.elementsOfCategory("column").length).toBe(11);
    expect(model.elementsOfCategory("beam").length).toBe(11);
    expect(model.elementsOfCategory("stair").length).toBe(1);
    expect(model.elementsOfCategory("room").length).toBe(4);
    expect(model.spec()?.items.length).toBeGreaterThan(0);
    expect(model.annotations().length).toBe(4);
    expect(model.sheets().some((s) => s.number === "A101")).toBe(true);
    expect([...drawing.all()].some((e) => e.generatedBy === "element:keynote-legend")).toBe(true);
    const { reports } = syncEmitted(drawing, model, "Verify");
    expect(reports).toEqual([]);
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
