import {
  PAPER_SIZES,
  allPaperSizes,
  type CustomPaperSize,
} from "../../engine/scene/layout";
import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * PAPERSIZE — manage custom paper stocks saved in user settings.
 *
 * Custom sizes appear alongside built-in `PAPER_SIZES` in LAYOUT, PAGESETUP,
 * PLOT, PLOTPREVIEW, PUBLISH, and the Sheet panel.
 */
export const customPaperCommand: CommandDef = {
  id: "layout.papersize",
  title: "Custom Paper Sizes",
  aliases: ["papersize", "custompaper", "papersizes"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.customPaperSizes;

    const actionRes = await ctx.getString({
      prompt: t("paperSize.prompt.action"),
      keywords: ["Add", "Remove", "List"],
      defaultValue: "Add",
    });
    if (actionRes.kind === "cancelled") return;
    const action = (actionRes.kind === "keyword" ? actionRes.keyword : actionRes.value).trim().toLowerCase();

    if (action.startsWith("l")) {
      if (current.length === 0) {
        ctx.echo(t("paperSize.echo.none"));
        return;
      }
      for (const c of current) {
        ctx.echo(
          t("paperSize.echo.entry", {
            name: c.name,
            width: c.width,
            height: c.height,
            unit: c.unit === "millimeters" ? t("paperSize.unit.mm") : t("paperSize.unit.in"),
          }),
        );
      }
      return;
    }

    if (action.startsWith("r")) {
      if (current.length === 0) {
        ctx.echo(t("paperSize.echo.none"));
        return;
      }
      const nameRes = await ctx.getString({
        prompt: t("paperSize.prompt.removeName"),
      });
      if (nameRes.kind !== "string") return;
      const target = nameRes.value.trim().toLowerCase();
      const next = current.filter((c) => c.name.toLowerCase() !== target);
      if (next.length === current.length) {
        ctx.echo(t("paperSize.echo.notFound", { name: nameRes.value.trim() }), "error");
        return;
      }
      store.setDrafting({ customPaperSizes: next });
      ctx.echo(t("paperSize.echo.removed", { name: nameRes.value.trim() }));
      return;
    }

    const builtinLower = new Set(Object.keys(PAPER_SIZES).map((k) => k.toLowerCase()));
    const nameRes = await ctx.getString({
      prompt: t("paperSize.prompt.name"),
      validate: (v) => {
        const trimmed = v.trim();
        if (!trimmed) return t("paperSize.validate.nameRequired");
        if (builtinLower.has(trimmed.toLowerCase())) return t("paperSize.validate.builtin");
        return null;
      },
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();

    const widthRes = await ctx.getString({
      prompt: t("paperSize.prompt.width"),
      validate: (v) => {
        const n = Number(v.trim());
        return Number.isFinite(n) && n > 0 ? null : t("paperSize.validate.positiveNumber");
      },
    });
    if (widthRes.kind !== "string") return;
    const width = Number(widthRes.value.trim());

    const heightRes = await ctx.getString({
      prompt: t("paperSize.prompt.height"),
      validate: (v) => {
        const n = Number(v.trim());
        return Number.isFinite(n) && n > 0 ? null : t("paperSize.validate.positiveNumber");
      },
    });
    if (heightRes.kind !== "string") return;
    const height = Number(heightRes.value.trim());

    const metricDefault = store.units.baseUnit === "millimeters" || store.units.baseUnit === "centimeters" || store.units.baseUnit === "meters";
    const unitRes = await ctx.getString({
      prompt: t("paperSize.prompt.unit"),
      keywords: ["Inches", "Millimeters"],
      defaultValue: metricDefault ? "Millimeters" : "Inches",
    });
    if (unitRes.kind === "cancelled") return;
    const unitWord = (unitRes.kind === "keyword" ? unitRes.keyword : unitRes.value).trim().toLowerCase();
    const unit: CustomPaperSize["unit"] = unitWord.startsWith("m") ? "millimeters" : "inches";

    const entry: CustomPaperSize = { name, width, height, unit };
    const next = [...current.filter((c) => c.name.toLowerCase() !== name.toLowerCase()), entry];
    store.setDrafting({ customPaperSizes: next });
    void allPaperSizes();
    ctx.echo(
      t("paperSize.echo.added", {
        name,
        width,
        height,
        unit: unit === "millimeters" ? t("paperSize.unit.mm") : t("paperSize.unit.in"),
      }),
    );
  },
};
