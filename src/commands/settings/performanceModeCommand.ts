import { t } from "../../i18n/t";
import { PERFORMANCE_MODES, type PerformanceMode } from "../../engine/performanceMode";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * PERFMODE / LOWPOWER — switch between Auto, Balanced, Low-Power, and High
 * Quality graphics & viewport budgets for both 2D and 3D panes.
 */
export const performanceModeCommand: CommandDef = {
  id: "settings.performanceMode",
  title: "Performance Mode",
  aliases: ["perfmode", "lowpower", "graphicsmode"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.performanceMode;
    const res = await ctx.getString({
      prompt: t("perfMode.prompt", { current }),
      defaultValue: current,
      keywords: [...PERFORMANCE_MODES],
    });
    if (res.kind === "cancelled") return;
    const chosen = res.kind === "keyword" ? res.keyword : res.value;
    const raw = chosen.trim().toLowerCase();
    const matched = PERFORMANCE_MODES.find((m) => m.toLowerCase() === raw);
    if (!matched) {
      ctx.echo(t("perfMode.invalid", { choices: PERFORMANCE_MODES.join(" / ") }));
      return;
    }
    useSettingsStore.getState().setDrafting({ performanceMode: matched as PerformanceMode });
    ctx.echo(t("perfMode.set", { mode: matched }));
  },
};
