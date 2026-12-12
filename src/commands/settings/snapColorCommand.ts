import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { t } from "../../i18n/t";

/**
 * SNAPCOLOR — the colour of the object-snap marker and its aperture (§2.5).
 *
 * ⚠ **The marker had no colour setting at all until 2026-08-20.** `DrawingView`
 * read `--snap-marker` from the stylesheet and nothing could change it, so a
 * drafter working over yellow-heavy geometry — or anyone who cannot pick amber
 * out of their drawing — had no way to move it.
 *
 * ⚠⚠ **Empty means DEFER TO THE THEME, and that is why the default is `""`
 * rather than today's amber.** Seeding the current value would pin the marker to
 * whatever the theme happened to be the first time this shipped, and a later
 * light/dark switch would leave it stranded. `RESET` / an empty answer hands it
 * back.
 *
 * ⚠ Validated rather than trusted: the value reaches CSS, and a string that is
 * not a colour fails SILENTLY there — the marker would simply stop being drawn
 * in the colour asked for, with nothing said. `#rgb`, `#rrggbb` and the CSS
 * named colours a browser accepts are all allowed, which is checked by asking
 * the browser rather than by a pattern of our own.
 */

/**
 * Does the platform accept this as a colour?
 *
 * ⚠ Asked of the DOM rather than matched against a regex, because the set of
 * legal CSS colours is large, versioned, and not ours to enumerate — a regex
 * here would reject `rebeccapurple` and accept `#gggggg` on a bad day. Falls
 * back to a conservative hex test where there is no DOM (vitest).
 */
export function isColor(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (typeof document === "undefined") return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
  const probe = document.createElement("span");
  probe.style.color = "";
  probe.style.color = v;
  return probe.style.color !== "";
}

export const snapColorCommand: CommandDef = {
  id: "settings.snapcolor",
  title: "Snap Marker Color",
  aliases: ["snapcolor", "snapcolour", "osnapcolor"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const current = store.drafting.snapMarkerColor;
    const res = await ctx.getString({
      prompt: current
        ? t("snapColor.prompt.pick", { current })
        : t("snapColor.prompt.pickTheme"),
      keywords: ["Reset"],
      validate: (v) =>
        isColor(v) ? null : t("snapColor.validate.color"),
    });
    if (res.kind === "keyword" && res.keyword === "Reset") {
      store.setDrafting({ snapMarkerColor: "" });
      ctx.echo(t("snapColor.theme"));
      return;
    }
    if (res.kind !== "string") return;
    store.setDrafting({ snapMarkerColor: res.value.trim() });
    ctx.echo(t("snapColor.set", { color: res.value.trim() }));
  },
};
