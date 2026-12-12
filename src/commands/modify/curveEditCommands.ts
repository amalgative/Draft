import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import type { Entity } from "../../engine/scene/entity";
import {
  alongAt,
  breakCurve,
  isEditableCurve,
  joinChains,
  lengthenCurve,
  type JoinedChain,
} from "../../engine/geometry/curveEdit";
import { curveLength } from "../../engine/geometry/along";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";

/**
 * §6.13's BREAK, JOIN and LENGTHEN — three more of §15's refusals, specified
 * before being built.
 *
 * They belong beside §6.8's TRIM and EXTEND: all five change how much of a curve
 * there is. What separates these is that nothing else in the drawing decides
 * where — the drafter says, which is why the geometry lives in `curveEdit.ts`
 * rather than in `trim.ts`.
 */

/** Pick one curve, or say why what was picked will not do. */
async function pickCurve(
  ctx: CommandContext,
  prompt: string,
): Promise<Entity | null> {
  const at = await ctx.getPoint({ prompt });
  if (at.kind !== "point") return null;
  const hit = ctx.drawing.pick(at.point, 0.5);
  if (!hit) {
    ctx.echo(t("echo.nothingThere"), "error");
    return null;
  }
  if (!isEditableCurve(hit)) {
    // ⚠ The type was the grammatical SUBJECT — "A {type} has no length" — and
    // is a PARENTHETICAL now, per the 2026-08-21 ruling.
    ctx.echo(t("curve.refuse.noLengthAlong", { type: entityTypeName(hit.type) }), "error");
    return null;
  }
  return hit;
}

export const breakCommand: CommandDef = {
  id: "modify.break",
  title: "Break",
  aliases: ["break", "br"],

  async run(ctx) {
    const target = await pickCurve(ctx, t("break.prompt.select"));
    if (!target) return;

    const first = await ctx.getPoint({ prompt: t("break.prompt.first") });
    if (first.kind !== "point") return;
    const second = await ctx.getPoint({
      // §6.13: a single point breaks WITHOUT a gap. It is the same command with
      // the second point equal to the first, so Enter says "same place" rather
      // than being a second command.
      prompt: t("break.prompt.second"),
      keywords: ["First"],
      basePoint: first.point,
    });
    if (second.kind === "cancelled" && !isEnterAtPrompt(second)) return;

    const a = alongAt(target, first.point);
    const b =
      second.kind === "point" ? alongAt(target, second.point) : a;
    if (a === null || b === null) {
      ctx.echo(t("break.refuse.notOnObject"), "error");
      return;
    }

    const result = breakCurve(target, a, b, () => ctx.nextId());
    if (result.kind === "none") {
      ctx.echo(result.reason, "error");
      return;
    }
    // The original is REPLACED by its pieces, in one undoable step: a break is
    // one act however many entities come out of it.
    ctx.modify([target], result.pieces, "Break");
    // ⚠ Branch on the KEY, not on the call — the same shape `filletCommands`
    // settled on: the one-piece case names a LENGTH the other has no room for.
    ctx.echo(
      result.pieces.length === 1
        ? t("break.echo.onePiece", { length: fmtLen(curveLength(result.pieces[0]) ?? 0) })
        : tPlural("break.echo.pieces", result.pieces.length),
    );
  },
};

/**
 * Did the drafter press Enter rather than Escape?
 *
 * ⚠ A `getPoint` with no default CANCELS on Enter, which this project has been
 * bitten by before — a prompt that offers "Enter to …" and then cancels is the
 * defect. The `First` keyword is what makes the offer real: Enter cancels, and
 * the prompt says so by naming a keyword instead.
 */
const isEnterAtPrompt = (r: { kind: string }): boolean => r.kind === "keyword";

/**
 * What JOIN says it made — one sentence however many connected sets there were.
 *
 * ⚠ A `…Message(` helper so `echoInventory` reads the call as keyed: it chooses
 * between two keys, and a ternary inline would read to that detector as English.
 */
function joinedMessage(chains: readonly JoinedChain[]): string {
  if (chains.length === 1) {
    const [only] = chains;
    return tPlural("join.echo.joined", only.consumed.length, {
      type: entityTypeName(only.entity.type),
      length: fmtLen(curveLength(only.entity) ?? 0),
    });
  }
  return tPlural("join.echo.joinedMany", chains.length, {
    objects: chains.reduce((n, c) => n + c.consumed.length, 0),
  });
}

export const joinCommand: CommandDef = {
  id: "modify.join",
  title: "Join",
  aliases: ["join", "j"],

  /**
   * ⚠⚠ **Every connected set in the selection becomes its OWN object** (§6.13,
   * the owner's report of 2026-10-30): four rectangles drawn with LINE and
   * selected together come back as four closed polylines. Until fix/100 the walk
   * started from the first curve selected and stopped where its chain did, so
   * the other three rectangles were left as lines and had to be joined one at a
   * time — with nothing said about them.
   *
   * ONE `modify` for all of them, so one undo puts every line back.
   */
  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("join.prompt.select"), useExisting: true });
    if (sel.kind !== "selection" || !sel.ids.length) return;
    const entities = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is Entity => e !== undefined);

    const result = joinChains(entities, () => ctx.nextId());
    if (result.kind === "none") {
      ctx.echo(result.reason, "error");
      return;
    }
    const taken = new Set(result.chains.flatMap((c) => c.consumed));
    ctx.modify(
      entities.filter((e) => taken.has(e.id)),
      result.chains.map((c) => c.entity),
      "Join",
    );
    ctx.echo(joinedMessage(result.chains));
    // Not errors: the join happened. These say what is still separate, and why
    // when the reason is a fork, so nothing left behind goes unexplained.
    if (result.left.length) ctx.echo(tPlural("join.echo.leftAlone", result.left.length));
    if (result.forks) ctx.echo(tPlural("join.echo.forks", result.forks));
  },
};

export const lengthenCommand: CommandDef = {
  id: "modify.lengthen",
  title: "Lengthen",
  aliases: ["lengthen", "len"],

  async run(ctx) {
    const target = await pickCurve(ctx, t("lengthen.prompt.select"));
    if (!target) return;
    const total = curveLength(target);
    if (total === null || total <= 0) {
      ctx.echo(t("lengthen.refuse.noLength"), "error");
      return;
    }
    ctx.echo(t("lengthen.echo.current", { length: fmtLen(total) }));

    const how = await ctx.getString({
      prompt: t("lengthen.prompt.option"),
      keywords: ["DElta", "Percent", "Total"],
      defaultValue: "Total",
      validate: () => t("lengthen.validate.option"),
    });
    if (how.kind === "cancelled") return;
    const option = how.kind === "keyword" ? how.keyword : how.value;

    let wanted: number | null = null;
    if (option === "DElta") {
      const res = await ctx.getValue({
        prompt: t("lengthen.prompt.delta"),
      });
      if (res.kind !== "value") return;
      wanted = total + res.value;
    } else if (option === "Percent") {
      const res = await ctx.getValue({
        prompt: t("lengthen.prompt.percent"),
        defaultValue: 100,
        validate: (v) => (v > 0 ? null : t("lengthen.validate.percentPositive")),
      });
      if (res.kind !== "value") return;
      wanted = (total * res.value) / 100;
    } else {
      const res = await ctx.getValue({
        prompt: t("lengthen.prompt.total", { length: fmtLen(total) }),
        defaultValue: total,
        validate: (v) => (v > 0 ? null : t("lengthen.validate.positive")),
      });
      if (res.kind !== "value") return;
      wanted = res.value;
    }

    const end = await ctx.getPoint({
      // §6.13: "from the end nearest the pick". Asked rather than assumed —
      // which end grows is the whole difference between two results, and a
      // command that guessed would be right half the time.
      prompt: t("lengthen.prompt.pickEnd"),
    });
    if (end.kind !== "point") return;
    const at = alongAt(target, end.point);
    const fromStart = at !== null && at < total / 2;

    const result = lengthenCurve(target, wanted, fromStart, () => ctx.nextId());
    if (result.kind === "none") {
      ctx.echo(result.reason, "error");
      return;
    }
    ctx.modify([target], [result.entity], "Lengthen");
    ctx.echo(t("lengthen.echo.now", { length: fmtLen(curveLength(result.entity) ?? 0) }));
  },
};
