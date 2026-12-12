import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makePolyline,
  type ViewportEntity,
} from "../../engine/scene/entity";
import { PAPER_SIZES, makeViewportFields } from "../../engine/scene/layout";
import { describeOverrides, vpClipCommand, vpLayerCommand } from "./layoutCommands";
import { pt } from "../../engine/geometry/vec";

/**
 * VPLAYER — the typed surface onto §9's VPOVERRIDES (§11.1).
 *
 * The map itself is gated in `vpOverride.test.ts` and its two consumers in the
 * renderer's and the plotter's. What is here is the COMMAND: which question it
 * asks, what it writes, and — the part worth most — what it declines to write.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  drawing.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL", color: "#00ff00", lineweight: 0.5 },
  ]);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });

  const layout = drawing.addLayout("Sheet", PAPER_SIZES["ARCH-D"].size);
  drawing.setActiveSpace(layout.id);
  const vp: ViewportEntity = {
    id: drawing.nextId(),
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(10, 8), 10, 8, { target: pt(0, 0), scale: 1 / 48 }),
  };
  drawing.add(vp);
  drawing.setSelection([vp.id]);
  return { drawing, session, echoes, vp };
}

async function drive(session: CommandSession, lines: readonly string[]): Promise<string[]> {
  const asked: string[] = [];
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) asked.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  return asked;
}

const after = (drawing: Drawing, id: string) => drawing.get(id) as ViewportEntity;

describe("VPLAYER writes the map", () => {
  it("freezes a layer in this window", async () => {
    const { drawing, session, vp } = harness();
    const running = session.run(vpLayerCommand);
    await drive(session, ["Freeze", "A-WALL"]);
    await running;
    expect(after(drawing, vp.id).layerOverrides).toEqual({ "A-WALL": { frozen: true } });
  });

  it("THAW clears the key rather than storing `frozen: false`", async () => {
    // "Not overridden" and "overridden to visible" are the same picture, so they
    // have to be the same drawing — the sparseness rule the whole map follows.
    const { drawing, session, vp } = harness();
    drawing.replace({ ...vp, layerOverrides: { "A-WALL": { frozen: true } } });

    const running = session.run(vpLayerCommand);
    await drive(session, ["Thaw", "A-WALL"]);
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("layerOverrides");
  });

  it("sets a colour, and MERGES it with a freeze already there", async () => {
    const { drawing, session, vp } = harness();
    drawing.replace({ ...vp, layerOverrides: { "A-WALL": { frozen: true } } });

    const running = session.run(vpLayerCommand);
    await drive(session, ["Colour", "A-WALL", "#ff0000"]);
    await running;
    expect(after(drawing, vp.id).layerOverrides).toEqual({
      "A-WALL": { frozen: true, color: "#ff0000" },
    });
  });

  it("sets a lineweight", async () => {
    const { drawing, session, vp } = harness();
    const running = session.run(vpLayerCommand);
    await drive(session, ["Lineweight", "A-WALL", "2"]);
    await running;
    expect(after(drawing, vp.id).layerOverrides).toEqual({ "A-WALL": { lineweight: 2 } });
  });

  it("RESET drops the whole map without asking for a layer", async () => {
    const { drawing, session, vp } = harness();
    drawing.replace({
      ...vp,
      layerOverrides: { "A-WALL": { frozen: true }, "0": { color: "#ff0000" } },
    });

    const running = session.run(vpLayerCommand);
    const asked = await drive(session, ["Reset"]);
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("layerOverrides");
    // It never asked which layer — "undo the lot" must not be a walk through
    // every name.
    expect(asked.some((p) => /layer name/i.test(p))).toBe(false);
  });
});

describe("VPLAYER declines to write what the drawing already says", () => {
  it("typing the layer's OWN colour clears the override rather than copying it", async () => {
    // A patch that repeats the table is a patch that will silently stop tracking
    // the layer — recolour A-WALL afterwards and this window would keep the old
    // colour for no reason a drafter could see.
    const { drawing, session, vp } = harness();
    drawing.replace({ ...vp, layerOverrides: { "A-WALL": { color: "#ff0000" } } });

    const running = session.run(vpLayerCommand);
    await drive(session, ["Colour", "A-WALL", "#00ff00"]);
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("layerOverrides");
  });

  it("and the same for a lineweight equal to the layer's", async () => {
    const { drawing, session, vp } = harness();
    drawing.replace({ ...vp, layerOverrides: { "A-WALL": { lineweight: 2 } } });

    const running = session.run(vpLayerCommand);
    await drive(session, ["Lineweight", "A-WALL", "0.5"]);
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("layerOverrides");
  });

  it("refuses a layer name it does not have, and writes nothing", async () => {
    const { drawing, session, vp } = harness();
    const running = session.run(vpLayerCommand);
    await drive(session, ["Freeze", "A-NOSUCH"]);
    session.cancel();
    await settle();
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("layerOverrides");
  });
});

describe("VPCLIP takes a shape and CONSUMES it", () => {
  it("clips the window to a closed polyline and erases the source", async () => {
    // ⚠ The erase is the half found by DRIVING: a clipped window's frame IS the
    // shape, so leaving the source produces two objects on one outline that no
    // click can tell apart — an ERASE aimed at the polyline took the viewport.
    const { drawing, session, vp } = harness();
    const shape = makePolyline(
      drawing.nextId(),
      [
        { x: 4, y: 4, bulge: 0 },
        { x: 16, y: 4, bulge: 0 },
        { x: 16, y: 12, bulge: 0 },
        { x: 4, y: 12, bulge: 0 },
      ],
      true,
      "0",
    );
    drawing.add(shape);
    drawing.setSelection([vp.id]);

    const running = session.run(vpClipCommand);
    await settle();
    session.submitText("Select");
    await settle();
    session.pointerPickMany([shape.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    const after = drawing.get(vp.id) as ViewportEntity;
    expect(after.boundary).toHaveLength(4);
    // The rectangle followed the shape's bounding box.
    expect(after.center).toEqual({ x: 10, y: 8 });
    expect(after.width).toBe(12);
    expect(drawing.get(shape.id)).toBeUndefined();
  });

  it("DELETE makes it rectangular again and writes no field", async () => {
    const { drawing, session, vp } = harness();
    drawing.replace({
      ...vp,
      boundary: [
        { x: 4, y: 4 },
        { x: 16, y: 4 },
        { x: 10, y: 12 },
      ],
    });

    const running = session.run(vpClipCommand);
    await drive(session, ["Delete"]);
    await running;
    expect(Object.keys(after(drawing, vp.id))).not.toContain("boundary");
  });

  it("refuses a shape that bounds nothing, and changes nothing", async () => {
    const { drawing, session, echoes, vp } = harness();
    const line = makeLine(drawing.nextId(), pt(4, 4), pt(16, 4), "0");
    drawing.add(line);
    drawing.setSelection([vp.id]);

    const running = session.run(vpClipCommand);
    await settle();
    session.submitText("Select");
    await settle();
    session.pointerPickMany([line.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(Object.keys(after(drawing, vp.id))).not.toContain("boundary");
    expect(echoes.join("\n")).toMatch(/CLOSED/);
    // ⚠ And the shape a drafter drew is still there — a refusal that consumed
    // its input would be the worst of both.
    expect(drawing.get(line.id)).toBeDefined();
  });
});

describe("what it SAYS before it asks", () => {
  it("reports the current overrides, because a patch is invisible on a sheet", () => {
    const { vp, drawing } = harness();
    const layers = drawing.layers();
    expect(describeOverrides(vp, layers)).toMatch(/shows the drawing's own layers/);

    const patched: ViewportEntity = {
      ...vp,
      layerOverrides: { "A-WALL": { frozen: true, lineweight: 2 } },
    };
    const said = describeOverrides(patched, layers);
    expect(said).toContain("A-WALL");
    expect(said).toContain("frozen");
    expect(said).toContain("2 mm");
    // The layer NOT overridden is not listed — a summary that named every layer
    // would bury the one fact it exists to carry.
    expect(said).not.toContain("(none)");
    expect(said.match(/A-WALL/g)).toHaveLength(1);
  });
});
