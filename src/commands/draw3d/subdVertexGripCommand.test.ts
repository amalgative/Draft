import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeSubdSurfaceEntity, subdBoxCage } from "../../engine/nurbs/subd";
import { subdCageGripData } from "../../engine/nurbs/subdCageGrips";
import { subdVertexGripCommand } from "./subdVertexGripCommand";
import type { CommandContext } from "../types";

describe("subdVertexGripCommand", () => {
  it("moves the target SubD cage vertex through ctx.modify", async () => {
    const drawing = new Drawing("d1", "SubD Grip");
    const subd = makeSubdSurfaceEntity("subd1", subdBoxCage(10, 10, 10, 2), "Box", "0");
    drawing.add(subd);

    let modifiedTo: typeof subd | null = null;
    const echoes: string[] = [];
    const refusals: string[] = [];

    const ctx = {
      drawing,
      getPoint: async () => ({ kind: "point", point: { x: 14, y: 12 }, z: 15 }),
      modify: (_before: unknown[], after: unknown[]) => {
        modifiedTo = after[0] as typeof subd;
        return true;
      },
      echo: (msg: string) => echoes.push(msg),
      refuse: (msg: string) => refusals.push(msg),
    } as unknown as CommandContext;

    await subdVertexGripCommand("subd1", 6).run(ctx);
    expect(refusals).toEqual([]);
    expect(modifiedTo).not.toBeNull();
    const afterGrip = subdCageGripData(modifiedTo!).grips.find((g) => g.vertexIndex === 6)!;
    expect(afterGrip.at).toEqual({ x: 14, y: 12, z: 15 });
    expect(echoes).toHaveLength(1);
  });
});
