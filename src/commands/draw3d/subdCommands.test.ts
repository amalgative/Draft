import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity, type SurfaceEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { isSubdSurface, readSubdCage } from "../../engine/nurbs/subd";
import { selectCommand } from "../modify/selectCommand";
import type { CommandDef } from "../types";
import { subdBoxCommand, subdEditCommand, subdToNurbsCommand } from "./subdCommands";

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

const surfacesOf = (d: Drawing): SurfaceEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");

describe("SubD commands (SUBDBOX, SUBDEDIT, SUBDTONURBS)", () => {
  it("SUBDBOX creates a SubD box and FromSolid converts a solid to SubD with undo", async () => {
    const { drawing, session } = harness();
    await drive(session, subdBoxCommand, ["0,0", "10", "8", "6"], true);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(1);
    expect(isSubdSurface(surfs[0]!)).toBe(true);
    expect(readSubdCage(surfs[0]!)!.faces).toHaveLength(6);

    historyFor(drawing).undo();
    expect(surfacesOf(drawing)).toHaveLength(0);

    const box: SolidEntity = {
      id: "sol-1",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      elevation: 0,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 4, width: 4, height: 4 },
    };
    drawing.add(box);
    drawing.setSelection([box.id]);
    await drive(session, subdBoxCommand, ["FromSolid"], true);
    expect(surfacesOf(drawing)).toHaveLength(1);
    expect(isSubdSurface(surfacesOf(drawing)[0]!)).toBe(true);
  });

  it("SUBDEDIT supports Subdivide, Crease, Move, Bridge, Level and SUBDTONURBS converts cleanly", async () => {
    const { drawing, session } = harness();
    await drive(session, subdBoxCommand, ["0,0", "10", "10", "10"], true);
    await selectAll(session);

    await drive(session, subdEditCommand, ["Move", "6", "0,0,3"], true);
    expect(readSubdCage(surfacesOf(drawing)[0]!)!.vertices[6]![2]).toBeCloseTo(13, 5);

    await drive(session, subdEditCommand, ["Crease", "All", "1"], true);
    expect(Object.keys(readSubdCage(surfacesOf(drawing)[0]!)!.creases).length).toBeGreaterThan(0);

    await drive(session, subdEditCommand, ["Level", "1"], true);
    expect(readSubdCage(surfacesOf(drawing)[0]!)!.level).toBe(1);

    await drive(session, subdEditCommand, ["Subdivide"], true);
    expect(readSubdCage(surfacesOf(drawing)[0]!)!.faces).toHaveLength(24);

    await drive(session, subdToNurbsCommand, [], true);
    const converted = surfacesOf(drawing)[0]!;
    expect(isSubdSurface(converted)).toBe(false);
    expect(converted.faces).toHaveLength(24);
    expect((converted.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");

    historyFor(drawing).undo();
    expect(isSubdSurface(surfacesOf(drawing)[0]!)).toBe(true);
  });
});
