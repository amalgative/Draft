import type { StringKey } from "../../i18n/catalog";
import { t } from "../../i18n/t";
import { applyGripStretch, applyMultiGripStretch, gripRoles } from "./gripEdit";
import type { BlockLookup } from "../scene/worldComponentGrips";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "./transform";
import { angleTo, dist, isZero, sub, type Point } from "./vec";
import type { Entity } from "../scene/entity";
import {
  annotationFactor,
  atScale,
  canOffsetPerScale,
  isAnnotative,
  sameScale,
  scaleOffsetAt,
  scalesOf,
  withScaleOffset,
} from "../scene/annotative";

/**
 * Grip modes (spec.md §6.11).
 *
 * A hot grip starts in Stretch and Space cycles it through the rest. Each mode
 * reuses the transform the equivalent COMMAND uses — grip Rotate is `rotateEntity`
 * about the hot grip, grip Scale is `scaleEntity`, and so on. Sharing them is the
 * point: two implementations of rotate would eventually disagree, and the grip one
 * would be the one nobody notices is wrong.
 */
export const GRIP_MODES = ["stretch", "move", "rotate", "scale", "mirror"] as const;
export type GripMode = (typeof GRIP_MODES)[number];

export const nextGripMode = (mode: GripMode): GripMode =>
  GRIP_MODES[(GRIP_MODES.indexOf(mode) + 1) % GRIP_MODES.length];

/**
 * Does this keystroke cycle the hot grip's mode? (spec.md §6.11)
 *
 * ⚠⚠ **BOTH Space and Enter, because a drafter's hands do both.** Only Space was
 * bound, which is half of the convention every CAD package shares — it was found
 * by pressing Enter on a hot grip and getting nothing.
 *
 * ⚠⚠ **AND IT MUST NOT FIRE WHILE SOMETHING IS TYPED.** Enter is how the command
 * line submits, so stealing it unconditionally would mean typing `MOVE` at a hot
 * grip cycled the grip instead of running MOVE — a command that silently does
 * something else. The same was already true of Space and had simply never bitten:
 * with a grip hot, Space was swallowed whatever was in the line.
 *
 * So the rule is not about the key alone. It is: a hot grip, one of the two
 * commit keys, and **nothing typed to commit**.
 *
 * A pure function rather than a condition inside the key handler, because this
 * is the part with cases in it — the handler around it has none.
 */
export function cyclesGripMode(key: string, gripIsHot: boolean, typedText: string): boolean {
  if (!gripIsHot) return false;
  if (key !== " " && key !== "Enter") return false;
  return typedText.trim().length === 0;
}

/**
 * A grip mode's DISPLAY name.
 *
 * ⚠ Checked for a PARSER TWIN before being keyed, because a `*_LABELS` map in
 * `engine/` usually has one — `PRESET_LABELS` did, and `parsePresetView`
 * resolved typed input THROUGH it, so translating that table in place would
 * have moved the parser under the drafter. This one has two readers, both in
 * `DrawingView`, and nothing parses a grip mode from text.
 */
const GRIP_MODE_NAME: Record<GripMode, StringKey> = {
  stretch: "grip.mode.stretch",
  move: "grip.mode.move",
  rotate: "grip.mode.rotate",
  scale: "grip.mode.scale",
  mirror: "grip.mode.mirror",
};

export const gripModeLabel = (mode: GripMode): string => t(GRIP_MODE_NAME[mode]);

/**
 * The state a grip edit needs to interpret a cursor position.
 *
 * `reference` is the cursor position when the mode was entered, and only Rotate
 * and Scale use it — both are RELATIVE gestures, so without a starting direction
 * or distance the first pixel of movement would snap the geometry to some
 * absolute angle or factor.
 */
export interface GripEditState {
  /** All hot grips. The first is the one being dragged. */
  indices: readonly number[];
  mode: GripMode;
  /** World position of the dragged grip when it went hot — the transform origin. */
  base: Point;
  reference: Point | null;
}

/**
 * ⚠⚠ **THE GESTURE IS MEASURED IN DISPLAY SPACE AND THE ENTITY IS AUTHORED.**
 *
 * `to` comes from the cursor, and the drafter is pointing at what the renderer
 * PAINTED — `drawing.displayed(e)`. The entity handed in is the stored one. For
 * almost every type that gap does not matter, and the reason is worth writing
 * down rather than rediscovering:
 *
 * ```
 * text       atScale changes `height`         its only grip is `at`   ✓ unaffected
 * blockref   atScale changes `scale`          its only grip is `at`   ✓ unaffected
 * dimension  atScale returns it untouched                             ✓ unaffected
 * hatch      gripRoles returns []                                     ✓ no grips
 * table      atScale scales colWidths/rowHeights  ⛔ ITS GRIPS MOVE
 * ```
 *
 * ⚠⚠ **A table is the one type whose grips are derived from what `atScale`
 * changes**, so it is the one type where a drop must be read in the displayed
 * frame. Measured before this existed: an annotative table at 1:2 with authored
 * widths of 2 draws them 4 wide; grabbing the column edge at x=4 and dropping at
 * x=9 set the AUTHORED width to 9, which draws **18** — the column landed at
 * twice the distance the drafter dragged it.
 *
 * ⚠ Done by scaling the entity rather than the point, because the two are not
 * interchangeable: a table's grid grows from its insertion point so a drop maps
 * back cleanly, but a text's position does not scale at all and mapping its drop
 * the same way would divide the distance the drafter moved it.
 *
 * ⚠⚠ **NEVER generalise this to "run every gesture on the DISPLAYED entity".**
 * `Drawing.displayed` also applies `asAuthored`, which substitutes a text's TAG
 * for its content — so a round trip through the displayed form would write the
 * tag back as the text's content and **destroy what the drafter typed**.
 * `atScale` alone is invertible; `displayed` is not. Gated in
 * `gripAtScale.test.ts`.
 *
 * ⚠ **The `table` test in the condition is a NARROWING, not a correctness
 * requirement, and the mutation record says so honestly:** removing it and
 * running this for every annotative type survives the whole suite, because
 * `atScale` does not touch a grip-relevant field on any of the others. It is
 * kept because this is a fix to a live defect and doing provable no-work for
 * four types is not worth the blast radius — **not because the other types
 * would break.** Do not read the condition as evidence that they would.
 */
export function applyGripMode(
  original: Entity,
  state: GripEditState,
  to: Point,
  lookup?: BlockLookup,
  /**
   * The annotation scale the drop was measured at. Defaults to 1, so a caller
   * that does not pass one gets exactly the behaviour it had before — including
   * every test written against the four-argument form.
   */
  scale = 1,
): Entity | null {
  if (original.type === "table" && isAnnotative(original) && annotationFactor(scale) !== 1) {
    const shown = atScale(original, scale);
    const edited = applyGripModeCore(shown, state, to, lookup);
    return edited ? unscaleTable(original, shown, edited, scale) : null;
  }
  return applyGripModeCore(original, state, to, lookup);
}

function applyGripModeCore(
  original: Entity,
  state: GripEditState,
  to: Point,
  /**
   * §17.6's block table. Only a stretch of a component's parameter handle needs
   * it; every other mode is a pure function of the entity, and a caller without
   * one gets today's behaviour rather than a different one.
   */
  lookup?: BlockLookup,
): Entity | null {
  const { indices, mode, base, reference } = state;
  const primary = indices[0];
  if (primary === undefined) return null;

  switch (mode) {
    case "stretch":
      // Multi-grip stretch moves every hot grip by the same delta, anchoring the
      // rest (spec.md §6.11).
      if (indices.length > 1) {
        const d = sub(to, base);
        return applyMultiGripStretch(original, indices, d.x, d.y);
      }
      return applyGripStretch(original, primary, to, lookup);

    case "move": {
      const d = sub(to, base);
      if (isZero(d.x) && isZero(d.y)) return null;
      return translateEntity(original, d.x, d.y);
    }

    case "rotate": {
      if (!reference) return null;
      const from = angleTo(base, reference);
      const now = angleTo(base, to);
      const delta = now - from;
      if (isZero(delta)) return null;
      return rotateEntity(original, base, delta);
    }

    case "scale": {
      if (!reference) return null;
      const refDist = dist(base, reference);
      // With the reference distance at zero there is no 1.0 to scale against.
      if (isZero(refDist)) return null;
      const factor = dist(base, to) / refDist;
      // Zero collapses the geometry to a point; the SCALE command rejects it and
      // so does this.
      if (!(factor > 0)) return null;
      return scaleEntity(original, base, factor);
    }

    case "mirror": {
      // The hot grip and the cursor define the mirror axis.
      if (isZero(dist(base, to))) return null;
      return mirrorEntity(original, base, to);
    }
  }
}

/**
 * What a TYPED answer at a hot grip asks for (spec.md §6.11) — the value the
 * command line resolved, through the session's own point, angle and distance
 * prompts (`hotGripInput.ts`):
 *
 * - **Stretch, Move, Mirror:** a POINT, on the construction plane. `@10,0` is
 *   relative to the hot grip, a bare `10` runs from it toward the cursor —
 *   exactly what MOVE's second point means relative to its base.
 * - **Rotate:** an ANGLE, the turn, as ROTATE's typed angle is.
 * - **Scale:** a FACTOR, as SCALE's typed number is.
 */
export type TypedGripAnswer =
  | { kind: "point"; point: Point }
  | { kind: "angle"; radians: number }
  | { kind: "factor"; value: number };

/**
 * A typed answer as the gesture the drag would have made — the `(state, to)`
 * pair `applyGripMode` already takes, so a typed edit and a dragged one are
 * the same edit through the same transform.
 *
 * ⚠ Rotate and Scale are RELATIVE gestures measured from `reference`, so a typed
 * angle or factor is expressed as a reference one unit along the frame's X and
 * a target at that angle, or at that distance. A reference the cursor captured
 * is REPLACED: the drafter typed the whole answer, and measuring it from where
 * the mouse happened to be would add the two together.
 */
export function typedGripGesture(
  state: GripEditState,
  answer: TypedGripAnswer,
): { state: GripEditState; to: Point } {
  const { base } = state;
  switch (answer.kind) {
    case "point":
      return { state, to: answer.point };
    case "angle":
      return {
        state: { ...state, reference: { x: base.x + 1, y: base.y } },
        to: { x: base.x + Math.cos(answer.radians), y: base.y + Math.sin(answer.radians) },
      };
    case "factor":
      return {
        state: { ...state, reference: { x: base.x + 1, y: base.y } },
        to: { x: base.x + answer.value, y: base.y },
      };
  }
}

/** Does this mode need a reference position captured when it is entered? */
export const modeNeedsReference = (mode: GripMode): boolean =>
  mode === "rotate" || mode === "scale";

/**
 * What a grip gesture on an ANNOTATIVE object turns out to be.
 *
 * ⚠⚠ Three outcomes rather than two, because "Draft will not do that" and "Draft
 * did the ordinary thing" are different answers and a drafter needs to be told
 * which one they got.
 */
export type GripOutcome =
  /** A per-scale nudge: this scale's representation moved, the others did not. */
  | { kind: "nudge"; entity: Entity }
  /** An ordinary whole-object edit, and a sentence saying it was not a nudge. */
  | { kind: "refused"; key: StringKey }
  /** Nothing annotative about it — the caller's own result stands. */
  | { kind: "plain" };

/** The one point that IS the placement, for the types that have exactly one. */
function placementOf(e: Entity): Point | null {
  return e.type === "text" || e.type === "blockref" || e.type === "table" ? e.at : null;
}

/**
 * ⚠⚠ **§8.8's PER-SCALE POSITION: is this gesture a NUDGE?**
 *
 * The format owner's rule is the whole design: *"you can only modify the representation
 * that matches the current annotation scale with grip editing. Standard editing
 * commands, such as MOVE and SCALE, cannot be used to modify representations of
 * an annotative object."* **So this is the only door**, and `translateEntity`'s
 * twelve other callers — `wblock`, the clipboard, the node graph — keep moving
 * the whole object, which is what they are for.
 *
 * ⚠ Measured against the DISPLAYED entity and never the authored one. The
 * drafter grabbed a grip that was painted from `drawing.displayed`, so the delta
 * they gestured is a delta between displayed positions; **subtracting authored
 * points would fold the existing nudge into the new one and double it.**
 *
 * ⚠⚠ **A nudge only when the gesture was a pure MOVE of the whole object.** A
 * table's column-edge grip changes a width, which is not a position at any
 * scale; it must stay an ordinary edit rather than being silently reinterpreted.
 * Rotate, Scale and Mirror are ordinary edits for the same reason — Draft's
 * offset is a position and has nowhere to put an angle.
 *
 * Returns "plain" when nothing annotative applies, so a caller that ignores this
 * function entirely keeps exactly today's behaviour.
 */
export function classifyGripEdit(
  original: Entity,
  shown: Entity,
  moved: Entity,
  state: GripEditState,
  scale: number,
  lookup?: BlockLookup,
): GripOutcome {
  if (!isAnnotative(original)) return { kind: "plain" };
  const list = scalesOf(original);
  if (list !== null && !list.some((s) => sameScale(s, scale))) return { kind: "plain" };

  if (!canOffsetPerScale(original)) {
    /**
     * ⚠ The refusals fire only for a gesture that WOULD have been a nudge —
     * a whole-object move of an annotative object at one of its scales.
     * Reporting on a rotate, or on a table's column drag, would be telling a
     * drafter about a feature they were not reaching for.
     *
     * ⚠⚠ **A HATCH cannot reach this line**: `gripRoles` returns `[]` for one,
     * so a hatch is never a grip target. Its refusal is real and its door is
     * not this one — recorded here rather than left for someone to discover by
     * finding the sentence unreachable.
     */
    if (!isWholeObjectMove(original, state, lookup)) return { kind: "plain" };
    if (original.type === "dimension") {
      return { kind: "refused", key: "annotative.refuse.dimensionNudge" };
    }
    if (original.type === "hatch") return { kind: "refused", key: "annotative.refuse.hatchNudge" };
    return { kind: "plain" };
  }

  if (!isWholeObjectMove(original, state, lookup)) return { kind: "plain" };
  const from = placementOf(shown);
  const to = placementOf(moved);
  // ⚠ Both or neither: a type that can carry an offset but has no single
  // placement would be a contradiction, and guessing one is how a nudge lands
  // on the wrong point.
  if (!from || !to) return { kind: "plain" };
  const had = scaleOffsetAt(shown, scale) ?? { dx: 0, dy: 0 };
  return {
    kind: "nudge",
    entity: withScaleOffset(original, scale, had.dx + to.x - from.x, had.dy + to.y - from.y),
  };
}

/**
 * Was this gesture a move of the WHOLE object, rather than a change to one of
 * its parts?
 *
 * ⚠ `move` always is. A single-grip `stretch` is one only when that grip is the
 * object's placement — text and block references have exactly one grip and
 * Draft's own comment says *"the only grip moves the insertion point, so a
 * stretch IS a move"*, while a table has one `through` grip among several that
 * resize it.
 */
function isWholeObjectMove(e: Entity, state: GripEditState, lookup?: BlockLookup): boolean {
  if (state.mode === "move") return true;
  if (state.mode !== "stretch" || state.indices.length !== 1) return false;
  const index = state.indices[0];
  if (index === undefined) return false;
  if (e.type === "text" || e.type === "blockref") return index === 0;
  return gripRoles(e, lookup)[index] === "through";
}

/**
 * Take a table edited in the DISPLAYED frame back to authored numbers.
 *
 * ⚠⚠ **Element by element, keeping the authored number wherever the gesture
 * changed nothing** — and this is not tidiness, it is the difference between a
 * stable drawing and one that drifts. `annotationFactor(1 / scale)` is `scale`,
 * so the arithmetic is an exact inverse **only in binary**: at 1:3 a width of
 * 2.7 comes back as 2.7000000000000006. Every drag would move every column the
 * drafter never touched, a little, for ever, until the drawing stopped agreeing
 * with the number they typed into the property panel.
 *
 * ⚠ Found by mutating the fixture rather than the code: the first version of
 * this test used a width of 2 at 1:2, where the round trip is exact and proves
 * nothing. **A fix does not inherit immunity from the defect it removes.**
 */
function unscaleTable(original: Entity, shown: Entity, edited: Entity, scale: number): Entity {
  const back = atScale(edited, 1 / scale);
  if (
    original.type !== "table" ||
    shown.type !== "table" ||
    edited.type !== "table" ||
    back.type !== "table"
  ) {
    return back;
  }
  return {
    ...back,
    colWidths: back.colWidths.map((w, i) =>
      edited.colWidths[i] === shown.colWidths[i] ? original.colWidths[i] : w,
    ),
    rowHeights: back.rowHeights.map((h, i) =>
      edited.rowHeights[i] === shown.rowHeights[i] ? original.rowHeights[i] : h,
    ),
  };
}
