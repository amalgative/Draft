import { describe, expect, it, beforeEach } from "vitest";
import { anglesLookingDown, planCommand } from "./planCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { rotatedAboutX, rotatedAboutZ, WORLD_UCS } from "../../engine/scene/ucs";
import { zAxisPlanDirection } from "../../engine/render/grid";
import type { NamedView } from "../../engine/scene/namedView";

/**
 * PLAN — looking straight at a coordinate frame (spec.md §16.4).
 *
 * The arithmetic is separated from the command deliberately: "where does a
 * camera sit to look down this normal" is a question with an answer, and it is
 * checkable without a renderer, a pane or a prompt in the way.
 */
const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("where the camera goes", () => {
  it("looks straight down for the WORLD plane — which IS the Top preset", () => {
    // Arriving at Top by the same arithmetic rather than by a special case is
    // what says the arithmetic is right: PLAN of the world is not a separate
    // rule, it is this one evaluated at (0, 0, 1).
    const a = anglesLookingDown({ x: 0, y: 0, z: 1 });
    near(a.elevation, PRESET_VIEWS.top.elevation);
    near(a.azimuth, PRESET_VIEWS.top.azimuth);
  });

  it("leans by the plane's own tilt and faces the way it faces", () => {
    // A roof leaning 60° back from the plan: its normal is 30° above the
    // horizon, so the camera sits 30° up and looks north — the two numbers a
    // swapped sine and cosine would get the wrong way round.
    const a = anglesLookingDown(rotatedAboutX(WORLD_UCS, Math.PI / 3).normal);
    near(a.elevation, Math.PI / 6, 1e-9);
    near(a.azimuth, -Math.PI / 2, 1e-9);
  });

  it("looks UP for a plane facing away", () => {
    const a = anglesLookingDown({ x: 0, y: 0, z: -1 });
    near(a.elevation, -Math.PI / 2);
  });

  it("takes the POLE's roll from the presets rather than from atan2(0, 0)", () => {
    // A straight-down normal has no bearing, so the azimuth is a ROLL — and
    // zero, which `atan2(0, 0)` answers, lays the drawing on its side. Bottom
    // is the same convention seen from underneath.
    near(anglesLookingDown({ x: 0, y: 0, z: -1 }).azimuth, PRESET_VIEWS.bottom.azimuth);
    near(anglesLookingDown({ x: 0, y: 0, z: 1 }).azimuth, PRESET_VIEWS.top.azimuth);
    // ...and a normal that HAS a bearing uses it, which is what says the pole
    // is a special case rather than the whole rule.
    near(anglesLookingDown({ x: 1, y: 0, z: 0 }).azimuth, 0);
  });

  it("clamps a normal a hair past unit rather than returning NaN", () => {
    // Normals are canonicalised on write, but one read from a file is whatever
    // was written; `asin(1.0000000001)` is NaN and a NaN camera angle is a black
    // pane with no error in it.
    expect(Number.isFinite(anglesLookingDown({ x: 0, y: 0, z: 1.0000000001 }).elevation)).toBe(true);
  });
});

describe("the command", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  let restored: NamedView[] = [];
  let opened = 0;
  let offRestore: () => void;
  let offOpen: () => void;

  beforeEach(() => {
    restored = [];
    opened = 0;
    offRestore?.();
    offOpen?.();
    offRestore = bus.on("view:restore", (v) => restored.push(v));
    offOpen = bus.on("pane:open3d", () => opened++);
  });

  function harness() {
    const drawing = new Drawing("d1", "D");
    const echoes: string[] = [];
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });
    return { drawing, session, echoes };
  }

  it("takes CURRENT on a bare Enter, and points at the tilted plane", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setUcs(rotatedAboutX(WORLD_UCS, Math.PI / 3));
    const running = session.run(planCommand);
    await settle();
    session.submitText("");
    await running;

    expect(opened).toBe(1);
    expect(restored).toHaveLength(1);
    near(restored[0].elevation, Math.PI / 6, 1e-9);
    expect(echoes.join(" ")).toMatch(/3D pane/);
  });

  it("leaves the UCS and the visual style exactly as they were", async () => {
    // Only the DIRECTION changes. `view:restore` applies a whole record, so
    // everything but the two angles has to be the record it already had — PLAN
    // must not be a way to lose your frame.
    const { drawing, session } = harness();
    const tilted = rotatedAboutZ(rotatedAboutX(WORLD_UCS, Math.PI / 3), 0.4);
    drawing.setUcs(tilted);
    const running = session.run(planCommand);
    await settle();
    session.submitText("World");
    await running;

    // Asked for the WORLD plane's direction...
    near(restored[0].elevation, Math.PI / 2);
    // ...but the drafter is still in the frame they were typing in.
    expect(restored[0].ucs).toEqual(tilted);
    expect(drawing.ucs.current).toEqual(tilted);
  });

  it("says the 2D pane is already the view when the plane is the plan", async () => {
    // A command that appeared to do nothing would read as broken, and on the
    // world plane PLAN genuinely has nothing to change about the 2D pane.
    const { session, echoes } = harness();
    const running = session.run(planCommand);
    await settle();
    session.submitText("World");
    await running;
    expect(echoes.join(" ")).toMatch(/2D pane is already that view/);
  });

  it("refuses Named with nothing saved, and names the way to save one", async () => {
    const { session, echoes } = harness();
    const running = session.run(planCommand);
    await settle();
    session.submitText("Named");
    await running;
    expect(restored).toHaveLength(0);
    expect(echoes.join(" ")).toMatch(/UCS Named/);
  });

  it("takes a NAMED frame's plane", async () => {
    const { drawing, session } = harness();
    drawing.setUcs(rotatedAboutX(WORLD_UCS, Math.PI / 3));
    drawing.ucs.save("Roof");
    drawing.setUcs(WORLD_UCS);

    const running = session.run(planCommand);
    await settle();
    session.submitText("Named");
    await settle();
    session.submitText("roof"); // case-insensitive, like every other name (§2.1)
    await running;
    near(restored[0].elevation, Math.PI / 6, 1e-9);
  });
});

describe("the third axis line (spec.md §2.3)", () => {
  it("has no plan direction on the plan, so none is drawn", () => {
    // The frame's Z points at the viewer and projects to a point. Drawing a
    // line for it would mean choosing a direction arbitrarily.
    expect(zAxisPlanDirection(WORLD_UCS)).toBeNull();
    // ...and a merely ROTATED frame is still on the plan, which is the case
    // that separates "the UCS is not the world" from "the UCS is tilted".
    expect(zAxisPlanDirection(rotatedAboutZ(WORLD_UCS, 0.7))).toBeNull();
  });

  it("points the way the construction plane leans once it is tilted", () => {
    const dir = zAxisPlanDirection(rotatedAboutX(WORLD_UCS, Math.PI / 3))!;
    expect(dir).not.toBeNull();
    // Tilting about X leans the plane's normal toward −Y, so the line runs
    // north–south rather than east–west; swapped, it would be at right angles
    // to the slope it is describing.
    near(dir.x, 0);
    near(Math.abs(dir.y), 1);
  });
});
