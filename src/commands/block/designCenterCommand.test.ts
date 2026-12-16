import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import {
  activeDocument,
  closeDocument,
  newDocument,
} from "../../state/documents";
import type { CommandContext } from "../types";
import { designCenterCommand } from "./designCenterCommand";

function makeCmdCtx(drawing: Drawing, answers: { val: string; str: string[] }) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  let sIdx = 0;
  let seq = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    selection: new Set(),
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async () => null,
    getValue: async () => ({ kind: "keyword", keyword: answers.val }),
    getString: async () => {
      const s = answers.str[sIdx++];
      return s !== undefined ? { kind: "string", value: s } : { kind: "cancelled" };
    },
    select: async () => new Set(),
    selectOne: async () => null,
    nextId: () => `dc-${++seq}`,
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

describe("designCenterCommand", () => {
  it("imports a layer from another open document via command-line prompts when headless", async () => {
    const srcDoc = newDocument("SourceSheet");
    const dstDoc = newDocument("TargetSheet");
    try {
      if (!srcDoc || !dstDoc) return;
      srcDoc.drawing.addLayer({
        id: "M-HVAC",
        name: "M-HVAC",
        color: "#44ccff",
        lineweight: 0.25,
        linetype: "Continuous",
        on: true,
        frozen: false,
        locked: false,
        plot: true,
      });

      const { ctx, history } = makeCmdCtx(dstDoc.drawing, {
        val: "Layers",
        str: ["SourceSheet", "M-HVAC"],
      });

      await designCenterCommand.run(ctx);
      expect(dstDoc.drawing.layer("M-HVAC")).toBeDefined();
      expect(history.canUndo()).toBe(true);
      history.undo();
      expect(dstDoc.drawing.layer("M-HVAC")).toBeUndefined();
      // Keep activeDocument clean if touched.
      expect(activeDocument()).toBeDefined();
    } finally {
      if (srcDoc) closeDocument(srcDoc.drawing.id);
      if (dstDoc) closeDocument(dstDoc.drawing.id);
    }
  });
});
