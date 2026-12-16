import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { BY_LAYER } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import type { CommandContext } from "../types";
import { spellCommand } from "./spellCommand";

function makeSpellCtx(drawing: Drawing, inputs: (string | null)[]) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  let idx = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    selection: new Set(),
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async () => null,
    getValue: async () => null,
    getString: async () => {
      const s = idx < inputs.length ? inputs[idx++]! : null;
      return s !== null ? { kind: "string", value: s } : { kind: "cancelled" };
    },
    select: async () => new Set(),
    selectOne: async () => null,
    nextId: () => "sp-1",
    markCreated: () => {},
    markErased: () => {},
    commit: () => {},
    modify: () => {},
    erase: () => {},
    versions: {
      hydrate: () => {},
      record: () => {},
      export: () => ({ deltas: [], marks: [] }),
    } as never,
    snapConfig: {} as never,
    snapMode: {} as never,
    isLive: () => true,
  } as unknown as CommandContext;
  return { ctx, echoes, history };
}

describe("spellCommand", () => {
  it("interactively picks suggestion #1 and supports undo", async () => {
    const d = new Drawing("d1", "d1");
    d.add({
      id: "t1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "text",
      at: { x: 0, y: 0 },
      rotation: 0,
      height: 1,
      content: "Check Detial",
      styleId: "Standard",
      hAlign: "left",
      vAlign: "baseline",
    });

    const { ctx, history } = makeSpellCtx(d, ["1"]);
    await spellCommand.run(ctx);
    expect((d.get("t1") as { content: string }).content).toBe("Check Detail");
    expect(history.canUndo()).toBe(true);
    history.undo();
    expect((d.get("t1") as { content: string }).content).toBe("Check Detial");
  });

  it("supports ChangeAll across multiple text entities", async () => {
    const d = new Drawing("d1", "d1");
    for (const id of ["t1", "t2"]) {
      d.add({
        id,
        layerId: "0",
        color: BY_LAYER,
        lineweight: BY_LAYER,
        linetype: BY_LAYER,
        type: "text",
        at: { x: 0, y: 0 },
        rotation: 0,
        height: 1,
        content: "Concreet slab",
        styleId: "Standard",
        hAlign: "left",
        vAlign: "baseline",
      });
    }
    const { ctx } = makeSpellCtx(d, ["changeall"]);
    await spellCommand.run(ctx);
    expect((d.get("t1") as { content: string }).content).toBe("Concrete slab");
    expect((d.get("t2") as { content: string }).content).toBe("Concrete slab");
  });
});
