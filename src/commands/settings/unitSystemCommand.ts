import { UNIT_SYSTEM_PREFS, resolveUnitSystem, type UnitSystemPref } from "../../engine/units/unitSystem";
import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { syncDefaultDrawingUnits } from "../../state/documents";
import type { CommandDef } from "../types";

const KEYWORDS = ["Auto", "Imperial", "Metric"] as const;
const BY_KW: Record<(typeof KEYWORDS)[number], UnitSystemPref> = {
  Auto: "auto",
  Imperial: "imperial",
  Metric: "metric",
};

export const unitSystemCommand: CommandDef = {
  id: "settings.unitsystem",
  title: "Unit System",
  aliases: ["unitsystem"],

  async run(ctx) {
    const st = useSettingsStore.getState();
    const cur = st.drafting.defaultUnitSystem;
    const resolved = resolveUnitSystem(st.drafting.language, cur);
    const res = await ctx.getString({
      prompt: t("unitSystem.prompt.which", { current: t(`settings.unitSystem.${cur}`), resolved: t(`settings.unitSystem.${resolved}`) }),
      keywords: [...KEYWORDS],
      defaultValue: cur === "imperial" ? "Imperial" : cur === "metric" ? "Metric" : "Auto",
    });
    if (res.kind !== "keyword") return;
    const next = BY_KW[res.keyword as (typeof KEYWORDS)[number]];
    if (!next || !UNIT_SYSTEM_PREFS.includes(next)) return;
    st.setDrafting({ defaultUnitSystem: next });
    syncDefaultDrawingUnits();
    const nextResolved = resolveUnitSystem(useSettingsStore.getState().drafting.language, next);
    ctx.echo(
      t("unitSystem.echo.set", {
        pref: t(`settings.unitSystem.${next}`),
        resolved: t(`settings.unitSystem.${nextResolved}`),
      }),
    );
  },
};
