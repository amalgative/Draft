import { describe, expect, it } from "vitest";
import { nurbsCurve, v3 } from "@amalgative/geometry-kernel";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import type { SurfaceEntity } from "../../engine/scene/entity";
import { defaultNurbsTol, makeNurbsSurfaceEntity, surfExtrude } from "../../engine/nurbs/surfaceOps";
import { historyFor } from "../../engine/commands/historyFor";
import { surfaceCvGripCommand } from "./surfaceCvGripCommand";

const settle = () => new Promise((r) => setTimeout(r, 0));

function makeSurfaceDrawing() {
  const drawing = new Drawing("d", "D");
  const tol = defaultNurbsTol();
  const c = nurbsCurve(
    { degree: 2, controls: [v3(0, 0, 0), v3(5, 0, 0), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] },
    tol,
  );
  if (!c.ok) throw new Error(c.refusal.key);
  const s = surfExtrude(c.value, v3(0, 6, 0), tol);
  if (!s.ok) throw new Error(s.reason);
  const ent = makeNurbsSurfaceEntity("s1", [s.value], "Sheet", "0", tol);
  if (!ent.ok) throw new Error(ent.reason);
  drawing.add(ent.value);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes, surfaceId: ent.value.id };
}

describe("surfaceCvGripCommand", () => {
  it("moves a control vertex to a picked 3D point and supports undo", async () => {
    const { drawing, session, surfaceId } = makeSurfaceDrawing();
    const run = session.run(surfaceCvGripCommand(surfaceId, 0, 1, 1));
    await settle();
    session.submitText("5,6,4");
    await settle();
    await run;

    const updated = drawing.get(surfaceId) as SurfaceEntity;
    const ctrl = (updated.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] }).controls;
    expect(ctrl[1]![1]).toEqual({ x: 5, y: 6, z: 4 });

    historyFor(drawing).undo();
    const restored = drawing.get(surfaceId) as SurfaceEntity;
    const ctrl2 = (restored.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] }).controls;
    expect(ctrl2[1]![1]).toEqual({ x: 5, y: 6, z: 0 });
  });

  it("leaves the surface unchanged on Esc cancel", async () => {
    const { drawing, session, surfaceId } = makeSurfaceDrawing();
    const run = session.run(surfaceCvGripCommand(surfaceId, 0, 1, 0));
    await settle();
    session.cancel();
    await settle();
    await run;

    const surf = drawing.get(surfaceId) as SurfaceEntity;
    const ctrl = (surf.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] }).controls;
    expect(ctrl[1]![0]).toEqual({ x: 5, y: 0, z: 0 });
  });
});
