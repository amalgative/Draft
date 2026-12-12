import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { t, tPlural } from "../../i18n/t";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { defaultLayers } from "../../engine/scene/layer";
import { selectCommand } from "./selectCommand";
import { moveCommand } from "./transformCommands";

/**
 * SELECT (spec.md §3.6).
 *
 * ⚠⚠ **Driven through the SESSION, not by calling `run` with a stub context**,
 * and that is the whole point of the command rather than a preference about
 * test style. The C.0 audit's finding was that §4.1's noun-verb order could not
 * be driven at all — and the cost was being paid right here, where every
 * selection-first command's tests reach past the command layer to
 * `Drawing.setSelection` to arrange their noun. A test that sets up state a
 * drafter cannot produce is how a command passes and is unreachable.
 *
 * So these submit text at the prompt, exactly as a person, a macro or a bridge
 * would, and read the drawing afterwards.
 *
 * ## ⚠⚠ What the mutation run found, and it is not what I expected
 *
 * Deleting `ctx.drawing.setSelection(sel.ids)` from the command kills **one**
 * test here — the empty case. Every other assertion below still passes,
 * because the SESSION highlights as it collects picks: by the time the request
 * resolves, `drawing.selected` already holds the set. So the non-empty
 * assertions are end-to-end statements about what a drafter gets, and they do
 * **not** pin the command's own line.
 *
 * That is worth saying plainly rather than leaving as a silent gap. The call
 * stays because it is the only thing that makes an empty answer clear anything
 * (§3.6's "an empty answer is an answer"), and because a command whose
 * contract is "the resulting set is the selection" should state it where it can
 * be read. But nobody should look at seven green tests and conclude the line is
 * covered seven ways.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const echoes: string[] = [];
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text: string) => echoes.push(text),
  });
  const add = (n: number) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const e = makeLine(drawing.nextId(), pt(0, i), pt(10, i), drawing.activeLayer);
      drawing.add(e);
      ids.push(e.id);
    }
    return ids;
  };
  return { drawing, session, echoes, add };
}

describe("§3.6 SELECT", () => {
  it("leaves the set it was given SELECTED, from typed text alone", async () => {
    const { drawing, session, add } = harness();
    const ids = add(3);

    const running = session.run(selectCommand);
    await settle();
    expect(session.pendingPrompt!.kind).toBe("selection");
    session.submitText("all");
    await settle();
    session.submitText("");
    await running;

    expect([...drawing.selected].sort()).toEqual([...ids].sort());
  });

  it("⚠⚠ PROMPTS even with a live selection — the one prompt that refuses noun-verb", async () => {
    // `useExisting: false` is the command rather than a detail. With the
    // shortcut every other selection prompt takes, SELECT would resolve
    // instantly against the set already there and do nothing at all — in
    // exactly the case a drafter ran it to change.
    const { drawing, session, add } = harness();
    const ids = add(3);
    drawing.setSelection([ids[0]]);

    const running = session.run(selectCommand);
    await settle();
    expect(session.pendingPrompt, "SELECT took the noun-verb shortcut").not.toBeNull();
    expect(session.pendingPrompt!.kind).toBe("selection");

    session.submitText("all");
    await settle();
    session.submitText("");
    await running;
    // ...and it REPLACED rather than added to the one that was there.
    expect([...drawing.selected].sort()).toEqual([...ids].sort());
  });

  it("an EMPTY answer clears — the only way to clear a selection by typing", async () => {
    const { drawing, session, add } = harness();
    const ids = add(3);
    drawing.setSelection(ids);

    const running = session.run(selectCommand);
    await settle();
    session.submitText("");
    await running;

    expect([...drawing.selected]).toEqual([]);
  });

  it("\u26a0 says CLEARED rather than counting to zero", async () => {
    // Two keys rather than `tPlural` at 0, and the reason is not English: the
    // French rule puts 0 in the `one` category, so the count form would have to
    // be grammatical about a number this command treats as a deliberate act.
    const { drawing, session, echoes, add } = harness();
    drawing.setSelection(add(2));

    const running = session.run(selectCommand);
    await settle();
    session.submitText("");
    await running;

    // Keyed, not spelled: a reworded string must not fail this, and a WRONG key
    // must. `t` resolves whatever the catalogue currently says.
    expect(echoes[echoes.length - 1]).toBe(t("select.echo.cleared"));
    expect(echoes[echoes.length - 1], "the count form leaked into the empty case").not.toBe(
      tPlural("select.echo.selected", 0),
    );
  });

  it("reports the COUNT when there is one", async () => {
    const { session, echoes, add } = harness();
    add(3);

    const running = session.run(selectCommand);
    await settle();
    session.submitText("all");
    await settle();
    session.submitText("");
    await running;

    expect(echoes[echoes.length - 1]).toBe(tPlural("select.echo.selected", 3));
  });

  it("commits NOTHING — no undo step, and no effect to report", async () => {
    const { drawing, session, add } = harness();
    add(2);
    expect(historyFor(drawing).canUndo()).toBe(false);

    const running = session.run(selectCommand);
    await settle();
    session.submitText("all");
    await settle();
    session.submitText("");
    await running;

    expect(historyFor(drawing).canUndo(), "SELECT put a step on the undo stack").toBe(false);
    const effect = session.lastCommandEffect;
    expect([effect.created.length, effect.modified.length, effect.erased.length]).toEqual([0, 0, 0]);

    // ⚠⚠ The POSITIVE control, in the same test rather than trusted.
    // Both assertions above are negatives, and a negative from an instrument
    // that reaches nothing is indistinguishable from a pass: if `historyFor`
    // returned a fresh stack each call, or `lastCommandEffect` were never
    // populated, this test would be green and blind. So drive a command that
    // DOES commit and watch both instruments move.
    const move = session.run(moveCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("0,5");
    await move;
    expect(historyFor(drawing).canUndo(), "the undo stack never moves \u2014 this test is blind").toBe(
      true,
    );
    expect(
      session.lastCommandEffect.modified.length,
      "lastCommandEffect never fills \u2014 the emptiness above proved nothing",
    ).toBe(2);
  });

  it("⚠ Esc adds no rule: with nothing picked the previous set is untouched", async () => {
    const { drawing, session, add } = harness();
    const ids = add(3);
    drawing.setSelection([ids[0]]);

    const running = session.run(selectCommand);
    await settle();
    session.cancel();
    await running;

    expect([...drawing.selected]).toEqual([ids[0]]);
  });

  it("§3.3 still governs — ALL does not reach a locked layer", async () => {
    const { drawing, session } = harness();
    drawing.setLayers([...defaultLayers(), { ...defaultLayers()[0], id: "L", name: "L", locked: true }]);
    const open = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    const shut = makeLine(drawing.nextId(), pt(0, 5), pt(10, 5), "L");
    drawing.add(open);
    drawing.add(shut);

    const running = session.run(selectCommand);
    await settle();
    session.submitText("all");
    await settle();
    session.submitText("");
    await running;

    expect([...drawing.selected]).toEqual([open.id]);
  });

  it("⚠⚠ closes the C.0 finding: a NOUN built by typing, then a verb", async () => {
    // The end-to-end that could not be written before this command existed.
    // Nothing here calls `setSelection`; the selection is built the way a
    // drafter builds one, and MOVE then skips its selection step because there
    // is a noun waiting for it (§4.1).
    const { session, add } = harness();
    const ids = add(2);

    const select = session.run(selectCommand);
    await settle();
    session.submitText("all");
    await settle();
    session.submitText("");
    await select;

    const move = session.run(moveCommand);
    await settle();
    // Straight to the base point — no selection prompt at all.
    expect(session.pendingPrompt!.kind).toBe("point");
    expect(session.pendingPrompt!.prompt).toMatch(/base point/i);
    session.submitText("0,0");
    await settle();
    session.submitText("0,5");
    await move;

    expect(session.lastCommandEffect.modified.sort()).toEqual([...ids].sort());
  });
});
