import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { ucsCommand } from "./ucsCommand";
import {
  MAIN_3D_PANE,
  resetCurrentView,
  setActivePane,
  setCurrentView,
} from "../../engine/render3d/currentView";
import { planeFrame } from "../../engine/geometry/plane";
import { viewDirection } from "../../engine/render3d/views";
import {
  isWorldUcs,
  rotatedAboutX,
  ucsFrame,
  WORLD_UCS,
  type Ucs,
} from "../../engine/scene/ucs";

/**
 * `UCS View` — the construction plane parallel to the screen (spec.md §16.3,
 * `plan.md` 4.10(c)).
 *
 * ⚠⚠ **Written because NOTHING tested either of §16.3's two unbuilt options,
 * and one of them was refusing with a reason that was false.** `UCS` has eleven
 * options and had no driven test file at all; the refusal said *"a command
 * cannot reach into a pane"* while THREE commands were reading `currentCamera()`,
 * which had been exported since 2026-07-27. A refusal nothing drives is a
 * sentence nobody re-reads — the same shape as OFFSET, whose queue item claimed
 * for a day that nothing guarded it.
 *
 * **The camera here is PUBLISHED, not mocked.** `setCurrentView` is the seam the
 * 3D pane itself writes through, so these tests exercise the same path the
 * application does rather than a stand-in for it.
 */

/** Publish a camera as the active 3D pane, the way the pane does. */
function publishCamera(azimuth: number, elevation: number): void {
  setCurrentView(
    { azimuth, elevation, halfHeight: 100, target: { x: 0, y: 0, z: 0 } },
    MAIN_3D_PANE,
  );
  setActivePane(MAIN_3D_PANE);
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** Run `UCS`, answer its prompt with `View`, and return what it left behind. */
async function runUcsView(ucs: Ucs = WORLD_UCS) {
  const h = harness(ucs);
  const running = h.session.run(ucsCommand);
  await settle();
  h.session.submitText("View");
  await settle();
  await running;
  return h;
}

const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

/** The azimuth of a camera looking from the SOUTH, which is the front view. */
const FROM_SOUTH = -Math.PI / 2;

beforeEach(() => {
  resetCurrentView();
});

describe("UCS View adopts the camera's plane", () => {
  it("gives the front view's wall frame EXACTLY, normal and angle both", async () => {
    // The strongest assertion available: a camera looking from the south must
    // produce the very frame `UCS X 90` produces, derived two entirely
    // different ways — one from an azimuth and an elevation, one from a
    // rotation about an axis. Exactness matters for the reason §16.1 gives:
    // a normal carrying 6.1e-17 makes coplanarity answer no for two entities
    // drawn on one plane.
    publishCamera(FROM_SOUTH, 0);
    const { drawing } = await runUcsView();

    const u = drawing.ucs.current;
    expect(u.normal).toEqual({ x: 0, y: -1, z: 0 });
    expect(u.angle).toBe(rotatedAboutX(WORLD_UCS, Math.PI / 2).angle);

    // And read as axes: X east, Y up. A drafter on a front elevation types
    // "10,6" and means ten east and six up.
    const f = ucsFrame(u);
    near(f.x.x, 1);
    near(f.y.z, 1);
  });

  it("keeps the origin, because View is about direction and nothing else", async () => {
    // spec.md §16.3: "XY parallel to the screen, ORIGIN UNCHANGED".
    publishCamera(FROM_SOUTH, 0);
    const start = { ...WORLD_UCS, origin: { x: 7, y: -3, z: 2 }, name: null };
    const { drawing } = await runUcsView(start);

    expect(drawing.ucs.current.origin).toEqual({ x: 7, y: -3, z: 2 });
  });

  it("says the plane is edge-on, because a front view's plane always is", async () => {
    // Not a defect and not an accident: a vertical construction plane is the
    // commonest thing this option is FOR, and §16.3's rule is that the state is
    // spoken when it is entered rather than at the first pick that fails.
    publishCamera(FROM_SOUTH, 0);
    const { echoes } = await runUcsView();

    expect(echoes.some((e) => /tranche|edge-on/i.test(e))).toBe(true);
  });

  it("takes its normal from the view direction on a tilted camera too", async () => {
    const azimuth = 0.7;
    const elevation = 0.4;
    publishCamera(azimuth, elevation);
    const { drawing } = await runUcsView();

    const expected = viewDirection({ azimuth, elevation });
    const n = drawing.ucs.current.normal;
    near(n.x, expected.x);
    near(n.y, expected.y);
    near(n.z, expected.z);
  });
});

describe("the frame it produces is EXACT, not merely close", () => {
  /**
   * ⚠⚠ **Found by DRIVING the running application, not by the tests above.**
   * `UCS View` with no 3D pane open falls back to the top preset — azimuth
   * −90°, elevation at the pole — and the app answered *"UCS: origin 0.0000,
   * 0.0000, 0.0000, X axis at 0°"* where it should have said *"UCS is World."*
   *
   * `cos(−π/2)` is 6.12e-17, so the angle came out 6.12e-17 while
   * `canonicalNormal` had already snapped the normal to an exact `(0, 0, 1)`.
   * `isWorldUcs` tests `angle === 0`, so a frame that IS the world frame
   * answered no. **Every assertion in this file used a tolerance and agreed
   * with the defect**, which is the whole reason §16.1 argues for exactness
   * rather than closeness — and the reason `ucsFromAxes` now snaps the angle
   * the way it always snapped the normal.
   */
  it("gives back the WORLD frame, exactly, from a plan camera", async () => {
    publishCamera(-Math.PI / 2, Math.PI / 2);
    const { drawing, echoes } = await runUcsView();

    const u = drawing.ucs.current;
    expect(u.angle).toBe(0);
    expect(u.normal).toEqual({ x: 0, y: 0, z: 1 });
    expect(isWorldUcs(u)).toBe(true);

    // And what a drafter is TOLD, which is the half that was wrong on screen.
    expect(echoes.some((e) => /is World|est G\u00e9n\u00e9ral/i.test(e))).toBe(true);
  });

  it("is exact on a front camera too, where the angle is a quarter turn", async () => {
    publishCamera(FROM_SOUTH, 0);
    const u = (await runUcsView()).drawing.ucs.current;

    // Exactly zero, not 6e-17: the derived X and screen right coincide here.
    expect(u.angle).toBe(0);
    expect(u.normal).toEqual({ x: 0, y: -1, z: 0 });
  });
});

describe("screen right, and why it is passed explicitly", () => {
  /**
   * The whole design claim, as a test.
   *
   * Screen right is `Wz x N` normalised, which works out to
   * `(-sin azimuth, cos azimuth, 0)` for every elevation strictly inside the
   * poles: the `cos(elevation)` factor cancels. `planeFrame` switches to its
   * `Wy x N` seed when `|n.x|` and `|n.y|` are both under DXF's 1/64, so the
   * DERIVED X jumps by a quarter turn as a camera tilts through that threshold.
   * Passing X explicitly is what keeps the frame a drafter SEES continuous
   * across the switch.
   *
   * ⚠ The quantity that must be continuous is the world direction of the axis,
   * NOT the stored `angle` — the angle is measured against the derived basis,
   * so it jumps with it and is supposed to. That is `plan.md` 4.10's admitted
   * cost stated exactly: a property of the numbers in a file rather than of the
   * drawing. An earlier draft of this test asserted the angle and failed, which
   * is the distinction being made here.
   */
  it("keeps the world X axis continuous across the 1/64 branch switch", async () => {
    // The camera elevations either side of the threshold, which is where the
    // seed changes -- not at the pole, where both sides are already inside it.
    const threshold = Math.acos(1 / 64);
    publishCamera(0, threshold - 1e-6);
    const outside = (await runUcsView()).drawing.ucs.current;
    publishCamera(0, threshold + 1e-6);
    const inside = (await runUcsView()).drawing.ucs.current;

    // What a drafter sees: X is screen right, (0, 1, 0) at azimuth 0, on BOTH
    // sides of the switch.
    for (const u of [outside, inside]) {
      const x = ucsFrame(u).x;
      near(x.x, 0, 1e-5);
      near(x.y, 1, 1e-5);
      near(x.z, 0, 1e-5);
    }

    // ⚠ The teeth: the derived X really does jump there, so the assertion above
    // is measuring something rather than restating a constant. If View stopped
    // passing screen right and leaned on `planeFrame`, it would inherit this.
    const derivedX = (u: Ucs) => planeFrame(u.normal).x;
    const a = derivedX(outside);
    const b = derivedX(inside);
    const dot = a.x * b.x + a.y * b.y + a.z * b.z;
    expect(Math.abs(dot)).toBeLessThan(0.1);
  });

  it("turns with the azimuth on a top view, rather than sticking", async () => {
    // At the pole the pane's own screen right is whatever three.js resolved the
    // degenerate `lookAt` to. View does not inherit that: it takes the
    // azimuth-consistent answer, so spinning a plan view spins the frame with
    // it by exactly the same amount.
    publishCamera(0, Math.PI / 2);
    const a = (await runUcsView()).drawing.ucs.current;
    publishCamera(Math.PI / 3, Math.PI / 2);
    const b = (await runUcsView()).drawing.ucs.current;

    const delta = Math.abs(((b.angle - a.angle + Math.PI) % (2 * Math.PI)) - Math.PI);
    near(delta, Math.PI / 3, 1e-6);
  });
});
