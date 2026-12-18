import { t } from "../../i18n/t";
import type { CommandDef } from "../types";
import { registry, titleOf } from "../registryCore";
import {
  DEFAULT_KEYBINDINGS,
  bindingRefusal,
  formatChord,
  lookupBinding,
  normalizeChord,
  resolveBindings,
  type KeyBinding,
} from "../keybindings";
import { useSettingsStore } from "../../state/settingsStore";

/** macOS spells its modifiers with glyphs; everywhere else spells them out. */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
}

const extraBindings: KeyBinding[] = [];

/** Register additional contextual keybindings from lazy workspace loaders (e.g. BIM). */
export function registerExtraBindings(bindings: readonly KeyBinding[]): void {
  for (const b of bindings) {
    if (!extraBindings.some((e) => e.key === b.key && e.command === b.command && e.when === b.when)) {
      extraBindings.push(b);
    }
  }
}

/** The bindings in force: shipped defaults (plus loaded workspace bindings) with the drafter's overrides over them. */
export function activeBindings(): KeyBinding[] {
  return resolveBindings(
    [...DEFAULT_KEYBINDINGS, ...extraBindings],
    useSettingsStore.getState().drafting.keyOverrides,
    (m) => console.warn(m),
  );
}

/**
 * KEYBIND — rebind a chord (spec.md §11.1).
 *
 * The key half of what `ALIAS` does for typed shorthands, and a COMMAND for the
 * same reason: §11.1's first line is that every executable action has an id, and
 * a settings file with nowhere to set it is the "mechanism built and
 * unreachable" mistake this project has now written down five times.
 *
 * **Only the drafter's own entries are stored.** The shipped table stays in
 * `keybindings.ts` and is merged underneath at read time, so a shortcut added in
 * a later build reaches everyone — including drafters who rebound something else
 * years earlier.
 */
export const keybindCommand: CommandDef = {
  id: "settings.keybind",
  title: "Keyboard Shortcut",
  aliases: ["keybind", "cui"],

  async run(ctx) {
    const store = useSettingsStore.getState();
    const overrides = store.drafting.keyOverrides;
    const mac = isMacPlatform();
    const known = (id: string) => registry.get(id) !== undefined;

    const which = await ctx.getString({
      prompt: t("keybind.prompt.chord"),
      keywords: ["List", "Reset"],
    });
    if (which.kind === "cancelled") return;

    if (which.kind === "keyword" && which.keyword === "List") {
      const rows = activeBindings()
        .filter((b) => known(b.command))
        .map(
          (b) =>
            `${formatChord(b.key, mac)} → ${titleOf(b.command)}` +
            (b.when ? t("keybind.label.when", { when: b.when }) : ""),
        );
      ctx.echo(rows.join(", "));
      return;
    }

    if (which.kind === "keyword" && which.keyword === "Reset") {
      store.setDrafting({ keyOverrides: [] });
      ctx.echo(t("keybind.echo.reset"));
      return;
    }

    if (which.kind !== "string") return;
    const why = bindingRefusal(which.value);
    if (why) {
      ctx.echo(why, "error");
      return;
    }
    const key = normalizeChord(which.value);
    // Looked up with an EMPTY context, so what is reported is the binding that
    // always applies rather than one that happens to hold right now — a drafter
    // asking what Delete does should not get a different answer depending on
    // whether something is selected.
    const current = lookupBinding(activeBindings(), key, {}, known);

    const to = await ctx.getString({
      // ⚠ `titleOf`, not `registry.get(...)?.title` — the field is the canonical
      // English and rendered untranslated here.
      // ⚠⚠ Two keys, for the French negation — see `aliasCommand`.
      prompt: current
        ? t("keybind.prompt.reassign", {
            chord: formatChord(key, mac),
            command: titleOf(current.command),
          })
        : t("keybind.prompt.reassignNothing", { chord: formatChord(key, mac) }),
      keywords: ["Unbind", "Default"],
    });
    if (to.kind === "cancelled") return;

    // A drafter's own entry for this chord, whichever way this ends.
    const rest = overrides.filter((b) => !(b.key === key && b.when === undefined));

    if (to.kind === "keyword" && to.keyword === "Default") {
      store.setDrafting({ keyOverrides: rest });
      const back = lookupBinding(resolveBindings(DEFAULT_KEYBINDINGS, rest), key, {}, known);
      ctx.echo(
        t("keybind.echo.default", { chord: formatChord(key, mac) }) +
          (back
            ? t("keybind.echo.defaultIs", { command: titleOf(back.command) })
            : t("keybind.echo.defaultNothing")),
      );
      return;
    }

    if (to.kind === "keyword" && to.keyword === "Unbind") {
      // An empty command is the cascade's UNBIND, and it has to be stored rather
      // than merely absent: removing an entry a drafter never wrote is not
      // something a merge over the shipped defaults can express.
      store.setDrafting({ keyOverrides: [...rest, { key, command: "" }] });
      ctx.echo(t("keybind.echo.unbound", { chord: formatChord(key, mac) }));
      return;
    }

    if (to.kind !== "string") return;
    // Resolved by NAME, because a drafter types PLOT and not `layout.plot` —
    // ids are §3.11's handles and belong to the machine.
    const target = registry.resolve(to.value) ?? registry.get(to.value.trim());
    if (!target) {
      ctx.echo(t("command.refuse.noSuchCommand", { name: to.value.trim() }), "error");
      return;
    }

    store.setDrafting({ keyOverrides: [...rest, { key, command: target.id }] });
    const lost = current && current.command !== target.id ? registry.get(current.command) : null;
    ctx.echo(
      t("keybind.echo.bound", { chord: formatChord(key, mac), command: titleOf(target.id) }) +
        (lost ? t("aliasing.echo.lostBy", { command: titleOf(lost.id) }) : ""),
    );
  },
};
