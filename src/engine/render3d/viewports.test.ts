import { describe, expect, it, beforeEach } from "vitest";
import {
  DEFAULT_ARRANGEMENT,
  VPORT_ARRANGEMENTS,
  ucsForPane,
  vportLayout,
  type Quadrant,
} from "./viewports";
import {
  MAIN_3D_PANE,
  activePane,
  currentCamera,
  openPaneCount,
  resetCurrentView,
  setActivePane,
  setCurrentView,
  setCurrentWindow,
  DRAWING_PANE,
  activeViewport,
  drawingPaneBordered,
  open2dPane,
} from "./currentView";
import { PRESET_VIEWS } from "./views";
import { isTiltedUcs, ucsFrame, WORLD_UCS } from "../scene/ucs";

/**
 * §16.18's four-up: the arrangement, the plane each pane implies, and the
 * per-pane cameras that make more than one 3D pane correct rather than merely
 * possible.
 */
const QUADRANTS: Quadrant[] = ["topLeft", "topRight", "bottomLeft", "bottomRight"];

const camera = (azimuth: number) => ({
  azimuth,
  elevation: 0,
  halfHeight: 50,
  target: { x: 0, y: 0, z: 0 },
});

describe("the arrangement (spec.md §16.18)", () => {
  it("always places the DRAWING pane and never two of anything", () => {
    // The drawing pane is the Top view and the only pane §5–§8 can draw in, so
    // a layout without it is a layout that turns the product off.
    for (const a of VPORT_ARRANGEMENTS) {
      const layout = vportLayout(a);
      const views = QUADRANTS.map((q) => layout[q]);
      expect(views).toContain("drawing");
      expect(new Set(views).size).toBe(4);
    }
  });

  it("THIRD ANGLE puts Front below the drawing pane and Right beside Front", () => {
    // The convention, and the whole reason it is the default: each view sits on
    // the side of the object it is seen from, so the three orthographic panes
    // line up as a projection rather than as a grid.
    const l = vportLayout("third-angle");
    expect(l.topLeft).toBe("drawing");
    expect(l.bottomLeft).toBe("front");
    expect(l.bottomRight).toBe("right");
  });

  it("FIRST ANGLE is the mirror of that rule, not a shuffle", () => {
    // Each view sits on the side AWAY from where it is seen: Top below Front,
    // Right to the left. If this were merely a different permutation it would
    // not be worth a setting.
    const l = vportLayout("first-angle");
    expect(l.topLeft).toBe("front");
    expect(l.bottomLeft).toBe("drawing");
    // Right ends up on the opposite side of Front from where third angle puts it.
    expect(l.topRight).toBe("right");
    expect(vportLayout("third-angle").bottomRight).toBe("right");
  });

  it("defaults to third angle", () => {
    expect(DEFAULT_ARRANGEMENT).toBe("third-angle");
    expect(vportLayout(DEFAULT_ARRANGEMENT)).toEqual(vportLayout("third-angle"));
  });
});

describe("the plane a pane implies", () => {
  it("gives the drawing pane the WORLD frame", () => {
    expect(ucsForPane("drawing")).toEqual(WORLD_UCS);
    expect(isTiltedUcs(ucsForPane("drawing")!)).toBe(false);
  });

  it("gives FRONT a vertical plane whose in-plane Y is world +Z", () => {
    // This is what makes drawing in the Front pane produce an ELEVATION, which
    // is the whole reason the pane is worth clicking into. Checking the FRAME
    // rather than the normal, because the normal alone does not say which way is
    // up in the plane and that is the half a drafter feels.
    const u = ucsForPane("front")!;
    expect(isTiltedUcs(u)).toBe(true);
    const f = ucsFrame(u);
    expect(f.x.x).toBeCloseTo(1, 9);
    expect(f.y.z).toBeCloseTo(1, 9);
  });

  it("gives RIGHT a vertical plane at a right angle to FRONT", () => {
    const r = ucsFrame(ucsForPane("right")!);
    const f = ucsFrame(ucsForPane("front")!);
    // In-plane Y is world +Z for both — an elevation is upright either way.
    expect(r.y.z).toBeCloseTo(1, 9);
    // And their in-plane X axes are perpendicular, which is what makes them two
    // different elevations rather than the same one twice.
    expect(r.x.x * f.x.x + r.x.y * f.x.y + r.x.z * f.x.z).toBeCloseTo(0, 9);
  });

  it("gives an ISOMETRIC pane NO plane", () => {
    // An isometric view is not a plane and has no honest answer. Guessing one
    // would change what a typed coordinate means for a reason the drafter could
    // not see.
    expect(ucsForPane("se")).toBeNull();
    expect(ucsForPane("sw")).toBeNull();
    expect(ucsForPane("ne")).toBeNull();
    expect(ucsForPane("nw")).toBeNull();
  });

  it("gives BOTTOM the world plane rather than a mirrored one", () => {
    // A frame whose normal pointed down would mirror everything typed into it.
    expect(ucsForPane("bottom")).toEqual(WORLD_UCS);
  });
});

describe("per-pane cameras (spec.md §16.18)", () => {
  beforeEach(() => resetCurrentView());

  it("keeps each pane's camera apart", () => {
    setCurrentView(camera(PRESET_VIEWS.front.azimuth), "a");
    setCurrentView(camera(PRESET_VIEWS.right.azimuth), "b");
    expect(openPaneCount()).toBe(2);

    setActivePane("a");
    expect(currentCamera().azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
    setActivePane("b");
    expect(currentCamera().azimuth).toBeCloseTo(PRESET_VIEWS.right.azimuth, 9);
  });

  it("does NOT let the last pane to repaint win", () => {
    // The failure the map exists to prevent, and it is not a loud one: with one
    // slot, whichever pane drew last would answer for VIEW Save and FLATSHOT,
    // producing a plausible camera from the wrong view.
    setCurrentView(camera(PRESET_VIEWS.front.azimuth), "a");
    setActivePane("a");
    // Another pane repaints — which happens on every orbit, resize and repaint.
    setCurrentView(camera(PRESET_VIEWS.right.azimuth), "b");
    expect(currentCamera().azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
  });

  it("makes the FIRST pane active without a click", () => {
    // A drafter who opens one pane and saves a view must not have to click it
    // first, which is the single-pane case and by far the common one.
    setCurrentView(camera(1), MAIN_3D_PANE);
    expect(activePane()).toBe(MAIN_3D_PANE);
    expect(currentCamera().azimuth).toBeCloseTo(1, 9);
  });

  it("forgets a pane that closes, and stops calling it active", () => {
    setCurrentView(camera(1), "a");
    setActivePane("a");
    setCurrentView(null, "a");
    expect(openPaneCount()).toBe(0);
    expect(activePane()).toBeNull();
  });

  it("falls back to ANY open pane when none has been clicked", () => {
    setCurrentView(camera(PRESET_VIEWS.front.azimuth), "a");
    setActivePane("gone");
    expect(activePane()).toBeNull();
    // Still a 3D camera rather than the 2D window: a pane IS open.
    expect(currentCamera().azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
  });

  it("⚠⚠ the 2D pane can be the ACTIVE VIEWPORT — and then the record is its window (decided 2026-10-06)", () => {
    const close2d = open2dPane("plan");
    try {
      setCurrentView(camera(PRESET_VIEWS.front.azimuth), "view3d:bottomLeft", "plan");
      setActivePane("view3d:bottomLeft", "plan");
      setCurrentWindow({ centre: { x: 3, y: 4 }, halfHeight: 21 });
      setActivePane(DRAWING_PANE, "plan");
      expect(activeViewport("plan")).toBe(DRAWING_PANE);
      expect(drawingPaneBordered("plan")).toBe(true);
      const c = currentCamera("plan");
      expect(c.azimuth).toBeCloseTo(PRESET_VIEWS.top.azimuth, 9);
      expect(c.halfHeight).toBe(21);
      // ⚠ VS still acts on a 3D pane: the 2D pane has no visual style.
      expect(activePane()).toBe("view3d:bottomLeft");
    } finally {
      close2d();
    }
  });

  it("⚠ a 2D pane that is no longer MOUNTED cannot stay active — the 3D pane takes it", () => {
    const close2d = open2dPane("plan");
    setCurrentView(camera(1), "drawing3d:plan", "plan");
    setActivePane(DRAWING_PANE, "plan");
    expect(activeViewport("plan")).toBe(DRAWING_PANE);
    close2d();
    expect(activeViewport("plan")).toBe("drawing3d:plan");
  });

  it("⚠ ALONE, the 2D pane draws no border — a frame round the only pane is noise", () => {
    const close2d = open2dPane("solo");
    try {
      setActivePane(DRAWING_PANE, "solo");
      expect(activeViewport("solo")).toBe(DRAWING_PANE);
      expect(drawingPaneBordered("solo")).toBe(false);
    } finally {
      close2d();
    }
  });

  it("⚠ each drawing has its own: choosing the 2D pane in one leaves another's 3D pane active", () => {
    const closeA = open2dPane("a-doc");
    const closeB = open2dPane("b-doc");
    try {
      setCurrentView(camera(1), "view3d:topRight", "a-doc");
      setCurrentView(camera(2), "corner3d:b-doc", "b-doc");
      setActivePane(DRAWING_PANE, "a-doc");
      setActivePane("corner3d:b-doc", "b-doc");
      expect(activeViewport("a-doc")).toBe(DRAWING_PANE);
      expect(activeViewport("b-doc")).toBe("corner3d:b-doc");
    } finally {
      closeA();
      closeB();
    }
  });

  it("falls back to the 2D WINDOW when no 3D pane is open at all", () => {
    // §16.4's rule, unchanged: the 2D pane is a top view of the same world, so
    // it needs no direction of its own.
    setCurrentWindow({ centre: { x: 5, y: 7 }, halfHeight: 42 });
    const c = currentCamera();
    expect(c.halfHeight).toBe(42);
    expect(c.target.x).toBe(5);
    expect(c.azimuth).toBeCloseTo(PRESET_VIEWS.top.azimuth, 9);
  });
});
