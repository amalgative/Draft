import { DEFAULT_APPEARANCE, type Entity, type HatchEntity } from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { loopOf, orderLoops } from "../../engine/hatch/boundary";
import type { Point } from "../../engine/geometry/vec";
import { patternByName } from "../../engine/hatch/pattern";
import type { IslandMode } from "../../engine/hatch/clip";
import type { CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { t, tPlural } from "../../i18n/t";
import { echoPatternTable } from "./patternTable";

/**
 * HATCH (spec.md §7.6).
 *
 * Both halves of §7.6's boundary.
 *
 * **PICK POINT is the default**, as it is in other CAD programs, and the familiarity
 * principle is the smaller half of the reason. The larger one is that it is the
 * only half that works on geometry a drafter did not draw as one shape — four
 * lines forming a room, a wall crossed by a door — which is most drawings. The
 * command asks for a point and offers `Select` for the other half.
 *
 * A pick-point hatch stores the CLICK, not just the loops, so it can be found
 * again when the walls move; `Drawing.rederivePickHatch` is that.
 */
const ISLAND_KEYWORDS: Record<string, IslandMode> = {
  Normal: "normal",
  Outer: "outer",
  Ignore: "ignore",
};

/**
 * The typed KEYWORD for a stored mode — the reverse of `ISLAND_KEYWORDS`.
 *
 * ⚠ §8.1: what a prompt shows as its default must be retypeable verbatim, so
 * the prompt has to say `Normal` even though the drawing stores `"normal"`.
 */
const keywordFor = (mode: IslandMode): string =>
  Object.keys(ISLAND_KEYWORDS).find((k) => ISLAND_KEYWORDS[k] === mode) ?? "Normal";

export const hatchCommand: CommandDef = {
  id: "annotate.hatch",
  title: "Hatch",
  aliases: ["hatch", "h", "bhatch"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.hatch");

    const first = await ctx.getPoint({
      prompt: t("hatch.prompt.internalPoint"),
      keywords: ["Select"],
    });
    if (first.kind === "cancelled") return;

    // What the two halves produce is the same thing — an ordered list of loops
    // with the outer first — so everything below this point is shared. The only
    // other difference is what the hatch REMEMBERS about where they came from.
    let loops;
    let boundaryIds: string[];
    let pickPoint: Point | undefined;

    if (first.kind === "point") {
      // ⛔ `hatchRegionAt`, not `regionAt`: the region's islands AND what is
      // nested inside them, so `Normal` can fill an island's island (D3).
      const found = ctx.drawing.hatchRegionAt(first.point);
      if ("refusal" in found) {
        ctx.echo(found.refusal, "error");
        return;
      }
      loops = found.loops;
      pickPoint = first.point;
      // The dependency of a pick-point hatch is a REGION rather than a list: its
      // boundary belongs to no single entity, so anything overlapping the area
      // it covers can change it. `regionSources` is that, and §16.11's region
      // PRESSPULL asks the same question through the same accessor.
      boundaryIds = ctx.drawing.regionSources(loops);
    } else {
      const sel = await ctx.getSelection({
        prompt: t("hatch.prompt.selectBoundary"),
        useExisting: true,
      });
      if (sel.kind === "cancelled" || !sel.ids.length) return;

      const chosen = sel.ids
        .map((id) => ctx.drawing.get(id))
        .filter((e): e is Entity => e !== undefined);

      const usable = chosen.filter((e) => loopOf(e) !== null);
      if (!usable.length) {
        // Naming the requirement, not just failing: an open polyline looks closed
        // on screen when its ends overlap, and "nothing happened" gives the
        // drafter nothing to act on.
        ctx.echo(t("hatch.refuse.noClosedBoundary"), "error");
        return;
      }
      if (usable.length < chosen.length) {
        ctx.echo(tPlural("hatch.echo.openIgnored", chosen.length - usable.length));
      }
      loops = orderLoops(usable.map((e) => loopOf(e)!));
      boundaryIds = usable.map((e) => e.id);
    }

    /*
     * ⚠ Pattern NAMES are drawing vocabulary — a drafter types `ANSI31` — so
     * only the label around the list translates.
     *
     * ⛔⛔ **This echoed the NAME LIST ALONE until 2026-09-11**, while
     * `HATCHEDIT` echoed a described row for every pattern. The command that
     * CREATES a hatch gave less help choosing a pattern than the one that
     * changes an existing one — and at `HATCH` there is no current pattern to
     * compare against, so it needed the descriptions more, not less.
     */
    echoPatternTable(ctx);
    /**
     * ⛔⛔ **THE `{current}` PLACEHOLDER NOW HOLDS SOMETHING CURRENT.**
     *
     * These three prompts have said `ANSI31`, `1` and `Normal` since they were
     * written — **a placeholder named `current` fed a hardcoded literal, saying
     * the same word every time.** The drawing carries the answer now, and what
     * the drafter chooses here is what the next hatch offers.
     */
    const current = ctx.drawing.currentHatch;
    const patternRes = await ctx.getString({
      prompt: t("hatch.prompt.patternName", { current: current.patternName }),
      defaultValue: current.patternName,
      validate: (v) =>
        patternByName(v) ? null : t("hatch.refuse.noSuchPattern", { name: v.trim() }),
    });
    if (patternRes.kind !== "string") return;
    const pattern = patternByName(patternRes.value)!;

    let scale = current.patternScale;
    if (pattern.lines.length) {
      const scaleRes = await ctx.getValue({
        prompt: t("hatch.prompt.patternScale", { current: current.patternScale }),
        defaultValue: current.patternScale,
        validate: (v) => (v > 0 ? null : t("hatch.validate.scalePositive")),
      });
      if (scaleRes.kind === "cancelled") return;
      if (scaleRes.kind === "value") scale = scaleRes.value;
    }

    const keys = Object.keys(ISLAND_KEYWORDS);
    const islandRes = await ctx.getString({
      // ⚠ `Normal`/`Outer`/`Ignore` are typed KEYWORDS and stay canonical —
      // the default shown is retypeable verbatim (§8.1).
      prompt: t("hatch.prompt.islandDetection", { current: keywordFor(current.islandMode) }),
      keywords: keys,
      defaultValue: keywordFor(current.islandMode),
      validate: (v) =>
        keys.some((k) => k.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("hatch.validate.oneOf", { options: keys.join(", ") }),
    });
    if (islandRes.kind === "cancelled") return;
    const islandKey =
      islandRes.kind === "keyword"
        ? islandRes.keyword
        : keys.find((k) => k.toLowerCase() === islandRes.value.trim().toLowerCase()) ?? "Normal";

    const hatch: HatchEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(boundaryIds, loops, {
        patternName: pattern.name,
        patternScale: scale,
        islandMode: ISLAND_KEYWORDS[islandKey],
      }),
      ...(pickPoint ? { pickPoint } : {}),
    };
    ctx.commit([hatch], "Hatch");
    /**
     * ⛔ **What the drafter just chose becomes what the next hatch offers**, and
     * it is written AFTER the commit rather than beside the prompts: a run
     * cancelled at the boundary step must not move the drawing's defaults.
     *
     * ⚠ Set as one object so `Drawing`'s setter sees a single change and
     * notifies once, rather than three times for one decision.
     */
    ctx.drawing.currentHatch = {
      patternName: pattern.name,
      patternScale: scale,
      islandMode: ISLAND_KEYWORDS[islandKey]!,
    };
    // ⚠ TWO keys rather than one with an optional tail — rule 3 — and the
    // island count through `tPlural`, since `island(s)` is the dodge that does
    // not survive translation.
    ctx.echo(
      loops.length > 1
        ? tPlural("hatch.echo.hatchedWithIslands", loops.length - 1, { pattern: pattern.name })
        : t("hatch.echo.hatchedPlain", { pattern: pattern.name }),
    );
  },
};

/**
 * HPGAPTOL (spec.md §7.6) — how far apart boundary lines may be and still close
 * a loop.
 *
 * A command because the setting would otherwise be unreachable, which is the
 * argument `VIEWTRANS` records. The conventional name is kept because the
 * concept is the conventional one, and because a drafter who knows it will type
 * it.
 *
 * It is what the pick-point refusal names, so it has to exist for that message
 * to be actionable: "check for a gap in the boundary, or raise the gap tolerance
 * with HPGAPTOL" is only useful advice if HPGAPTOL is a thing you can type.
 */
export const gapToleranceCommand: CommandDef = {
  id: "annotate.hpgaptol",
  title: "Hatch Gap Tolerance",
  aliases: ["hpgaptol", "gaptol"],

  async run(ctx) {
    const res = await ctx.getValue({
      prompt: t("hatch.prompt.gapTolerance", { current: ctx.drawing.gapTolerance }),
      defaultValue: ctx.drawing.gapTolerance,
      validate: (v) => (v >= 0 ? null : t("hatch.validate.gapNotNegative")),
    });
    if (res.kind !== "value") return;
    ctx.drawing.gapTolerance = res.value;
    ctx.echo(
      res.value === 0
        ? t("hatch.echo.gapZero")
        : t("hatch.echo.gapSet", { value: res.value }),
    );
  },
};

/**
 * HPXLINE (spec.md §5.9) — do construction lines bound a hatch?
 *
 * ## ⚠⚠ THE SETTING EXISTS BECAUSE THE ANSWER CHANGES EXISTING DRAWINGS
 *
 * §7.6's rule is that everything VISIBLE contributes — it is what makes four
 * loose lines hatchable — and by that rule a construction line qualifies, which
 * is also what other CAD programs do. **It is off anyway.** Drafters use xlines as
 * scaffolding, so a drawing that hatched a whole room yesterday would hatch a
 * sliver of it today, silently and at every stray line. The ruling of
 * 2026-09-17, taken for that reason rather than a geometric one.
 *
 * ⚠ A command rather than a panel row, for the argument HPGAPTOL records: the
 * setting would otherwise be unreachable, and a drafter who wants it will type
 * it. It sits beside HPGAPTOL because they are the same kind of thing — two
 * knobs on the same pick-point search.
 *
 * ⚠ Enter FLIPS rather than doing nothing, which is what every other toggle in
 * Draft does; being the one surface where Enter means something else is worse
 * than any argument for an explicit answer.
 */
export const hatchConstructionCommand: CommandDef = {
  id: "annotate.hpxline",
  title: "Hatch Construction Lines",
  aliases: ["hpxline"],

  async run(ctx) {
    const current = ctx.drawing.hatchConstruction;
    const res = await ctx.getValue({
      prompt: t("hatch.prompt.construction"),
      keywords: ["ON", "OFf"],
      defaultValue: 0,
    });
    if (res.kind === "cancelled") return;
    ctx.drawing.hatchConstruction = res.kind === "keyword" ? res.keyword === "ON" : !current;
    // ⚠ Read BACK rather than echoing what was just assigned — the setter is
    // where a future rule would refuse, and reporting the intent would then
    // announce a state the drawing is not in.
    ctx.echo(
      ctx.drawing.hatchConstruction
        ? t("hatch.echo.constructionOn")
        : t("hatch.echo.constructionOff"),
    );
  },
};
