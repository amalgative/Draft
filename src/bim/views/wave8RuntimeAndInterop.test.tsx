// @vitest-environment jsdom
/**
 * Verification suite for Wave 8 (3A–3D):
 * - 3B: Direct paper-space viewport sync back to host `.ambd` sheet
 * - 3D: IFC4 MEP segment export (`IFCDUCTSEGMENT`, `IFCPIPESEGMENT`, `IFCCABLECARRIERSEGMENT`) + `Pset_AmalgativeMep` + `.amfam` type variant export + round-trip `importIfcToBim`
 */

import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import type { ViewportEntity } from "../../engine/scene/entity";
import {
  addDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { CommandSession } from "../../commands/session";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { setBimState } from "../state/bimDocumentStore";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "./sheet";
import { makeView } from "./view";
import {
  openSheetInWorkspaceTab,
  resetSheetTabs,
  syncSheetTabViewportToHost,
} from "../state/sheetTabSession";
import { createBimMepRun, isBimMepRun, MEP_SYSTEM_PARAMETER } from "../element/mepBim";
import { importStarterFamilyIntoModel } from "../element/starterFamilyLibrary";
import { placeFamilyComponent } from "../element/family";
import { exportModelToIfc4 } from "../io/ifcExport";
import { importIfcToBim } from "../io/ifcToBim";

function makeFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`w8-${++n}`, named ?? `Drawing${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
  const minter = new IdMinter("w8");
  const model = new ElementModel(minter);
  Object.assign(model.project, {
    name: "Wave 8 Tower",
    number: "2801",
    clientName: "Acme",
    issueDate: "2026-12-23",
    drawnBy: "LR",
    checkedBy: "LR",
  });
  const l1 = minter.next();
  model.addLevel({ id: l1, name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  const drawing = new Drawing("host-w8", "Wave 8 Host");
  drawing.setLayers(defaultLayers());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing, session });
  setBimState(drawing, model);
  return { minter, model, l1, drawing };
}

afterEach(() => {
  resetSheetTabs();
  resetDocuments();
});

describe("Wave 8 — live sheet tab viewport sync (3B)", () => {
  it("syncs paper-space viewport moves and resizes from the live sheet tab back to the host sheet", () => {
    const { minter, model, l1, drawing } = makeFixture();
    const plan = makeView(minter.next(), "Plan L1", "plan", l1);
    model.addView(plan);
    const tb: Titleblock = { id: minter.next(), name: "A1", size: "A1", fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const sh = makeSheet(minter.next(), "A-101", "Plans");
    sh.titleblockId = tb.id;
    const vpId = minter.next();
    sh.viewports.push({
      id: vpId,
      viewId: plan.id,
      at: { x: 400, y: 310 },
      widthMm: 500,
      heightMm: 350,
      showTitle: true,
    });
    model.addSheet(sh);

    const tab = openSheetInWorkspaceTab(drawing, sh.id)!;
    const layout = tab.layout(`sheet:${sh.id}`)!;
    const vpEnt = [...layout.space.all()].find((e): e is ViewportEntity => e.type === "viewport")!;
    expect(vpEnt).toBeTruthy();

    layout.space.put({
      ...vpEnt,
      center: { x: 465, y: 345 },
      width: 540,
      height: 380,
    });

    expect(syncSheetTabViewportToHost(tab.id, vpEnt.id)).toBe(true);
    const updated = model.sheet(sh.id)!.viewports[0]!;
    expect(updated.at.x).toBe(465);
    expect(updated.at.y).toBe(345);
    expect(updated.widthMm).toBe(540);
    expect(updated.heightMm).toBe(380);
  });
});

describe("Wave 8 — IFC4 MEP & .amfam type-variant interop (3D)", () => {
  it("exports IFC4 MEP segments and family variant metadata and round-trips MEP runs via importIfcToBim", async () => {
    const { model, l1 } = makeFixture();
    createBimMepRun(model, {
      start: { x: 0, y: 1000 },
      end: { x: 4000, y: 1000 },
      levelId: l1,
      system: "supply_air",
      shape: "rect",
      widthMm: 400,
      heightMm: 250,
      elevationMm: 2400,
    });
    createBimMepRun(model, {
      start: { x: 0, y: 2000 },
      end: { x: 3000, y: 2000 },
      levelId: l1,
      system: "cold_water",
      shape: "round",
      diameterMm: 100,
      elevationMm: 2200,
    });
    createBimMepRun(model, {
      start: { x: 0, y: 3000 },
      end: { x: 2500, y: 3000 },
      levelId: l1,
      system: "conduit",
      shape: "round",
      diameterMm: 50,
      elevationMm: 2100,
    });

    const fam = importStarterFamilyIntoModel(model, "starter-conference-table")!;
    placeFamilyComponent(model, fam.id, { x: 2000, y: 4000 }, {
      familyTypeId: fam.types![1]!.id,
    });

    const exported = exportModelToIfc4(model);
    expect(exported.step).toContain("IFCDUCTSEGMENT(");
    expect(exported.step).toContain("IFCPIPESEGMENT(");
    expect(exported.step).toContain("IFCCABLECARRIERSEGMENT(");
    expect(exported.step).toContain("Pset_AmalgativeMep");
    expect(exported.step).toContain("'FamilyTypeId'");
    expect(exported.step).toContain("'FamilyTypeName'");

    const targetModel = new ElementModel(new IdMinter("imp"));
    const reimp = await importIfcToBim(targetModel, exported.step);
    expect(reimp.refusal).toBeUndefined();
    const mepEls = targetModel.elements().filter(isBimMepRun);
    expect(mepEls.length).toBeGreaterThanOrEqual(3);
    expect(mepEls.some((e) => e.parameters[MEP_SYSTEM_PARAMETER] === "supply_air")).toBe(true);
    expect(mepEls.some((e) => e.parameters[MEP_SYSTEM_PARAMETER] === "cold_water")).toBe(true);
    expect(mepEls.some((e) => e.parameters[MEP_SYSTEM_PARAMETER] === "conduit")).toBe(true);
  });
});
