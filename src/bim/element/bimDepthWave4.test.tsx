/**
 * End-to-end verification of BIM Wave 4 (#1, #2, #4):
 * - #1: Interactive BIM Modify verbs (`offsetBimWall`, `mirrorBimElements` + `bim.trim/split/align/match/offset/mirror` registration)
 * - #2: Extended Options Bar & live ghosts (Floor/Roof/Ceiling boundary area, Stair riser/Blondel, Ramp, Railing, CurtainWall, rotated Component) + associative Pick-Walls slab boundaries
 * - #4: BIM 4.0 depth — Wall Elevation Profiles (sloped/gable/stepped parapet), Interactive Curtain Wall Grid & Panel overrides (Spandrel/Louver/Empty), and Native MEP-in-BIM Hosting + automatic Wall Penetration Sleeves
 */

// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import type { SolidEntity } from "../../engine/scene/entity";
import type { ElementModel } from "./model";
import { regenerate } from "./solve";
import { syncEmitted } from "./sync";
import { BIM_MATERIAL_IDS } from "./materials";
import { DISTANCE_PARAMETER, WIDTH_PARAMETER } from "./opening";
import { createStarterTypeForCategory } from "./assemblyEditor";
import { mirrorBimElements, offsetBimWall } from "./directEdit";
import {
  BOUNDARY_WALL_IDS_PARAMETER,
  computeBoundaryFromWallIds,
  syncSlabBoundariesFromWalls,
} from "./pickWallsBoundary";
import {
  makeGableWallProfile,
  makeSteppedParapetProfile,
  readWallElevationProfile,
  WALL_ELEVATION_PROFILE_PARAMETER,
  writeWallElevationProfile,
} from "./wallElevationProfile";
import {
  addCurtainGridOverride,
  removeCurtainGridOverride,
  setCurtainPanelType,
  solveCurtainWall,
} from "./curtainWall";
import {
  createBimMepRun,
  createWallPenetrationSleeves,
  detectMepWallPenetrations,
  isBimMepRun,
} from "./mepBim";
import {
  beginPlacementTool,
  computeBimPlacementGhost,
  cyclePlacementFlip,
  endPlacementTool,
  getPlacementOptions,
  updatePlacementOptions,
} from "../state/placementOptions";
import { newBimModel, setBimState } from "../state/bimDocumentStore";
import { makeView } from "../views/view";
import { BimPlacementBar } from "../ui/BimPlacementBar";
import { BimAnalysisPanel } from "../ui/BimAnalysisPanel";
import { BIM_COMMAND_STUBS } from "../../commands/bim/bimCommands";

let mountedHost: HTMLDivElement | null = null;
let mountedRoot: Root | null = null;

function mountUi(node: React.ReactElement): HTMLDivElement {
  if (!mountedHost) {
    mountedHost = document.createElement("div");
    document.body.appendChild(mountedHost);
    mountedRoot = createRoot(mountedHost);
  }
  act(() => {
    mountedRoot!.render(node);
  });
  return mountedHost;
}

afterEach(() => {
  endPlacementTool();
  if (mountedRoot) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = null;
  }
  if (mountedHost) {
    mountedHost.remove();
    mountedHost = null;
  }
});

function makeTestBim(): { drawing: Drawing; model: ElementModel } {
  const drawing = new Drawing("d-w4", "BIM Wave 4");
  const model = newBimModel();
  model.addLevel({ id: "l1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  const v1 = makeView("v1", "Level 1 Plan", "plan", "l1");
  model.addView(v1);
  model.setActiveView(v1.id);
  setBimState(drawing, model);
  return { drawing, model };
}

describe("BIM Modify Verbs, Extended Ghosts & BIM 4.0 Depth", () => {
  it("#1: registers all 6 BIM modify command stubs and executes offsetBimWall + mirrorBimElements with opening re-hosting", () => {
    const stubIds = new Set(BIM_COMMAND_STUBS.map((c) => c.id));
    for (const id of ["bim.trim", "bim.split", "bim.align", "bim.match", "bim.offset", "bim.mirror"]) {
      expect(stubIds.has(id)).toBe(true);
    }

    const { model } = makeTestBim();
    const wt = createStarterTypeForCategory(model, "wall", "Wall 200");
    const dt = createStarterTypeForCategory(model, "door", "Door 900");
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: wt.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: "d1",
      category: "door",
      typeId: dt.id,
      host: { kind: "element", id: "w1" },
      level: "l1",
      parameters: { [DISTANCE_PARAMETER]: 1500, [WIDTH_PARAMETER]: 900 },
    });

    const off = offsetBimWall(model, "w1", 2500, { x: 2000, y: 1000 });
    expect(off.ok).toBe(true);
    if (off.ok) {
      const wOff = model.element(off.newWallId)!;
      expect(wOff.location?.kind).toBe("line");
      if (wOff.location?.kind === "line") {
        expect(Math.round(wOff.location.start.y)).toBe(2500);
      }
    }

    const mir = mirrorBimElements(model, ["w1"], { x: 0, y: 5000 }, { x: 4000, y: 5000 }, true);
    expect(mir.ok).toBe(true);
    if (mir.ok) {
      expect(mir.createdIds.length).toBe(2); // mirrored wall + mirrored re-hosted door
      const mirDoor = mir.createdIds.map((id) => model.element(id)).find((e) => e?.category === "door");
      expect(mirDoor).toBeDefined();
      expect(mirDoor!.host.kind).toBe("element");
      if (mirDoor!.host.kind === "element") {
        expect(mirDoor!.host.id).not.toBe("w1");
      }
      expect(mirDoor!.parameters.flipHand).toBe(true);
    }
  });

  it("#2: generates live ghosts for floor/stair/curtainWall/component and syncs associative Pick-Walls slab boundaries", () => {
    const { drawing, model } = makeTestBim();
    const wt = createStarterTypeForCategory(model, "wall", "Wall 200");
    const ft = createStarterTypeForCategory(model, "floor", "Floor 200");

    // 4 perimeter walls forming a 6000 x 4000 box
    const wallDefs: [string, { x: number; y: number }, { x: number; y: number }][] = [
      ["wa", { x: 0, y: 0 }, { x: 6000, y: 0 }],
      ["wb", { x: 6000, y: 0 }, { x: 6000, y: 4000 }],
      ["wc", { x: 6000, y: 4000 }, { x: 0, y: 4000 }],
      ["wd", { x: 0, y: 4000 }, { x: 0, y: 0 }],
    ];
    for (const [id, start, end] of wallDefs) {
      model.addElement({
        id,
        category: "wall",
        typeId: wt.id,
        host: { kind: "level", id: "l1" },
        level: "l1",
        location: { kind: "line", start, end },
        parameters: {},
      });
    }

    const poly = computeBoundaryFromWallIds(model, ["wa", "wb", "wc", "wd"], "exterior");
    expect(poly).not.toBeNull();
    expect(poly!.length).toBe(4);
    model.addElement({
      id: "fl1",
      category: "floor",
      typeId: ft.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "boundary", points: poly! },
      parameters: { [BOUNDARY_WALL_IDS_PARAMETER]: JSON.stringify(["wa", "wb", "wc", "wd"]) },
    });

    // Move wall wb outward to x = 8000 and verify associative boundary sync updates fl1!
    model.element("wb")!.location = { kind: "line", start: { x: 8000, y: 0 }, end: { x: 8000, y: 4000 } };
    expect(syncSlabBoundariesFromWalls(model)).toBe(1);
    const updatedLoc = model.element("fl1")!.location;
    expect(updatedLoc?.kind).toBe("boundary");
    if (updatedLoc?.kind === "boundary") {
      const maxX = Math.max(...updatedLoc.points.map((p) => p.x));
      expect(maxX).toBeGreaterThan(7900);
    }

    // Live ghosts for Floor, Stair, CurtainWall, and rotated Component
    beginPlacementTool("floor", model);
    updatePlacementOptions({ boundaryPoints: [{ x: 0, y: 0 }, { x: 5000, y: 0 }] });
    const flGhost = computeBimPlacementGhost(model, getPlacementOptions(), { x: 5000, y: 4000 }, null);
    expect(flGhost!.labels[0]!.text).toContain("m²");

    beginPlacementTool("stair", model);
    const stGhost = computeBimPlacementGhost(model, getPlacementOptions(), { x: 3500, y: 0 }, { x: 0, y: 0 });
    expect(stGhost!.labels[0]!.text).toContain("R");

    beginPlacementTool("curtainWall", model);
    const cwGhost = computeBimPlacementGhost(model, getPlacementOptions(), { x: 6000, y: 0 }, { x: 0, y: 0 });
    expect(cwGhost!.lines.length).toBeGreaterThanOrEqual(3);

    beginPlacementTool("component", model);
    const host = mountUi(<BimPlacementBar drawing={drawing} />);
    expect(host.querySelector('[data-testid="bim-placement-rotate"]')).not.toBeNull();
    act(() => {
      cyclePlacementFlip();
    });
    expect(getPlacementOptions().componentRotationDeg).toBe(90);
    const compGhost = computeBimPlacementGhost(model, getPlacementOptions(), { x: 1000, y: 1000 }, null);
    expect(compGhost!.labels[0]!.text).toContain("90°");
  });

  it("#4: supports Wall Elevation Profiles, interactive Curtain Wall Grid/Panel overrides, and Native MEP-in-BIM wall sleeves", () => {
    const { drawing, model } = makeTestBim();
    const wt = createStarterTypeForCategory(model, "wall", "Wall 200");

    // 4a. Wall Elevation Profile (gable + stepped parapet)
    const gable = makeGableWallProfile(3000, 4500, 0.5);
    const encoded = writeWallElevationProfile(gable);
    expect(readWallElevationProfile(encoded)).toHaveLength(3);
    expect(makeSteppedParapetProfile(3000, 3600).length).toBe(6);

    model.addElement({
      id: "wGable",
      category: "wall",
      typeId: wt.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: { height: 3000, [WALL_ELEVATION_PROFILE_PARAMETER]: encoded },
    });

    // 4b. Interactive Curtain Wall Grid Override + Spandrel/Louver/Empty panels
    const cwt = createStarterTypeForCategory(model, "curtainWall", "Curtain Glass");
    model.addElement({
      id: "cw1",
      category: "curtainWall",
      typeId: cwt.id,
      host: { kind: "level", id: "l1" },
      level: "l1",
      location: { kind: "line", start: { x: 0, y: 5000 }, end: { x: 4500, y: 5000 } },
      parameters: { height: 3000 },
    });
    const cwEl = model.element("cw1")!;
    const beforeSol = solveCurtainWall(model, cwEl);
    expect("solution" in beforeSol).toBe(true);
    addCurtainGridOverride(cwEl, "ov-u1", { kind: "add", direction: "u", at: 2250 });
    setCurtainPanelType(cwEl, 0, 0, "Spandrel");
    setCurtainPanelType(cwEl, 1, 0, "Louver");
    setCurtainPanelType(cwEl, 2, 0, "Empty");
    const afterSol = solveCurtainWall(model, cwEl);
    expect("solution" in afterSol && afterSol.solution.uLines.includes(2250)).toBe(true);

    const regen = regenerate(model);
    const solids = regen.entities.filter((e): e is SolidEntity => e.type === "solid");
    // Gable wall uses tilted profiledPiece extrusion
    expect(solids.some((s) => s.id.startsWith("wGable:") && s.tilt !== undefined)).toBe(true);
    // Louver blades & Spandrel steel panels emitted on curtain wall
    expect(solids.some((s) => s.id.includes("cw1:") && s.id.includes(":lv0"))).toBe(true);
    expect(solids.some((s) => s.id.startsWith("cw1:p") && s.material === BIM_MATERIAL_IDS.steel)).toBe(true);

    removeCurtainGridOverride(cwEl, "ov-u1");
    const afterRem = solveCurtainWall(model, cwEl);
    expect("solution" in afterRem && !afterRem.solution.uLines.includes(2250)).toBe(true);

    // 4c. Native MEP-in-BIM Hosting + automatic Wall Penetration Sleeves
    const run = createBimMepRun(model, {
      start: { x: 3000, y: -1500 },
      end: { x: 3000, y: 2000 },
      levelId: "l1",
      system: "supply_air",
      shape: "rect",
      widthMm: 400,
      heightMm: 250,
      elevationMm: 2200,
    });
    expect(run).not.toBeNull();
    expect(isBimMepRun(run!)).toBe(true);

    const pensBefore = detectMepWallPenetrations(model);
    expect(pensBefore.length).toBe(1);
    expect(pensBefore[0]!.wallId).toBe("wGable");
    expect(pensBefore[0]!.alreadySleeved).toBe(false);

    const sleeves = createWallPenetrationSleeves(model);
    expect(sleeves.created).toBe(1);
    const pensAfter = detectMepWallPenetrations(model);
    expect(pensAfter[0]!.alreadySleeved).toBe(true);

    syncEmitted(drawing, model, "Sync Wave 4");
    expect([...drawing.all()].some((e) => e.id === `${run!.id}:mep3d`)).toBe(true);

    const host = mountUi(<BimAnalysisPanel drawing={drawing} />);
    expect(host.querySelector('[data-testid="bim-mep-coord-card"]')).not.toBeNull();
  });
});
