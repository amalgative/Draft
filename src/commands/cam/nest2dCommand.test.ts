import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { entityBounds, makeCircle, makePolyline, type Entity } from "../../engine/scene/entity";
import { nest2dCommand } from "./nest2dCommand";
import type { CommandContext } from "../types";

describe("nest2dCommand", () => {
  it("groups holes inside outer parts, nests into sheet frames, and commits placed entities", async () => {
    const drawing = new Drawing("d-nest", "Nesting");
    const outer = makePolyline(
      "part1",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 40, y: 0, bulge: 0 },
        { x: 40, y: 30, bulge: 0 },
        { x: 0, y: 30, bulge: 0 },
      ],
      true,
      "0",
    );
    const hole = makeCircle("hole1", { x: 20, y: 15 }, 5, "0");
    const part2 = makePolyline(
      "part2",
      [
        { x: 0, y: 50, bulge: 0 },
        { x: 50, y: 50, bulge: 0 },
        { x: 50, y: 80, bulge: 0 },
        { x: 0, y: 80, bulge: 0 },
      ],
      true,
      "0",
    );
    drawing.add(outer);
    drawing.add(hole);
    drawing.add(part2);

    const committed: Entity[] = [];
    const echoes: string[] = [];
    const prompts: string[] = [];
    const values = [200, 100, 5];
    let vi = 0;

    const ctx = {
      drawing,
      nextId: () => drawing.nextId(),
      getSelection: async () => ({ kind: "selection", ids: ["part1", "hole1", "part2"] }),
      getValue: async (req: { prompt: string }) => {
        prompts.push(req.prompt);
        return { kind: "value", value: values[vi++]! };
      },
      commit: (entities: Entity[]) => {
        committed.push(...entities);
        for (const e of entities) drawing.add(e);
      },
      echo: (msg: string) => echoes.push(msg),
      refuse: (msg: string) => echoes.push(`ERR:${msg}`),
    } as unknown as CommandContext;

    await nest2dCommand.run(ctx);
    expect(prompts).toHaveLength(3);
    // 1 sheet boundary on NEST_SHEET + 3 nested part entities (part1, hole1, part2).
    expect(committed).toHaveLength(4);
    const sheets = committed.filter((e) => e.layerId === "NEST_SHEET");
    expect(sheets).toHaveLength(1);
    const nestedHole = committed.find((e) => e.type === "circle")!;
    expect(entityBounds(nestedHole)!.minX).toBeGreaterThan(50);
    expect(echoes.some((e) => e.startsWith("ERR:"))).toBe(false);
  });
});
