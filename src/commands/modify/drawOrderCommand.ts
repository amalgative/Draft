import { t, tPlural } from "../../i18n/t";
import { place, renumbered, type Placement } from "../../engine/scene/drawOrder";
import type { CommandContext, CommandDef } from "../types";
import type { Entity } from "../../engine/scene/entity";
import { entityTypeName } from "../../i18n/entityTypeName";

/**
 * DRAWORDER — which of two overlapping objects is on top (spec.md §6.11).
 *
 * The conventional four options and their wording: **Above objects / Under objects /
 * Front / Back**, with Back as the default because that is the one a drafter
 * reaches for most (a hatch that has landed over its own linework).
 *
 * ⚠⚠ **This command is only half of the feature and the smaller half.** The
 * order it writes is read by `drawOrder.ts`, which the screen, the plot, the
 * picker and `serialize` all now go through — see `drawOrderAgrees.test.ts`.
 * Until 2026-08-13 those four disagreed with each other and there was nothing
 * for a command like this to mean.
 *
 * ⚠ **The whole selection takes ONE value.** They keep their relative order
 * through the arrival tie-break, which is what other CAD programs do and what a drafter
 * means: "bring these to the front" moves a group without flattening it into
 * the order it happened to be picked in.
 *
 * ⚠ **One undo step**, through `ctx.modify`, so Ctrl+Z puts the stack back as it
 * was rather than unwinding it one object at a time.
 */
export const drawOrderCommand: CommandDef = {
  id: "modify.draworder",
  title: "Draw Order",
  aliases: ["draworder", "dr"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;

    const moving = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    if (!moving.length) return;

    const res = await ctx.getString({
      prompt: tPlural("draworder.prompt.option", moving.length),
      keywords: ["Above", "Under", "Front", "Back"],
      // The conventional default, and the commonest fix: something opaque has landed on
      // top of what it should be behind.
      defaultValue: "Back",
    });
    if (res.kind !== "keyword") return;
    const how = res.keyword.toLowerCase() as Placement;

    /**
     * ⚠⚠ **The moving entities are EXCLUDED from what the new value is measured
     * against.** Including them lets "bring to front" read its own value back
     * and add one, so the command would rewrite the drawing every time it ran
     * and report success each time.
     */
    const movingIds = new Set(moving.map((e) => e.id));
    const others = [...ctx.drawing.all()].filter((e) => !movingIds.has(e.id));

    let reference: Entity | undefined;
    if (how === "above" || how === "under") {
      // ⚠ Asked as a SECOND selection, not typed: "above what" is a question
      // about an object on screen, and a drafter answering it is pointing.
      const ref = await ctx.getSelection({
        prompt: how === "above" ? t("draworder.prompt.refAbove") : t("draworder.prompt.refUnder"),
        // ⚠ Never the existing selection — that is the set being MOVED, and
        // reusing it would silently make every object its own reference.
        useExisting: false,
      });
      if (ref.kind !== "selection" || !ref.ids.length) return;
      reference = ctx.drawing.get(ref.ids[0]);
      if (!reference) return;
      if (movingIds.has(reference.id)) {
        ctx.echo(t("draworder.refuse.referenceIsMoving"), "error");
        return;
      }
    }

    /**
     * ⚠⚠ **A renumber is part of THIS move, not a second one.** `place` refuses
     * `above`/`under` when the reference is tied with anything — which is every
     * drawing nobody has ordered yet, since they all sit at 0 — and when the
     * floats between two entities run out. Both are answered the same way:
     * spread the space out to 0, 1, 2 … and ask again.
     *
     * ⚠ It is ONE `ctx.modify`, so Ctrl+Z undoes the whole thing. Committing the
     * spread separately would make a drafter press U twice to get back to a
     * drawing that only ever looked like it changed once — and the first U would
     * leave the drawing correctly stacked but differently numbered, which is a
     * state nothing else in the program can produce.
     */
    const changes = new Map<string, number>();
    let result = place(how, others, reference);

    if (result.renumber) {
      const all = ctx.drawing.ordered();
      for (const s of renumbered(all)) changes.set(s.id, s.order);
      const spread = all.map(
        (e) => ({ ...e, order: changes.get(e.id) ?? e.order }) as Entity,
      );
      // ⚠ Measured again against the SPREAD drawing. Asking the old `others`
      // would compute a midpoint between numbers that no longer exist.
      result = place(
        how,
        spread.filter((e) => !movingIds.has(e.id)),
        reference ? spread.find((e) => e.id === reference!.id) : undefined,
      );
      // ⚠ A second refusal is a bug, not a drafter error: after a renumber every
      // order is a distinct integer and there is always a midpoint. Saying so
      // beats moving the object somewhere plausible and wrong.
      if (result.renumber) {
        ctx.echo(t("draworder.refuse.noRoom"), "error");
        return;
      }
    }

    for (const e of moving) changes.set(e.id, result.order);

    const touched = [...changes.keys()]
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);
    ctx.modify(
      touched,
      touched.map((e) => ({ ...e, order: changes.get(e.id) ?? e.order }) as Entity),
      `Draw order: ${how}`,
    );

    ctx.echo(drawOrderMessage(how, moving.length, reference));
  },
};

/**
 * What DRAWORDER says it did.
 *
 * ⚠ Named `…Message` deliberately: `echoInventory.test.ts` reads the first
 * token of a `ctx.echo(` call and treats a `…Message(` helper as keyed, because
 * such a helper resolves the catalogue itself. That is a naming convention
 * doing load-bearing work — weak, and checkable, which a human override is not.
 * `filletMessage` and `chamferMessage` are the precedent this follows.
 *
 * ⚠⚠ **Four whole sentences, not one with `${how}` in it.** The English built
 * *"sent to the front"* by interpolating the raw token `"front"` — a stored
 * value reaching the screen, which is the RIBBONALIGN `"centre"` defect in
 * miniature. A token is not a word, and no language can translate one.
 *
 * ⚠ The reference's TYPE is a parenthetical, per the 2026-08-21 ruling: it
 * cannot govern agreement in a sentence French has to inflect.
 */
function drawOrderMessage(how: Placement, count: number, reference?: Entity): string {
  // ⚠⚠ The four keys are written OUT, not built as `draworder.echo.${how}`.
  // A templated key has no literal in source, so `i18n.test.ts`'s orphan sweep
  // cannot see it — and buying silence from that guard by adding a prefix to
  // its TEMPLATED list is a hole its own header says to avoid. This is also
  // `filletCommands`' settled rule: branch on the KEY, not on the call.
  if (how === "front") return tPlural("draworder.echo.front", count);
  if (how === "back") return tPlural("draworder.echo.back", count);
  // ⚠ `reference` is guaranteed here — the run loop returns early when the
  // second selection produces none — but the signature keeps it optional so
  // the two front/back callers need not invent one.
  const type = entityTypeName(reference!.type);
  return how === "above"
    ? tPlural("draworder.echo.above", count, { type })
    : tPlural("draworder.echo.under", count, { type });
}

/** Bring to front / send to back, as their own commands — other CAD programs have both. */
export const bringToFrontCommand: CommandDef = {
  id: "modify.bringtofront",
  title: "Bring to Front",
  aliases: ["bringtofront", "bringforward"],
  async run(ctx) {
    await runShortcut(ctx, "front");
  },
};

export const sendToBackCommand: CommandDef = {
  id: "modify.sendtoback",
  title: "Send to Back",
  aliases: ["sendtoback", "sendbackward"],
  async run(ctx) {
    await runShortcut(ctx, "back");
  },
};

/**
 * The two that need no reference and so need no second prompt.
 *
 * ⚠ Shared with DRAWORDER rather than reimplemented: the exclusion rule above is
 * the part that is easy to get subtly wrong, and two copies of it is two chances
 * to include the moving entities in their own measurement.
 */
async function runShortcut(ctx: CommandContext, how: "front" | "back"): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
  if (sel.kind !== "selection" || !sel.ids.length) return;
  const moving = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  if (!moving.length) return;

  const movingIds = new Set(moving.map((e) => e.id));
  const others = [...ctx.drawing.all()].filter((e) => !movingIds.has(e.id));
  const { order } = place(how, others);
  ctx.modify(
    moving,
    moving.map((e) => ({ ...e, order }) as Entity),
    how === "front" ? "Bring to front" : "Send to back",
  );
  ctx.echo(drawOrderMessage(how, moving.length));
}
