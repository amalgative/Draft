import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import { pt } from "../../engine/geometry/vec";
import { filletSolidCommand } from "./filletCommand";
import { gizmoAnchorOf } from "./subobjectEdit";
import { threeDRotateCommand } from "./threeDRotateCommand";
import { sourceEditCommand } from "./sourceEditCommands";

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; level?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, level) => echoes.push({ text, level }),
  });
  return { drawing, session, echoes };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

async function createFilletedBox(length = 40, width = 30, height = 20, radius = 2) {
  const h = harness();
  const box: SolidEntity = {
    id: h.drawing.nextId(),
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: { kind: "box", length, width, height } satisfies SolidPrimitive,
  };
  h.drawing.add(box as Entity);
  h.drawing.setSelection([box.id]);
  await drive(h.session, filletSolidCommand, [String(radius)]);
  const filleted = [...h.drawing.all()].find(
    (e): e is SolidEntity => e.type === "solid" && !e.consumedBy && e.primitive.kind === "fillet",
  )!;
  return { ...h, sourceId: box.id, filleted };
}

function solidBounds(e: SolidEntity) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const face of solidFacesOf(e, 0.1)) {
    for (const p of face) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

describe("smooth FILLETSOLID solids: gizmoAnchorOf, 3DROTATE, and 3D SOURCE picking", () => {
  it("computes gizmoAnchorOf and rotates a FILLETSOLID box cleanly via 3DROTATE", async () => {
    const { drawing, session, echoes, filleted } = await createFilletedBox(40, 30, 20, 2);
    const anchor = gizmoAnchorOf(drawing, [filleted], 0.1);
    expect(anchor).not.toBeNull();
    expect(anchor!.origin.x).toBeCloseTo(0, 1);
    expect(anchor!.origin.y).toBeCloseTo(0, 1);
    expect(anchor!.origin.z).toBeCloseTo(10, 1);

    echoes.length = 0;
    drawing.setSelection([filleted.id]);
    await drive(session, threeDRotateCommand, ["X", "90"]);

    expect(echoes.filter((e) => e.level === "error")).toEqual([]);
    const rotated = drawing.get(filleted.id) as SolidEntity;
    const b = solidBounds(rotated);
    // Turning Y/Z by 90 deg around (0, 0, 10) turns width=30 ([-15,15]) into height around Z=10 ([-5,25])
    expect(b.maxZ - b.minZ).toBeCloseTo(30, 0);
    expect(b.maxY - b.minY).toBeCloseTo(20, 0);
  });

  it("opens SOURCE from an interior 3D point on a smooth solid while still refusing empty space", async () => {
    const { drawing, session, echoes, sourceId } = await createFilletedBox(40, 30, 20, 2);
    echoes.length = 0;

    await drive(session, sourceEditCommand, ["0,0,10"]);
    expect(echoes.filter((e) => e.level === "error")).toEqual([]);
    expect(drawing.selectable(drawing.get(sourceId)!)).toBe(true);

    drawing.openSourceEdit(null);
    echoes.length = 0;
    await drive(session, sourceEditCommand, ["500,500"]);
    expect(echoes.some((e) => e.level === "error")).toBe(true);
    expect(drawing.selectable(drawing.get(sourceId)!)).toBe(false);
  });
});
