import { registry } from "../commands/registry";
import { commandTitle } from "../commands/commandTitle";
import { effectiveAliases } from "../commands/aliases";
import { categoryOf } from "../commands/categories";
import { runsWithoutADrawing } from "../commands/withoutADrawing";
import { commandEffect } from "../commands/commandEffect";
import type { CommandEffect as DeclaredCommandEffect } from "../commands/types";
import type { AvailabilityState } from "../commands/availability";
import type { CommandSession, CommandEffect, PendingPrompt } from "../commands/session";

/**
 * Slice 1 of the MCP bridge (`plan.md` Phase 6): **read-only discovery.**
 *
 * An external driver — an LLM over MCP, and later a plugin — asks what Draft can
 * do and what is happening right now. Nothing here changes a drawing; that is
 * slice 2.
 *
 * ⚠⚠ **EVERYTHING CROSSING THIS BOUNDARY IS PLAIN JSON.** No entity objects, no
 * callbacks, no live handles — ids, the way `plan.md` §3.11 already means "that
 * object". That is not a style preference: it is what lets MCP be a transport
 * over this surface and Python a shim onto it, instead of each being a rewrite.
 * If a field here could not be written to a file and read back, it is wrong.
 *
 * ⚠⚠ **EVERY FIELD IS COMPUTED LIVE, and the one that cannot be says so.**
 * A driver has no way to tell a live field from a stale one, and unlike a person
 * it will not notice that a number looks old. This project has been bitten three
 * times by a figure that was true when written — `docs/internal/STATUS.md`'s "ZERO skipped",
 * `docs/internal/NEXT_SESSION.md`'s command count, and the register's own provenance block, a
 * gated figure sitting beside an ungated one that had drifted by 67 tests. So
 * nothing here is captured except `DIALOG_COMMANDS`, which is captured, is
 * declared as such, and is gated against a source scan.
 */

/**
 * Commands whose action is a GUI surface a person operates.
 *
 * ⚠⚠ **THE ONE CAPTURED THING HERE, and it is captured because the fact is not
 * available at runtime.** Whether a command opens a dialog is a property of what
 * its `run` does — it emits a `bus` event and returns — and nothing on
 * `CommandDef` records it. `discovery.test.ts` gates this list against a scan of
 * the command sources, so it cannot drift silently; that gate is its provenance.
 *
 * ⚠ **`layout.plot` is deliberately NOT here**, and the exclusion is the whole
 * point of the distinction. It asks `bus.hasListeners("plot:preview")` and takes
 * the typed route when nothing is listening — so it IS drivable, and calling it
 * a dialog would tell a driver to give up on the one command that already solved
 * this. `plotCommand.ts` says why in its own comment: "a macro replaying PLOT
 * drives §10.4's command line and would hang on a modal nothing types into; a
 * headless run has no shell at all."
 *
 * ⚠ **`layout.publish` is absent for the same reason** (2026-10-06): it asks
 * `bus.hasListeners("publish:open")` and, with nothing listening, takes a typed
 * list-file path and publishes it.
 */
export const DIALOG_COMMANDS: readonly string[] = [
  "help.about",
  "help.acknowledgements",
  "help.eula",
  "help.updates",
  "layout.plotPreview",
  "settings.drafting",
  "settings.settings",
];

/** What a command IS, for a caller choosing one. All strings, all JSON. */
export interface CommandSummary {
  readonly id: string;
  /**
   * The title as the DRAFTER sees it, in their language.
   *
   * ⚠ Localised on purpose, and it is the only localised field here. A driver
   * helping a French drafter has to be able to say *"Cercle"* to them — but it
   * must MATCH on `id` and `aliases`, which are canonical in every language
   * (`Command.label`'s comment records that ruling for the same reason). Naming
   * a command by its title is how a driver comes to work in English only.
   */
  readonly title: string;
  /** Typed names, canonical. The first is the command name (`spec.md` §15). */
  readonly aliases: readonly string[];
  /** The menu this appears under, or null for the ungrouped. */
  readonly category: string | null;
  /** Runs inside another command without cancelling it (pan, zoom). */
  readonly transparent: boolean;
  /**
   * ⚠⚠ **Whether a driver can COMPLETE this command.** `"dialog"` means running
   * it opens a surface a person operates and returns — to a driver that is
   * indistinguishable from a command that ran and did nothing, which is exactly
   * why it is said here rather than discovered by running it.
   */
  readonly surface: "prompt" | "dialog";
  /** False when §11.9 refuses it with no drawing open. */
  readonly needsDrawing: boolean;
  /** Declared AI/automation governance effect class (`commandEffect.ts`). */
  readonly effect: DeclaredCommandEffect;
}

/** A command plus why it cannot run right now. */
export interface CommandDetail extends CommandSummary {
  /**
   * The reason this cannot run in the CURRENT state, or null.
   *
   * ⚠ A reason rather than a boolean, because `plan.md` Phase 6(c) is that a
   * refusal names something to act on — and that "matters more for a bridge than
   * for a person: a human can see that nothing happened, an agent cannot".
   */
  readonly unavailable: string | null;
}

/** What is happening right now. */
export interface BridgeState {
  /** Null when only the shell drawing is open — §11.9 refuses almost everything. */
  readonly drawing: { readonly id: string; readonly name: string } | null;
  /** A command is running or a prompt is outstanding. */
  readonly busy: boolean;
  /** Exactly `session.pendingPrompt` — already JSON, and already gated. */
  readonly pendingPrompt: PendingPrompt | null;
  /** What the last command that finished did. Ids, never entities. */
  readonly lastCommandEffect: CommandEffect;
  /** The current selection, as ids. */
  readonly selection: readonly string[];
  readonly activeLayer: string;
}

function summarise(id: string): CommandSummary | null {
  const def = registry.get(id);
  if (!def) return null;
  return {
    id: def.id,
    title: commandTitle(def),
    // ⚠ EFFECTIVE aliases, honouring §11.1's user overrides — the same list the
    // command line resolves against. Reporting the built-in ones would tell a
    // driver to type a name that no longer works, which is the defect
    // `registryCore.search` already had against the palette.
    aliases: effectiveAliases(def, registry.aliasOverrides()),
    category: categoryOf(def),
    transparent: def.transparent === true,
    surface: DIALOG_COMMANDS.includes(def.id) ? "dialog" : "prompt",
    needsDrawing: !runsWithoutADrawing(def.id),
    effect: commandEffect(def),
  };
}

/** Every command, computed from the registry at the moment of the call. */
export function listCommands(): CommandSummary[] {
  return registry
    .all()
    .map((d) => summarise(d.id))
    .filter((s): s is CommandSummary => s !== null)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * One command, including why it cannot run right now.
 *
 * ⚠ Resolved through `registry.resolve` as well as by id, so a driver may pass
 * either `"draw.line"` or what a drafter types. Returns null rather than
 * throwing: "no such command" is an answer, and an exception across a transport
 * is a stack trace where a reason belongs.
 */
export function describeCommand(idOrAlias: string, state: AvailabilityState): CommandDetail | null {
  const def = registry.get(idOrAlias) ?? registry.resolve(idOrAlias);
  if (!def) return null;
  const base = summarise(def.id);
  if (!base) return null;
  return { ...base, unavailable: def.unavailable?.(state) ?? null };
}

/** Everything a driver needs to know about right now, computed on call. */
export function bridgeState(session: CommandSession, isShell: boolean): BridgeState {
  const drawing = session.currentDrawing();
  return {
    drawing: isShell ? null : { id: drawing.id, name: drawing.name },
    busy: !session.idle,
    pendingPrompt: session.pendingPrompt,
    lastCommandEffect: session.lastCommandEffect,
    selection: [...drawing.selected],
    activeLayer: drawing.activeLayer,
  };
}
