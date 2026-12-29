// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import { bus } from "../../ipc/bus";
import { dispatchUiCommand } from "../../ui/dialogFirst";
import { addDocument, resetDocuments, setUnitsOf, unitsOf } from "../../state/documents";
import { formatBimLength } from "../../commands/file/newBimOptions";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { ensureBimState } from "../state/bimDocumentStore";
import { getBimToolOptions, updateBimToolOptions } from "../state/placementOptions";
import { syncEmitted } from "../element/sync";
import { makeSheet } from "../views/sheet";
import { makeView } from "../views/view";
import { PHASE_DEMOLISHED_PARAMETER } from "../element/phase";
import { getBimCanvasHooks } from "../../state/bimCanvasHooks";
import { SheetWorkspaceViewport } from "../../ui/viewports/SheetWorkspaceViewport";
import { AddSpecSectionsModal } from "./AddSpecSectionsModal";
import { BimLevelsModal } from "./BimLevelsModal";
import { BimCreateViewModal } from "./BimCreateViewModal";
import { BimPhasingModal } from "./BimPhasingModal";
import { BimSheetCreateModal, BimSpecAssignModal } from "./BimQuickDialogs";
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

function pickSelectOption(container: Element | null, optionLabel: string) {
  const trigger = container?.querySelector('button[role="combobox"]') as HTMLElement | null;
  expect(trigger).not.toBeNull();
  act(() => {
    trigger!.click();
  });
  const opts = [...document.body.querySelectorAll('[role="option"]')];
  const target = opts.find((o) => o.textContent?.trim() === optionLabel);
  expect(target).toBeDefined();
  act(() => {
    target!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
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
    setUnitsOf(drawing, { ...unitsOf(drawing), baseUnit: "millimeters", lengthType: "decimal" });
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

    // 3. Grid sequence & bubbles (via themed Select combobox) + Space shortcut
    const grBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{ activeCommand: { id: "bim.grid" }, cancel: () => {} } as unknown as CommandSession}
      />,
    );
    pickSelectOption(grBar.host.querySelector('[data-testid="bim-tool-opt-grid-seq"]'), "A, B, C");
    click(grBar.host.querySelector('[data-testid="bim-tool-opt-grid-bubble-end"]'));
    expect(getBimToolOptions(drawing.id).gridSequence).toBe("letter");
    expect(getBimToolOptions(drawing.id).gridBubbleEnd).toBe(false);
    // Space cycles bubbles when focus is on the canvas (not on a button/input)
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", bubbles: true }));
    });
    expect(getBimToolOptions(drawing.id).gridBubbleStart).toBe(false);
    expect(getBimToolOptions(drawing.id).gridBubbleEnd).toBe(true);
    grBar.cleanup();

    // 3b. Apply offset button submits current offset value to session
    let submitted = "";
    const offApplyBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{
          activeCommand: { id: "bim.offset" },
          cancel: () => {},
          submitText: (txt: string) => {
            submitted = txt;
          },
        } as unknown as CommandSession}
      />,
    );
    click(offApplyBar.host.querySelector('[data-testid="bim-tool-opt-offset-apply"]'));
    expect(submitted).toBe("500");
    offApplyBar.cleanup();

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

    // 5. BimSheetCreateModal size selector (themed Select) + Open Sheets Studio + duplicate guard
    st.model.addSheet(makeSheet(st.model.mint(), "A101", "Existing"));
    const modes: string[] = [];
    const offMode = bus.on("pane:mode", (p) => modes.push(p.mode));
    const sh = mountEl(<BimSheetCreateModal open drawing={drawing} onClose={() => {}} />);
    pickSelectOption(document.body.querySelector('[data-testid="bim-sheet-create-size"]'), "A3");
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

    // 6. BimCreateViewModal optional Place on Sheet
    const cvSheet = mountEl(<BimCreateViewModal open drawing={drawing} initialKind="plan" onClose={() => {}} />);
    pickSelectOption(document.body.querySelector('[data-testid="bim-create-view-sheet"]'), "A109 — Sheet 2");
    click(document.body.querySelector('[data-testid="bim-create-view-confirm"]'));
    cvSheet.cleanup();
    expect(created!.viewports.length).toBe(1);

    // 7. BimSpecAssignModal By Category bulk assignment
    const specItemId = "spec:bulk-wall";
    st.model.setSpec({
      format: "amalgative-spec",
      schemaVersion: 1,
      classification: "csi-masterformat",
      project: { name: "Test", number: "100" },
      items: [
        {
          id: specItemId,
          code: "09 29 00",
          division: "09",
          title: "Gypsum Board",
          keynote: "K9",
          status: "active",
          mode: "outline",
          metadata: { submittals: [] },
          outlineNotes: "",
        },
      ],
    });
    const sa = mountEl(<BimSpecAssignModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-spec-assign-tab-category"]'));
    click(document.body.querySelector('[data-testid="bim-spec-assign-item-09-29-00"]'));
    sa.cleanup();
    expect(st.model.type(wallTypeId)?.values.specItemId).toBe(specItemId);
  });

  it("supports inline level rename/story toggle, place-view mode, dim mode pills, demolish ctx, and sheet drag/rename", async () => {
    resetDocuments();
    const drawing = new Drawing("bim-cli-elim", "BimCliElim");
    const st = ensureBimState(drawing);
    const fakeSession = {
      activeCommand: null,
      dispose: () => {},
      run: async () => {},
      cancel: () => {},
    } as unknown as CommandSession;
    addDocument({ drawing, session: fakeSession });

    // 1. Routing for bim.place ({ mode: "place" }) and bim.demolish (dialog:bimPhasing)
    const routed: string[] = [];
    const offs = [
      bus.on("dialog:bimSheetCreate", (p) => routed.push("sheet:" + (p?.mode ?? "none"))),
      bus.on("dialog:bimPhasing", () => routed.push("phasing")),
    ];
    dispatchUiCommand("bim.place", fakeSession);
    dispatchUiCommand("bim.demolish", fakeSession);
    for (const off of offs) off();
    expect(routed).toEqual(["sheet:place", "phasing"]);

    // 2. BimLevelsModal inline rename & story toggle
    const lvl0 = st.model.levels()[0]!;
    const lv = mountEl(<BimLevelsModal open drawing={drawing} onClose={() => {}} />);
    const nameInput = document.body.querySelector(`[data-testid="bim-level-name-${lvl0.id}"]`) as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      nameInput.focus();
      setter.call(nameInput, "Ground Floor");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
      nameInput.blur();
    });
    expect(st.model.level(lvl0.id)?.name).toBe("Ground Floor");
    const storyCb = document.body.querySelector(`[data-testid="bim-level-story-${lvl0.id}"]`) as HTMLInputElement;
    click(storyCb);
    expect(st.model.level(lvl0.id)?.story).toBe(false);
    lv.cleanup();

    // 3. BimSheetCreateModal initialMode="place" places an unplaced view onto an existing sheet
    const s1 = makeSheet(st.model.mint(), "A101", "Plans");
    const s2 = makeSheet(st.model.mint(), "A102", "Details");
    st.model.addSheet(s1);
    st.model.addSheet(s2);
    const vNew = makeView(st.model.mint(), "East Elevation", "elevation");
    st.model.addView(vNew);
    const pm = mountEl(
      <BimSheetCreateModal open drawing={drawing} initialMode="place" onClose={() => {}} />,
    );
    expect(document.body.querySelector('[data-testid="bim-sheet-place-target"]')).not.toBeNull();
    pickSelectOption(document.body.querySelector('[data-testid="bim-sheet-place-view"]'), "East Elevation (1:100)");
    click(document.body.querySelector('[data-testid="bim-sheet-create-confirm"]'));
    pm.cleanup();
    expect(st.model.sheet(s1.id)?.viewports.some((vp) => vp.viewId === vNew.id)).toBe(true);

    // 4. BimToolOptionsBar bim.dim inline mode pills
    const submitted: string[] = [];
    const dimBar = mountEl(
      <BimToolOptionsBar
        drawing={drawing}
        session={{
          activeCommand: { id: "bim.dim" },
          cancel: () => {},
          submitText: (txt: string) => submitted.push(txt),
        } as unknown as CommandSession}
      />,
    );
    click(dimBar.host.querySelector('[data-testid="bim-dim-mode-chain"]'));
    click(dimBar.host.querySelector('[data-testid="bim-dim-mode-grid"]'));
    click(dimBar.host.querySelector('[data-testid="bim-dim-mode-face"]'));
    click(dimBar.host.querySelector('[data-testid="bim-dim-mode-eq"]'));
    dimBar.cleanup();
    expect(submitted).toEqual(["Chain", "Grid", "Face", "Eq"]);

    // 5. getBimContextActions exposes bim.ctx.demolish when phases exist
    const { loadBimWorkspace } = await import("../loader");
    await loadBimWorkspace();
    const phaseId = st.model.mint();
    st.model.addPhase({ id: phaseId, name: "New Construction", order: 0 });
    const wtId = st.model.mint();
    st.model.addType({ id: wtId, category: "wall", name: "Part", parameters: [], values: { thickness: 150 } });
    const wid = st.model.mint();
    st.model.addElement({
      id: wid,
      category: "wall",
      typeId: wtId,
      host: { kind: "level", id: lvl0.id },
      level: lvl0.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: {},
    });
    syncEmitted(drawing, st.model, "AddWall");
    const ent = [...drawing.modelSpace().all()].find((e) => e.generatedBy === "element:" + wid);
    expect(ent).toBeDefined();
    const ctxActs = getBimCanvasHooks()?.getBimContextActions?.(drawing, new Set([ent!.id]), fakeSession) ?? [];
    const demoAct = ctxActs.find((a) => a.id === "bim.ctx.demolish");
    expect(demoAct).toBeDefined();
    demoAct!.run();
    expect(st.model.element(wid)?.parameters[PHASE_DEMOLISHED_PARAMETER]).toBe(phaseId);

    // 6. SheetWorkspaceViewport drag-reorder swaps sheet numbers & double-click renames
    const sw = mountEl(<SheetWorkspaceViewport drawing={drawing} session={fakeSession} />);
    const nav1 = sw.host.querySelector(`[data-testid="sheet-studio-nav-${s1.id}"]`) as HTMLElement;
    const nav2 = sw.host.querySelector(`[data-testid="sheet-studio-nav-${s2.id}"]`) as HTMLElement;
    expect(nav1).not.toBeNull();
    expect(nav2).not.toBeNull();
    act(() => {
      nav1.dispatchEvent(new Event("dragstart", { bubbles: true, cancelable: true }));
    });
    act(() => {
      nav2.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
    });
    act(() => {
      nav2.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    });
    expect(st.model.sheet(s1.id)?.number).toBe("A102");
    expect(st.model.sheet(s2.id)?.number).toBe("A101");

    const labelDiv = sw.host.querySelector(`[data-testid="sheet-studio-nav-${s1.id}"] > div`);
    act(() => {
      labelDiv!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    });
    const renameInput = sw.host.querySelector(`[data-testid="sheet-studio-rename-name-${s1.id}"]`) as HTMLInputElement;
    expect(renameInput).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(renameInput, "Renamed Sheet");
      renameInput.dispatchEvent(new Event("input", { bubbles: true }));
      renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(st.model.sheet(s1.id)?.name).toBe("Renamed Sheet");
    sw.cleanup();
    resetDocuments();
  });

  it("generates grids from BimLevelsModal and exposes roofTrim mode pills in BimToolOptionsBar", () => {
    const drawing = new Drawing("grids-roof-doc", "GridsRoof");
    const st = ensureBimState(drawing);
    const levelsView = mountEl(<BimLevelsModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-grids-generate-btn"]'));
    expect(st.model.grids().length).toBe(7); // default 4 X + 3 Y
    levelsView.cleanup();

    const submitted: string[] = [];
    const fakeSession = {
      activeCommand: { id: "bim.roofTrim" },
      submitText: (text: string) => submitted.push(text),
      cancel: () => {},
      run: async () => null,
    } as unknown as CommandSession;
    const barView = mountEl(<BimToolOptionsBar drawing={drawing} session={fakeSession} />);
    click(document.body.querySelector('[data-testid="bim-roof-trim-mode-fascia"]'));
    click(document.body.querySelector('[data-testid="bim-roof-trim-mode-gutter"]'));
    click(document.body.querySelector('[data-testid="bim-roof-trim-mode-soffit"]'));
    expect(submitted).toEqual(["fascia", "gutter", "soffit"]);
    barView.cleanup();
  });

  it("formats Imperial BIM lengths, manages level/grid deletion & rename, and cross-links Specs", () => {
    expect(formatBimLength(3048, "inches")).toBe("10'-0\"");
    expect(formatBimLength(2591, "inches")).toBe("8'-6\"");
    expect(formatBimLength(-3048, "feet")).toBe("-10'-0\"");
    expect(formatBimLength(3048, "millimeters")).toBe("3048 mm");

    const drawing = new Drawing("imp-levels-doc", "ImpLevels");
    setUnitsOf(drawing, { ...unitsOf(drawing), baseUnit: "inches", lengthType: "architectural" });
    const st = ensureBimState(drawing);
    const l2 = st.model.levels()[1]!;
    expect(st.model.deleteLevel(l2.id)).toBe(true);
    expect(st.model.levels().length).toBe(1);
    // Cannot delete the last remaining level
    expect(st.model.deleteLevel(st.model.levels()[0]!.id)).toBe(false);

    const gId = st.model.mint();
    st.model.addGrid({
      id: gId,
      name: "1",
      sequence: "number",
      start: { x: 0, y: 0 },
      end: { x: 0, y: 3000 },
      bubbleStart: false,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    expect(st.model.updateGrid(gId, { name: "G1" })?.name).toBe("G1");
    expect(st.model.deleteGrid(gId)).toBe(true);
    expect(st.model.grids().length).toBe(0);

    // Imperial offset presets in BimToolOptionsBar
    const fakeSession = {
      activeCommand: { id: "bim.offset" },
      submitText: () => {},
      cancel: () => {},
      run: async () => null,
    } as unknown as CommandSession;
    const barView = mountEl(<BimToolOptionsBar drawing={drawing} session={fakeSession} />);
    expect(document.body.querySelector('[data-testid="bim-tool-opt-offset-152"]')?.textContent).toBe('6"');
    expect(document.body.querySelector('[data-testid="bim-tool-opt-offset-3048"]')?.textContent).toBe("10'");
    barView.cleanup();

    // BimSpecAssignModal Unassigned filter & Specs Studio jump
    const modes: string[] = [];
    const offMode = bus.on("pane:mode", (p) => modes.push(p.mode));
    const specView = mountEl(<BimSpecAssignModal open drawing={drawing} onClose={() => {}} />);
    click(document.body.querySelector('[data-testid="bim-spec-assign-tab-category"]'));
    click(document.body.querySelector('[data-testid="bim-spec-assign-open-studio"]'));
    expect(modes).toEqual(["specs"]);
    offMode();
    specView.cleanup();
  });
});
