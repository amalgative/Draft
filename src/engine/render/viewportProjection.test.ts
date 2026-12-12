import { describe, expect, it } from "vitest";
import {
  plotStyleNote,
  plotsAsVectors,
  projectToViewport,
  viewportFrame,
  viewportLinework,
  viewportTargetInView,
  viewportViewOf,
} from "./viewportProjection";
import { viewportCamera } from "./layoutRenderer";
import { makeViewportFields, type ViewportEntityFields } from "../scene/layout";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../scene/entity";
import { pt } from "../geometry/vec";
import { PRESET_VIEWS } from "../render3d/views";
import { worldToScreen, type CameraState } from "../viewport/camera";

/**
 * A viewport's own CAMERA (spec.md §9's last paragraph, §16.4, §16.7).
 *
 * §9: "View direction, projection and visual style are viewport properties too,
 * set in one step by assigning a named view... A viewport that has never been
 * assigned one shows a top view, which is the only thing viewports do today."
 *
 * The claims worth locking down are the two halves of that sentence: an
 * unassigned viewport is EXACTLY what it was, and an assigned one projects — with
 * the same projection §16.14's FLATSHOT uses, since a viewport showing an
 * elevation and a flatshot of that direction must not disagree about the model.
 */

const L = "0";
const TOL = 0.01;

const plan = (): ViewportEntityFields =>
  makeViewportFields(pt(10, 8), 6, 4, { target: pt(20, 30), scale: 1 / 48 });

const front = (): ViewportEntityFields =>
  makeViewportFields(pt(10, 8), 6, 4, {
    target: pt(20, 30),
    scale: 1 / 48,
    view: viewportViewOf(PRESET_VIEWS.front.azimuth, PRESET_VIEWS.front.elevation),
  });

describe("a viewport with no view assigned is unchanged", () => {
  it("carries no view field at all, so a plan sheet's file does not grow", () => {
    // The sparse rule §16.1's normal and §16.8's elevation both follow: absent
    // means the ordinary case, and a drawing that never assigns a view writes
    // nothing about views.
    expect(Object.keys(plan())).not.toContain("view");
    expect(viewportFrame(plan())).toBeNull();
  });

  it("frames its window on the target itself, as it always did", () => {
    const paper: CameraState = { scale: 4, offsetX: 100, offsetY: 200 };
    const cam = viewportCamera(paper, plan());
    // The target lands exactly at the window's centre on screen — the property
    // this camera has had since layouts shipped.
    const centre = worldToScreen(paper, 10, 8);
    const shown = worldToScreen(cam, 20, 30);
    expect(shown.x).toBeCloseTo(centre.x, 9);
    expect(shown.y).toBeCloseTo(centre.y, 9);
  });
});

describe("a directed viewport projects", () => {
  it("looks along the assigned direction, dropping the coordinate it looks down", () => {
    // A FRONT view looks north (§16.4's table puts the camera to the south), so
    // screen x is world x and screen y is world z — the model's Y is the depth and
    // is the one that disappears. A line running north-east and rising projects to
    // its X and its Z.
    const f = viewportFrame(front())!;
    const a = projectToViewport({ x: 3, y: 40, z: 7 }, f);
    const b = projectToViewport({ x: 3, y: -40, z: 7 }, f);
    expect(a.x).toBeCloseTo(3, 9);
    expect(a.y).toBeCloseTo(7, 9);
    // Two points differing ONLY in the depth coordinate project to one point,
    // which is what "the projection drops it" means and is not true of any other
    // pair of axes.
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.y).toBeCloseTo(a.y, 9);
  });

  it("frames its window on the target's PROJECTION, not on the plan target", () => {
    // The correction that is invisible on a plan and wrong everywhere else: the
    // target is a plan point (§9), so a directed window has to centre on where
    // that point lands in the view. Here the target is (20, 30) and the front
    // view's own x is 20 — so a camera that subtracted the raw target would be off
    // by 30 units of model, which at 1:48 is most of a 6-unit window.
    const paper: CameraState = { scale: 4, offsetX: 100, offsetY: 200 };
    const v = front();
    const f = viewportFrame(v)!;
    const at = viewportTargetInView(v, f);
    expect(at.x).toBeCloseTo(20, 9);
    expect(at.y).toBeCloseTo(0, 9);
    const cam = viewportCamera(paper, v);
    const centre = worldToScreen(paper, v.center.x, v.center.y);
    const shown = worldToScreen(cam, at.x, at.y);
    expect(shown.x).toBeCloseTo(centre.x, 9);
    expect(shown.y).toBeCloseTo(centre.y, 9);
  });

  it("keeps the plot scale, which is the sheet's decision and not the view's", () => {
    const paper: CameraState = { scale: 4, offsetX: 0, offsetY: 0 };
    expect(viewportCamera(paper, front()).scale).toBeCloseTo(4 / 48, 12);
    expect(viewportCamera(paper, plan()).scale).toBeCloseTo(4 / 48, 12);
  });

  it("shows an ELEVATED line at its height, which a plan viewport cannot", () => {
    // The whole point of the feature in one assertion: a horizontal line 12 units
    // up is at y = 12 in a front-view viewport, and is indistinguishable from one
    // at ground level in a plan viewport.
    const line: Entity = { ...makeLine("l", pt(0, 0), pt(10, 0), L), elevation: 12 };
    const f = viewportFrame(front())!;
    const [path] = viewportLinework(line, front(), f, TOL);
    expect(path).toHaveLength(2);
    expect(path[0]).toEqual({ x: 0, y: 12 });
    expect(path[1]).toEqual({ x: 10, y: 12 });
  });

  it("draws nothing for TEXT, which does not project", () => {
    // §9's directed viewport draws model LINEWORK. Text, dimensions and hatches
    // produce no world geometry, so they are absent — visibly, rather than
    // wrongly, and the command says so when a view is assigned.
    const text: Entity = makeText("t", pt(1, 2), "ROOM 1", 2.5, L);
    expect(viewportLinework(text, front(), viewportFrame(front())!, TOL)).toEqual([]);
  });
});

describe("HIDDEN removes what is behind a solid", () => {
  /** A box: x −5..5, y −4..4, z 0..6. */
  const box: Entity = {
    id: "b",
    type: "solid",
    layerId: L,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 8, height: 6 },
  };

  /**
   * An OBLIQUE direction — azimuth 30°, elevation 20° — and the obliqueness is
   * load-bearing rather than decorative.
   *
   * ⚠ A FRONT view of this box was the first fixture here, and it was symmetric in
   * exactly the thing under test: the back face's four edges project precisely onto
   * the front face's, so "draw the visible edges" and "draw the obscured ones" are
   * the same 32 units of linework — a mutation swapping them survived. An ISOMETRIC
   * is no better: in a true isometric a box's near and far corners project to the
   * same point, so its three hidden edges lie along three visible ones. Only a
   * direction with no coincidences can tell the two apart.
   */
  const oblique = { azimuth: (30 * Math.PI) / 180, elevation: (20 * Math.PI) / 180 };

  const obliqueWire = (): ViewportEntityFields =>
    makeViewportFields(pt(0, 0), 10, 10, { view: { ...oblique } });

  const obliqueHidden = (): ViewportEntityFields =>
    makeViewportFields(pt(0, 0), 10, 10, { view: { ...oblique, visualStyle: "hidden" } });

  /** The extent of a set of paths — the silhouette, when it contains one. */
  const bounds = (paths: readonly { x: number; y: number }[][]) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const path of paths) {
      for (const q of path) {
        minX = Math.min(minX, q.x);
        minY = Math.min(minY, q.y);
        maxX = Math.max(maxX, q.x);
        maxY = Math.max(maxY, q.y);
      }
    }
    return { minX, minY, maxX, maxY };
  };

  /**
   * Total drawn length, which is the measure this comparison needs.
   *
   * ⚠ NOT the path count. Seen from the front, a box's back face projects exactly
   * onto its front face and its bottom loop projects to a segment traversed there
   * and back — so the two styles draw the same PIXELS in different amounts, and
   * counting paths compares how the geometry happened to be split rather than how
   * much of it survived. The first version of this test asserted a count and could
   * not tell 12 edges from 4.
   */
  const drawn = (paths: readonly { x: number; y: number }[][]): number => {
    let total = 0;
    for (const path of paths) {
      for (let i = 0; i + 1 < path.length; i++) {
        total += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
      }
    }
    return total;
  };

  it("keeps the SILHOUETTE and drops what is behind it", () => {
    const wire = viewportLinework(box, obliqueWire(), viewportFrame(obliqueWire())!, TOL);
    const hid = viewportLinework(box, obliqueHidden(), viewportFrame(obliqueHidden())!, TOL);

    // Strictly less linework, so the style is doing something at all.
    expect(drawn(hid)).toBeGreaterThan(0);
    expect(drawn(hid)).toBeLessThan(drawn(wire));

    // And what survives REACHES THE OUTLINE, which is the assertion that tells
    // "visible" from "obscured": the visible set contains the body's silhouette, so
    // its extent is the whole projection's, where the obscured edges are interior
    // and come back strictly inside it. Swapping the two passed every other check
    // in this file.
    const w = bounds(wire);
    const h = bounds(hid);
    expect(h.minX).toBeCloseTo(w.minX, 6);
    expect(h.maxX).toBeCloseTo(w.maxX, 6);
    expect(h.minY).toBeCloseTo(w.minY, 6);
    expect(h.maxY).toBeCloseTo(w.maxY, 6);
  });

  it("draws a FRONT elevation as the outline of the front face", () => {
    // The readable case, kept because it is the one a drafter can check by eye:
    // straight at the box, Hidden leaves exactly 2 × (10 + 6) units of outline, and
    // every point of it is on that face.
    const front = (): ViewportEntityFields =>
      makeViewportFields(pt(0, 0), 10, 10, {
        view: {
          azimuth: PRESET_VIEWS.front.azimuth,
          elevation: PRESET_VIEWS.front.elevation,
          visualStyle: "hidden",
        },
      });
    const hid = viewportLinework(box, front(), viewportFrame(front())!, TOL);
    expect(drawn(hid)).toBeCloseTo(32, 6);
    for (const [a, b] of hid) {
      for (const q of [a, b]) {
        expect(Math.abs(q.x)).toBeLessThanOrEqual(5.000001);
        expect(q.y).toBeGreaterThanOrEqual(-0.000001);
        expect(q.y).toBeLessThanOrEqual(6.000001);
      }
    }
  });

  it("leaves a plain WIREFRAME viewport drawing every edge it has", () => {
    // The vacuity guard: the difference is the STYLE, not the projection. Twelve
    // edges seen from the front measure 64 — two 20-unit loops traversed there and
    // back, plus four 6-unit verticals — twice what Hidden draws.
    const wire = viewportLinework(box, front(), viewportFrame(front())!, TOL);
    expect(drawn(wire)).toBeCloseTo(64, 6);
  });
});

describe("§16.7's plotting rule", () => {
  it("plots Wireframe and Hidden as vectors", () => {
    // Hidden's faces are `occlude` — painted in the background, never seen, there
    // only to write depth — so hidden-line removal IS vector work, which is why
    // §16.7 groups the two.
    expect(plotsAsVectors(undefined)).toBe(true);
    expect(plotsAsVectors("wireframe")).toBe(true);
    expect(plotsAsVectors("hidden")).toBe(true);
  });

  it("does not, for the styles that SHADE", () => {
    expect(plotsAsVectors("shaded")).toBe(false);
    expect(plotsAsVectors("shadedEdges")).toBe(false);
    // X-Ray shades too — translucently, which is still not linework.
    expect(plotsAsVectors("xray")).toBe(false);
  });

  it("has something for the plot report to say about exactly those", () => {
    expect(plotStyleNote("hidden")).toBeNull();
    expect(plotStyleNote(undefined)).toBeNull();
    expect(plotStyleNote("shaded")).toMatch(/raster/i);
    expect(plotStyleNote("xray")).toMatch(/raster/i);
  });
});

describe("what a stored view holds", () => {
  it("keeps a non-default style and omits the default one", () => {
    // Sparse like every other optional field: Wireframe is what a viewport has
    // always drawn, so assigning it writes nothing.
    expect(Object.keys(viewportViewOf(1, 2, "wireframe"))).toEqual(["azimuth", "elevation"]);
    expect(viewportViewOf(1, 2, "hidden").visualStyle).toBe("hidden");
  });

  it("has no ROLL to hold — §16.5's rule that a projection goes on upright", () => {
    // A view saved from a free orbit assigns its direction with the roll dropped,
    // which is the same decision that keeps FLATSHOT upright: nobody wants a rolled
    // elevation because the camera happened to be tipped.
    expect(Object.keys(viewportViewOf(1, 2))).not.toContain("roll");
  });
});
