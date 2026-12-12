import { t, tPlural } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { coplanar, isOnWorldPlane, type Entity } from "../engine/scene/entity";
import { isTiltedUcs, onConstructionPlane, planeToPlan } from "../engine/scene/ucs";
import type { CommandContext } from "./types";
import type { Point } from "../engine/geometry/vec";

/**
 * What §6 and §7 may and may not do while §16.1's entity plane is only half
 * consumed (`plan.md` 4.10(b)).
 *
 * The whole of the problem is one sentence: **a command receives points on the
 * CONSTRUCTION PLANE and an entity stores points in ITS OWN plane**, and those
 * are the same numbers exactly when the two planes agree. Every modify command
 * in §6 does arithmetic between the two — a move is a delta, a trim is a pick
 * coordinate compared against geometry — so each is correct on a shared plane
 * and silently wrong across planes. Silently is the operative word, and it is
 * why these are refusals rather than a note in the documentation: a MOVE that
 * shifts a wall by the wrong amount looks like a MOVE that worked.
 *
 * Two guards, because there are two directions to the problem:
 *
 * - `requireSamePlane` stops a command EDITING geometry on another plane.
 * - `refuseOnTiltedPlane` stops a command CREATING something whose projection
 *   the 2D pane could not draw honestly — annotation, block references and
 *   arrays, all of which `scene/project.ts` can only approximate because a
 *   shear is not a rotation and a scale (see the cases there).
 *
 * Both are no-ops for every drawing that never leaves the plan, which is the
 * contract §16.3's closing line makes and this module has to keep.
 */

/**
 * ⚠⚠ **A `…Message(` helper, and the NAME is doing load-bearing work.**
 *
 * `echoInventory` reads the first token of a `ctx.echo(...)` call and treats
 * anything that is not `t(` / `tPlural(` / `…Message(` as unkeyed — deliberately,
 * so a variable that merely *might* hold a keyed string cannot buy a file off
 * the list. Both refusals here choose between two keys, so written inline as a
 * ternary they read as English to that detector and would have pinned this file
 * to the inventory forever while being fully migrated.
 *
 * ⚠ These exist to satisfy a naming convention as much as to factor code, which
 * is worth saying out loud rather than leaving for someone to infer.
 */
function offPlaneMessage(off: number, total: number): string {
  return off === total
    ? t("plane.refuse.allOnOtherPlane")
    : tPlural("plane.refuse.someOnOtherPlane", off);
}

/** The pick refusal, named or generic — see `refusePickOnTiltedPlane`. */
function pickRefusalMessage(command?: string): string {
  return command === undefined
    ? t("plane.refuse.pickGeneric")
    : t("plane.refuse.pickNamed", { command });
}

/**
 * The entities are all on the plane the drafter is working on — or a reason why
 * the command should stop.
 *
 * Returns the list unchanged in the ordinary case so a caller reads as one line.
 */
export function requireSamePlane(
  ctx: CommandContext,
  entities: readonly Entity[],
): Entity[] | null {
  const u = ctx.drawing.ucs.current;
  const off = entities.filter((e) => !onConstructionPlane(e, u));
  if (!off.length) return [...entities];
  // Named by COUNT rather than by id: an id is a handle a drafter never sees,
  // and the actionable fact is that the selection spans planes.
  //
  // ⚠⚠ TWO WHOLE SENTENCES, not one with a fragment substituted in. The old
  // form built `${off.length} of those are` and pasted it in front of the rest,
  // which is rule 1 from the inside: the subject was assembled in TypeScript, so
  // no language could choose its own. It also shipped *"1 of those are on a
  // different plane"* — the English never agreed either, any time exactly one
  // entity of a larger selection was off-plane.
  ctx.echo(offPlaneMessage(off.length, entities.length), "error");
  return null;
}

/**
 * Refuse to create something on a tilted construction plane, saying which
 * feature it is waiting on.
 *
 * `what` names the thing in the drafter's words ("text", "a hatch"), because the
 * message has to be actionable by someone who has never read §16.1.
 *
 * ⚠⚠ **It takes a KEY, not a noun, and that is rule 1 in `t.ts` being enforced
 * by the compiler rather than by whoever writes the next call site.** For 19
 * call sites this argument was an English noun phrase that landed as the
 * GRAMMATICAL SUBJECT — *"An external reference cannot be placed…"* — which
 * French cannot translate with one sentence, because the participle agrees with
 * the subject's gender. The sentence owns its subject now and the noun is the
 * object of an infinitive, where nothing agrees with it.
 *
 * ⚠ The template type means a caller cannot pass an arbitrary string, nor a key
 * from another namespace: only a `plane.thing.*` noun, which is the set that has
 * been written in the object form this sentence needs.
 */
/**
 * Contexts already told about the tilted plane, so the notice fires ONCE.
 *
 * ⚠⚠ **A `WeakSet` on the CONTEXT, because a context IS a command run.**
 * `session.ts` builds a fresh one per `run`, so "once per context" and "once per
 * command" are the same sentence — no counter to reset, no flag to forget, and a
 * command that loops placing twenty labels says it once. §16.1 asks for exactly
 * that, and §13.2 records why: a notice that fires per object is one a drafter
 * dismisses, which costs them the notices that matter.
 *
 * Weak, so a finished command's context is collectable and this cannot become a
 * leak that grows for the life of the session.
 */
const told = new WeakSet<CommandContext>();

/**
 * Say, once, that what is being placed will draw unforeshortened (§16.1).
 *
 * ⚠⚠ **This REPLACED a refusal on 2026-08-30, by ruling.** Twenty-one
 * commands would not place annotation, a block reference or an array on a tilted
 * construction plane. The refusal was never a missing capability —
 * `scene/project.ts` has always projected every one of these types, and an
 * imported label has always drawn — it was a choice not to CREATE something
 * whose plan view is approximate. The ruling is that a drafter dimensioning a
 * sloping roof should get the dimension.
 *
 * ⚠ **What the approximation IS, and why saying it is the whole job:** the
 * insertion point projects exactly and the glyphs stay upright, so the thing is
 * in the right place at the wrong size. Silent would be the bad answer here —
 * not because the drawing is wrong, but because a drafter reading a plan cannot
 * tell a label that is full size from one that was never foreshortened.
 *
 * ⚠ Returns nothing. It is a notice, and a caller that treated it as a guard
 * would be reading a decision that has already been taken.
 */
export function noteTiltedPlane(
  ctx: CommandContext,
  what: Extract<StringKey, `plane.thing.${string}`>,
): void {
  if (!isTiltedUcs(ctx.drawing.ucs.current)) return;
  if (told.has(ctx)) return;
  told.add(ctx);
  ctx.echo(t("plane.note.unforeshortened", { what: t(what) }));
}

/**
 * Refuse a command that PICKS entities by clicking, while the construction plane
 * is tilted.
 *
 * A separate guard from `requireSamePlane`, and for a reason that is about the
 * plumbing rather than the geometry: a command receives its click as a point on
 * the construction plane (§16.1), and `Drawing.pick` queries the 2D pane's PLAN.
 * Those are the same numbers only on the plan, so on a tilted plane a picking
 * command would query the wrong place — finding nothing, or worse, finding
 * whatever happens to be at the un-projected coordinate. Threading the
 * projection through every picker is the rest of `plan.md` 4.10(b); until then
 * this says so rather than letting TRIM cut a line the drafter did not point at.
 */
/**
 * ⚠ `command` is a CANONICAL command name — `"PRESSPULL"`, `"FILLET Polyline"` —
 * or omitted for the generic phrasing. Two keys rather than one with a hole,
 * because the two readings differ (rule 3).
 *
 * ⚠ A command name IS safe as a subject where a noun was not: it is invariant
 * across languages and the verb after it is finite, so nothing agrees with it in
 * gender. That is why this one keeps a placeholder and `refuseOnTiltedPlane`
 * could not.
 */
export function refusePickOnTiltedPlane(ctx: CommandContext, command?: string): boolean {
  if (!isTiltedUcs(ctx.drawing.ucs.current)) return false;
  ctx.echo(pickRefusalMessage(command), "error");
  return true;
}

/**
 * Find the entity under a point a command received (`plan.md` 4.10(b)).
 *
 * ⚠⚠ **The bug this exists to remove, stated exactly.** `getPoint` returns
 * CONSTRUCTION-PLANE coordinates — `session.ts` calls that boundary out — and
 * `Drawing.pick` queries the PLAN, because the plan is what the 2D pane draws
 * and what the drafter clicked. On the world plane the two are the same numbers,
 * which is why every pick-based command was written as though they always are.
 * On a tilted plane they are not, so the pick looked somewhere the click never
 * was.
 *
 * ⚠ **The old answer was to refuse the whole command while the plane was
 * tilted**, which cost far more than the defect did: TRIM, FILLET, DIVIDE and
 * PRESSPULL were unusable on a tilted plane **even when every operand was on
 * that very plane** — which is the ordinary case, since a drafter tilts the UCS
 * precisely to work there. The conversion is one call and it already existed;
 * `planeToPlan` is the stated inverse of the transform that produced the point.
 *
 * ⚠ Cross-plane picking is a different question and is still refused by
 * `requireSamePlane` at each call site: the click decides WHICH PART of the
 * target goes, and comparing it with an entity's own coordinates needs it
 * expressed in that entity's frame. This function does not pretend otherwise.
 */
export function pickAtPlanePoint(
  ctx: CommandContext,
  p: Point,
  tolerance: number,
): Entity | null {
  const u = ctx.drawing.ucs.current;
  if (!isTiltedUcs(u)) return ctx.drawing.pick(p, tolerance);
  return ctx.drawing.pick(planeToPlan(u, ctx.drawing.currentElevation, p), tolerance);
}

/**
 * Refuse a transform whose RESULT puts a layout viewport off its sheet — and
 * say why. True when it refused; the caller then changes nothing at all.
 *
 * A viewport is a window on the flat sheet (§9): its rectangle is in paper
 * coordinates and the sheet has one plane, so a `normal` on one is a field
 * nothing that draws or plots a sheet can honour. ROTATE and MIRROR about a
 * tilted UCS, ALIGN tipping a selection up and 3DROTATE about the gizmo's X or
 * Y all wrote one until fix/066-move-count-viewports; only ROTATE3D refused.
 *
 * ⚠⚠ **Asked of the RESULT, not of the command or its axis.** Whether a turn
 * leaves the sheet depends on the turn AND on what was selected — a turn about
 * the sheet's own normal moves a viewport as ROTATE always did — and the result
 * is the one place every command's answer arrives in the same form. One check,
 * so no command can ask a different question.
 *
 * ⚠ Refused WHOLE, never by skipping the viewports: a selection half-turned is
 * worse than one not turned, and a drafter who wanted the rest turned can leave
 * the viewports out, which the sentence says.
 */
export function refuseViewportOffSheet(ctx: CommandContext, after: readonly Entity[]): boolean {
  if (!after.some((e) => e.type === "viewport" && !isOnWorldPlane(e))) return false;
  ctx.echo(t("viewport.refuse.offSheet"), "error");
  return true;
}

/**
 * A layout viewport a command MOVED, put back at its sheet's height: the part of
 * the move along the sheet is kept and the part off it dropped. Everything else
 * is returned as it came.
 *
 * The other half of `refuseViewportOffSheet`, and the reason it is a different
 * answer: a TURN off the sheet foreshortens the window, which nothing can undo,
 * so it is refused; a move's part along the sheet's normal changes nothing on
 * the sheet at all — a sheet is only ever seen and plotted from above — so
 * dropping it gives exactly the sheet the drafter would see had it been kept.
 * Refusing would have refused a MOVE on a tilted UCS whose result on the sheet
 * is perfectly well defined.
 *
 * ⚠⚠ **Applied ONCE, where every command's result arrives** — `ctx.commit` and
 * `ctx.modify` in `session.ts` — rather than in each transform. Until
 * fix/066-viewport-stays-on-sheet MOVE and COPY on a tilted UCS, 3DMOVE and
 * ALIGN upward, PASTE under ELEV or on a tilted UCS, and SCALE about a base
 * point off the sheet each wrote an `elevation` onto a viewport, through four
 * different pieces of arithmetic (`translateEntityInWorld`, `scaleEntityInWorld`,
 * ALIGN's planar lift and PASTE's insertion point). A fix in each would have
 * been a fix to the four that were measured.
 *
 * ⚠ Only the ELEVATION. A viewport carrying a `normal` was TURNED, and dropping
 * that would leave its rectangle in the turned frame's numbers — so that stays
 * `refuseViewportOffSheet`'s to refuse, before anything is committed.
 */
export function keepViewportsOnSheet(entities: readonly Entity[]): readonly Entity[] {
  if (!entities.some(liftedViewport)) return entities;
  return entities.map((e) => {
    if (!liftedViewport(e)) return e;
    const { elevation: _dropped, ...onSheet } = e;
    return onSheet as Entity;
  });
}

/** A viewport with any `elevation` field — zero included, which is still not ABSENT. */
const liftedViewport = (e: Entity): boolean => e.type === "viewport" && e.elevation !== undefined;

/** Are these two entities on one plane? Re-exported so callers need one import. */
export { coplanar };
