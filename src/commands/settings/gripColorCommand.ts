import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import { t } from "../../i18n/t";
import { isColor } from "./snapColorCommand";

/**
 * GRIPCOLOR — the three grip colours (spec.md §6.11): a grip at rest, the HOT
 * grip, and the ring around a HOVERED one. One command with `Hot` and `Hover`
 * keywords, the way `OSNAPS` carries `Aperture` and `Color`, rather than three
 * commands for one concern.
 *
 * ⚠⚠ **Grips had no colour of their own until 2026-09-28.** The theme carried a
 * `grip` token with a label, and nothing read it: the canvas painted a grip in
 * the ACCENT and a hot one in DANGER, so a drafter could not move grips without
 * moving every accent-coloured control in the app with them. Owner-approved that
 * day: grips are independently settable.
 *
 * ⚠ **Empty means DEFER TO THE THEME** — `SNAPCOLOR`'s rule, for `SNAPCOLOR`'s
 * reason. The theme's grip tokens default to its accent and danger, so a drafter
 * who never runs this sees exactly what they saw before.
 *
 * ⚠ The store writes are LITERAL keys, not `{ [field]: v }`: `settable.test.ts`
 * finds a setting's writer by its literal key, and a computed one hides it.
 *
 * ⚠ It EMITS `theme:changed`, as the settings panel does — the repaint signal
 * every other surface listens for.
 */
export const gripColorCommand: CommandDef = {
  id: "settings.gripcolor",
  title: "Grip Color",
  aliases: ["gripcolor", "gripcolour"],

  async run(ctx) {
    const d = useSettingsStore.getState().drafting;
    const first = await ctx.getString({
      prompt: d.gripColor
        ? t("gripColor.prompt.pick", { current: d.gripColor })
        : t("gripColor.prompt.pickTheme"),
      keywords: ["Hot", "Hover", "Reset"],
      validate: (v) => (isColor(v) ? null : t("gripColor.validate.color")),
    });
    const store = () => useSettingsStore.getState();
    const repaint = () => bus.emit("theme:changed", undefined);

    if (first.kind === "keyword" && first.keyword === "Reset") {
      store().setDrafting({ gripColor: "" });
      repaint();
      ctx.echo(t("gripColor.theme"));
      return;
    }
    if (first.kind === "string") {
      const v = first.value.trim();
      store().setDrafting({ gripColor: v });
      repaint();
      ctx.echo(t("gripColor.set", { color: v }));
      return;
    }
    if (first.kind !== "keyword") return;

    if (first.keyword === "Hot") {
      const cur = d.gripHotColor;
      const res = await ctx.getString({
        prompt: cur ? t("gripHot.prompt.pick", { current: cur }) : t("gripHot.prompt.pickTheme"),
        keywords: ["Reset"],
        validate: (v) => (isColor(v) ? null : t("gripColor.validate.color")),
      });
      if (res.kind === "keyword" && res.keyword === "Reset") {
        store().setDrafting({ gripHotColor: "" });
        repaint();
        ctx.echo(t("gripHot.theme"));
      } else if (res.kind === "string") {
        const v = res.value.trim();
        store().setDrafting({ gripHotColor: v });
        repaint();
        ctx.echo(t("gripHot.set", { color: v }));
      }
      return;
    }

    if (first.keyword === "Hover") {
      const cur = d.gripHoverColor;
      const res = await ctx.getString({
        prompt: cur ? t("gripHover.prompt.pick", { current: cur }) : t("gripHover.prompt.pickTheme"),
        keywords: ["Reset"],
        validate: (v) => (isColor(v) ? null : t("gripColor.validate.color")),
      });
      if (res.kind === "keyword" && res.keyword === "Reset") {
        store().setDrafting({ gripHoverColor: "" });
        repaint();
        ctx.echo(t("gripHover.theme"));
      } else if (res.kind === "string") {
        const v = res.value.trim();
        store().setDrafting({ gripHoverColor: v });
        repaint();
        ctx.echo(t("gripHover.set", { color: v }));
      }
    }
  },
};
