// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { setUnitsOf } from "../../state/documents";
import { GhostBuffer } from "../../commands/ghost";
import type { CommandContext, PointRequest, StringRequest } from "../../commands/types";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { fromDocument, toDocument } from "../io/ambd";
import { setBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "../element/sync";
import { makeView } from "./view";
import { makeSchedule } from "./schedule";
import { makeSheet, SHEET_SIZES, TITLEBLOCK_FIELDS } from "./sheet";
import { composeSheetLayout } from "./publish";
import {
  autoArrangeSheetViewports,
  buildSheetPreview,
  clampViewportToSheet,
  nextViewportPlacement,
  printableSheetBounds,
  resolveViewportBox,
  snapPaperMm,
} from "./sheetComposer";
import {
  createDetailOverlayInView,
  makeDetailOverlayCommand,
  updateDetailOverlay,
} from "../commands/detailOverlayCommands";
import type { DetailOverlayAnnotation } from "./annotation";
import { BimSheetComposerModal } from "../ui/BimSheetComposerModal";
import { BimViewsPanel } from "../ui/BimViewsPanel";

function setupModel() {
  const d = new Drawing("tb-doc", "Track B");
  d.setLayers(defaultLayers());
  setUnitsOf(d, { ...DEFAULT_UNITS, baseUnit: "millimeters" });
  const m = new ElementModel(new IdMinter("tb"));
  m.project.name = "Civic Hall";
  m.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  m.addType({
    id: "wt1",
    category: "wall",
    name: "Ext 200",
    parameters: [],
    values: { thickness: 200, height: 3000 },
  });
  m.addElement({
    id: "w1",
    category: "wall",
    typeId: "wt1",
    host: { kind: "level", id: "L1" },
    level: "L1",
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
    parameters: { height: 3000 },
  });
  m.addElement({
    id: "w2",
    category: "wall",
    typeId: "wt1",
    host: { kind: "level", id: "L1" },
    level: "L1",
    location: { kind: "line", start: { x: 6000, y: 0 }, end: { x: 6000, y: 4000 } },
    parameters: { height: 3000 },
  });

  const plan = makeView("v-plan", "Level 1 Plan", "plan", "L1");
  plan.scale = 50;
  const plan2 = makeView("v-sec", "Section A", "section");
  const v3d = makeView("v-3d", "3D View", "threeD");
  const sched = makeView("v-sched", "Door Schedule", "schedule");
  sched.schedule = makeSchedule("door", ["mark"]);
  m.addView(plan);
  m.addView(plan2);
  m.addView(v3d);
  m.addView(sched);
  m.setActiveView(plan.id);

  m.addTitleblock({
    id: "tb-a1",
    name: "Standard A1",
    size: "A1",
    fields: [...TITLEBLOCK_FIELDS],
  });
  const sheet = makeSheet("sh-1", "A101", "Ground Floor");
  sheet.titleblockId = "tb-a1";
  m.addSheet(sheet);

  setBimState(d, m);
  syncEmitted(d, m, "Init");
  return { d, m, plan, plan2, v3d, sched, sheet };
}

function makeMockCtx(
  d: Drawing,
  points: ({ x: number; y: number } | "Done" | "Cancel")[],
  strings: string[] = [],
) {
  let ptIdx = 0;
  let strIdx = 0;
  const echoes: { text: string; kind?: string }[] = [];
  const ghosts: GhostBuffer[] = [];

  const ctx = {
    drawing: d,
    history: { execute: () => {}, undo: () => {}, redo: () => {} },
    echo: (text: string, kind?: string) => echoes.push({ text, kind }),
    getPoint: async (req: PointRequest) => {
      const next = points[ptIdx++];
      if (next && typeof next === "object" && req.onPreview) {
        const g = new GhostBuffer();
        req.onPreview(next, g);
        ghosts.push(g);
      }
      if (!next || next === "Cancel") return { kind: "cancel" as const };
      if (next === "Done") return { kind: "keyword" as const, keyword: "Done" };
      return { kind: "point" as const, point: next };
    },
    getString: async (req: StringRequest) => {
      const v = strings[strIdx++];
      return { kind: "string" as const, value: v ?? req.defaultValue ?? "" };
    },
  } as unknown as CommandContext;

  return { ctx, echoes, ghosts };
}

describe("Track B — Visual BIM Sheet Composer & Interactive 2D Detail Overlays", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
  });

  it("persists Viewport.widthMm and heightMm through ambd.ts and honors them in composeSheetLayout", () => {
    const { m, plan, sheet } = setupModel();
    sheet.viewports.push({
      id: "vp-custom",
      viewId: plan.id,
      at: { x: 300, y: 320 },
      widthMm: 320,
      heightMm: 210,
      showTitle: true,
    });

    const dto = toDocument(m, "Track B Test");
    const roundTripped = fromDocument(dto);
    expect(roundTripped.model).toBeDefined();
    const rtVp = roundTripped.model!.sheet(sheet.id)!.viewports[0]!;
    expect(rtVp.widthMm).toBe(320);
    expect(rtVp.heightMm).toBe(210);

    const composed = composeSheetLayout(roundTripped.model!, roundTripped.model!.sheet(sheet.id)!);
    const vpEnt = [...composed.layout.space.all()].find((e) => e.id === `${sheet.id}:vp.vp-custom`);
    expect(vpEnt).toBeDefined();
    if (vpEnt && vpEnt.type === "viewport") {
      expect(vpEnt.width).toBeCloseTo(320, 3);
      expect(vpEnt.height).toBeCloseTo(210, 3);
    } else {
      throw new Error("Expected emitted viewport entity");
    }
  });

  it("auto-arranges viewports without overlap, clamps to printable bounds, and builds mini previews", () => {
    const { m, plan, plan2, sched, sheet } = setupModel();
    expect(snapPaperMm(124, 10)).toBe(120);
    expect(snapPaperMm(126, 10)).toBe(130);

    const p1 = nextViewportPlacement(m, sheet);
    sheet.viewports.push({ id: "vp1", viewId: plan.id, ...p1, showTitle: true });
    const p2 = nextViewportPlacement(m, sheet);
    sheet.viewports.push({ id: "vp2", viewId: plan2.id, ...p2, showTitle: true });
    const p3 = nextViewportPlacement(m, sheet);
    sheet.viewports.push({ id: "vp3", viewId: sched.id, ...p3, showTitle: true });

    autoArrangeSheetViewports(m, sheet);
    const tb = m.titleblock("tb-a1")!;
    const bounds = printableSheetBounds(SHEET_SIZES.A1, tb);
    const boxes = sheet.viewports.map((vp) => resolveViewportBox(vp, SHEET_SIZES.A1));

    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(bounds.left - 0.1);
      expect(b.x + b.width).toBeLessThanOrEqual(bounds.right + 0.1);
      expect(b.y).toBeGreaterThanOrEqual(bounds.bottom - 0.1);
      expect(b.y + b.height).toBeLessThanOrEqual(bounds.top + 0.1);
    }
    // Verify no pairwise overlap
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlapsX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapsY = a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlapsX && overlapsY).toBe(false);
      }
    }

    // Clamp an out-of-bounds viewport back inside the sheet
    sheet.viewports[0]!.at = { x: -500, y: 2000 };
    clampViewportToSheet(sheet.viewports[0]!, SHEET_SIZES.A1, tb);
    const clamped = resolveViewportBox(sheet.viewports[0]!, SHEET_SIZES.A1);
    expect(clamped.x).toBeGreaterThanOrEqual(bounds.left - 0.1);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(bounds.top + 0.1);

    // Add a detail overlay and verify miniLines include plan geometry, accent overlay, and schedule table lines
    createDetailOverlayInView(m, plan.id, "detailLine", [
      { x: 0, y: 0 },
      { x: 2000, y: 2000 },
    ]);
    const preview = buildSheetPreview(m, sheet);
    expect(preview.viewports).toHaveLength(3);
    const planPv = preview.viewports.find((v) => v.vp.id === "vp1")!;
    const schedPv = preview.viewports.find((v) => v.vp.id === "vp3")!;
    expect(planPv.miniLines.length).toBeGreaterThan(2);
    expect(planPv.miniLines.some((l) => l.accent)).toBe(true);
    expect(schedPv.isSchedule).toBe(true);
    expect(schedPv.miniLines.length).toBeGreaterThan(5);
  });

  it("drives all 5 interactive detail overlay commands with live ghost previews and refuses 3D views", async () => {
    const { d, m, plan, v3d } = setupModel();

    // detailLine multi-point + Done
    const dl = makeMockCtx(d, [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, "Done"]);
    await makeDetailOverlayCommand("detailLine").run(dl.ctx);
    expect(dl.ghosts.length).toBeGreaterThanOrEqual(2);
    const lineOv = m.annotations(plan.id).find((a): a is DetailOverlayAnnotation => a.kind === "detail" && a.detailKind === "detailLine");
    expect(lineOv?.points).toHaveLength(3);

    // filledRegion
    const fr = makeMockCtx(d, [{ x: 100, y: 100 }, { x: 1200, y: 900 }]);
    await makeDetailOverlayCommand("filledRegion", { pattern: "solid" }).run(fr.ctx);
    expect(fr.ghosts.length).toBe(1);
    const regionOv = m.annotations(plan.id).find((a): a is DetailOverlayAnnotation => a.kind === "detail" && a.detailKind === "filledRegion");
    expect(regionOv?.pattern).toBe("solid");

    // insulation zigzag preview
    const ins = makeMockCtx(d, [{ x: 0, y: 200 }, { x: 2000, y: 200 }]);
    await makeDetailOverlayCommand("insulation", { widthMm: 150 }).run(ins.ctx);
    expect(ins.ghosts[0]!.isEmpty).toBe(false);
    const insOv = m.annotations(plan.id).find((a): a is DetailOverlayAnnotation => a.kind === "detail" && a.detailKind === "insulation");
    expect(insOv?.widthMm).toBe(150);

    // breakLine
    const brk = makeMockCtx(d, [{ x: 0, y: 500 }, { x: 1500, y: 500 }]);
    await makeDetailOverlayCommand("breakLine").run(brk.ctx);
    expect(m.annotations(plan.id).some((a) => a.kind === "detail" && a.detailKind === "breakLine")).toBe(true);

    // calloutNote
    const cn = makeMockCtx(d, [{ x: 500, y: 500 }, { x: 1200, y: 1000 }], ["VERIFY IN FIELD"]);
    await makeDetailOverlayCommand("calloutNote").run(cn.ctx);
    const noteOv = m.annotations(plan.id).find((a): a is DetailOverlayAnnotation => a.kind === "detail" && a.detailKind === "calloutNote");
    expect(noteOv?.label).toBe("VERIFY IN FIELD");

    // 3D view refusal
    m.setActiveView(v3d.id);
    const bad = makeMockCtx(d, [{ x: 0, y: 0 }, { x: 100, y: 100 }]);
    await makeDetailOverlayCommand("breakLine").run(bad.ctx);
    expect(bad.echoes.some((e) => e.kind === "error")).toBe(true);
  });

  it("renders BimSheetComposerModal, edits sheet & viewport properties, and updates overlays inline in BimViewsPanel", () => {
    const { d, m, plan, plan2, sheet } = setupModel();
    sheet.viewports.push({
      id: "vp-a",
      viewId: plan.id,
      at: { x: 250, y: 320 },
      widthMm: 300,
      heightMm: 220,
      showTitle: true,
    });
    sheet.viewports.push({
      id: "vp-b",
      viewId: plan2.id,
      at: { x: 250, y: 320 },
      widthMm: 300,
      heightMm: 220,
      showTitle: true,
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));

    let closed = false;
    act(() =>
      root.render(
        <BimSheetComposerModal
          open
          drawing={d}
          initialSheetId={sheet.id}
          onClose={() => {
            closed = true;
          }}
        />,
      ),
    );

    expect(document.body.querySelector('[data-testid="bim-sheet-canvas-svg"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="bim-sheet-vp-vp-a"]')).not.toBeNull();

    // Auto-arrange
    const arrangeBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-sheet-auto-arrange"]')!;
    act(() => arrangeBtn.click());
    expect(sheet.viewports[0]!.at.x).not.toBeCloseTo(sheet.viewports[1]!.at.x, 0);

    // Edit sheet number
    const numInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-sheet-composer-number"]')!;
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      nativeSetter.call(numInput, "A201");
      numInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sheet.number).toBe("A201");

    // Select vp-a and resize via inspector input, toggle showTitle, activate view
    const vpA = document.body.querySelector<SVGGElement>('[data-testid="bim-sheet-vp-vp-a"]')!;
    act(() => {
      vpA.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const wInput = document.body.querySelector<HTMLInputElement>('[data-testid="bim-sheet-vp-width"]')!;
    act(() => {
      nativeSetter.call(wInput, "260");
      wInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sheet.viewports[0]!.widthMm).toBe(260);

    const showTitle = document.body.querySelector<HTMLInputElement>('[data-testid="bim-sheet-vp-show-title"]')!;
    act(() => showTitle.click());
    expect(sheet.viewports[0]!.showTitle).toBe(false);

    const activateBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="bim-sheet-vp-activate"]')!;
    act(() => activateBtn.click());
    expect(closed).toBe(true);
    expect(m.activeView()?.id).toBe(plan.id);

    // Verify inline detail overlay editing in BimViewsPanel
    const note = createDetailOverlayInView(m, plan.id, "calloutNote", [{ x: 0, y: 0 }, { x: 500, y: 500 }], { label: "OLD" });
    const insul = createDetailOverlayInView(m, plan.id, "insulation", [{ x: 0, y: 0 }, { x: 1000, y: 0 }], { widthMm: 100 });
    const region = createDetailOverlayInView(m, plan.id, "filledRegion", [{ x: 0, y: 0 }, { x: 500, y: 500 }], { pattern: "hatch" });

    act(() => root.render(<BimViewsPanel drawing={d} />));
    const noteInput = host.querySelector<HTMLInputElement>(`[data-testid="bim-detail-label-${note.id}"]`)!;
    act(() => {
      nativeSetter.call(noteInput, "NEW NOTE");
      noteInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((m.annotation(note.id) as DetailOverlayAnnotation).label).toBe("NEW NOTE");

    const insInput = host.querySelector<HTMLInputElement>(`[data-testid="bim-detail-width-${insul.id}"]`)!;
    act(() => {
      nativeSetter.call(insInput, "160");
      insInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect((m.annotation(insul.id) as DetailOverlayAnnotation).widthMm).toBe(160);

    // Direct helper check for pattern update
    updateDetailOverlay(m, region.id, { pattern: "mask" });
    expect((m.annotation(region.id) as DetailOverlayAnnotation).pattern).toBe("mask");
    expect(host.querySelector(`[data-testid="bim-detail-pattern-${region.id}"]`)).not.toBeNull();
    expect(host.querySelector('[data-testid="bim-sheets-open-composer"]')).not.toBeNull();
  });
});
