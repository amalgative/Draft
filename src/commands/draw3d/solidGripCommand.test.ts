import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import { meshEdit } from "../../engine/scene/meshEdit";
import { solidTopology } from "../../engine/render3d/subobject";
import { useSettingsStore } from "../../state/settingsStore";
import { solidGripCommand } from "./solidGripCommand";

/**
 * A HOT GRIP on a solid, driven the way a pane drives it — `session.run` on a
 * click — so the prompt, the live preview, typed values, the mode cycle and Esc
 * are exercised as a drafter reaches them (owner, 2026-09-29).
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
const paths = (e: Entity) => worldPathsOf(e, 0.01);

function harness(primitive: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 } as SolidPrimitive) {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const s: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive,
  };
  drawing.add(s);
  return { drawing, session, echoes, id: s.id };
}
const solids = (d: Drawing) => [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");

beforeEach(() => useSettingsStore.getState().setDrafting({ warnOnSever: true }));

describe("a box's FACE grip — Push/Pull by default", () => {
  it("previews as the cursor moves along the face's normal, and commits the last preview", async () => {
    const { drawing, session, echoes, id } = harness();
    const running = session.run(solidGripCommand(id, "box:+x"));
    await settle();
    expect(echoes).toContain("** PUSH/PULL **");
    expect(session.pendingAlong?.dir).toMatchObject({ x: 1, y: 0, z: 0 });
    session.pointerMove({ x: 7, y: 0 });
    const first = session.ghost.bodyEntities.map(paths);
    session.pointerMove({ x: 9, y: 0 });
    const [preview] = session.ghost.bodyEntities;
    expect(paths(preview)).not.toEqual(first[0]);
    session.pointerPick({ x: 9, y: 0 }, null);
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ kind: "box", length: 14 });
    expect(paths(made)).toEqual(paths(preview));
    expect(session.ghost.isEmpty).toBe(true);
  });

  it("takes a TYPED distance while the grip is hot", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:+y"));
    await settle();
    session.submitText("2.5");
    await running;
    expect(solids(drawing)[0].primitive).toMatchObject({ width: 8.5 });
  });

  it("Esc leaves nothing", async () => {
    const { drawing, session, id } = harness();
    const before = JSON.stringify(solids(drawing));
    const running = session.run(solidGripCommand(id, "box:+x"));
    await settle();
    session.pointerMove({ x: 9, y: 0 });
    expect(session.ghost.isEmpty).toBe(false);
    session.cancel();
    await running;
    expect(session.ghost.isEmpty).toBe(true);
    expect(JSON.stringify(solids(drawing))).toBe(before);
  });
});

describe("Space cycles the mode on a hot face grip", () => {
  it("announces each mode, and EXTRUDE FACE makes a new solid", async () => {
    const { drawing, session, echoes, id } = harness();
    const before = JSON.stringify(solids(drawing));
    const running = session.run(solidGripCommand(id, "box:+z"));
    await settle();
    session.submitText(""); // Space / Enter on an empty line: the next mode
    await settle();
    expect(echoes).toContain("** EXTRUDE FACE **");
    session.pointerMove3d({ point: { x: 0, y: 0 }, z: 7 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 0, y: 0 }, z: 7 }, null);
    await running;
    const all = solids(drawing);
    expect(all).toHaveLength(2);
    // The source is exactly as it was; the new body is the previewed one.
    expect(JSON.stringify(all.filter((s) => s.id === id))).toBe(before);
    const made = all.find((s) => s.id !== id)!;
    expect(paths(made)).toEqual(paths(preview));
  });

  it("goes round all six and back to Push/Pull", async () => {
    const { session, echoes, id } = harness();
    const running = session.run(solidGripCommand(id, "box:+z"));
    for (let i = 0; i < 6; i++) {
      await settle();
      session.submitText("");
    }
    await settle();
    expect(echoes.filter((e) => e.startsWith("** "))).toEqual([
      "** PUSH/PULL **",
      "** EXTRUDE FACE **",
      "** MOVE FACE **",
      "** ROTATE FACE **",
      "** TAPER **",
      "** OFFSET **",
      "** PUSH/PULL **",
    ]);
    session.cancel();
    await running;
  });
});

describe("the other grips", () => {
  it("a CORNER grip changes length and width, the preview matching the commit", async () => {
    const { drawing, session, id } = harness();
    const running = session.run(solidGripCommand(id, "box:corner:2"));
    await settle();
    session.pointerMove({ x: 7, y: 5 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick({ x: 7, y: 5 }, null);
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ length: 12, width: 8 });
    expect(paths(made)).toEqual(paths(preview));
  });

  it("a CYLINDER's radius grip, picked in plan", async () => {
    const { drawing, session, id } = harness({ kind: "cylinder", radius: 3, height: 8 } as SolidPrimitive);
    const running = session.run(solidGripCommand(id, "radius"));
    await settle();
    session.pointerPick({ x: 5, y: 0 }, null);
    await running;
    expect(solids(drawing)[0].primitive).toMatchObject({ radius: 5, height: 8 });
  });

  it("a BOOLEAN-made body's face grip is PRESSPULL on that face, and asks before severing", async () => {
    const { drawing, session, echoes, id } = harness();
    // A body with a history that is not parameters: stand in for a boolean's
    // result with operands, which `hasHistory` treats the same.
    const b = drawing.get(id) as SolidEntity;
    const mesh = meshEdit(b, solidTopology(b, 0.1), new Set(), (p) => p);
    const withHistory = { ...mesh, primitive: { ...mesh.primitive, operandIds: ["X"] } } as SolidEntity;
    drawing.remove([id]);
    drawing.add(withHistory);
    const faceId = (await import("../../engine/scene/solidGrips")).solidGrips(withHistory).find((g) => g.dir.x > 0.99)!.id;
    const running = session.run(solidGripCommand(id, faceId));
    await settle();
    session.submitText("2");
    await settle();
    expect(echoes.some((e) => /sever|history/i.test(e))).toBe(true);
    session.submitText("Yes");
    await running;
    const out = drawing.get(id) as SolidEntity;
    const xs = solidTopology(out, 0.1).points.map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(7, 9);
  });
});
