// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { defaultSheetIn } from "../../engine/scene/layout";
import { unitsOf } from "../../state/documents";
import { bus } from "../../ipc/bus";
import { makePresetMaterial } from "../../engine/render3d/pbrMaterials";
import { getBimState, newBimModel, setBimState } from "../../bim/state/bimDocumentStore";
import { makeSheet, TITLEBLOCK_FIELDS } from "../../bim/views/sheet";
import { SPEC_ITEM_PARAMETER } from "../../bim/element/specLink";
import { getMaterialSpecLinks } from "../../state/cadSpecStore";
import { SheetWorkspaceViewport } from "./SheetWorkspaceViewport";
import { SpecWorkspaceViewport } from "./SpecWorkspaceViewport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(element: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function click(el: Element | null) {
  expect(el, "expected clickable element to exist").not.toBeNull();
  act(() => {
    (el as HTMLElement).click();
  });
}

describe("dedicated Sheets & Specs Studio viewports", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("SheetWorkspaceViewport (BIM): grid thumbnails, new sheet, step prev/next, expand, add section cut, auto-arrange, remove vp, back to model", () => {
    const drawing = new Drawing("sheet-bim", "BIM Sheets");
    const session = new CommandSession(drawing, {} as never);
    const model = newBimModel("test");
    const tb = { id: model.mint(), name: "A1", size: "A1" as const, fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const s1 = makeSheet(model.mint(), "A101", "Ground Floor");
    s1.titleblockId = tb.id;
    model.addSheet(s1);
    setBimState(drawing, model);

    const modeEvents: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => modeEvents.push(mode));

    const { host, unmount } = mount(
      <SheetWorkspaceViewport drawing={drawing} session={session} />,
    );

    expect(host.querySelector('[data-testid="sheet-studio-grid"]')).not.toBeNull();
    expect(host.querySelector(`[data-testid="sheet-studio-card-${s1.id}"]`)).not.toBeNull();

    click(host.querySelector('[data-testid="sheet-studio-new"]'));
    expect(model.sheets().length).toBe(2);
    expect(host.querySelector('[data-testid="sheet-studio-single"]')).not.toBeNull();

    click(host.querySelector('[data-testid="sheet-studio-prev"]'));
    click(host.querySelector('[data-testid="sheet-studio-next"]'));

    click(host.querySelector('[data-testid="sheet-studio-add-section"]'));
    const activeSheet = model.sheets()[1]!;
    expect(activeSheet.viewports.length).toBe(1);
    expect(model.views().some((v) => v.type === "section")).toBe(true);

    click(host.querySelector('[data-testid="sheet-studio-auto-arrange"]'));
    expect(activeSheet.viewports.length).toBe(1);

    click(host.querySelector('[data-testid="sheet-studio-remove-vp"]'));
    expect(activeSheet.viewports.length).toBe(0);

    click(host.querySelector('[data-testid="sheet-studio-back-model"]'));
    expect(modeEvents).toContain("2d");

    off();
    unmount();
  });

  it("SheetWorkspaceViewport (CAD): renders layout cards, expands, adds 3D Isometric viewport, exits to 2D Paper Space", () => {
    const drawing = new Drawing("sheet-cad", "CAD Sheets");
    const session = new CommandSession(drawing, {} as never);
    const layout = drawing.addLayout("Sheet 1", defaultSheetIn(unitsOf(drawing).baseUnit));

    const modeEvents: string[] = [];
    const off = bus.on("pane:mode", ({ mode }) => modeEvents.push(mode));

    const { host, unmount } = mount(
      <SheetWorkspaceViewport drawing={drawing} session={session} />,
    );

    click(host.querySelector(`[data-testid="sheet-studio-card-${layout.id}"]`));
    expect(host.querySelector('[data-testid="sheet-studio-single"]')).not.toBeNull();

    click(host.querySelector('[data-testid="sheet-studio-cad-add-iso"]'));
    const vps = [...layout.space.all()].filter((e) => e.type === "viewport");
    expect(vps.length).toBe(1);

    click(host.querySelector('[data-testid="sheet-studio-open-paperspace"]'));
    expect(drawing.activeSpace).toBe(layout.id);
    expect(modeEvents[modeEvents.length - 1]).toBe("2d");

    off();
    unmount();
  });

  it("SpecWorkspaceViewport (BIM + CAD): seeds starter spec, selects section, adds material, assigns & clears spec on material and BIM type", () => {
    // CAD mode
    const cad = new Drawing("spec-cad", "CAD Spec");
    const cadSession = new CommandSession(cad, {} as never);
    const cadMount = mount(<SpecWorkspaceViewport drawing={cad} session={cadSession} />);

    click(cadMount.host.querySelector('[data-testid="spec-studio-seed"]'));
    const cadItems = cadMount.host.querySelectorAll('[data-testid^="spec-studio-item-"]');
    expect(cadItems.length).toBeGreaterThan(0);

    click(cadMount.host.querySelector('[data-testid="spec-studio-add-material"]'));
    const mats = cad.materials();
    expect(mats.length).toBe(1);
    const matId = mats[0]!.id;

    click(cadMount.host.querySelector(`[data-testid="spec-studio-assign-mat-${matId}"]`));
    expect(getMaterialSpecLinks(cad)[matId]).toBeTruthy();

    click(cadMount.host.querySelector(`[data-testid="spec-studio-clear-mat-${matId}"]`));
    expect(getMaterialSpecLinks(cad)[matId]).toBeUndefined();
    cadMount.unmount();

    // BIM mode
    const bim = new Drawing("spec-bim", "BIM Spec");
    const bimSession = new CommandSession(bim, {} as never);
    const model = newBimModel("test");
    const wallTypeId = model.mint();
    model.addType({
      id: wallTypeId,
      category: "wall",
      name: "Exterior Brick Wall",
      parameters: [],
      values: {},
    });
    setBimState(bim, model);
    bim.setMaterial(makePresetMaterial("Concrete", "mat-conc"));

    const bimMount = mount(<SpecWorkspaceViewport drawing={bim} session={bimSession} />);
    click(bimMount.host.querySelector('[data-testid="spec-studio-seed"]'));
    expect(getBimState(bim)?.model.spec()?.items.length ?? 0).toBeGreaterThan(0);

    click(bimMount.host.querySelector(`[data-testid="spec-studio-assign-type-${wallTypeId}"]`));
    expect(model.type(wallTypeId)?.values[SPEC_ITEM_PARAMETER]).toBeTruthy();

    click(bimMount.host.querySelector(`[data-testid="spec-studio-clear-type-${wallTypeId}"]`));
    expect(model.type(wallTypeId)?.values[SPEC_ITEM_PARAMETER]).toBeUndefined();

    click(bimMount.host.querySelector('[data-testid="spec-studio-assign-mat-mat-conc"]'));
    expect(getMaterialSpecLinks(bim)["mat-conc"]).toBeTruthy();
    click(bimMount.host.querySelector('[data-testid="spec-studio-clear-mat-mat-conc"]'));
    expect(getMaterialSpecLinks(bim)["mat-conc"]).toBeUndefined();

    bimMount.unmount();
  });
});
