// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandSession } from "../session";
import { view3dCommand } from "../view/view3d";
import { setSpace } from "./spaces";
import { togglePaperSpaceViewport3d } from "./paperSpace3d";
import { historyFor } from "../../engine/commands/historyFor";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { makeViewportFields, MODEL_SPACE, PAPER_SIZES } from "../../engine/scene/layout";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { bus } from "../../ipc/bus";
import { Corner3D } from "../../ui/Corner3D";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetLanguageSource();
  vi.restoreAllMocks();
});

function setupSheet() {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("ps-doc", "Sheet Test");
  drawing.add(makeLine("l1", { x: 0, y: 0 }, { x: 100, y: 60 }, "0"));
  const layout = drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  drawing.setActiveSpace(layout.id);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, layout, session, echoes };
}

function addViewport(
  drawing: Drawing,
  layoutId: string,
  id: string,
  center: { x: number; y: number },
  width: number,
  height: number,
  extra: Partial<ViewportEntity> = {},
): ViewportEntity {
  const layout = drawing.layout(layoutId)!;
  const vp: ViewportEntity = {
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(center, width, height, { target: { x: 50, y: 30 }, scale: 1 }),
    ...extra,
  };
  drawing.addManyTo(layout.id, [vp]);
  return vp;
}

function viewportsIn(drawing: Drawing, layoutId: string): ViewportEntity[] {
  const layout = drawing.layout(layoutId)!;
  return [...layout.space.all()].filter((e): e is ViewportEntity => e.type === "viewport");
}

describe("Paper Space 3D stays in Paper Space", () => {
  it("adds a fitted SW isometric 3D viewport when the sheet has 0 viewports, undoable", () => {
    const { drawing, layout } = setupSheet();
    const res = togglePaperSpaceViewport3d(drawing);
    expect(res.changed).toBe(true);
    expect(res.message).toBe(t("layout.echo.viewport3dAdded", { vpview: "VPVIEW" }));

    const vps = viewportsIn(drawing, layout.id);
    expect(vps).toHaveLength(1);
    expect(vps[0].view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
    expect([...drawing.selected]).toEqual([vps[0].id]);

    historyFor(drawing).undo();
    expect(viewportsIn(drawing, layout.id)).toHaveLength(0);
  });

  it("toggles the sole unselected viewport between SW isometric 3D and Plan, undoable", () => {
    const { drawing, layout } = setupSheet();
    const vp = addViewport(drawing, layout.id, "vp1", { x: 18, y: 12 }, 20, 14);
    drawing.clearSelection();

    const to3d = togglePaperSpaceViewport3d(drawing);
    expect(to3d.changed).toBe(true);
    expect((drawing.get(vp.id) as ViewportEntity).view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
    expect([...drawing.selected]).toEqual([vp.id]);

    const toPlan = togglePaperSpaceViewport3d(drawing);
    expect(toPlan.changed).toBe(true);
    expect((drawing.get(vp.id) as ViewportEntity).view).toBeUndefined();

    historyFor(drawing).undo();
    expect((drawing.get(vp.id) as ViewportEntity).view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
  });

  it("toggles only the selected viewport when 2+ viewports exist", () => {
    const { drawing, layout } = setupSheet();
    const vp1 = addViewport(drawing, layout.id, "vp1", { x: 10, y: 12 }, 12, 12);
    const vp2 = addViewport(drawing, layout.id, "vp2", { x: 26, y: 12 }, 12, 12);
    drawing.setSelection([vp2.id]);

    const res = togglePaperSpaceViewport3d(drawing);
    expect(res.changed).toBe(true);
    expect((drawing.get(vp1.id) as ViewportEntity).view).toBeUndefined();
    expect((drawing.get(vp2.id) as ViewportEntity).view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
  });

  it("adds a new SW isometric 3D viewport in the upper-right quadrant when 2+ viewports exist and none is selected", () => {
    const { drawing, layout } = setupSheet();
    const vp1 = addViewport(drawing, layout.id, "vp1", { x: 10, y: 12 }, 12, 12);
    const vp2 = addViewport(drawing, layout.id, "vp2", { x: 26, y: 12 }, 12, 12);
    drawing.clearSelection();

    const res = togglePaperSpaceViewport3d(drawing);
    expect(res.changed).toBe(true);
    const vps = viewportsIn(drawing, layout.id);
    expect(vps).toHaveLength(3);
    expect((drawing.get(vp1.id) as ViewportEntity).view).toBeUndefined();
    expect((drawing.get(vp2.id) as ViewportEntity).view).toBeUndefined();
    const added = vps.find((v) => v.id !== vp1.id && v.id !== vp2.id)!;
    expect(added.view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
    expect(added.center.x).toBeGreaterThan(PAPER_SIZES["ARCH-D"].size.width / 2);
    expect(added.center.y).toBeGreaterThan(PAPER_SIZES["ARCH-D"].size.height / 2);
    expect([...drawing.selected]).toEqual([added.id]);
  });

  it("deactivates an active MSPACE viewport and switches it to 3D isometric", () => {
    const { drawing, layout } = setupSheet();
    const vp = addViewport(drawing, layout.id, "vp1", { x: 18, y: 12 }, 20, 14);
    expect(drawing.activateViewport(vp.id)).toBe(true);
    expect(drawing.activeViewport).toBe(vp.id);

    const res = togglePaperSpaceViewport3d(drawing);
    expect(res.changed).toBe(true);
    expect(drawing.activeViewport).toBeNull();
    expect((drawing.get(vp.id) as ViewportEntity).view).toEqual({
      azimuth: PRESET_VIEWS.sw.azimuth,
      elevation: PRESET_VIEWS.sw.elevation,
    });
  });

  it("view.pane3d does not emit pane:mode in Paper Space and instead updates the sheet viewport", async () => {
    const { drawing, layout, session, echoes } = setupSheet();
    const spy = vi.spyOn(bus, "emit");

    await session.run(view3dCommand);

    expect(spy).not.toHaveBeenCalledWith("pane:mode", expect.anything());
    expect(viewportsIn(drawing, layout.id)).toHaveLength(1);
    expect(echoes).toContain(t("layout.echo.viewport3dAdded", { vpview: "VPVIEW" }));
  });

  it("setSpace emits pane:mode '2d' when switching to Paper Space and not when switching to Model Space", () => {
    const { drawing, layout } = setupSheet();
    drawing.setActiveSpace(MODEL_SPACE);
    const spy = vi.spyOn(bus, "emit");

    setSpace(drawing, layout.id);
    expect(spy).toHaveBeenCalledWith("pane:mode", { documentId: drawing.id, mode: "2d" });

    spy.mockClear();
    setSpace(drawing, MODEL_SPACE);
    expect(spy).not.toHaveBeenCalledWith("pane:mode", expect.anything());
  });

  it("Corner3D button in Paper Space shows the paper-viewport tooltip and does not emit pane:mode '3d'", () => {
    const { drawing, layout, session } = setupSheet();
    const spy = vi.spyOn(bus, "emit");

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<Corner3D drawing={drawing} session={session} mode="2d" />));

    const button = host.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
    expect(button.title).toBe(t("corner3d.tip.paperViewport3d"));

    act(() => button.click());
    expect(spy).not.toHaveBeenCalledWith("pane:mode", { documentId: drawing.id, mode: "3d" });
    expect(viewportsIn(drawing, layout.id)).toHaveLength(1);
    expect(spy).toHaveBeenCalledWith("cli:output", {
      text: t("layout.echo.viewport3dAdded", { vpview: "VPVIEW" }),
      kind: "info",
    });
  });
});
