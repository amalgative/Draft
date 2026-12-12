import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import {
  chamferLines,
  filletLines,
  filletMessage,
  isFilletable,
  type FilletOutcome,
} from "../../engine/geometry/fillet";
import {
  arcOf,
  flatten,
  makeArc,
  makeLine,
  type ArcEntity,
  type Entity,
  type LineEntity,
} from "../../engine/scene/entity";
import { filletPolylineVertices } from "../../engine/geometry/filletPolyline";
import {
  chamferBetween,
  chamferReach,
  chamferCorner,
  type ChamferCurve,
  type ChamferFailure,
} from "../../engine/geometry/chamferCurve";
import { dist, dot, samePointAt, sub, type Point } from "../../engine/geometry/vec";
import {
  arcTrimmedTo,
  filletBetween,
  filletCurveOf,
  filletSweepsCCW,
} from "../../engine/geometry/filletCurve";
import { joinCurves } from "../../engine/geometry/curveEdit";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";
import { pickAtPlanePoint, requireSamePlane } from "../planeGuard";

/**
 * FILLET and CHAMFER (spec.md §6.9).
 *
 * Both keep their parameter between invocations, as other CAD programs do — you set the
 * radius once and then round a dozen corners. The parameter is module state
 * rather than per-run so it survives the command ending.
 */
let filletRadius = 0;
let chamferDist1 = 0;
let chamferDist2 = 0;

/**
 * CHAMFER's two distances, read and set by CHAMFER on a SOLID too
 * (`draw3d/chamferCommand.ts`) — the classic pair of chamfer distance settings
 * serves both, so a drafter who set 2 and 3 for a corner is offered 2 and 3 for
 * an edge. The solid flow reads `d1` as the BASE surface distance and `d2` as the
 * other, which is the same first-and-second order.
 */
export const chamferDistances = (): { d1: number; d2: number } => ({ d1: chamferDist1, d2: chamferDist2 });
export function setChamferDistances(d1: number, d2: number): void {
  chamferDist1 = d1;
  chamferDist2 = d2;
}

/**
 * What happens to the originals — §6.9's trim mode, with its [OPEN] closed.
 *
 * ⚠ **THREE VALUES RATHER THAN TWO FLAGS**, and that is the whole design of
 * §6.9's "optionally merge the two lines and the new arc into one polyline". A
 * separate Join toggle beside Trim would make **No trim + Join** an expressible
 * state, and there is nothing it could mean: with the originals left untouched
 * they do not reach the new arc, so there is no chain to merge. Joining is what
 * you do to trimmed pieces, so it is the far end of the same axis. §2.3's
 * `ISOPLANE` is one command for exactly this reason.
 *
 * Global to both commands, as trim mode always was.
 */
type CornerMode = "none" | "trim" | "join";
let cornerMode: CornerMode = "trim";

/** The next mode the Trim keyword offers. Three states, so it cycles. */
const NEXT_MODE: Record<CornerMode, CornerMode> = { none: "trim", trim: "join", join: "none" };
// ⚠ FUNCTIONS, not a table: a module-level record of `t(...)` results would
// freeze at import. `cornerMode` itself stays "none"/"trim"/"join" — the stored
// token is the identity, these are only what it is CALLED.
const modeName = (m: CornerMode): string =>
  t(({ none: "corner.mode.none", trim: "corner.mode.trim", join: "corner.mode.join" } as const)[m]);
/**
 * ⚠ Join's name does not say that it also TRIMS, and a drafter choosing it has
 * just been told the mode is called something other than "Trim" — so the one
 * clause that would otherwise have to be discovered is spelled out where the
 * choice is made. The other two need nothing: they say what they do.
 */
const modeHint = (m: CornerMode): string => (m === "join" ? t("corner.hint.join") : "");
/** Join implies trim: you cannot join to pieces that were never cut to meet. */
const trims = () => cornerMode !== "none";

/** Pick one straight segment, reporting the click point that decides the side. */
async function pickLine(
  ctx: CommandContext,
  prompt: string,
  keywords?: readonly string[],
): Promise<
  | { kind: "line"; entity: LineEntity | ArcEntity; at: { x: number; y: number } }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" }
> {
  const tol = pickTolerance(ctx);
  const res = await ctx.getPoint({
    prompt,
    keywords,
    onPreview: (p, ghost) => {
      const hit = pickAtPlanePoint(ctx, p, tol);
      if (hit) for (const span of flatten(hit, 0.01)) ghost.polyline(span);
      ghost.marker(p);
    },
  });
  if (res.kind === "keyword") return { kind: "keyword", keyword: res.keyword };
  if (res.kind !== "point") return { kind: "cancelled" };

  const hit = pickAtPlanePoint(ctx, res.point, tol);
  if (!hit) {
    ctx.echo(t("echo.nothingThere"));
    return { kind: "cancelled" };
  }
  if (!ctx.drawing.selectable(hit)) {
    ctx.echo(t("echo.lockedLayer"));
    return { kind: "cancelled" };
  }
  // A fillet is constructed between two curves in ONE plane — the loci that give
  // its centre are in-plane offsets — so both picks have to be on the plane the
  // command is working in (§16.1).
  if (!requireSamePlane(ctx, [hit])) return { kind: "cancelled" };
  // Arcs are filletable now (§1.7's gap). A CIRCLE is not, and deliberately:
  // trimming one to a tangent point turns it into an arc, which is a change of
  // entity type that TRIM does not make either. Rounding against a circle wants
  // the circle broken first, and saying so beats doing it invisibly.
  if (hit.type === "circle") {
    ctx.echo(t("fillet.echo.circleFirst"), "error");
    return { kind: "cancelled" };
  }
  if (!isFilletable(hit) && hit.type !== "arc") {
    ctx.echo(filletMessage("not-lines"), "error");
    return { kind: "cancelled" };
  }
  return { kind: "line", entity: hit, at: res.point };
}

function pickTolerance(ctx: CommandContext): number {
  const b = ctx.drawing.extents();
  if (!b) return 0.1;
  return Math.max(Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.005, 1e-6);
}

/**
 * §6.9's **Join** mode: the trimmed originals and the new connector as ONE
 * polyline.
 *
 * ⚠ **This runs §6.13's JOIN rather than building a polyline**, and that is the
 * point rather than a convenience. The pieces of a finished corner are exactly
 * what JOIN is specified to take — open curves that meet end to end — so the
 * rules for what comes back are already decided and already tested: a chain that
 * turns becomes a polyline, an arc becomes a bulged span, and two collinear
 * straights become one line. A second implementation here would be a second
 * answer to a question §6.13 has already answered, and the two would drift.
 *
 * ⚠ **It could not have been done before 2026-07-31**, which is worth recording
 * because the [OPEN] reads as though it always could: JOIN reduced every curve
 * to its endpoints, so merging a fillet would have replaced the arc it had just
 * built with that arc's chord — the feature deleting its own output.
 *
 * The pieces always meet by construction, since the originals are trimmed to the
 * very tangent points the connector runs between. Anything JOIN declines to
 * link is handed back UNMERGED rather than dropped: a corner that cannot be
 * merged is still a corner, and losing a piece to tidiness would be far worse
 * than returning three entities.
 */
function joinCorner(ctx: CommandContext, pieces: readonly Entity[], first: Entity): Entity[] {
  if (cornerMode !== "join" || pieces.length < 2) return [...pieces];
  const out = joinCurves(pieces, () => ctx.nextId());
  if (out.kind !== "joined") return [...pieces];
  const merged: Entity = {
    ...out.entity,
    // §6.9's existing rule, applied to the merged curve for the same reason it
    // applies to the connector: the first entity picked is the one whose
    // appearance the drafter is extending round the corner.
    color: first.color,
    linetype: first.linetype,
    lineweight: first.lineweight,
  };
  // ⚠ **UNREACHABLE FROM THESE TWO COMMANDS TODAY, AND IT STAYS.** Two mutations
  // survive on this line and on `echoJoin`'s matching branch, and the reason is
  // not a missing fixture: every corner these commands build has its connector
  // running between the very tangent points the originals were trimmed to, so
  // the pieces always all meet and JOIN always consumes all of them. The
  // parallel-line semicircle and the zero-radius clean corner were both checked
  // and both merge whole.
  //
  // It is kept because of what it guards against rather than what it does now: a
  // future construction that left a piece unlinked would otherwise DELETE it,
  // and a corner silently losing an arm is far worse than one that comes back as
  // three objects with a line saying so. The alternative — assume, and be wrong
  // later — is how the No Trim defect below went unnoticed for as long as it did.
  const left = pieces.filter((p) => !out.consumed.includes(p.id));
  return [merged, ...left];
}

/**
 * What a corner's new arc or line takes from the FIRST object picked (§6.9, as
 * the conventional FILLET and CHAMFER): its layer and appearance, and — because it is
 * built in that object's own coordinates — its plane, elevation and thickness.
 *
 * ⚠⚠ **It took the layer and three appearance fields only until
 * fix/066-small-five**, so with an arc in the corner the connector dropped the
 * source's elevation and plane: a corner at Z 3 was rounded by an arc at Z 0.
 * The two-line path never had the defect, because `filletLines` spreads the
 * whole first line into its connector.
 */
const INHERITED = [
  "layerId",
  "color",
  "linetype",
  "lineweight",
  "transparency",
  "plotStyle",
  "material",
  "elevation",
  "thickness",
  "normal",
] as const;

function fromFirst<E extends Entity>(first: Entity, made: E): E {
  const out: Record<string, unknown> = { ...made };
  for (const k of INHERITED) {
    // Absent stays ABSENT rather than written as `undefined`: every one of these
    // is stored sparsely, and a drawing that never set one carries no field.
    if (first[k] === undefined) delete out[k];
    else out[k] = first[k];
  }
  return out as E;
}

/**
 * Commit a finished corner, whichever mode built it.
 *
 * ⚠ **`modify` with an empty `before` does NOTHING and reports success** —
 * `session.ts` short-circuits it — so every one of these commit sites was
 * silently discarding its result in No Trim mode. §6.9 says No Trim "leaves
 * them untouched and only adds the new arc or line", and the arc was never
 * added: FILLET and CHAMFER announced nothing, changed nothing, and left the
 * drafter to conclude the picks had missed. Found on 2026-07-31 by a test
 * written for the Join mode, which had to state what the OTHER two modes do.
 *
 * A pure ADD is `commit`, and the two cases are told apart by whether anything
 * is being replaced — not by reading the mode again, so a fourth mode could not
 * get this wrong a fourth time.
 */
function commitCorner(
  ctx: CommandContext,
  before: readonly Entity[],
  after: readonly Entity[],
  label: string,
): void {
  if (before.length) {
    ctx.modify(before, after, label);
    return;
  }
  // ⚠⚠ As a COPY: nothing of the current state is stamped. The connector has
  // already taken everything from the first object picked (`fromFirst`), and
  // the door for NEW geometry stamped the current colour, linetype and
  // lineweight over a ByLayer source's and ELEV and THICKNESS over one that had
  // none — measured in No trim mode, where this is the only door
  // (fix/066-small-five).
  ctx.commit(after, label, "copy");
}

/**
 * Say what came back, when it is not what the drafter asked for.
 *
 * ⚠ **A message that contradicts the setting a drafter just chose is worse than
 * no message**, so Join reports only the two cases that are not the plain
 * expected one: it merged and here is the single object, or it could not and
 * here is why there are still several.
 */
function echoJoin(ctx: CommandContext, result: readonly Entity[]): void {
  if (cornerMode !== "join") return;
  if (result.length === 1) {
    ctx.echo(t("fillet.echo.joined", { type: entityTypeName(result[0].type) }));
    return;
  }
  // Not an error — the corner was built, and only the merge did not happen. The
  // count is the useful half: it says what is selectable now.
  //
  // ⚠ The companion to `joinCorner`'s unreachable branch, and unreachable for
  // the same reason. See the note there for why both stay.
  ctx.echo(tPlural("fillet.echo.notAllMeet", result.length));
}

/**
 * Commit a fillet/chamfer as ONE undoable step.
 *
 * Both lines change and a third entity may appear, so this goes through a single
 * set-replacement — rounding a corner must not be undoable in pieces.
 */
function applyFillet(
  ctx: CommandContext,
  l1: LineEntity,
  l2: LineEntity,
  outcome: FilletOutcome,
  label: string,
): boolean {
  if (!outcome.ok) {
    ctx.echo(filletMessage(outcome.reason), "error");
    return false;
  }
  const { lines, connector } = outcome.result;
  // No Trim mode leaves the originals alone and adds only the connector
  // (spec.md §6.9).
  const before: Entity[] = trims() ? [l1, l2] : [];
  const after: Entity[] = trims() ? [...lines] : [];
  if (connector) after.push(connector);
  if (!after.length) {
    ctx.echo(t("echo.nothingToDo"));
    return false;
  }
  const result = joinCorner(ctx, after, l1);
  commitCorner(ctx, before, result, label);
  echoJoin(ctx, result);
  return true;
}

/**
 * §6.9's **Polyline** option: "applies to every vertex of a selected polyline at
 * once."
 *
 * No pick decides anything here, and that is what makes it simpler rather than
 * harder than the two-object case: with every corner being rounded, the only
 * answer that keeps the polyline continuous is the arc inside each turn. The
 * result stays ONE object, which is the whole reason a drafter reaches for this
 * instead of filleting a dozen corners by hand.
 */
async function filletWholePolyline(ctx: CommandContext): Promise<void> {
  const tol = pickTolerance(ctx);
  const res = await ctx.getPoint({
    prompt: t("fillet.prompt.polyline"),
    onPreview: (p, ghost) => {
      const hit = pickAtPlanePoint(ctx, p, tol);
      if (hit) for (const span of flatten(hit, 0.01)) ghost.polyline(span);
      ghost.marker(p);
    },
  });
  if (res.kind !== "point") return;
  const hit = pickAtPlanePoint(ctx, res.point, tol);
  if (!hit) {
    ctx.echo(t("echo.nothingThere"));
    return;
  }
  if (hit.type !== "polyline") {
    ctx.echo(t("fillet.echo.needPolyline", { type: entityTypeName(hit.type) }), "error");
    return;
  }
  if (!requireSamePlane(ctx, [hit])) return;
  if (!ctx.drawing.selectable(hit)) {
    ctx.echo(t("echo.lockedLayer"));
    return;
  }
  if (filletRadius <= 0) {
    // Zero radius is the clean-corner tool for two objects; on a polyline every
    // corner is already exactly a corner, so there is nothing for it to do.
    ctx.echo(t("fillet.echo.radiusFirst"), "error");
    return;
  }

  const got = filletPolylineVertices(hit.vertices, hit.closed, filletRadius);
  if (!got.rounded) {
    ctx.echo(t("fillet.echo.noRoom", { radius: fmtLen(filletRadius) }), "error");
    return;
  }
  ctx.modify([hit], [{ ...hit, vertices: got.vertices }], "Fillet polyline");
  // ⚠ Branch on the KEY, not on the call. `ctx.echo(cond ? t(a) : t(b))` reads the
  // same and is invisible to the echo ratchet, which looks at what the call OPENS
  // with — the same ternary blindness that hid QSELECT's prompt from its own gate.
  // Choosing the key keeps every echo mechanically visible.
  ctx.echo(
    tPlural(got.skipped ? "fillet.echo.roundedSkipped" : "fillet.echo.rounded", got.rounded, {
      skipped: got.skipped,
    }),
  );
}

/**
 * Fillet where at least one side is an ARC (spec.md §6.9, §1.7's gap).
 *
 * The solver finds the tangent circle; the work here is turning that into
 * geometry — trimming each original back to its tangent point and building the
 * arc between them. Trimming a LINE is moving whichever endpoint the pick is
 * further from; trimming an ARC is moving whichever end-angle the pick is not
 * between, which `arcTrimmedTo` decides on the same rule.
 */
function filletWithArc(
  ctx: CommandContext,
  e1: LineEntity | ArcEntity,
  p1: { x: number; y: number },
  e2: LineEntity | ArcEntity,
  p2: { x: number; y: number },
): void {
  if (filletRadius <= 0) {
    // §6.9's clean-corner tool needs an intersection to trim to, and finding one
    // between arbitrary curves is TRIM's job rather than this one's.
    ctx.echo(t("fillet.echo.arcNeedsRadius"), "error");
    return;
  }
  const sol = filletBetween(filletCurveOf(e1), filletCurveOf(e2), p1, p2, filletRadius);
  if (!sol) {
    ctx.echo(t("fillet.echo.noTangent", { radius: fmtLen(filletRadius) }), "error");
    return;
  }

  // The corner the picks are pointing at, when the two actually cross. A fillet
  // may bridge a gap, in which case there is none and the trim rule falls back.
  const corner = chamferCorner(asChamferCurve(e1), asChamferCurve(e2), p1, p2);
  const trimmed: Entity[] = [];
  for (const [e, tan, p, other] of [
    [e1, sol.t1, p1, sol.t2],
    [e2, sol.t2, p2, sol.t1],
  ] as const) {
    if (e.type === "line") {
      trimmed.push(trimLineKeeping(e, corner, tan, p, other));
      continue;
    }
    const cut = arcTrimmedTo(
      { centre: e.center, radius: e.radius, startAngle: e.startAngle, endAngle: e.endAngle },
      tan,
      p,
    );
    if (!cut) {
      ctx.echo(t("fillet.echo.beyondArc"), "error");
      return;
    }
    trimmed.push({ ...e, startAngle: cut.startAngle, endAngle: cut.endAngle });
  }

  // Wound so the arc runs the short way round, which is what a fillet is.
  const ccw = filletSweepsCCW(sol.centre, sol.t1, sol.t2);
  const a1 = Math.atan2(sol.t1.y - sol.centre.y, sol.t1.x - sol.centre.x);
  const a2 = Math.atan2(sol.t2.y - sol.centre.y, sol.t2.x - sol.centre.x);
  const connector = makeArc(
    ctx.nextId(),
    {
      center: { ...sol.centre },
      radius: filletRadius,
      startAngle: ccw ? a1 : a2,
      endAngle: ccw ? a2 : a1,
    },
    e1.layerId,
  );
  // The new arc inherits the FIRST entity picked (§6.9).
  const arc = fromFirst(e1, connector);

  const before: Entity[] = trims() ? [e1, e2] : [];
  const after: Entity[] = trims() ? [...trimmed, arc] : [arc];
  const result = joinCorner(ctx, after, e1);
  commitCorner(ctx, before, result, "Fillet");
  echoJoin(ctx, result);
  void arcOf;
}

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/**
 * Trim a line back to `cut`, keeping the side of the CORNER the pick is on.
 *
 * **The corner is the reference, not the cut and not the nearer end** — and the
 * difference is a real bug rather than a nicety. The rule here was "keep the end
 * the pick is nearer", which throws away 27 units of a 30-unit line whenever the
 * pick lands nearer the corner than the far end, and is a coin flip when the
 * pick is exactly halfway. Driving a chamfer picked at its line's midpoint is
 * how it surfaced; FILLET against an arc had shipped with it.
 *
 * The corner is what separates the two sides, so it is what the pick has to be
 * measured against — which is exactly what `fillet.ts`'s `trimToward` does for
 * two straight lines, and what this brings to the curved paths. Measuring
 * against the CUT instead is wrong in its own way: a pick between the corner and
 * the step-back point sits on the piece being removed, and would then keep the
 * stub.
 *
 * `corner` may be null when the two curves do not meet at all — FILLET can
 * bridge a gap. There the kept end is the one FARTHER from where the other
 * entity was cut, i.e. away from the gap being closed, which is unambiguous
 * precisely because there is no crossing to be on two sides of.
 */
function trimLineKeeping(
  e: LineEntity,
  corner: Point | null,
  cut: Point,
  pick: Point,
  otherCut: Point,
): LineEntity {
  const reference = corner ?? null;
  if (!reference) {
    const aKeeps = dist2(e.a, otherCut) > dist2(e.b, otherCut);
    return aKeeps ? { ...e, b: { ...cut } } : { ...e, a: { ...cut } };
  }
  const away = sub(pick, reference);
  const len = Math.hypot(away.x, away.y);
  // A pick sitting exactly on the corner names no side; the end farther from
  // the other entity's cut is the same answer the gap case gives.
  if (len < 1e-9) {
    const aKeeps = dist2(e.a, otherCut) > dist2(e.b, otherCut);
    return aKeeps ? { ...e, b: { ...cut } } : { ...e, a: { ...cut } };
  }
  const dir = { x: away.x / len, y: away.y / len };
  const aKeeps = dot(sub(e.a, reference), dir) > 0;
  return aKeeps ? { ...e, b: { ...cut } } : { ...e, a: { ...cut } };
}

/** The same entity as a curve the chamfer construction understands. */
const asChamferCurve = (e: LineEntity | ArcEntity): ChamferCurve =>
  e.type === "line"
    ? { kind: "line", a: e.a, b: e.b }
    : {
        kind: "arc",
        centre: e.center,
        radius: e.radius,
        startAngle: e.startAngle,
        endAngle: e.endAngle,
      };

const chamferMessage = (r: ChamferFailure): string =>
  t(
    (
      {
        "no-corner": "chamfer.fail.noCorner",
        "too-large": "chamfer.fail.tooLarge",
        degenerate: "chamfer.fail.degenerate",
        "off-arc": "chamfer.fail.offArc",
      } as const
    )[r],
  );

/**
 * CHAMFER where at least one side is an ARC (spec.md §6.9, §1.7's last gap).
 *
 * Shaped like `filletWithArc` above and for the same reason: the picks decide
 * everything, and the geometry lives in a module that can be checked without a
 * prompt in the way.
 */
function chamferCurved(
  ctx: CommandContext,
  e1: LineEntity | ArcEntity,
  p1: { x: number; y: number },
  e2: LineEntity | ArcEntity,
  p2: { x: number; y: number },
): void {
  const sol = chamferBetween(
    asChamferCurve(e1),
    asChamferCurve(e2),
    p1,
    p2,
    chamferDist1,
    chamferDist2,
  );
  if (!sol.ok) {
    ctx.echo(chamferMessage(sol.reason), "error");
    return;
  }

  const trimmed: Entity[] = [];
  for (const [e, tan, p, other] of [
    [e1, sol.result.t1, p1, sol.result.t2],
    [e2, sol.result.t2, p2, sol.result.t1],
  ] as const) {
    if (e.type === "line") {
      trimmed.push(trimLineKeeping(e, sol.result.at, tan, p, other));
      continue;
    }
    const cut = arcTrimmedTo(
      { centre: e.center, radius: e.radius, startAngle: e.startAngle, endAngle: e.endAngle },
      tan,
      p,
    );
    if (!cut) {
      ctx.echo(chamferMessage("off-arc"), "error");
      return;
    }
    trimmed.push({ ...e, startAngle: cut.startAngle, endAngle: cut.endAngle });
  }

  // Zero on both sides is §6.9's clean-corner tool: the two meet exactly and
  // nothing is added, which works here as it does for two lines.
  //
  // ⚠⚠ **Through `chamferReach`, NOT a flat 1e-9, and NOT a rule of its own.**
  // With an arc in the corner the two step-backs land ulps apart rather than
  // equal, so past 4.5e6 a 0/0 chamfer added a zero-length LINE to the drawing —
  // 6 of 120 rotations at 1e7, 56 of 120 at 1e7.5. `chamferBetween` asks the same
  // question one function earlier; two tolerances for one question is how the
  // solver comes to say "no connector" while the command draws one.
  const connector: Entity[] =
    dist(sol.result.t1, sol.result.t2) <
    samePointAt(chamferReach(asChamferCurve(e1), asChamferCurve(e2), sol.result.at))
      ? []
      : [
          // The new line inherits the FIRST entity picked (§6.9).
          fromFirst(e1, makeLine(ctx.nextId(), sol.result.t1, sol.result.t2, e1.layerId)),
        ];

  const before: Entity[] = trims() ? [e1, e2] : [];
  const after: Entity[] = trims() ? [...trimmed, ...connector] : connector;
  if (!after.length) {
    ctx.echo(t("echo.nothingToDo"));
    return;
  }
  const result = joinCorner(ctx, after, e1);
  commitCorner(ctx, before, result, "Chamfer");
  echoJoin(ctx, result);
}

export const filletCommand: CommandDef = {
  id: "modify.fillet",
  title: "Fillet",
  aliases: ["fillet", "f"],

  async run(ctx) {
    ctx.echo(t("fillet.echo.settings", { radius: filletRadius, mode: modeName(cornerMode) }));

    for (;;) {
      const first = await pickLine(ctx, t("fillet.prompt.first"), ["Radius", "Trim", "Polyline"]);
      if (first.kind === "cancelled") return;

      if (first.kind === "keyword") {
        if (first.keyword === "Polyline") {
          await filletWholePolyline(ctx);
          continue;
        }
        if (first.keyword === "Radius") {
          const r = await ctx.getValue({
            prompt: t("fillet.prompt.radius"),
            // Zero is VALID — it is the clean-corner tool, not an error.
            validate: (v) => (v >= 0 ? null : t("fillet.validate.radius")),
          });
          if (r.kind === "value") {
            filletRadius = r.value;
            ctx.echo(
              t(filletRadius === 0 ? "fillet.echo.radiusZero" : "fillet.echo.radiusSet", {
                radius: filletRadius,
              }),
            );
          }
          continue;
        }
        if (first.keyword === "Trim") {
          cornerMode = NEXT_MODE[cornerMode];
          ctx.echo(t("corner.echo.trimMode", { mode: modeName(cornerMode), hint: modeHint(cornerMode) }));
          continue;
        }
        continue;
      }

      const second = await pickLine(ctx, t("fillet.prompt.second"));
      if (second.kind !== "line") return;
      if (second.entity.id === first.entity.id) {
        ctx.echo(t("fillet.validate.two"), "error");
        continue;
      }

      // Two straight lines keep the construction that was already there and
      // already tested: it handles the parallel case, the zero-radius clean
      // corner and the four-quadrant choice, none of which the general solver
      // knows about. Anything involving an ARC goes the new way.
      if (first.entity.type === "line" && second.entity.type === "line") {
        applyFillet(
          ctx,
          first.entity,
          second.entity,
          filletLines(
            first.entity,
            second.entity,
            first.at,
            second.at,
            filletRadius,
            () => ctx.nextId(),
          ),
          "Fillet",
        );
        continue;
      }
      filletWithArc(ctx, first.entity, first.at, second.entity, second.at);
    }
  },
};

export const chamferCommand: CommandDef = {
  id: "modify.chamfer",
  title: "Chamfer",
  aliases: ["chamfer", "cha"],

  async run(ctx) {
    ctx.echo(
      t("chamfer.echo.settings", {
        d1: chamferDist1,
        d2: chamferDist2,
        mode: modeName(cornerMode),
      }),
    );

    for (;;) {
      const first = await pickLine(ctx, t("chamfer.prompt.first"), ["Distance", "Trim"]);
      if (first.kind === "cancelled") return;

      if (first.kind === "keyword") {
        if (first.keyword === "Distance") {
          const d1 = await ctx.getValue({
            prompt: t("chamfer.prompt.dist1"),
            validate: (v) => (v >= 0 ? null : t("chamfer.validate.distance")),
          });
          if (d1.kind !== "value") continue;
          const d2 = await ctx.getValue({
            prompt: t("chamfer.prompt.dist2", { distance: fmtLen(d1.value) }),
            defaultValue: d1.value,
            validate: (v) => (v >= 0 ? null : t("chamfer.validate.distance")),
          });
          chamferDist1 = d1.value;
          // Enter on the second prompt accepts the first distance, which is the
          // symmetric chamfer people want most of the time.
          chamferDist2 = d2.kind === "value" ? d2.value : d1.value;
          ctx.echo(
      t("chamfer.echo.distancesSet", {
        d1: fmtLen(chamferDist1),
        d2: fmtLen(chamferDist2),
      }),
    );
          continue;
        }
        if (first.keyword === "Trim") {
          cornerMode = NEXT_MODE[cornerMode];
          ctx.echo(t("corner.echo.trimMode", { mode: modeName(cornerMode), hint: modeHint(cornerMode) }));
          continue;
        }
        continue;
      }

      const second = await pickLine(ctx, t("chamfer.prompt.second"));
      if (second.kind !== "line") return;
      if (second.entity.id === first.entity.id) {
        ctx.echo(t("chamfer.validate.two"), "error");
        continue;
      }

      // An ARC on either side goes through the general construction, which
      // measures the chamfer distance as ARC LENGTH — see `chamferCurve.ts` for
      // why that reading and not the chord.
      if (first.entity.type !== "line" || second.entity.type !== "line") {
        chamferCurved(ctx, first.entity, first.at, second.entity, second.at);
        continue;
      }
      applyFillet(
        ctx,
        first.entity,
        second.entity,
        chamferLines(
          first.entity,
          second.entity,
          first.at,
          second.at,
          chamferDist1,
          chamferDist2,
          () => ctx.nextId(),
        ),
        "Chamfer",
      );
    }
  },
};
