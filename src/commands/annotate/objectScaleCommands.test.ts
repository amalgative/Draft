import { describe, expect, it } from "vitest";
import {
  annoAllVisibleCommand,
  annoAutoScaleCommand,
  annoScaleCommand,
  annotativeCommand,
  objectScaleCommand,
} from "./annotativeCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeText, type Entity } from "../../engine/scene/entity";
import { scalesOf } from "../../engine/scene/annotative";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §8.8's supported-scale list, driven through the commands that reach it.
 *
 * The engine-level rules are `scene/objectScale.test.ts`. This is the half a
 * drafter meets: that the list can be created, added to and reported at all, and
 * that ANNOAUTOSCALE puts its edit on the undo stack rather than mutating behind
 * a setter.
 */
const S50 = 1 / 50;
const S100 = 1 / 100;

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  drawing.add(makeText("t", pt(0, 0), "GRID A", 2.5, "0"));
  return { drawing, session, echoes };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/**
 * Both commands take the drawing's EXISTING selection without prompting for
 * one, so every sequence below answers the prompts that follow it — a leading
 * `ALL` would be read as an answer to the next question instead.
 */

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

const label = (d: Drawing): Entity => d.get("t")!;

describe("ANNOTATIVE starts the list", () => {
  it("stamps the CURRENT scale, so the list is never write-only", () => {
    // Without this the list would only ever be absent — meaning every scale —
    // and ANNOALLVISIBLE, ANNOAUTOSCALE and the ghosts would all be vacuous on
    // everything this command ever made.
    return (async () => {
      const { drawing, session } = harness();
      drawing.annotationScale = S50;
      drawing.setSelection(["t"]);
      await run(session, annotativeCommand, ["Yes"]);
      expect(scalesOf(label(drawing))).toEqual([S50]);
    })();
  });

  it("takes the list away again with the flag", async () => {
    // A list left behind on a non-annotative entity would come back into force
    // the moment the flag was set again — an entity remembering a decision the
    // drafter reversed.
    const { drawing, session } = harness();
    drawing.annotationScale = S50;
    drawing.setSelection(["t"]);
    await run(session, annotativeCommand, ["Yes"]);
    drawing.setSelection(["t"]);
    await run(session, annotativeCommand, ["No"]);
    expect(label(drawing).scales).toBeUndefined();
    expect(label(drawing).annotative).toBeUndefined();
  });
});

describe("OBJECTSCALE", () => {
  async function annotativeAt(scale: number) {
    const h = harness();
    h.drawing.annotationScale = scale;
    h.drawing.setSelection(["t"]);
    await run(h.session, annotativeCommand, ["Yes"]);
    return h;
  }

  it("adds a second scale, and the entity then supports both", async () => {
    const { drawing, session } = await annotativeAt(S50);
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, ["Add", "1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50, S100]);
  });

  it("removes one, and refuses to remove the last", async () => {
    const { drawing, session, echoes } = await annotativeAt(S50);
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, ["Add", "1:100"]);
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, ["Delete", "1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50]);

    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, ["Delete", "1:50"]);
    expect(scalesOf(label(drawing))).toEqual([S50]);
    expect(echoes.join(" ")).toMatch(/at least one/);
  });

  it("explains the NO-LIST case instead of appearing to do nothing", async () => {
    // An entity from a drawing written before the list existed already supports
    // every scale, so Add would NARROW it. That refusal is right and completely
    // opaque unless it is said out loud.
    const { drawing, session, echoes } = harness();
    drawing.replace({ ...label(drawing), annotative: true });
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, ["Add", "1:100"]);
    expect(scalesOf(label(drawing))).toBeNull();
    expect(echoes.join(" ")).toMatch(/already support every scale/);
  });

  it("LISTS without changing anything", async () => {
    const { drawing, session, echoes } = await annotativeAt(S50);
    const before = label(drawing);
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, [""]);
    expect(label(drawing)).toBe(before);
    expect(echoes.join(" ")).toMatch(/1:50/);
  });

  it("refuses a selection with nothing annotative in it", async () => {
    const { drawing, session, echoes } = harness();
    drawing.setSelection(["t"]);
    await run(session, objectScaleCommand, [""]);
    expect(echoes.join(" ")).toMatch(/Use ANNOTATIVE first/);
  });
});

describe("ANNOAUTOSCALE", () => {
  async function annotativeAt(scale: number) {
    const h = harness();
    h.drawing.annotationScale = scale;
    h.drawing.setSelection(["t"]);
    await run(h.session, annotativeCommand, ["Yes"]);
    return h;
  }

  it("is OFF by default, so CANNOSCALE does not quietly edit the drawing", async () => {
    const { drawing, session } = await annotativeAt(S50);
    drawing.setSelection(["t"]);
    await run(session, annoScaleCommand, ["1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50]);
  });

  it("ON adds the new scale to the SELECTION when CANNOSCALE changes", async () => {
    const { drawing, session } = await annotativeAt(S50);
    await run(session, annoAutoScaleCommand, ["Yes"]);
    drawing.setSelection(["t"]);
    await run(session, annoScaleCommand, ["1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50, S100]);
  });

  it("leaves UNSELECTED objects alone, which is what makes it usable", async () => {
    const { drawing, session } = await annotativeAt(S50);
    await run(session, annoAutoScaleCommand, ["Yes"]);
    drawing.clearSelection();
    await run(session, annoScaleCommand, ["1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50]);
  });

  it("puts its edit on the UNDO stack rather than mutating behind a setter", async () => {
    // The reason it lives in the command and not in `annotationScale`'s setter:
    // only a command can put something on §4.5's stack, and an edit with no undo
    // step is an edit a drafter cannot take back.
    const { drawing, session } = await annotativeAt(S50);
    await run(session, annoAutoScaleCommand, ["Yes"]);
    drawing.setSelection(["t"]);
    await run(session, annoScaleCommand, ["1:100"]);
    expect(scalesOf(label(drawing))).toEqual([S50, S100]);
    historyFor(drawing).undo();
    expect(scalesOf(label(drawing))).toEqual([S50]);
  });
});

describe("ANNOALLVISIBLE", () => {
  it("is reachable, which is the whole reason it is a command", async () => {
    const { drawing, session } = harness();
    expect(drawing.annoAllVisible).toBe(true);
    await run(session, annoAllVisibleCommand, ["No"]);
    expect(drawing.annoAllVisible).toBe(false);
    await run(session, annoAllVisibleCommand, ["Yes"]);
    expect(drawing.annoAllVisible).toBe(true);
  });

  it("keeps its value on a bare Enter", async () => {
    const { drawing, session } = harness();
    await run(session, annoAllVisibleCommand, ["No"]);
    await run(session, annoAllVisibleCommand, [""]);
    expect(drawing.annoAllVisible).toBe(false);
  });
});
