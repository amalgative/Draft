import { t, tPlural } from "../../i18n/t";
import { DEFAULT_DIM_STYLE_ID, type ArrowKind } from "../../engine/scene/dimStyle";
import type { DimensionEntity } from "../../engine/scene/entity";
import {
  applyMLeaderStyleToDrawing,
  applyMLeaderStyleToLeader,
  findMLeaderPreset,
  MLEADER_ARROW_KINDS,
  mleaderStyleFromDrawing,
  patchMLeaderStyle,
  type MLeaderStyle,
} from "../../engine/scene/mleaderStyle";
import { fmtLen } from "../format";
import type { CommandContext, CommandDef } from "../types";

const positiveValidator = (label: string) => (v: number): string | null =>
  v > 0 ? null : label;

function resolveOption(raw: string): string {
  const norm = raw.trim().toLowerCase();
  const options = ["List", "Preset", "Arrow", "Size", "Text", "Landing", "Apply"];
  return options.find((o) => o.toLowerCase() === norm || o.toLowerCase().startsWith(norm)) ?? raw;
}

function echoStatus(ctx: CommandContext, style: MLeaderStyle): void {
  ctx.echo(
    t("mleaderstyle.echo.status", {
      name: style.name,
      arrow: style.arrow,
      arrowSize: fmtLen(style.arrowSize),
      textHeight: fmtLen(style.textHeight),
      landing: fmtLen(style.landingLength),
    }),
  );
}

/** Configure active multileader style presets and apply them to existing leaders. */
export const mleaderStyleCommand: CommandDef = {
  id: "annotate.mleaderstyle",
  title: "Multileader Style",
  aliases: ["mleaderstyle", "mls"],

  async run(ctx: CommandContext) {
    let current = mleaderStyleFromDrawing(ctx.drawing, DEFAULT_DIM_STYLE_ID);
    echoStatus(ctx, current);

    for (;;) {
      const optRes = await ctx.getString({
        prompt: t("mleaderstyle.prompt.option"),
        keywords: ["List", "Preset", "Arrow", "Size", "Text", "Landing", "Apply"],
      });
      if (optRes.kind === "cancelled") return;
      const option = resolveOption(
        optRes.kind === "keyword" ? optRes.keyword : optRes.value,
      );

      switch (option) {
        case "List": {
          current = mleaderStyleFromDrawing(ctx.drawing, DEFAULT_DIM_STYLE_ID);
          echoStatus(ctx, current);
          break;
        }
        case "Preset": {
          const pRes = await ctx.getString({
            prompt: t("mleaderstyle.prompt.preset"),
            keywords: ["Standard", "Architectural", "Callout"],
          });
          if (pRes.kind === "cancelled") break;
          const preset = findMLeaderPreset(
            pRes.kind === "keyword" ? pRes.keyword : pRes.value,
          );
          if (!preset) {
            ctx.refuse(t("mleaderstyle.refuse.unknownPreset"));
            break;
          }
          current = preset;
          applyMLeaderStyleToDrawing(ctx.drawing, current, DEFAULT_DIM_STYLE_ID);
          ctx.echo(t("mleaderstyle.echo.presetApplied", { name: preset.name }));
          break;
        }
        case "Arrow": {
          const aRes = await ctx.getString({
            prompt: t("mleaderstyle.prompt.arrow"),
            keywords: MLEADER_ARROW_KINDS,
          });
          if (aRes.kind === "cancelled") break;
          const rawArrow = (aRes.kind === "keyword" ? aRes.keyword : aRes.value)
            .trim()
            .toLowerCase();
          const matched = MLEADER_ARROW_KINDS.find(
            (k) => k === rawArrow || k.startsWith(rawArrow),
          ) as ArrowKind | undefined;
          if (!matched) {
            ctx.refuse(t("mleaderstyle.refuse.unknownArrow"));
            break;
          }
          current = patchMLeaderStyle(current, { arrow: matched });
          applyMLeaderStyleToDrawing(ctx.drawing, current, DEFAULT_DIM_STYLE_ID);
          echoStatus(ctx, current);
          break;
        }
        case "Size": {
          const vRes = await ctx.getValue({
            prompt: t("mleaderstyle.prompt.arrowSize", { current: fmtLen(current.arrowSize) }),
            defaultValue: current.arrowSize,
            validate: positiveValidator(t("mleaderstyle.refuse.positive")),
          });
          if (vRes.kind !== "value") break;
          current = patchMLeaderStyle(current, { arrowSize: vRes.value });
          applyMLeaderStyleToDrawing(ctx.drawing, current, DEFAULT_DIM_STYLE_ID);
          echoStatus(ctx, current);
          break;
        }
        case "Text": {
          const vRes = await ctx.getValue({
            prompt: t("mleaderstyle.prompt.textHeight", { current: fmtLen(current.textHeight) }),
            defaultValue: current.textHeight,
            validate: positiveValidator(t("mleaderstyle.refuse.positive")),
          });
          if (vRes.kind !== "value") break;
          current = patchMLeaderStyle(current, { textHeight: vRes.value });
          applyMLeaderStyleToDrawing(ctx.drawing, current, DEFAULT_DIM_STYLE_ID);
          echoStatus(ctx, current);
          break;
        }
        case "Landing": {
          const vRes = await ctx.getValue({
            prompt: t("mleaderstyle.prompt.landing", {
              current: fmtLen(current.landingLength),
            }),
            defaultValue: current.landingLength,
            validate: (v) => (v >= 0 ? null : t("mleaderstyle.refuse.nonNegative")),
          });
          if (vRes.kind !== "value") break;
          current = patchMLeaderStyle(current, {
            landingLength: vRes.value,
            dogleg: vRes.value > 0,
          });
          applyMLeaderStyleToDrawing(ctx.drawing, current, DEFAULT_DIM_STYLE_ID);
          echoStatus(ctx, current);
          break;
        }
        case "Apply": {
          const sel = await ctx.getSelection({
            prompt: t("mleaderstyle.prompt.selectLeaders"),
            useExisting: true,
          });
          if (sel.kind !== "selection") break;
          const before = sel.ids
            .map((id) => ctx.drawing.get(id))
            .filter(
              (e): e is DimensionEntity => e?.type === "dimension" && e.dimType === "leader",
            );
          if (before.length === 0) {
            ctx.refuse(t("mleaderstyle.refuse.noLeaders"));
            break;
          }
          const after = before.map((l) => applyMLeaderStyleToLeader(l, current));
          ctx.modify(before, after, "MLEADERSTYLE");
          ctx.echo(tPlural("mleaderstyle.echo.applied", after.length));
          break;
        }
        default:
          ctx.refuse(t("mleaderstyle.refuse.unknownOption"));
          break;
      }
    }
  },
};
