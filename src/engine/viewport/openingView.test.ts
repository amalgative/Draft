import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { MODEL_SPACE, PAPER_SIZES } from "../scene/layout";
import { deserialize, serialize } from "../../io/amdr";
import { fitBounds, initialCamera, pan, viewWindow, windowCamera, zoomAt } from "./camera";
import { NEW_DRAWING_SCALE, OpeningView, openingCamera, openingFor } from "./openingView";

/**
 * The ruling, 2026-10-02: **reopen the saved view**, as other CAD programs do.
 *
 * ⚠⚠ **What this file reaches, and what it cannot.** `DrawingView` is the
 * component that applies the camera, and there is no component-render harness
 * in this repository, so the pane's WIRING — calling `refresh` from its
 * subscription, `settle` from its ResizeObserver and `record` from `applyView`
 * — is not executable here. Everything it DECIDES is in `openingView.ts` and is
 * asserted below: which view a drawing opens on, the camera that view gives a
 * pane, that it holds through placeholder sizes until the drafter moves, and
 * that what is recorded is what the next SAVE writes — without the drawing ever
 * being marked modified by being looked at.
 */

/** A drawing far from the origin — the case the ruling was about. */
function building(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makeLine("a", pt(5000, 3000), pt(5400, 3000), d.activeLayer));
  d.add(makeLine("b", pt(5000, 3000), pt(5000, 3200), d.activeLayer));
  d.markSaved();
  return d;
}

/** SAVE then OPEN, the way both go: `serialize`, `deserialize`, `adoptFrom`. */
function reopened(d: Drawing): Drawing {
  const into = new Drawing("opened", "OPENED");
  into.adoptFrom(deserialize(JSON.parse(JSON.stringify(serialize(d))), into.id).drawing);
  into.markSaved();
  return into;
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

describe("⛔⛔ which view a drawing opens on", () => {
  it("⛔ the saved view, when it was taken on the space the drawing opens on", () => {
    const d = building();
    d.savedView = { space: MODEL_SPACE, centre: { x: 5100, y: 3050 }, halfHeight: 60 };
    expect(openingFor(d)).toEqual({ kind: "saved", centre: { x: 5100, y: 3050 }, halfHeight: 60 });
  });

  it("⛔⛔ the EXTENTS when there is no saved view — an older file, or an import", () => {
    const d = building();
    expect(d.savedView).toBeNull();
    const o = openingFor(d);
    expect(o.kind, "a drawing with no saved view opened on the origin — looking empty").toBe("extents");
    expect(o.kind === "extents" && o.bounds).toEqual(d.extents());
  });

  it("⛔ the origin for a brand-new empty drawing, exactly as before", () => {
    const d = new Drawing("d", "D");
    expect(openingFor(d)).toEqual({ kind: "origin" });
    expect(openingCamera(openingFor(d), 800, 600)).toEqual(initialCamera(800, 600, 40));
    expect(NEW_DRAWING_SCALE).toBe(40);
  });

  it("⚠⚠ a view of a SHEET is not applied to the model — that space's extents instead", () => {
    const d = building();
    const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-C"].size);
    d.savedView = { space: sheet.id, centre: { x: 12, y: 9 }, halfHeight: 10 };
    expect(d.activeSpace).toBe(MODEL_SPACE);
    expect(openingFor(d).kind).toBe("extents");
    d.setActiveSpace(sheet.id);
    expect(openingFor(d).kind).toBe("saved");
  });
});

describe("the camera an opening gives a pane", () => {
  it("⛔ a saved view frames the same WINDOW at any pane size — centre and height", () => {
    const o = { kind: "saved", centre: { x: 5100, y: 3050 }, halfHeight: 60 } as const;
    for (const [w, h] of [[800, 600], [1920, 1080], [300, 900]] as const) {
      const shown = viewWindow(openingCamera(o, w, h), w, h);
      expect(near(shown.centre.x, 5100) && near(shown.centre.y, 3050), `${w}x${h}`).toBe(true);
      expect(near(shown.halfHeight, 60), `${w}x${h}`).toBe(true);
    }
  });

  it("⚠ the extents fallback is ZOOM Extents' own fit", () => {
    const d = building();
    const b = d.extents()!;
    expect(openingCamera(openingFor(d), 800, 600)).toEqual(
      fitBounds(initialCamera(800, 600, 40), b, 800, 600),
    );
    // And it puts the building ON SCREEN, which the origin did not.
    const seen = viewWindow(openingCamera(openingFor(d), 800, 600), 800, 600);
    expect(near(seen.centre.x, 5200) && near(seen.centre.y, 3100)).toBe(true);
  });
});

describe("⛔⛔ one pane, opening a drawing and following the drafter", () => {
  it("⛔ frames whatever is there at mount — once", () => {
    const d = building();
    const pane = new OpeningView(d);
    expect(pane.refresh(), "a pane mounted on a drawing never framed it").toBe(true);
    expect(pane.refresh(), "a second refresh with nothing new re-framed").toBe(false);
    expect(pane.current.kind).toBe("extents");
  });

  it("⛔⛔ re-frames when OPEN pours new contents in — the tab is minted BEFORE the file is read", () => {
    const blank = new Drawing("d", "D");
    const pane = new OpeningView(blank);
    pane.refresh();
    expect(pane.current.kind, "the blank tab").toBe("origin");

    const source = building();
    source.savedView = { space: MODEL_SPACE, centre: { x: 5100, y: 3050 }, halfHeight: 60 };
    blank.adoptFrom(deserialize(JSON.parse(JSON.stringify(serialize(source))), blank.id).drawing);
    expect(pane.refresh(), "adoptFrom did not tell the pane to look again").toBe(true);
    expect(pane.current).toEqual({ kind: "saved", centre: { x: 5100, y: 3050 }, halfHeight: 60 });
  });

  it("⛔ re-applies the opening on every resize until the camera is MOVED", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    // dockview's placeholder size first, then the real one: both framed.
    expect(pane.settle(40, 30)).toEqual(openingCamera(pane.current, 40, 30));
    expect(pane.settle(1200, 800)).toEqual(openingCamera(pane.current, 1200, 800));
    // A hidden panel has no size, and a window fitted into no pixels is no camera.
    expect(pane.settle(0, 0)).toBeNull();
    pane.moved = true;
    expect(pane.settle(1200, 800), "a resize threw away the drafter's own view").toBeNull();
  });

  it("⚠⚠ the opening is DECIDED at the opening — a line drawn later does not turn a resize into ZOOM Extents", () => {
    const d = new Drawing("d", "D");
    const pane = new OpeningView(d);
    pane.refresh();
    d.add(makeLine("far", pt(9000, 9000), pt(9100, 9000), d.activeLayer));
    expect(pane.refresh()).toBe(false);
    expect(pane.settle(800, 600)).toEqual(initialCamera(800, 600, 40));
  });

  it("⛔⛔ records nothing until MOVED — the fallback must not become a saved view", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    pane.record(pane.settle(40, 30)!, 40, 30);
    expect(d.savedView, "a placeholder framing was recorded as the drafter's view").toBeNull();
  });

  it("⛔⛔ records what the pane SHOWS once moved, on the space it shows", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    const cam = zoomAt(pan(pane.settle(800, 600)!, 100, -50), 400, 300, 2);
    pane.moved = true;
    pane.record(cam, 800, 600);
    expect(d.savedView).toEqual({ space: MODEL_SPACE, ...viewWindow(cam, 800, 600) });
    // Without a size there is nothing to measure, and the last view stands.
    const before = d.savedView;
    pane.record(initialCamera(1, 1), 0, 0);
    expect(d.savedView).toEqual(before);
  });
});

describe("⛔⛔ LOOKING IS NOT EDITING — the drawing never asks to be saved for a pan", () => {
  it("⛔⛔ recording a view does not mark the drawing modified", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    pane.moved = true;
    pane.record(windowCamera({ x: 1, y: 2 }, 30, 800, 600), 800, 600);
    expect(d.savedView, "the case is vacuous — nothing was recorded").not.toBeNull();
    expect(d.modified, "panning marked the drawing unsaved").toBe(false);
  });

  it("⚠ and tells no subscriber — a pan frame must not re-run every listener of the drawing", () => {
    const d = building();
    let told = 0;
    d.subscribe(() => told++);
    d.savedView = { space: MODEL_SPACE, centre: { x: 0, y: 0 }, halfHeight: 5 };
    expect(told).toBe(0);
  });

  it("⛔⛔ a drawing that was only OPENED is not modified, whichever opening it got", () => {
    const withView = building();
    withView.savedView = { space: MODEL_SPACE, centre: { x: 5100, y: 3050 }, halfHeight: 60 };
    for (const d of [reopened(withView), reopened(building())]) {
      const pane = new OpeningView(d);
      pane.refresh();
      pane.settle(1200, 800);
      pane.record(pane.settle(1200, 800) ?? initialCamera(1, 1), 1200, 800);
      expect(d.modified).toBe(false);
    }
  });
});

describe("⛔⛔ SAVE, then OPEN: the drafter's view comes back", () => {
  it("⛔⛔ the view a pane recorded is the view the reopened drawing's pane opens on", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    const cam = zoomAt(pan(pane.settle(1000, 700)!, -220, 130), 500, 350, 3.5);
    pane.moved = true;
    pane.record(cam, 1000, 700);

    const back = reopened(d);
    expect(back.savedView, "SAVE or OPEN dropped the view").toEqual(d.savedView);
    const next = new OpeningView(back);
    next.refresh();
    expect(next.current.kind).toBe("saved");
    // The SAME window, on a pane the same size — and the same height on another.
    const same = viewWindow(next.settle(1000, 700)!, 1000, 700);
    const was = viewWindow(cam, 1000, 700);
    expect(near(same.centre.x, was.centre.x) && near(same.centre.y, was.centre.y)).toBe(true);
    expect(near(same.halfHeight, was.halfHeight)).toBe(true);
    const tall = viewWindow(next.settle(600, 900)!, 600, 900);
    expect(near(tall.halfHeight, was.halfHeight)).toBe(true);
  });

  it("⚠ a drawing nobody moved writes no view — and reopens on its extents again", () => {
    const d = building();
    const pane = new OpeningView(d);
    pane.refresh();
    pane.settle(800, 600);
    const dto = serialize(d) as Record<string, unknown>;
    expect(dto).not.toHaveProperty("savedView");
    expect(openingFor(reopened(d)).kind).toBe("extents");
  });

  it("⚠ adopting a file without a view CLEARS the old contents' view", () => {
    const tab = building();
    tab.savedView = { space: MODEL_SPACE, centre: { x: 1, y: 1 }, halfHeight: 1 };
    tab.adoptFrom(deserialize(JSON.parse(JSON.stringify(serialize(building()))), tab.id).drawing);
    expect(tab.savedView).toBeNull();
  });
});

describe("⚠ a view the file cannot honour costs the view, never the drawing", () => {
  const withView = (savedView: unknown) => {
    const dto = serialize(building()) as unknown as Record<string, unknown>;
    dto.savedView = savedView;
    return deserialize(dto, "x").drawing;
  };

  it("⚠ malformed, or with no height, reads as absent — and the drawing opens on its extents", () => {
    for (const bad of [
      { space: MODEL_SPACE, centre: { x: 1 }, halfHeight: 5 },
      { space: MODEL_SPACE, centre: { x: 1, y: 2 }, halfHeight: 0 },
      { space: MODEL_SPACE, centre: { x: 1, y: 2 }, halfHeight: -3 },
      "north",
    ]) {
      const d = withView(bad);
      expect(d.savedView, JSON.stringify(bad)).toBeNull();
      expect(d.count).toBe(2);
      expect(openingFor(d).kind).toBe("extents");
    }
  });

  it("⚠ THE CONTROL: a well-formed view is read", () => {
    const d = withView({ space: MODEL_SPACE, centre: { x: 1, y: 2 }, halfHeight: 3 });
    expect(d.savedView).toEqual({ space: MODEL_SPACE, centre: { x: 1, y: 2 }, halfHeight: 3 });
  });
});
