import { describe, expect, it } from "vitest";
import { updateFieldCommand } from "./updateFieldCommand";
import { Drawing } from "../../engine/scene/drawing";
import type { CommandContext } from "../types";
import type { Entity } from "../../engine/scene/entity";
import type { TextEntity } from "../../engine/scene/entity";
import type { TextField, TextFieldKind } from "../../engine/scene/textRuns";

/**
 * **UPDATEFIELD — the explicit half of §8.2's trigger.**
 *
 * ⚠⚠ It exists because DATE is excluded from the automatic pass: **without an
 * explicit verb a date field could never be brought up to date at all.** So the
 * case that matters most here is the one OPEN deliberately refuses.
 */

const STALE = "stale";

const fielded = (id: string, kind: TextFieldKind): TextEntity =>
  ({
    id,
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: STALE,
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    fields: [{ kind, from: 0, to: STALE.length }] satisfies TextField[],
  }) as unknown as TextEntity;

function harness(...kinds: TextFieldKind[]) {
  const drawing = new Drawing("d", "D");
  kinds.forEach((k, i) => drawing.add(fielded(`t${i}`, k)));
  drawing.filePath = "/home/me/plan.amdr";
  const echoes: string[] = [];
  const modified: { before: Entity[]; after: Entity[]; label: string }[] = [];
  const ctx = {
    drawing,
    echo: (text: string) => echoes.push(text),
    modify: (before: Entity[], after: Entity[], label: string) => {
      modified.push({ before, after, label });
      // Apply, so the assertions can read the drawing the drafter would see.
      for (const e of after) drawing.replace(e);
    },
  } as unknown as CommandContext;
  return { drawing, ctx, echoes, modified };
}

const textOf = (d: Drawing, id: string): string => (d.get(id) as unknown as TextEntity).content;

describe("UPDATEFIELD updates every kind, including the date", () => {
  /**
   * ⚠⚠ **THE REASON THE COMMAND EXISTS.** OPEN deliberately leaves the date
   * alone, so this is the only route by which a "drawn on" date can ever move.
   * If this passed for the filename and failed for the date, the exemption would
   * have become a permanent freeze.
   */
  it("updates a DATE field, which OPEN refuses to touch", async () => {
    const h = harness("date");
    await updateFieldCommand.run(h.ctx);
    expect(textOf(h.drawing, "t0")).not.toBe(STALE);
    expect(textOf(h.drawing, "t0")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("updates a filename field too", async () => {
    const h = harness("filename");
    await updateFieldCommand.run(h.ctx);
    expect(textOf(h.drawing, "t0")).toBe("plan.amdr");
  });

  /**
   * ⚠⚠ **UNDOABLE, and that is the difference from what OPEN does.** OPEN
   * writes straight into the spaces because a document being opened has no
   * history to pollute. A drafter who runs this on a live drawing and dislikes
   * the result must be able to press Ctrl-Z — so it must go through `ctx.modify`
   * and not through `refreshAllFields`.
   */
  it("goes through ctx.modify, so it can be undone", async () => {
    const h = harness("date");
    await updateFieldCommand.run(h.ctx);
    expect(h.modified.length).toBe(1);
    expect(h.modified[0]!.before.length).toBe(1);
    expect(h.modified[0]!.after.length).toBe(1);
    expect(h.modified[0]!.before[0]).not.toBe(h.modified[0]!.after[0]);
  });

  it("says so when it updated something", async () => {
    const h = harness("date");
    await updateFieldCommand.run(h.ctx);
    expect(h.echoes.length).toBe(1);
  });

  /**
   * ⚠⚠ **Nothing to do is SAID, not passed over in silence.** A command that
   * changes the drawing sometimes and says nothing the rest of the time teaches
   * a drafter to press it twice to find out which happened.
   */
  it("says so when there was nothing to update, and modifies nothing", async () => {
    const h = harness();
    await updateFieldCommand.run(h.ctx);
    expect(h.echoes.length).toBe(1);
    expect(h.modified.length).toBe(0);
  });

  /** ⚠ The two outcomes must not share a sentence. */
  it("says something DIFFERENT in the two cases", async () => {
    const done = harness("date");
    await updateFieldCommand.run(done.ctx);
    const none = harness();
    await updateFieldCommand.run(none.ctx);
    expect(done.echoes[0]).not.toBe(none.echoes[0]);
  });

  /**
   * ⚠ A drawing whose fields are ALREADY current must report "nothing to do"
   * rather than rewriting identical text and claiming an update — otherwise the
   * message means nothing, since it would fire every time.
   */
  it("reports nothing to do when the fields are already current", async () => {
    const h = harness("filename");
    await updateFieldCommand.run(h.ctx);
    const first = h.echoes[0];
    await updateFieldCommand.run(h.ctx);
    expect(h.echoes[1]).not.toBe(first);
    expect(h.modified.length).toBe(1);
  });
});
