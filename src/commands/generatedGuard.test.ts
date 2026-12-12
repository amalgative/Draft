import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { history } from "../engine/commands/history";
import { historyFor } from "../engine/commands/historyFor";
import { isGenerated } from "../engine/scene/generated";
import { serialize, deserialize } from "../io/amdr";
import { registry } from "./registry";
import { detachCommand } from "./modify/detachCommand";
import { eraseCommand } from "./modify/erase";
import { moveCommand } from "./modify/transformCommands";
import type { CommandDef } from "./types";

/**
 * §17.4, driven through the real session rather than asserted on helpers.
 *
 * **The point of this file is that the refusal is an INVARIANT of the mutation seam**,
 * not a courtesy from commands that remember to ask. Every test here goes through
 * `session.run(...)` and a real command — MOVE and ERASE, which know nothing about
 * §17.4 — so what is being checked is that the backstop holds for a command that was
 * written before generated geometry existed. Which is all 193 of them.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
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
  await running;
}

const generatedLine = (id: string, by = "node:7C") => ({
  ...makeLine(id, pt(0, 0), pt(10, 0), "0"),
  generatedBy: by,
});

const plainLine = (id: string) => makeLine(id, pt(0, 20), pt(10, 20), "0");

beforeEach(() => {
  history.clear();
});

describe("a generated entity is a REAL entity (§17.3)", () => {
  it("is visible, selectable and gripped, unlike a consumed profile", () => {
    // ⚠ The distinction from `consumedBy`, asserted so nobody "tidies" the two
    // mechanisms together: a consumed profile is hidden and unpickable, a generated
    // entity is neither. §17.3: "they are not a preview of a drawing, they are the
    // drawing."
    const { drawing } = harness();
    const gen = generatedLine("g1");
    drawing.addMany([gen]);
    const stored = drawing.get("g1")!;
    expect(drawing.visible(stored)).toBe(true);
    expect(drawing.selectable(stored)).toBe(true);
  });

  it("is picked up by a selection like anything else", () => {
    const { drawing } = harness();
    drawing.addMany([generatedLine("g1")]);
    expect([...drawing.modelSpace().all()].map((e) => e.id)).toContain("g1");
  });
});

describe("editing generated geometry is REFUSED at the seam (§17.4)", () => {
  it("refuses MOVE — a command that knows nothing about §17.4", async () => {
    // ⚠ **The whole argument for the backstop, in one test.** MOVE was written before
    // generated geometry existed and calls no guard; the refusal has to come from the
    // seam or not at all. If someone later "simplifies" `session.ts` by dropping the
    // backstop and relying on per-command guards, this is what fails.
    const { drawing, session, echoes } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);

    await run(session, moveCommand, ["0,0", "50,50"]);

    const after = drawing.get("g1")!;
    expect(after.type).toBe("line");
    // Unmoved: still at its original coordinates.
    expect(JSON.stringify(after)).toContain('"x":10');
    expect(echoes.join("\n")).toContain("regenerates");
  });

  it("⚠ does not CLAIM to have erased what it refused", async () => {
    // The defect this caught in the running app: the refusal printed, and ERASE then said
    // "4 erased." directly under it. The drawing was right and the message was wrong,
    // which is the same class of defect as a silent failure arriving loudly. `ctx.erase`
    // returns a boolean for exactly this.
    const { drawing, session, echoes } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);

    await run(session, eraseCommand, [""]);

    expect(echoes.join("\n")).not.toContain("erased.");
    expect(drawing.get("g1")).toBeDefined();
  });

  it("still reports honestly when it DOES erase", async () => {
    const { drawing, session, echoes } = harness();
    drawing.addMany([plainLine("p1")]);
    drawing.setSelection(["p1"]);

    await run(session, eraseCommand, [""]);

    expect(echoes.join("\n")).toContain("1 erased.");
  });

  it("refuses ERASE and leaves the entity in the drawing", async () => {
    const { drawing, session, echoes } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);

    await run(session, eraseCommand, [""]);

    expect(drawing.get("g1"), "the generated entity survived the erase").toBeDefined();
    expect(echoes.join("\n")).toContain("DETACH");
    // ⚠ Was `toContain("§17.4")` — see generated.test.ts for why that assertion
    // was a violation of the ruling rather than a check on it.
    expect(echoes.join("\n")).toContain("would be discarded the next time it regenerates");
    expect(echoes.join("\n"), "a drafter cannot open a section of spec.md").not.toContain("§");
  });

  it("refuses ALL-OR-NOTHING on a mixed selection", async () => {
    // ⚠ Deliberate, and the reasoning is in the guard: a MOVE that silently moved four
    // of six selected walls is worse than one that moved none and said why. Partial
    // success is indistinguishable from a bug at the moment it happens.
    const { drawing, session } = harness();
    drawing.addMany([generatedLine("g1"), plainLine("p1")]);
    drawing.setSelection(["g1", "p1"]);

    await run(session, eraseCommand, [""]);

    expect(drawing.get("g1")).toBeDefined();
    expect(drawing.get("p1"), "the ordinary entity was NOT erased either").toBeDefined();
  });

  it("leaves ordinary geometry entirely alone", async () => {
    const { drawing, session } = harness();
    drawing.addMany([plainLine("p1")]);
    drawing.setSelection(["p1"]);

    await run(session, eraseCommand, [""]);

    expect(drawing.get("p1"), "an ordinary erase still works").toBeUndefined();
  });
});

describe("DETACH is the way out, and it is one undo step (§17.4)", () => {
  it("clears the field and leaves the geometry", async () => {
    const { drawing, session, echoes } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);

    await run(session, detachCommand, [""]);

    const after = drawing.get("g1")!;
    expect(isGenerated(after)).toBe(false);
    expect(after.type).toBe("line");
    expect(echoes.join("\n")).toContain("detached");
  });

  it("is UNDOABLE in one step", async () => {
    // ⚠ Not optional: a detach that could not be taken back would make an accidental
    // one permanent, and §17.4 offers detaching as the safe way out rather than a
    // commitment.
    const { drawing, session } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);

    await run(session, detachCommand, [""]);
    expect(isGenerated(drawing.get("g1")!)).toBe(false);

    historyFor(drawing).undo();
    expect(isGenerated(drawing.get("g1")!), "undo restored the link").toBe(true);

    historyFor(drawing).redo();
    expect(isGenerated(drawing.get("g1")!)).toBe(false);
  });

  it("makes the entity editable AFTERWARDS — the refusal is gone", async () => {
    const { drawing, session } = harness();
    drawing.addMany([generatedLine("g1")]);
    drawing.setSelection(["g1"]);
    await run(session, detachCommand, [""]);

    drawing.setSelection(["g1"]);
    await run(session, eraseCommand, [""]);

    expect(drawing.get("g1"), "a detached entity erases like any other").toBeUndefined();
  });

  it("says so, without complaining, when nothing was generated", async () => {
    const { drawing, session, echoes } = harness();
    drawing.addMany([plainLine("p1")]);
    drawing.setSelection(["p1"]);

    await run(session, detachCommand, [""]);

    expect(echoes.join("\n")).toContain("nothing to detach");
    // A drafter who selects a whole drawing and runs DETACH has done nothing wrong.
    expect(echoes.join("\n")).not.toContain("error");
  });

  it("is registered and resolves by name", () => {
    expect(registry.resolve("detach")?.id).toBe("modify.detach");
  });
});

describe("generatedBy survives a save (§13.1)", () => {
  it("round-trips through .amdr with no schema change", () => {
    // ⚠ Free, and worth a test precisely BECAUSE it is free: `.amdr` stores an entity as
    // `JSON.stringify(e)` in an opaque blob, so a sparse field persists without touching
    // the format or the Rust side. That is the payoff of B9's seam, and a future change
    // that started enumerating entity fields would break it silently.
    const { drawing } = harness();
    drawing.addMany([generatedLine("g1", "element:a3f-12"), plainLine("p1")]);

    const reopened = deserialize(serialize(drawing), "loaded").drawing;

    expect(reopened.get("g1")!.generatedBy).toBe("element:a3f-12");
    expect(reopened.get("p1")!.generatedBy).toBeUndefined();
  });
});
