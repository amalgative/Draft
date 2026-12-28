// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { CommandSession } from "../../commands/session";
import { guardUnsavedClose } from "../../commands/file/closeGuard";
import {
  activeDocument,
  addDocument,
  resetDocuments,
  serveBeforeClose,
  serveDocuments,
  unitsOf,
  type DraftDocument,
} from "../../state/documents";
import { initNewBimDocument, initSampleBimDocument } from "../loader";
import { useSettingsStore } from "../../state/settingsStore";
import { newBimModel } from "../state/bimDocumentStore";
import { applyBimProjectSetup, DEFAULT_BIM_PROJECT_SETUP } from "../element/multiStorey";
import {
  closeSheetTab,
  openSheetInWorkspaceTab,
  resetSheetTabs,
} from "../state/sheetTabSession";
import {
  commitFamilyEdit,
  openFamilyInCanvasTab,
  resetFamilyEdits,
} from "../state/familyEditSession";
import { makeSheet, TITLEBLOCK_FIELDS } from "./sheet";
import { makeView } from "./view";
import { getBimState } from "../state/bimDocumentStore";

function serveFixture() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const d = new Drawing(`p10a-${++n}`, named ?? `Drawing${n}`);
    d.setLayers(defaultLayers());
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing: d, session };
  });
}

afterEach(() => {
  resetSheetTabs();
  resetFamilyEdits();
  resetDocuments();
});

describe("Phase 10A — Live QA regression fixes", () => {
  it("initNewBimDocument follows user unit-system preference instead of hardcoding millimeters", async () => {
    serveFixture();
    const prev = useSettingsStore.getState().drafting;
    try {
      useSettingsStore.setState({
        drafting: { ...prev, language: "en-US", defaultUnitSystem: "auto" },
      });
      const dImp = new Drawing("new-bim-imp", "New BIM Imp");
      dImp.setLayers(defaultLayers());
      await initNewBimDocument(dImp);
      expect(unitsOf(dImp).baseUnit).toBe("inches");
      expect(unitsOf(dImp).lengthType).toBe("architectural");

      useSettingsStore.setState({
        drafting: { ...prev, language: "en-US", defaultUnitSystem: "metric" },
      });
      const dMet = new Drawing("new-bim-met", "New BIM Met");
      dMet.setLayers(defaultLayers());
      await initNewBimDocument(dMet);
      expect(unitsOf(dMet).baseUnit).toBe("millimeters");
      expect(unitsOf(dMet).lengthType).toBe("decimal");
    } finally {
      useSettingsStore.setState({ drafting: prev });
    }
  });

  it("applyBimProjectSetup produces strictly unique level names on a fresh model", () => {
    const model = newBimModel();
    applyBimProjectSetup(model, { ...DEFAULT_BIM_PROJECT_SETUP, stories: 2, floorToFloorMm: 3200 });
    const names = model.levels().map((l) => l.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(["Level 1", "Level 2", "Roof"]);
    expect(model.levels().map((l) => l.elevation)).toEqual([0, 3200, 6400]);
  });

  it("closeSheetTab and discard commitFamilyEdit bypass unsaved-close veto and return to host", async () => {
    serveFixture();
    const offVeto = serveBeforeClose((id) => {
      const doc = activeDocument();
      if (!doc || doc.drawing.id !== id) return true;
      return guardUnsavedClose(doc.drawing, () => {});
    });
    try {
      const host = new Drawing("host-bim", "Host BIM");
      host.setLayers(defaultLayers());
      const hostSession = new CommandSession(host, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      addDocument({ drawing: host, session: hostSession });
      await initNewBimDocument(host);
      const state = getBimState(host)!;
      const lvl = state.model.levels()[0]!;
      const view = makeView(state.model.mint(), "L1 Plan", "plan", lvl.id);
      state.model.addView(view);
      const tb = { id: state.model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
      state.model.addTitleblock(tb);
      const sheet = makeSheet(state.model.mint(), "A101", "Plan");
      sheet.titleblockId = tb.id;
      sheet.viewports.push({ id: state.model.mint(), viewId: view.id, at: { x: 420, y: 300 }, widthMm: 500, heightMm: 350, showTitle: true });
      state.model.addSheet(sheet);

      const sheetTab = openSheetInWorkspaceTab(host, sheet.id)!;
      expect(sheetTab).not.toBeNull();
      expect(closeSheetTab(sheetTab.id)).toBe(true);
      expect(activeDocument()?.drawing.id).toBe(host.id);

      const famTab = openFamilyInCanvasTab(host)!;
      expect(famTab).not.toBeNull();
      const res = commitFamilyEdit(famTab.id, { discard: true });
      expect(res.ok).toBe(true);
      expect(activeDocument()?.drawing.id).toBe(host.id);
    } finally {
      offVeto();
    }
  });

  it("initSampleBimDocument populates Canal Library with batched legend insertion", async () => {
    serveFixture();
    const d = new Drawing("sample-bim", "Canal Library");
    d.setLayers(defaultLayers());
    let notifications = 0;
    d.subscribe(() => {
      notifications++;
    });
    await initSampleBimDocument(d);
    expect(notifications).toBeLessThan(15);
    expect(getBimState(d)?.model.elements().length).toBeGreaterThan(50);
  });
});
