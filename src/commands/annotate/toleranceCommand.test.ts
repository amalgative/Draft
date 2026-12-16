import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import type { CommandContext } from "../types";
import { toleranceCommand } from "./toleranceCommand";

function makeTolCtx(drawing: Drawing) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  const vals = [
    { kind: "keyword" as const, keyword: "Position", raw: "Position" },
    { kind: "keyword" as const, keyword: "MMC", raw: "MMC" },
  ];
  const strs = ["Ø0.05", "A B(M) C"];
  let vIdx = 0;
  let sIdx = 0;
  let seq = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    selection: new Set(),
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async (req: Parameters<CommandContext["getPoint"]>[0]) => {
      req.onPreview?.({ x: 5, y: 5 }, ctx.ghost);
      return { kind: "point", point: { x: 10, y: 10 } };
    },
    getValue: async () => vals[vIdx++] ?? { kind: "cancelled" },
    getString: async () => {
      const s = strs[sIdx++];
      return s !== undefined ? { kind: "string", value: s } : { kind: "cancelled" };
    },
    select: async () => new Set(),
    selectOne: async () => null,
    nextId: () => `tol-${++seq}`,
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

describe("toleranceCommand", () => {
  it("creates an FCF block with preview and places a BlockRefEntity", async () => {
    const d = new Drawing("d1", "d1");
    const { ctx, echoes, history } = makeTolCtx(d);
    await toleranceCommand.run(ctx);

    const def = d.blockByName("GDT_FCF_1");
    expect(def).toBeDefined();
    expect(def!.entities.some((e) => e.type === "text" && e.content === "Ø0.05")).toBe(true);
    expect(def!.entities.some((e) => e.type === "text" && e.content === "A")).toBe(true);
    expect([...d.all()].some((e) => e.type === "blockref")).toBe(true);
    expect(ctx.ghost.isEmpty).toBe(false);
    expect(echoes.length).toBeGreaterThan(0);

    history.undo();
    expect(d.blockByName("GDT_FCF_1")).toBeUndefined();
    expect([...d.all()]).toHaveLength(0);
  });
});
