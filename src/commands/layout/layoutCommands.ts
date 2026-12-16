import { DEFAULT_APPEARANCE, flatten, type Entity, type ViewportEntity } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import {
  allPaperNames,
  loopArea,
  MODEL_SPACE,
  defaultSheetName,
  paperSizeIn,
  paperStockByName,
  formatScale,
  makeViewportFields,
  parseScale,
} from "../../engine/scene/layout";
import { PRESET_VIEWS, presetLabel, type PresetView } from "../../engine/render3d/views";
import type { Layer } from "../../engine/scene/layer";
import {
  overrideFor,
  withOverride,
  type LayerOverride,
} from "../../engine/scene/vpOverride";
import { plotStyleNote, viewportViewOf } from "../../engine/render/viewportProjection";
import { bus } from "../../ipc/bus";
import {
  arrangeViewports,
  printableArea,
  THREE_ARRANGEMENTS,
  TWO_ARRANGEMENTS,
  type PaperRect,
  type ViewportArrangement,
} from "../../engine/scene/viewportArrangement";
import { matchKeyword } from "../coords";
import { sheetMargins } from "../../engine/scene/plotPresets";
import { addNamedSheet, removeSheet, setSpace } from "./spaces";
import { fmtLen } from "../format";
import { t, tPlural } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { isTiltedUcs, planeToPlan } from "../../engine/scene/ucs";
import type { Point } from "../../engine/geometry/vec";
import {
  activatableViewports,
  blocked,
  needsActivatableViewport,
  needsActivation,
  needsPaperSpace,
} from "../availability";

/**
 * LAYOUT, MVIEW and VPSCALE (spec.md §9).
 *
 * Layout tabs, a viewport to look into the model, and the scale that viewport
 * plots at. The scale is the load-bearing one: it is what makes a sheet mean
 * anything, and what annotative scaling (§8.8) and PSLTSCALE (§7.2) both read.
 */

export const layoutCommand: CommandDef = {
  id: "layout.manage",
  title: "Layout",
  aliases: ["layout", "lo"],

  async run(ctx) {
    const layouts = ctx.drawing.layouts();
    // ⚠ `Model` is the typed name of model space — the drafter answers `Model`
    // at the prompt below — so it is substituted and stays canonical.
    ctx.echo(
      layouts.length
        ? t("layout.echo.layoutList", {
            model: "Model",
            names: layouts.map((l) => l.name).join(", "),
          })
        : t("layout.echo.layoutsNone", { model: "Model" }),
    );

    const action = await ctx.getString({
      prompt: t("layout.prompt.action", { current: "Set" }),
      keywords: ["New", "Set", "Delete", "Fit"],
      defaultValue: "Set",
    });
    if (action.kind === "cancelled") return;
    const verb = action.kind === "keyword" ? action.keyword : action.value.trim();

    if (/^f/i.test(verb)) {
      await layoutFittedToModel(ctx);
      return;
    }

    if (/^n/i.test(verb)) {
      const nameRes = await ctx.getString({
        prompt: t("layout.prompt.newName"),
        validate: (v) =>
          !v.trim()
            ? t("layout.validate.needsName")
            : ctx.drawing.layoutByName(v)
              ? t("layout.validate.nameTaken", { name: v.trim() })
              : null,
      });
      if (nameRes.kind !== "string") return;

      const sizes = allPaperNames();
      ctx.echo(t("layout.echo.sheetSizes", { sizes: sizes.join(", ") }));
      // ⚠ The default a sheet nobody chose gets — ISO A1 on a metric drawing,
      // ARCH-D otherwise (`DEFAULT_SHEET_PAPER`, ruled 2026-10-21) — so Enter
      // here makes the sheet the `+` and a new drawing would.
      const offered = defaultSheetName(useSettingsStore.getState().units.baseUnit);
      const sizeRes = await ctx.getString({
        prompt: t("layout.prompt.sheetSizeNew", { current: offered }),
        defaultValue: offered,
        validate: (v) =>
          sizes.some((k) => k.toLowerCase() === v.trim().toLowerCase())
            ? null
            : t("layout.validate.oneOf", { options: sizes.join(", ") }),
      });
      if (sizeRes.kind !== "string") return;
      const key = sizes.find((k) => k.toLowerCase() === sizeRes.value.trim().toLowerCase())!;

      // Through `addNamedSheet`, which the `+` and the tab menu also call — one
      // implementation, three surfaces (§11.4), and the only one that is undoable.
      /**
       * ⛔⛔ **CONVERTED, and it was not until 2026-09-08.** `PAPER_SIZES` holds
       * ARCH/ANSI in inches and ISO in millimetres, so choosing ISO_A4 on an
       * inch drawing made a sheet **297 INCHES** across -- twenty-five feet --
       * and choosing ANSI-A on a millimetre drawing made one 11 mm wide. Found
       * by driving PLOT and picking A4, the world's most common paper.
       */
      const layout = addNamedSheet(
        ctx.drawing,
        nameRes.value.trim(),
        paperSizeIn(paperStockByName(key)!, useSettingsStore.getState().units.baseUnit),
      );
      ctx.echo(
        t("layout.echo.layoutCreated", {
          name: layout.name,
          size: key,
          dimensions: `${fmtLen(layout.paper.width)} × ${fmtLen(layout.paper.height)}`,
        }),
      );
      return;
    }

    if (/^d/i.test(verb)) {
      const nameRes = await ctx.getString({
        prompt: t("layout.prompt.deleteName"),
        validate: (v) =>
          ctx.drawing.layoutByName(v) ? null : t("layout.refuse.noSuchLayout", { name: v.trim() }),
      });
      if (nameRes.kind !== "string") return;
      const layout = ctx.drawing.layoutByName(nameRes.value)!;
      ctx.echo(removeSheet(ctx.drawing, layout.id));
      return;
    }

    // Set: Model, or a layout by name.
    const target = await ctx.getString({
      // ⚠ `Model` is typed back by the regex below, so the default shown stays
      // canonical and retypeable (§8.1).
      prompt: t("layout.prompt.setName", { current: "Model" }),
      defaultValue: "Model",
      validate: (v) =>
        /^model$/i.test(v.trim()) || ctx.drawing.layoutByName(v)
          ? null
          : t("layout.refuse.noSuchLayout", { name: v.trim() }),
    });
    if (target.kind !== "string") return;

    // Through `setSpace`, which the SHEET TABS also call — one implementation,
    // two views (§11.4).
    const space = /^model$/i.test(target.value.trim())
      ? MODEL_SPACE
      : ctx.drawing.layoutByName(target.value)!.id;
    ctx.echo(setSpace(ctx.drawing, space));
  },
};

export const mviewCommand: CommandDef = {
  id: "layout.mview",
  title: "Viewport",
  // `vports` was taken by §16.18's tiled viewports, which is what VPORTS means
  // in MODEL space and where a drafter types it. §9's viewports and §16.18's
  // "share a word and nothing else", as §16.18 says — they must not also share
  // an alias.
  aliases: ["mview", "mv"],

  unavailable: needsPaperSpace,

  async run(ctx) {
    if (blocked(mviewCommand, ctx)) return;

    const first = await ctx.getPoint({
      prompt: t("layout.prompt.viewportFirst"),
      // ⚠ `Fit`, `2`, `3` and `4` are the conventional MVIEW options and typed
      // vocabulary — the Sheet panel's create menu answers with exactly these.
      keywords: ["ON", "OFF", "Fit", "2", "3", "4"],
    });
    if (first.kind === "keyword") {
      if (first.keyword === "ON" || first.keyword === "OFF") {
        await setViewportsOn(ctx, first.keyword === "ON");
        return;
      }
      await viewportPreset(ctx, first.keyword as "Fit" | "2" | "3" | "4");
      return;
    }
    if (first.kind !== "point") return;

    const a = onSheet(ctx, first.point, first.z);
    const second = await ctx.getPoint({
      prompt: t("layout.prompt.viewportOpposite"),
      basePoint: first.point,
      onPreview: (p, ghost, z) => ghost.rect(a, onSheet(ctx, p, z), "window"),
    });
    if (second.kind !== "point") return;
    const b = onSheet(ctx, second.point, second.z);

    const width = Math.abs(b.x - a.x);
    const height = Math.abs(b.y - a.y);
    if (!(width > 0 && height > 0)) {
      ctx.echo(t("layout.refuse.viewportDegenerate"), "error");
      return;
    }

    const viewport = fittedViewport(ctx, {
      minX: Math.min(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxX: Math.max(a.x, b.x),
      maxY: Math.max(a.y, b.y),
    });
    ctx.commit([viewport], "Viewport");
    // ⚠ `"Viewport"` above is the UNDO label and stays canonical (ruled
    // 2026-08-21); `VPSCALE` is a typed command name and is substituted.
    ctx.echo(
      t("layout.echo.viewportCreated", { scale: formatScale(viewport.scale), vpscale: "VPSCALE" }),
    );
  },
};

/**
 * A picked corner, ON THE SHEET — where the 2D pane showed the cursor.
 *
 * ⚠⚠ **A point result is in CONSTRUCTION-PLANE coordinates (§16.1), and a
 * viewport's rectangle is in PAPER ones.** They are the same numbers until the
 * UCS is tilted; on a tilted UCS MVIEW used the plane's own numbers as paper
 * ones, so the window landed away from the corners the drafter clicked — and
 * its rubber band, a `rect` the ghost draws as already in plan, with it
 * (measured, fix/066-viewport-stays-on-sheet). `planeToPlan` is the stated
 * inverse of the conversion that produced the point, as `pickAtPlanePoint`
 * uses it.
 *
 * ⚠ `z` is the third ordinate a typed point may carry; absent, the plane is at
 * ELEV, which is where the cursor was.
 */
function onSheet(ctx: CommandContext, p: Point, z?: number): Point {
  const u = ctx.drawing.ucs.current;
  if (!isTiltedUcs(u)) return p;
  return planeToPlan(u, z ?? ctx.drawing.currentElevation, p);
}

/**
 * A viewport on `rect`, centred on the model's extents at a scale that fits
 * them — so a new window shows the drawing rather than an empty patch of world
 * origin.
 *
 * ⚠ ONE function for the two corners, `Fit` and every preset window, so a
 * window made by the Sheet panel and one picked by hand are framed by the same
 * arithmetic — the 0.9 that leaves a little air round the model included.
 */
function fittedViewport(ctx: CommandContext, rect: PaperRect): ViewportEntity {
  const width = rect.maxX - rect.minX;
  const height = rect.maxY - rect.minY;
  const extents = ctx.drawing.modelSpace().extents({
    selectable: () => true,
    visible: () => true,
    hits: () => false,
    touches: () => false,
  });
  const target = extents
    ? { x: (extents.minX + extents.maxX) / 2, y: (extents.minY + extents.maxY) / 2 }
    : { x: 0, y: 0 };
  const modelWidth = extents ? extents.maxX - extents.minX : width;
  const modelHeight = extents ? extents.maxY - extents.minY : height;
  const fit =
    modelWidth > 0 && modelHeight > 0
      ? Math.min(width / modelWidth, height / modelHeight) * 0.9
      : 1;
  return {
    id: ctx.nextId(),
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(
      { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 },
      width,
      height,
      { target, scale: fit },
    ),
  };
}

/**
 * `MVIEW Fit`, `2`, `3` and `4` — the conventional presets (decided 2026-10-06:
 * the Sheet panel creates one fitted window, or the presets 2 / 3 / 4).
 *
 * `Fit` is ONE window filling the sheet's printable area. `2`, `3` and `4` ask
 * for an arrangement (`viewportArrangement.ts` draws each) and then for the
 * area to divide — two corners, or `Fit` for the printable area, the default
 * because it is what a drafter laying out a fresh sheet means.
 *
 * ⛔ **The printable area is INSIDE THE DASHED LINE the sheet draws**
 * (`viewportArrangement.printableArea`, which is `plotPresets.sheetPrintableRect`,
 * the renderer's own rectangle): per side, the tighter of the sheet's MARGINS —
 * resolved the one way every surface resolves them (`plotPresets.sheetMargins`:
 * the sheet's own settings, else its preset, else the drawing's default) — and
 * the hardware border, a quarter inch in the drawing's units.
 *
 * ⚠⚠ **Ruled 2026-10-19 ("Inside the dashed line"), overturning 2026-10-06's
 * "no margins means `Fit` fills the paper"**: a sheet with no margins put the
 * window's frame ON the paper's edge, where no printer prints.
 *
 * ⚠ **Every window is in ONE commit, so ONE undo step** — a preset is one
 * decision, and undoing it a window at a time would walk the sheet through
 * states nobody drew.
 */
async function viewportPreset(ctx: CommandContext, option: "Fit" | "2" | "3" | "4"): Promise<void> {
  const layout = ctx.drawing.layout(ctx.drawing.activeSpace);
  if (!layout) {
    ctx.echo(t("layout.refuse.noSheetHere", { layout: "LAYOUT" }), "error");
    return;
  }

  const printable = (): PaperRect | null => {
    const r = printableArea(layout, sheetMargins(ctx.drawing, layout), useSettingsStore.getState().units.baseUnit);
    if (!r) ctx.echo(t("layout.refuse.marginsLeaveNothing", { name: layout.name }), "error");
    return r;
  };

  /** The area to divide: two corners, or `Fit` (the default) for the printable area. */
  const area = async (): Promise<PaperRect | null> => {
    const a = await ctx.getPoint({
      prompt: t("layout.prompt.viewportArea", { fit: "Fit" }),
      keywords: ["Fit"],
      emptyKeyword: "Fit",
    });
    if (a.kind === "keyword") return printable();
    if (a.kind !== "point") return null;
    const p = onSheet(ctx, a.point, a.z);
    const b = await ctx.getPoint({
      prompt: t("layout.prompt.viewportOpposite"),
      basePoint: a.point,
      onPreview: (c, ghost, z) => ghost.rect(p, onSheet(ctx, c, z), "window"),
    });
    if (b.kind !== "point") return null;
    const q = onSheet(ctx, b.point, b.z);
    const r = {
      minX: Math.min(p.x, q.x),
      minY: Math.min(p.y, q.y),
      maxX: Math.max(p.x, q.x),
      maxY: Math.max(p.y, q.y),
    };
    if (!(r.maxX > r.minX && r.maxY > r.minY)) {
      ctx.echo(t("layout.refuse.viewportDegenerate"), "error");
      return null;
    }
    return r;
  };

  /** Which arrangement, from the conventional words for it. */
  const arrangement = async <A extends string>(
    options: readonly A[],
    fallback: A,
    prompt: string,
  ): Promise<A | null> => {
    const res = await ctx.getString({
      prompt,
      keywords: [...options],
      defaultValue: fallback,
      validate: (v) =>
        matchKeyword(v, options) ? null : t("layout.validate.oneOf", { options: options.join(", ") }),
    });
    if (res.kind === "cancelled") return null;
    return (res.kind === "keyword" ? res.keyword : matchKeyword(res.value, options)) as A | null;
  };

  // ⚠ The preset is decided as DATA first, and its windows come out of
  // `arrangeViewports` — the function the Sheet panel draws its Add… icons from,
  // so an icon and the windows its item makes have one source.
  let chosen: ViewportArrangement;
  let r: PaperRect | null;
  if (option === "Fit") {
    chosen = { count: "Fit" };
    r = printable();
  } else if (option === "2") {
    const how = await arrangement(
      TWO_ARRANGEMENTS,
      "Vertical",
      t("layout.prompt.arrangement", { current: "Vertical" }),
    );
    if (!how) return;
    chosen = { count: "2", how };
    r = await area();
  } else if (option === "3") {
    const how = await arrangement(
      THREE_ARRANGEMENTS,
      "Right",
      t("layout.prompt.arrangement", { current: "Right" }),
    );
    if (!how) return;
    chosen = { count: "3", how };
    r = await area();
  } else {
    chosen = { count: "4" };
    r = await area();
  }
  if (!r) return;
  const rects: PaperRect[] = arrangeViewports(r, chosen);

  const viewports = rects.map((r) => fittedViewport(ctx, r));
  ctx.commit(viewports, "Viewport");
  ctx.echo(viewportsCreatedMessage(viewports));
}

/** One window says its scale; several each fit the drawing at their own size. */
const viewportsCreatedMessage = (viewports: readonly ViewportEntity[]): string =>
  viewports.length === 1
    ? t("layout.echo.viewportCreated", { scale: formatScale(viewports[0]!.scale), vpscale: "VPSCALE" })
    : tPlural("layout.echo.viewportsCreated", viewports.length, { vpscale: "VPSCALE" });

/**
 * §9's **MVIEW On/Off** — a viewport that is off draws its border and no model.
 *
 * ⚠ **`on` was a ONE-WAY DOOR until this existed.** It was written once by
 * `makeViewportFields` and mutated by nothing, so the state §9 specifies was
 * reachable only through a hand-edited or imported file — the twelfth such field
 * found in this project, and the same shape as `Layout.paper` before PAGESETUP.
 * It was found by DRIVING §13.1a's plot report, whose warning about an off
 * viewport named `MVIEW On` as the way back before there was one.
 *
 * ⚠ **EXPLICIT ON and OFF rather than a toggle, unlike `VPLOCK`.** A toggle reads
 * the FIRST viewport in the selection and applies its inverse to all of them, so
 * a mixed selection gets an answer that depends on pick order and leaves the set
 * still mixed. "Off" should mean off however many were already off. That is also
 * the conventional shape, so the familiarity principle and the better behaviour
 * agree for once.
 */
async function setViewportsOn(ctx: CommandContext, on: boolean): Promise<void> {
  const sel = await ctx.getSelection({
    prompt: on ? t("layout.prompt.selectToTurnOn") : t("layout.prompt.selectToTurnOff"),
    useExisting: true,
  });
  if (sel.kind === "cancelled" || !sel.ids.length) return;
  const viewports = sel.ids
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is ViewportEntity => e?.type === "viewport");
  if (!viewports.length) {
    ctx.echo(t("layout.refuse.noViewportsInSelection"), "error");
    return;
  }

  // ⚠ Only the ones that CHANGE are committed, and the ones that did not are
  // counted separately. A drafter told "3 viewports turned off" when two were
  // already off has been told something false about their own drawing — the
  // recurring lesson of this project, and the reason a no-op reports as one.
  const changing = viewports.filter((v) => v.on !== on);
  if (!changing.length) {
    // ⚠⚠ TWO key families, not one with an `{state}` hole. Rule 1: *on* and
    // *off* are the PREDICATE, and a language where the participle agrees
    // cannot fill one sentence with both — the same reason
    // `plot.msg.nowLandscape` and `.nowPortrait` are two whole keys.
    ctx.echo(
      on
        ? tPlural("layout.echo.alreadyOn", viewports.length)
        : tPlural("layout.echo.alreadyOff", viewports.length),
    );
    return;
  }
  // ⚠ Only `changing` is committed, and a mutation widening this to every
  // selected viewport SURVIVES — the end state is identical, since setting `on`
  // on one already on changes nothing. It is kept narrow anyway, for two reasons
  // a test here cannot see: the undo record then says what actually changed
  // rather than what was selected, and §17.4's guard refuses a whole `modify`
  // batch containing generated geometry, so a widened set could refuse a change
  // to an ordinary viewport because an untouched one sat beside it.
  ctx.modify(
    changing,
    changing.map((v) => ({ ...v, on })),
    on ? "Viewport on" : "Viewport off",
  );
  // ⚠ `viewport(s)` was the parenthesised-`s` dodge — it does not survive
  // translation, and `pluralRule`'s own header names it as the blind spot it
  // cannot detect. Each part is now its own SENTENCE through `tPlural`, which
  // also lets French be singular at zero.
  const already = viewports.length - changing.length;
  const said = [
    on
      ? tPlural("layout.echo.turnedOn", changing.length)
      : tPlural("layout.echo.turnedOff", changing.length),
    ...(already
      ? [on ? tPlural("layout.echo.wereAlreadyOn", already) : tPlural("layout.echo.wereAlreadyOff", already)]
      : []),
    // ⚠⚠ **`tPlural`, and this was wrong in ENGLISH since it shipped.** The
    // note was a fixed plural sentence appended to a count, so one viewport
    // read *"1 viewport turned off. They draw their border…"*. Invisible
    // until French made the agreement audible — found by DRIVING, 2026-08-26.
    ...(on ? [] : [tPlural("layout.echo.offDrawsBorderOnly", changing.length)]),
  ];
  ctx.echo(said.join(" "));
}

/**
 * §14 gap 4's **scale-to-fit**, and the resolution is not what the phrase
 * suggests.
 *
 * ⚠ **`plotCommand` refuses to plot model space, on the grounds that a plot is a
 * SHEET** — it has a size, a scale, a border and a title block, and model space
 * has none of those. The conventional answer to the same wish is a fit-to-page
 * approximation whose scale is whatever the paper happened to make it, which is a
 * drawing nobody can measure. §14 listed "scale-to-fit" as a gap and §13.1a
 * listed the refusal, and the two have been staring at each other since.
 *
 * ⚠ **The wish behind the gap is not "plot model space" — it is "give me a
 * printable sheet of this drawing without doing three commands first".** That is
 * satisfiable without breaking the principle: make a real layout, put one
 * viewport on it, and fit the MODEL to the window. **The scale that comes out is
 * exact and is reported**, which is the whole difference from the approximation
 * this refuses to become. What a drafter gets is a sheet they can then treat as
 * any other sheet — retitle, rescale, plot.
 *
 * A keyword rather than a command, on the shape `Join`, `Preview` and `ON/OFF`
 * all take: §11.1 asks that every action be typable, not that every action have
 * an id of its own.
 */
export async function layoutFittedToModel(ctx: CommandContext): Promise<void> {
  const model = ctx.drawing.modelSpace().extents({
    selectable: () => true,
    visible: () => true,
    hits: () => false,
    touches: () => false,
  });
  if (!model) {
    // ⚠ Refused rather than given an arbitrary scale. "Fit" is a question about
    // the drawing's size, and an empty drawing has no answer — a 1:1 sheet of
    // nothing would look like the command worked.
    ctx.echo(t("layout.refuse.nothingToFit", { command: "LAYOUT New" }), "error");
    return;
  }

  const nameRes = await ctx.getString({
    prompt: t("layout.prompt.newName"),
    validate: (v) =>
      !v.trim()
        ? t("layout.validate.needsName")
        : ctx.drawing.layoutByName(v)
          ? t("layout.validate.nameTaken", { name: v.trim() })
          : null,
  });
  if (nameRes.kind !== "string") return;

  const sizes = allPaperNames();
  ctx.echo(t("layout.echo.sheetSizes", { sizes: sizes.join(", ") }));
  // ⚠ `LAYOUT New`'s default, for its reason (`DEFAULT_SHEET_PAPER`).
  const offered = defaultSheetName(useSettingsStore.getState().units.baseUnit);
  const sizeRes = await ctx.getString({
    prompt: t("layout.prompt.sheetSizeNew", { current: offered }),
    defaultValue: offered,
    validate: (v) =>
      sizes.some((k) => k.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("layout.validate.oneOf", { options: sizes.join(", ") }),
  });
  if (sizeRes.kind !== "string") return;
  const key = sizes.find((k) => k.toLowerCase() === sizeRes.value.trim().toLowerCase())!;
  // ⚠ Converted for the reason above: a chosen paper arrives in ITS standard's
  // unit and the sheet is measured in the DRAWING's.
  const paper = paperSizeIn(paperStockByName(key)!, useSettingsStore.getState().units.baseUnit);

  const layout = ctx.drawing.addLayout(nameRes.value.trim(), paper);

  // ⚠ The margin is a FRACTION of the sheet, not a fixed length: this command has
  // to behave the same on an ARCH-D in inches and an ISO A3 in millimetres, and a
  // 10-unit border is a thumbnail on one and invisible on the other. A tenth of
  // the sheet leaves room for the title block a drafter will add next.
  const margin = Math.min(paper.width, paper.height) * 0.1;
  const width = paper.width - margin * 2;
  const height = paper.height - margin * 2;

  const modelWidth = model.maxX - model.minX;
  const modelHeight = model.maxY - model.minY;
  // A drawing with no extent in one axis — a single horizontal line — still has a
  // scale in the other. Whichever axis is real decides.
  //
  // ⚠ **The zero guards are an EQUIVALENT MUTANT and stay for clarity, not for
  // behaviour.** JavaScript makes `31.2 / 0` Infinity, which `Math.min` then
  // discards, so removing them changes no answer and a mutation proved it. They
  // are kept because leaning on division-by-zero-gives-Infinity is a subtle thing
  // for the next reader to have to know, and because a future change to `Math.min`
  // — a clamp, an average — would make the difference real without warning.
  const byWidth = modelWidth > 0 ? width / modelWidth : Infinity;
  const byHeight = modelHeight > 0 ? height / modelHeight : Infinity;
  const scale = Math.min(byWidth, byHeight);

  const viewport: ViewportEntity = {
    id: ctx.nextId(),
    layerId: ctx.drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(
      { x: paper.width / 2, y: paper.height / 2 },
      width,
      height,
      {
        target: { x: (model.minX + model.maxX) / 2, y: (model.minY + model.maxY) / 2 },
        scale,
      },
    ),
  };
  ctx.drawing.setActiveSpace(layout.id);
  ctx.commit([viewport], "Fitted layout");
  bus.emit("view:command", "extents");

  // ⚠ **The scale is REPORTED, and that is the point of the whole design.** An
  // approximation's scale is whatever the paper made it and nobody can state it;
  // this one is a number on a real viewport, and `VPSCALE` rounds it to a
  // drawing scale the moment the drafter wants one.
  ctx.echo(
    t("layout.echo.layoutFitted", {
      name: layout.name,
      size: key,
      scale: formatScale(scale),
      vpscale: "VPSCALE",
    }),
  );
}

export const vpScaleCommand: CommandDef = {
  id: "layout.vpscale",
  title: "Viewport Scale",
  aliases: ["vpscale", "vps"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;

    const viewports = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (!viewports.length) {
      ctx.echo(t("layout.refuse.notAViewport"), "error");
      return;
    }

    const current = viewports[0];
    ctx.echo(t("layout.echo.currentScale", { scale: formatScale(current.scale) }));
    const res = await ctx.getString({
      // ⚠ The EXAMPLES are typed vocabulary — `1:48`, `1/4"=1'-0"` are what a
      // drafter retypes — so they are substituted, not written into the sentence.
      prompt: t("layout.prompt.scale", {
        examples: `1:48, 1/4"=1'-0", 0.02083`,
        current: formatScale(current.scale),
      }),
      defaultValue: formatScale(current.scale),
      validate: (v) =>
        parseScale(v) === null
          ? t("layout.validate.scale", { examples: `1:48, 1/4"=1'-0"` })
          : null,
    });
    if (res.kind !== "string") return;
    const scale = parseScale(res.value)!;

    ctx.modify(
      viewports,
      viewports.map((v) => ({ ...v, scale })),
      "Viewport scale",
    );
    ctx.echo(tPlural("layout.echo.viewportsScaled", viewports.length, { scale: formatScale(scale) }));
  },
};

/**
 * VPVIEW — assign a view DIRECTION and visual style to a viewport (§9, §16.4).
 *
 * §16.4: "Named views drive viewports. Assigning a named view to a layout
 * viewport (§9) sets its view direction, projection and visual style in one step.
 * Without this, a viewport can only ever show a plan."
 *
 * It takes a NAMED view or one of §16.4's ten presets, and it is the same
 * vocabulary `VIEW` takes — a drafter who knows how to say "front" to one says it
 * to the other. `Plan` is the way back, and it is a keyword rather than a preset
 * name because "no view assigned" and "assigned the top view" are the same picture
 * and should be the same thing to type.
 *
 * ⚠ It sets the DIRECTION and the STYLE and deliberately leaves the target and the
 * scale alone. Those are the sheet's decisions — VPSCALE owns one and the drafter's
 * framing owns the other — and a command that re-framed a finished sheet because a
 * view was saved somewhere else would be the §9 equivalent of an accidental zoom,
 * which is the thing VPLOCK exists to prevent.
 */
export const vpViewCommand: CommandDef = {
  id: "layout.vpview",
  title: "Viewport View",
  aliases: ["vpview", "vpv"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const viewports = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (!viewports.length) {
      ctx.echo(t("layout.refuse.notAViewport"), "error");
      return;
    }

    const saved = ctx.drawing.views.list();
    ctx.echo(
      saved.length
        ? t("layout.echo.namedViews", { names: saved.map((v) => v.name).join(", ") })
        : t("layout.echo.noNamedViews"),
    );
    const res = await ctx.getString({
      // ⚠ The ten preset names and `Plan` are TYPED vocabulary — the same words
      // `VIEW` takes — so they are substituted and stay canonical in every
      // language. A drafter reading French still types `SW`.
      prompt: t("layout.prompt.viewportView", {
        presets: "Top/Bottom/Front/Back/Left/Right/SW/SE/NE/NW",
        plan: "Plan",
      }),
      validate: (raw) => {
        const v = raw.trim();
        if (!v) return t("layout.validate.viewportView", { plan: "Plan" });
        if (/^plan$/i.test(v) || presetNamed(v) || ctx.drawing.views.get(v)) return null;
        return t("layout.refuse.noSuchView", { name: v });
      },
    });
    if (res.kind !== "string") return;
    const answer = res.value.trim();

    // PLAN clears the field rather than storing the top preset, so a sheet that
    // has never been directed and one returned to plan are the same drawing —
    // and neither writes a `view` field at all (§9's "absent means the top view").
    if (/^plan$/i.test(answer)) {
      ctx.modify(
        viewports,
        viewports.map(({ view: _dropped, ...rest }) => ({ ...rest })),
        "Viewport view",
      );
      ctx.echo(tPlural("layout.echo.viewportsPlanAgain", viewports.length));
      return;
    }

    const preset = presetNamed(answer);
    const named = preset ? null : ctx.drawing.views.get(answer);
    const angles = preset ? PRESET_VIEWS[preset] : named!;
    const style = preset ? undefined : named!.visualStyle;
    const view = viewportViewOf(angles.azimuth, angles.elevation, style);

    ctx.modify(
      viewports,
      viewports.map((v) => ({ ...v, view: { ...view } })),
      "Viewport view",
    );
    const label = preset ? presetLabel(preset) : named!.name;
    ctx.echo(tPlural("layout.echo.viewportsShow", viewports.length, { view: label }));
    // §16.7's plotting rule, said at the moment the style is CHOSEN rather than
    // only when the sheet plots: a drafter who assigns Shaded and finds linework
    // on the paper would read it as a plotting fault.
    const note = plotStyleNote(view.visualStyle);
    if (note) ctx.echo(note, "error");
    // The direction alone is not the whole of what a projected viewport cannot do,
    // and this is the one line that says so where a drafter will read it.
    ctx.echo(t("layout.note.directedViewportLinework"));
  },
};

/** VPLOCK — freeze a viewport's scale against an accidental zoom (§9). */
export const vpLockCommand: CommandDef = {
  id: "layout.vplock",
  title: "Lock Viewport",
  aliases: ["vplock"],

  async run(ctx) {
    const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const viewports = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (!viewports.length) {
      ctx.echo(t("layout.refuse.notAViewport"), "error");
      return;
    }

    // ⚠ **A TOGGLE IS ONLY WELL DEFINED WHEN THE SELECTION AGREES**, and this
    // used to read `!viewports[0].locked` whatever the selection held — so four
    // windows of which two were locked got an answer that depended on which was
    // picked first, and were still mixed afterwards. §9 recorded that weakness
    // when `MVIEW On/Off` was built next door and chose explicit keywords.
    //
    // ⚠ **The answer here is to ASK ONLY WHEN THE ANSWER IS UNDETERMINED**, which
    // is a different resolution from MVIEW's and a better fit for this command.
    // MVIEW's On/Off name a STATE a drafter wants; VPLOCK names an ACTION —
    // "protect this scale" — and for a selection that agrees, the action it means
    // is not in doubt. So the common case keeps its single keystroke and the
    // ambiguous case gets a question, rather than every case paying for the rare
    // one. **A prompt that appears only when the command genuinely cannot tell.**
    const states = new Set(viewports.map((v) => v.locked));
    let locked: boolean;
    if (states.size === 1) {
      locked = !viewports[0].locked;
    } else {
      const res = await ctx.getString({
        prompt: t("layout.prompt.lockOrUnlock", { current: "Lock" }),
        keywords: ["Lock", "Unlock"],
        defaultValue: "Lock",
        validate: (v) =>
          /^(l|lock|u|unlock)$/i.test(v.trim())
            ? null
            : t("layout.validate.lockOrUnlock", { lock: "Lock", unlock: "Unlock" }),
      });
      if (res.kind === "cancelled") return;
      locked = /^l/i.test((res.kind === "keyword" ? res.keyword : res.value).trim());
    }

    // Only the ones that CHANGE, and the rest counted apart — the same rule
    // `MVIEW On/Off` follows, and for the same reason: "4 viewports locked" when
    // two already were is a false statement about the drafter's own sheet.
    // ⚠ Widening this to every selected viewport is an EQUIVALENT MUTANT here as
    // it is there, and it stays narrow for the same two invisible reasons: the
    // undo record says what changed, and §17.4's guard refuses a whole batch
    // containing generated geometry. See `setViewportsOn` above.
    //
    // ⚠ **NO "nothing changed" BRANCH HERE, unlike MVIEW, and the asymmetry is
    // load-bearing rather than an oversight.** `changing` cannot be empty: a
    // selection that AGREES derives `locked` as the inverse of what they all are,
    // so every one of them changes; a selection that DISAGREES has, by
    // definition, at least one in the other state. MVIEW needs the branch because
    // its On/Off name an absolute state a drafter can ask for twice. I wrote one
    // here by symmetry and my own test could not reach it — deleted rather than
    // kept, because it is unreachable BY CONSTRUCTION rather than by a rule that
    // might change.
    const changing = viewports.filter((v) => v.locked !== locked);
    ctx.modify(
      changing,
      changing.map((v) => ({ ...v, locked })),
      locked ? "Lock viewport" : "Unlock viewport",
    );
    // ⚠ Same shape as `MVIEW On/Off`: *locked* and *unlocked* are the predicate,
    // so they are TWO key families rather than one with a `{state}` hole, and
    // each clause is its own sentence through `tPlural`.
    const already = viewports.length - changing.length;
    const said = [
      locked
        ? tPlural("layout.echo.viewportsLocked", changing.length)
        : tPlural("layout.echo.viewportsUnlocked", changing.length),
      ...(already
        ? [
            locked
              ? tPlural("layout.echo.wereAlreadyLocked", already)
              : tPlural("layout.echo.wereAlreadyUnlocked", already),
          ]
        : locked
          ? [t("layout.note.scaleNowSafe")]
          : []),
    ];
    ctx.echo(said.join(" "));
  },
};

/**
 * MSPACE and PSPACE — §9's SPACE ACTIVATION, as commands.
 *
 * §9 specifies a GESTURE: "double-clicking inside a viewport activates model
 * space through that viewport … double-clicking outside returns to paper
 * space". §11.1 is why there are commands as well — every executable action has
 * an id, and a mode reachable only by a double-click is unbindable, untypeable
 * and invisible to anything driving Draft that is not a hand. These are the same
 * two `Drawing` methods the pane calls, not a second implementation.
 *
 * The names are the conventional ones, which is the familiarity principle doing
 * its job: a drafter who has ever worked a sheet already knows both.
 */
export const mspaceCommand: CommandDef = {
  id: "layout.mspace",
  title: "Model Space (through a viewport)",
  aliases: ["mspace", "ms"],

  unavailable: needsActivatableViewport,

  async run(ctx) {
    if (blocked(mspaceCommand, ctx)) return;

    const candidates = activatableViewports(ctx.drawing);
    // The one already active, then the only one there is: both are the answer a
    // drafter means, and neither is worth a prompt. MSPACE run while already in
    // model space is a no-op that says where it is, which is what makes it safe
    // to bind to a key.
    const current = ctx.drawing.activeViewport;
    let target = candidates.find((v) => v.id === current) ?? null;
    if (!target && candidates.length === 1) target = candidates[0];

    if (!target) {
      const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
      if (sel.kind === "cancelled" || !sel.ids.length) return;
      target = candidates.find((v) => sel.ids.includes(v.id)) ?? null;
      if (!target) {
        ctx.echo(t("layout.refuse.notActivatable"), "error");
        return;
      }
    }

    ctx.drawing.activateViewport(target.id);
    // ⚠ `MODEL` and `PSPACE` are typed vocabulary — a space name and a command.
    ctx.echo(
      t("layout.echo.modelThroughViewport", {
        model: "MODEL",
        scale: formatScale(target.scale),
        pspace: "PSPACE",
      }),
    );
  },
};

export const pspaceCommand: CommandDef = {
  id: "layout.pspace",
  title: "Paper Space",
  aliases: ["pspace", "ps"],

  unavailable: needsActivation,

  async run(ctx) {
    if (blocked(pspaceCommand, ctx)) return;
    ctx.drawing.deactivateViewport();
    ctx.echo(t("layout.echo.paperSpace", { paper: "PAPER" }));
  },
};

/**
 * A preset named by the drafter, case-insensitively — the same ten names `VIEW`
 * takes (§16.4).
 *
 * Matched against the KEYS rather than the labels, so `SW` works as well as
 * "SW Isometric" and a drafter types what the other command taught them.
 */
function presetNamed(raw: string): PresetView | null {
  const want = raw.trim().toLowerCase();
  const found = (Object.keys(PRESET_VIEWS) as PresetView[]).find((k) => k === want);
  return found ?? null;
}

/**
 * VPLAYER — §9's VIEWPORT LAYER OVERRIDES (VPOVERRIDES).
 *
 * "A layer may be frozen in viewport 1, visible in viewport 2, and visible in
 * model space — simultaneously. Colour and lineweight may likewise be overridden
 * per viewport."
 *
 * ⚠ **The command is the surface, and §9 asked for a Properties one.** A viewport's
 * overrides are a MAP keyed by layer, and §11.4's `Field` union is one row per
 * property — a number, a choice or a toggle — so a per-layer table is a PANEL
 * rather than a field, and the honest place for it is a "VP Freeze" column on the
 * Layers panel, which is where other CAD programs put it. That is written down as
 * a gap in §9 rather than approximated with twenty rows. §11.1's rule is
 * satisfied either way and is the reason this exists at all: the map has to be
 * reachable by typing.
 *
 * The vocabulary is the conventional `VPLAYER`: Freeze, Thaw, Colour, Lineweight,
 * Reset.
 */
export const vpLayerCommand: CommandDef = {
  id: "layout.vplayer",
  title: "Viewport Layer Override",
  aliases: ["vplayer", "vpl"],

  unavailable: needsPaperSpace,

  async run(ctx) {
    if (blocked(vpLayerCommand, ctx)) return;

    const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const viewports = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (!viewports.length) {
      ctx.echo(t("layout.refuse.notAViewport"), "error");
      return;
    }

    // What this window already overrides, said BEFORE the question. A patch is
    // invisible on a sheet whose overridden layers happen to be off anyway, and
    // "why is this drawing different from the model" is the question the map
    // exists to answer.
    ctx.echo(describeOverrides(viewports[0], ctx.drawing.layers()));

    const action = await ctx.getString({
      prompt: t("layout.prompt.vplayerOption", { current: "Freeze" }),
      keywords: ["Freeze", "Thaw", "Color", "Lineweight", "Reset"],
      defaultValue: "Freeze",
    });
    if (action.kind === "cancelled") return;
    const verb = (action.kind === "keyword" ? action.keyword : action.value).trim().toLowerCase();

    // RESET takes no layer: it is "put this window back to the drawing", and
    // asking which layer first would make the common case — undo the lot — a
    // walk through every name.
    if (verb.startsWith("r")) {
      ctx.modify(
        viewports,
        viewports.map(({ layerOverrides: _dropped, ...rest }) => ({ ...rest })),
        "Reset viewport layers",
      );
      ctx.echo(tPlural("layout.echo.viewportsLayersReset", viewports.length));
      return;
    }

    const layers = ctx.drawing.layers();
    ctx.echo(t("layout.echo.layers", { names: layers.map((l) => l.name).join(", ") }));
    const nameRes = await ctx.getString({
      prompt: t("layout.prompt.layerName"),
      validate: (raw) =>
        layers.some((l) => l.name.toLowerCase() === raw.trim().toLowerCase())
          ? null
          : t("layout.refuse.noSuchLayer", { name: raw.trim() }),
    });
    if (nameRes.kind !== "string") return;
    const layer = layers.find(
      (l) => l.name.toLowerCase() === nameRes.value.trim().toLowerCase(),
    )!;

    let patch: LayerOverride;
    /**
     * ⚠⚠ **A WHOLE SENTENCE per branch, not a fragment.** This was
     * `` `"${layer.name}" is ${said} ${n} viewport(s).` `` — a verb phrase in a
     * variable, a count in the frame, and a parenthesised `s` between them.
     * Nothing about that survives translation: French orders the parts
     * differently and pluralises on its own rule, and neither half can move
     * without the other. Each branch supplies a `tPlural` base instead, so a
     * language owns the whole sentence.
     */
    let said: (n: number) => string;
    if (verb.startsWith("f")) {
      patch = { frozen: true };
      said = (n) => tPlural("layout.echo.layerFrozen", n, { layer: layer.name });
    } else if (verb.startsWith("t")) {
      // THAW clears the key rather than storing `frozen: false`, because "not
      // overridden" and "overridden to visible" are the same picture and must be
      // the same drawing — the sparseness rule the whole map follows.
      patch = { frozen: undefined };
      said = (n) => tPlural("layout.echo.layerThawed", n, { layer: layer.name });
    } else if (verb.startsWith("c")) {
      const res = await ctx.getString({
        prompt: t("layout.prompt.layerColor", { layer: layer.name, current: layer.color }),
        defaultValue: layer.color,
        validate: (v) =>
          isColour(v) || isByLayer(v)
            ? null
            : t("layout.validate.colorOrByLayer", { example: "#ff8800", bylayer: "ByLayer" }),
      });
      if (res.kind !== "string") return;
      // Typing the layer's OWN colour clears the override rather than storing a
      // copy of it: a patch that says what the table already says is a patch
      // that will silently stop tracking the layer.
      //
      // ⚠ `ByLayer` clears it too (2026-10-06, for the Sheet panel's clear).
      // Retyping the layer's colour cannot clear a layer whose colour is not a
      // `#rrggbb` — `ByBackground` fails the colour test — so an override on
      // such a layer could be set and never taken off again.
      const v = res.value.trim();
      patch = {
        color: isByLayer(v) || v.toLowerCase() === layer.color.toLowerCase() ? undefined : v,
      };
      said = patch.color
        ? (n) => tPlural("layout.echo.layerColored", n, { layer: layer.name, color: v })
        : (n) => tPlural("layout.echo.layerColorReset", n, { layer: layer.name });
    } else {
      const res = await ctx.getValue({
        prompt: t("layout.prompt.layerLineweight", {
          layer: layer.name,
          current: layer.lineweight,
        }),
        defaultValue: layer.lineweight,
        validate: (v) => (v >= 0 ? null : t("layout.validate.lineweight")),
      });
      if (res.kind !== "value") return;
      patch = { lineweight: res.value === layer.lineweight ? undefined : res.value };
      said =
        patch.lineweight === undefined
          ? (n) => tPlural("layout.echo.layerWeightReset", n, { layer: layer.name })
          : (n) => tPlural("layout.echo.layerWeight", n, { layer: layer.name, mm: res.value });
    }

    ctx.modify(
      viewports,
      viewports.map((v) => {
        const next = withOverride(v.layerOverrides, layer.id, patch);
        // Sparse: a viewport whose last override is removed carries no field, so
        // it is byte-identical to one that never had any.
        const { layerOverrides: _drop, ...rest } = v;
        return next ? { ...rest, layerOverrides: next } : { ...rest };
      }),
      "Viewport layer override",
    );
    ctx.echo(said(viewports.length));
  },
};

/** `ByLayer` — typed vocabulary, canonical in every language. */
const isByLayer = (raw: string): boolean => /^bylayer$/i.test(raw.trim());

/** `#rrggbb`, which is what every colour in this drawing is stored as. */
const isColour = (raw: string): boolean => /^#[0-9a-f]{6}$/i.test(raw.trim());

/** What a viewport currently overrides, in one line. */
export function describeOverrides(v: ViewportEntity, layers: readonly Layer[]): string {
  const parts: string[] = [];
  for (const l of layers) {
    const o = overrideFor(v, l.id);
    if (!o) continue;
    const bits = [
      o.frozen ? t("layout.override.frozen") : null,
      o.color ? o.color : null,
      o.lineweight !== undefined ? t("layout.override.mm", { mm: o.lineweight }) : null,
    ].filter(Boolean);
    parts.push(t("layout.override.layer", { name: l.name, bits: bits.join(t("layout.override.bitSep")) }));
  }
  // ⚠ The `; ` join is a SEMICOLON, which French spaces — so the separator is a
  // catalogue key rather than a literal here. Rule 2: punctuation belongs to the
  // language, and the semicolon is one of the four French spaces before.
  return parts.length
    ? t("layout.override.summary", { parts: parts.join(t("layout.override.partSep")) })
    : t("layout.override.none");
}

/**
 * VPCLIP — §9's NON-RECTANGULAR viewports.
 *
 * "Boundaries may be circular or arbitrary polylines; model geometry is clipped
 * to that shape."
 *
 * Pick a closed shape already drawn on the SHEET and the window takes it. That
 * is the conventional `VPCLIP` and it is the right shape for the feature here too,
 * because §9's own note wanted "a boundary ENTITY that can then be edited" and
 * the drafter has to author the shape somehow — DRAWING it is the surface Draft
 * already has, with snaps, grips and every construction command behind it.
 *
 * ⚠ **The shape is taken BY VALUE**, not as a pointer to the source. §7.5's XCLIP
 * settled the same question the same way: a viewport holding a reference would
 * draw nothing the day the polyline was erased. What §9's note wanted from a
 * reference — editability — comes from the viewport's own GRIPS, which sit on the
 * loop's vertices.
 *
 * ⚠ **And the source is CONSUMED**, which was the other way round until it was
 * driven. Leaving it looked like the less destructive choice; what it actually
 * produces is two objects on exactly the same outline, because the clipped
 * window's frame IS that shape now. A click cannot tell them apart — §3.2's
 * cycling gets you there eventually — and ERASE aimed at the leftover polyline
 * silently took the viewport instead, which is what happened. Other CAD programs
 * delete it for the same reason. It is announced, and UNDO is the way back.
 */
export const vpClipCommand: CommandDef = {
  id: "layout.vpclip",
  title: "Clip Viewport",
  aliases: ["vpclip"],

  unavailable: needsPaperSpace,

  async run(ctx) {
    if (blocked(vpClipCommand, ctx)) return;

    const sel = await ctx.getSelection({ prompt: t("layout.prompt.selectViewport"), useExisting: true });
    if (sel.kind === "cancelled" || !sel.ids.length) return;
    const viewports = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is ViewportEntity => e?.type === "viewport");
    if (!viewports.length) {
      ctx.echo(t("layout.refuse.notAViewport"), "error");
      return;
    }

    const action = await ctx.getString({
      prompt: t("layout.prompt.vpclipOption", { current: "Select" }),
      keywords: ["Select", "Delete"],
      defaultValue: "Select",
    });
    if (action.kind === "cancelled") return;
    const verb = (action.kind === "keyword" ? action.keyword : action.value).trim().toLowerCase();

    if (verb.startsWith("d")) {
      // Back to the rectangle. The stored `center`/`width`/`height` are the
      // boundary's own bounding box (see below), so the window that comes back
      // is the one the shape sat in rather than the one it was cut from — which
      // is the honest answer once the shape has been dragged by its grips.
      ctx.modify(
        viewports,
        viewports.map(({ boundary: _dropped, ...rest }) => ({ ...rest })),
        "Unclip viewport",
      );
      ctx.echo(tPlural("layout.echo.viewportsUnclipped", viewports.length));
      return;
    }

    const pick = await ctx.getSelection({
      prompt: t("layout.prompt.clipShape"),
      useExisting: false,
    });
    if (pick.kind === "cancelled" || !pick.ids.length) return;
    const source = ctx.drawing.get(pick.ids[0]);
    if (!source) return;

    const loop = closedLoopOf(source);
    if (!loop) {
      ctx.echo(
        t("layout.refuse.clipNotClosed"),
        "error",
      );
      return;
    }

    ctx.modify(
      viewports,
      viewports.map((v) => ({ ...v, ...reshaped(loop) })),
      "Clip viewport",
    );
    // The source goes with it — see the note above. Erased AFTER the modify so a
    // failure to reshape leaves the drafter's shape where they drew it.
    ctx.erase([source.id]);
    // ⚠ Two sentences, two keys — the second explains what happened to the shape
    // and `VPCLIP Delete` in it is typed vocabulary.
    ctx.echo(
      tPlural("layout.echo.viewportsClipped", viewports.length, { points: loop.length }) +
        " " +
        t("layout.echo.clipSourceConsumed", { vpclip: "VPCLIP Delete" }),
    );
  },
};

/**
 * The boundary, plus the rectangle that must stay in step with it.
 *
 * ⚠ **`center`/`width`/`height` are kept as the loop's BOUNDING BOX**, and that
 * is what makes this a small feature: the camera, the culling, the plot scale
 * and §8.8's annotative sizing all go on reading the rectangle they always read.
 * A boundary changes what is SHOWN, not where the window looks. Leaving them
 * stale would frame the model on the old window's centre while drawing through
 * the new shape, which looks like the clip moved the drawing.
 */
export function reshaped(
  loop: readonly { x: number; y: number }[],
): Pick<ViewportEntity, "boundary" | "center" | "width" | "height"> {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    boundary: loop.map((p) => ({ x: p.x, y: p.y })),
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * A closed loop from an entity, or null.
 *
 * Through `flatten`, which is the ONE tessellator every consumer in this
 * codebase uses — so the circle a drafter sees is the circle the window becomes,
 * facet for facet, and there is no second answer about how fine a curve is.
 *
 * ⚠ The tolerance is a PAPER length, because the boundary is paper geometry: a
 * hundredth of a drawing unit is about a quarter of a millimetre on an inch
 * sheet, which is finer than any plotter resolves.
 */
export function closedLoopOf(e: Entity): { x: number; y: number }[] | null {
  const closed =
    e.type === "circle" || e.type === "ellipse" || (e.type === "polyline" && e.closed);
  // Everything else — a line, a text, an arc, an open polyline — bounds no
  // region, and a boundary that does not close is a window with no inside.
  if (!closed) return null;

  const [span] = flatten(e, 0.01);
  if (!span || span.length < 3) return null;

  // ⚠ `flatten` REPEATS the first point at the end of a closed span, and every
  // loop in this codebase is closed IMPLICITLY (§7.6's `Loop`). Stored as-is
  // that duplicate is a zero-length segment in the hit test and a second grip
  // sitting exactly on the first — a drafter would drag one and watch the other
  // stay. Found by a test.
  const loop = span.map((p) => ({ x: p.x, y: p.y }));
  const first = loop[0];
  const last = loop[loop.length - 1];
  if (loop.length > 3 && Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) {
    loop.pop();
  }

  // ⚠ And a POSITIVE area, not merely three points: a two-vertex polyline marked
  // closed flattens to three collinear points, which passes every count and is a
  // window with nothing inside it.
  return loop.length >= 3 && loopArea(loop) > 0 ? loop : null;
}
