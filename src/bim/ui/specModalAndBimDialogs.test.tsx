// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { dispatchUiCommand } from "../../ui/dialogFirst";
import { addDocument, resetDocuments } from "../../state/documents";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { ensureBimState } from "../state/bimDocumentStore";
import { getBimToolOptions, updateBimToolOptions } from "../state/placementOptions";
import { syncEmitted } from "../element/sync";
import { makeSheet } from "../views/sheet";
import { getBimCanvasHooks } from "../../state/bimCanvasHooks";
import { AddSpecSectionsModal } from "./AddSpecSectionsModal";
import { BimLevelsModal } from "./BimLevelsModal";
import { BimCreateViewModal } from "./BimCreateViewModal";
import { BimPhasingModal } from "./BimPhasingModal";
import { BimSheetCreateModal } from "./BimQuickDialogs";
import { BimViewsPanel } from "./BimViewsPanel";
import { BimElementInspector } from "./BimElementInspector";
import { BimToolOptionsBar } from "./BimToolOptionsBar";

function mountEl(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(node);
  });
  return {
    host,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function click(el: Element | null) {
  expect(el).not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("Phase 1-5: AddSpecSectionsModal & BIM dialog-first routing", () => {
  it("multi-selects CSI catalog presets and creates custom sections in AddSpecSectionsModal", () => {
    const drawing = new Drawing("spec-modal-doc", "SpecModal");
    drawing.setMaterial(makePresetMaterial("Concrete", "mat-conc"));
    const added: string[] = [];

    const view = mountEl(
      <AddSpecSectionsModal
        open
        drawing={drawing}
        existingCodes={new Set()}
        onClose={() => {}}
        onAddItems={(items) => items.forEach((it) => added.push(it.code))}
      />,
    );

    const r1 = document.body.querySelector('[data-testid="spec-modal-row-03-30-00"] input');
    const r2 = document.body.querySelector('[data-testid="spec-modal-row-01-33-00"] input');
    click(r1);
    click(r2);
    click(document.body.querySelector('[data-testid="spec-modal-add-selected"]'));
    expect(added).toEqual(["03 30 00", "01 33 00"]);

    // Switch to Model Gaps tab and verify unassigned material suggestion
    click(document.body.querySelector('[data-testid="spec-modal-tab-gaps"]'));
    expect(document.body.querySelector('[data-testid="spec-modal-gap-link-mat-conc"]')).not.toBeNull();

    view.cleanup();
  });

  it("routes BIM UI commands to dialog bus events and studios", () => {
    resetDocuments();
    const drawing = new Drawing("bim-router-doc", "BimRouter");
    const session = { dispose: () => {} } as unknown as CommandSession;
    addDocument({ drawing, session });

    const seen: string[] = [];
    const offs = [
      bus.on("dialog:bimLevels", () => seen.push("levels")),
      bus.on("dialog:bimCreateView", (p) => seen.push(`view:${p?.kind}`)),
      bus.on("dialog:bimPhasing", () => seen.push("phasing")),
      bus.on("dialog:bimExport", (p) => seen.push(`export:${p?.tab}`)),
      bus.on("dialog:bimTagAll", () => seen.push("tagAll")),
      bus.on("dialog:bimSpecAssign", () => seen.push("specAssign")),
      bus.on("dialog:bimSheetCreate", () => seen.push("sheetCreate")),
      bus.on("dialog:bimAssembly", (p) => seen.push(`assembly:${p?.category}`)),
      bus.on("pane:mode", (p) => seen.push(`mode:${p.mode}`)),
    ];

    dispatchUiCommand("bim.level", session);
    dispatchUiCommand("bim.view", session);
    dispatchUiCommand("bim.section", session);
    dispatchUiCommand("bim.wallType", session);
    dispatchUiCommand("bim.phase", session);
    dispatchUiCommand("bim.publish", session);
    dispatchUiCommand("bim.ifcOut", session);
    dispatchUiCommand("bim.tagAll", session);
    dispatchUiCommand("bim.specAssign", session);
    dispatchUiCommand("bim.sheet", session);
    dispatchUiCommand("bim.specInit", session);
    dispatchUiCommand("bim.takeoff", session);
    dispatchUiCommand("bim.clash", session);

    for (const off of offs) off();
    resetDocuments();

    expect(seen).toEqual([
      "levels",
      "view:plan",
      "view:section",
      "assembly:wall",
      "phasing",
      "export:publish",
      "export:ifc",
      "tagAll",
      "specAssign",
      "sheetCreate",
      "mode:specs",
      "mode:schedules",
      "mode:coordination",
    ]);
  });

  it("creates levels, views, phases, and sheets through the new BIM modals", () => {
    const drawing = new Drawing("bim-dialogs-doc", "BimDialogs");
    const st = ensureBimState(drawing);
    const initialLevels = st.model.levels().length;
    const initialViews = st.model.views().length;
    const initialPhases = st.model.phases().length;
    const initialSheets = st.model.sheets().length;

    const lv = mountEl(<BimLevelsModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-levels-add-btn"]'));
    expect(st.model.levels().length).toBe(initialLevels + 1);
    lv.cleanup();

    const cv = mountEl(<BimCreateViewModal open drawing={drawing} initialKind="section" onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-create-view-confirm"]'));
    expect(st.model.views().length).toBeGreaterThan(initialViews);
    cv.cleanup();

    const ph = mountEl(<BimPhasingModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-phasing-add-btn"]'));
    expect(st.model.phases().length).toBe(initialPhases + 1);
    ph.cleanup();

    const sh = mountEl(<BimSheetCreateModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-sheet-create-confirm"]'));
    expect(st.model.sheets().length).toBe(initialSheets + 1);
    sh.cleanup();
  });

  it("exposes quick manager launchers in BimViewsPanel, BimElementInspector, and Modify switcher in BimToolOptionsBar", () => {
    const drawing = new Drawing("bim-ux-doc", "BimUx");
    ensureBimState(drawing);
    const seen: string[] = [];
    const offs = [
      bus.on("dialog:bimLevels", () => seen.push("levels")),
      bus.on("dialog:bimCreateView", () => seen.push("view")),
      bus.on("dialog:bimPhasing", () => seen.push("phasing")),
      bus.on("dialog:bimExport", () => seen.push("export")),
    ];

    const vp = mountEl(<BimViewsPanel drawing={drawing} />);
    click(vp.host.querySelector('[data-testid="bim-views-levels-btn"]'));
    click(vp.host.querySelector('[data-testid="bim-views-create-view-btn"]'));
    click(vp.host.querySelector('[data-testid="bim-views-phasing-btn"]'));
    click(vp.host.querySelector('[data-testid="bim-views-export-btn"]'));
    vp.cleanup();
    expect(seen).toEqual(["levels", "view", "phasing", "export"]);

    seen.length = 0;
    const insp = mountEl(<BimElementInspector drawing={drawing} />);
    click(insp.host.querySelector('[data-testid="bim-inspector-quick-levels"]'));
    click(insp.host.querySelector('[data-testid="bim-inspector-quick-view"]'));
    click(insp.host.querySelector('[data-testid="bim-inspector-quick-phasing"]'));
    click(insp.host.querySelector('[data-testid="bim-inspector-quick-export"]'));
    insp.cleanup();
    expect(seen).toEqual(["levels", "view", "phasing", "export"]);

    let cancelled = false;
    const fakeSession = {
      activeCommand: { id: "bim.trim" },
      cancel: () => {
        cancelled = true;
      },
    } as unknown as CommandSession;
    const bar = mountEl(<BimToolOptionsBar drawing={drawing} session={fakeSession} />);
    expect(bar.host.querySelector('[data-testid="bim-modify-switcher"]')).not.toBeNull();
    expect(bar.host.querySelector('[data-testid="bim-modify-switch-split"]')).not.toBeNull();
    click(bar.host.querySelector('[data-testid="bim-tool-options-cancel"]'));
    expect(cancelled).toBe(true);
    bar.cleanup();

    for (const off of offs) off();
  });

  it("supports inline tool options, BIM context menu actions, and sheet size/duplicate guards", async () => {
    const drawing = new Drawing("bim-inline-opts", "BimInlineOpts");
    const st = ensureBimState(drawing);
    updateBimToolOptions({ offsetDistanceMm: 1000, mirrorCopy: true, gridSequence: "auto", gridBubbleStart: true, gridBubbleEnd: true });

    // 1. Offset tool inline preset
    const offBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{ activeCommand: { id: "bim.offset" }, cancel: () => {} } as unknown as CommandSession}
      />,
    );
    click(offBar.host.querySelector('[data-testid="bim-tool-opt-offset-500"]'));
    expect(getBimToolOptions().offsetDistanceMm).toBe(500);
    offBar.cleanup();

    // 2. Mirror copy toggle
    const mirBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{ activeCommand: { id: "bim.mirror" }, cancel: () => {} } as unknown as CommandSession}
      />,
    );
    click(mirBar.host.querySelector('[data-testid="bim-tool-opt-mirror-copy"]'));
    expect(getBimToolOptions().mirrorCopy).toBe(false);
    mirBar.cleanup();

    // 3. Grid sequence & bubbles
    const grBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{ activeCommand: { id: "bim.grid" }, cancel: () => {} } as unknown as CommandSession}
      />,
    );
    const seqSel = grBar.host.querySelector('[data-testid="bim-tool-opt-grid-seq"]') as HTMLSelectElement;
    act(() => {
      seqSel.value = "letter";
      seqSel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    click(grBar.host.querySelector('[data-testid="bim-tool-opt-grid-bubble-end"]'));
    expect(getBimToolOptions().gridSequence).toBe("letter");
    expect(getBimToolOptions().gridBubbleEnd).toBe(false);
    grBar.cleanup();

    // 4. BIM right-click context menu actions (Create Similar, Assign Spec, Tag All)
    const { loadBimWorkspace } = await import("../loader");
    await loadBimWorkspace();
    const lvl = st.model.levels()[0]!;
    const wallTypeId = st.model.mint();
    st.model.addType({
      id: wallTypeId,
      category: "wall",
      name: "200 Partition",
      parameters: [],
      values: { thickness: 200 },
    });
    const wallId = st.model.mint();
    st.model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallTypeId,
      host: { kind: "level", id: lvl.id },
      level: lvl.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });
    syncEmitted(drawing, st.model, "AddWall");
    const ent = [...drawing.modelSpace().all()].find((e) => e.generatedBy === `element:${wallId}`);
    expect(ent).toBeDefined();
    const fakeSession = { activeCommand: null, run: async () => {} } as unknown as CommandSession;
    const actions = getBimCanvasHooks()?.getBimContextActions?.(drawing, new Set([ent!.id]), fakeSession) ?? [];
    const actionIds = actions.map((a) => a.id);
    expect(actionIds).toContain("bim.ctx.assignSpec");
    expect(actionIds).toContain("bim.ctx.tagAll");
    expect(actionIds).toContain("bim.ctx.editType");
    expect(actionIds).toContain("bim.ctx.selectSameType");
    expect(actionIds).toContain("bim.ctx.copyToLevels");

    // 5. BimSheetCreateModal size selector + Open Sheets Studio + duplicate guard
    st.model.addSheet(makeSheet(st.model.mint(), "A101", "Existing"));
    const modes: string[] = [];
    const offMode = bus.on("pane:mode", (p) => modes.push(p.mode));
    const sh = mountEl(<BimSheetCreateModal open drawing={drawing} onClose={() => {}} />);
    const sizeSel = document.body.querySelector('[data-testid="bim-sheet-create-size"]') as HTMLSelectElement;
    act(() => {
      sizeSel.value = "A3";
      sizeSel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const numInput = document.body.querySelector('[data-testid="bim-sheet-create-num"]') as HTMLInputElement;
    // Duplicate A101 should disable confirm
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(numInput, "A101");
      numInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((document.body.querySelector('[data-testid="bim-sheet-create-confirm"]') as HTMLButtonElement).disabled).toBe(true);
    // Change to unique A109
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(numInput, "A109");
      numInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click(document.body.querySelector('[data-testid="bim-sheet-create-confirm"]'));
    offMode();
    sh.cleanup();
    const created = st.model.sheets().find((s) => s.number === "A109");
    expect(created).toBeDefined();
    expect(st.model.titleblock(created!.titleblockId!)?.size).toBe("A3");
    expect(modes).toEqual(["sheets"]);
  });
});
