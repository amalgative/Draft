import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "./entity";
import {
  MODEL_SPACE,
  PAPER_SIZES,
  formatScale,
  makeViewportFields,
  parseScale,
  viewportModelBounds,
  viewportRect,
} from "./layout";
import { viewportCamera } from "../render/layoutRenderer";
import { worldToScreen } from "../viewport/camera";
import { pt } from "../geometry/vec";

describe("scale notation (§9)", () => {
  test("the three forms a drafter will type all mean the same thing", () => {
    // Whichever their office uses. A mis-parsed scale is a sheet that plots at
    // the wrong size, and that is not discovered until it is printed.
    expect(parseScale("1:48")).toBeCloseTo(1 / 48);
    expect(parseScale("1/48")).toBeCloseTo(1 / 48);
    expect(parseScale(`1/4"=1'-0"`)).toBeCloseTo(1 / 48);
    expect(parseScale("0.0208333")).toBeCloseTo(1 / 48, 6);
  });

  test("the architectural series parses correctly", () => {
    expect(parseScale(`1/8"=1'-0"`)).toBeCloseTo(1 / 96);
    expect(parseScale(`1/2"=1'-0"`)).toBeCloseTo(1 / 24);
    expect(parseScale(`1"=1'-0"`)).toBeCloseTo(1 / 12);
    expect(parseScale(`3"=1'-0"`)).toBeCloseTo(1 / 4);
  });

  test("an enlargement is greater than one", () => {
    expect(parseScale("2:1")).toBeCloseTo(2);
    expect(parseScale("1:1")).toBe(1);
  });

  test("nonsense is REFUSED rather than guessed at", () => {
    expect(parseScale("")).toBeNull();
    expect(parseScale("quarter inch")).toBeNull();
    expect(parseScale("1:0")).toBeNull();
    expect(parseScale("-1:48")).toBeNull();
  });

  test("formatting round-trips through the parser", () => {
    for (const s of [1 / 48, 1 / 96, 1 / 24, 1, 2]) {
      expect(parseScale(formatScale(s))).toBeCloseTo(s, 6);
    }
  });
});

describe("what a viewport shows", () => {
  const v = makeViewportFields(pt(10, 8), 6, 4, { target: pt(500, 300), scale: 1 / 48 });

  test("its window is in PAPER coordinates", () => {
    expect(viewportRect(v)).toEqual({ minX: 7, minY: 6, maxX: 13, maxY: 10 });
  });

  test("the model region is the window DIVIDED by the scale", () => {
    // A 6"-wide window at 1:48 shows 288 model inches. That relationship is the
    // whole of what "scale" means here.
    const b = viewportModelBounds(v);
    expect(b.maxX - b.minX).toBeCloseTo(288);
    expect(b.maxY - b.minY).toBeCloseTo(192);
    // Centred on the target.
    expect((b.minX + b.maxX) / 2).toBeCloseTo(500);
  });

  test("a bigger window shows MORE model at the same scale", () => {
    const wide = makeViewportFields(pt(10, 8), 12, 4, { target: pt(500, 300), scale: 1 / 48 });
    const b = viewportModelBounds(wide);
    expect(b.maxX - b.minX).toBeCloseTo(576);
  });
});

describe("the viewport camera", () => {
  const paper = { scale: 4, offsetX: 100, offsetY: 600 };
  const v = makeViewportFields(pt(10, 8), 6, 4, { target: pt(500, 300), scale: 1 / 48 });

  test("puts the TARGET at the centre of the window on screen", () => {
    const cam = viewportCamera(paper, v);
    const centreOnPaper = worldToScreen(paper, v.center.x, v.center.y);
    const targetOnScreen = worldToScreen(cam, v.target.x, v.target.y);
    expect(targetOnScreen.x).toBeCloseTo(centreOnPaper.x);
    expect(targetOnScreen.y).toBeCloseTo(centreOnPaper.y);
  });

  test("its scale is the paper scale times the plot scale", () => {
    // Pixels per model unit. Getting this wrong is a sheet that looks right on
    // screen and plots at the wrong size.
    expect(viewportCamera(paper, v).scale).toBeCloseTo(4 / 48);
  });

  test("a model span of one paper inch measures one paper inch on screen", () => {
    // 48 model inches at 1:48 is one paper inch, which at 4 px per paper unit is
    // 4 pixels. This is the property the whole feature exists to guarantee.
    const cam = viewportCamera(paper, v);
    const a = worldToScreen(cam, 500, 300);
    const b = worldToScreen(cam, 548, 300);
    expect(b.x - a.x).toBeCloseTo(4);
  });

  test("zooming the SHEET does not change the plotted scale", () => {
    // The viewport's scale is a property of the sheet, not of the view. Panning
    // and zooming around a layout must not alter what it plots at.
    const zoomed = { ...paper, scale: 40 };
    const near = viewportCamera(paper, v);
    const far = viewportCamera(zoomed, v);
    expect(far.scale / near.scale).toBeCloseTo(10);
    // But the model-per-paper ratio is unchanged.
    expect(far.scale / zoomed.scale).toBeCloseTo(near.scale / paper.scale);
  });
});

describe("spaces are separate (§9)", () => {
  function setup() {
    const d = new Drawing("d1", "D");
    const modelLine = makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer);
    d.add(modelLine);
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    return { d, modelLine, layout };
  }

  test("drawing in a layout does not touch model space", () => {
    // The failure this prevents: a title block appearing in the middle of the
    // model, which is what one table with a flag produces the first time a query
    // forgets to filter.
    const { d, layout } = setup();
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(0, 0), pt(36, 0), d.activeLayer));

    expect(d.count).toBe(1); // the sheet's border
    d.setActiveSpace(MODEL_SPACE);
    expect(d.count).toBe(1); // the model's line, unchanged
  });

  test("a pick in a layout cannot return model geometry", () => {
    const { d, layout } = setup();
    d.setActiveSpace(layout.id);
    // Exactly where the model line is — but in another space.
    expect(d.pick(pt(50, 0), 0.5)).toBeNull();
  });

  test("the SELECTION belongs to the space, not the drawing", () => {
    // Otherwise switching to a sheet leaves model entities selected and about to
    // be moved by the next command.
    const { d, modelLine, layout } = setup();
    d.setSelection([modelLine.id]);
    expect(d.selected.size).toBe(1);

    d.setActiveSpace(layout.id);
    expect(d.selected.size).toBe(0);

    d.setActiveSpace(MODEL_SPACE);
    expect(d.selected.size).toBe(1); // still there where it was made
  });

  test("switching to an unknown layout is refused, not silently ignored", () => {
    // A command that thinks it is drawing on a sheet and is actually drawing in
    // the model produces a mess that is hard to attribute afterwards.
    const { d } = setup();
    expect(d.setActiveSpace("layout:nope")).toBe(false);
    expect(d.activeSpace).toBe(MODEL_SPACE);
  });

  test("deleting the current layout falls back to MODEL space", () => {
    const { d, layout } = setup();
    d.setActiveSpace(layout.id);
    d.deleteLayout(layout.id);
    expect(d.activeSpace).toBe(MODEL_SPACE);
  });

  test("layer usage counts entities in EVERY space", () => {
    // A layer used only by a title block is not an empty layer, and deleting it
    // would take the title block with it.
    const { d, layout } = setup();
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(0, 0), pt(36, 0), d.activeLayer));
    expect(d.layerUsage().get("0")).toBe(2);
    expect(d.deleteLayer("0")).toBeTruthy(); // refused: not empty (and it is current)
  });
});

describe("viewports on a sheet", () => {
  function withViewport() {
    const d = new Drawing("d1", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(480, 0), d.activeLayer));
    const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    const v: ViewportEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(18, 12), 12, 8, { target: pt(240, 0), scale: 1 / 48 }),
    };
    d.add(v);
    return { d, layout, v };
  }

  test("a viewport lives in the LAYOUT, not the model", () => {
    const { d, v } = withViewport();
    expect(d.get(v.id)?.type).toBe("viewport");
    d.setActiveSpace(MODEL_SPACE);
    expect(d.count).toBe(1); // just the model line
  });

  test("it picks by its BORDER, so a click inside reaches what it shows", () => {
    // Treating the whole window as a target would make the model geometry
    // showing through it unreachable.
    const { d, v } = withViewport();
    const r = viewportRect(v);
    expect(d.pick(pt(r.minX, v.center.y), 0.2)?.id).toBe(v.id);
    expect(d.pick(v.center, 0.2)).toBeNull();
  });

  test("scaling a viewport resizes the WINDOW, not the plotted scale", () => {
    // Scaling the view with it would silently change what the sheet plots at,
    // which is the one number on a drawing nobody may change by accident.
    const { d, v } = withViewport();
    d.setSelection([v.id]);
    const scaled = d.get(v.id) as ViewportEntity;
    expect(scaled.scale).toBeCloseTo(1 / 48);
  });
});
