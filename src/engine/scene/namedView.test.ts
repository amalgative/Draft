import { describe, expect, it } from "vitest";
import { ViewState, viewNameProblem, type NamedView } from "./namedView";
import { WORLD_UCS } from "./ucs";
import { MODEL_SPACE } from "./layout";
import { PRESET_VIEWS } from "../render3d/views";
import { viewWindow, windowCamera } from "../viewport/camera";

/**
 * Named views (spec.md §16.4, §14 gap 3).
 *
 * The table is deliberately shaped like the UCS's named half, so most of what is
 * checked here is the two places they differ: a view holds a whole camera plus
 * the state that makes a restore mean something, and it can be RENAMED.
 */

const view = (over: Partial<NamedView> = {}): NamedView => ({
  name: "Site",
  target: { x: 10, y: 20, z: 3 },
  halfHeight: 50,
  azimuth: PRESET_VIEWS.sw.azimuth,
  elevation: PRESET_VIEWS.sw.elevation,
  visualStyle: "shaded",
  ucs: { name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 },
  space: MODEL_SPACE,
  ...over,
});

describe("the table", () => {
  it("saves and returns a view by name, ignoring case", () => {
    const s = new ViewState();
    s.save(view());
    expect(s.get("site")?.halfHeight).toBe(50);
    expect(s.get("SITE")?.name).toBe("Site");
    expect(s.get("nothing")).toBeNull();
  });

  it("saving the same name again REPLACES rather than duplicating", () => {
    const s = new ViewState();
    s.save(view());
    s.save(view({ name: "SITE", halfHeight: 12 }));
    expect(s.size).toBe(1);
    expect(s.get("Site")?.halfHeight).toBe(12);
  });

  it("hands back COPIES, so a caller cannot edit the table by accident", () => {
    // A saved view is a snapshot of a moment. If `get` returned the stored
    // object, restoring a view and then orbiting would rewrite what was saved.
    const s = new ViewState();
    s.save(view());
    const got = s.get("Site")!;
    got.target.x = 999;
    got.ucs.origin.x = 999;
    expect(s.get("Site")!.target.x).toBe(10);
    expect(s.get("Site")!.ucs.origin.x).toBe(4);
  });

  it("renames, and REFUSES a collision rather than merging", () => {
    // The same rule RENAME follows for layers and styles: a merge silently
    // destroys one of the two things being named.
    const s = new ViewState();
    s.save(view({ name: "Site" }));
    s.save(view({ name: "Detail" }));
    expect(s.rename("Site", "Overall")).toBeNull();
    expect(s.get("Site")).toBeNull();
    expect(s.get("Overall")?.halfHeight).toBe(50);
    expect(s.rename("Overall", "detail")).toMatch(/already exists/);
    expect(s.size).toBe(2);
  });

  it("lets a rename change only the CASE of its own name", () => {
    // The collision test is case-insensitive, so a name colliding with itself
    // has to be allowed or a view could never be recapitalised.
    const s = new ViewState();
    s.save(view({ name: "site" }));
    expect(s.rename("site", "Site")).toBeNull();
    expect(s.get("SITE")?.name).toBe("Site");
    expect(s.size).toBe(1);
  });

  it("refuses an empty name", () => {
    expect(viewNameProblem("   ")).toMatch(/needs a name/);
    expect(viewNameProblem("Site")).toBeNull();
    const s = new ViewState();
    s.save(view());
    expect(s.rename("Site", "  ")).toMatch(/needs a name/);
  });

  it("lists in name order and round-trips through a snapshot", () => {
    const s = new ViewState();
    s.save(view({ name: "Zoom" }));
    s.save(view({ name: "Alpha" }));
    expect(s.list().map((v) => v.name)).toEqual(["Alpha", "Zoom"]);

    const other = new ViewState();
    other.load(s.snapshot());
    expect(other.list().map((v) => v.name)).toEqual(["Alpha", "Zoom"]);
    // `load` REPLACES: opening a second drawing must not inherit the first's
    // views, which would be indistinguishable from the file having them.
    other.load([]);
    expect(other.size).toBe(0);
  });
});

describe("the camera a view records", () => {
  it("is in WORLD units, so it restores the same view in a different window", () => {
    // The 2D camera is a scale and a pixel offset. Saving those and restoring
    // them in a pane of another size shows a different amount of drawing, which
    // is the bug this shape exists to prevent.
    const wide = windowCamera({ x: 10, y: 20 }, 50, 1600, 400);
    const tall = windowCamera({ x: 10, y: 20 }, 50, 400, 1600);
    expect(wide.scale).not.toBeCloseTo(tall.scale, 6);

    for (const [cam, w, h] of [
      [wide, 1600, 400],
      [tall, 400, 1600],
    ] as const) {
      const win = viewWindow(cam, w, h);
      expect(win.centre.x).toBeCloseTo(10, 9);
      expect(win.centre.y).toBeCloseTo(20, 9);
      expect(win.halfHeight).toBeCloseTo(50, 9);
    }
  });

  it("round-trips a camera through a window and back", () => {
    const cam = windowCamera({ x: -37.5, y: 4.25 }, 12.5, 900, 700);
    const win = viewWindow(cam, 900, 700);
    const again = windowCamera(win.centre, win.halfHeight, 900, 700);
    expect(again.scale).toBeCloseTo(cam.scale, 9);
    expect(again.offsetX).toBeCloseTo(cam.offsetX, 9);
    expect(again.offsetY).toBeCloseTo(cam.offsetY, 9);
  });

  it("fits by HEIGHT, never by the pane's aspect", () => {
    // One half-height has to mean the same vertical extent in both panes, since
    // the 3D pane's orthographic frustum is defined by it too. Fitting a box
    // instead would let the window's shape decide how much a view shows.
    const cam = windowCamera({ x: 0, y: 0 }, 25, 2000, 500);
    const win = viewWindow(cam, 2000, 500);
    expect(win.halfHeight).toBeCloseTo(25, 9);
    // ...and the horizontal extent simply follows the aspect.
    expect(cam.scale).toBeCloseTo(500 / 50, 9);
  });

  it("survives a degenerate half-height rather than dividing by zero", () => {
    const cam = windowCamera({ x: 1, y: 2 }, 0, 800, 600);
    expect(Number.isFinite(cam.scale)).toBe(true);
    expect(Number.isFinite(cam.offsetX)).toBe(true);
  });
});

describe("what makes it a VIEW rather than a camera", () => {
  it("carries the UCS BY VALUE, so a deleted frame cannot dangle", () => {
    // §16.4 says a view holds "the UCS that was current". Held by name, a view
    // would restore the camera and silently leave the drafter typing in the
    // wrong frame once that name was reused or removed.
    const s = new ViewState();
    const ucs = { name: "Roof", origin: { x: 4, y: 5, z: 0 }, normal: { x: 0, y: 0, z: 1 }, angle: 0.3 };
    s.save(view({ ucs }));
    ucs.origin.x = 999;
    ucs.name = "Something else";
    expect(s.get("Site")!.ucs.origin.x).toBe(4);
    expect(s.get("Site")!.ucs.name).toBe("Roof");
  });

  it("records the space it belongs to", () => {
    const s = new ViewState();
    s.save(view({ name: "Sheet", space: "layout-7" }));
    s.save(view({ name: "Model", space: MODEL_SPACE }));
    expect(s.get("Sheet")!.space).toBe("layout-7");
    expect(s.get("Model")!.space).toBe(MODEL_SPACE);
  });

  it("records a World UCS as a World UCS", () => {
    const s = new ViewState();
    s.save(view({ ucs: WORLD_UCS }));
    expect(s.get("Site")!.ucs.name).toBe("World");
    expect(s.get("Site")!.ucs.angle).toBe(0);
  });

  it("deep-clones perspective projection and live clipPlane state", () => {
    const s = new ViewState();
    const clipPlane = { enabled: true, axis: "z" as const, offset: 5, flipped: false };
    s.save(view({ projection: "perspective", fov: 62, clipPlane }));
    clipPlane.offset = 999;
    const restored = s.get("Site")!;
    expect(restored.projection).toBe("perspective");
    expect(restored.fov).toBe(62);
    expect(restored.clipPlane).toEqual({ enabled: true, axis: "z", offset: 5, flipped: false });
  });
});
