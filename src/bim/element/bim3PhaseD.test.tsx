// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { setBimState } from "../state/bimDocumentStore";
import { fromDocument, toDocument } from "../io/ambd";
import {
  exportBimClashesToBcf3,
  parseBcf3Topics,
  publishBcf3TopicsToServer,
} from "../io/bcf3";
import { buildCobieWorkbook, exportCobieSingleCsv } from "../io/cobieExport";
import { exportModelToIfc4 } from "../io/ifcExport";
import { importIfcToBim } from "../io/ifcToBim";
import { BimIssuesPanel } from "../ui/BimIssuesPanel";
import { BimSchedulesPanel } from "../ui/BimSchedulesPanel";
import { BimViewsPanel } from "../ui/BimViewsPanel";
import {
  buildAreaPlanSchedule,
  buildProgramVariance,
  computeRoomAreasByPolicy,
  exportAreaPlanCsv,
} from "../views/areaPlan";
import { makeView } from "../views/view";
import {
  mapConversionAxes,
  projectToSurvey,
  surveyToProject,
  trueNorthDegFromAxes,
  type SharedCoordinates,
} from "./coordinates";
import {
  detectFederatedClashes,
  emitFederatedLinkEntities,
  loadFederatedModel,
  type FederatedLink,
} from "./federation";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import { syncEmitted } from "./sync";

const P = (x: number, y: number) => ({ x, y });

function mount(node: React.ReactElement): { el: HTMLElement; unmount: () => void } {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return {
    el,
    unmount: () => {
      act(() => root.unmount());
      el.remove();
    },
  };
}

function click(el: Element | null): void {
  expect(el).not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("BIM 3.0 Phase D — Federation, Coordinates, Area Plans, COBie 2.4 & BCF 3.0", () => {
  it("transforms shared coordinates and round-trips IFCPROJECTEDCRS/IFCMAPCONVERSION via IFC4", async () => {
    const coords: SharedCoordinates = {
      projectBasePoint: { x: 1000, y: 2000, z: 0 },
      surveyPoint: { easting: 530000, northing: 180000, elevation: 12500 },
      trueNorthDeg: 25,
      crsName: "EPSG:27700",
      geodeticDatum: "OSGB36",
      verticalDatum: "ODN",
      mapScale: 1,
    };

    const axes = mapConversionAxes(coords.trueNorthDeg);
    expect(trueNorthDegFromAxes(axes.xAxisAbscissa, axes.xAxisOrdinate)).toBeCloseTo(25, 4);

    const local = { x: 4500, y: 3200, z: 3000 };
    const world = projectToSurvey(local, coords);
    const back = surveyToProject(world, coords);
    expect(back.x).toBeCloseTo(local.x, 4);
    expect(back.y).toBeCloseTo(local.y, 4);
    expect(back.z).toBeCloseTo(local.z, 4);

    // Export & import a georeferenced 2-storey IFC4 benchmark building.
    const model = new ElementModel(new IdMinter("geo"));
    model.project.name = "GeorefTower";
    model.project.sharedCoordinates = coords;
    const l1 = model.mint();
    const l2 = model.mint();
    model.addLevel({ id: l1, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    model.addLevel({ id: l2, name: "Level 2", elevation: 3200, story: true, generatesPlan: true });
    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "Ext200", parameters: [], values: { thickness: 200 } });
    const w1 = model.mint();
    model.addElement({
      id: w1,
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 0), end: P(6000, 0) },
      parameters: { height: 3200 },
    });
    const dt = model.mint();
    model.addType({ id: dt, category: "door", name: "D900", parameters: [], values: { width: 900, height: 2100 } });
    model.addElement({
      id: model.mint(),
      category: "door",
      typeId: dt,
      host: { kind: "element", id: w1 },
      level: l1,
      parameters: { distance: 2500, sillHeight: 0 },
    });
    const ft = model.mint();
    model.addType({ id: ft, category: "floor", name: "Slab200", parameters: [], values: {} });
    model.addElement({
      id: model.mint(),
      category: "floor",
      typeId: ft,
      host: { kind: "level", id: l2 },
      level: l2,
      location: { kind: "boundary", points: [P(0, 0), P(6000, 0), P(6000, 4000), P(0, 4000)] },
      parameters: {},
    });

    const ifc = exportModelToIfc4(model);
    expect(ifc.step).toContain("IFCPROJECTEDCRS");
    expect(ifc.step).toContain("EPSG:27700");
    expect(ifc.step).toContain("IFCMAPCONVERSION");

    const imported = new ElementModel(new IdMinter("imp"));
    const res = await importIfcToBim(imported, ifc.step);
    expect(res.refusal).toBeUndefined();
    expect(res.importedElements).toBeGreaterThanOrEqual(2);
    expect(imported.project.sharedCoordinates?.crsName).toBe("EPSG:27700");
    expect(imported.project.sharedCoordinates?.surveyPoint.easting).toBeCloseTo(530000, 1);
    expect(imported.project.sharedCoordinates?.trueNorthDeg).toBeCloseTo(25, 2);
  });

  it("loads federated .ambd/.ifc links, emits halftoned geometry, and detects cross-model clashes", async () => {
    const host = new ElementModel(new IdMinter("ht"));
    const l1 = host.mint();
    host.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const wt = host.mint();
    host.addType({ id: wt, category: "wall", name: "W200", parameters: [], values: { thickness: 200 } });
    host.addElement({
      id: host.mint(),
      category: "wall",
      typeId: wt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(0, 0), end: P(5000, 0) },
      parameters: { height: 3000 },
    });

    const linked = new ElementModel(new IdMinter("st"));
    const sl1 = linked.mint();
    linked.addLevel({ id: sl1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const swt = linked.mint();
    linked.addType({ id: swt, category: "wall", name: "StructWall", parameters: [], values: { thickness: 250 } });
    linked.addElement({
      id: linked.mint(),
      category: "wall",
      typeId: swt,
      host: { kind: "level", id: sl1 },
      level: sl1,
      // Crosses right through the host wall at (2500, 0)
      location: { kind: "line", start: P(2500, -1500), end: P(2500, 1500) },
      parameters: { height: 3000 },
    });

    const link: FederatedLink = {
      id: "lnk-struct",
      name: "Struct.ambd",
      format: "ambd",
      sourcePath: "Struct.ambd",
      discipline: "structural",
      visible: true,
      halftone: true,
      loaded: true,
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      rotationDeg: 0,
    };

    const ambdJson = JSON.stringify(toDocument(linked, "Struct"));
    const loaded = await loadFederatedModel(link, ambdJson);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const ents = emitFederatedLinkEntities(link, loaded.model);
    expect(ents.length).toBeGreaterThan(0);
    expect(ents.every((e) => e.generatedBy === "grid:link:lnk-struct")).toBe(true);
    expect(ents.every((e) => e.color === "#7a8494")).toBe(true);

    const clashes = detectFederatedClashes(host, [{ link, model: loaded.model }]);
    expect(clashes.length).toBeGreaterThanOrEqual(1);
    expect(clashes[0]!.elementB).toContain("Struct.ambd:");

    // .ambd round-trip persists federatedLinks and areaProgramTargets.
    host.addFederatedLink(link);
    host.addAreaProgramTarget({
      id: "ap-1",
      department: "Office",
      policy: "rentable",
      targetAreaM2: 20,
    });
    const reopened = fromDocument(toDocument(host, "HostFed")).model;
    expect(reopened.federatedLinks()).toHaveLength(1);
    expect(reopened.areaProgramTargets()).toHaveLength(1);
  });

  it("computes Gross/Rentable/Net area plans, program variance, COBie 2.4 workbook, and BCF 3.0 sync", async () => {
    const model = new ElementModel(new IdMinter("ap"));
    model.project.name = "CivicCenter";
    model.project.sharedCoordinates = {
      projectBasePoint: { x: 0, y: 0, z: 0 },
      surveyPoint: { easting: 1000, northing: 2000, elevation: 0 },
      trueNorthDeg: 0,
      crsName: "EPSG:3857",
    };
    const l1 = model.mint();
    model.addLevel({ id: l1, name: "L1", elevation: 0, story: true, generatesPlan: true });
    const plan = makeView(model.mint(), "L1 Plan", "plan", l1);
    model.addView(plan);
    model.setActiveView(plan.id);

    const wt = model.mint();
    model.addType({ id: wt, category: "wall", name: "W200", parameters: [], values: { thickness: 200 } });
    for (const [a, b] of [
      [P(0, 0), P(5000, 0)],
      [P(5000, 0), P(5000, 4000)],
      [P(5000, 4000), P(0, 4000)],
      [P(0, 4000), P(0, 0)],
    ] as const) {
      model.addElement({
        id: model.mint(),
        category: "wall",
        typeId: wt,
        host: { kind: "level", id: l1 },
        level: l1,
        location: { kind: "line", start: a, end: b },
        parameters: { height: 3000 },
      });
    }
    const rt = model.mint();
    model.addType({ id: rt, category: "room", name: "Room", parameters: [], values: {} });
    const roomId = model.mint();
    model.addElement({
      id: roomId,
      category: "room",
      typeId: rt,
      host: { kind: "level", id: l1 },
      level: l1,
      location: { kind: "line", start: P(2500, 2000), end: P(2500, 2000) },
      parameters: { number: "101", name: "Studio", department: "Design" },
    });
    model.addProjectParameter({
      id: "pp- acoustic",
      name: "FinishGrade",
      kind: "text",
      binding: "instance",
      categories: ["wall"],
      defaultValue: "Class A",
    });

    // Gross > Rentable > Net
    const areas = computeRoomAreasByPolicy(model, model.element(roomId)!);
    expect(areas).not.toBeNull();
    expect(areas!.rentableM2).toBeCloseTo(20.0, 2);
    expect(areas!.netM2).toBeLessThan(areas!.rentableM2);
    expect(areas!.grossM2).toBeGreaterThan(areas!.rentableM2);

    const rows = buildAreaPlanSchedule(model);
    expect(rows).toHaveLength(1);
    const variance = buildProgramVariance(rows, [
      { id: "t1", department: "Design", policy: "rentable", targetAreaM2: 25 },
    ]);
    expect(variance[0]!.varianceM2).toBeCloseTo(-5, 1);
    expect(exportAreaPlanCsv(rows, variance)).toContain("Studio");

    // COBie 2.4 workbook & CSV bundle
    const wb = buildCobieWorkbook(model);
    expect(wb.summary.floors).toBe(1);
    expect(wb.summary.spaces).toBe(1);
    expect(wb.summary.components).toBe(4);
    expect(wb.summary.attributes).toBe(4);
    const cobieCsv = exportCobieSingleCsv(model);
    expect(cobieCsv).toContain("[Facility]");
    expect(cobieCsv).toContain("[Space]");
    expect(cobieCsv).toContain("EPSG:3857");

    // BCF 3.0 export, parse, and Server sync
    const bcfJson = exportBimClashesToBcf3(
      [
        {
          id: "c1",
          elementA: "w1",
          elementB: "Struct:w2",
          categoryA: "wall",
          categoryB: "wall",
          volumeMm3: 50000,
          at: { x: 2500, y: 0, z: 1500 },
          summary: "Wall clash",
        },
      ],
      [],
      "CivicCenter",
    );
    const parsedBcf = parseBcf3Topics(bcfJson);
    expect(parsedBcf.ok).toBe(true);
    if (!parsedBcf.ok) return;
    expect(parsedBcf.topics).toHaveLength(1);
    expect(parsedBcf.topics[0]!.viewpoints[0]!.perspective_camera.field_of_view).toBe(60);

    const mockFetch = vi.fn(async () => ({ ok: true, status: 200 } as Response));
    const syncRes = await publishBcf3TopicsToServer(
      "https://server.example.com",
      "tok-123",
      "proj-1",
      parsedBcf.topics,
      mockFetch as unknown as typeof fetch,
    );
    expect(syncRes).toEqual({ ok: true, synced: 1 });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Phase D UI panels
    const drawing = new Drawing("d-pd", "PhaseD");
    setBimState(drawing, model);
    syncEmitted(drawing, model, "Init");

    const vEl = mount(<BimViewsPanel drawing={drawing} />);
    expect(vEl.el.querySelector('[data-testid="bim-coords-section"]')).not.toBeNull();
    expect(vEl.el.querySelector('[data-testid="bim-federation-section"]')).not.toBeNull();
    click(vEl.el.querySelector('[data-testid="bim-federation-add"]'));
    expect(model.federatedLinks()).toHaveLength(1);
    vEl.unmount();

    const iEl = mount(<BimIssuesPanel drawing={drawing} />);
    expect(iEl.el.querySelector('[data-testid="bim-issues-bcf3-export"]')).not.toBeNull();
    click(iEl.el.querySelector('[data-testid="bim-issues-bcf3-export"]'));
    iEl.unmount();

    const sEl = mount(<BimSchedulesPanel drawing={drawing} />);
    expect(sEl.el.querySelector('[data-testid="bim-schedule-cobie-export"]')).not.toBeNull();
    click(sEl.el.querySelector('[data-testid="bim-schedule-cobie-export"]'));
    sEl.unmount();
  });
});
