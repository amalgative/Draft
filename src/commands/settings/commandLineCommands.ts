import { t, tPlural } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import {
  COMMAND_LINE_DOCKS,
  useSettingsStore,
  type CommandLineDock,
} from "../../state/settingsStore";
import {
  MAX_COMMAND_LINES,
  MAX_SUGGESTION_ROWS,
  MIN_COMMAND_LINES,
  MIN_SUGGESTION_ROWS,
} from "../../ui/commandLineSize";

/**
 * CMDLINES and CMDSUGGEST — how tall §10's two lists are.
 *
 * **`CMDLINES` is the typed half of §10.5's "resizable".** The drag on the
 * command line's top edge and this command write the same field, which is the
 * arrangement §11.1 asks for everywhere: a gesture is not an executable action,
 * and a size reachable only by dragging is untypeable, unbindable and invisible
 * to anything driving Draft that is not a hand. It is also the only way to say
 * "six" exactly.
 *
 * **Both are counted in LINES rather than pixels**, because that is the unit the
 * thing is made of. A drafter wants to see six lines of history; how many pixels
 * that is depends on a font size §10.5 makes configurable.
 *
 * **Two commands rather than one with sub-keywords**, following RIBBONICONS and
 * RIBBONALIGN: they are two unrelated preferences, and someone lengthening the
 * log should not have to read past a question about autocomplete to get there.
 */
const linesCommand = (
  id: string,
  title: string,
  aliases: string[],
  read: () => number,
  write: (n: number) => void,
  /**
   * ⚠⚠ **PLURAL BASES, where this used to take a `what` subject and a `noun`.**
   *
   * It built `` `${what} shows ${current} ${noun}${current === 1 ? "" : "s"}` ``
   * — an English `s` bolted onto a noun, which is the shape
   * `PLURALISES_ITSELF` exists to list. Passing the SUBJECT and the NOUN
   * separately is what forced it: no language can be handed two fragments and
   * asked to agree them. The whole sentence is one plural string per command
   * now, so French inflects the noun AND the verb, and a language with three
   * plural categories gets three slots rather than an `s`.
   */
  promptBase: string,
  echoBase: string,
  /** The refusal naming that same unit. A key, so no language has to add an "s". */
  unitKey: "commandLine.validate.wholeLines" | "commandLine.validate.wholeRows",
  min: number,
  max: number,
): CommandDef => ({
  id,
  title,
  aliases,

  async run(ctx) {
    const current = read();
    const res = await ctx.getValue({
      // The default is written by hand and the keyword list is not — the session
      // appends that. See `format.ts`.
      prompt: tPlural(promptBase, current),
      defaultValue: current,
      validate: (v) =>
        Number.isInteger(v) && v >= min && v <= max
          ? null
          : t(unitKey, { min, max }),
    });
    if (res.kind !== "value") return;
    // ⚠ NO CLAMP HERE, and a mutation pass is why: `validate` above already
    // refuses anything but a whole number inside the range, so clamping the
    // result was unreachable — no test could tell it from its absence. Removed
    // rather than kept as belt-and-braces, the same call `moveTool`'s
    // not-present guard got. `clampLines` still exists for the DRAG, which
    // computes a fractional line count from pixels and has no prompt to refuse
    // at.
    const n = res.value;
    write(n);
    ctx.echo(tPlural(echoBase, n));
  },
});

export const cmdLinesCommand = linesCommand(
  "settings.cmdlines",
  "Command Line Height",
  ["cmdlines", "cliheight"],
  () => useSettingsStore.getState().drafting.commandLines,
  (n) => useSettingsStore.getState().setDrafting({ commandLines: n }),
  "commandLine.prompt.lines",
  "commandLine.echo.lines",
  "commandLine.validate.wholeLines",
  MIN_COMMAND_LINES,
  MAX_COMMAND_LINES,
);

export const cmdSuggestCommand = linesCommand(
  "settings.cmdsuggest",
  "Autocomplete Rows",
  ["cmdsuggest", "clisuggest"],
  () => useSettingsStore.getState().drafting.suggestionRows,
  (n) => useSettingsStore.getState().setDrafting({ suggestionRows: n }),
  "commandLine.prompt.rows",
  "commandLine.echo.rows",
  "commandLine.validate.wholeRows",
  MIN_SUGGESTION_ROWS,
  MAX_SUGGESTION_ROWS,
);

/**
 * CMDDOCK — where the command line sits (spec.md §10.5).
 *
 * §10.5 offers three positions: docked bottom, docked top, and FLOATING over the
 * canvas. One command rather than a toggle per position, because they are
 * mutually exclusive and two toggles would let a drafter ask for a floating
 * command line docked at the top.
 *
 * **Named positions rather than a number**, the same call RIBBONICONS made: a
 * drafter wants "float it", not an enum ordinal.
 */
export const cmdDockCommand: CommandDef = {
  id: "settings.cmddock",
  title: "Command Line Position",
  aliases: ["cmddock", "clidock"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.commandLineDock;
    const res = await ctx.getString({
      prompt: t("commandLine.prompt.dock", {
        where: t(DOCK_NAME[current]),
        current: title(current),
      }),
      keywords: ["Bottom", "Top", "Floating"],
      defaultValue: title(current),
      validate: (v) =>
        COMMAND_LINE_DOCKS.includes(v.trim().toLowerCase() as CommandLineDock)
          ? null
          : t("commandLine.validate.position"),
    });
    if (res.kind === "cancelled") return;
    const raw = res.kind === "keyword" ? res.keyword : res.value;
    const next = raw.trim().toLowerCase() as CommandLineDock;
    useSettingsStore.getState().setDrafting({ commandLineDock: next });
    ctx.echo(
      t("commandLine.echo.dock", { where: t(DOCK_NAME[next]) }) +
        // Named at the moment it becomes relevant rather than in a manual: the
        // fade is the one thing about floating that a drafter will notice and
        // not have asked for.
        (next === "floating" ? t("commandLine.echo.fadeHint") : ""),
    );
  },
};

const title = (d: CommandLineDock): string => d[0].toUpperCase() + d.slice(1);

/**
 * The position in a drafter's words rather than the field's.
 *
 * ⚠ This built `` `docked at the ${d}` `` from the stored token, so French read
 * *"docked at the bottom"* with an English noun inside a French sentence. An
 * explicit map rather than a templated key — see `ribbonDockCommand`.
 */
const DOCK_NAME: Record<CommandLineDock, StringKey> = {
  bottom: "commandLine.dock.bottom",
  top: "commandLine.dock.top",
  floating: "commandLine.dock.floating",
};

/**
 * CMDOPACITY — §10.5's "state-driven opacity", as its one stored number.
 *
 * The states are the spec's: high while focused, low while drafting on the
 * canvas, restored on hover. Only the LOW one is a setting — "high" is fully
 * opaque, and storing a second number would let a drafter make the focused
 * command line fainter than the unfocused one.
 *
 * **It applies only while FLOATING**, which is where §10.5 puts it: a docked
 * command line sits on the panel background with nothing behind it to see, and
 * fading it would look like a fault rather than a feature. The command says so
 * rather than refusing, because a drafter may well set it before floating.
 */
export const cmdOpacityCommand: CommandDef = {
  id: "settings.cmdopacity",
  title: "Command Line Fade",
  aliases: ["cmdopacity", "clifade"],

  async run(ctx) {
    const st = useSettingsStore.getState();
    const current = st.drafting.commandLineOpacity;
    const res = await ctx.getValue({
      prompt: t("commandLine.prompt.opacity", { current }),
      defaultValue: current,
      validate: (v) =>
        v >= MIN_COMMAND_OPACITY && v <= 1
          ? null
          : t("commandLine.validate.opacity", { min: MIN_COMMAND_OPACITY }),
    });
    if (res.kind !== "value") return;
    useSettingsStore.getState().setDrafting({ commandLineOpacity: res.value });
    ctx.echo(
      t("commandLine.echo.opacity", { opacity: res.value }) +
        (st.drafting.commandLineDock === "floating" ? "" : t("commandLine.echo.dockedHint")),
    );
  },
};

/**
 * A floor rather than zero, and it is not arbitrary: below about a third the
 * command line is gone on a dark background, and a drafter who cannot see it
 * cannot find the command that brings it back.
 */
export const MIN_COMMAND_OPACITY = 0.2;

/**
 * CMDFONT — §10.5's three font controls, under one command.
 *
 * "Font family (monospace enforced for coordinate alignment), size and line
 * height are user-configurable." THREE fields and one command, following
 * DIMSTYLE's New/Set/Edit rather than RIBBONICONS/RIBBONALIGN's two commands:
 * these are three parts of one answer to "what does the command line look like",
 * and a drafter changing the size usually looks at the line height next.
 *
 * ⚠ **The MONOSPACE enforcement is an append, not a refusal.** A browser cannot
 * be asked whether a family exists before the page uses it, so refusing an
 * unknown name is not available. Appending `monospace` means the worst case is
 * the default face rather than a proportional one, which is what §10.5's
 * parenthesis is protecting: coordinates that do not line up.
 */
export const cmdFontCommand: CommandDef = {
  id: "settings.cmdfont",
  title: "Command Line Font",
  aliases: ["cmdfont", "clifont"],

  async run(ctx) {
    const d = () => useSettingsStore.getState().drafting;
    const which = await ctx.getString({
      prompt: t("commandLine.prompt.font", {
        size: d().commandLineFontSize,
        family: d().commandLineFont,
        lineHeight: d().commandLineLineHeight,
      }),
      keywords: ["Family", "Size", "LineHeight"],
      defaultValue: "Size",
    });
    if (which.kind === "cancelled") return;
    const choice = which.kind === "keyword" ? which.keyword : "Size";

    if (choice === "Family") {
      const res = await ctx.getString({
        prompt: t("commandLine.prompt.fontFamily", { current: d().commandLineFont }),
        defaultValue: d().commandLineFont,
        validate: (v) => (v.trim() ? null : t("commandLine.validate.fontFamily")),
      });
      if (res.kind !== "string") return;
      const family = res.value.trim();
      useSettingsStore.getState().setDrafting({ commandLineFont: family });
      ctx.echo(t("commandLine.echo.fontFamily", { family }));
      return;
    }

    if (choice === "Size") {
      const res = await ctx.getValue({
        prompt: t("commandLine.prompt.fontSize", { current: d().commandLineFontSize }),
        defaultValue: d().commandLineFontSize,
        validate: (v) =>
          v >= MIN_COMMAND_FONT_PX && v <= MAX_COMMAND_FONT_PX
            ? null
            : t("commandLine.validate.fontSize", { min: MIN_COMMAND_FONT_PX, max: MAX_COMMAND_FONT_PX }),
      });
      if (res.kind !== "value") return;
      useSettingsStore.getState().setDrafting({ commandLineFontSize: res.value });
      // The HEIGHT follows, because §10.5 stores the log in LINES: the same
      // number of lines is now a different number of pixels, and saying so is
      // what stops that reading as a bug.
      // ⚠ `tPlural` on the LINE COUNT — *sa 1 ligne fait* / *ses 6 lignes font*:
      // French inflects the possessive and the verb as well as the noun.
      ctx.echo(
        t("commandLine.echo.fontSize", { size: res.value }) +
          tPlural("commandLine.echo.fontSizeTall", d().commandLines, {
            tall: Math.round(res.value * d().commandLineLineHeight * d().commandLines),
          }),
      );
      return;
    }

    const res = await ctx.getValue({
      prompt: t("commandLine.prompt.lineHeight", { current: d().commandLineLineHeight }),
      defaultValue: d().commandLineLineHeight,
      validate: (v) =>
        v >= MIN_COMMAND_LINE_HEIGHT && v <= MAX_COMMAND_LINE_HEIGHT
          ? null
          : t("commandLine.validate.lineHeight", { min: MIN_COMMAND_LINE_HEIGHT, max: MAX_COMMAND_LINE_HEIGHT }),
    });
    if (res.kind !== "value") return;
    useSettingsStore.getState().setDrafting({ commandLineLineHeight: res.value });
    ctx.echo(t("commandLine.echo.lineHeight", { multiple: res.value }));
  },
};

/** Small enough to be unreadable, large enough to push the canvas off screen. */
export const MIN_COMMAND_FONT_PX = 8;
export const MAX_COMMAND_FONT_PX = 32;
/** Below 1 the glyphs overlap; above 3 the log is mostly gaps. */
export const MIN_COMMAND_LINE_HEIGHT = 1;
export const MAX_COMMAND_LINE_HEIGHT = 3;
