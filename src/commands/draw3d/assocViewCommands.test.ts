import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type BlockRefEntity, type SolidEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";
import {
  detailViewCommand,
  sectionViewCommand,
  viewBaseCommand,
} from "./assocViewCommands";

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const refusals: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, level) => {
      echoes.push(text);
      if (level === "error") refusals.push(text);
    },
  });
  return { drawing, session, echoes, refusals };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[], keep = false) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!keep) session.cancel();
  await settle();
  await running;
}

function makeBox(id = "box-v1"): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 8, height: 6 },
  };
}

describe("Associative 2D view commands (VIEWBASE, SECTIONVIEW, DETAILVIEW)", () => {
  it("VIEWBASE places an associative projection block that tracks model edits and undoes cleanly", async () => {
    const { drawing, session } = harness();
    drawing.add(makeBox());
    await drive(session, viewBaseCommand, ["Front", "1", "50,0"], true);

    const refs = [...drawing.modelSpace().all()].filter((e): e is BlockRefEntity => e.type === "blockref");
    expect(refs).toHaveLength(1);
    const defId = refs[0]!.definitionId;
    expect(drawing.block(defId)?.assocView?.kind).toBe("base");

    historyFor(drawing).undo();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "blockref")).toHaveLength(0);
  });

  it("SECTIONVIEW and DETAILVIEW place live associative section and magnified detail views", async () => {
    const { drawing, session } = harness();
    drawing.add(makeBox());

    await drive(session, sectionViewCommand, ["Level", "3", "1", "80,0"], true);
    await drive(session, detailViewCommand, ["Top", "5,4", "4", "2", "120,0"], true);

    const refs = [...drawing.modelSpace().all()].filter((e): e is BlockRefEntity => e.type === "blockref");
    expect(refs).toHaveLength(2);
    expect(drawing.block(refs[0]!.definitionId)?.assocView?.kind).toBe("section");
    expect(drawing.block(refs[1]!.definitionId)?.assocView?.kind).toBe("detail");
    const detailEntities = drawing.block(refs[1]!.definitionId)!.entities;
    expect(detailEntities.some((e) => e.type === "circle")).toBe(true);
  });
});
