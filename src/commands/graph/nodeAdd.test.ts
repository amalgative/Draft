import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { NODE_TYPES } from "../../engine/graph/nodeTypes";
import { nodeAddCommand } from "./nodeCommands";

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const echoes: { text: string; level?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, level) => echoes.push({ text, level }),
  });
  return { drawing, session, echoes };
}

describe("NODEADD", () => {
  it("resolves every registered node type cleanly from canonical and lowercase input", async () => {
    for (const def of NODE_TYPES) {
      for (const input of [def.type, def.type.toLowerCase()]) {
        const { drawing, session, echoes } = harness();
        await runGesture(session, nodeAddCommand, [input]);
        // Never reject any registered node type as unknown (even solid `loft`, which refuses eval until wired >= 2 sections).
        expect(echoes.some((e) => e.text.includes("There is no node type called"))).toBe(false);
        if (def.type !== "loft") {
          expect(echoes.filter((e) => e.level === "error")).toEqual([]);
          expect(drawing.nodeGraph().nodes).toHaveLength(1);
          expect(drawing.nodeGraph().nodes[0]!.type).toBe(def.type);
        }
      }
    }
  });

  it("refuses unknown node types with an error echo", async () => {
    const { drawing, session, echoes } = harness();
    await runGesture(session, nodeAddCommand, ["notARealNode"]);
    expect(drawing.nodeGraph().nodes).toHaveLength(0);
    expect(echoes.some((e) => e.level === "error" && e.text.includes("notARealNode"))).toBe(true);
  });
});
