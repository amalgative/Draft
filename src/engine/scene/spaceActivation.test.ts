import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "./entity";
import { MODEL_SPACE, PAPER_SIZES, makeViewportFields } from "./layout";
import { viewportViewOf } from "../render/viewportProjection";
import { drawEntities } from "../render/entityRenderer";
import { defaultLayers } from "./layer";
import { historyFor } from "../commands/historyFor";
import { ModifyEntitiesCommand } from "../commands/entityCommands";
import { pt } from "../geometry/vec";

/**
 * §9's SPACE ACTIVATION, at the level where it is a fact about the drawing:
 * which space a command writes into, and which space the pane draws.
 *
 * The whole feature is one divergence — "commands and coordinates operate on the
 * model while the sheet stays visible" — so every assertion here is a pair. A
 * test that only checked the edit space would pass just as well against a
 * `setActiveSpace(MODEL_SPACE)`, which is the thing this is NOT.
 */

/** A sheet with two windows of DIFFERENT sizes, and a line in each space. */
function sheet() {
  const d = new Drawing("d", "D");
  d.setLayers(defaultLayers());
  const layout = d.addLayout("Plan", PAPER_SIZES["ARCH-D"].size);

  // In MODEL space, before the sheet is current.
  const modelLine = makeLine(d.nextId(), pt(0, 0), pt(100, 40), d.activeLayer);
  d.add(modelLine);

  d.setActiveSpace(layout.id);

  // ⚠ The two windows OVERLAP, and are different sizes. A fixture with
  // disjoint windows cannot tell "the smallest containing one" from "the first
  // one found", and a fixture with equal ones cannot either.
  const big: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(12, 8), 20, 12, { target: pt(50, 20), scale: 1 / 4 }),
  };
  const small: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(8, 6), 4, 3, { target: pt(10, 5), scale: 1 / 2 }),
  };
  d.add(big);
  d.add(small);

  // And the sheet's own geometry — a title-block line.
  const paperLine = makeLine(d.nextId(), pt(0, 0), pt(30, 0), d.activeLayer);
  d.add(paperLine);

  return { d, layout, big, small, modelLine, paperLine };
}

describe("what activation changes, and what it must not", () => {
  test("the EDIT space becomes the model while the DISPLAY space stays the sheet", () => {
    const { d, layout, big, modelLine, paperLine } = sheet();

    // Paper space: commands see the sheet.
    expect(d.activeSpace).toBe(layout.id);
    expect([...d.all()].map((e) => e.id)).toContain(paperLine.id);
    expect([...d.all()].map((e) => e.id)).not.toContain(modelLine.id);

    expect(d.activateViewport(big.id)).toBe(true);

    // Commands now see the MODEL...
    expect([...d.all()].map((e) => e.id)).toContain(modelLine.id);
    expect([...d.all()].map((e) => e.id)).not.toContain(paperLine.id);
    // ...and the pane still draws the SHEET. This is the pair: without it,
    // activation would be indistinguishable from switching to model space.
    expect(d.activeSpace).toBe(layout.id);
    const everywhere = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
    const displayed = d.queryDisplayVisible(everywhere).map((e) => e.id);
    expect(displayed).toContain(paperLine.id);
    expect(displayed).toContain(big.id);
    expect(displayed).not.toContain(modelLine.id);
  });

  test("a PICK inside the activated viewport finds model geometry, not the sheet", () => {
    const { d, big, modelLine, paperLine } = sheet();
    // Two points, each on exactly ONE of the lines — asserted BOTH ways round,
    // because "the model line is found" alone would also pass against a pick
    // that searched every space at once.
    const onPaper = pt(1, 0);
    const onModel = pt(50, 20);

    expect(d.pick(onPaper, 0.2)?.id).toBe(paperLine.id);
    expect(d.pick(onModel, 0.2)).toBeNull();

    d.activateViewport(big.id);
    expect(d.pick(onModel, 0.2)?.id).toBe(modelLine.id);
    expect(d.pick(onPaper, 0.2)).toBeNull();
  });

  test("the SELECTION is the model's, and the sheet's is waiting when you leave", () => {
    const { d, big, modelLine, paperLine } = sheet();
    d.setSelection([paperLine.id]);
    d.activateViewport(big.id);
    // Not merely "not the paper line": the model's own selection is empty and
    // separate, which is what makes the sheet locked rather than hidden.
    expect([...d.selected]).toEqual([]);
    d.setSelection([modelLine.id]);
    expect([...d.selected]).toEqual([modelLine.id]);
    d.deactivateViewport();
    expect([...d.selected]).toEqual([paperLine.id]);
  });

  test("a new entity is COMMITTED to the model, not to the sheet", () => {
    const { d, layout, big } = sheet();
    d.activateViewport(big.id);
    const wall = makeLine(d.nextId(), pt(200, 200), pt(210, 200), d.activeLayer);
    d.add(wall);
    expect(d.modelSpace().get(wall.id)).toBeDefined();
    expect(layout.space.get(wall.id)).toBeUndefined();
  });
});

describe("what activation REFUSES, and why", () => {
  test("a DIRECTED viewport cannot be activated — it draws linework, not entities", () => {
    const { d, big } = sheet();
    // §9: "a directed viewport draws LINEWORK, not entities". There is nothing
    // in that window to pick, and a click in it is a point in the view's own
    // frame that no 2D camera can turn back into a model coordinate.
    d.replace({ ...big, view: viewportViewOf(0, 0) });
    expect(d.activateViewport(big.id)).toBe(false);
    expect(d.activeViewport).toBeNull();

    // And the SAME window, returned to a plan, is accepted — so the refusal is
    // about the view and not about this viewport.
    d.replace({ ...big });
    expect(d.activateViewport(big.id)).toBe(true);
  });

  test("a viewport that is OFF cannot be activated", () => {
    const { d, big } = sheet();
    d.replace({ ...big, on: false });
    expect(d.activateViewport(big.id)).toBe(false);
  });

  test("model space has no windows to activate, and a stray id is refused", () => {
    const { d, big, modelLine } = sheet();
    d.setActiveSpace(MODEL_SPACE);
    expect(d.activateViewport(big.id)).toBe(false);

    d.setActiveSpace(d.layouts()[0].id);
    expect(d.activateViewport(modelLine.id)).toBe(false);
    expect(d.activateViewport("nosuchid")).toBe(false);
  });

  test("a viewport that is IN model space is still refused", () => {
    // ⚠ Not reachable through MVIEW, which refuses in model space — but a file
    // can be hand-edited or imported, and this is the case that makes the
    // "current space is a layout" guard load-bearing rather than defensive.
    // Without it, `displaySpace` would find this window, activation would take,
    // and model space would be "activated through" a window inside itself.
    const { d } = sheet();
    d.setActiveSpace(MODEL_SPACE);
    const stray: ViewportEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(0, 0), 8, 6, { target: pt(0, 0), scale: 1 }),
    };
    d.add(stray);
    expect(d.modelSpace().get(stray.id)).toBeDefined();
    expect(d.activateViewport(stray.id)).toBe(false);
    expect(d.activeViewport).toBeNull();
  });
});

describe("what ENDS an activation", () => {
  test("leaving the sheet leaves the window in it", () => {
    const { d, layout, big } = sheet();
    d.activateViewport(big.id);
    d.setActiveSpace(MODEL_SPACE);
    expect(d.activeViewport).toBeNull();

    // Coming back does NOT resume it: an activation is a place the drafter is,
    // not a property of the sheet.
    d.setActiveSpace(layout.id);
    expect(d.activeViewport).toBeNull();
  });

  test("deleting the sheet ends it", () => {
    const { d, layout, big } = sheet();
    d.activateViewport(big.id);
    d.deleteLayout(layout.id);
    expect(d.activeViewport).toBeNull();
    expect(d.activeSpace).toBe(MODEL_SPACE);
  });

  test("a viewport turned off UNDER an activation stops resolving", () => {
    const { d, big } = sheet();
    d.activateViewport(big.id);
    expect(d.activeViewportEntity()?.id).toBe(big.id);
    // Resolved on read, the way `selected` is filtered on read: the pane must
    // not go on picking in a window that has stopped showing the model.
    d.replace({ ...big, on: false });
    expect(d.activeViewportEntity()).toBeNull();
  });
});

/**
 * "The sheet stays visible" — asserted through the RENDERER, because that
 * sentence is a claim about what is painted and nothing else can check it.
 *
 * A recording context, on `dimensionRenderer.test.ts`'s pattern. What is
 * asserted is where the strokes LAND: the title block through the paper camera
 * and the model through the window's, in the same pass, which is the whole of
 * what activation has to preserve.
 */
type Op = { op: string; args: number[]; lineWidth: number };

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    canvas: { width: 800, height: 600 },
    measureText: (s: string) => ({ width: s.length }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  for (const op of [
    "save",
    "restore",
    "translate",
    "rotate",
    "scale",
    "transform",
    "beginPath",
    "moveTo",
    "lineTo",
    "closePath",
    "arc",
    "ellipse",
    "rect",
    "clip",
    "fill",
    "stroke",
    "fillText",
    "strokeText",
    "fillRect",
    "strokeRect",
    "clearRect",
    "setLineDash",
    "bezierCurveTo",
    "quadraticCurveTo",
  ]) {
    ctx[op] = (...args: number[]) =>
      void ops.push({ op, args, lineWidth: ctx.lineWidth as number });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe("the sheet stays visible (spec.md §9)", () => {
  // ⚠ Not the identity camera. At scale 1 with no offset, paper coordinates and
  // screen pixels are the same numbers up to a sign, and a stroke drawn through
  // the wrong camera could land where the right one would.
  const paperCam = { scale: 4, offsetX: 100, offsetY: 200 };
  const everywhere = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
  const colors = { defaultStroke: "#fff", selection: "#0af", grip: "#0af", gripHot: "#f00", gripHover: "#f00" };

  /** Did a stroke pass through this screen point? */
  const reached = (ops: Op[], x: number, y: number) =>
    ops.some(
      (o) =>
        (o.op === "moveTo" || o.op === "lineTo") &&
        Math.abs(o.args[0] - x) < 0.5 &&
        Math.abs(o.args[1] - y) < 0.5,
    );

  test("the title block is still painted while the model is being edited", () => {
    const { d, big } = sheet();
    d.activateViewport(big.id);
    const { ctx, ops } = recordingContext();
    drawEntities(ctx, paperCam, d, everywhere, colors);

    // The sheet's line, (0,0)–(30,0) in paper units, through the PAPER camera.
    expect(reached(ops, 100, 200)).toBe(true);
    expect(reached(ops, 220, 200)).toBe(true);

    // And the model's line, (0,0)–(100,40), through the WINDOW's camera: the
    // paper camera at 4 px/unit times a 1:4 plot scale is 1 px per model unit,
    // with the target (50,20) landing at the window's centre (148,168).
    expect(reached(ops, 198, 148)).toBe(true);

    // Both frames are drawn — the window is part of the sheet, not a hole in it.
    // ⚠ Located rather than counted: §9's boundary made the frame a PATH rather
    // than a `strokeRect`, and a count would have been a test of which canvas
    // call the renderer happens to use.
    expect(reached(ops, 108, 192)).toBe(true); // `big`'s corner, paper (2, 2)
    expect(reached(ops, 124, 182)).toBe(true); // `small`'s, paper (6, 4.5)
  });

  test("the ACTIVE window's frame is drawn heavier than the others", () => {
    const { d, big, small } = sheet();
    const heavy = (ops: Op[]) =>
      ops.filter((o) => o.op === "stroke" && o.lineWidth === 3).length;

    const { ctx: c1, ops: before } = recordingContext();
    drawEntities(c1, paperCam, d, everywhere, colors);
    // In paper space NOTHING is heavy, so the difference below is the
    // activation and not the fixture.
    expect(heavy(before)).toBe(0);

    d.activateViewport(big.id);
    const { ctx, ops } = recordingContext();
    drawEntities(ctx, paperCam, d, everywhere, colors);
    // Exactly ONE of the two: a heavier frame marking both would say nothing
    // about which window a click goes into.
    expect(heavy(ops)).toBe(1);
    expect(small.id).not.toBe(big.id);
  });
});

describe("reaching the SHEET while the model is being edited", () => {
  test("`get` finds a viewport by id even though the edit space is the model", () => {
    // ⚠ Found by DRIVING. `get` was `current ?? model`, and with a viewport
    // activated the edit space IS model space — so a sheet entity was
    // unreachable by id, and the one most obviously wanted is the active
    // viewport itself.
    const { d, big } = sheet();
    d.activateViewport(big.id);
    expect(d.get(big.id)?.id).toBe(big.id);
  });

  test("...so MODIFYING it edits the sheet's copy rather than adding one to the model", () => {
    // The consequence, and the reason the lookup matters: `ModifyEntitiesCommand`
    // asks `get` whether an entity exists to decide between `replace` and `add`.
    // Answered "no", it ADDED a second viewport into the model and left the
    // sheet's untouched — which looks exactly like the edit doing nothing.
    const { d, layout, big } = sheet();
    d.activateViewport(big.id);

    const before = d.modelSpace().count;
    historyFor(d).execute(
      new ModifyEntitiesCommand(d, [big], [{ ...big, locked: true }], "Lock viewport"),
    );

    const after = layout.space.get(big.id);
    expect(after?.type === "viewport" && after.locked).toBe(true);
    expect(d.modelSpace().count).toBe(before);
    expect(d.modelSpace().get(big.id)).toBeUndefined();
  });
});

describe("re-aiming a window (spec.md §9's pan and zoom inside one)", () => {
  test("writes the target and the scale, and NOT into model space", () => {
    const { d, layout, big } = sheet();
    d.activateViewport(big.id);
    expect(d.setViewportWindow(big.id, pt(300, 90), 1 / 8)).toBe(true);

    const after = layout.space.get(big.id);
    expect(after?.type === "viewport" && after.target).toEqual({ x: 300, y: 90 });
    expect(after?.type === "viewport" && after.scale).toBe(1 / 8);
    // ⚠ The trap this asserts against: with a viewport activated `current` is
    // model space, so a write routed through `replace` would move the window
    // OUT of the sheet and into the model.
    expect(d.modelSpace().get(big.id)).toBeUndefined();
  });

  test("a LOCKED viewport refuses — VPLOCK's first behaviour", () => {
    const { d, layout, big } = sheet();
    d.replace({ ...big, locked: true });
    d.activateViewport(big.id);
    expect(d.setViewportWindow(big.id, pt(300, 90), 1 / 8)).toBe(false);

    const after = layout.space.get(big.id);
    // Unmoved in BOTH fields: a refusal that still wrote the target would be a
    // sheet whose framing drifted while its scale held.
    expect(after?.type === "viewport" && after.target).toEqual({ x: 50, y: 20 });
    expect(after?.type === "viewport" && after.scale).toBe(1 / 4);
  });

  test("a scale of zero or less is refused rather than stored", () => {
    const { d, big } = sheet();
    expect(d.setViewportWindow(big.id, pt(1, 1), 0)).toBe(false);
    expect(d.setViewportWindow(big.id, pt(1, 1), -1 / 48)).toBe(false);
  });
});
