import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import type { RibbonAlign, RibbonIconSize } from "../../ui/ribbonLayout";

/**
 * RIBBONICONS and RIBBONALIGN — §11.3's two appearance settings.
 *
 * Two commands rather than one with sub-keywords, because they are two
 * unrelated preferences and a drafter changing the icon size should not have to
 * read past an alignment prompt to get there. §11.1's rule is one id per
 * executable action, and "make the icons bigger" is one action.
 *
 * **Both default to what the ribbon already looked like**, which is the only
 * acceptable default for a preference added to a surface people are using: a
 * setting that changes something the day it appears is indistinguishable from a
 * regression.
 */
/**
 * ⚠ Explicit maps rather than keys built by template — see `ribbonDockCommand`.
 * ⚠⚠ `ALIGN_NAME` is keyed by the STORED token, which is `centre` and not
 * `center`: the typed keyword is display vocabulary and the stored one is
 * identity, and this file already carries the note about why they differ.
 */
const ICON_SIZE_NAME: Record<RibbonIconSize, StringKey> = {
  small: "ribbon.iconSize.small",
  medium: "ribbon.iconSize.medium",
  large: "ribbon.iconSize.large",
};

const ALIGN_NAME: Record<RibbonAlign, StringKey> = {
  left: "ribbon.align.left",
  // ⚠ The stored token is `centre` and the KEY is `center`. The token is
  // identity and persisted (see the note below); the key is code, and
  // `canonicalIsUS` rightly refuses a British spelling in the canonical.
  centre: "ribbon.align.center",
  right: "ribbon.align.right",
};

export const ribbonIconsCommand: CommandDef = {
  id: "settings.ribbonicons",
  title: "Ribbon Icon Size",
  aliases: ["ribbonicons", "rbicons"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const res = await ctx.getString({
      prompt: t("ribbon.prompt.iconSize", {
        size: t(ICON_SIZE_NAME[store.drafting.ribbonIconSize]),
      }),
      keywords: ["Small", "Medium", "Large"],
    });
    if (res.kind !== "keyword") return;
    const size = res.keyword.toLowerCase() as RibbonIconSize;
    store.setDrafting({ ribbonIconSize: size, showRibbon: true });
    ctx.echo(t("ribbon.echo.iconSize", { size: t(ICON_SIZE_NAME[size]) }));
  },
};

export const ribbonAlignCommand: CommandDef = {
  id: "settings.ribbonalign",
  title: "Ribbon Alignment",
  aliases: ["ribbonalign", "rbalign"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const res = await ctx.getString({
      // Named for what it does in a SIDE dock too: the same property means top,
      // middle and bottom when the panels run down the screen, and a prompt that
      // only spoke about left and right would be wrong half the time.
      prompt: t("ribbon.prompt.align", {
        align: t(ALIGN_NAME[store.drafting.ribbonAlign]),
      }),
      keywords: ["Left", "Center", "Right"],
    });
    if (res.kind !== "keyword") return;
    /**
     * ⚠⚠ **A MAP, not `toLowerCase()`, and the difference is a stored setting.**
     *
     * The keyword became `Center` when Draft's English went US-canonical
     * (the ruling of 2026-08-21). The PERSISTED value did not: drafters have
     * `"centre"` in their `settings.json` already and `tokens.css` styles
     * `.ribbon.align-centre`. `toLowerCase()` silently bridged the two while
     * they agreed, and would have written an invalid `"center"` the moment they
     * stopped — **the cast `as RibbonAlign` made it compile and no test
     * existed**, so it would have shipped as a ribbon that stopped centring.
     *
     * ⚠ The typed word is DISPLAY vocabulary; the stored token is IDENTITY.
     * Same split as everywhere else here, and this is the seam between them.
     */
    const ALIGN_FOR: Record<string, RibbonAlign> = {
      Left: "left",
      Center: "centre",
      Right: "right",
    };
    const align = ALIGN_FOR[res.keyword];
    if (!align) return;
    store.setDrafting({ ribbonAlign: align, showRibbon: true });
    ctx.echo(t("ribbon.echo.align", { align: t(ALIGN_NAME[align]) }));
  },
};
