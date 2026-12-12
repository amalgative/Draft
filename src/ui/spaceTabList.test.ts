import { describe, expect, it } from "vitest";
import { spaceTabs } from "./spaceTabList";
import { addSheet, nextSheetName, setSpace } from "../commands/layout/spaces";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../engine/scene/entity";
import { MODEL_SPACE, PAPER_SIZES, makeViewportFields } from "../engine/scene/layout";
import { pt } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";

/**
 * §9's MODEL and SHEET tabs (spec.md §9, §11.4).
 *
 * ⚠ **Paper space was complete and had no visible surface.** Layouts, viewports,
 * per-viewport scales and cameras, layer overrides, PAGESETUP and plotting were
 * all built, and the only door to any of it was knowing `LAYOUT Set` exists —
 * `drawing.layouts()` had exactly one reader in the entire UI. What is asserted
 * here is the ORDER, which tab is current, and that a click does what the COMMAND
 * does rather than something of its own.
 */

function withSheets() {
  const d = new Drawing("d1", "D");
  d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size);
  d.addLayout("A-102", PAPER_SIZES["ARCH-D"].size);
  return d;
}

describe("the tabs", () => {
  it("puts MODEL first, then the sheets", () => {
    expect(spaceTabs(withSheets()).map((t) => t.label)).toEqual(["Model", "A-101", "A-102"]);
  });

  it("⚠ keeps the drawing's own order, NOT alphabetical", () => {
    // A set of drawings is issued in the order it was made. Alphabetical would
    // also put "Sheet 10" between "Sheet 1" and "Sheet 2".
    const d = new Drawing("d2", "D");
    d.addLayout("Z-999", PAPER_SIZES["ARCH-D"].size);
    d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size);
    expect(spaceTabs(d).map((t) => t.label)).toEqual(["Model", "Z-999", "A-101"]);
  });

  it("marks exactly one tab active, and follows the drawing", () => {
    const d = withSheets();
    const active = (x: Drawing) => spaceTabs(x).filter((t) => t.active).map((t) => t.label);
    expect(active(d)).toEqual(["Model"]);

    d.setActiveSpace(d.layoutByName("A-102")!.id);
    expect(active(d)).toEqual(["A-102"]);
  });

  it("model space is not closable and a sheet is", () => {
    // The model is not a sheet, it is the drawing. ⚠ The LAST sheet IS closable,
    // deliberately: §13.1a's plot commands make one when there are none, so a
    // drawing with no sheets is a state the app recovers from by itself.
    const tabs = spaceTabs(withSheets());
    expect(tabs[0].closable).toBe(false);
    expect(tabs.slice(1).every((t) => t.closable)).toBe(true);
  });

  it("shows a drawing with no sheets as just Model", () => {
    expect(spaceTabs(new Drawing("d3", "D")).map((t) => t.label)).toEqual(["Model"]);
  });
});

describe("what a click runs — the same function `LAYOUT Set` runs", () => {
  it("makes the space current AND asks for a re-frame", () => {
    // ⚠ The zoom extents is not decoration: a sheet is drawn in paper units
    // around the origin and the model may be anywhere, so switching without
    // re-framing lands on empty canvas often enough to read as a blank sheet.
    // A strip calling `setActiveSpace` itself would drop exactly this.
    const d = withSheets();
    const seen: string[] = [];
    const off = bus.on("view:command", (c) => seen.push(c));

    const message = setSpace(d, d.layoutByName("A-101")!.id);
    expect(d.activeSpace).toBe(d.layoutByName("A-101")!.id);
    expect(message).toMatch(/"A-101" is current/);
    expect(seen).toEqual(["extents"]);

    expect(setSpace(d, MODEL_SPACE)).toMatch(/Model space is current/);
    expect(d.activeSpace).toBe(MODEL_SPACE);
    off();
  });

  it("says so rather than throwing when the space has gone", () => {
    const d = withSheets();
    const id = d.layoutByName("A-101")!.id;
    d.deleteLayout(id);
    expect(setSpace(d, id)).toMatch(/no longer exists/);
  });
});

describe("ZOOM EXTENTS on a sheet frames the PAPER", () => {
  it("frames an EMPTY sheet, which has nothing else to frame", () => {
    // ⚠ Found by driving the tabs: clicking a brand-new sheet ran an extents that
    // found nothing, left the camera on the model's and showed a page half off
    // the side of the pane. The paper is the one part of a sheet that is always
    // there, so it belongs in the extents.
    const d = new Drawing("d7", "D");
    const layout = d.addLayout("S1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    expect(d.extents()).toEqual({ minX: 0, minY: 0, maxX: 36, maxY: 24 });
  });

  it("includes geometry that hangs OFF the paper", () => {
    // A union, not a replacement: a title block drawn off the edge is exactly
    // what a drafter zooms out to find.
    const d = new Drawing("d8", "D");
    const layout = d.addLayout("S1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(-5, -2), pt(40, 30), d.activeLayer));
    expect(d.extents()).toEqual({ minX: -5, minY: -2, maxX: 40, maxY: 30 });
  });

  it("⚠ adds no paper in MODEL space, where there is none", () => {
    const d = new Drawing("d9", "D");
    d.addLayout("S1", PAPER_SIZES["ARCH-D"].size);
    expect(d.activeSpace).toBe(MODEL_SPACE);
    expect(d.extents()).toBeNull();

    d.add(makeLine(d.nextId(), pt(0, 0), pt(2, 3), d.activeLayer));
    expect(d.extents()).toEqual({ minX: 0, minY: 0, maxX: 2, maxY: 3 });
  });

  it("⚠ adds no paper through an ACTIVATED viewport, where the space is the MODEL", () => {
    // §9's activation makes `current` the model while the DISPLAY space stays the
    // layout — so the layout is still findable and the paper must not be unioned
    // in. It would put a 36 × 24 box beside a building measured in hundreds of
    // units, and ZOOM EXTENTS inside the window would frame the wrong thing.
    const d = new Drawing("d11", "D");
    const layout = d.addLayout("S1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(layout.id);
    const vp: ViewportEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(18, 12), 24, 16, { target: pt(240, 150), scale: 1 / 48 }),
    };
    d.add(vp);
    d.setActiveSpace(MODEL_SPACE);
    // ⚠ AWAY from the origin and SMALLER than the sheet, on purpose. A model that
    // contained the paper box — anything spanning 0,0 to past 36,24 — makes the
    // union a no-op, so the guard could be deleted with no test noticing. It is
    // the same trap as a fixture on the world plane.
    d.add(makeLine(d.nextId(), pt(100, 100), pt(120, 110), d.activeLayer));
    d.setActiveSpace(layout.id);

    // Sheet, not activated: the paper is in.
    expect(d.extents()!.maxX).toBe(36);

    expect(d.activateViewport(vp.id)).toBe(true);
    // Activated: the model's own extents, with no paper box anywhere in them.
    expect(d.extents()).toEqual({ minX: 100, minY: 100, maxX: 120, maxY: 110 });
  });

  it("follows the paper SIZE, so PAGESETUP changes what it frames", () => {
    const d = new Drawing("d10", "D");
    const layout = d.addLayout("S1", PAPER_SIZES["ISO_A3"].size);
    d.setActiveSpace(layout.id);
    const b = d.extents()!;
    expect(b.maxX).toBe(PAPER_SIZES["ISO_A3"].size.width);
    expect(b.maxX).not.toBe(36);
  });
});

describe("the `+` button's sheet", () => {
  it("names it past what EXISTS, not past how many there are", () => {
    // ⚠ `addLayout` returns the EXISTING layout for a name it already has, so a
    // counter based on the COUNT would make the `+` silently switch to a sheet
    // instead of adding one: with "Sheet 1" and "Sheet 3" present, a count-based
    // name is "Sheet 3".
    const d = new Drawing("d4", "D");
    d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.addLayout("Sheet 3", PAPER_SIZES["ARCH-D"].size);
    expect(nextSheetName(d)).toBe("Sheet 2");

    const added = addSheet(d);
    expect(added.name).toBe("Sheet 2");
    expect(d.layouts()).toHaveLength(3);
  });

  it("ignores case when deciding a name is taken", () => {
    const d = new Drawing("d5", "D");
    d.addLayout("SHEET 1", PAPER_SIZES["ARCH-D"].size);
    expect(nextSheetName(d)).toBe("Sheet 2");
  });

  it("makes the new sheet current, at ARCH-D", () => {
    const d = new Drawing("d6", "D");
    const layout = addSheet(d);
    expect(d.activeSpace).toBe(layout.id);
    expect(layout.paper).toEqual(PAPER_SIZES["ARCH-D"].size);
    // And it appears in the tabs without the strip being told.
    expect(spaceTabs(d).map((t) => t.label)).toEqual(["Model", "Sheet 1"]);
  });
});
