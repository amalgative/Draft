import { afterEach, describe, expect, it } from "vitest";
import {
  angleAbout,
  armHandle,
  constrainPoint,
  constrainedPoint,
  frameOf,
  gizmoRings,
  gripGizmo,
  hitRing,
  kindOf,
  naturalGizmo,
  ringPoint,
  rotationAxis,
  setGripGizmo,
  setGripKind,
  toggleGripFrame,
  type GripGizmo,
} from "./gripGizmo";
import { solidGripCommand, CONSTRAINT } from "./solidGripCommand";
import { WORLD_FRAME } from "../../engine/render3d/gizmo";
import type { Projector } from "../../engine/render3d/pick3d";
import { solidGrips } from "../../engine/scene/solidGrips";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import { worldPathsOf } from "../../engine/render3d/wireframe";

/**
 * §16.13's GRIP GIZMO (owner's rulings, 2026-09-30): the arithmetic that holds a
 * grip to an axis, a plane or the view, and the grip command driven under it.
 */

/** Screen x = world x + 0.5·y, screen y = −z − 0.5·y — every axis visible, distinct. */
const oblique: Projector = (p) => ({ x: p.x + 0.5 * p.y, y: -p.z - 0.5 * p.y, depth: -p.y });
const O = { x: 10, y: 0, z: 5 };
const gizmo = (over: Partial<GripGizmo> = {}): GripGizmo => ({
  origin: O,
  faceFrame: WORLD_FRAME,
  worldFrame: WORLD_FRAME,
  useWorld: false,
  handle: { kind: "axis", axis: 0 },
  kind: "move",
  ...over,
});

afterEach(() => setGripGizmo(null));

describe("ruling 1: the grip's NATURAL constraint is armed", () => {
  const box = { id: "B", type: "solid", layerId: "0", ...DEFAULT_APPEARANCE, at: { x: 0, y: 0 }, rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 } } as SolidEntity;
  it("a face grip along its normal — the face frame's third axis", () => {
    const g = solidGrips(box).find((x) => x.id === "box:+x")!;
    const n = naturalGizmo(g);
    expect(n.handle).toEqual({ kind: "axis", axis: 2 });
    expect(n.frame[2]).toMatchObject({ x: 1, y: 0, z: 0 });
  });
  it("a corner grip in its face's plane", () => {
    const g = solidGrips(box).find((x) => x.kind === "corner")!;
    expect(naturalGizmo(g).handle).toEqual({ kind: "plane", normal: 2 });
  });
  it("a radius grip along its radius", () => {
    const c = { ...box, primitive: { kind: "cylinder", radius: 3, height: 5 } } as SolidEntity;
    const g = solidGrips(c).find((x) => x.kind === "radius")!;
    const n = naturalGizmo(g);
    expect(n.handle).toEqual({ kind: "axis", axis: 0 });
    expect(n.frame[0]).toMatchObject({ x: 1, y: 0, z: 0 });
  });
});

describe("the cursor under a constraint", () => {
  const at = { x: 20, y: -9 }; // anywhere on screen
  it("an AXIS handle: the grip moves ONLY along that axis", () => {
    const p = constrainedPoint(gizmo({ handle: { kind: "axis", axis: 0 } }), oblique, at);
    expect(p.y).toBeCloseTo(0, 12);
    expect(p.z).toBeCloseTo(5, 12);
    expect(p.x).not.toBeCloseTo(10, 3);
  });
  it("a PLANE handle: it stays in that plane", () => {
    const p = constrainedPoint(gizmo({ handle: { kind: "plane", normal: 2 } }), oblique, at);
    expect(p.z).toBeCloseTo(5, 12);
    // …and follows the cursor exactly within it.
    const s = oblique(p);
    expect(s.x).toBeCloseTo(at.x, 9);
    expect(s.y).toBeCloseTo(at.y, 9);
  });
  it("the CENTRE: free — the grip lands under the cursor", () => {
    const p = constrainedPoint(gizmo({ handle: { kind: "free" } }), oblique, at);
    const s = oblique(p);
    expect(s.x).toBeCloseTo(at.x, 9);
    expect(s.y).toBeCloseTo(at.y, 9);
  });
  it("an object SNAP is projected onto the axis, or into the plane", () => {
    const snap = { x: 13, y: 4, z: 9 };
    expect(constrainPoint(gizmo({ handle: { kind: "axis", axis: 0 } }), snap)).toEqual({ x: 13, y: 0, z: 5 });
    expect(constrainPoint(gizmo({ handle: { kind: "plane", normal: 2 } }), snap)).toEqual({ x: 13, y: 4, z: 5 });
    expect(constrainPoint(gizmo({ handle: { kind: "free" } }), snap)).toEqual(snap);
  });
});

describe("ruling 2: the face frame, and Tab's world/UCS frame", () => {
  it("toggles between the two", () => {
    const face = [{ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }] as const;
    setGripGizmo(gizmo({ faceFrame: face }));
    expect(frameOf(gripGizmo()!)).toBe(face);
    toggleGripFrame();
    expect(frameOf(gripGizmo()!)).toBe(WORLD_FRAME);
    toggleGripFrame();
    expect(frameOf(gripGizmo()!)).toBe(face);
  });
});

describe("ruling 3: a ring sets the rotation axis; moves obey the constraint", () => {
  it("a click ON a ring arms that ring's axis; off every ring, nothing", () => {
    const g = gizmo({ kind: "rotate" });
    for (const axis of [0, 1, 2] as const) {
      const pt = oblique(gizmoRings(g, 4)[axis][10]);
      expect(hitRing(g, oblique, 4, { x: pt.x, y: pt.y }, 1.5)).toEqual({ kind: "axis", axis });
    }
    const o = oblique(O);
    expect(hitRing(g, oblique, 4, { x: o.x + 40, y: o.y + 40 }, 1.5)).toBeNull();
  });
  it("rings for Rotate, the cube for Scale, arrows otherwise", () => {
    expect(kindOf("rotate")).toBe("rotate");
    expect(kindOf("rotateFace")).toBe("rotate");
    expect(kindOf("scale")).toBe("scale");
    expect(kindOf("pushPull")).toBe("move");
    expect(kindOf("mirror")).toBe("move");
  });
  it("the ring grabbed is the axis", () => {
    expect(rotationAxis(gizmo({ handle: { kind: "axis", axis: 1 } }))).toEqual({ x: 0, y: 1, z: 0 });
    expect(rotationAxis(gizmo({ handle: { kind: "free" } }))).toEqual({ x: 0, y: 0, z: 1 });
  });
  it("the cursor meets the ring's plane, and the angle is signed about the axis", () => {
    const g = gizmo({ handle: { kind: "axis", axis: 2 } });
    const p = ringPoint(g, { origin: { x: 12, y: 3, z: 50 }, dir: { x: 0, y: 0, z: -1 } })!;
    expect(p).toEqual({ x: 12, y: 3, z: 5 });
    expect(angleAbout(O, { x: 0, y: 0, z: 1 }, { x: 11, y: 0, z: 5 }, { x: 10, y: 1, z: 5 })).toBeCloseTo(Math.PI / 2, 12);
    expect(angleAbout(O, { x: 0, y: 0, z: 1 }, { x: 10, y: 1, z: 5 }, { x: 11, y: 0, z: 5 })).toBeCloseTo(-Math.PI / 2, 12);
  });
});

// --- the grip command, driven under the gizmo ------------------------------------

const settle = () => new Promise((r) => setTimeout(r, 0));
const paths = (e: Entity) => worldPathsOf(e, 0.01);
function harness(primitive: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 } as SolidPrimitive) {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: (t) => echoes.push(t) });
  const s = { id: drawing.nextId(), type: "solid", layerId: drawing.activeLayer, ...DEFAULT_APPEARANCE, at: { x: 0, y: 0 }, rotation: 0, primitive } as SolidEntity;
  drawing.add(s);
  return { drawing, session, echoes, id: s.id };
}
const solidOf = (d: Drawing, id: string) => d.get(id) as SolidEntity;

describe("the grip command under the gizmo", () => {
  it("shows the gizmo AT the grip while hot, and clears it after", async () => {
    const { session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:+x"));
    await settle();
    expect(gripGizmo()?.origin).toMatchObject({ x: 5, y: 0, z: 2 });
    session.cancel();
    await running;
    expect(gripGizmo()).toBeNull();
  });

  it("a corner grip cycles §6.11's Stretch → Move → Rotate → Scale → Mirror", async () => {
    const { session, echoes, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    for (let i = 0; i < 5; i++) {
      await settle();
      session.submitText("");
    }
    await settle();
    expect(echoes.filter((e) => e.startsWith("** "))).toEqual([
      "** STRETCH **", "** MOVE **", "** ROTATE **", "** SCALE **", "** MIRROR **", "** STRETCH **",
    ]);
    session.cancel();
    await running;
  });

  it("an armed AXIS: a typed number moves the whole body that far along it", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    await settle();
    session.submitText(""); // → MOVE
    await settle();
    toggleGripFrame(); // Tab: the world/UCS frame, whose first axis is world X
    armHandle({ kind: "axis", axis: 0 });
    session.answerKeyword(CONSTRAINT);
    await settle();
    session.submitText("7");
    await running;
    expect(solidOf(drawing, id).at).toMatchObject({ x: 7, y: 0 });
    expect(solidOf(drawing, id).elevation ?? 0).toBeCloseTo(0, 12);
  });

  it("MOVE under the free centre follows a 3D pick, and commits the last preview", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    await settle();
    session.submitText(""); // → MOVE
    await settle();
    armHandle({ kind: "free" });
    session.answerKeyword(CONSTRAINT);
    await settle();
    session.pointerMove3d({ point: { x: 8, y: 5 }, z: 9 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 8, y: 5 }, z: 9 }, null);
    await running;
    const made = solidOf(drawing, id);
    expect(made.at).toMatchObject({ x: 3, y: 2 });
    expect(made.elevation).toBeCloseTo(5, 12);
    expect(paths(made)).toEqual(paths(preview));
  });

  it("ROTATE turns about the ring's axis by a typed angle", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    for (let i = 0; i < 2; i++) {
      await settle();
      session.submitText(""); // → MOVE → ROTATE
    }
    await settle();
    armHandle({ kind: "axis", axis: 2 }); // about Z, through the corner
    session.answerKeyword(CONSTRAINT);
    await settle();
    session.submitText("180");
    await running;
    // Half a turn about the +x+y corner (5, 3) carries the centre to (10, 6).
    expect(solidOf(drawing, id).at.x).toBeCloseTo(10, 9);
    expect(solidOf(drawing, id).at.y).toBeCloseTo(6, 9);
  });

  it("ROTATE by PICKS: the angle where the cursor meets the ring, from where it first did", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    for (let i = 0; i < 2; i++) {
      await settle();
      session.submitText(""); // → ROTATE, about the frame's third axis (up)
    }
    await settle();
    // The grip is the (5, 3) top corner, at height 4. First meets the ring due
    // +x of it, then is picked due +y: a quarter turn.
    session.pointerMove3d({ point: { x: 6, y: 3 }, z: 4 });
    session.pointerMove3d({ point: { x: 5, y: 4 }, z: 4 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 5, y: 4 }, z: 4 }, null);
    await running;
    const out = solidOf(drawing, id);
    // (0,0) turned a quarter about (5,3) is (8,−2).
    expect(out.at.x).toBeCloseTo(8, 9);
    expect(out.at.y).toBeCloseTo(-2, 9);
    expect(paths(out)).toEqual(paths(preview));
  });

  it("SCALE by PICKS: the cursor's distance from the grip over its first", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    for (let i = 0; i < 3; i++) {
      await settle();
      session.submitText("");
    }
    await settle();
    session.pointerMove3d({ point: { x: 6, y: 3 }, z: 4 }); // 1 from the grip
    session.pointerPick3d({ point: { x: 7, y: 3 }, z: 4 }, null); // 2 from it
    await running;
    expect(solidOf(drawing, id).primitive).toMatchObject({ length: 20, width: 12 });
  });

  it("SCALE by a typed factor, about the grip", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    for (let i = 0; i < 3; i++) {
      await settle();
      session.submitText("");
    }
    await settle();
    session.submitText("2");
    await running;
    const out = solidOf(drawing, id);
    expect(out.primitive).toMatchObject({ length: 20, width: 12, height: 8 });
    expect(out.at.x).toBeCloseTo(-5, 9); // (0,0) scaled 2× about (5,3)
  });

  it("MIRROR across the upright plane through a cylinder's radius grip", async () => {
    const { drawing, session, id } = harness({ kind: "cylinder", radius: 3, height: 5 } as SolidPrimitive);
    const running = session.run(solidGripCommand(id, "radius"));
    for (let i = 0; i < 4; i++) {
      await settle();
      session.submitText("");
    }
    await settle();
    session.pointerPick({ x: 0, y: 0 }, null);
    await running;
    expect(solidOf(drawing, id).at.x).toBeCloseTo(6, 9);
  });

  it("Tab's frame flip re-asks the prompt under the other axes", async () => {
    const { session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:+x"));
    await settle();
    const before = frameOf(gripGizmo()!);
    toggleGripFrame();
    expect(session.answerKeyword(CONSTRAINT)).toBe(true);
    await settle();
    expect(session.pendingKind).toBe("distance"); // asked again, still hot
    expect(frameOf(gripGizmo()!)).not.toBe(before);
    session.cancel();
    await running;
  });

  it("setGripKind updates the gizmo handle shape", () => {
    setGripGizmo(gizmo({ kind: "move" }));
    setGripKind("rotate");
    expect(gripGizmo()?.kind).toBe("rotate");
    setGripKind("scale");
    expect(gripGizmo()?.kind).toBe("scale");
  });
});
