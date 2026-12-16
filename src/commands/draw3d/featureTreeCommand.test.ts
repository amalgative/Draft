import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import { massPropertiesOf } from "../../engine/scene/massProperties";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";
import { featureTreeCommand } from "./featureTreeCommand";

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

describe("FEATURETREE command", () => {
  it("lists features, edits a solid parameter with undo, and regenerates constrained features", async () => {
    const { drawing, session, echoes } = harness();
    const box: SolidEntity = {
      id: "box-f1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 5, width: 4, height: 2 },
    };
    drawing.add(box);

    await drive(
      session,
      featureTreeCommand,
      ["EditParam", "box-f1", "height", "10", "Regen", "Done"],
      true,
    );

    expect(echoes.some((m) => m.includes("box-f1"))).toBe(true);
    expect(massPropertiesOf([drawing.get("box-f1") as SolidEntity])!.volume).toBeCloseTo(200, 2);

    historyFor(drawing).undo();
    expect(massPropertiesOf([drawing.get("box-f1") as SolidEntity])!.volume).toBeCloseTo(40, 2);
  });

  it("refuses empty drawing", async () => {
    const { session, refusals } = harness();
    await drive(session, featureTreeCommand, [], true);
    expect(refusals.length).toBeGreaterThan(0);
  });
});
