import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import type { DxfVersion } from "../../engine/export/dxfVersion";

/**
 * DXFVERSION — which DXF release EXPORT writes (spec.md §13.2).
 *
 * ⚠ **A setting, not a prompt on every save.** Which release a drafter needs is
 * a property of who they exchange files WITH — one office's plotter, one
 * client's viewer nobody has updated in twenty years — and not of the drawing in
 * front of them. Asking on each export would ask a question whose answer never
 * changes, which is how a prompt becomes something people dismiss without
 * reading.
 *
 * ⚠ **R2000 is the default and this is how R12 comes back.** §13.2 records why
 * the default moved: every loss the R12 export reports — true colour,
 * lineweights, LWPOLYLINE, a real HATCH, a real DIMENSION — follows from the
 * version rather than from anything Draft cannot express.
 */
const VERSION_NAME: Record<DxfVersion, string> = {
  R2000: "R2000",
  R12: "R12",
};

export const dxfVersionCommand: CommandDef = {
  id: "settings.dxfversion",
  title: "DXF Export Version",
  aliases: ["dxfversion"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const res = await ctx.getString({
      prompt: t("dxf.prompt.version", { current: VERSION_NAME[store.drafting.dxfVersion] }),
      // ⚠ The keywords are the RELEASE NAMES and do not translate, for the same
      // reason a command name does not: `R2000` is what the format calls itself
      // and what a recipient's software will say back.
      keywords: ["R2000", "R12"],
    });
    if (res.kind !== "keyword") return;
    const version = res.keyword.toUpperCase() as DxfVersion;
    store.setDrafting({ dxfVersion: version });
    // ⚠ TWO calls, not one `ctx.echo(cond ? … : …)`. `echoInventory.test.ts`
    // reads the call's FIRST TOKEN, so a ternary opens with `version` and lists
    // this file as holding an unkeyed echo — on a floor that only shrinks. The
    // same shape caught §3.6's SELECT the same day.
    if (version === "R12") ctx.echo(t("dxf.echo.versionR12"));
    else ctx.echo(t("dxf.echo.versionR2000"));
  },
};
