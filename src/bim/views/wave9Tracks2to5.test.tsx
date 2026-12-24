// @vitest-environment jsdom
import { describe, expect, it, afterEach } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeLine, makeText } from "../../engine/scene/entity";
import { CommandSession } from "../../commands/session";
import {
  addDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { createBimMepRun, isBimMepRun, MEP_SHAPE_PARAMETER, MEP_SLOPE_PARAMETER } from "../element/mepBim";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import {
  applyBim3dHandleDrag,
  collectBim3dHandles,
} from "../element/bim3dGrips";
import {
  cameraTargetFromBcf3Viewpoint,
  exportBimClashesToBcf3,
  fetchBcf3TopicsFromServer,
  parseBcf3Topics,
} from "../io/bcf3";
import {
  auditCobieReadiness,
  COBIE_SHEET_NAMES,
  exportCobieZipBundle,
} from "../io/cobieExport";
import { exportModelToIfc4 } from "../io/ifcExport";
import { importIfcToBim } from "../io/ifcToBim";
import { setBimState } from "../state/bimDocumentStore";
import {
  openSheetInWorkspaceTab,
  resetSheetTabs,
  syncSheetTabAnnotationsToHost,
} from "../state/sheetTabSession";
import { makeSheet, TITLEBLOCK_FIELDS } from "./sheet";
import { makeView } from "./view";
import {
  parseGcodeSegments,
  verifyGcodeAgainstStock,
} from "../../engine/cam/gcodeBackplot";
import {
  clearMaterialUvOverride,
  getLightingState,
  resolveUvTransform,
  setMaterialUvOverride,
  updateLightingState,
} from "../../engine/render3d/lightingRig";
import {
  consumePendingDeepLink,
  queueDeepLink,
  resetPendingDeepLink,
  resolveDeepLinkCollabFill,
  resolveDeepLinkSettingsPatch,
} from "../../net/deepLinkRouter";

function makeBimFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`w9-${++n}`, named ?? `Drawing${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
  const model = new ElementModel(new IdMinter("w9"));
  const l1 = { id: model.mint(), name: "Level 1", elevation: 0, story: true, generatesPlan: true };
  model.addLevel(l1);
  return { model, l1 };
}

afterEach(() => {
  resetSheetTabs();
  resetDocuments();
  resetPendingDeepLink();
  clearMaterialUvOverride("Brick");
  updateLightingState({ uvScale: 1, uvRotationDeg: 0 });
});

describe("Wave 9 — Tracks 2 to 5", () => {
  it("Track 2: BCF 3.0 parse, server pull, and camera focus derivation", async () => {
    const raw = exportBimClashesToBcf3(
      [
        {
          id: "c1",
          elementA: "w1",
          elementB: "m1",
          categoryA: "wall",
          categoryB: "genericModel",
          at: { x: 1000, y: 2000, z: 2400 },
          volumeMm3: 45000,
          summary: "Wall / Duct clash",
        },
      ],
      [],
      "Wave9 Demo",
    );
    const parsed = parseBimClashes(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.topics).toHaveLength(1);

    const cam = cameraTargetFromBcf3Viewpoint(parsed.topics[0]!.viewpoints[0]!, 3000);
    expect(cam.fov).toBe(60);
    expect(Math.hypot(cam.target.x - cam.eye.x, cam.target.y - cam.eye.y, cam.target.z - cam.eye.z)).toBeCloseTo(3000, 1);

    const fetched = await fetchBcf3TopicsFromServer(
      "https://server.local",
      "tok",
      "proj-1",
      async () => new Response(raw, { status: 200 }),
    );
    expect(fetched.ok).toBe(true);
    if (fetched.ok) expect(fetched.topics).toHaveLength(1);
  });

  it("Track 2: COBie 7-sheet ZIP bundle and readiness audit", () => {
    const { model, l1 } = makeBimFixture();
    model.addType({
      id: "wt1",
      category: "wall",
      name: "Exterior Wall",
      parameters: [],
      values: { thickness: 200, height: 3000 },
    });
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt1",
      level: l1.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      host: { kind: "level", id: l1.id },
      parameters: { height: 3000 },
    });

    const findings = auditCobieReadiness(model);
    expect(findings.some((f) => f.code === "missing_type_spec")).toBe(true);

    const res = exportCobieZipBundle(model);
    expect(res.warnings).toBe(findings.length);
    expect(res.zip[0]).toBe(0x50); // 'P'
    expect(res.zip[1]).toBe(0x4b); // 'K'
    const text = new TextDecoder().decode(res.zip);
    for (const sheetName of COBIE_SHEET_NAMES) {
      expect(text).toContain(`${sheetName}.csv`);
    }
    expect(text).toContain("audit.json");
  });

  it("Track 2: IFC4 MEP distribution ports, connections, and slope round-trip", async () => {
    const { model, l1 } = makeBimFixture();
    createBimMepRun(model, {
      start: { x: 0, y: 0 },
      end: { x: 2000, y: 0 },
      levelId: l1.id,
      system: "supply_air",
      shape: "round",
      diameterMm: 250,
      elevationMm: 2600,
      slopePct: 2,
    });
    createBimMepRun(model, {
      start: { x: 2000, y: 0 },
      end: { x: 4000, y: 0 },
      levelId: l1.id,
      system: "supply_air",
      shape: "round",
      diameterMm: 250,
      elevationMm: 2640,
      slopePct: 0,
    });

    const exported = exportModelToIfc4(model);
    expect(exported.step).toContain("IFCDISTRIBUTIONPORT");
    expect(exported.step).toContain("IFCRELCONNECTSPORTTOELEMENT");
    expect(exported.step).toContain("IFCRELCONNECTSPORTS");
    expect(exported.step).toContain("'SectionProfile'");
    expect(exported.step).toContain("'CIRCLE'");
    expect(exported.step).toContain("'SlopePct'");

    const targetModel = new ElementModel(new IdMinter("imp"));
    const imported = await importIfcToBim(targetModel, exported.step);
    expect(imported.refusal).toBeUndefined();
    const runs = targetModel.elements().filter(isBimMepRun);
    expect(runs.length).toBe(2);
    expect(runs.some((r) => r.parameters[MEP_SHAPE_PARAMETER] === "round")).toBe(true);
    expect(runs.some((r) => Number(r.parameters[MEP_SLOPE_PARAMETER]) === 2)).toBe(true);
  });

  it("Track 3: expanded 3D BIM handles for wall ends, column, beam, and floor", () => {
    const { model, l1 } = makeBimFixture();
    const l2 = { id: model.mint(), name: "Level 2", elevation: 3200, story: true, generatesPlan: true };
    model.addLevel(l2);
    model.addType({ id: "wt", category: "wall", name: "Wall", parameters: [], values: { thickness: 200, height: 3000 } });
    model.addType({ id: "ct", category: "column", name: "Col", parameters: [], values: { width: 300, depth: 300, height: 3000 } });
    model.addType({ id: "bt", category: "beam", name: "Beam", parameters: [], values: { width: 200, depth: 400, elevation: 2900 } });
    model.addType({ id: "ft", category: "floor", name: "Slab", parameters: [], values: { thickness: 200 } });

    model.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt",
      level: l1.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      host: { kind: "level", id: l1.id },
      parameters: { height: 3000 },
    });
    model.addElement({
      id: "c1",
      category: "column",
      typeId: "ct",
      level: l1.id,
      location: { kind: "line", start: { x: 1000, y: 1000 }, end: { x: 1000, y: 1000 } },
      host: { kind: "level", id: l1.id },
      parameters: { height: 3000 },
    });
    model.addElement({
      id: "b1",
      category: "beam",
      typeId: "bt",
      level: l1.id,
      location: { kind: "line", start: { x: 0, y: 2000 }, end: { x: 4000, y: 2000 } },
      host: { kind: "level", id: l1.id },
      parameters: { elevation: 2900 },
    });
    model.addElement({
      id: "f1",
      category: "floor",
      typeId: "ft",
      level: l1.id,
      location: {
        kind: "boundary",
        points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }],
      },
      host: { kind: "level", id: l1.id },
      parameters: { heightOffset: 0 },
    });

    const handles = collectBim3dHandles(model, new Set(["w1", "c1", "b1", "f1"]));
    expect(handles.some((h) => h.kind === "wallEnd")).toBe(true);
    expect(handles.some((h) => h.kind === "columnHeight")).toBe(true);
    expect(handles.some((h) => h.kind === "beamEnd")).toBe(true);
    expect(handles.some((h) => h.kind === "slabElevation")).toBe(true);

    const colHandle = handles.find((h) => h.kind === "columnHeight")!;
    const drag = applyBim3dHandleDrag(model, colHandle, { x: 1000, y: 1000, z: 3180 });
    expect(drag.ok).toBe(true);
    if (drag.ok) {
      expect(drag.valueMm).toBe(3200);
      expect(drag.snappedLevel).toBe("Level 2");
    }

    const wallEnd = handles.find((h) => h.kind === "wallEnd" && h.end === "end")!;
    const wDrag = applyBim3dHandleDrag(model, wallEnd, { x: 4510, y: 0, z: 3000 });
    expect(wDrag.ok).toBe(true);
    if (wDrag.ok) expect(wDrag.valueMm).toBe(4500);
  });

  it("Track 3: Live Sheet Tab syncs titleblock edits and new paper-space notes to host", () => {
    const { model, l1 } = makeBimFixture();
    const hostDrawing = new Drawing("host", "Host");
    hostDrawing.setLayers(defaultLayers());
    const hostSession = new CommandSession(hostDrawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing: hostDrawing, session: hostSession });
    setBimState(hostDrawing, model);

    const v1 = makeView(model.mint(), "L1 Plan", "plan", l1.id);
    model.addView(v1);
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const sheet = makeSheet(model.mint(), "A101", "First Floor");
    sheet.titleblockId = tb.id;
    sheet.viewports.push({ id: model.mint(), viewId: v1.id, at: { x: 420, y: 300 }, widthMm: 500, heightMm: 350, showTitle: true });
    model.addSheet(sheet);

    const tab = openSheetInWorkspaceTab(hostDrawing, sheet.id);
    expect(tab).not.toBeNull();
    if (!tab) return;

    const layout = tab.layout(`sheet:${sheet.id}`)!;
    layout.space.put(makeText(`${sheet.id}:tb.sheetNumber`, { x: 10, y: 10 }, "A102", 4, "0"));
    layout.space.put(makeText("note-1", { x: 80, y: 60 }, "Verify flashing", 3, "0"));
    layout.space.put(makeLine("line-1", { x: 10, y: 20 }, { x: 40, y: 20 }, "0"));

    const res = syncSheetTabAnnotationsToHost(tab.id);
    expect(res.updatedTitleblock).toBe(true);
    expect(res.syncedNotes).toBe(2);
    expect(model.sheet(sheet.id)?.number).toBe("A102");
  });

  it("Track 4: CAM G2/G3 helical arc backplot, cycle time, and issue detection", () => {
    const gcode = [
      "G0 X10 Y10 Z5",
      "G1 Z-2 F600",
      "G3 X30 Y10 I10 J0 Z-4 F1200",
      "G2 X50 Y10 R10",
    ].join("\n");
    const segs = parseGcodeSegments(gcode);
    expect(segs.some((s) => s.arc === "ccw")).toBe(true);
    expect(segs.some((s) => s.arc === "cw")).toBe(true);

    const report = verifyGcodeAgainstStock(
      gcode,
      { widthMm: 100, heightMm: 100, thicknessMm: 18 },
      6,
    );
    expect(report.passed).toBe(true);
    expect(report.arcCount).toBe(2);
    expect(report.estimatedSec).toBeGreaterThan(0);
    expect(report.segments.length).toBeGreaterThan(8);

    const oob = verifyGcodeAgainstStock(
      "G1 X10 Y90 Z-2 F800\nG2 X110 Y90 I50 J0",
      { widthMm: 100, heightMm: 100, thicknessMm: 18 },
      4,
    );
    expect(oob.passed).toBe(false);
    expect(oob.issues.some((i) => i.kind === "out_of_bounds")).toBe(true);
  });

  it("Track 4: Per-material UV scale/rotation overrides isolate from global defaults", () => {
    updateLightingState({ uvScale: 1.5, uvRotationDeg: 10 });
    setMaterialUvOverride("Brick", 4, 90);
    expect(resolveUvTransform(getLightingState(), "Brick")).toEqual({ uvScale: 4, uvRotationDeg: 90 });
    expect(resolveUvTransform(getLightingState(), "Wood")).toEqual({ uvScale: 1.5, uvRotationDeg: 10 });
    clearMaterialUvOverride("Brick");
    expect(resolveUvTransform(getLightingState(), "Brick")).toEqual({ uvScale: 1.5, uvRotationDeg: 10 });
  });

  it("Track 5: Inbound deep-link router buffers and resolves Draft Space, Planroom, and Sequence links", () => {
    const ds = {
      kind: "draft_space" as const,
      id: "ds-1",
      code: "JOIN-99",
      label: "Canal BIM",
      serverUrl: "https://server.local",
    };
    expect(resolveDeepLinkSettingsPatch(ds)).toEqual({ collabServerUrl: "https://server.local" });
    expect(resolveDeepLinkCollabFill(ds).draftSpaceJoinCode).toBe("JOIN-99");
    queueDeepLink(ds);
    expect(consumePendingDeepLink()?.id).toBe("ds-1");
    expect(consumePendingDeepLink()).toBeNull();

    const pr = { kind: "planroom" as const, id: "pr-1", code: "PR-42" };
    expect(resolveDeepLinkSettingsPatch(pr)).toEqual({ linkedPlanroomCode: "PR-42" });

    const sq = { kind: "sequence_room" as const, id: "sq-7" };
    expect(resolveDeepLinkSettingsPatch(sq)).toEqual({ linkedSequenceRoomId: "sq-7" });
  });
});

function parseBimClashes(raw: string) {
  return parseBcf3Topics(raw);
}
