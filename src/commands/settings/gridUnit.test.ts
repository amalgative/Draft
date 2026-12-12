import { beforeEach, describe, expect, it } from "vitest";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * The settings §2.3 and §3.1 call configurable, and nothing could configure.
 *
 * Found by an AUDIT rather than by a drafter: four fields were read by the
 * renderer and written by no command, so the spec's "major frequency is
 * configurable" was true of the code and false of the product. These tests are
 * about the refusals, because a spacing of zero is not a wider grid — it is a
 * division by zero in the renderer.
 */
/** Let the command's awaits settle, as `driving.test.ts` does. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

async function run(alias: string, answers: string[]): Promise<string[]> {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  void session.run(registry.resolve(alias)!);
  for (const a of answers) {
    await settle();
    session.submitText(a);
  }
  await settle();
  return log;
}

const drafting = () => useSettingsStore.getState().drafting;

beforeEach(() => {
  useSettingsStore
    .getState()
    .setDrafting({ gridSpacing: 1, gridMajorEvery: 10, snapSpacing: 0.5, aperturePx: 12 });
});

describe("GRIDUNIT", () => {
  it("is reachable at all, which is the whole finding", () => {
    // Before this command the field could be read and never written. A test that
    // only checked the arithmetic would have passed the entire time.
    expect(registry.resolve("gridunit")).toBeDefined();
    expect(registry.resolve("snapunit")).toBeDefined();
    expect(registry.resolve("aperture")).toBeDefined();
  });

  it("sets the spacing", async () => {
    await run("gridunit", ["2.5"]);
    expect(drafting().gridSpacing).toBe(2.5);
  });

  it("REFUSES zero, which is not a wider grid but a division by zero", async () => {
    await run("gridunit", ["0", "2"]);
    expect(drafting().gridSpacing).toBe(2);
  });

  it("carries the MAJOR frequency as a keyword, not a second command", async () => {
    // One surface: a drafter changing the spacing is usually deciding what the
    // lattice should look like.
    await run("gridunit", ["Major", "5"]);
    expect(drafting().gridMajorEvery).toBe(5);
    expect(drafting().gridSpacing).toBe(1);
  });

  it("refuses a fractional major frequency", async () => {
    // A major line falls every whole number of minor lines or it falls between
    // them, which is not a lattice.
    await run("gridunit", ["Major", "2.5", "3"]);
    expect(drafting().gridMajorEvery).toBe(3);
  });
});

describe("SNAPUNIT", () => {
  it("is SEPARATE from the grid spacing, which §2.3 requires", async () => {
    // "Snap spacing is a separate setting from visual spacing" — you can snap to
    // a hidden grid or see one and move freely. One command setting both would
    // quietly tie them together.
    await run("snapunit", ["0.25"]);
    expect(drafting().snapSpacing).toBe(0.25);
    expect(drafting().gridSpacing).toBe(1);
  });
});

describe("APERTURE", () => {
  it("sets the pick box in pixels", async () => {
    await run("aperture", ["8"]);
    expect(drafting().aperturePx).toBe(8);
  });

  it("refuses one big enough to catch the whole pane", async () => {
    // An aperture near the size of the pane catches everything on screen, so
    // every click becomes ambiguous and §3.2's cycling becomes the only way to
    // select anything at all.
    await run("aperture", ["500", "20"]);
    expect(drafting().aperturePx).toBe(20);
  });
});
