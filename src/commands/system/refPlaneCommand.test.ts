import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { newSystemDefinition } from "../../engine/system/systemDefinition";
import { activeRefPlaneId, resolveReferencePlanes } from "../../engine/system/referencePlanes";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { refPlaneCommand } from "./refPlaneCommand";

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(withSystem = true) {
  const drawing = new Drawing("d", "Casework");
  if (withSystem) {
    const base = newSystemDefinition({ id: "sys-1", name: "Casework", category: "Casework" });
    drawing.setSystem({
      ...base,
      parameters: [{ id: "p-depth", name: "Depth", kind: "length", scope: "instance", default: 600 }],
    });
  }
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  const errors = () => echoes.filter((e) => e.kind === "error").map((e) => e.text).join("\n");
  return { drawing, session, errors };
}

async function run(session: CommandSession, lines: readonly string[]) {
  const running = session.run(refPlaneCommand);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!session.idle) session.cancel();
  await running;
}

describe("REFPLANE command", () => {
  it("registers under REFPLANE and RPLANE aliases", () => {
    expect(registry.resolve("refplane")?.id).toBe("system.refplane");
    expect(registry.resolve("rplane")?.id).toBe("system.refplane");
  });

  it("refuses non-system drawings cleanly", async () => {
    const h = harness(false);
    await run(h.session, []);
    expect(h.errors()).toContain("NEWSYSTEM");
  });

  it("adds origin planes, adds parameter-driven plane, removes, and supports undo/redo", async () => {
    const h = harness(true);

    // 1. Add Origins (XY, XZ, YZ)
    await run(h.session, ["Origins"]);
    expect(h.errors()).toBe("");
    expect(h.drawing.system!.framework.reference_planes).toHaveLength(3);

    // 2. Add a custom XZ plane driven by Depth
    await run(h.session, ["Add", "BackFace", "XZ", "50", "Depth"]);
    expect(h.errors()).toBe("");
    const planes = resolveReferencePlanes(h.drawing.system!);
    expect(planes).toHaveLength(4);
    const back = planes.find((p) => p.name === "BackFace")!;
    expect(back.parameterId).toBe("p-depth");
    expect(back.origin).toEqual({ x: 0, y: 600, z: 0 });

    // 3. Remove BackFace
    await run(h.session, ["Remove", "BackFace"]);
    expect(h.drawing.system!.framework.reference_planes).toHaveLength(3);

    // Undo back to 4 planes
    historyFor(h.drawing).undo();
    expect(h.drawing.system!.framework.reference_planes).toHaveLength(4);

    // Undo BackFace addition back to 3 planes
    historyFor(h.drawing).undo();
    expect(h.drawing.system!.framework.reference_planes).toHaveLength(3);
  });

  it("creates face-aligned planes, activates a workplane into UCS, and resets to World", async () => {
    const h = harness(true);

    await run(h.session, ["Face", "SlopedRoof", "0,10,20", "0,3,4"]);
    expect(h.errors()).toBe("");
    const planes = resolveReferencePlanes(h.drawing.system!);
    expect(planes).toHaveLength(1);
    const roof = planes[0]!;
    expect(roof.name).toBe("SlopedRoof");
    expect(roof.origin).toEqual({ x: 0, y: 10, z: 20 });
    expect(roof.normal.y).toBeCloseTo(0.6);
    expect(roof.normal.z).toBeCloseTo(0.8);

    await run(h.session, ["Activate", "SlopedRoof"]);
    expect(h.errors()).toBe("");
    expect(activeRefPlaneId(h.drawing.id)).toBe(roof.id);
    expect(h.drawing.ucs.current.name).toBe("SlopedRoof");
    expect(h.drawing.ucs.current.origin).toEqual({ x: 0, y: 10, z: 20 });

    await run(h.session, ["World"]);
    expect(h.errors()).toBe("");
    expect(activeRefPlaneId(h.drawing.id)).toBeNull();
    expect(h.drawing.ucs.current.name).toBe("World");
  });
});
