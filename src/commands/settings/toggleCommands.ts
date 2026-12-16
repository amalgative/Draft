import { t } from "../../i18n/t";
import { useSettingsStore, type DraftingSettings } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import { commandTitle } from "../commandTitle";
import { flipPrompt } from "../format";
import type { CommandContext, CommandDef } from "../types";

/**
 * The drafting-aid toggles as COMMANDS (spec.md §11.1, §2.3, §2.4, §2.5).
 *
 * They existed before this file and were not commands: the status bar and the
 * F-key handler each called `setDrafting` directly, so six executable actions had
 * no id, no alias, and no way to be reached except with a mouse or a function
 * key on a keyboard that has one.
 *
 * That breaks §11.1's first line — "every executable action has a unique string
 * id" — and everything downstream of it. A binding in `keybindings.json` maps
 * input to a command ID, so an action with no id cannot be rebound. The command
 * line cannot reach it. And a future MCP bridge (`plan.md` Phase 6) exposes the
 * REGISTRY, so an action outside it is invisible to anything driving Draft that
 * is not a hand: an agent could draw a wall but not turn Ortho on to draw it
 * straight.
 *
 * **The F-keys and the status bar now route THROUGH these**, rather than beside
 * them. That is the part worth insisting on: two call sites setting the same
 * flag is how they end up doing subtly different things — the ORTHO toggle
 * already had its own `toggleOrtho` action because §2.4 makes Ortho and Polar
 * mutually exclusive, and the status bar knew that while a naive command would
 * not have.
 */

/** What a toggle command answers to, and what it reports itself as. */
interface Toggle {
  id: string;
  title: string;
  aliases: string[];
  /** Reads the current state. */
  get: (d: DraftingSettings) => boolean;
  /** Applies the new state. Not a plain assignment for Ortho and Polar (§2.4). */
  set: (on: boolean) => void;
  /**
   * What the drafter is told, in their words rather than the field's.
   *
   * ⚠⚠ **TWO keys, not one sentence with the state substituted in.** Every
   * row here used to read `` `Grid ${on ? "on" : "off"}.` `` — which is rule 1
   * in `t.ts` exactly: French agrees the participle with the SUBJECT, so
   * *grille* takes *activée* and *repérage* takes *activé*, and no single
   * substituted word fits both. `flipPrompt` in `commands/format.ts` shipped
   * that bug once — *"La sélection par groupe est ACTIVÉ"* — and it was found
   * by DRIVING, not by the suite.
   *
   * ⚠ Explicit keys per row rather than `` t(`toggle.${id}.${on}`) ``: a key
   * built by template is invisible to the orphan sweep (`booleanCommands.ts`).
   */
  describe: (on: boolean) => string;
}

const draft = () => useSettingsStore.getState().drafting;
const patch = (p: Partial<DraftingSettings>) => useSettingsStore.getState().setDrafting(p);

/**
 * The toggles, as data.
 *
 * `plan.md` §3.12 asks for exactly this: the command line, the status bar and
 * the keybinding resolver reading one table rather than three lists that drift.
 * Exported so the status bar and the F-key handler can drive the same entries.
 */
export const DRAFTING_TOGGLES: Toggle[] = [
  {
    id: "settings.grid",
    title: "Grid Display",
    aliases: ["grid", "gridmode"],
    get: (d) => d.gridVisible,
    set: (on) => patch({ gridVisible: on }),
    describe: (on) => t(on ? "toggle.grid.on" : "toggle.grid.off"),
  },
  {
    id: "settings.grid3d",
    title: "3D Grid Display",
    aliases: ["grid3d", "grid3dmode"],
    get: (d) => d.grid3dVisible,
    set: (on) => patch({ grid3dVisible: on }),
    describe: (on) => t(on ? "toggle.grid3d.on" : "toggle.grid3d.off"),
  },
  {
    id: "settings.axes",
    title: "Axis Lines",
    aliases: ["axes", "axismode"],
    get: (d) => d.axesVisible,
    set: (on) => patch({ axesVisible: on }),
    describe: (on) => t(on ? "toggle.axes.on" : "toggle.axes.off"),
  },
  /**
   * §2.3's ISOMETRIC MODE, as an on/off toggle.
   *
   * ⚠ **§2.3 says `ISOPLANE` is the whole feature "as ONE command", and this does
   * not reopen that.** Its argument is that two commands would make "isometric but
   * no plane" and "a plane but not isometric" EXPRESSIBLE, and they still are not:
   * the plane keeps its value while the mode is off and means nothing until it is
   * on, so no state here is reachable that was not before. What is new is a
   * SURFACE.
   *
   * ⚠ **And the surface is why it has to exist.** The status bar cannot run
   * `ISOPLANE`, which PROMPTS — the same rule that made F5 a second command
   * (`ISOPLANENEXT`) rather than a binding to the prompting one. A button that
   * opened a prompt would be the defect that gate already catches for function
   * keys. `ISOPLANENEXT` will not serve either: it cycles a plane and can only
   * ever turn the mode ON.
   *
   * ⚠ **The reason it is worth a button at all was found by DRIVING**: isometric
   * mode is the most visible change in the application, it is one keystroke away
   * on F5, it PERSISTS across restarts (§11.1's settings file), and it was the
   * only drafting mode with no indicator. So a drafter who hit F5 once met a dense
   * triangular lattice every time they opened Draft, with nothing on screen saying
   * why and nothing to click. It read as a rendering regression.
   */
  {
    id: "settings.isometric",
    title: "Isometric Drafting",
    // `isomode` on the pattern every other toggle here already follows —
    // `gridmode`, `snapmode`, `orthomode`, `polarmode`, `osmode`. ⚠ NOT
    // `isometric`, which is §15's documented alias for `ISOPLANE` and stays
    // there: naming the PLANE is what a drafter types that word for.
    aliases: ["isomode"],
    get: (d) => d.isometric,
    set: (on) => patch({ isometric: on }),
    describe: (on) => t(on ? "toggle.isometric.on" : "toggle.isometric.off"),
  },
  {
    id: "settings.snap",
    title: "Grid Snap",
    aliases: ["snap", "snapmode"],
    get: (d) => d.gridSnap,
    set: (on) => patch({ gridSnap: on }),
    describe: (on) => t(on ? "toggle.snap.on" : "toggle.snap.off"),
  },
  {
    id: "settings.ortho",
    title: "Ortho",
    aliases: ["ortho", "orthomode"],
    get: (d) => d.ortho,
    // NOT a plain assignment: §2.4 makes Ortho and Polar mutually exclusive, and
    // the store owns that rule. A command that wrote the flag directly would let
    // both be on at once, which is a state §2.4 says does not exist.
    set: (on) => (on === draft().ortho ? undefined : useSettingsStore.getState().toggleOrtho()),
    describe: (on) => t(on ? "toggle.ortho.on" : "toggle.ortho.off"),
  },
  {
    id: "settings.polar",
    title: "Polar Tracking",
    aliases: ["polar", "polarmode"],
    get: (d) => d.polar,
    set: (on) => (on === draft().polar ? undefined : useSettingsStore.getState().togglePolar()),
    describe: (on) => t(on ? "toggle.polar.on" : "toggle.polar.off"),
  },
  {
    id: "settings.osnap",
    title: "Object Snap",
    aliases: ["osnap", "osmode"],
    get: (d) => d.osnap,
    set: (on) => patch({ osnap: on }),
    describe: (on) => t(on ? "toggle.osnap.on" : "toggle.osnap.off"),
  },
  {
    id: "settings.otrack",
    title: "Object Snap Tracking",
    aliases: ["otrack", "autosnap"],
    get: (d) => d.otrack,
    set: (on) => patch({ otrack: on }),
    describe: (on) => t(on ? "toggle.otrack.on" : "toggle.otrack.off"),
  },
  {
    id: "settings.dyninput",
    title: "Dynamic Input",
    aliases: ["dyninput", "dynmode"],
    get: (d) => d.dynamicInput,
    set: (on) => patch({ dynamicInput: on }),
    describe: (on) => t(on ? "toggle.dyninput.on" : "toggle.dyninput.off"),
  },
  {
    // §16.3's Dynamic UCS, F6. `UCSDETECT` is the conventional sysvar name, carried by
    // the §0.1 familiarity rule the way every other toggle here carries one.
    id: "settings.dynucs",
    title: "Dynamic UCS",
    aliases: ["dynucs", "ucsdetect"],
    get: (d) => d.dynamicUcs,
    set: (on) => patch({ dynamicUcs: on }),
    describe: (on) => t(on ? "toggle.dynucs.on" : "toggle.dynucs.off"),
  },
  {
    id: "settings.lineweightdisplay",
    title: "Show Lineweights",
    // `lwt` came from a SECOND lineweight-display command that lived in
    // `styleCommands.ts` and set the store itself rather than going through
    // `flipToggle` — so LWT and LWDISPLAY were two code paths for one setting,
    // and the alias resolved to whichever registered last. Phase C's menu work
    // surfaced it, because a generated menu lists both.
    aliases: ["lwdisplay", "lwt"],
    get: (d) => d.showLineweights,
    set: (on) => patch({ showLineweights: on }),
    describe: (on) => t(on ? "toggle.lineweight.on" : "toggle.lineweight.off"),
  },
];

/**
 * Flip one by id — what the F-keys and the status bar call.
 *
 * Returns the new state so the caller can report it without reading the store
 * back and racing itself.
 */
export function flipToggle(id: string): boolean | null {
  // ⚠ NOT `t` — that is the translator, and `noShadowedT` refuses it: inside
  // the shadow a `t(...)` call cannot be written at all. This file bound `t`
  // twice, which is why the toggles were the last table still holding English.
  const toggle = DRAFTING_TOGGLES.find((x) => x.id === id);
  if (!toggle) return null;
  const next = !toggle.get(draft());
  toggle.set(next);
  bus.emit("theme:changed", undefined);
  return next;
}

/**
 * A toggle as a command: `ON`, `OFF`, or a bare Enter to flip.
 *
 * Flipping on Enter rather than doing nothing, because that is what pressing the
 * F-key does and what the status bar button does — the command must not be the
 * one surface where the same action means something else.
 */
const toggleCommand = (toggle: Toggle): CommandDef => ({
  id: toggle.id,
  title: toggle.title,
  aliases: toggle.aliases,
  // Transparent (§4.3), because turning Ortho on halfway through a LINE is the
  // commonest reason to reach for one of these at all.
  transparent: true,

  async run(ctx: CommandContext) {
    const current = toggle.get(draft());
    const res = await ctx.getValue({
      // ⚠ `commandTitle`, not `toggle.title` — the field is the canonical
      // English and the prompt named it untranslated in French.
      prompt: flipPrompt(commandTitle(toggle), current),
      keywords: ["ON", "OFf"],
      defaultValue: 0,
    });
    if (res.kind === "cancelled") return;
    const next = res.kind === "keyword" ? res.keyword === "ON" : !current;
    toggle.set(next);
    bus.emit("theme:changed", undefined);
    // Read BACK rather than reporting `next`. The two are the same for every
    // toggle that exists — a mutation pass confirmed it — because none of the
    // setters can refuse. It is kept because the setters are the place a rule
    // like §2.4's exclusivity lives, and the next one to gain a clamp would
    // otherwise report a state the drawing is not in.
    ctx.echo(toggle.describe(toggle.get(draft())));
  },
});

export const draftingToggleCommands: CommandDef[] = DRAFTING_TOGGLES.map(toggleCommand);
