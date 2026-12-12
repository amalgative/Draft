import { t } from "../../i18n/t";
import { panelLabel } from "../../ui/shellText";
import type { CommandDef } from "../types";
import {
  VISIBLE_PANELS,
  WINDOW_NOT_PANEL,
  isPanelEnabled,
  panelUnavailableKey,
} from "../panels";
import { bus } from "../../ipc/bus";

/**
 * Opening a panel, as COMMANDS (spec.md §11.1, §11.4).
 *
 * **The rail was doing this by reaching into dockview directly**, which made
 * nine executable actions with no id — untypeable, unbindable, and invisible to
 * anything driving Draft that is not a hand. The same defect §11.1 records for
 * the drafting toggles, found the same way: by asking what a surface does when a
 * command is not what it calls.
 *
 * **Generated from the inventory rather than written out**, for the reason
 * `panels.ts` exists at all: a hand-written list beside a table is how a panel
 * ends up in one and not the other. That had already happened — the Window menu
 * held a single hand-written entry naming no panel, while `panels.ts` claimed in
 * its own comment to be read by both.
 *
 * **A panel that is not built REFUSES rather than being absent** (§11.4 shows
 * stubs disabled rather than hidden, so the inventory reads as a roadmap). The
 * refusal is an availability predicate, so the menu greys it and says why on
 * hover with no extra work — the same machinery PLOT uses for "no sheets".
 */
/**
 * ⚠ Generated from VISIBLE_PANELS, not from the whole inventory: a panel hidden
 * on this channel must not leave a typeable command behind, or it is hidden from
 * the eye and not from the hand.
 */
/**
 * ⚠⚠ **THIS USED TO EXCLUDE THE NODE GRAPH, and said so at length: "it is a
 * WINDOW and already has a command… generating `panel.nodegraph` beside it would
 * be a THIRD name for one action."** That was right while the graph had two
 * positions and neither was a dock.
 *
 * ⛔ **It has three now** (decided 2026-09-10): the pane mode replaces the drawing,
 * the floating window sits over everything, and the panel sits beside the canvas
 * permanently. **`panel.nodegraph` is not a third name for one action — it is the
 * name of a position the other two could not reach.** `NODEWINDOW` still owns the
 * window and is untouched.
 *
 * ⚠ `WINDOW_NOT_PANEL` is empty today and the filter stays: see its own note for
 * why the mechanism outlived its only member.
 */
export const panelCommands: readonly CommandDef[] = VISIBLE_PANELS.filter(
  (p) => !WINDOW_NOT_PANEL.has(p.id),
).map((p) => {
  // ONE sentence, used by the predicate and by the run. `blocked` cannot be used
  // here because it reads the predicate off the def and this closure IS the def
  // being built — so the string is hoisted instead, and a test asserts the two
  // paths still say the same thing.
  // ⚠⚠ A FUNCTION, not a string. This runs inside `.map()` at MODULE LOAD, so a
  // `t(...)` here would freeze the sentence in whatever language was active at
  // import and the language toggle would appear to do nothing — the first
  // warning in `t.ts`, and the reason everything there is a function.
  // ⚠ The KEY depends on the stage, because `isPanelEnabled` is false for three
  // different reasons and only `planned` means "not built" — see
  // `panelUnavailableKey`.
  const notBuiltMessage = isPanelEnabled(p)
    ? null
    : () => t(panelUnavailableKey(p).command, { panel: panelLabel(p) });

  return {
    id: `panel.${p.id}`,
    // ⚠ Resolved from the catalogue, like the refusal above. `title` is a bare
    // string on `CommandDef` and `commandTitle.ts` keys it by id anyway, so this
    // is the canonical English rather than a second source of it.
    title: panelLabel(p),
    // ONE alias each, and a long one on purpose. `LAYERS` would be a second
    // thing called almost `LAYER`, and §7.1's layer manager is not this — a
    // drafter who types the wrong one gets a dialog instead of a panel and no
    // clue why.
    aliases: [`${p.id}panel`, ...(p.aliases ?? [])],

    ...(notBuiltMessage ? { unavailable: notBuiltMessage } : {}),

    async run(ctx) {
      if (notBuiltMessage) {
        // ⚠ `refuse`, matching `blocked()`. This is the ONE availability path
        // that cannot call it — the closure is the def being built — so it is
        // also the one place the seam has to be repeated by hand.
        ctx.refuse(notBuiltMessage());
        return;
      }
      // The shell owns dockview, so the command asks rather than does — the same
      // split §16.4's named views and §11.7's workspaces both use.
      bus.emit("panel:toggle", p.id);
    },
  };
});
