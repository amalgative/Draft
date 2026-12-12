import { t, tPlural } from "../../i18n/t";
import type { CommandDef } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { typedInputs } from "../../state/commandLog";
import { abortReplay } from "../macroReplay";
import { bus } from "../../ipc/bus";

/** How many recent inputs `Save` takes when the drafter just presses Enter. */
const DEFAULT_LINES = 10;

/**
 * The inputs a macro is cut from — the last `count`, minus the MACRO line itself.
 *
 * ⚠ **`MACRO` is in the history, because it was typed like everything else.**
 * Saving it would make a macro whose last act is to open the save prompt again,
 * and running that macro would ask a drafter to name a second one. Dropped from
 * the END, which is where it always is.
 */
export function macroSource(count: number, inputs = typedInputs()): string[] {
  // ⚠ The ALIAS exactly, not a prefix. `/^ma?c?r?o?\b/i` was the first attempt
  // and it matches a bare `M` — which is MOVE's alias — so a macro saved right
  // after a MOVE would have silently lost it. A pattern loose enough to catch
  // typos of its own name is loose enough to eat somebody else's command.
  const self = inputs.length - 1;
  const usable =
    self >= 0 && inputs[self].trim().toLowerCase() === "macro" ? inputs.slice(0, self) : inputs;
  return count > 0 ? usable.slice(-count) : [];
}

/**
 * MACRO — save a run of typed inputs, and play it back (spec.md §10.4's `[OPEN]`).
 *
 * *"History entries should be structured well enough that a selected run of
 * inputs can later be saved and replayed as a macro."* They were. What was
 * missing was that nothing could READ them — the log lived in React state — and
 * that is what `state/commandLog.ts` fixed.
 *
 * ⚠ **RETROSPECTIVE, not a recorder.** There is no `MACRO Record` / `Stop`,
 * because §10.4 asks for "a selected run of INPUTS" from history rather than a
 * capture mode — and the difference is the whole ergonomics of it. A recorder
 * must be started BEFORE you know the sequence was worth keeping; this is used
 * after, which is when a drafter actually finds out.
 *
 * ⚠ **It replays TYPED LINES, not commands.** A macro is exactly what you would
 * have typed, so it goes through the same `submitLine` a keystroke does — which
 * is why that rule had to leave `App.tsx`. Anything a drafter can type, a macro
 * can do, including the coordinates; anything they did with the MOUSE is not in
 * the history and is not in the macro. **That limit is inherent to what §10.4
 * asks for**, and it is stated at the save prompt rather than discovered on
 * playback.
 */
export const macroCommand: CommandDef = {
  id: "settings.macro",
  title: "Macro",
  aliases: ["macro"],

  async run(ctx) {
    /**
     * ⚠⚠ **The history SNAPSHOT, taken before this command asks anything.**
     *
     * Found by driving, and it is worse than it first looks. `MACRO`'s own
     * prompts are answered by TYPING, so `Save`, the line count and the name all
     * land in the history as inputs — and a `macroSource` reading the live log
     * cuts its run from the answers to its own questions. The saved macro came
     * out as `["10,10", "0,10", "C", "MACRO", "Save", "6"]`, which on playback
     * fed "6" to a CIRCLE prompt and reported success.
     *
     * ⚠ **The headless tests could not see it**: they pass `macroSource` an
     * explicit array, so the live-history path — the only one the app uses — had
     * no reader. A helper tested only through its injected seam is a helper whose
     * real caller is untested.
     */
    const history = typedInputs();
    const store = useSettingsStore.getState();
    const macros = store.drafting.macros;
    const names = Object.keys(macros);

    const action = await ctx.getString({
      prompt: names.length
        ? tPlural("macro.prompt.action", names.length)
        : t("macro.prompt.actionNone"),
      keywords: ["Save", "Run", "List", "Delete"],
      defaultValue: names.length ? "Run" : "Save",
    });
    if (action.kind === "cancelled") return;
    const verb = (action.kind === "keyword" ? action.keyword : action.value).trim().toLowerCase();

    if (verb.startsWith("l")) {
      if (!names.length) {
        ctx.echo(t("macro.echo.noneSavedHint"));
        return;
      }
      for (const n of names) {
        ctx.echo(
          t("macro.echo.listRow", {
            name: n,
            lines: tPlural("count.lines", macros[n].length),
            body: macros[n].join(" | "),
          }),
        );
      }
      return;
    }

    if (verb.startsWith("d")) {
      const which = await pickMacro(ctx, names, t("macro.prompt.whichDelete"));
      if (!which) return;
      const { [which]: _gone, ...rest } = macros;
      store.setDrafting({ macros: rest });
      ctx.echo(t("macro.echo.deleted", { name: which }));
      return;
    }

    if (verb.startsWith("r")) {
      const which = await pickMacro(ctx, names, t("macro.prompt.whichRun"));
      if (!which) return;
      const lines = macros[which];
      ctx.echo(
        t("macro.echo.running", {
          name: which,
          lines: tPlural("count.lines", lines.length),
        }),
      );
      // ⚠ Handed OFF rather than awaited, and through the BUS because a command
      // has no session — `CommandContext` is deliberately narrow. This command
      // still holds the session anyway; feeding the first line now would answer
      // its own prompt with it. See `macroReplay.ts`.
      bus.emit("macro:run", { name: which, lines });
      return;
    }

    // Save.
    const available = macroSource(Number.MAX_SAFE_INTEGER, history);
    if (!available.length) {
      ctx.echo(t("macro.refuse.nothingTyped"), "error");
      return;
    }
    const countRes = await ctx.getValue({
      prompt: t("macro.prompt.howMany", {
        available: available.length,
        current: Math.min(DEFAULT_LINES, available.length),
      }),
      defaultValue: Math.min(DEFAULT_LINES, available.length),
    });
    if (countRes.kind !== "value") return;
    const lines = macroSource(Math.floor(countRes.value), history);
    if (!lines.length) {
      ctx.echo(t("macro.refuse.zeroLines"), "error");
      return;
    }
    // Shown BEFORE the name is asked for, because the name is the point of no
    // return and this is the last moment the drafter can see they took too few.
    ctx.echo(t("macro.echo.saving", { body: lines.join(" | ") }));
    const nameRes = await ctx.getString({
      prompt: t("macro.prompt.name"),
      validate: (v) => (v.trim() ? null : t("macro.validate.needsName")),
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();
    store.setDrafting({ macros: { ...macros, [name]: lines } });
    ctx.echo(
      t("macro.echo.saved", { name, lines: tPlural("count.lines", lines.length) }) +
        t("macro.echo.typedOnly"),
    );
  },
};

/** Ask which macro, refusing a name that is not there rather than guessing. */
async function pickMacro(
  ctx: Parameters<CommandDef["run"]>[0],
  names: readonly string[],
  prompt: string,
): Promise<string | null> {
  if (!names.length) {
    ctx.echo(t("macro.refuse.noneSaved"), "error");
    return null;
  }
  const res = await ctx.getString({
    prompt: t("macro.prompt.withList", { prompt, names: names.join("/") }),
    defaultValue: names[0],
    // Case-insensitively, as every other named lookup in the app is (§2.1).
    validate: (v) =>
      names.some((n) => n.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("macro.validate.noSuchMacro", { name: v.trim() }),
  });
  if (res.kind !== "string") return null;
  return names.find((n) => n.toLowerCase() === res.value.trim().toLowerCase()) ?? null;
}

/**
 * MACROSTOP — end a running macro (spec.md §10.4).
 *
 * ⚠ **Escape is the key a drafter will actually press**, and it already reaches
 * `session.cancel()`, which stops the command a macro is mid-way through but not
 * the queue behind it. This is the typed form and the one a binding can reach;
 * the pane wires Escape to it as well.
 */
export const macroStopCommand: CommandDef = {
  id: "settings.macrostop",
  title: "Stop Macro",
  aliases: ["macrostop"],

  async run(ctx) {
    ctx.echo(t(abortReplay() ? "macro.echo.stoppedNow" : "macro.echo.noneRunning"));
  },
};
