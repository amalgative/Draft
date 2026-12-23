import {
  arcOf,
  centerGripIndex,
  DEFAULT_APPEARANCE,
  type ArcEntity,
  type CircleEntity,
  type DimensionEntity,
  type Entity,
  type LineEntity,
} from "../../engine/scene/entity";
import { arcEnd, arcMidpoint, arcStart } from "../../engine/geometry/arc";
import { measureArcLength } from "../../engine/dimension/angularGeometry";
import { measureRadial } from "../../engine/dimension/radialGeometry";
import { makeDimensionFields, type DimRef, type DimType } from "../../engine/scene/dimension";
import { findRef } from "../../engine/dimension/associativity";
import { centerLineBetween } from "../../engine/dimension/centerGeometry";
import { virtualVertex } from "../../engine/dimension/angularGeometry";
import { ordinateAxis } from "../../engine/dimension/ordinateGeometry";
import { dimensionGeometry, measureDimension } from "../../engine/dimension/geometry";
import { linearAxis } from "../../engine/dimension/linearGeometry";
import { resolveDimStyle } from "../../engine/scene/dimStyle";
import { AddDimStyleCommand, UpdateDimStyleCommand } from "../../engine/commands/dimStyleCommands";
import { DEFAULT_CURRENT_DIM_STYLE, type CurrentDimStyle } from "../../engine/scene/currentText";
import type {
  ArrowKind,
  DimStyle,
  DimStyleId,
  TextHorizontalPlacement,
  TextVerticalPlacement,
} from "../../engine/scene/dimStyle";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import { consumeDialogBypass } from "../dialogBypass";
import { replayInFlight } from "../replayState";
import { fmtAng, fmtLen, columnWidth } from "../format";
import {
  hasFootInchForm,
  hasMetricUnit,
  metricUnitShown,
  metricUnitStored,
  type FootInchForm,
  type MetricUnit,
} from "../../engine/units/units";
import type { CommandContext, CommandDef } from "../types";
import type { GhostBuffer } from "../ghost";
import { dist, type Point } from "../../engine/geometry/vec";
import { noteTiltedPlane } from "../planeGuard";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

/**
 * DIMLINEAR and DIMALIGNED (spec.md §8.5).
 *
 * Three steps: first extension-line origin → second → placement, with a live
 * ghost of the whole dimension during the third.
 *
 * The difference between the two is one line of behaviour: aligned lays its
 * dimension line parallel to the measured vector and reports the true distance,
 * linear locks to horizontal or vertical and reports the X or Y delta. Everything
 * else — association, placement, the text keyword — is shared, so they are one
 * implementation with a flag rather than two commands that drift.
 */

/** Never committed — only ever used to shape a preview. */
const PREVIEW_ID = "preview";

/** How close a picked point must be to a grip to associate with it (§8.4). */
const ASSOCIATION_TOLERANCE_PX = 6;

function associationTolerance(): number {
  // World units per pixel, so association feels the same at any zoom — the same
  // reasoning as the pick aperture (spec.md §3.1).
  const scale = useSettingsStore.getState().drafting.aperturePx;
  return scale > 0 ? ASSOCIATION_TOLERANCE_PX / Math.max(scale, 1) : 0.01;
}

async function runLinear(ctx: CommandContext, dimType: DimType): Promise<void> {
  const tol = associationTolerance();

  const first = await ctx.getPoint({ prompt: t("dim.prompt.firstOrigin") });
  if (first.kind !== "point") return;
  const o1 = first.point;
  const ref1 = findRef(o1, ctx.drawing.all(), tol) ?? undefined;

  const second = await ctx.getPoint({
    prompt: t("dim.prompt.secondOrigin"),
    basePoint: o1,
    onPreview: (p, ghost) => ghost.line(o1, p),
  });
  if (second.kind !== "point") return;
  const o2 = second.point;
  const ref2 = findRef(o2, ctx.drawing.all(), tol) ?? undefined;

  const styleId = currentDimStyleId(ctx.drawing);
  let textOverride: string | undefined;

  for (;;) {
    const placement = await ctx.getPoint({
      prompt: t("dim.prompt.lineLocationOr"),
      keywords: ["Text"],
      basePoint: o2,
      onPreview: (p, ghost) => {
        // The whole dimension previews, not just a rubber band: placement is a
        // judgement about how the finished annotation sits against the geometry,
        // and a bare line cannot answer that (§8.5).
        previewGhost(ctx, build(PREVIEW_ID, ctx, dimType, o1, o2, p, styleId, textOverride), styleId, ghost);
      },
    });

    if (placement.kind === "cancelled") return;

    if (placement.kind === "keyword") {
      const measured = fmtLen(
        measureDimension(build(PREVIEW_ID, ctx, dimType, o1, o2, o1, styleId, undefined)),
      );
      const res = await ctx.getString({
        // ⚠ `<>` is TYPED — it is the default and the token that stands for the
        // measurement (§8.5) — so it is substituted, not translated.
        prompt: t("dim.prompt.textWithMeasure", { token: "<>", measured }),
        defaultValue: "<>",
      });
      // `<>` stands for the measurement (§8.5), so the value keeps updating with
      // the geometry even when the drafter has added text around it.
      if (res.kind === "string") textOverride = res.value;
      continue;
    }

    const dim = build(
      ctx.nextId(),
      ctx,
      dimType,
      o1,
      o2,
      placement.point,
      styleId,
      textOverride,
      { ref1, ref2 },
    );
    ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), dimType === "linear" ? "Linear dimension" : "Aligned dimension");
    ctx.echo(t("dim.echo.measured", { value: fmtLen(dim.measurement) }));
    return;
  }
}

/**
 * Assemble a dimension entity.
 *
 * The id is passed IN rather than minted here: this runs on every cursor move to
 * build the placement preview, and minting there would burn a stable handle per
 * frame and race the watermark far ahead of the drawing (plan.md §3.11).
 */
function build(
  id: string,
  ctx: CommandContext,
  dimType: DimType,
  o1: Point,
  o2: Point,
  placement: Point,
  styleId: string,
  textOverride: string | undefined,
  opts: { ref1?: DimRef; ref2?: DimRef; axis?: "horizontal" | "vertical" } = {},
): DimensionEntity {
  const fields = makeDimensionFields(dimType, o1, o2, placement, {
    styleId,
    textOverride,
    // Only a linear dimension carries an axis; giving an aligned one would make
    // it measure a delta instead of the true distance.
    ...(dimType === "linear" ? { axis: opts.axis ?? linearAxis(o1, o2, placement) } : {}),
    ref1: opts.ref1,
    ref2: opts.ref2,
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureDimension(fields),
  };
}

export const dimLinearCommand: CommandDef = {
  id: "annotate.dimlinear",
  title: "Linear Dimension",
  aliases: ["dimlinear", "dli", "dimlin"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runLinear(ctx, "linear");
  },
};

export const dimAlignedCommand: CommandDef = {
  id: "annotate.dimaligned",
  title: "Aligned Dimension",
  aliases: ["dimaligned", "dal", "dimali"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runLinear(ctx, "aligned");
  },
};

/**
 * The style a NEW dimension is stamped with.
 *
 * ⚠⚠ **The DRAWING decides, and until 2026-09-11 nothing asked it.**
 * `currentDimStyle` was typed, defaulted, adopted, serialised and round-trip
 * guarded with no consumer — the exact shape the note below describes for
 * `AddDimStyleCommand`, which *"existed, was undoable, and had ZERO CALLERS"*.
 * **The sixth built-and-unreachable mechanism this project found was in this
 * file; this is the same shape arriving again and being caught earlier.**
 *
 * ⚠⚠⚠ **ELEVEN call sites read `drafting.dimStyle` directly, not five.** I
 * reported five from a `grep | head -6` and the count travelled into a brief
 * before anyone re-ran it. One function now, so the next widening is one edit
 * and a miscount cannot leave half the command on the old source.
 *
 * ⚠ `settings()` SEEDS it while the drawing is still at the shipped default, so
 * a drafter's configured style is not silently discarded; once DIMSTYLE Set
 * writes the drawing, the drawing wins. Exactly `currentTextStyle`'s rule, and
 * for exactly the same reason: the status bar sets the global FOR THE DRAWING.
 */
function currentDimStyleId(drawing: { currentDimStyle: { styleId: string } }): string {
  const fromDrawing = drawing.currentDimStyle.styleId;
  return fromDrawing === DEFAULT_CURRENT_DIM_STYLE.styleId
    ? useSettingsStore.getState().drafting.dimStyle
    : fromDrawing;
}

/**
 * ⛔⛔ **The CURRENT dimension overrides, on what a DIM command makes — fix/109,
 * 2026-10-31.** The owner could not change the dimension settings on the
 * properties bar without a dimension selected; with nothing selected the bar
 * now writes `drawing.currentDimStyle.overrides` (the conventional "style
 * overrides"), and this is where they reach a dimension.
 *
 * ⚠ ONE function at every commit site, `currentDimStyleId`'s argument: a site
 * that forgot it would make dimensions that ignore the bar, silently.
 * ⚠ Only a dimension made IN the current style, and only one carrying no
 * overrides of its own: the overrides were measured against that style, and a
 * continued dimension takes its predecessor's style, not the current one.
 */
export function withCurrentDimOverrides(
  drawing: { currentDimStyle: CurrentDimStyle },
  entities: readonly Entity[],
): Entity[] {
  const o = drawing.currentDimStyle.overrides;
  if (!o || !Object.keys(o).length) return [...entities];
  const id = currentDimStyleId(drawing);
  return entities.map((e) =>
    e.type === "dimension" && e.overrides === undefined && e.styleId === id ? { ...e, overrides: { ...o } } : e,
  );
}

/**
 * DIMSTYLE (spec.md §8.3).
 *
 * Walks the style on the command line, like UNITS and STYLE. Editing a style
 * re-renders every dimension referencing it, which the Drawing does on the way
 * through `updateDimStyle`.
 *
 * ⚠ **§8.3's "named template" was a table with ONE row and no way to add to it**,
 * and an audit of the settings found it: `AddDimStyleCommand` existed, was
 * undoable, and had ZERO CALLERS, while `drafting.dimStyle` — the style new
 * dimensions are stamped with — was read by DIMLINEAR and written by nothing. So
 * a drafter could edit Standard and could never make a second style, nor choose
 * between two if they had. That is the sixth mechanism this project has found
 * built and unreachable, and the second half of it is the one that made the
 * first invisible: with no way to CREATE a style there was nothing to be current.
 *
 * **New / Set / Edit are keywords rather than three commands**, on the terms
 * LAYOUT and VIEW already set — `[New/Set/Delete]` and `Save/Restore/Delete` are
 * the same shape, and §15 gives this one row and one alias.
 *
 * **New COPIES the current style** rather than starting from the shipped
 * defaults, which is what other CAD programs do and the more useful of the two: a
 * second style is nearly always a variation on the one in front of you, and
 * starting from the defaults would silently discard every edit made to it.
 */
export const dimStyleCommand: CommandDef = {
  id: "annotate.dimstyle",
  title: "Dimension Style",
  aliases: ["dimstyle", "d", "ddim"],

  /**
   * ⚠⚠ **Each answered GROUP is its own undo step, and that is a decision.**
   * A drafter who changes the fit and then regrets the arrowheads should not
   * lose both — SPLINEDIT's shape. Each step carries a label naming the GROUP it
   * answered rather than one repeated command name, which is the test for
   * whether a command has earned this: steps that would all read the same in the
   * history panel wanted grouping. `dimStyleGroups.test.ts` asserts both halves.
   *
   * ⚠ The group labels are deliberately NOT quoted here. `i18n.tail.test.ts`
   * pins one of them by line, and a second copy of the literal in a comment
   * makes that pin ambiguous — which the guard reports as a coin toss. It found
   * this within minutes of the comment being written.
   */
  undoPerStep: true,

  async run(ctx) {
    if (!consumeDialogBypass("annotate.dimstyle") && !replayInFlight() && bus.hasListeners("dialog:dimStyle")) {
      bus.emit("dialog:dimStyle", undefined);
      return;
    }
    const styles = ctx.drawing.dimStyles();
    const currentName = currentDimStyleId(ctx.drawing);
    ctx.echo(t("dim.echo.stylesHeading"));
    // ⚠ Measured, not 12 — style names are user-supplied and unbounded. Same
    // shape as LAYER's table, which had been misaligned since it shipped.
    const nameWidth = columnWidth(styles.map((st) => st.name));
    for (const s of styles) {
      // ⚠ `arrow` and `fit` hold STORED values (`closed-filled`, `both-outside`)
      // and the padding is a column width — only the three column LABELS move.
      ctx.echo(
        t("dim.echo.styleRow", {
          marker: s.name === currentName ? "*" : " ",
          name: s.name.padEnd(nameWidth),
          textHeight: fmtLen(s.textHeight),
          arrow: `${s.arrow} ${fmtLen(s.arrowSize)}`,
          fit: s.fit,
        }),
      );
    }

    const what = await ctx.getString({
      prompt: t("dim.prompt.styleOption", { current: "Edit" }),
      keywords: ["Edit", "New", "Set", "Sub"],
      defaultValue: "Edit",
      validate: () => t("dim.validate.styleOption", { options: "Edit, New, Set, Sub" }),
    });
    if (what.kind === "cancelled") return;
    const option = what.kind === "keyword" ? what.keyword : what.value;
    if (option === "New") return newDimStyle(ctx, styles, currentName);
    if (option === "Set") return setDimStyle(ctx, styles);
    if (option === "Sub") return subDimStyle(ctx, styles, currentName);

    const nameRes = await ctx.getString({
      prompt: t("dim.prompt.styleToEdit", { current: currentName }),
      defaultValue: currentName,
      validate: (v) =>
        styles.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
          ? null
          : t("dim.refuse.noSuchStyle", { name: v.trim() }),
    });
    if (nameRes.kind !== "string") return;
    const style = styles.find(
      (s) => s.name.toLowerCase() === nameRes.value.trim().toLowerCase(),
    )!;

    return editDimStyle(ctx, style.id);
  },
};

/**
 * DIMSTYLE Edit — §8.3's five bullet groups, as keywords.
 *
 * ⚠ **§8.3 SPECIFIES NINETEEN PROPERTIES AND THIS COMMAND REACHED FOUR.** Text
 * height, arrow size, arrowhead and §8.6's angular text were the whole surface;
 * the other fifteen — every extension-line distance, both colours, the
 * lineweight, the centre mark, the text style, the text gap and placement, the
 * baseline spacing, the leader landing, the precision, the prefix, the suffix
 * and the fit rule — were fixed at `defaultDimStyles()` and changeable by
 * nothing. Every one of them is READ: the linear, angular, radial and leader
 * geometry builders all consult them on each render, so this was not dead code
 * behind a door, it was live code behind a door. **The thirteenth one-way door
 * found here, and the widest** — `Layout.paper` and `viewport.on` were single
 * fields, and this is most of a section.
 *
 * ⚠ **The GROUPS are §8.3's own bullet list**, not a grouping invented here:
 * "Lines", "Symbols and arrows", "Text", "Primary units" and "Fit" are the
 * section's five headings, and they are also DDIM's tabs — so §0.1's
 * familiarity principle and the spec's own structure agree for once. A flat walk
 * would have been nineteen questions to change one, which is the shape the
 * four-field version was already straining against.
 *
 * **`leaDer` is the sixth and it is NOT in §8.3's list**, because §8.11's landing
 * was added to this style long after that list was written. It gets its own
 * keyword rather than being folded into Lines: a drafter looking for leader
 * settings will not look under a heading about extension lines. `baselineSpacing`
 * is folded in under Lines, where DDIM also keeps it and where it belongs on the
 * merits — it is the distance between successive dimension LINES.
 *
 * **A group commits on its own**, as SPLINEDIT's loop does, so each is one
 * undoable step and Escape mid-group costs only that group. Which is why the
 * style is RE-READ at the top of every pass: the loop edits it, so a captured
 * copy is stale from the second pass on and every default would advertise the
 * pre-edit value. SPLINEDIT documents the same trap on the entity it edits.
 */
async function editDimStyle(
  ctx: CommandContext,
  id: DimStyleId,
  /**
   * §8.3's SUB-STYLE being edited, or absent for the style itself.
   *
   * ⚠ **The loop, the groups and every prompt are IDENTICAL either way** — only
   * where the answers land differs, which is the third time this shape has paid
   * (the style, `DIMOVERRIDE`'s entity patch, and now this). What a sub-style
   * varies is exactly what a style holds, so a second set of prompts would be a
   * second chance to disagree with §8.3's list.
   */
  subType?: DimType,
): Promise<void> {
  for (;;) {
    // Re-read BEFORE prompting — see the note above.
    const style = ctx.drawing.dimStyles().find((s) => s.id === id);
    if (!style) return;
    // What the prompts OPEN at: the sub-style's values where it has them, the
    // style's elsewhere — which is what a dimension of that type draws with.
    const shown = subType ? resolveDimStyle(style, undefined, subType) : style;
    const where = subType ? `${style.name} / ${subType}` : style.name;

    const what = await ctx.getString({
      // ⚠ The bracket list is TYPED vocabulary and is substituted whole; only
      // the sentence around it moves.
      prompt: t("dim.prompt.styleGroup", {
        where,
        options: "Lines/Symbols/Text/Fit/Units/leaDer/eXit",
      }),
      defaultValue: "eXit",
      validate: (v) =>
        /^(l|lines|s|symbols|t|text|f|fit|u|units|d|leader|x|exit)?$/i.test(v.trim())
          ? null
          : t("dim.validate.styleGroup", {
              options: "Lines, Symbols, Text, Fit, Units, leaDer, eXit",
            }),
    });
    if (what.kind !== "string") return;
    const verb = what.value.trim().toLowerCase();

    // Matched WHOLE, and the reason is sharper here than in SPLINEDIT: "leader"
    // and "lines" BOTH begin with L, so a first-letter test would route the
    // typed word "leader" into the Lines group. The single letters are the
    // capitalised ones — L, S, T, F, U, D, X — which is what the prompt shows.
    //
    // ⚠ `!verb` is NOT load-bearing and a mutation deleting it survives, which is
    // the honest state rather than a gap in the tests. `submitText` trims before
    // it decides, so an empty or whitespace-only answer takes the `defaultValue`
    // — and that is the non-empty word "eXit". There is no input that reaches
    // here with `verb === ""`. It stays because it costs nothing and because the
    // guard becomes live the moment the default changes; SPLINEDIT's identical
    // `!verb` is unreachable for exactly the same reason, which its own note does
    // not say.
    if (!verb || verb === "x" || verb === "exit") return;

    // `leader` is tested FIRST, because "leader" also begins with the L that
    // selects Lines — the ambiguity is resolved here and nowhere else.
    const group =
      verb === "leader" || verb === "d"
        ? askLeader
        : verb === "lines" || verb === "l"
          ? askLines
          : verb === "symbols" || verb === "s"
            ? askSymbols
            : verb === "text" || verb === "t"
              ? askText
              : verb === "fit" || verb === "f"
                ? askFit
                : askUnits;

    const patch = await group(ctx, shown);
    // Cancelled inside the group — stay in the loop rather than dropping out of
    // the command, so a cancel means "not that group" and not "lose the session".
    // The groups already committed are kept either way, which is what per-group
    // commit buys.
    //
    // ⚠ **DRIVING THIS FOUND A PRE-EXISTING DEFECT ONE LAYER UP, and it is worth
    // knowing before you conclude this `continue` does not work.** One Escape
    // KEYPRESS fires `session.cancel()` TWICE — `CommandLine`'s own handler calls
    // `onCancel()` (which is `session.cancel()`), and `App.tsx`'s window keydown
    // calls it again, since `preventDefault` does not stop a window listener. So
    // Escape at a group prompt abandons the group AND then cancels the re-posted
    // prompt, and the command exits. With any text in the input the first handler
    // clears the text instead, only one cancel lands, and the loop survives
    // exactly as written here — which is how the two were told apart.
    //
    // Not fixed here: it is older than this feature and reaches every looping
    // command (§5.8's SPLINEDIT has the same shape), so it gets its own decision
    // rather than a silent ride-along. Recorded in §10.2.
    if (!patch) continue;

    // Through history, like layer and text-style edits: a restyle changes every
    // dimension referencing it, so Ctrl+Z has to reach it. The LABEL names the
    // group, so the History panel says which of the six was changed rather than
    // showing six identical rows.
    // ⚠ A sub-style edit is still an UpdateDimStyleCommand — it patches the
    // style's `subStyles`, not the style's own fields, because §8.3 holds a
    // sub-style ON the style. One undo path, one re-render, one place a style
    // change can come from.
    const fields = subType
      ? {
          subStyles: {
            ...style.subStyles,
            [subType]: { ...style.subStyles?.[subType], ...patch.fields },
          },
        }
      : patch.fields;
    ctx.history.execute(
      new UpdateDimStyleCommand(
        ctx.drawing,
        style.id,
        fields,
        subType ? `${patch.label} (${subType})` : patch.label,
      ),
    );
    // ⚠⚠ **`{what}` may NOT be the subject of "updated".** It is a noun phrase —
    // *primary units*, *symbols and arrows* — and French agrees the participle
    // with it: *les unités … mises à jour* against *le texte … mis à jour*. One
    // sentence cannot carry both, so the English is reworded until `{what}`
    // follows a colon and governs nothing (rule 1 in `t.ts`).
    //
    // ⚠ `{type}` likewise sits after a fixed head noun in French rather than
    // qualifying *dimensions*, which would agree too.
    ctx.echo(
      subType
        ? t("dim.echo.styleUpdatedForType", { name: style.name, what: patch.what, type: subType })
        : t("dim.echo.styleUpdatedAll", { name: style.name, what: patch.what }),
    );
  }
}

/** What a group returns: the patch, plus how to name it in the History panel. */
interface StylePatch {
  fields: Partial<Omit<DimStyle, "id">>;
  label: string;
  what: string;
}

/**
 * §8.3's "null means ByLayer", asked the way every other colour prompt in the
 * app asks (`propertiesCommand.ts`, `currentStyleCommands.ts`).
 *
 * Returns a WRAPPER rather than the value, because `null` is a legitimate answer
 * — it is ByLayer — and would otherwise be indistinguishable from a cancel.
 */
async function askColor(
  ctx: CommandContext,
  labelKey: StringKey,
  current: string | null,
): Promise<{ value: string | null } | null> {
  const shown = current ?? BY_LAYER_WORD;
  const res = await ctx.getString({
    // ⚠ `ByLayer` is typed back below, so it is substituted and the `<default>`
    // stays retypeable verbatim (§8.1).
    prompt: t("dim.prompt.color", { label: t(labelKey), byLayer: BY_LAYER_WORD, current: shown }),
    defaultValue: shown,
    validate: (v) =>
      v.trim().toLowerCase() === BY_LAYER_WORD.toLowerCase() || /^#?[0-9a-f]{6}$/i.test(v.trim())
        ? null
        : t("dim.validate.color", { byLayer: BY_LAYER_WORD }),
  });
  if (res.kind !== "string") return null;
  const v = res.value.trim();
  if (v.toLowerCase() === BY_LAYER_WORD.toLowerCase()) return { value: null };
  return { value: v.startsWith("#") ? v : `#${v}` };
}

const BY_LAYER_WORD = "ByLayer";

/**
 * §8.3's Lines group — the two extension-line distances, both line properties,
 * and §8.10's baseline spacing.
 */
async function askLines(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  const overshoot = await ctx.getDistance({
    prompt: t("dim.prompt.extendBeyond", { current: fmtLen(style.extensionOvershoot) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.extensionOvershoot,
    validate: (v) => (v >= 0 ? null : t("dim.validate.distanceNotNegative")),
  });
  if (overshoot.kind !== "distance") return null;

  const offset = await ctx.getDistance({
    prompt: t("dim.prompt.originOffset", { current: fmtLen(style.extensionOffset) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.extensionOffset,
    validate: (v) => (v >= 0 ? null : t("dim.validate.distanceNotNegative")),
  });
  if (offset.kind !== "distance") return null;

  const color = await askColor(ctx, "dim.label.lineColor", style.lineColor);
  if (!color) return null;

  const weight = await askLineweight(ctx, style.lineweight);
  if (!weight) return null;

  // §8.10's stack spacing. DDIM keeps it on the Lines tab too, and it is a
  // distance between dimension LINES, so it is not a stray here.
  const spacing = await ctx.getDistance({
    prompt: t("dim.prompt.baselineSpacing", { current: fmtLen(style.baselineSpacing) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.baselineSpacing,
    validate: (v) => (v > 0 ? null : t("dim.validate.baselinePositive")),
  });
  if (spacing.kind !== "distance") return null;

  return {
    fields: {
      extensionOvershoot: overshoot.value,
      extensionOffset: offset.value,
      lineColor: color.value,
      lineweight: weight.value,
      baselineSpacing: spacing.value,
    },
    label: "Dimension style lines",
    what: t("dim.what.lines"),
  };
}

/** The same wrapper reasoning as `askColor`: null is ByLayer, not a cancel. */
async function askLineweight(
  ctx: CommandContext,
  current: number | null,
): Promise<{ value: number | null } | null> {
  const shown = current === null ? BY_LAYER_WORD : String(current);
  const res = await ctx.getString({
    prompt: t("dim.prompt.lineweight", { byLayer: BY_LAYER_WORD, current: shown }),
    defaultValue: shown,
    validate: (v) =>
      v.trim().toLowerCase() === BY_LAYER_WORD.toLowerCase() || Number(v) >= 0
        ? null
        : t("dim.validate.lineweight", { byLayer: BY_LAYER_WORD }),
  });
  if (res.kind !== "string") return null;
  const v = res.value.trim();
  return { value: v.toLowerCase() === BY_LAYER_WORD.toLowerCase() ? null : Number(v) };
}

/** §8.3's arrowhead vocabulary, keyword ⇄ stored value in ONE table. */
const ARROW_KEYWORDS = {
  Closed: "closed-filled",
  Open: "open",
  Tick: "tick",
  Dot: "dot",
  None: "none",
} as const satisfies Record<string, ArrowKind>;

const arrowKeywordFor = (a: ArrowKind): string =>
  Object.entries(ARROW_KEYWORDS).find(([, v]) => v === a)?.[0] ?? "Closed";

/** §8.3's Symbols and arrows group. */
async function askSymbols(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  // ⚠ **This prompt used to advertise `<Closed>` whatever the style was.** Enter
  // did the right thing — it fell through to the current arrow — so the defect
  // was in the SENTENCE rather than the behaviour: a style drawn with
  // architectural ticks told the drafter that Enter would give them a closed
  // filled head. It is `propertiesCommand.ts`'s `<ByLayer>` defect with the two
  // halves swapped, and the fix is the same: show what is there.
  const current = arrowKeywordFor(style.arrow);
  const arrow = await ctx.getString({
    prompt: t("dim.prompt.arrowhead", { current }),
    keywords: Object.keys(ARROW_KEYWORDS),
    defaultValue: current,
  });
  if (arrow.kind === "cancelled") return null;
  const chosen = arrow.kind === "keyword" ? arrow.keyword : arrow.value.trim();
  const arrowKind =
    ARROW_KEYWORDS[chosen as keyof typeof ARROW_KEYWORDS] ??
    ARROW_KEYWORDS[(chosen.charAt(0).toUpperCase() + chosen.slice(1).toLowerCase()) as "Closed"] ??
    style.arrow;

  const size = await ctx.getDistance({
    prompt: t("dim.prompt.arrowSize", { current: fmtLen(style.arrowSize) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.arrowSize,
    validate: (v) => (v >= 0 ? null : t("dim.validate.arrowSizeNotNegative")),
  });
  if (size.kind !== "distance") return null;

  // Zero is a legitimate answer and means NO centre mark — `radialGeometry.ts`
  // already tests `> 0` before drawing one, so this is the existing rule getting
  // a surface rather than a new one.
  const mark = await ctx.getDistance({
    prompt: t("dim.prompt.centerMark", { current: fmtLen(style.centerMarkSize) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.centerMarkSize,
    validate: (v) => (v >= 0 ? null : t("dim.validate.centerMarkNotNegative")),
  });
  if (mark.kind !== "distance") return null;

  return {
    fields: { arrow: arrowKind, arrowSize: size.value, centerMarkSize: mark.value },
    label: "Dimension style arrows",
    what: t("dim.what.symbols"),
  };
}

/** §8.3's Text group, and §8.6's angular text with it. */
async function askText(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  const textStyles = ctx.drawing.textStyles();
  ctx.echo(t("dim.echo.textStyles", { names: textStyles.map((s) => s.name).join(", ") }));
  const styleRes = await ctx.getString({
    prompt: t("dim.prompt.textStyle", { current: style.textStyleId }),
    defaultValue: style.textStyleId,
    validate: (v) =>
      textStyles.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("dim.refuse.noSuchTextStyle", { name: v.trim() }),
  });
  if (styleRes.kind !== "string") return null;
  const textStyleId = textStyles.find(
    (s) => s.name.toLowerCase() === styleRes.value.trim().toLowerCase(),
  )!.id;

  const height = await ctx.getDistance({
    prompt: t("dim.prompt.textHeight", { current: fmtLen(style.textHeight) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.textHeight,
    validate: (v) => (v > 0 ? null : t("dim.validate.textHeightPositive")),
  });
  if (height.kind !== "distance") return null;

  const color = await askColor(ctx, "dim.label.textColor", style.textColor);
  if (!color) return null;

  const placementCurrent = style.textPlacement === "centered" ? "Centered" : "Above";
  const placement = await ctx.getString({
    prompt: t("dim.prompt.textPlacement", { current: placementCurrent }),
    keywords: ["Above", "Centered"],
    defaultValue: placementCurrent,
  });
  if (placement.kind === "cancelled") return null;
  const textPlacement: TextVerticalPlacement =
    (placement.kind === "keyword" ? placement.keyword : placement.value).trim().toLowerCase() ===
    "centered"
      ? "centered"
      : "above";

  // §8.3's HORIZONTAL placement, which had no field at all until now. Asked
  // straight after the vertical one, because the section names them together and
  // a drafter setting one is deciding about the other.
  const hCurrent =
    style.textHorizontal === "at-first"
      ? "First"
      : style.textHorizontal === "at-second"
        ? "Second"
        : "Centered";
  const horizontal = await ctx.getString({
    prompt: t("dim.prompt.textJustify", { current: hCurrent }),
    keywords: ["Centered", "First", "Second"],
    defaultValue: hCurrent,
  });
  if (horizontal.kind === "cancelled") return null;
  const hWord = (horizontal.kind === "keyword" ? horizontal.keyword : horizontal.value)
    .trim()
    .toLowerCase();
  const textHorizontal: TextHorizontalPlacement =
    hWord === "first" ? "at-first" : hWord === "second" ? "at-second" : "centered";

  const gap = await ctx.getDistance({
    prompt: t("dim.prompt.textGap", { current: fmtLen(style.textGap) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.textGap,
    validate: (v) => (v >= 0 ? null : t("dim.validate.gapNotNegative")),
  });
  if (gap.kind !== "distance") return null;

  // §8.6's angular text. It lives in this group because it is a fact about how
  // dimension TEXT is oriented — the note in §8.6 named the Properties palette
  // for years, which edits ENTITIES and could never have been where it landed.
  const angularCurrent = style.angularTextHorizontal ? "Horizontal" : "Aligned";
  const angular = await ctx.getString({
    prompt: t("dim.prompt.angularText", { current: angularCurrent }),
    keywords: ["Aligned", "Horizontal"],
    defaultValue: angularCurrent,
  });
  if (angular.kind === "cancelled") return null;
  const angularTextHorizontal =
    (angular.kind === "keyword" ? angular.keyword : angular.value).trim().toLowerCase() ===
    "horizontal";

  /**
   * §8.5's LINEAR text, asked SEPARATELY from the angular one (decided
   * 2026-08-14) — the conventional `DIMTIH`/`DIMTOH` against `DIMADEC`'s
   * neighbours.
   *
   * ⚠ **Two prompts rather than one "Dimension text" answer**, because an
   * office that reads its angles horizontally does not thereby read its lengths
   * horizontally: the angular case exists because an arc tangent puts a number
   * at an arbitrary slope, and a linear one at least follows something a
   * drafter chose. Folding them into one keyword would decide the second by the
   * first, which is not a decision this command may take on anyone's behalf.
   */
  const linearCurrent = style.linearTextHorizontal ? "Horizontal" : "Aligned";
  const linear = await ctx.getString({
    prompt: t("dim.prompt.linearText", { current: linearCurrent }),
    keywords: ["Aligned", "Horizontal"],
    defaultValue: linearCurrent,
  });
  if (linear.kind === "cancelled") return null;
  const linearTextHorizontal =
    (linear.kind === "keyword" ? linear.keyword : linear.value).trim().toLowerCase() ===
    "horizontal";

  return {
    fields: {
      textStyleId,
      textHeight: height.value,
      textColor: color.value,
      textPlacement,
      textHorizontal,
      textGap: gap.value,
      angularTextHorizontal,
      linearTextHorizontal,
    },
    label: "Dimension style text",
    what: t("dim.what.text"),
  };
}

/** §8.3's Fit group — what gives when the space between extension lines runs out. */
async function askFit(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  const current =
    style.fit === "text-outside" ? "Text" : style.fit === "arrows-outside" ? "Arrows" : "Both";
  const res = await ctx.getString({
    prompt: t("dim.prompt.fit", { current }),
    keywords: ["Text", "Arrows", "Both"],
    defaultValue: current,
  });
  if (res.kind === "cancelled") return null;
  const chosen = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
  const fit: DimStyle["fit"] =
    chosen === "text" ? "text-outside" : chosen === "arrows" ? "arrows-outside" : "both-outside";
  return { fields: { fit }, label: "Dimension style fit", what: t("dim.what.fit") };
}

/**
 * §8.3's Primary units group.
 *
 * ⚠ **`decimalPlaces` is `number | null` and null is NOT zero** — §8.3 and the
 * field's own comment both say so: null means "follow the drawing's units", and
 * conflating the two makes every dimension in a four-decimal drawing read as a
 * whole number. So `Drawing` is a keyword rather than a magic value to type.
 */
async function askUnits(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  const shown = style.decimalPlaces === null ? "Drawing" : String(style.decimalPlaces);
  const places = await ctx.getString({
    prompt: t("dim.prompt.decimalPlaces", { drawing: "Drawing", current: shown }),
    keywords: ["Drawing"],
    defaultValue: shown,
    validate: (v) =>
      v.trim().toLowerCase() === "drawing" || (Number.isInteger(Number(v)) && Number(v) >= 0)
        ? null
        : t("dim.validate.decimalPlaces", { drawing: "Drawing" }),
  });
  if (places.kind === "cancelled") return null;
  const placesText = (places.kind === "keyword" ? places.keyword : places.value).trim();
  const decimalPlaces = placesText.toLowerCase() === "drawing" ? null : Number(placesText);

  const form = await askFootInchForm(ctx, style.footInchForm, style.showZeroFeet !== false);
  if (!form) return null;
  const metric = await askMetricUnit(ctx, style.metricUnit ?? null);
  if (!metric) return null;

  const prefix = await askAffix(ctx, "dimo.label.prefix", style.prefix);
  if (!prefix) return null;
  const suffix = await askAffix(ctx, "dimo.label.suffix", style.suffix);
  if (!suffix) return null;

  return {
    fields: { decimalPlaces, ...form.fields, ...metric.fields, prefix: prefix.value, suffix: suffix.value },
    label: "Dimension style units",
    what: t("dim.what.units"),
  };
}

/** fix/098's two answers, keyword ⇄ stored value in ONE table. ⚠ The keywords are TYPED and stay canonical. */
const FOOT_INCH_KEYWORDS = { Feet: "feet-and-inches", Inches: "inches" } as const satisfies Record<string, FootInchForm>;

/**
 * **Feet and inches, or inches only** (fix/098, the owner's request of
 * 2026-10-30) — asked in the Units group, and ONLY in a feet-and-inches
 * drawing: in any other there are no feet to drop, the choice changes
 * nothing printed, and a question whose answer does nothing is one a drafter
 * should not be asked. Unasked, the style keeps whatever it holds — so a
 * drawing switched back to architectural finds its inch styles still inches.
 */
async function askFootInchForm(
  ctx: CommandContext,
  current: FootInchForm,
  /** fix/105: the style's `showZeroFeet`, asked next — only when the answer is feet and inches. */
  zeroFeet: boolean,
): Promise<{ fields: { footInchForm?: FootInchForm; showZeroFeet?: boolean } } | null> {
  if (!hasFootInchForm(useSettingsStore.getState().units)) return { fields: {} };
  const shown = current === "inches" ? "Inches" : "Feet";
  const res = await ctx.getString({
    prompt: t("dim.prompt.footInchForm", { current: shown }),
    keywords: Object.keys(FOOT_INCH_KEYWORDS),
    defaultValue: shown,
  });
  if (res.kind === "cancelled") return null;
  const typed = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
  const hit = Object.entries(FOOT_INCH_KEYWORDS).find(([word]) => word.toLowerCase() === typed);
  const footInchForm = hit ? hit[1] : current;
  // ⛔ fix/105: zero feet, `0'-6"` or `6"` — a question only feet and inches can answer.
  if (footInchForm !== "feet-and-inches") return { fields: { footInchForm } };
  const zero = await askYesNo(ctx, "dim.prompt.zeroFeet", zeroFeet);
  if (zero === null) return null;
  return { fields: { footInchForm, showZeroFeet: zero } };
}

/** fix/105's metric units, keyword ⇄ stored value. ⚠ TYPED, so canonical — the symbols every language writes. */
const METRIC_KEYWORDS = { mm: "millimeters", cm: "centimeters", m: "meters" } as const satisfies Record<string, MetricUnit>;

/**
 * **The unit a metric style's lengths print in** (fix/105, the owner's request
 * of 2026-10-30) — asked in the Units group, only in a METRIC drawing, as
 * feet and inches is only in a feet-and-inches one. The drawing's own unit is
 * stored as `null` (`metricUnitStored`), so it keeps following the drawing.
 */
async function askMetricUnit(
  ctx: CommandContext,
  current: MetricUnit | null,
): Promise<{ fields: { metricUnit?: MetricUnit | null } } | null> {
  const units = useSettingsStore.getState().units;
  if (!hasMetricUnit(units)) return { fields: {} };
  const wordOf = (u: MetricUnit) => Object.entries(METRIC_KEYWORDS).find(([, v]) => v === u)![0];
  const shown = wordOf(metricUnitShown(units, current));
  const res = await ctx.getString({
    prompt: t("dim.prompt.metricUnit", { current: shown }),
    keywords: Object.keys(METRIC_KEYWORDS),
    defaultValue: shown,
  });
  if (res.kind === "cancelled") return null;
  const typed = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
  const hit = Object.entries(METRIC_KEYWORDS).find(([word]) => word === typed);
  return { fields: { metricUnit: hit ? metricUnitStored(units, hit[1]) : current } };
}

/**
 * A `Yes`/`No` question whose default is the current answer. ⚠ The keywords are
 * TYPED and stay canonical; only the sentence around them moves.
 */
async function askYesNo(ctx: CommandContext, promptKey: StringKey, current: boolean): Promise<boolean | null> {
  const shown = current ? "Yes" : "No";
  const res = await ctx.getString({
    prompt: t(promptKey, { current: shown }),
    keywords: ["Yes", "No"],
    defaultValue: shown,
  });
  if (res.kind === "cancelled") return null;
  const typed = (res.kind === "keyword" ? res.keyword : res.value).trim().toLowerCase();
  return typed === "yes" || typed === "y" ? true : typed === "no" || typed === "n" ? false : current;
}

/**
 * §8.7's prefix and suffix.
 *
 * ⚠ **An empty string is the ordinary value here**, so Enter cannot be the way to
 * clear one — Enter takes the default, and the default has to be what is already
 * there or the prompt lies about itself. `None` is the clear. The cost is that a
 * literal prefix of "None" cannot be typed, which no drawing wants and which the
 * `Ø`/`R` cases §8.7 actually names are unaffected by.
 *
 * ⚠ **AN AFFIX CANNOT BEGIN OR END WITH A SPACE**, which driving found: typing
 * " mm" gives `40.0mm`, not `40.0 mm`, because `submitText` trims every answer
 * before any command sees it. That is right for every other prompt in the app and
 * it is a real limit here. Not worked around locally — a per-prompt opt-out of
 * trimming is a session-level change, and quoting (`" mm"`) would be a second
 * input convention nothing else uses. What would clear it: §8.7 deciding whether
 * the SEPARATOR is the affix's business at all, since a style that always put one
 * space before a suffix would make the common case right without any quoting.
 */
async function askAffix(
  ctx: CommandContext,
  labelKey: StringKey,
  current: string,
): Promise<{ value: string } | null> {
  const res = await ctx.getString({
    // ⚠ `None` is the typed KEYWORD; `none` is the word shown for an empty
    // affix. They were the same string in English and are two different things.
    prompt: t("dimo.prompt.value", {
      label: t(labelKey),
      current: current === "" ? t("dimo.affix.none") : current,
    }),
    keywords: ["None"],
    defaultValue: current,
  });
  if (res.kind === "cancelled") return null;
  if (res.kind === "keyword") return { value: res.keyword === "None" ? "" : current };
  return { value: res.value };
}

/** §8.11's landing, which §8.3's bullet list predates — see `editDimStyle`. */
async function askLeader(ctx: CommandContext, style: DimStyle): Promise<StylePatch | null> {
  const landing = await ctx.getDistance({
    prompt: t("dim.prompt.leaderLanding", { current: fmtLen(style.leaderLanding) }),
    basePoint: { x: 0, y: 0 },
    defaultValue: style.leaderLanding,
    validate: (v) => (v > 0 ? null : t("dim.validate.landingPositive")),
  });
  if (landing.kind !== "distance") return null;
  return {
    fields: { leaderLanding: landing.value },
    label: "Dimension style leader",
    what: t("dim.what.leaderLanding"),
  };
}


/**
 * DIMSTYLE New — copy the current style under a new name and make it current.
 *
 * The id is derived from the name the same way a layout's is, so a style
 * survives save and load by the name a drafter typed rather than by a counter
 * that would renumber on the next session.
 */
async function newDimStyle(
  ctx: CommandContext,
  styles: readonly DimStyle[],
  currentName: string,
): Promise<void> {
  const from = styles.find((s) => s.name === currentName) ?? styles[0];
  const res = await ctx.getString({
    prompt: t("dim.prompt.newStyleName", { from: from.name }),
    validate: (v) => {
      const name = v.trim();
      if (!name) return t("dimstyle.validate.name");
      return styles.some((s) => s.name.toLowerCase() === name.toLowerCase())
        ? t("dim.validate.styleNameTaken", { name })
        : null;
    },
  });
  if (res.kind !== "string") return;

  const name = res.value.trim();
  // The NAME is the id, which is this project's convention for every named
  // table (`renameCommands.ts`: "the name IS the id, so this is a migration
  // rather than a field edit"). `DEFAULT_DIM_STYLE_ID` is literally "Standard".
  ctx.history.execute(new AddDimStyleCommand(ctx.drawing, { ...from, id: name, name }));
  useSettingsStore.getState().setDrafting({ dimStyle: name });
  // ⚠ The DRAWING too, not instead: settings stay the seed for a drawing that
  // has never been told otherwise, and this is what makes the drawing win from
  // now on. `hatchCommand` writes its current back at the same point.
  ctx.drawing.currentDimStyle = { styleId: name };
  ctx.echo(t("dim.echo.styleCreated", { name, from: from.name }));
}

/**
 * DIMSTYLE Sub — §8.3's per-dimension-type variations, and the section's last
 * `[OPEN]` closed.
 *
 * "Standard uses arrowheads generally but dots for angular dimensions" is §8.3's
 * own example and the whole feature. **It re-enters `editDimStyle` with a TYPE**,
 * so the groups, the prompts and the validation are the same ones the style
 * itself is edited through — what a sub-style varies is exactly what a style
 * holds, and a second set of prompts would be a second chance to disagree with
 * §8.3's list of nineteen.
 *
 * ⚠ **The type is asked FIRST, before the group loop**, because it decides what
 * the prompts open at: a sub-style's rows show that type's values where it has
 * them and the style's elsewhere, which is what a dimension of that type draws
 * with today. Asking it afterwards would mean showing values for a type not yet
 * chosen.
 */
async function subDimStyle(
  ctx: CommandContext,
  styles: readonly DimStyle[],
  currentName: string,
): Promise<void> {
  const nameRes = await ctx.getString({
    prompt: t("dim.prompt.styleName", { current: currentName }),
    defaultValue: currentName,
    validate: (v) =>
      styles.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("dim.refuse.noSuchStyle", { name: v.trim() }),
  });
  if (nameRes.kind !== "string") return;
  const style = styles.find(
    (s) => s.name.toLowerCase() === nameRes.value.trim().toLowerCase(),
  )!;

  // §8.5–§8.11's types, as the drafter's words. `leader` is here because §8.11's
  // leader IS a dimension (`dimType: "leader"`) and a style that varies its
  // landing or its arrow without varying every other type is exactly the case
  // sub-styles exist for.
  const TYPES: Record<string, DimType> = {
    Linear: "linear",
    Aligned: "aligned",
    ANgular: "angular",
    Radial: "radial",
    Diameter: "diameter",
    Ordinate: "ordinate",
    leaDer: "leader",
  };
  const varied = Object.entries(TYPES)
    .filter(([, t]) => style.subStyles?.[t])
    .map(([w]) => w);
  ctx.echo(
    varied.length
      ? t("dimstyle.echo.varies", { name: style.name, types: varied.join(", ") })
      : t("dimstyle.echo.variesNothing", { name: style.name }),
  );

  const typeRes = await ctx.getString({
    prompt: t("dim.prompt.typeToVary"),
    keywords: Object.keys(TYPES),
    validate: (v) =>
      Object.keys(TYPES).some((w) => w.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("dim.validate.answer", { options: Object.keys(TYPES).join(", ") }),
  });
  if (typeRes.kind === "cancelled") return;
  const word = (typeRes.kind === "keyword" ? typeRes.keyword : typeRes.value).trim().toLowerCase();
  const hit = Object.entries(TYPES).find(([w]) => w.toLowerCase() === word);
  // ⚠ NOT reachable at runtime and a mutation replacing it survives: `validate`
  // above already refuses anything outside `TYPES` and re-prompts, so a word that
  // does not match never gets here. It stays because it is what NARROWS the type
  // — `find` returns `| undefined` and the call below needs a `DimType`. An
  // unreachable branch the type system requires is a different thing from dead
  // code, and deleting it would trade a guard for a cast.
  if (!hit) return;

  return editDimStyle(ctx, style.id, hit[1]);
}

/**
 * DIMSTYLE Set — which style new dimensions are drawn in (§8.3).
 *
 * The setting rather than the drawing, because it is a preference about what
 * comes NEXT: §8.8's annotation scale and §7.1's current layer are the same kind
 * of thing, and none of them changes an object that already exists.
 */
async function setDimStyle(ctx: CommandContext, styles: readonly DimStyle[]): Promise<void> {
  const res = await ctx.getString({
    prompt: t("dim.prompt.styleToSet"),
    validate: (v) =>
      styles.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("dim.refuse.noSuchStyle", { name: v.trim() }),
  });
  if (res.kind !== "string") return;
  const style = styles.find((s) => s.name.toLowerCase() === res.value.trim().toLowerCase())!;
  useSettingsStore.getState().setDrafting({ dimStyle: style.name });
  ctx.drawing.currentDimStyle = { styleId: style.name };
  ctx.echo(t("dim.echo.styleCurrent", { name: style.name }));
}

/**
 * DIMANGULAR (spec.md §8.6).
 *
 * Two input modes: pick two LINES, whose intersection is the vertex, or press
 * Enter to give three points — vertex first, then each leg. The three-point mode
 * exists for corners where no line physically exists, which is most of them once
 * geometry has been trimmed away.
 */
export const dimAngularCommand: CommandDef = {
  id: "annotate.dimangular",
  title: "Angular Dimension",
  aliases: ["dimangular", "dan", "dimang"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    const tol = associationTolerance();
    let vertex: Point;
    let leg1: Point;
    let leg2: Point;
    let refVertex: DimRef | undefined;
    let ref1: DimRef | undefined;
    let ref2: DimRef | undefined;

    // useExisting: false, deliberately. Noun-verb (spec.md §4.1) is right almost
    // everywhere, but this command needs two lines picked IN ORDER, and a
    // selection set has no order — a pre-selected object would silently become
    // "the first line", or reject the command outright if it were not a line.
    const first = await ctx.getSelection({
      prompt: t("dim.prompt.firstLine"),
      useExisting: false,
    });
    if (first.kind === "cancelled") return;

    if (first.ids.length) {
      const a = ctx.drawing.get(first.ids[0]);
      if (!a || a.type !== "line") {
        ctx.echo(t("dim.refuse.needLineOrThreePoints"), "error");
        return;
      }
      const second = await ctx.getSelection({
        prompt: t("dim.prompt.secondLine"),
        useExisting: false,
      });
      if (second.kind === "cancelled" || !second.ids.length) return;
      const b = ctx.drawing.get(second.ids[0]);
      if (!b || b.type !== "line") {
        ctx.echo(t("dim.refuse.needLineHere"), "error");
        return;
      }

      // The VIRTUAL intersection: lines that do not physically touch still yield
      // a vertex (§8.6). Parallel lines have none at any extension, so the
      // command stops rather than inventing a far-away one.
      const v = virtualVertex(a.a, a.b, b.a, b.b);
      if (!v) {
        ctx.echo(t("dim.refuse.linesParallel"), "error");
        return;
      }
      vertex = v;
      // The FAR end of each line from the vertex defines its ray, which is what
      // makes the four quadrants reachable: picking the other half of a line
      // picks the opposite ray.
      leg1 = dist(v, a.a) >= dist(v, a.b) ? a.a : a.b;
      leg2 = dist(v, b.a) >= dist(v, b.b) ? b.a : b.b;
      ref1 = findRef(leg1, ctx.drawing.all(), tol) ?? undefined;
      ref2 = findRef(leg2, ctx.drawing.all(), tol) ?? undefined;
    } else {
      const v = await ctx.getPoint({ prompt: t("dim.prompt.angleVertex") });
      if (v.kind !== "point") return;
      vertex = v.point;
      refVertex = findRef(vertex, ctx.drawing.all(), tol) ?? undefined;

      const p1 = await ctx.getPoint({
        prompt: t("dim.prompt.angleFirst"),
        basePoint: vertex,
        onPreview: (p, ghost) => ghost.line(vertex, p),
      });
      if (p1.kind !== "point") return;
      leg1 = p1.point;
      ref1 = findRef(leg1, ctx.drawing.all(), tol) ?? undefined;

      const p2 = await ctx.getPoint({
        prompt: t("dim.prompt.angleSecond"),
        basePoint: vertex,
        onPreview: (p, ghost) => {
          ghost.line(vertex, leg1);
          ghost.line(vertex, p);
        },
      });
      if (p2.kind !== "point") return;
      leg2 = p2.point;
      ref2 = findRef(leg2, ctx.drawing.all(), tol) ?? undefined;
    }

    const styleId = currentDimStyleId(ctx.drawing);
    const placement = await ctx.getPoint({
      prompt: t("dim.prompt.arcLocation"),
      basePoint: vertex,
      onPreview: (p, ghost) => {
        const preview = buildAngular(PREVIEW_ID, ctx, vertex, leg1, leg2, p, styleId, {});
        previewGhost(ctx, preview, styleId, ghost);
      },
    });
    if (placement.kind !== "point") return;

    const dim = buildAngular(
      ctx.nextId(),
      ctx,
      vertex,
      leg1,
      leg2,
      placement.point,
      styleId,
      { ref1, ref2, refVertex },
    );
    ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), "Angular dimension");
    ctx.echo(t("dim.echo.angle", { value: fmtAng(dim.measurement) }));
  },
};

function buildAngular(
  id: string,
  ctx: CommandContext,
  vertex: Point,
  leg1: Point,
  leg2: Point,
  placement: Point,
  styleId: string,
  refs: { ref1?: DimRef; ref2?: DimRef; refVertex?: DimRef },
): DimensionEntity {
  const fields = makeDimensionFields("angular", leg1, leg2, placement, {
    vertex,
    styleId,
    ...refs,
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureDimension(fields),
  };
}

/**
 * DIMRADIUS and DIMDIAMETER (spec.md §8.7).
 *
 * Selection is RESTRICTED to curves — picking a straight line is rejected rather
 * than silently measuring something else.
 */
async function runRadial(ctx: CommandContext, dimType: DimType): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("dim.prompt.selectArcOrCircle"), useExisting: true });
  if (sel.kind === "cancelled" || !sel.ids.length) return;

  const target = ctx.drawing.get(sel.ids[0]);
  if (!target || (target.type !== "circle" && target.type !== "arc")) {
    // §8.7: straight geometry has no radius, and reporting that beats measuring
    // some incidental distance and calling it one.
    ctx.echo(t("dim.refuse.needArcOrCircle"), "error");
    return;
  }

  const center = { ...target.center };
  const radius = target.radius;
  const styleId = currentDimStyleId(ctx.drawing);
  // The dimension follows the curve as it moves and resizes by binding to its
  // CENTRE grip — which `centerGripIndex` knows is grip 0 on a circle and grip 3
  // on an arc. This said "grip 0 for both" and was measured wrong: on an arc the
  // vertex jumped from the centre to the start point, the full radius, on the
  // first recompute after the dimension was added.
  const gripIndex = centerGripIndex(target);
  const refVertex: DimRef | undefined =
    gripIndex === null ? undefined : { entityId: target.id, gripIndex };

  const placement = await ctx.getPoint({
    prompt: t("dim.prompt.lineLocationPlain"),
    basePoint: center,
    onPreview: (p, ghost) => {
      const preview = buildRadial(PREVIEW_ID, ctx, dimType, center, radius, p, styleId, refVertex);
      previewGhost(ctx, preview, styleId, ghost);
    },
  });
  if (placement.kind !== "point") return;

  const dim = buildRadial(
    ctx.nextId(),
    ctx,
    dimType,
    center,
    radius,
    placement.point,
    styleId,
    refVertex,
  );
  ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), dimType === "diameter" ? "Diameter dimension" : "Radius dimension");
  // ⚠ TWO keys: *Diameter* / *Radius* is the SUBJECT, and a language where it
  // agrees cannot fill one sentence with both (rule 1).
  ctx.echo(
    dimType === "diameter"
      ? t("dim.echo.diameter", { value: fmtLen(dim.measurement) })
      : t("dim.echo.radius", { value: fmtLen(dim.measurement) }),
  );
}

function buildRadial(
  id: string,
  ctx: CommandContext,
  dimType: DimType,
  center: Point,
  radius: number,
  placement: Point,
  styleId: string,
  /**
   * Absent when the target has no centre grip to bind to — which `runRadial`'s
   * own refusal already rules out, so widening this is not a new case to handle
   * but a promise not to assert one away: a `!` here would be a claim about that
   * refusal, made in a file that cannot see it change.
   */
  refVertex: DimRef | undefined,
): DimensionEntity {
  // `origin1` is a point ON the curve, which is where the radius is read from.
  // Storing it rather than the number is what lets the dimension keep reporting
  // its last measurement once the curve is gone.
  const angle = Math.atan2(placement.y - center.y, placement.x - center.x);
  const onCurve = {
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
  };
  const fields = makeDimensionFields(dimType, onCurve, onCurve, placement, {
    vertex: center,
    styleId,
    refVertex,
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureDimension(fields),
  };
}

/** Draw a whole dimension into the ghost buffer, for placement previews. */
function previewGhost(
  ctx: CommandContext,
  preview: DimensionEntity,
  styleId: string,
  ghost: GhostBuffer,
): void {
  // ⚠ The PREVIEW resolves through the same three layers the committed
  // dimension will (§8.3), or a style that varies angular dimensions would ghost
  // one shape and commit another — the placement judgement §8.5 asks the preview
  // to support is exactly the thing that would then be made against the wrong
  // picture. No entity overrides yet: it is not an entity until it commits.
  // ⚠ fix/109: and through the CURRENT overrides, when this is the current
  //   style — the commit stamps them on (`withCurrentDimOverrides`), so a ghost
  //   without them would show text the dimension will not have.
  const style = resolveDimStyle(
    ctx.drawing.dimStyle(styleId),
    styleId === currentDimStyleId(ctx.drawing) ? ctx.drawing.currentDimStyle.overrides : undefined,
    preview.dimType,
  );
  const formatted =
    preview.dimType === "angular"
      ? fmtAng(preview.measurement)
      : fmtLen(preview.measurement);
  const g = dimensionGeometry(preview, style, formatted);
  if (!g) return;
  for (const [a, b] of [...g.extensions, ...g.dimLine, ...g.centerMark]) ghost.line(a, b);
  for (const arc of g.dimArcs) ghost.arc(arc);
  for (const arrow of g.arrows) ghost.marker(arrow.at);
}

export const dimRadiusCommand: CommandDef = {
  id: "annotate.dimradius",
  title: "Radius Dimension",
  aliases: ["dimradius", "dra", "dimrad"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runRadial(ctx, "radial");
  },
};

export const dimDiameterCommand: CommandDef = {
  id: "annotate.dimdiameter",
  title: "Diameter Dimension",
  aliases: ["dimdiameter", "ddi", "dimdia"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runRadial(ctx, "diameter");
  },
};

/**
 * DIMORDINATE (spec.md §8.9).
 *
 * Two picks — the feature point, then where the label goes — and the second one
 * chooses the axis as well as the position, exactly as §8.5's placement drag
 * chooses a linear dimension's. That is the whole interaction, and it is what
 * makes ordinate dimensioning fast enough to be worth having: a setting-out
 * drawing has thirty of these and none of them should ask a question.
 *
 * **The DATUM is captured here and stored on the entity.** §16.3 makes changing
 * the UCS a change to what a typed coordinate MEANS and never to what is stored,
 * so a dimension that re-read the current frame would report a different number
 * every time the drafter moved it — a dimension lying about a drawing nobody
 * edited. Captured, a drawing dimensioned from two datums is expressible, which
 * is a thing setting-out drawings routinely do.
 */
async function runOrdinate(ctx: CommandContext): Promise<void> {
  const tol = associationTolerance();
  const styleId = currentDimStyleId(ctx.drawing);

  const first = await ctx.getPoint({ prompt: t("dim.prompt.featureLocation") });
  if (first.kind !== "point") return;
  const feature = first.point;
  const ref1 = findRef(feature, ctx.drawing.all(), tol) ?? undefined;

  // The datum, in the plan coordinates every stored point uses. Read ONCE.
  const u = ctx.drawing.ucs.current;
  const datum: Point = { x: u.origin.x, y: u.origin.y };

  let textOverride: string | undefined;
  /** Set by Xdatum/Ydatum; absent means the leader drag chooses (§8.9). */
  let forced: "horizontal" | "vertical" | undefined;
  for (;;) {
    const placement = await ctx.getPoint({
      // ⚠ THREE keys, not one with an optional parenthetical — rule 3. The
      // axis letters are typed vocabulary (`Xdatum`/`Ydatum`) and stay canonical.
      prompt: forced
        ? forced === "vertical"
          ? t("dim.prompt.leaderEndY", { axis: "Y" })
          : t("dim.prompt.leaderEndX", { axis: "X" })
        : t("dim.prompt.leaderEndFree"),
      keywords: ["Text", "Xdatum", "Ydatum"],
      basePoint: feature,
      onPreview: (p, ghost) => {
        previewGhost(
          ctx,
          buildOrdinate(PREVIEW_ID, ctx, feature, datum, p, styleId, textOverride, forced),
          styleId,
          ghost,
        );
      },
    });
    if (placement.kind === "cancelled") return;

    if (placement.kind === "keyword") {
      if (placement.keyword === "Text") {
        const res = await ctx.getString({
          prompt: t("dim.prompt.textPlain", { token: "<>" }),
          defaultValue: "<>",
        });
        if (res.kind === "string") textOverride = res.value;
        continue;
      }
      // Xdatum / Ydatum FORCE the axis the drag would otherwise choose. Offered
      // because the gesture is ambiguous at exactly 45° and, more usefully,
      // because a drafter building a column of X ordinates wants every one of
      // them to be an X ordinate whatever their hand did.
      forced = placement.keyword === "Xdatum" ? "horizontal" : "vertical";
      continue;
    }

    const dim = buildOrdinate(
      ctx.nextId(),
      ctx,
      feature,
      datum,
      placement.point,
      styleId,
      textOverride,
      forced,
      ref1,
    );
    ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), "Ordinate dimension");
    ctx.echo(
      t(dim.axis === "vertical" ? "dim.echo.ordinateY" : "dim.echo.ordinateX", {
        value: fmtLen(dim.measurement),
      }),
    );
    return;
  }
}

function buildOrdinate(
  id: string,
  ctx: CommandContext,
  feature: Point,
  datum: Point,
  placement: Point,
  styleId: string,
  textOverride: string | undefined,
  forced?: "horizontal" | "vertical",
  ref1?: DimRef,
): DimensionEntity {
  const fields = makeDimensionFields("ordinate", feature, datum, placement, {
    styleId,
    textOverride,
    // The drag chooses unless the drafter said otherwise, which is §8.9's rule
    // with its one escape hatch.
    axis: forced ?? ordinateAxis(feature, placement),
    ...(ref1 ? { ref1 } : {}),
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureDimension(fields),
  };
}

/**
 * DIMARC (spec.md §8.14) — how far it is ALONG a curved wall, not across it.
 *
 * ⚠⚠ **Placement sets the RADIUS and must not be able to change the MEASUREMENT.**
 * `measureArcLength` shares `sweepContaining` with `measureAngular`, which reads
 * `linePoint` to decide which of the two sweeps between the origins it is looking
 * at — the minor arc or the major one. That is right for DIMANGULAR, where the
 * picks are two legs and the drafter genuinely chooses which angle is meant. Here
 * the sweep is not theirs to choose: it is the arc entity's own, already drawn.
 *
 * So the pick is projected onto the ray through the arc's MIDPOINT, keeping its
 * distance from the centre and taking its direction from the geometry. The
 * drafter slides the dimension in and out; they cannot drag it round to the far
 * side and silently be given the complementary arc's length instead. The mid
 * direction lies inside the sweep for a major arc as well as a minor one, so this
 * holds for arcs over 180 degrees too.
 *
 * ⚠ It REFUSES a circle, which has no two ends to measure between, with its own
 * sentence rather than §8.7's — that one names a radius and a diameter, neither
 * of which the drafter asked for.
 */
async function runArcLength(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({
    prompt: t("dim.prompt.selectArcForLength"),
    useExisting: true,
  });
  if (sel.kind === "cancelled" || !sel.ids.length) return;

  const target = ctx.drawing.get(sel.ids[0]);
  if (!target || target.type !== "arc") {
    ctx.echo(t("dim.refuse.arcLengthNeedsArc"), "error");
    return;
  }

  const styleId = currentDimStyleId(ctx.drawing);
  const mid = arcMidpoint(arcOf(target));

  const placement = await ctx.getPoint({
    prompt: t("dim.prompt.lineLocationPlain"),
    basePoint: mid,
    onPreview: (p, ghost) =>
      previewGhost(ctx, buildArcLength(PREVIEW_ID, ctx, target, styleId, p), styleId, ghost),
  });
  if (placement.kind !== "point") return;

  const dim = buildArcLength(ctx.nextId(), ctx, target, styleId, placement.point);
  ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), "Arc length dimension");
  ctx.echo(t("dim.echo.arcLength", { value: fmtLen(dim.measurement) }));
}

/**
 * §8.14's dimension for one arc and one placement pick.
 *
 * ⚠⚠ **Module-level and EXPORTED for the same reason `buildRadial` is one, and a
 * mutation run is what showed the reason applies here.** Setting `measurement` to
 * a constant 0 killed nothing: the Drawing's derive pass recomputes it, and so it
 * overwrites the origins from `ref1`/`ref2` too. Everything this function decides
 * is corrected the moment the entity is added — everything except the PREVIEW,
 * which never goes near the Drawing and whose ghost label is
 * `fmtLen(preview.measurement)`. The number the drafter reads while dragging is
 * this function's alone, and while it was a closure nothing could test it.
 */
export function buildArcLength(
  id: string,
  ctx: CommandContext,
  target: ArcEntity,
  styleId: string,
  at: Point,
): DimensionEntity {
  const arc = arcOf(target);
  const centre = { ...target.center };
  const mid = arcMidpoint(arc);
  const midAngle = Math.atan2(mid.y - centre.y, mid.x - centre.x);

  // The pick keeps its DISTANCE from the centre and takes its DIRECTION from the
  // geometry, so sliding the dimension in and out is all placement can do.
  const r = Math.hypot(at.x - centre.x, at.y - centre.y);
  const linePoint = {
    x: centre.x + r * Math.cos(midAngle),
    y: centre.y + r * Math.sin(midAngle),
  };

  // The centre grip, whichever index that is on this type — grip 0 is an arc's
  // START, and saying so in two commands cost a release.
  const centreGrip = centerGripIndex(target);
  const fields = makeDimensionFields("arclength", arcStart(arc), arcEnd(arc), linePoint, {
    vertex: centre,
    styleId,
    ref1: { entityId: target.id, gripIndex: 0 },
    ref2: { entityId: target.id, gripIndex: 2 },
    ...(centreGrip === null ? {} : { refVertex: { entityId: target.id, gripIndex: centreGrip } }),
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureArcLength(fields),
  };
}

export const dimArcCommand: CommandDef = {
  id: "annotate.dimarc",
  title: "Arc Length Dimension",
  aliases: ["dimarc", "dar"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runArcLength(ctx);
  },
};

/**
 * DIMJOGGED (spec.md §8.15) — the radius of a curve whose centre is off the
 * sheet.
 *
 * Three picks: the curve, a CENTRE OVERRIDE standing in for the real centre, and
 * where the text goes.
 *
 * ⚠⚠ **The override cannot change the measurement**, and that is the whole
 * design. `vertex` stays the TRUE centre and `origin1` a point genuinely on the
 * curve, so `measureRadial` returns the real radius; the override lives in
 * `origin2` and is read only by the geometry. A drafter can put it anywhere at
 * all and the number is still the number.
 *
 * ⚠ The arrow lands along the ray from the TRUE centre through the text, not
 * along the leader from the override. That keeps it radial — perpendicular to
 * the curve — which is what makes the picture read as a radius rather than as a
 * leader that happens to touch. The leader from the override to that point is
 * the fiction, and it is drawn with a kink to say so.
 */
async function runJogged(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({
    prompt: t("dim.prompt.selectArcOrCircle"),
    useExisting: true,
  });
  if (sel.kind === "cancelled" || !sel.ids.length) return;

  const target = ctx.drawing.get(sel.ids[0]);
  if (!target || (target.type !== "circle" && target.type !== "arc")) {
    // ⚠ §8.7's sentence, and SHARED on purpose: the restriction really is the
    // same one — an arc or a circle — and this command names a radius, which is
    // what that sentence names. §8.13's pair have their own because theirs names
    // a radius and a diameter to a drafter who asked for a centre mark.
    ctx.echo(t("dim.refuse.needArcOrCircle"), "error");
    return;
  }

  const styleId = currentDimStyleId(ctx.drawing);
  const centre = { ...target.center };

  const override = await ctx.getPoint({
    prompt: t("dim.prompt.centerOverride"),
    basePoint: centre,
  });
  if (override.kind !== "point") return;

  const placement = await ctx.getPoint({
    prompt: t("dim.prompt.lineLocationPlain"),
    basePoint: override.point,
    onPreview: (p, ghost) =>
      previewGhost(
        ctx,
        buildJogged(PREVIEW_ID, ctx, target, styleId, override.point, p),
        styleId,
        ghost,
      ),
  });
  if (placement.kind !== "point") return;

  const dim = buildJogged(ctx.nextId(), ctx, target, styleId, override.point, placement.point);
  ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), "Jogged radius dimension");
  ctx.echo(t("dim.echo.radius", { value: fmtLen(dim.measurement) }));
}

/**
 * §8.15's dimension for one curve, one centre override and one placement.
 *
 * ⚠ Module-level and exported for the reason `buildArcLength` is: the Drawing's
 * derive pass corrects the committed entity, so tests reading it back cannot see
 * what this decided — but the PREVIEW ghost never goes near a Drawing, and the
 * number a drafter reads while dragging is this function's alone.
 */
export function buildJogged(
  id: string,
  ctx: CommandContext,
  target: CircleEntity | ArcEntity,
  styleId: string,
  override: Point,
  placement: Point,
): DimensionEntity {
  const centre = { ...target.center };
  const radius = target.radius;

  // The ray from the TRUE centre through the placement, so the arrow sits on the
  // curve and points along a real radius. A placement on the centre has no
  // direction, and the override is the next best thing the drafter has told us.
  const from = dist(centre, placement) > 0 ? placement : override;
  const angle = Math.atan2(from.y - centre.y, from.x - centre.x);
  const onCurve = {
    x: centre.x + radius * Math.cos(angle),
    y: centre.y + radius * Math.sin(angle),
  };

  const gripIndex = centerGripIndex(target);
  const fields = makeDimensionFields("jogged", onCurve, { ...override }, placement, {
    vertex: centre,
    styleId,
    ...(gripIndex === null ? {} : { refVertex: { entityId: target.id, gripIndex } }),
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: measureRadial(fields),
  };
}

export const dimJoggedCommand: CommandDef = {
  id: "annotate.dimjogged",
  title: "Jogged Radius Dimension",
  aliases: ["dimjogged", "djo", "dimjog"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runJogged(ctx);
  },
};

export const dimOrdinateCommand: CommandDef = {
  id: "annotate.dimordinate",
  title: "Ordinate Dimension",
  aliases: ["dimordinate", "dor", "dimord"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runOrdinate(ctx);
  },
};

/**
 * LEADER / MLEADER (spec.md §8.11) — the last two of §15's twelve refusals, and
 * ONE command.
 *
 * §15's table lists two names because other CAD programs have two, and §8.2
 * already made this exact call for TEXT and MTEXT: one annotation, one command,
 * both spellings reaching it. Two spellings of one thing is what §0.1 strikes.
 *
 * **Two picks and a note.** The first is what it points AT — associated through
 * §8.4's `findRef`, so the arrow follows the wall it names — and the second is
 * where the note sits. Everything else about it is the dimension style's.
 */
async function runLeader(ctx: CommandContext): Promise<void> {
  const tol = associationTolerance();
  const styleId = currentDimStyleId(ctx.drawing);

  const first = await ctx.getPoint({ prompt: t("dim.prompt.leaderTarget") });
  if (first.kind !== "point") return;
  const arrow = first.point;
  // §8.4, unchanged: a leader is a dimension, so the arrow associates with the
  // geometry under it by the same mechanism a dimension's origin does.
  const ref1 = findRef(arrow, ctx.drawing.all(), tol) ?? undefined;

  const second = await ctx.getPoint({
    prompt: t("dim.prompt.leaderNoteAt"),
    basePoint: arrow,
    onPreview: (p, ghost) => {
      previewGhost(ctx, buildLeader(PREVIEW_ID, ctx, arrow, p, styleId, "Note"), styleId, ghost);
    },
  });
  if (second.kind !== "point") return;

  const note = await ctx.getString({
    // An EMPTY note is a legitimate leader (§8.11) — a bare pointer at a hatch
    // or a detail — so the prompt says so rather than leaving Enter to be
    // discovered as either a cancel or a blank.
    prompt: t("dim.prompt.leaderNoteText"),
    defaultValue: "",
  });
  if (note.kind !== "string") return;

  // ⚠ `ref1` passed through, and `tsc` is what caught it missing: without it the
  // leader is placed non-associative and §8.11's "the arrow follows what it
  // points at" is a sentence about nothing.
  const leader = buildLeader(
    ctx.nextId(),
    ctx,
    arrow,
    second.point,
    styleId,
    note.value,
    ref1,
  );
  ctx.commit(withCurrentDimOverrides(ctx.drawing, [leader]), "Leader");
  ctx.echo(
    note.value.trim()
      ? t("dim.echo.leaderWithNote", { note: note.value.trim() })
      : t("dim.echo.leaderNoNote"),
  );
}

function buildLeader(
  id: string,
  ctx: CommandContext,
  arrow: Point,
  bend: Point,
  styleId: string,
  note: string,
  ref1?: DimRef,
): DimensionEntity {
  const fields = makeDimensionFields("leader", arrow, bend, bend, {
    styleId,
    // The note IS the text override — a leader measures nothing, so there is no
    // measurement for it to override and no other field for it to live in.
    textOverride: note,
    ...(ref1 ? { ref1 } : {}),
  });
  return {
    id,
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...fields,
    measurement: 0,
  };
}

export const leaderCommand: CommandDef = {
  id: "annotate.leader",
  title: "Leader",
  // Both of §15's spellings, and both of its aliases. One command.
  aliases: ["leader", "le", "mleader", "mld"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.leader");
    return runLeader(ctx);
  },
};

/**
 * DIMCONTINUE and DIMBASELINE (spec.md §8.10).
 *
 * One implementation with a flag, for the same reason DIMLINEAR and DIMALIGNED
 * are: they differ in two lines — which end of the previous dimension the new
 * one starts from, and where its dimension line goes — and everything else,
 * including the loop, the inheritance and the refusals, is shared. Two commands
 * that shared none of it would drift.
 *
 * **CONTINUE** starts where the previous dimension ENDED and lays its dimension
 * line collinear with it, so a run reads as one chain. **BASELINE** starts where
 * the previous one STARTED and offsets its dimension line by the style's
 * baseline spacing, so the dimensions stack away from a shared origin.
 *
 * Both **loop** until Escape, which is most of what makes them worth having:
 * the case is always a run rather than one.
 */
async function runChain(ctx: CommandContext, mode: "continue" | "baseline"): Promise<void> {
  const tol = associationTolerance();

  let prev = lastChainable(ctx);
  if (typeof prev === "string") {
    ctx.echo(prev, "error");
    return;
  }

  let made = 0;
  for (;;) {
    const next = await ctx.getPoint({
      // Straight into the run, with no "is this the right one" step. Partly
      // because it is the conventional shape and partly for a reason of this project's
      // own: `getPoint` CANCELS on an empty Enter, so a confirm prompt whose
      // default is "yes" cannot be expressed here at all — the drafter's Enter
      // would end the command instead of accepting. Select is a keyword on the
      // loop, which also lets the source be changed mid-run.
      prompt:
        mode === "continue"
          ? t("dim.prompt.chainContinue")
          : t("dim.prompt.chainBaseline"),
      keywords: ["Select"],
      basePoint: mode === "continue" ? prev.origin2 : prev.origin1,
      onPreview: (p, ghost) => {
        previewGhost(ctx, chainedFrom(ctx, prev as DimensionEntity, p, mode, PREVIEW_ID), (prev as DimensionEntity).styleId, ghost);
      },
    });

    if (next.kind === "keyword") {
      const chosen = await selectChainSource(ctx);
      if (typeof chosen === "string") {
        ctx.echo(chosen, "error");
        continue;
      }
      if (chosen) prev = chosen;
      continue;
    }
    if (next.kind !== "point") {
      if (!made) ctx.echo(t("dim.echo.nothingAdded"));
      return;
    }

    const ref2 = findRef(next.point, ctx.drawing.all(), tol) ?? undefined;
    const dim = chainedFrom(ctx, prev, next.point, mode, ctx.nextId(), ref2);
    ctx.commit(withCurrentDimOverrides(ctx.drawing, [dim]), mode === "continue" ? "Continued dimension" : "Baseline dimension");
    ctx.echo(t("dim.echo.measured", { value: fmtLen(dim.measurement) }));
    made++;

    // CONTINUE chains from what it just made — that is what makes it a chain.
    // BASELINE keeps the ORIGINAL first origin so every dimension shares one
    // baseline, and carries the new line point forward so the next stacks one
    // spacing beyond this one rather than back on top of the first.
    prev =
      mode === "continue"
        ? dim
        : { ...prev, origin2: next.point, linePoint: dim.linePoint, measurement: dim.measurement };
  }
}

/**
 * The dimension a chain starts from: the last one placed.
 *
 * Returns the REASON as a string rather than null, because §8.10's refusals are
 * the useful part — "a radial dimension has no extension line to continue from"
 * tells a drafter what to do and "nothing happened" does not.
 */
function lastChainable(ctx: CommandContext): DimensionEntity | string {
  const all = [...ctx.drawing.all()].filter((e): e is DimensionEntity => e.type === "dimension");
  const last = [...ctx.drawing.lastCreated]
    .map((id) => ctx.drawing.get(id))
    .find((e): e is DimensionEntity => e?.type === "dimension");
  const chosen = last ?? all[all.length - 1];
  if (!chosen) {
    return t("dim.refuse.nothingToContinue");
  }
  return chainRefusal(chosen) ?? chosen;
}

/** §8.10's refusals, by name, or null when the dimension can head a chain. */
function chainRefusal(d: DimensionEntity): string | null {
  if (d.dimType === "linear" || d.dimType === "aligned") return null;
  if (d.dimType === "angular") {
    return t("dim.refuse.chainAngular");
  }
  // ⚠ The dimension TYPE is a parenthetical rather than a noun the sentence
  // agrees with — the rule from the entity-type slice, met here for a second
  // family of nouns (decided 2026-08-22).
  return t("dim.refuse.chainNoExtensionLine", { type: d.dimType });
}

/** §8.10's **Select**: name a different dimension to chain from. */
async function selectChainSource(ctx: CommandContext): Promise<DimensionEntity | string | null> {
  const sel = await ctx.getSelection({ prompt: t("dim.prompt.continueFrom") });
  if (sel.kind !== "selection") return null;
  const picked = sel.ids
    .map((id) => ctx.drawing.get(id))
    .find((e): e is DimensionEntity => e?.type === "dimension");
  if (!picked) return t("dim.refuse.notADimension");
  return chainRefusal(picked) ?? picked;
}

/**
 * The next dimension in a chain: the previous one with one end moved, and its
 * dimension line placed by the mode rather than by the drafter.
 *
 * TYPE and AXIS are inherited (§8.10) — a chain of mixed types is not a chain,
 * and being asked which one on every link is what makes drawing a run by hand
 * slow in the first place.
 */
function chainedFrom(
  ctx: CommandContext,
  prev: DimensionEntity,
  next: Point,
  mode: "continue" | "baseline",
  id: string,
  ref2?: DimRef,
): DimensionEntity {
  const from = mode === "continue" ? prev.origin2 : prev.origin1;
  const carriedRef = mode === "continue" ? prev.ref2 : prev.ref1;

  // COLLINEAR for a continue — the same dimension line, so the run reads as one.
  // OFFSET for a baseline, perpendicular to the measured span and away from the
  // geometry, so each new dimension clears the one below it.
  const linePoint =
    mode === "continue" ? { ...prev.linePoint } : offsetLinePoint(ctx, prev);

  const fields = makeDimensionFields(prev.dimType, from, next, linePoint, {
    styleId: prev.styleId,
    ...(prev.axis ? { axis: prev.axis } : {}),
    ...(carriedRef ? { ref1: carriedRef } : {}),
    ...(ref2 ? { ref2 } : {}),
  });
  return {
    id,
    layerId: prev.layerId,
    color: prev.color,
    linetype: prev.linetype,
    lineweight: prev.lineweight,
    ...fields,
    measurement: measureDimension(fields),
  };
}

/**
 * One baseline spacing further out (spec.md §8.10).
 *
 * The direction is the one the previous dimension LINE runs perpendicular to,
 * not the direction from the span's midpoint to the line point — and that
 * distinction is the whole of this function. A baseline stack's span GROWS with
 * every link, so a midpoint-derived direction swings a little further off
 * vertical each time and the stack fans out instead of marching.
 *
 * For a LINEAR dimension the direction comes from the AXIS rather than from the
 * span, because a horizontal dimension's line is horizontal even when its two
 * origins are not level — stacking perpendicular to a sloped span would drift
 * sideways off the sheet. An ALIGNED dimension's line IS the span, so its
 * perpendicular is the right answer there.
 */
function offsetLinePoint(ctx: CommandContext, prev: DimensionEntity): Point {
  // Through `dimStyleFor` rather than the raw style, so an ANNOTATIVE stack
  // spaces at its displayed size (§8.8) instead of its paper size.
  const spacing = ctx.drawing.dimStyleFor(prev).baselineSpacing;

  let nx: number;
  let ny: number;
  if (prev.dimType === "linear") {
    // The axis names the delta measured, so the dimension line runs along that
    // axis and the stack marches across it.
    const horizontal = prev.axis !== "vertical";
    nx = horizontal ? 0 : 1;
    ny = horizontal ? 1 : 0;
  } else {
    const dx = prev.origin2.x - prev.origin1.x;
    const dy = prev.origin2.y - prev.origin1.y;
    const len = Math.hypot(dx, dy);
    // A zero-length span has no perpendicular; stacking upward is the one answer
    // that is not arbitrary, since that is where §8.5 puts a horizontal
    // dimension by default.
    if (len < 1e-9) return { x: prev.linePoint.x, y: prev.linePoint.y + spacing };
    nx = -dy / len;
    ny = dx / len;
  }

  // Which SIDE — the one the drafter already put the first dimension line on, so
  // a stack grows the way it was started rather than toward a fixed side of the
  // world.
  const side = (prev.linePoint.x - prev.origin1.x) * nx + (prev.linePoint.y - prev.origin1.y) * ny;
  const sign = side < 0 ? -1 : 1;
  return {
    x: prev.linePoint.x + nx * spacing * sign,
    y: prev.linePoint.y + ny * spacing * sign,
  };
}

export const dimContinueCommand: CommandDef = {
  id: "annotate.dimcontinue",
  title: "Continued Dimension",
  aliases: ["dimcontinue", "dco", "dimcont"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runChain(ctx, "continue");
  },
};

export const dimBaselineCommand: CommandDef = {
  id: "annotate.dimbaseline",
  title: "Baseline Dimension",
  aliases: ["dimbaseline", "dba", "dimbase"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runChain(ctx, "baseline");
  },
};

/**
 * CENTERMARK and CENTERLINE (spec.md §8.13).
 *
 * Mechanical drafting furniture: the cross at a hole's centre, and the line down
 * the middle of a slot. Both are a KIND OF DIMENSION rather than an entity type,
 * which is §8.11's decision taken again — so the style, associativity, the
 * renderer, the plot, the DXF export, properties, grips and annotative scaling
 * all work already and neither command has to know it.
 */

/**
 * CENTERMARK — the cross at a circle's or arc's centre.
 *
 * ⚠⚠ **The RESTRICTION is §8.7's, verbatim. The MESSAGE is not**, and the first
 * build shared both. Driving it found why that was wrong: CENTERMARK refused a
 * line by saying *"A radius or diameter needs an arc or a circle"* — naming two
 * commands the drafter had not run. Identical English is not one concept; the
 * rule is shared and the sentence names its own subject.
 *
 * ⚠ **`refVertex` at the CENTRE grip, exactly as `runRadial` does** — so the
 * mark follows the curve as it moves and resizes through the mechanism that
 * already exists. Both said "grip 0", which is the centre of a circle and the
 * START of an arc; `centerGripIndex` is now the one place that knows which.
 */
async function runCenterMark(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({
    prompt: t("dim.prompt.selectArcOrCircle"),
    useExisting: true,
  });
  if (sel.kind === "cancelled" || !sel.ids.length) return;

  const target = ctx.drawing.get(sel.ids[0]);
  if (!target || (target.type !== "circle" && target.type !== "arc")) {
    ctx.echo(t("dim.refuse.centerMarkNeedsArcOrCircle"), "error");
    return;
  }

  const styleId = currentDimStyleId(ctx.drawing);
  const style = resolveDimStyle(ctx.drawing.dimStyle(styleId), undefined, "centermark");
  // ⚠ REFUSED rather than committed, when the style's mark size is zero. §8.13
  // makes zero mean "no centre mark" wherever it is read, so committing here
  // would put an entity in the drawing that can be selected, moved and plotted
  // while drawing nothing — silently lossy, and indistinguishable from a command
  // that did not run.
  if (!(style.centerMarkSize > 0)) {
    ctx.echo(t("dim.refuse.centerMarkSizeZero"), "error");
    return;
  }

  const centre = { ...target.center };
  const gripIndex = centerGripIndex(target);
  const fields = makeDimensionFields("centermark", centre, centre, centre, {
    vertex: centre,
    styleId,
    refVertex: gripIndex === null ? undefined : { entityId: target.id, gripIndex },
  });
  ctx.commit(
    withCurrentDimOverrides(ctx.drawing, [
      {
        id: ctx.nextId(),
        layerId: ctx.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...fields,
        measurement: 0,
      },
    ]),
    "Center mark",
  );
  ctx.echo(t("dim.echo.centerMarkPlaced"));
}

/**
 * CENTERLINE — the centreline between two straight lines.
 *
 * Two picks rather than one selection, because the two spans are ORDERED inputs
 * to a construction rather than a set: a selection prompt would let a window
 * catch three lines and leave the command guessing which pair was meant.
 *
 * ⚠ **The same line twice is refused**, with the reason. A line's centreline
 * against itself is the line, and drawing it would be a command that appears to
 * work and produces nothing a drafter can see.
 */
async function runCenterLine(ctx: CommandContext): Promise<void> {
  const first = await pickLine(ctx, t("dim.prompt.centerLineFirst"));
  if (!first) return;
  const second = await pickLine(ctx, t("dim.prompt.centerLineSecond"));
  if (!second) return;

  if (first.id === second.id) {
    ctx.echo(t("dim.refuse.centerLineSameLine"), "error");
    return;
  }

  const styleId = currentDimStyleId(ctx.drawing);
  const style = resolveDimStyle(ctx.drawing.dimStyle(styleId), undefined, "centerline");
  const line = centerLineBetween(
    { a: first.a, b: first.b },
    { a: second.a, b: second.b },
    style.extensionOvershoot,
  );
  // Parallel-but-opposed spans whose directions cancel: a degenerate input, and
  // `centerLineBetween` says so rather than returning a shape nobody chose.
  if (!line) {
    ctx.echo(t("dim.refuse.centerLineDegenerate"), "error");
    return;
  }

  // ⚠ Grip 1 is the line's MIDPOINT. The index is unused by this kind — the
  // recompute reads the whole entity (§8.13) — but if anything ever reads it
  // generically the midpoint is the least wrong point to hand back.
  const fields = makeDimensionFields("centerline", line[0], line[1], line[0], {
    styleId,
    ref1: { entityId: first.id, gripIndex: 1 },
    ref2: { entityId: second.id, gripIndex: 1 },
  });
  ctx.commit(
    withCurrentDimOverrides(ctx.drawing, [
      {
        id: ctx.nextId(),
        layerId: ctx.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...fields,
        measurement: 0,
      },
    ]),
    "Center line",
  );
  ctx.echo(t("dim.echo.centerLinePlaced"));
}

/** One pick that must land on a line, or a refusal that says what was wanted. */
async function pickLine(ctx: CommandContext, prompt: string): Promise<LineEntity | null> {
  const sel = await ctx.getSelection({ prompt, useExisting: false });
  if (sel.kind !== "selection" || !sel.ids.length) return null;
  const e = ctx.drawing.get(sel.ids[0]);
  if (!e || e.type !== "line") {
    ctx.echo(t("dim.refuse.needLine"), "error");
    return null;
  }
  return e;
}

export const centerMarkCommand: CommandDef = {
  id: "annotate.centermark",
  title: "Center Mark",
  aliases: ["centermark", "dimcenter"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runCenterMark(ctx);
  },
};

export const centerLineCommand: CommandDef = {
  id: "annotate.centerline",
  title: "Center Line",
  aliases: ["centerline", "cl"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runCenterLine(ctx);
  },
};

/**
 * The points a QUICK dimension measures to.
 *
 * ⚠⚠ **NOT `gripPoints`, and that is the whole reason this function exists.**
 * `gripPoints` returns the handles a drafter can DRAG — for a line that is
 * `[a, midpoint, b]`, and a quick dimension to the midpoint of every wall is
 * nothing anybody wants. **A drag handle and a measurable feature are different
 * sets that happen to overlap**, and reaching for the one that already exists
 * would have produced a run of dimensions at twice the density with every
 * second one meaningless.
 *
 * ⚠ A circle and an arc contribute their CENTRE rather than their extremes: a
 * row of dimensions across a wall with columns in it is measuring where the
 * columns ARE, not how wide they are. That is `QDIM`'s own convention, in other
 * CAD programs as here.
 *
 * ⚠ Anything with no natural measurable point contributes NOTHING rather than
 * an approximation — a hatch's boundary or a text's insertion point in a
 * dimension run would be a position the drafter did not choose.
 */
function qdimPoints(e: Entity): Point[] {
  switch (e.type) {
    case "line":
      return [e.a, e.b];
    case "point":
      return [e.at];
    case "circle":
    case "arc":
      return [e.center];
    case "polyline":
      return e.vertices.map((v: { x: number; y: number }) => ({ x: v.x, y: v.y }));
    default:
      return [];
  }
}

/**
 * §6.10's QDIM — a row of dimensions from one selection.
 *
 * ⚠⚠ **It authors nothing new.** Every dimension it emits is the one
 * `DIMLINEAR` makes, through the same `build`, with the same style and the same
 * associativity fields — *this is orchestration over primitives that already
 * exist*, which is why it is an afternoon and `TOLERANCE` is not.
 *
 * ⚠ **The run's AXIS is derived from the selection rather than asked for.** The
 * points are spread further in one ordinate than the other, and that is the
 * direction a drafter is dimensioning along; asking would be a question whose
 * answer is already on screen. **A tie goes to horizontal**, which is arbitrary
 * and stated rather than silent.
 *
 * ⚠ Continuous and Baseline differ by one line — consecutive pairs against
 * first-to-each — so both ship rather than one shipping and the other becoming
 * a row in a gap table.
 */
async function runQdim(ctx: CommandContext): Promise<void> {
  const sel = await ctx.getSelection({ prompt: t("prompt.selectObjects"), useExisting: true });
  if (sel.kind !== "selection") return;

  const points = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined)
    .flatMap(qdimPoints);

  if (points.length < 2) {
    ctx.echo(t("dim.refuse.qdimNoFeatures"), "error");
    return;
  }

  // ⚠ The wider spread is the run direction. Measured rather than asked.
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const horizontal = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const along = (p: Point) => (horizontal ? p.x : p.y);

  /**
   * ⚠⚠ **Deduped on the RUN ordinate, not on the point.** Two endpoints that
   * share an x are one station in a horizontal run — a wall corner and the
   * bottom of the same wall are the same measurement — and dimensioning both
   * would emit a zero-length dimension between them. **The tolerance is
   * `associationTolerance()`, the same one associativity uses**, rather than a
   * second constant meaning the same thing.
   */
  const tol = associationTolerance();
  const stations: Point[] = [];
  for (const p of [...points].sort((a, b) => along(a) - along(b))) {
    const last = stations[stations.length - 1];
    if (!last || Math.abs(along(p) - along(last)) > tol) stations.push(p);
  }

  if (stations.length < 2) {
    ctx.echo(t("dim.refuse.qdimNoFeatures"), "error");
    return;
  }

  const mode = await ctx.getValue({
    // ⚠ The prompt carries {current} because every dim.prompt with a default
    // does — styleName, textStyle, textHeight, angularText all end <{current}>.
    // A prompt that hides its default makes a drafter press Enter to find out
    // what they just agreed to.
    prompt: t("dim.prompt.qdimMode", { current: "Continuous" }),
    keywords: ["Continuous", "Baseline"],
  });
  if (mode.kind === "cancelled") return;
  const baseline = mode.kind === "keyword" && mode.keyword === "Baseline";

  const at = await ctx.getPoint({ prompt: t("dim.prompt.lineLocationPlain") });
  if (at.kind !== "point") return;

  const styleId = currentDimStyleId(ctx.drawing);
  const dims: Entity[] = [];
  const axis = horizontal ? "horizontal" : "vertical";
  for (let i = 1; i < stations.length; i++) {
    // ⚠ Baseline measures every station from the FIRST; continuous measures each
    // from its predecessor. One index apart, and the difference a drafter sees
    // is a stack of dimensions against a row of them.
    const from = baseline ? stations[0] : stations[i - 1];
    dims.push(build(ctx.drawing.nextId(), ctx, "linear", from, stations[i], at.point, styleId, undefined, { axis }));
  }

  // ⚠ ONE commit, so one Undo takes the whole run back. A drafter who asked for
  // eleven dimensions and wants none of them should not press Undo eleven times.
  ctx.commit(withCurrentDimOverrides(ctx.drawing, dims), baseline ? "Quick baseline dimensions" : "Quick dimensions");
}

export const qdimCommand: CommandDef = {
  id: "annotate.qdim",
  title: "Quick Dimension",
  aliases: ["qdim"],
  run: (ctx) => {
    noteTiltedPlane(ctx, "plane.thing.dimension");
    return runQdim(ctx);
  },
};
