import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_KEYBINDINGS } from "../keybindings";
import { isoplaneCommand, isoplaneNextCommand } from "./isoplaneCommand";
import type { CommandDef } from "../types";

/**
 * ISOPLANE and its F5 cycle (spec.md §2.3, §15.1).
 *
 * The lattice arithmetic is `isometric.test.ts`. This is about the SURFACE:
 * that one command carries the style and the plane together, that `Off` gets
 * back to a square grid, and that the key does not open a prompt.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
const drafting = () => useSettingsStore.getState().drafting;

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { session, echoes };
}

/** Run a command, answering its prompt with `answers` in order. */
async function run(def: CommandDef, answers: string[] = []) {
  const { session, echoes } = harness();
  const running = session.run(def);
  await settle();
  for (const a of answers) {
    session.submitText(a);
    await settle();
  }
  await running;
  return echoes.join("\n");
}

beforeEach(() => {
  useSettingsStore.getState().setDrafting({ isometric: false, isoplane: "left" });
});

describe("ISOPLANE carries the style AND the plane", () => {
  it("turns the style on by NAMING a plane", () => {
    // §2.3's argument for one command: nobody turns on an isometric grid without
    // being on a face of the cube, so naming one is what switching on means.
    return (async () => {
      const said = await run(isoplaneCommand, ["Right"]);
      expect(drafting().isometric).toBe(true);
      expect(drafting().isoplane).toBe("right");
      expect(said).toContain("Isoplane Right");
    })();
  });

  it("takes the initial letter, as every keyword prompt here does", async () => {
    await run(isoplaneCommand, ["T"]);
    expect(drafting().isoplane).toBe("top");
  });

  it("`Off` returns to the SQUARE lattice", async () => {
    await run(isoplaneCommand, ["Left"]);
    expect(drafting().isometric).toBe(true);
    const said = await run(isoplaneCommand, ["Off"]);
    expect(drafting().isometric).toBe(false);
    expect(said).toContain("square again");
  });

  it("CYCLES on an empty Enter when already isometric", async () => {
    await run(isoplaneCommand, ["Left"]);
    await run(isoplaneCommand, [""]);
    expect(drafting().isoplane).toBe("top");
  });

  it("turns it ON at Left on an empty Enter when it is off", async () => {
    // ⚠ The drafter asked for something, so doing nothing is the one outcome
    // that cannot be what they meant.
    expect(drafting().isometric).toBe(false);
    await run(isoplaneCommand, [""]);
    expect(drafting().isometric).toBe(true);
    expect(drafting().isoplane).toBe("left");
  });

  it("says what ORTHO will do, not just which plane it is", async () => {
    // A drafter switching plane is switching which two directions they can draw
    // in, and that is the thing worth being told.
    const said = await run(isoplaneCommand, ["Top"]);
    expect(said).toContain("30° and 150°");
  });
});

describe("the F5 cycle", () => {
  it("advances without prompting", async () => {
    await run(isoplaneCommand, ["Left"]);
    await run(isoplaneNextCommand);
    expect(drafting().isoplane).toBe("top");
    await run(isoplaneNextCommand);
    expect(drafting().isoplane).toBe("right");
  });

  it("⚠ has a FOURTH stop — OFF — which the conventional F5 does not", async () => {
    // Requested, and the question that asked for it is the argument: once F5
    // has reached the triangle grid, how does a drafter get back to the square
    // grid? A key that can only turn a very visible mode ON strands whoever
    // pressed it by accident. Recorded in §2.3 as a divergence, not an accident.
    await run(isoplaneCommand, ["Right"]);
    expect(drafting().isometric).toBe(true);

    const said = await run(isoplaneNextCommand);
    expect(drafting().isometric).toBe(false);
    // And it SAYS so: the grid changing shape with no word for it is what made
    // this hard to get out of in the first place.
    expect(said).toMatch(/square/i);
  });

  it("comes back round to Left from off, so the cycle is a cycle", async () => {
    await run(isoplaneCommand, ["Right"]);
    await run(isoplaneNextCommand);
    expect(drafting().isometric).toBe(false);
    await run(isoplaneNextCommand);
    expect(drafting().isometric).toBe(true);
    expect(drafting().isoplane).toBe("left");
  });

  it("turns the style ON rather than appearing to do nothing", async () => {
    expect(drafting().isometric).toBe(false);
    await run(isoplaneNextCommand);
    expect(drafting().isometric).toBe(true);
    expect(drafting().isoplane).toBe("left");
  });

  it("⚠ is what F5 is BOUND to, not the prompting command", () => {
    // The gate in `toggleCommands.test.ts` says why: a key that runs a command
    // with a prompt opens one where a drafter expected an instant change. This
    // asserts the binding actually took the no-prompt half.
    const f5 = DEFAULT_KEYBINDINGS.find((b) => b.key === "f5");
    expect(f5?.command).toBe("settings.isoplanenext");
  });
});
