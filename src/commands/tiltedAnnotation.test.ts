import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { rotatedAboutX, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { textCommand } from "./draw/textCommands";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⚠ TEXT asks for a BOX by default since 2026-09-29 (spec.md §8.2's ruling) —
 * a first corner, then the opposite one. This file drives the SINGLE-LINE path
 * (point, height, rotation), so it says so rather than relying on a default
 * that is no longer that path. `textBoxCommand.test.ts` drives the box.
 */
beforeEach(() => useSettingsStore.getState().setDrafting({ textSingleLine: true }));
import { polygonCommand } from "./draw/polygonCommand";
import { projectToPlan } from "../engine/scene/project";
import { noteTiltedPlane } from "./planeGuard";
import type { CommandDef } from "./types";

/**
 * Annotation on a tilted construction plane (spec.md §16.1, the ruling of
 * 2026-08-30).
 *
 * ⚠⚠ **The question these answer is NOT "does the notice fire".** It is whether
 * the thing is actually PLACED — because a command that echoes a notice and then
 * quietly does nothing passes any test written about the message. That was the
 * exact fault in this session's first cross-plane pick tests, and it is worth
 * not repeating one screen later.
 *
 * ⚠ **A 60° roof, not a wall.** A wall is edge-on to the plan, so §16.3 refuses
 * every point pick in it — nothing can be placed there by typing a coordinate.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const roof = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 3);

function harness(ucs: Ucs) {
  const drawing = new Drawing("d", "D");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (m) => echoes.push(m),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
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

/**
 * TEXT, driven to completion.
 *
 * ⚠ **The last step is `submitTextEdit`, not `submitText`.** §14's in-place
 * editor is its own request kind, so a drive that keeps sending command-line
 * text never finishes the string and the cancel throws it away — leaving a test
 * that asserts about echoes passing while nothing is placed. Which is exactly
 * what the first version of this file did, in the untilted control too.
 */
async function writeText(session: CommandSession, content: string) {
  const running = session.run(textCommand);
  for (const l of ["5,5", "2.5", "0"]) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.submitTextEdit(content);
  await settle();
  session.cancel();
  await settle();
  await running;
}

describe("§16.1 annotation on a tilted plane", () => {
  it("⚠⚠ actually PLACES text, where it used to refuse", async () => {
    const { drawing, session, echoes } = harness(roof());
    await writeText(session, "ROOF");

    const texts = [...drawing.all()].filter((e) => e.type === "text");
    expect(texts, "the notice fired and nothing was placed").toHaveLength(1);
    expect(texts[0].type === "text" && texts[0].content).toBe("ROOF");
    expect(echoes.join(" ")).toMatch(/unforeshortened/);
  });

  it("places a POLYGON there too — the guard covered eleven kinds", async () => {
    const { drawing, session } = harness(roof());
    await run(session, polygonCommand, ["6", "0,0", "", "10,0"]);
    expect([...drawing.all()].filter((e) => e.type === "polyline")).toHaveLength(1);
  });

  it("⚠ the placed entity carries the PLANE, which is what makes it honest", async () => {
    const { drawing, session } = harness(roof());
    await writeText(session, "ROOF");
    const [text] = [...drawing.all()].filter((e) => e.type === "text");

    // It is ON the roof, not flattened into the plan on the way in.
    expect(text.normal, "the text was placed without its plane").toBeDefined();

    // ⚠ And this is the approximation the notice describes, asserted rather
    // than described: the PROJECTION moves the insertion point and leaves the
    // height alone. Right place, full size.
    const flat = projectToPlan(text);
    expect(flat.type === "text" && flat.height).toBe(text.type === "text" && text.height);
    expect(flat.type === "text" && flat.at.y).not.toBe(text.type === "text" && text.at.y);
  });

  it("⚠ the untilted case is silent — a notice that always fires is noise", async () => {
    const { drawing, session, echoes } = harness(WORLD_UCS);
    await writeText(session, "FLAT");
    expect([...drawing.all()].filter((e) => e.type === "text")).toHaveLength(1);
    expect(echoes.join(" ")).not.toMatch(/unforeshortened/);
  });
});

describe("§16.1 the notice is once PER COMMAND", () => {
  /**
   * ⚠⚠ **Asserted on the function, because no command exercises it yet.**
   * Every one of the twenty-one call sites notices once at the top, so removing
   * the once-per-run bookkeeping altogether passed every test driven through a
   * command — the mutant survived and the tests could not have told.
   *
   * That makes the `WeakSet` defensive rather than load-bearing TODAY, and the
   * honest response is to say so and pin the contract here, not to delete it and
   * find out the day a command starts placing in a loop. §16.1 states the rule;
   * this is the rule, tested.
   */
  it("says it once for one context and again for the next", async () => {
    const { drawing, echoes } = harness(roof());
    const ctx = { drawing, echo: (m: string) => echoes.push(m) } as never;
    noteTiltedPlane(ctx, "plane.thing.dimension");
    noteTiltedPlane(ctx, "plane.thing.dimension");
    noteTiltedPlane(ctx, "plane.thing.text");
    expect(echoes.filter((e) => /unforeshortened/.test(e)), "it repeated within one run").toHaveLength(1);

    // A second command is a second context, and must be told again — a drafter
    // who ran TEXT ten minutes ago has not been told about THIS one.
    const second = { drawing, echo: (m: string) => echoes.push(m) } as never;
    noteTiltedPlane(second, "plane.thing.dimension");
    expect(echoes.filter((e) => /unforeshortened/.test(e))).toHaveLength(2);
  });
});
