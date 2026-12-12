import { t } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { onOffPrompt } from "../format";
import type { CommandDef } from "../types";

/**
 * PROJMODE — whether TRIM and EXTEND cut against entities on OTHER planes
 * (spec.md §6.8's apparent-intersection bullet, resolved in §16.6).
 *
 * §16.6: "entities crossing only in projection trim against the view-plane
 * projection, and each entity keeps its own plane and elevation. A wall line
 * trimmed against a roof line seen in plan stays on the wall's plane. Trimming
 * entities that are not coplanar is off by default and is a setting, because
 * silently trimming against something that isn't there is worse than a trim that
 * doesn't happen."
 *
 * The name is the conventional one, which is §0.1's familiarity principle doing its
 * job — a drafter who has ever typed `PROJMODE` means this. What Draft's has is two
 * states where the conventional one has three: other CAD programs distinguish the
 * current UCS's XY plane from the current VIEW plane, and Draft's 2D pane is a
 * fixed top view (§16.1), so those are the same plane and a third option would
 * name a distinction the pane cannot make.
 */
export const projModeCommand: CommandDef = {
  id: "settings.projmode",
  title: "Projection Mode",
  aliases: ["projmode"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.trimAcrossPlanes;
    const res = await ctx.getValue({
      prompt: onOffPrompt(
        t("projmode.subject"),
        current,
        t("projmode.on"),
        // A VERB, because the prompt now reads "OFf to …" and "OFf to coplanar
        // only" is not a sentence. It said "0 to coplanar only" before and was
        // no better; a bare adjective only parsed as an option label because
        // the number in front of it made the line read as a list.
        t("projmode.off"),
      ),
      keywords: ["ON", "OFf"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ trimAcrossPlanes: next });
    ctx.echo(t(next ? "projmode.echo.on" : "projmode.echo.off"));
  },
};
