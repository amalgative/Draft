import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { BY_LAYER } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import type { CommandContext } from "../types";
import { auditCommand } from "./auditCommand";

function makeCtx(drawing: Drawing, answerKeyword: string) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  let idSeq = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    selection: new Set(),
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async () => null,
    getValue: async () => ({ kind: "keyword", keyword: answerKeyword, raw: answerKeyword }),
    getString: async () => null,
    select: async () => new Set(),
    selectOne: async () => null,
    nextId: () => `id-${++idSeq}`,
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

describe("auditCommand", () => {
  it("reports clean when no errors are found", async () => {
    const d = new Drawing("d1", "d1");
    d.add({
      id: "l1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 5, y: 0 },
    });
    const { ctx, echoes } = makeCtx(d, "No");
    await auditCommand.run(ctx);
    expect(echoes.some((e) => e.text.includes("audit.echo.clean") || e.text.includes("0"))).toBe(true);
  });

  it("repairs errors and pushes an undoable step when Yes is chosen", async () => {
    const d = new Drawing("d1", "d1");
    d.add({
      id: "bad1",
      layerId: "missing-layer",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 5, y: 0 },
    });
    const { ctx, echoes, history } = makeCtx(d, "Yes");
    await auditCommand.run(ctx);
    expect(d.get("bad1")?.layerId).toBe("0");
    expect(history.canUndo()).toBe(true);
    expect(echoes.length).toBeGreaterThanOrEqual(2);
    history.undo();
    expect(d.get("bad1")?.layerId).toBe("missing-layer");
  });
});
