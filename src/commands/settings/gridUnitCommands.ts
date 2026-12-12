import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * GRIDUNIT / SNAPUNIT / APERTURE — the settings §2.3 and §3.1 call configurable
 * and nothing could configure (spec.md §2.3, §3.1, §11.1).
 *
 * **Found by an audit rather than by a drafter**, which is the point of running
 * one: four fields were READ by the renderer and WRITTEN by nothing, so §2.3's
 * "major frequency is configurable (e.g. every 5th line)" and "snap spacing is a
 * separate setting from visual spacing" were both true of the code and false of
 * the product. That is the same "mechanism built and unreachable" shape this
 * project has now found six times, and the first time all of it was found at
 * once.
 *
 * **GRIDUNIT carries the major frequency as a KEYWORD** rather than as a second
 * command, because they are one surface: a drafter changing the spacing is
 * usually deciding what the lattice should look like, and every other command in
 * Draft expresses a variant of the same action that way (VIEW Save, ORBIT Level).
 */
export const gridUnitCommand: CommandDef = {
  id: "settings.gridunit",
  title: "Grid Spacing",
  aliases: ["gridunit", "gridspacing"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.gridSpacing;

    const res = await ctx.getValue({
      prompt: t("grid.prompt.spacing", { current }),
      defaultValue: current,
      keywords: ["Major"],
      // Zero or negative is not a wider grid, it is no grid and a division by
      // zero in the renderer — refused with the reason rather than clamped,
      // because a drafter who typed 0 meant something and should be told it is
      // not available.
      validate: (v) => (v > 0 ? null : t("grid.validate.spacingPositive")),
    });
    if (res.kind === "cancelled") return;

    if (res.kind === "keyword") {
      const every = store.drafting.gridMajorEvery;
      const m = await ctx.getValue({
        prompt: t("grid.prompt.majorEvery", { current: every }),
        defaultValue: every,
        validate: (v) =>
          v >= 1 && Number.isInteger(v)
            ? null
            : t("grid.validate.majorEvery"),
      });
      if (m.kind !== "value") return;
      store.setDrafting({ gridMajorEvery: m.value });
      ctx.echo(t("grid.echo.majorEvery", { every: m.value }));
      return;
    }
    if (res.kind !== "value") return;

    store.setDrafting({ gridSpacing: res.value });
    ctx.echo(t("grid.echo.spacing", { spacing: res.value }));
  },
};

/**
 * SNAPUNIT — §2.3: "snap spacing is a separate setting from visual spacing".
 *
 * Separate from GRIDUNIT for exactly the reason that sentence gives: the two are
 * independent, and a drafter can snap to a hidden grid or see one and move
 * freely. One command setting both would quietly tie them together.
 */
export const snapUnitCommand: CommandDef = {
  id: "settings.snapunit",
  title: "Snap Spacing",
  aliases: ["snapunit", "snapspacing"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.snapSpacing;
    const res = await ctx.getValue({
      prompt: t("snap.prompt.spacing", { current }),
      defaultValue: current,
      validate: (v) => (v > 0 ? null : t("snap.validate.spacingPositive")),
    });
    if (res.kind !== "value") return;
    store.setDrafting({ snapSpacing: res.value });
    ctx.echo(t("snap.echo.spacing", { spacing: res.value }));
  },
};

/**
 * APERTURE — how big the pick box is, in PIXELS (spec.md §3.1).
 *
 * Pixels rather than world units, which is what makes it feel the same at every
 * zoom — the same reasoning §8's association tolerance follows, and it reads this
 * very field for it.
 */
export const apertureCommand: CommandDef = {
  id: "settings.aperture",
  title: "Pick Aperture",
  aliases: ["aperture", "pickbox"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.aperturePx;
    const res = await ctx.getValue({
      prompt: t("aperture.prompt.pick", { current }),
      defaultValue: current,
      // The upper bound is not fussiness: an aperture near the size of the pane
      // catches everything on screen, so every click becomes ambiguous and §3.2's
      // cycling becomes the only way to select anything.
      validate: (v) =>
        v >= 1 && v <= 50 ? null : t("aperture.validate.range"),
    });
    if (res.kind !== "value") return;
    store.setDrafting({ aperturePx: res.value });
    // ⚠ The SAME key OSNAPS uses. This said "1 pixels" — one message, two copies.
    ctx.echo(tPlural("aperture.set", res.value));
  },
};

/**
 * POLARANG — §2.4: polar tracking "snaps to configurable angular increments
 * (15°, 30°, 45°, …)".
 *
 * **Configurable by nothing, until now.** Both `polarIncrement` and
 * `polarThreshold` were read by `constrain.ts` on every pointer move and written
 * by no command — the same finding, in the same sweep, as the four settings the
 * commands above exist for. §2.4 names the increment as configurable in as many
 * words, which is what makes this a defect rather than a missing feature.
 *
 * **The THRESHOLD is a keyword rather than a second command**, following
 * `GRIDUNIT`'s Major: they are one surface, because a drafter changing the
 * increment is deciding how polar tracking behaves and the window is the other
 * half of that decision.
 */
export const polarAngCommand: CommandDef = {
  id: "settings.polarang",
  title: "Polar Increment",
  aliases: ["polarang", "polarincrement"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.polarIncrement;

    const res = await ctx.getValue({
      prompt: t("polar.prompt.increment", { current }),
      defaultValue: current,
      keywords: ["Threshold"],
      // 180 rather than 90: an increment of 180 tracks the two directions along
      // one line, which is a coarse but meaningful setting. Above it there is
      // only one tracked direction and polar means nothing.
      validate: (v) =>
        v > 0 && v <= 180 ? null : t("polar.validate.increment"),
    });
    if (res.kind === "cancelled") return;

    if (res.kind === "keyword") {
      const threshold = store.drafting.polarThreshold;
      const res2 = await ctx.getValue({
        prompt: t("polar.prompt.trackingWindow", { current: threshold }),
        defaultValue: threshold,
        validate: (v) =>
          v > 0 && v <= 90 ? null : t("polar.validate.trackingWindow"),
      });
      if (res2.kind !== "value") return;
      store.setDrafting({ polarThreshold: res2.value });
      // Said rather than refused: windows that meet or overlap are a legitimate
      // setting — it makes polar snap continuously, which is what other CAD
      // programs do — but a drafter who set it by accident would otherwise wonder
      // why the cursor never comes off a tracked angle.
      const increment = useSettingsStore.getState().drafting.polarIncrement;
      ctx.echo(
        t("polar.echo.trackingWindow", { degrees: res2.value }) +
          (res2.value * 2 >= increment
            ? t("polar.echo.everyDirectionTracks", { increment })
            : ""),
      );
      return;
    }
    if (res.kind !== "value") return;

    store.setDrafting({ polarIncrement: res.value });
    ctx.echo(t("polar.echo.increment", { degrees: res.value }));
  },
};
