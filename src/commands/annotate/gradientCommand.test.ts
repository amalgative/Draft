import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type HatchEntity } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import { GhostBuffer } from "../ghost";
import type { CommandContext } from "../types";
import { gradientCommand } from "./gradientCommand";
import { describeHatch } from "./hatchEditCommand";

function makeGradientCtx(
  drawing: Drawing,
  opts: { style: string; color1: string; color2: string; angleDeg: number },
) {
  const history = new History();
  const echoes: { text: string; kind: "info" | "error" }[] = [];
  let seq = 0;
  let stringCall = 0;
  const ctx: CommandContext = {
    drawing,
    history,
    ghost: new GhostBuffer(),
    echo: (text: string, kind: "info" | "error" = "info") => echoes.push({ text, kind }),
    setPrompt: () => {},
    getPoint: async () => ({ kind: "keyword", keyword: "Select" }),
    getSelection: async () => ({ kind: "selection", ids: [...drawing.selected] }),
    getString: async () => {
      stringCall++;
      if (stringCall === 1) return { kind: "keyword", keyword: opts.style };
      if (stringCall === 2) return { kind: "string", value: opts.color1 };
      return { kind: "string", value: opts.color2 };
    },
    getValue: async () => ({ kind: "value", value: opts.angleDeg }),
    getDistance: async () => ({ kind: "cancelled" }),
    getAngle: async () => ({ kind: "cancelled" }),
    nextId: () => `gr-${++seq}`,
    commit: (entities: readonly Entity[], label: string) => {
      history.execute({
        label,
        do: () => drawing.addMany(entities),
        undo: () => drawing.remove(entities.map((e) => e.id)),
      });
    },
    modify: () => true,
    erase: () => true,
    versions: {
      hydrate: () => {},
      record: () => {},
      export: () => ({ deltas: [], marks: [] }),
    } as never,
    refuse: () => {},
    editText: async () => ({ kind: "cancelled" }),
  } as unknown as CommandContext;
  return { ctx, echoes, history };
}

describe("gradientCommand", () => {
  it("commits a gradient HatchEntity on a closed polyline boundary and supports undo/redo", async () => {
    const d = new Drawing("gd-1", "Gradient Command Test");
    d.add({
      id: "poly-1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      type: "polyline",
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 20, y: 0, bulge: 0 },
        { x: 20, y: 10, bulge: 0 },
        { x: 0, y: 10, bulge: 0 },
      ],
      closed: true,
    });
    d.setSelection(["poly-1"]);

    const { ctx, echoes, history } = makeGradientCtx(d, {
      style: "Spherical",
      color1: "#1d4ed8",
      color2: "#bae6fd",
      angleDeg: 45,
    });
    await gradientCommand.run(ctx);

    const hatches = [...d.modelSpace().all()].filter((e): e is HatchEntity => e.type === "hatch");
    expect(hatches).toHaveLength(1);
    const h = hatches[0]!;
    expect(h.patternName).toBe("SOLID");
    expect(h.gradient).toMatchObject({
      kind: "spherical",
      color1: "#1d4ed8",
      color2: "#bae6fd",
      centered: true,
    });
    expect(h.gradient!.angle).toBeCloseTo(Math.PI / 4);
    expect(echoes.length).toBeGreaterThan(0);
    expect(describeHatch(h)).toContain("spherical");

    history.undo();
    expect([...d.modelSpace().all()].filter((e) => e.type === "hatch")).toHaveLength(0);

    history.redo();
    expect([...d.modelSpace().all()].filter((e) => e.type === "hatch")).toHaveLength(1);
  });
});
