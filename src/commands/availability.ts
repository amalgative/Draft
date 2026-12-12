import type { CommandContext, CommandDef } from "./types";
import { historyFor } from "../engine/commands/historyFor";
import type { Drawing } from "../engine/scene/drawing";
import { isPlanViewport, MODEL_SPACE } from "../engine/scene/layout";
import { t } from "../i18n/t";
import { attributeDefsOf } from "../engine/scene/block";
import type { ViewportEntity } from "../engine/scene/entity";
import { noSubobject, subobjectSelection } from "../engine/render3d/subobjectSelection";
import type { SubobjectRef } from "../engine/render3d/subobject";

/**
 * Whether a command can run right now, and why not (spec.md §11.1, §11.5).
 *
 * **A menu that offers what cannot happen teaches the wrong thing.** Every
 * surface built in Phase C — the menu bar, the ribbon, the toolbars, the tool
 * palette — renders a button for every command the registry has, and clicking
 * one whose precondition is unmet gets an error a beat later. The command line
 * has always answered honestly, because a drafter who types INSERT is told there
 * are no blocks; a button cannot say that until it is pressed.
 *
 * **A REASON rather than a boolean**, on the terms every other refusal in this
 * project takes (`aliasRefusal`, `bindingRefusal`, `workspaceRefusal`). A greyed
 * item with no explanation is the worst kind of menu: it names something the
 * drafter wants, refuses it, and does not say what to do instead. Every reason
 * here names the fix.
 *
 * **The predicate does not REPLACE the runtime guard, it IS the runtime guard.**
 * `blocked` is called at the top of the same command's `run`, so the string a
 * menu shows and the string the command line echoes are one string that cannot
 * drift. A test asserts exactly that for every command carrying one — the menu
 * is not the only way in, and a predicate that only greyed a button would let
 * the typed path fall out of step with it.
 */
export interface AvailabilityState {
  readonly drawing: Drawing;
  /**
   * Passed IN rather than read here, so the predicates stay pure and a test can
   * put the undo stack wherever it needs it.
   */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /**
   * §16.13's subobject selection, on the same terms as the undo stack: read at
   * the edge, passed in, so `needsSubobject` stays a pure function of a state a
   * test can build.
   */
  readonly subobject: SubobjectRef | null;
}

/** The state as it stands, for a caller at the edge. */
export function availabilityOf(drawing: Drawing): AvailabilityState {
  return {
    drawing,
    canUndo: historyFor(drawing).canUndo(),
    canRedo: historyFor(drawing).canRedo(),
    subobject: subobjectSelection(),
  };
}

/** Why `def` cannot run in this state, or null. A command with no predicate can. */
export function unavailableReason(def: CommandDef, state: AvailabilityState): string | null {
  return def.unavailable?.(state) ?? null;
}

/**
 * The runtime half: say why not, and tell the caller to stop.
 *
 * `if (blocked(thisCommand, ctx)) return;` at the top of a `run` — one line, and
 * the reason lives in exactly one place.
 */
export function blocked(def: CommandDef, ctx: CommandContext): boolean {
  const why = unavailableReason(def, availabilityOf(ctx.drawing));
  if (!why) return false;
  /**
   * ⚠⚠ **`refuse`, not `echo` — and this ONE line closes the whole availability
   * class.** Every availability refusal in Draft passes through here, so a
   * caller that is not a person learns of all of them without a single command
   * file changing. It was `ctx.echo(why, "error")`, which told the drafter and
   * told a program nothing.
   */
  ctx.refuse(why);
  return true;
}

// ── The predicates ───────────────────────────────────────────────────────────
//
// Each one mirrors a guard that was ALREADY at the top of its command. Nothing
// new is refused here; what changed is when a drafter finds out.

export const needsUndo = (s: AvailabilityState): string | null =>
  s.canUndo ? null : t("avail.noUndo");

export const needsRedo = (s: AvailabilityState): string | null =>
  s.canRedo ? null : t("avail.noRedo");

export const needsSheet = (s: AvailabilityState): string | null =>
  s.drawing.layouts().length
    ? null
    : t("avail.noSheets", { layout: "LAYOUT" });

export const needsPaperSpace = (s: AvailabilityState): string | null =>
  s.drawing.activeSpace === MODEL_SPACE
    ? // Naming the fix, not just refusing: a viewport in model space would be a
      // window onto the space it is already in.
      t("avail.needsPaperSpace", { layout: "LAYOUT" })
    : null;

/**
 * Every viewport on the CURRENT sheet that §9's activation would accept: a
 * PLAN viewport (§9's directed one draws linework, not entities) that is on.
 *
 * Here rather than in the command, because the predicate and the command's own
 * "which one did you mean" both need the same list, and a second copy of that
 * filter is a second answer to what can be activated.
 */
export function activatableViewports(drawing: Drawing): ViewportEntity[] {
  const layout = drawing.layout(drawing.activeSpace);
  if (!layout) return [];
  return [...layout.space.all()].filter(
    (e): e is ViewportEntity => e.type === "viewport" && e.on && isPlanViewport(e),
  );
}

export const needsActivatableViewport = (s: AvailabilityState): string | null => {
  if (s.drawing.activeSpace === MODEL_SPACE) {
    return t("avail.alreadyModel", { mspace: "MSPACE", layout: "LAYOUT" });
  }
  return activatableViewports(s.drawing).length
    ? null
    : t("avail.noViewportHere", { mview: "MVIEW" });
};

export const needsActivation = (s: AvailabilityState): string | null =>
  s.drawing.activeViewport
    ? null
    : t("avail.notActivated", { mspace: "MSPACE" });

/**
 * §7.4's ATTEXT has nothing to write without one, and the reason names both
 * halves: a drawing can have block references and no attributes, or attribute
 * definitions and no references placed.
 *
 * ⚠ EVERY space, because the message says "this drawing" and ATTEXT can reach
 * every space: ALL reads the model whichever tab is showing, and a sheet's
 * references are extracted by selecting them. `all()` greyed ATTEXT out on an
 * empty sheet over a model full of doors.
 */
export const needsAttributedReference = (s: AvailabilityState): string | null =>
  s.drawing.everyEntity().some(
    (e) =>
      e.type === "blockref" && (attributeDefsOf(s.drawing.block(e.definitionId) ?? EMPTY_DEF).length > 0),
  )
    ? null
    : t("avail.noAttributes", { attdef: "ATTDEF" });

/** A stand-in for a missing definition, so the predicate stays a one-liner. */
const EMPTY_DEF = { id: "", name: "", basePoint: { x: 0, y: 0 }, entities: [] };

export const needsBlockDefinition = (s: AvailabilityState): string | null =>
  s.drawing.blocks().length
    ? null
    : t("avail.noBlocks", { block: "BLOCK" });

/**
 * `MATERIALASSIGN` has nothing to assign in a drawing with no material table.
 * The reason names the panel's COMMAND, canonical, because that is where one is
 * made (`docs/internal/MATERIALS_SCOPE.md` §9).
 */
export const needsMaterials = (s: AvailabilityState): string | null =>
  s.drawing.materials().length ? null : t("avail.noMaterials", { materials: "MATERIALS" });

export const needsSolids = (s: AvailabilityState): string | null =>
  [...s.drawing.modelSpace().all()].some((e) => e.type === "solid" && s.drawing.visible(e))
    ? null
    : t("avail.noSolids");

export const needsSourceEdit = (s: AvailabilityState): string | null =>
  s.drawing.sourceEdit ? null : t("avail.noSourceEdit");

/**
 * §16.13's subobject selection, which SOLIDEDIT has nothing to act on without.
 *
 * The reason names the GESTURE rather than a command, because there is no
 * command that makes a subobject selection — picking one is a pointer gesture,
 * as picking an entity is, and a menu item that greyed out saying "select one
 * first" without saying how would be the greying this predicate exists to
 * improve on.
 */
export const needsSubobject = (s: AvailabilityState): string | null =>
  s.subobject ? null : noSubobject();
