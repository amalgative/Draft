import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { registry, titleOf } from "../registryCore";
import { useSettingsStore } from "../../state/settingsStore";
import { hiddenCount, hideTool, showEverything } from "../../ui/ribbonCustom";
import { groupKeyTitle } from "../../ui/shellText";

/**
 * RIBBONTOOLS — hide a command from the ribbon, or put everything back
 * (spec.md §11.3, §11.1).
 *
 * §11.3 asks for hiding "via right-click", and that is built. This is the same
 * state reached by typing, which §11.1 requires of every executable action and
 * §11.4 requires of anything a surface can do: a customisation reachable only by
 * clicking cannot be scripted, cannot be bound, and cannot be undone by someone
 * who has hidden the button they would have right-clicked.
 *
 * **`Show` takes everything back at once rather than one item.** A drafter who
 * wants a specific tool returned right-clicks it — except they cannot, because
 * it is hidden; that is the whole asymmetry of this feature, and the way out has
 * to be blunt. Hiding is per-item because it is aimed; showing is wholesale
 * because it is a rescue.
 */
export const ribbonToolsCommand: CommandDef = {
  id: "settings.ribbontools",
  title: "Ribbon Tools",
  aliases: ["ribbontools", "rbtools"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const hidden = store.drafting.hiddenRibbon;

    const which = await ctx.getString({
      prompt: t("ribbonTools.prompt.which"),
      keywords: ["Show", "List"],
    });
    if (which.kind === "cancelled") return;

    if (which.kind === "keyword" && which.keyword === "List") {
      if (!hiddenCount(hidden)) {
        ctx.echo(t("ribbonTools.echo.noneHidden"));
        return;
      }
      const tools = hidden.tools.map((id) => titleOf(id));
      const panels = hidden.groups.map((k) =>
        t("ribbonTools.label.panel", { name: groupKeyTitle(k) }),
      );
      ctx.echo(t("ribbonTools.echo.hiddenList", { list: [...panels, ...tools].join(", ") }));
      return;
    }

    if (which.kind === "keyword" && which.keyword === "Show") {
      const n = hiddenCount(hidden);
      store.setDrafting({ hiddenRibbon: showEverything() });
      // ⚠⚠ A plural key of its OWN rather than `count.items` inside a sentence.
      // French agrees the participle with the count — *un élément affiché*, *des
      // éléments affichés* — so the noun and the verb have to live in the same
      // string for the plural rule to reach both.
      ctx.echo(
        n ? tPlural("ribbonTools.echo.shownAgain", n) : t("ribbonTools.echo.nothingWasHidden"),
      );
      return;
    }

    if (which.kind !== "string") return;
    // By NAME, because a drafter types LINE and not `draw.line` — ids are
    // §3.11's handles and belong to the machine.
    const target = registry.resolve(which.value) ?? registry.get(which.value.trim());
    if (!target) {
      ctx.echo(t("command.refuse.noSuchCommand", { name: which.value.trim() }), "error");
      return;
    }
    store.setDrafting({ hiddenRibbon: hideTool(hidden, target.id) });
    // ⚠ `titleOf`, not `target.title` — the raw field is the canonical English
    // and renders untranslated; `commandTitle` behind `titleOf` is the reader.
    ctx.echo(t("ribbonTools.echo.hidden", { name: titleOf(target.id) }));
  },
};
