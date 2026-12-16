import { t, tPlural } from "../../i18n/t";
import { bothSidePoints, offsetDistanceThrough, offsetEntity } from "../../engine/geometry/offset";
import { extendEntity, trimEntity, type TrimOutcome } from "../../engine/geometry/trim";
import { flatten, type Entity } from "../../engine/scene/entity";
import { fenceCrossings } from "../../engine/scene/lasso";
import type { Point } from "../../engine/geometry/vec";
import type { CommandContext, CommandDef } from "../types";
import { cuttersFor } from "../../engine/geometry/cutterPlane";
import { useSettingsStore } from "../../state/settingsStore";
import { pickAtPlanePoint, requireSamePlane } from "../planeGuard";
import { fmtLen } from "../format";

/**
 * TRIM, EXTEND and OFFSET (spec.md §6.7, §6.8).
 *
 * All three are CONTINUOUS: they keep prompting for the next object until
 * cancelled, because in practice you trim a dozen lines in a row. That loop is
 * why they read as one gesture rather than a dozen command invocations.
 */

/** Apply a TrimOutcome through the history engine. */
function applyOutcome(ctx: CommandContext, target: Entity, outcome: TrimOutcome): boolean {
  switch (outcome.kind) {
    case "modified":
      ctx.modify([target], [outcome.entity], "Trim");
      return true;
    case "split":
      // ONE step: ModifyEntitiesCommand accepts differing id sets, so replacing
      // the original with both pieces is atomic. Doing this as a modify plus an
      // add left a single undo holding half a trim — a state no user action
      // produces.
      ctx.modify([target], outcome.pieces, "Trim");
      return true;
    case "deleted":
      ctx.erase([target.id]);
      return true;
    case "none":
      ctx.echo(outcome.reason);
      return false;
  }
}

/**
 * Everything currently visible acts as a cutting edge (spec.md §6.8 quick mode).
 *
 * Read fresh on each pick so a trim made a moment ago is itself a boundary for
 * the next one — which is what makes trimming a run of geometry feel continuous.
 */
/**
 * The entities that may cut `target` (spec.md §6.8, §16.6).
 *
 * §6.8's "every visible entity is an implicit cutting edge" was written when every
 * entity was on one plane. With §16.1's plane it needs the second half §16.6
 * supplies: coplanar entities cut, and anything else cuts only with PROJMODE on,
 * through its VIEW projection — see `cutterPlane.ts`. Filtered per TARGET rather
 * than once per command, because "coplanar" is a question about a pair.
 */
type PickTargetResult =
  | { kind: "keyword"; keyword: string }
  | { kind: "pick"; entity: Entity; at: Point; shift: boolean }
  | null;

const cuttersOf = (
  ctx: CommandContext,
  target: Entity,
  explicitBoundaryIds?: ReadonlySet<string> | null,
): Entity[] =>
  cuttersFor(
    target,
    [...ctx.drawing.all()].filter(
      (e) => ctx.drawing.visible(e) && (!explicitBoundaryIds || explicitBoundaryIds.has(e.id)),
    ),
    useSettingsStore.getState().drafting.trimAcrossPlanes,
  );

/** Prompt the user to select explicit cutting or boundary edges; empty reverts to quick mode. */
async function pickExplicitBoundaries(
  ctx: CommandContext,
  mode: "trim" | "extend",
  current: ReadonlySet<string> | null,
): Promise<ReadonlySet<string> | null> {
  const res = await ctx.getSelection({
    prompt: mode === "trim" ? t("trim.prompt.selectBoundarySet") : t("extend.prompt.selectBoundarySet"),
    useExisting: false,
  });
  if (res.kind === "selection" && res.ids.length > 0) {
    ctx.echo(tPlural("trim.echo.boundarySelected", res.ids.length));
    return new Set(res.ids);
  }
  if (current !== null) ctx.echo(t("trim.echo.quickMode"));
  return null;
}

/** Pick an entity by clicking it, using the same pickbox the view uses. */
async function pickTarget(
  ctx: CommandContext,
  prompt: string,
  keywords?: readonly string[],
): Promise<PickTargetResult> {
  const res = await ctx.getPoint({
    prompt,
    keywords,
    onPreview: (p, ghost) => {
      // Highlight what would be affected, so the user sees the target before
      // committing — the click coordinate also decides WHICH PART goes.
      const hit = pickAtPlanePoint(ctx, p, pickTolerance(ctx));
      if (hit) for (const span of flatten(hit, 0.01)) ghost.polyline(span);
      ghost.marker(p);
    },
  });
  if (res.kind === "keyword") return { kind: "keyword", keyword: res.keyword };
  if (res.kind !== "point") return null;
  const entity = pickAtPlanePoint(ctx, res.point, pickTolerance(ctx));
  if (!entity) {
    ctx.echo(t("echo.nothingThere"));
    return null;
  }
  if (!ctx.drawing.selectable(entity)) {
    ctx.echo(t("echo.lockedLayer"));
    return null;
  }
  // The click coordinate decides which PART of the target goes, and it is a
  // point on the construction plane; comparing it with an entity's coordinates
  // means something only when the two share a plane (§16.1).
  if (!requireSamePlane(ctx, [entity])) return null;
  return { kind: "pick", entity, at: res.point, shift: res.shift === true };
}

/**
 * Pick tolerance in WORLD units.
 *
 * The command layer has no camera, so it cannot convert the view's screen-space
 * pickbox. This uses a small fraction of the drawing extents instead, which
 * scales sensibly with the model rather than being a fixed absolute number that
 * is too coarse on a detail and too fine on a site plan.
 */
function pickTolerance(ctx: CommandContext): number {
  const b = ctx.drawing.extents();
  if (!b) return 0.1;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  return Math.max(span * 0.005, 1e-6);
}

export const trimCommand: CommandDef = {
  id: "modify.trim",
  title: "Trim",
  aliases: ["trim", "tr"],

  async run(ctx) {
    ctx.echo(t("trim.prompt.selectCutting"));
    let explicitBoundaries: ReadonlySet<string> | null = null;
    let count = 0;
    for (;;) {
      const target = await pickTarget(ctx, t("trim.prompt.selectOne"), ["Fence", "Cutting"]);
      if (target?.kind === "keyword") {
        if (target.keyword === "Cutting") {
          explicitBoundaries = await pickExplicitBoundaries(
            ctx,
            "trim",
            explicitBoundaries,
          );
        } else {
          count += await runFencePass(ctx, "trim", explicitBoundaries);
        }
        continue;
      }
      if (!target) {
        if (count) ctx.echo(tPlural("trim.echo.trimmed", count));
        return;
      }
      // §6.8's Shift inversion. A pick is a pointer gesture, so a TYPED point
      // cannot hold Shift and simply trims, as it always did.
      const boundaries = cuttersOf(ctx, target.entity, explicitBoundaries);
      const outcome = target.shift
        ? extendEntity(target.entity, boundaries, target.at)
        : trimEntity(target.entity, boundaries, target.at, () => ctx.nextId());
      if (applyOutcome(ctx, target.entity, outcome)) count++;
    }
  },
};

/**
 * §6.8's **Fence**: draw a temporary fence polyline; every segment it crosses
 * is trimmed or extended at its first fence crossing, respecting active
 * explicit boundary edges if chosen.
 */
async function runFencePass(
  ctx: CommandContext,
  mode: "trim" | "extend",
  explicitBoundaries: ReadonlySet<string> | null,
): Promise<number> {
  const points: Point[] = [];
  for (;;) {
    const res = await ctx.getPoint({
      prompt: points.length
        ? mode === "trim"
          ? t("trim.prompt.fenceNext")
          : t("extend.prompt.fenceNext")
        : t("trim.prompt.fenceFirst"),
      basePoint: points[points.length - 1] ?? null,
      onPreview: (p, ghost) => {
        if (points.length) ghost.polyline([...points, p]);
      },
    });
    if (res.kind === "point") {
      points.push(res.point);
      continue;
    }
    break;
  }
  if (points.length < 2) {
    ctx.echo(t("trim.refuse.fenceNeedsTwo"), "error");
    return 0;
  }

  // Resolved BEFORE any modification, so the fence acts on the drawing as drawn.
  const caught = ctx.drawing
    .pickLasso(points, "fence")
    .filter((e) => ctx.drawing.selectable(e));

  let count = 0;
  for (const entity of caught) {
    const at = fenceCrossings(entity, points)[0];
    if (!at) continue;
    // Cutters read fresh per object, so an earlier trim/extend is seen by the next.
    const boundaries = cuttersOf(ctx, entity, explicitBoundaries);
    const outcome =
      mode === "trim"
        ? trimEntity(entity, boundaries, at, () => ctx.nextId())
        : extendEntity(entity, boundaries, at);
    if (applyOutcome(ctx, entity, outcome)) count++;
  }
  if (mode === "trim") {
    ctx.echo(count ? tPlural("trim.echo.fenceTrimmed", count) : t("trim.echo.fenceNothing"));
  } else {
    ctx.echo(count ? tPlural("extend.echo.fenceExtended", count) : t("extend.echo.fenceNothing"));
  }
  return count;
}

export const extendCommand: CommandDef = {
  id: "modify.extend",
  title: "Extend",
  aliases: ["extend", "ex"],

  async run(ctx) {
    ctx.echo(t("extend.prompt.selectBoundary"));
    let explicitBoundaries: ReadonlySet<string> | null = null;
    let count = 0;
    for (;;) {
      const target = await pickTarget(ctx, t("extend.prompt.selectOne"), ["Fence", "Boundary"]);
      if (target?.kind === "keyword") {
        if (target.keyword === "Boundary") {
          explicitBoundaries = await pickExplicitBoundaries(
            ctx,
            "extend",
            explicitBoundaries,
          );
        } else {
          count += await runFencePass(ctx, "extend", explicitBoundaries);
        }
        continue;
      }
      if (!target) {
        if (count) ctx.echo(tPlural("extend.echo.extended", count));
        return;
      }
      const outcome = extendEntity(
        target.entity,
        cuttersOf(ctx, target.entity, explicitBoundaries),
        target.at,
      );
      if (applyOutcome(ctx, target.entity, outcome)) count++;
    }
  },
};

export const offsetCommand: CommandDef = {
  id: "modify.offset",
  title: "Offset",
  aliases: ["offset", "o"],

  async run(ctx) {
    // Distance first, then a run of object+side picks at that distance
    // (spec.md §6.7).
    const first = await ctx.getValue({
      prompt: t("offset.prompt.distance"),
      keywords: ["Through"],
      validate: (v) => (v > 0 ? null : t("offset.validate.distance")),
    });
    if (first.kind === "cancelled") return;
    const throughMode = first.kind === "keyword" && first.keyword === "Through";
    const distance = first.kind === "value" ? first.value : 0;

    let count = 0;
    /**
     * ⚠⚠ The worst fit tolerance any offset in this run was held to, or null if
     * every one was exact.
     *
     * Said ONCE at the end rather than per entity: offsetting twenty splines
     * would otherwise repeat the sentence twenty times, which reads as twenty
     * problems. **The MAXIMUM, because a drafter checking whether the result is
     * good enough needs the worst case, not the last one.**
     */
    let approximated: number | null = null;
    const noteFit = (tol: number | undefined): void => {
      if (tol !== undefined) approximated = Math.max(approximated ?? 0, tol);
    };
    for (;;) {
      const target = await pickTarget(ctx, t("offset.prompt.selectOne"));
      // OFFSET offers no keywords at this prompt, so `pickTarget` cannot answer
      // one here — the Through option is asked for separately, above.
      if (!target || target.kind === "keyword") {
        if (count) ctx.echo(tPlural("offset.echo.created", count));
        // ⚠ AFTER the count, so the drafter reads what happened before how
        // closely — and only when something was actually fitted.
        if (approximated !== null) {
          ctx.echo(t("offset.echo.approximated", { tolerance: fmtLen(approximated) }));
        }
        return;
      }

      const side = await ctx.getPoint({
        // ⚠⚠ The second of the three ternaries — OFFSET's through point.
        prompt: throughMode
          ? t("offset.prompt.throughPoint")
          : t("offset.prompt.sidePoint"),
        /**
         * §6.7's `Both`, and it is offered HERE rather than beside `Through`
         * for two reasons. It is a property of the pick, not of the run — a
         * drafter offsets three objects one way and the fourth both ways — and
         * it is meaningless in through mode, where the point the curve must
         * pass through IS the side. `Through` and `Both` are alternatives, not
         * a pair.
         *
         * ⚠ The conventional `Multiple` is deliberately NOT here: the `for(;;)` above
         * already offsets object after object at one distance, which is that
         * behaviour. Naming a keyword for what the command does by default
         * would be a second way to ask for the thing already happening.
         */
        keywords: throughMode ? undefined : ["Both"],
        onPreview: (p, ghost) => {
          const d = throughMode ? offsetDistanceThrough(target.entity, p) : distance;
          if (!d) return;
          const preview = offsetEntity(target.entity, d, p);
          // A refused offset simply draws no ghost. The REASON is reported when
          // the pick is committed, not while the cursor is still moving: a
          // message per pointer event would scroll the command line away.
          if (preview.ok) for (const span of flatten(preview.entity, 0.01)) ghost.polyline(span);
        },
      });
      if (side.kind === "keyword" && side.keyword === "Both") {
        // Both sides in one pick. The two offsets are committed TOGETHER so one
        // undo takes back what one pick made — a drafter who asked for both
        // does not think of them as two edits.
        const pair = bothSidePoints(target.entity, distance);
        if (!pair) {
          ctx.echo(t("offset.refuse.noBothSides"), "error");
          continue;
        }
        const made: Entity[] = [];
        const reasons: string[] = [];
        for (const through of pair) {
          const one = offsetEntity(target.entity, distance, through);
          if (one.ok) {
            made.push({ ...one.entity, id: ctx.nextId() });
            noteFit(one.approximated);
          }
          // ⚠ Deduplicated. A circle offset both ways inside its own radius
          // fails identically on each side, and saying it twice reads as two
          // different problems.
          else if (!reasons.includes(one.reason)) reasons.push(one.reason);
        }
        if (made.length) {
          // A COPY: an offset keeps its source's plane, elevation and
          // appearance, as the conventional OFFSET does (see `CommitAs`).
          ctx.commit(made, "Offset", "copy");
          count += made.length;
        }
        for (const r of reasons) ctx.echo(r, "error");
        continue;
      }
      if (side.kind !== "point") {
        if (count) ctx.echo(tPlural("offset.echo.created", count));
        // ⚠ AFTER the count, so the drafter reads what happened before how
        // closely — and only when something was actually fitted.
        if (approximated !== null) {
          ctx.echo(t("offset.echo.approximated", { tolerance: fmtLen(approximated) }));
        }
        return;
      }

      const d = throughMode ? offsetDistanceThrough(target.entity, side.point) : distance;
      if (!d) {
        ctx.echo(t("offset.refuse.noDistanceFromPoint"), "error");
        continue;
      }
      const result = offsetEntity(target.entity, d, side.point);
      if (!result.ok) {
        // Collapsed, self-crossing, or a type with no parallel — each says which.
        ctx.echo(result.reason, "error");
        continue;
      }
      ctx.commit([{ ...result.entity, id: ctx.nextId() }], "Offset", "copy");
      noteFit(result.approximated);
      count++;
    }
  },
};
