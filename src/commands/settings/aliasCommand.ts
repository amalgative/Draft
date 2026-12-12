import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { registry, titleOf } from "../registryCore";
import { aliasRefusal, effectiveAliases } from "../aliases";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * ALIAS — reassign what a typed shorthand runs (spec.md §11.1, §0.1).
 *
 * §0.1 promised this in its very first table: the conventional `.pgp` becomes "VS
 * Code-style JSON: `settings.json`, `keybindings.json`". Aliases are DATA
 * (`plan.md` §3.12), and a drafter who has typed `C` for COPY for twenty years
 * has to be able to have it whatever Draft ships.
 *
 * A COMMAND as well as a settings file, for the reason `VIEWTRANS` records: a
 * setting with nowhere to set it is the "mechanism built and unreachable"
 * mistake this project has now written down four times. And the menu reads the
 * same overrides, so reassigning `C` moves the shorthand shown beside Circle
 * onto Copy without anything being told to refresh.
 */
export const aliasCommand: CommandDef = {
  id: "settings.alias",
  title: "Command Alias",
  aliases: ["alias", "pgp"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const overrides = store.drafting.aliasOverrides;

    const which = await ctx.getString({
      prompt: t("aliasing.prompt.which"),
      keywords: ["List", "Reset"],
    });
    if (which.kind === "cancelled") return;

    if (which.kind === "keyword" && which.keyword === "List") {
      const entries = Object.entries(overrides);
      ctx.echo(
        entries.length
          ? entries.map(([a, id]) => `${a.toUpperCase()} → ${titleOf(id)}`).join(", ")
          : t("aliasing.echo.noneReassigned"),
      );
      return;
    }

    if (which.kind === "keyword" && which.keyword === "Reset") {
      store.setDrafting({ aliasOverrides: {} });
      registry.setAliasOverrides({});
      ctx.echo(t("aliasing.echo.reset"));
      return;
    }

    if (which.kind !== "string") return;
    const alias = which.value.trim().toLowerCase();
    const current = registry.resolve(alias);
    const to = await ctx.getString({
      // ⚠ `titleOf`, not `current.title` — the field is canonical English.
      // ⚠⚠ TWO keys, not a substituted "nothing". Found by DRIVING: French
      // negates with a PAIR — *ne … rien* — so `{alias} exécute actuellement
      // {runs}` rendered *"« ZZ » exécute actuellement rien"*, which needs an
      // `n'` before the verb that no substituted word can put there. Same
      // shape as the on/off toggles: the sentence differs, not one word in it.
      prompt: current
        ? t("aliasing.prompt.reassign", {
            alias: alias.toUpperCase(),
            command: titleOf(current.id),
          })
        : t("aliasing.prompt.reassignNothing", { alias: alias.toUpperCase() }),
      keywords: ["Clear"],
    });
    if (to.kind === "cancelled") return;

    if (to.kind === "keyword") {
      const { [alias]: _gone, ...rest } = overrides;
      store.setDrafting({ aliasOverrides: rest });
      registry.setAliasOverrides(rest);
      ctx.echo(t("aliasing.echo.cleared", { alias: alias.toUpperCase() }));
      return;
    }

    if (to.kind !== "string") return;
    // Resolved by NAME rather than by id, because a drafter types COPY and not
    // `modify.copy` — ids are §3.11's handles and belong to the machine.
    const target = registry.resolve(to.value) ?? registry.get(to.value.trim());
    if (!target) {
      ctx.echo(t("command.refuse.noSuchCommand", { name: to.value.trim() }), "error");
      return;
    }

    const why = aliasRefusal(alias, target.id, (id) => registry.get(id) !== undefined);
    if (why) {
      ctx.echo(why, "error");
      return;
    }

    const next = { ...overrides, [alias]: target.id };
    store.setDrafting({ aliasOverrides: next });
    registry.setAliasOverrides(next);

    const lost = current && current.id !== target.id ? current : null;
    ctx.echo(
      t("aliasing.echo.assigned", {
        alias: alias.toUpperCase(),
        command: titleOf(target.id),
        aliases: effectiveAliases(target, next).join(", "),
      }) + (lost ? t("aliasing.echo.lostBy", { command: titleOf(lost.id) }) : ""),
    );
  },
};
