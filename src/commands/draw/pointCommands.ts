import type { CommandDef } from "../types";
import { t, tPlural } from "../../i18n/t";
import { makePoint } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import {
  POINT_STYLES,
  type PointStyle,
} from "../../engine/render/entityRenderer";
import { chooseKeyword } from "../draw3d/prompts";

/**
 * POINT, PDMODE and PDSIZE (spec.md §5.7).
 *
 * **§5.7 is fully specified and was entirely unbuilt**, which an audit of §15's
 * alias table found: `PO` is documented there and reached POLARANG by prefix.
 * The consequence ran deeper than a missing command — §2.5's **Node snap had no
 * candidate generator at all**, because nothing in the entity model could ever
 * produce one. The kind was in the snap table, in the priority tiers and in the
 * tooltip labels, and it could never fire. Building the entity is what makes it
 * real.
 *
 * **The symbol is a SETTING, not a field**, and that is §5.7's own decision:
 * "changing either updates every point in the drawing immediately". Two points
 * at different sizes would be two symbols meaning the same thing, and the Node
 * snap would have to explain which of them it landed on.
 *
 * **It LOOPS until Escape**, like every §5 draw command: a drafter placing
 * setting-out points places several.
 */
export const pointCommand: CommandDef = {
  id: "draw.point",
  title: "Point",
  aliases: ["point", "po"],

  async run(ctx) {
    let placed = 0;
    for (;;) {
      const res = await ctx.getPoint({
        prompt: placed ? t("point.prompt.next") : t("point.prompt.first"),
      });
      if (res.kind !== "point") break;
      ctx.commit([makePoint(ctx.nextId(), res.point, ctx.drawing.activeLayer)], "Point");
      placed++;
    }
    if (placed) ctx.echo(tPlural("point.echo.placed", placed));
  },
};

/**
 * PDMODE — which of §5.7's five shapes every point draws as.
 *
 * By NAME rather than by the conventional bitfield, which §5.7 asks for in as many
 * words ("by name — `dot`, `cross`, `x`, `circle-cross`, `square`"). A drafter
 * who has to remember that 34 means "circle with a cross" is remembering an
 * encoding, not a preference.
 */
const STYLE_LABEL: Record<PointStyle, string> = {
  dot: "Dot",
  cross: "Cross",
  x: "X",
  "circle-cross": "CircleCross",
  square: "Square",
};

export const pdModeCommand: CommandDef = {
  id: "settings.pdmode",
  title: "Point Style",
  aliases: ["pdmode", "pointstyle", "ddptype"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.pointStyle;
    const chosen = await chooseKeyword(
      ctx,
      "Point style",
      POINT_STYLES.map((s) => STYLE_LABEL[s]),
      STYLE_LABEL[current],
    );
    if (!chosen) return;
    const style = POINT_STYLES.find((s) => STYLE_LABEL[s] === chosen);
    if (!style) return;
    useSettingsStore.getState().setDrafting({ pointStyle: style });
    // ⚠ `STYLE_LABEL` is the typed KEYWORD `chooseKeyword` offers, so it is
    // substituted and stays canonical — the drafter reads back what they typed.
    ctx.echo(t("point.echo.style", { style: STYLE_LABEL[style] }));
  },
};

/**
 * PDSIZE — how big the symbol is, and IN WHAT UNITS.
 *
 * **A value plus an explicit mode**, which §5.7 specifies against the conventional sign
 * trick: there, a negative number means "percentage of the viewport" and a
 * positive one means world units, which is a rule to remember rather than a
 * thing to say. Relative is the DEFAULT, because a setting-out point should stay
 * the same size on screen however far the drafter zooms.
 */
/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. An echo whose argument is a bare TERNARY does not — the detector
 * reads the call's first token and cannot see inside one, deliberately.
 */
const pointSizeMessage = (relative: boolean, value: number): string =>
  relative
    ? t("point.echo.sizeRelative", { value })
    : t("point.echo.sizeAbsolute", { value });

export const pdSizeCommand: CommandDef = {
  id: "settings.pdsize",
  title: "Point Size",
  aliases: ["pdsize", "pointsize"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.pointSize;
    const mode = await chooseKeyword(
      ctx,
      t("point.prompt.sizeMode"),
      ["Relative", "Absolute"],
      current.mode === "relative" ? "Relative" : "Absolute",
    );
    if (!mode) return;
    const relative = mode === "Relative";

    const res = await ctx.getValue({
      prompt: relative
        ? t("point.prompt.sizeRelative", { current: current.value })
        : t("point.prompt.sizeAbsolute", { current: current.value }),
      defaultValue: current.value,
      validate: (v) =>
        v > 0 && (!relative || v <= 100)
          ? null
          : relative
            ? t("point.validate.sizeRelative")
            : t("point.validate.sizeAbsolute"),
    });
    if (res.kind !== "value") return;

    useSettingsStore.getState().setDrafting({
      pointSize: { mode: relative ? "relative" : "absolute", value: res.value },
    });
    ctx.echo(pointSizeMessage(relative, res.value));
  },
};
