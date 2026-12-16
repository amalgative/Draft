import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeText, type Entity, type EntityId } from "../../engine/scene/entity";
import { textOutlineCommand } from "./textOutlineCommand";
import type { CommandContext } from "../types";

describe("textOutlineCommand", () => {
  it("converts selected TextEntity items to outline polylines and erases originals", async () => {
    const drawing = new Drawing("d-txt", "Outlines");
    const tEnt = makeText("txt1", { x: 0, y: 0 }, "CAM", 12, "0");
    drawing.add(tEnt);

    const added: Entity[] = [];
    const erased: EntityId[] = [];
    const echoes: string[] = [];

    const ctx = {
      drawing,
      nextId: () => drawing.nextId(),
      getSelection: async () => ({ kind: "selection", ids: ["txt1"] }),
      commit: (entities: readonly Entity[]) => {
        added.push(...entities);
        for (const e of entities) drawing.add(e);
      },
      erase: (ids: readonly EntityId[]) => {
        erased.push(...ids);
        return true;
      },
      echo: (msg: string) => echoes.push(msg),
      refuse: (msg: string) => echoes.push(`ERR:${msg}`),
    } as unknown as CommandContext;

    await textOutlineCommand.run(ctx);
    expect(added.length).toBeGreaterThanOrEqual(3);
    expect(added.every((e) => e.type === "polyline")).toBe(true);
    expect(erased).toEqual(["txt1"]);
    expect(echoes.some((e) => e.startsWith("ERR:"))).toBe(false);
  });
});
