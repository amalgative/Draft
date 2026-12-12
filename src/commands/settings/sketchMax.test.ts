import { afterEach, describe, expect, it } from "vitest";
import { sketchMaxCommand } from "./sketchMaxCommand";
import { sketchCommand } from "../draw/sketchCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import {
  MAX_SKETCH_VERTICES,
  MAX_SKETCH_VERTICES_SETTING,
  MIN_SKETCH_VERTICES_SETTING,
} from "../../engine/geometry/sketchTrail";
import type { PolylineEntity } from "../../engine/scene/entity";

/**
 * §5.15's `SKETCHMAX` — the vertex budget, once it stopped being a constant.
 *
 * ⚠ The half that matters is not that the command writes the store; it is that
 * SKETCH READS it. A setting nothing consults is the shape this project keeps
 * finding: a field written by a command, read by nothing, and reported as done.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

const DEFAULT = useSettingsStore.getState().drafting.sketchMaxVertices;
afterEach(() => {
  useSettingsStore.getState().setDrafting({ sketchMaxVertices: DEFAULT });
});

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

describe("§5.15 SKETCHMAX writes the budget", () => {
  it("defaults to the constant SKETCH shipped with, so nothing moved", () => {
    // The rule `commandLineFont` follows: a setting arrives holding exactly
    // what was hardcoded, so the day it appears changes nothing.
    expect(DEFAULT).toBe(MAX_SKETCH_VERTICES);
  });

  it("sets it, and says so", async () => {
    const { session, echoes } = harness();
    await run(session, sketchMaxCommand, ["300"]);
    expect(useSettingsStore.getState().drafting.sketchMaxVertices).toBe(300);
    expect(echoes.join(" ")).toContain("300");
  });

  it("⚠ warns what a HIGH value costs rather than only confirming it", async () => {
    const { session, echoes } = harness();
    await run(session, sketchMaxCommand, [String(MAX_SKETCH_VERTICES * 5)]);
    expect(echoes.join(" ")).toContain("grip-edit");
  });

  it("⚠ says nothing about grips at or below the default", async () => {
    const { session, echoes } = harness();
    await run(session, sketchMaxCommand, [String(MAX_SKETCH_VERTICES)]);
    expect(echoes.join(" ")).not.toContain("grip-edit");
  });
});

describe("§5.15 SKETCHMAX refuses rather than clamping", () => {
  it("refuses below the floor and leaves the setting alone", async () => {
    const { session, echoes } = harness();
    const running = session.run(sketchMaxCommand);
    await settle();
    session.submitText(String(MIN_SKETCH_VERTICES_SETTING - 1));
    await settle();
    // Still asking — a valid value is taken next.
    session.submitText("500");
    await settle();
    await running;

    expect(echoes.join(" ")).toContain(String(MIN_SKETCH_VERTICES_SETTING));
    expect(useSettingsStore.getState().drafting.sketchMaxVertices).toBe(500);
  });

  it("refuses above the ceiling", async () => {
    const { session } = harness();
    const running = session.run(sketchMaxCommand);
    await settle();
    session.submitText(String(MAX_SKETCH_VERTICES_SETTING + 1));
    await settle();
    session.submitText("500");
    await settle();
    await running;
    expect(useSettingsStore.getState().drafting.sketchMaxVertices).toBe(500);
  });

  it("refuses a fraction — a vertex count is whole", async () => {
    const { session } = harness();
    const running = session.run(sketchMaxCommand);
    await settle();
    session.submitText("500.5");
    await settle();
    session.submitText("500");
    await settle();
    await running;
    expect(useSettingsStore.getState().drafting.sketchMaxVertices).toBe(500);
  });
});

describe("§5.15 SKETCH READS the setting — the half that could be silently dead", () => {
  it("⚠⚠ honours a lowered budget", async () => {
    useSettingsStore.getState().setDrafting({ sketchMaxVertices: 60 });

    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("1");
    await settle();
    session.submitText("0,0");
    await settle();
    for (let i = 1; i <= 400; i++) session.pointerMove({ x: i, y: 0 });
    await settle();
    session.submitText("400,0");
    await settle();
    session.cancel();
    await running;

    const [line] = [...drawing.all()].filter((e): e is PolylineEntity => e.type === "polyline");
    expect(line).toBeDefined();
    // Well under what the DEFAULT budget would have kept for the same stroke.
    expect(line.vertices.length).toBeLessThanOrEqual(61);
    expect(line.vertices.length).toBeGreaterThan(3);
  });

  it("⚠ the control: the same stroke at the default keeps far more", async () => {
    // Without this, the assertion above passes on a command that simply never
    // records much — and the setting would be doing nothing.
    const { drawing, session } = harness();
    const running = session.run(sketchCommand);
    await settle();
    session.submitText("1");
    await settle();
    session.submitText("0,0");
    await settle();
    for (let i = 1; i <= 400; i++) session.pointerMove({ x: i, y: 0 });
    await settle();
    session.submitText("400,0");
    await settle();
    session.cancel();
    await running;

    const [line] = [...drawing.all()].filter((e): e is PolylineEntity => e.type === "polyline");
    expect(line.vertices.length).toBeGreaterThan(300);
  });
});
