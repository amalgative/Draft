import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { BY_LAYER } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import type { CommandContext } from "../types";
import { materialPresetCommand } from "./materialPresetCommand";

function makePresetCtx(drawing: Drawing, presetKeyword: string) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  let seq = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async () => ({ kind: "cancelled" }),
    getValue: async () => ({ kind: "keyword", keyword: presetKeyword }),
    getDistance: async () => ({ kind: "cancelled" }),
    getAngle: async () => ({ kind: "cancelled" }),
    getString: async () => ({ kind: "cancelled" }),
    getSelection: async () => ({ kind: "cancelled" }),
    nextId: () => `mp-${++seq}`,
    commit: () => {},
    modify: () => true,
    erase: () => true,
    versions: {
      hydrate: () => {},
      record: () => {},
      export: () => ({ deltas: [], marks: [] }),
    } as never,
    refuse: () => {},
    editText: async () => ({ kind: "cancelled" }),
  } as unknown as CommandContext;
  return { ctx, echoes, history };
}

describe("materialPresetCommand", () => {
  it("creates a PBR preset material, assigns it to selected entities, and supports undo/redo", async () => {
    const d = new Drawing("d1", "d1");
    d.add({
      id: "b1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "solid",
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 10, height: 10 },
    });
    d.setSelection(["b1"]);

    const { ctx, echoes, history } = makePresetCtx(d, "OakWood");
    await materialPresetCommand.run(ctx);

    const mat = d.materials().find((m) => m.name === "OakWood");
    expect(mat).toBeDefined();
    expect(mat!.pbr?.roughness).toBeCloseTo(0.55);
    expect(d.get("b1")?.material).toBe(mat!.id);
    expect(echoes.length).toBeGreaterThan(0);

    history.undo();
    expect(d.get("b1")?.material).toBeUndefined();
    expect(d.materials().find((m) => m.name === "OakWood")).toBeUndefined();

    history.redo();
    expect(d.get("b1")?.material).toBe(mat!.id);
    expect(d.materials().find((m) => m.name === "OakWood")).toBeDefined();
  });
});
