import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../../engine/scene/entity";
import { massPropertiesOf } from "../../engine/scene/massProperties";
import { historyFor } from "../../engine/commands/historyFor";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { selectCommand } from "../modify/selectCommand";
import type { CommandDef } from "../types";
import { draftFaceCommand, shellCommand } from "./shellDraftCommands";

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

const selectAll = (session: CommandSession) => drive(session, selectCommand, ["all", ""], true);

const solidsOf = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);

function makeBox(id = "box-1"): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 10, height: 10 },
  };
}

describe("SHELL and DRAFTFACE commands", () => {
  it("SHELL hollows a selected box with Top removed and restores on undo", async () => {
    const { drawing, session } = harness();
    setSubobjectSelection(null);
    drawing.add(makeBox());
    await selectAll(session);
    await drive(session, shellCommand, ["1", "Top"], true);

    const solids = solidsOf(drawing);
    expect(solids).toHaveLength(1);
    expect(massPropertiesOf(solids)!.volume).toBeCloseTo(424, 2);

    historyFor(drawing).undo();
    expect(massPropertiesOf(solidsOf(drawing))!.volume).toBeCloseTo(1000, 2);
  });

  it("SHELL supports None open face (closed hollow box)", async () => {
    const { drawing, session } = harness();
    setSubobjectSelection(null);
    drawing.add(makeBox());
    await selectAll(session);
    await drive(session, shellCommand, ["1", "None"], true);

    expect(massPropertiesOf(solidsOf(drawing))!.volume).toBeCloseTo(488, 2);
  });

  it("SHELL removes the active face subobject directly without asking open-face mode", async () => {
    const { drawing, session } = harness();
    const box = makeBox();
    drawing.add(box);
    const topo = solidTopology(box, 0.05);
    const topIdx = topo.faces.findIndex((f) => f.normal.z > 0.9);
    expect(topIdx).toBeGreaterThanOrEqual(0);
    setSubobjectSelection({ entity: box.id, kind: "face", index: topIdx, tolerance: 0.05 });

    await drive(session, shellCommand, ["1"], true);
    expect(massPropertiesOf(solidsOf(drawing))!.volume).toBeCloseTo(424, 2);
    setSubobjectSelection(null);
  });

  it("DRAFTFACE tapers side faces along Z and supports undo", async () => {
    const { drawing, session } = harness();
    setSubobjectSelection(null);
    drawing.add(makeBox());
    await selectAll(session);
    await drive(session, draftFaceCommand, ["Z", "10"], true);

    const a1 = 10;
    const a2 = 10 + 2 * 10 * Math.tan((10 * Math.PI) / 180);
    const expectedVol = (10 / 3) * (a1 * a1 + a1 * a2 + a2 * a2);
    expect(massPropertiesOf(solidsOf(drawing))!.volume).toBeCloseTo(expectedVol, 1);

    historyFor(drawing).undo();
    expect(massPropertiesOf(solidsOf(drawing))!.volume).toBeCloseTo(1000, 2);
  });

  it("refuses non-solid selection for SHELL and DRAFTFACE", async () => {
    const { drawing, session, refusals } = harness();
    setSubobjectSelection(null);
    drawing.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
    await selectAll(session);
    await drive(session, shellCommand, [], true);
    await drive(session, draftFaceCommand, [], true);

    expect(refusals).toHaveLength(2);
  });
});
