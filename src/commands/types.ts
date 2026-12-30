import type { Point } from "../engine/viewport/camera";
import type { Drawing } from "../engine/scene/drawing";
import type { SelectionWindow } from "../engine/scene/selectionWindow";
import type { History } from "../engine/commands/history";
import type { VersionLog } from "../engine/version/versionLog";
import type { Entity, EntityId, TextEntity } from "../engine/scene/entity";
import type { GhostBuffer } from "./ghost";
import type { Point3 } from "../engine/geometry/plane";
import type { AvailabilityState } from "./availability";
import type { CommitAs } from "./stamp";

/** Container formats a command may scope or prioritise its aliases to. */
export type CommandDocKind = "amdr" | "amsys" | "ambd";

/**
 * What a command can change, declared for AI Assistant & MCP Bridge governance
 * (`plan.md` Phase 7.3).
 *
 * - `"read"`: inspects state only; never changes drawing, view, or files.
 * - `"view"`: changes viewport/panel/selection state only.
 * - `"drawing"`: mutates the active drawing in undoable steps (`Keep`/`Discard`).
 * - `"confirm"`: disk/network/app-setting/history action requiring pre-flight confirm.
 * - `"restricted"`: security/credential/boundary command refused to automated proposals.
 */
export type CommandEffect = "read" | "view" | "drawing" | "confirm" | "restricted";

/**
 * The command contract (plan.md §4).
 *
 * A command is an async coroutine that REQUESTS input. It does not receive
 * pointer events. `getPoint` resolves identically from a click, `10,5`,
 * `@10<45`, a direct distance, or an object snap — so a command is written once
 * and every input method works.
 *
 * The consequence that matters most: while a command is parked on `await
 * getPoint(...)`, pan and zoom can run and return without the command noticing.
 * That is what makes every command transparently interruptible (spec.md §4.3)
 * without a single line of per-command support.
 */

export interface PointRequest {
  /** Shown on the command line, e.g. "Specify next point". */
  prompt: string;
  /**
   * What an EMPTY Enter (or Space) answers, as a keyword, instead of cancelling.
   *
   * §6.11's hot grip: Space CYCLES the grip's mode, as it does in every CAD
   * package — and a solid's grip edit is a prompt (`solidGripCommand`), so the
   * cycle has to be an answer the prompt can give. Absent means what it always
   * meant.
   */
  emptyKeyword?: string;
  /** Selectable options, e.g. ["Close", "Undo"]. Rendered as [Close/Undo]. */
  keywords?: readonly string[];
  /**
   * Typed shortcuts that WIN over the prefix rule, e.g. `{ C: "Crossing" }`, for
   * a prompt where a classic one-letter answer would otherwise be ambiguous.
   */
  keywordShortcuts?: Readonly<Record<string, string>>;
  /**
   * The point this input is measured from. Enables the rubber band, relative and
   * polar coordinates, direct distance entry, and ortho/polar constraint.
   */
  basePoint?: Point | null;
  /**
   * Called on every cursor move so the command can draw its preview. `z` is the
   * Z the cursor STATED, when it stated one — the 3D pane's snaps and the GRIP
   * GIZMO's constrained cursor (§16.13), which a displacement preview needs.
   */
  onPreview?: (p: Point, ghost: GhostBuffer, z?: number) => void;
  /**
   * The point is meant to name an EDGE of one of these solids (decided
   * 2026-10-03: pick an edge anywhere along it, as other CAD programs do).
   *
   * The 3D pane then resolves a cursor that no object snap claimed to the
   * NEAREST PROJECTED EDGE of these solids within its pickbox, and answers the
   * point ON that edge, with its Z (`engine/render3d/edgePick.ts`). An object
   * snap still wins where it fires, and a typed point is a typed point. A miss
   * falls through to the construction plane, as any unclaimed cursor does.
   *
   * ⚠ The command names the solids, so the pick and the command's own test of
   * "is this an edge I can use" read the same set — an edge the pane would take
   * on a body the command then ignores is a click that looks taken and is not.
   *
   * The 2D pane ignores it: a plan cannot tell a top edge from the bottom edge
   * drawn on top of it, and states no Z to tell them apart with.
   */
  edgePick?: { readonly solids: readonly EntityId[] };
  /**
   * Pressing on empty space starts a follow-up corner pick that may also
   * complete on pointer release after dragging (used by TRIM/EXTEND crossing
   * selection so both click-move-click and click-drag-release work).
   */
  dragRelease?: boolean;
}

export type PointResult =
  | {
      kind: "point";
      point: Point;
      /**
       * How far off the construction plane the point is (spec.md §16.2).
       *
       * ABSENT means the input did not say, and §16.2's rule is that an omitted
       * Z is the CURRENT ELEVATION — so a command that cares reads
       * `z ?? drawing.currentElevation` rather than treating absence as zero.
       * Most commands do not care: a 2D entity is planar (§16.1) and lands on
       * the construction plane whatever the drafter typed.
       */
      z?: number;
      /**
       * Whether Shift was held when the point was PICKED (spec.md §6.8).
       *
       * Absent for typed input, which has no modifier to hold — so a command
       * reading this is offering a pointer-only inversion, and TRIM's
       * Shift-to-EXTEND is exactly that. It does not collide with §2.4's Shift
       * override of Ortho: that applies while a COORDINATE is being entered,
       * and a pick that names an object is not one.
       */
      shift?: boolean;
    }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" };

export interface ValueRequest {
  prompt: string;
  keywords?: readonly string[];
  /**
   * Typed shortcuts that WIN over the prefix rule, e.g. `{ O: "Object" }`, for
   * a prompt where a classic one-letter answer would otherwise be ambiguous.
   * ⚠ Per prompt, never global: everywhere else an ambiguous prefix is still
   * refused rather than guessed. Each target must be one of `keywords`.
   */
  keywordShortcuts?: Readonly<Record<string, string>>;
  /**
   * Returned when the user presses Enter on an empty prompt.
   *
   * Numeric prompts advertise `<2.5>` constantly in CAD, and a drafter presses
   * Enter to take it. Without this, an empty submit CANCELS — so a prompt showing
   * a default would be lying about what Enter does.
   */
  defaultValue?: number;
  /**
   * What an EMPTY Enter answers, as a keyword, instead of cancelling — the
   * point request's `emptyKeyword`, on a value prompt.
   *
   * ZOOM's first prompt (spec.md §2.2): Enter there is REAL-TIME zoom, as in
   * the conventional *"[...] <real time>"*. Before it, Enter at that prompt cancelled
   * ZOOM, and nothing could tell an Enter from an Esc.
   * ⚠ Not offered to SPACE (`pendingEmptyKeyword`), which answers an empty
   * line only at the grip cycle's point prompts.
   */
  emptyKeyword?: string;
  /** Reject out-of-range input and re-prompt instead of accepting it. */
  validate?: (v: number) => string | null;
  /**
   * A POINT answers this prompt too — a pick, a snap, or a typed coordinate —
   * and comes back as `{ kind: "point" }`.
   *
   * ZOOM's first prompt is the case (spec.md §2.2): *"Specify corner of window,
   * enter a scale factor, or [...]"*. A bare number is the scale and a point is
   * the first corner, and neither `getPoint` (where a bare number is a direct
   * distance) nor a plain `getValue` (where a click did nothing) could take both.
   *
   * ⚠ Opt-in, so no other value prompt starts answering clicks: the pane only
   * snaps and routes a pick for a prompt that says a pick ANSWERS it
   * (`pickIsAnswer`), and that has to stay the prompt's own statement.
   */
  acceptsPoint?: boolean;
  /**
   * A number with an `X` suffix answers this prompt too — `2x`, `0.5X` — and
   * comes back as `{ kind: "times", factor }`.
   *
   * ZOOM's relative scale (spec.md §2.2): `2X` doubles the CURRENT
   * magnification where a bare `2` sets an absolute one, and ZOOM Center's
   * magnification prompt takes the same form. Before this a typed `2x` was
   * refused as not a number.
   *
   * ⚠ Opt-in for the reason `acceptsPoint` is: a factor means something only to
   * a prompt that says so, and every other value prompt goes on refusing `2x`.
   * ⚠ The factor arrives UNVALIDATED — `validate` is for the plain value — so a
   * command taking one decides for itself what a zero or negative factor means.
   */
  acceptsTimes?: boolean;
  /**
   * A number with an `XP` suffix answers this prompt too — `2xp`, `1/48XP` —
   * and comes back as `{ kind: "timesPaper", factor }`.
   *
   * ZOOM's `nXP` (spec.md §2.2, §9): a scale RELATIVE TO PAPER, which sets an
   * activated viewport's plot scale. Its own kind rather than a flag on
   * `times`, so a command that asked only for `nX` cannot be handed one.
   * ⚠ Opt-in and unvalidated, for `acceptsTimes`'s reasons.
   */
  acceptsTimesPaper?: boolean;
}

/** What a value prompt with `acceptsTimes` can also resolve to — see `ValueRequest`. */
export type TimesResult = { kind: "times"; factor: number };

/** What a value prompt with `acceptsTimesPaper` can also resolve to — see `ValueRequest`. */
export type TimesPaperResult = { kind: "timesPaper"; factor: number };

/**
 * A length, satisfiable EITHER by typing a number or by picking a point — in
 * which case the distance from `basePoint` to the pick is the answer.
 *
 * This is what a radius/offset/height prompt actually needs. `getPoint` cannot
 * serve it: a bare typed number there is a direct-distance entry, which requires
 * a direction and so silently fails until the cursor has moved. A drafter typing
 * `CIRCLE 0,0 5` expects a radius of 5 without touching the mouse.
 */
export interface DistanceRequest {
  prompt: string;
  /**
   * What an EMPTY Enter (or Space) answers, as a keyword, instead of cancelling.
   *
   * §6.11's hot grip: Space CYCLES the grip's mode, as it does in every CAD
   * package — and a solid's grip edit is a prompt (`solidGripCommand`), so the
   * cycle has to be an answer the prompt can give. Absent means what it always
   * meant.
   */
  emptyKeyword?: string;
  keywords?: readonly string[];
  /** Measured from here when the user picks a point instead of typing. */
  basePoint: Point;
  /** Returned on an empty Enter — see ValueRequest.defaultValue. */
  defaultValue?: number;
  validate?: (v: number) => string | null;
  /**
   * `z` is the Z the cursor STATED, when it stated one — so a HEIGHT prompt's
   * preview can tell a plan distance (draw the rubber band it measures) from a
   * picked elevation (where a band on the base plane would point at nothing).
   */
  onPreview?: (distance: number, p: Point, ghost: GhostBuffer, z?: number) => void;
  /**
   * This length is a HEIGHT off the construction plane — EXTRUDE's height, a
   * primitive's height, PRESSPULL's distance (spec.md §16.10, §16.11) — and a
   * point answers it by where it IS, not by how far away it is.
   *
   * `baseZ` is the elevation the height is measured from, as §16.2's Z (the same
   * number `PointResult.z` and a typed third ordinate carry): a profile's own
   * elevation, a solid's base.
   *
   * ⚠ **One rule, two panes, decided by what the pick STATES:**
   * - A pick that states a Z — an object snap in the 3D pane, the pane's Z
   *   tracking, or a typed `x,y,z` — answers `z − baseZ`, SIGNED. That is what
   *   "match the top of that wall" means, and a snap below the base extrudes
   *   downward, which §16.11 already allows by typing a negative.
   * - A pick that states none — every 2D-pane pick, which §16.6 rule 2 says can
   *   never carry a Z — answers the plan distance from `basePoint`, exactly as
   *   an ordinary distance prompt does. Reading its Z instead would answer 0 for
   *   every click in the plan, which is a prompt that cannot be answered there.
   *
   * The 3D pane, asked for one of these, tracks the cursor along the UCS Z axis
   * through `basePoint` whether or not Ortho is on, so an unsnapped move in that
   * pane previews a height rather than a plan distance.
   */
  height?: { baseZ: number };
  /**
   * This length is measured ALONG a world direction — a face pushed along its
   * own normal (spec.md §16.13's SOLIDEDIT Push/Offset, PRESSPULL on a selected
   * face). `origin` is where it is measured from, `dir` a UNIT direction, both
   * in the world.
   *
   * ⚠ The same fork as `height`, on what the pick STATES: a pick with a Z (a 3D
   * snap, the 3D pane's tracking along `dir`, a typed `x,y,z`) answers its
   * signed distance along `dir`; a plan pick answers the plan offset along
   * `dir`'s horizontal part — or, for a face that looks straight up or down,
   * the plan distance from `origin`, which is `height`'s rule for the same case.
   */
  along?: { origin: Point3; dir: Point3 };
  /**
   * What a pick answers, from its WORLD position — replacing `height`/`along`/
   * the plan distance. The GRIP GIZMO's Rotate and Scale (§16.13): an angle or a
   * factor read off where the cursor meets the ring, which is neither a distance
   * nor measured along anything. A typed number still answers as typed.
   */
  measure?: (world: Point3) => number;
}

/**
 * An angle, satisfiable EITHER by typing degrees or by picking a point — in which
 * case the direction from `basePoint` to the pick is the answer.
 *
 * The sibling of DistanceRequest, and it exists for the same reason: at a
 * `getPoint` prompt a bare number is direct-distance entry, so typing `90` at a
 * rotation prompt would resolve to a point 90 units along the CURSOR direction
 * and rotate by that direction instead of by 90°. Silently wrong, which is worse
 * than failing.
 *
 * ⚠⚠ **`measures` is required, because the two kinds of angle read a typed
 * number in different frames and a default chose one silently.** Until
 * fix/066-ucs-commands every typed angle had the UCS's in-plane angle added to
 * it, which is right for a DIRECTION and wrong for an AMOUNT: `ROTATE 90` on a
 * plan UCS turned 30° turned 120° (measured), and so did 3DROTATE, ROTATE3D,
 * ARRAY's fill angle, EXTRUDE's taper, SWEEP's twist, SOLIDEDIT's face turn and
 * UCS X / Y. The ruling (2026-10-06): a typed turn turns exactly what is
 * typed, as it does in other CAD programs.
 */
export type AngleRequest = AngleRequestBase &
  (
    | {
        /**
         * A DIRECTION in the construction plane — TEXT's and INSERT's rotation,
         * a hatch's pattern angle, XLINE's angle, a spline's tangent, ROTATE
         * Reference's new angle. The answer is an in-plane bearing. A typed
         * number is a bearing in the UCS (§16.3: "the rotation reference for
         * text and blocks placed while it is current"), so the UCS's own angle
         * is added to it; a pick, a typed point and `<a` are directions already.
         */
        measures: "direction";
        referenceAngle?: never;
      }
    | {
        /**
         * An AMOUNT — how far to turn (ROTATE, 3DROTATE, ROTATE3D, ARRAY's fill,
         * a taper, a twist, UCS X / Y / Z) — or an angle off a stated direction
         * (ELLIPSE's arc angles, off the major axis). A typed number is the
         * answer exactly as typed, in no frame at all. A pick, a typed point or
         * `<a` names a DIRECTION, and the answer is that direction measured from
         * `referenceAngle` — or, when there is none, from the UCS X axis, which
         * is the conventional reading of a picked rotation angle.
         */
        measures: "turn";
        /** The in-plane direction (radians) the angle is measured from. Absent: the UCS X axis. */
        referenceAngle?: number;
      }
  );

interface AngleRequestBase {
  prompt: string;
  /**
   * What an EMPTY Enter (or Space) answers, as a keyword, instead of cancelling.
   *
   * §6.11's hot grip: Space CYCLES the grip's mode, as it does in every CAD
   * package — and a solid's grip edit is a prompt (`solidGripCommand`), so the
   * cycle has to be an answer the prompt can give. Absent means what it always
   * meant.
   */
  emptyKeyword?: string;
  keywords?: readonly string[];
  /** The vertex the angle is measured about, in construction-plane coordinates. */
  basePoint: Point;
  /**
   * Radians returned on an empty Enter — see ValueRequest.defaultValue. It is
   * the ANSWER, returned as it stands: an in-plane bearing for a direction, an
   * amount for a turn.
   */
  defaultValue?: number;
  onPreview?: (radians: number, p: Point, ghost: GhostBuffer) => void;
}

export type AngleResult =
  | { kind: "angle"; radians: number }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" };

export type DistanceResult =
  | { kind: "distance"; value: number }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" };

export type ValueResult =
  | { kind: "value"; value: number }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" };

/** What a value prompt with `acceptsPoint` resolves to — see `ValueRequest`. */
export type ValueOrPointResult = ValueResult | { kind: "point"; point: Point };

/**
 * Free text — a layer name, a text string, a block name.
 *
 * The one request whose answer is NOT geometry, so it deliberately does not accept
 * a canvas pick: clicking cannot mean a name, and silently ignoring the click is
 * clearer than inventing an interpretation.
 */
export interface StringRequest {
  prompt: string;
  keywords?: readonly string[];
  /**
   * Returned when the user just presses Enter.
   *
   * NOT shown automatically — write it into `prompt` yourself, the same as every
   * other request kind. A command that formats its default (a length in the
   * drawing's units, say) must control how it appears, and an automatic suffix
   * meant those commands printed it twice.
   */
  defaultValue?: string;
  /** Reject and re-prompt. Return a message, or null to accept. */
  validate?: (v: string) => string | null;
  /**
   * The answer is a SECRET: keep it out of the transcript.
   *
   * ⚠⚠ **Draft had no way to ask for one, and `submitText` echoes every typed
   * answer as `"input"` UNCONDITIONALLY** — so an API key entered at an ordinary
   * string prompt lands in the command log, which §10.4 caps and a drafter can
   * scroll back through. **A command choosing not to echo the value cannot help:
   * the session has already echoed it before the command is resumed.**
   *
   * ⚠ It masks the ECHO, not the typing. A drafter pasting a key needs to see
   * that it arrived whole; what must not persist is the line in the transcript.
   */
  secret?: boolean;
}

export type StringResult =
  | { kind: "string"; value: string }
  | { kind: "keyword"; keyword: string }
  | { kind: "cancelled" };

/**
 * The CONTENT of a text entity, authored in place (spec.md §8.2, §14 gap 11).
 *
 * The one request whose surface is neither the canvas nor the command line: it
 * is an editor sitting on the glyphs. It is a request rather than something a
 * command opens directly for the reason every other one is — the command stays
 * headless and the view supplies the surface, so a command can be reasoned about
 * without a DOM (plan.md §3.2).
 *
 * The entity is passed WHOLE rather than as a string plus a position, because
 * everything about where the editor goes and what it looks like — height,
 * rotation, alignment, wrap width, style — is on it, and passing seven fields
 * would be the same thing with more chances to forget one.
 */
export interface EditTextRequest {
  /**
   * The text being edited. For a NEW one this is a fully-formed entity with
   * empty content — so the editor is placed by exactly the rules that will
   * govern the committed result, and nothing moves when it commits.
   */
  entity: TextEntity;
  /** Shown on the command line while the editor is open. */
  prompt: string;
}

export type EditTextResult =
  | { kind: "text"; value: string }
  | { kind: "cancelled" };

export interface SelectionRequest {
  prompt: string;
  /** Accept the existing selection if there is one (noun-verb, spec.md §4.1). */
  useExisting?: boolean;
}

export type SelectionResult =
  | {
      kind: "selection";
      ids: EntityId[];
      /**
       * EVERY window the selection was swept with, in the order they were
       * swept — a marquee, a typed `W` / `C`, a `WP` / `CP` — and, for a
       * noun-verb selection, the ones the drafter dragged before the command
       * started. Absent when none was.
       *
       * STRETCH needs this: it moves only the vertices INSIDE the crossing
       * window and anchors the rest (spec.md §6.6), which is not derivable from
       * the id list alone.
       *
       * ⚠ **A LIST, recorded whole.** STRETCH reads only the LAST (the owner's
       * ruling of 2026-10-30, the reference application's rule) and says how
       * many selected objects that left unstretched. The session records what
       * was swept and leaves which sweep counts to the command.
       */
      windows?: readonly SelectionWindow[];
    }
  | { kind: "cancelled" };

/** What a running command is given. */
export interface CommandContext {
  readonly drawing: Drawing;
  /** Preview geometry for the current step. Cleared automatically per frame. */
  readonly ghost: GhostBuffer;
  /**
   * The drawing's durable record (`spec.md` §18).
   *
   * ⚠ **The LOG, not the session.** §18's commands need to name a point, compare
   * two and restore one; nothing about that wants the prompt machinery, and a
   * context that handed out the whole session would let any command reach past
   * the seam this file exists to define.
   */
  readonly versions: VersionLog;
  /**
   * THIS DRAWING's undo stack (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
   *
   * ⚠⚠ **On the context so that a command cannot reach the wrong one.** Undo is
   * per drawing now, and the old module singleton was reachable from anywhere —
   * so every call site was one import away from undoing another document's work.
   * A context is built for one drawing, which makes `ctx.history` the right
   * stack by construction rather than by the caller remembering.
   *
   * ⚠ **Not a "current history" pointer**, which was considered and rejected:
   * this is derived from `drawing`, so it cannot drift from it. A helper that
   * has a `Drawing` but no context asks `historyFor(drawing)` for the same
   * object.
   */
  readonly history: History;

  getPoint(req: PointRequest): Promise<PointResult>;
  /**
   * ⚠ Two signatures so a POINT answer is typed only where it can happen: a
   * request with `acceptsPoint: true` can come back `{ kind: "point" }`, and
   * every other value prompt keeps the result it always had — the dozen
   * commands reading `.value` after two `kind` checks did not have to learn
   * about a case they never ask for.
   */
  getValue(
    req: ValueRequest & { acceptsPoint: true; acceptsTimes: true; acceptsTimesPaper: true },
  ): Promise<ValueOrPointResult | TimesResult | TimesPaperResult>;
  getValue(
    req: ValueRequest & { acceptsPoint: true; acceptsTimes: true },
  ): Promise<ValueOrPointResult | TimesResult>;
  getValue(req: ValueRequest & { acceptsTimes: true }): Promise<ValueResult | TimesResult>;
  getValue(req: ValueRequest & { acceptsPoint: true }): Promise<ValueOrPointResult>;
  getValue(req: ValueRequest): Promise<ValueResult>;
  getDistance(req: DistanceRequest): Promise<DistanceResult>;
  getAngle(req: AngleRequest): Promise<AngleResult>;
  getString(req: StringRequest): Promise<StringResult>;
  /** Author text in place (spec.md §14 gap 11). See EditTextRequest. */
  editText(req: EditTextRequest): Promise<EditTextResult>;
  getSelection(req: SelectionRequest): Promise<SelectionResult>;

  /**
   * Mint a stable entity id from the drawing's handle sequence (plan.md §3.11).
   * Commands must use this rather than any module-level counter, so ids survive
   * save/load without colliding.
   */
  nextId(): EntityId;

  /**
   * Commit new entities as ONE undoable step.
   *
   * ⚠ `as` says what they ARE, and so what of the current state they take —
   * `"new"` geometry gets the current elevation, thickness, plane and
   * appearance; `"placed"` objects — copies, and anything already where it
   * belongs in the world — only the appearance. See `CommitAs` in `stamp.ts`,
   * which records what stamping copies as new did to them.
   */
  commit(entities: readonly Entity[], label?: string, as?: CommitAs): void;
  /** Erase entities as one undoable step. Returns `false` if refused — see `modify`. */
  erase(ids: readonly EntityId[]): boolean;
  /**
   * Replace entities as one undoable step — every modify command commits here.
   *
   * ⚠ **Returns `false` when the mutation was REFUSED**, and `true` otherwise — including
   * when there was nothing to do. §17.4 refuses edits to generated geometry at this seam
   * (`session.ts`), and a command that could not tell would carry on and report success:
   * ERASE printed *"4 erased."* directly under the refusal that had just saved those four
   * objects. **That is the same class of defect as a silent failure, arriving loudly** —
   * the drawing was right and the message was wrong.
   *
   * Additive on purpose: a caller that ignores the result behaves exactly as before, so
   * every existing call site is unchanged and can adopt it as each is touched.
   * ⚠ **A COUNT used to stand here — "the 49 existing call sites" — and it was 58 by
   * 2026-08-14.** The number was never what the sentence needed; it rots on the next
   * command anyone writes. Count them if you want one: `grep -rn "\.modify(" src`.
   */
  modify(before: readonly Entity[], after: readonly Entity[], label?: string): boolean;
  /** Write a line to the command-line log. */
  echo(text: string, kind?: "info" | "error"): void;
  /**
   * Say why this command cannot run, and record it AS a refusal.
   *
   * ⚠⚠ **`echo(why, "error")` tells the drafter and tells a program nothing.**
   * Run 2 of the MCP join test: `INSERT` refused with *"No block definitions in
   * this drawing"*, the drafter read it in their command log, and the agent was
   * told `{"status":"done","refusal":null}`. **Two parties, one command,
   * opposite answers.**
   *
   * ⚠ The SENTENCE still reaches the drafter — this echoes it. What is added is
   * the structural fact, which `session.run` returns and the bridge reports.
   */
  refuse(why: string): void;

  /**
   * Nothing is waiting on the drafter — no command running, no prompt outstanding.
   *
   * ⚠ Companion to `whenIdle`, and separate from it because the caller does something
   * DIFFERENT when the drafter is free (ask now, against a fresh merge) from what it
   * does when they are not (ask for the work again later). A `whenIdle` that silently
   * deferred both would resolve a conflict against a state that had since moved.
   */
  readonly idle: boolean;

  /**
   * Run `fn` once nothing is waiting on the drafter, or now if nothing is.
   *
   * ⚠⚠ **For a context that OUTLIVES its command, which is one caller and one only:**
   * §18.5's `SHARE` keeps the context it was handed so a peer's conflicted work can be
   * put in front of the drafter whenever it arrives — and it arrives from a socket
   * handler, at whatever moment it likes. Prompting into a running command took the
   * prompt out from under it; measured live, a half-drawn `LINE` lost its question and
   * the drafter's next input answered the conflict instead.
   *
   * ⚠ **This queues the ASKING, never the work.** The peer's deltas are declined and
   * their branch is held by the transport, so nothing of either side is published
   * until the drafter settles it — which is what makes asking again later produce the
   * same two sides rather than a one-sided answer.
   */
  whenIdle(fn: () => void): void;

  /**
   * Re-draw the pending prompt's preview at the current cursor — for a preview
   * whose geometry arrived AFTER the move that asked for it (a coalesced kernel
   * run, `draw3d/prompts.ts`'s `coalescedPreview`). Optional so a hand-built
   * test context need not supply it; the session always does.
   */
  refreshPreview?(): void;
}

export interface CommandDef {
  /** Unique id, e.g. "draw.line". */
  readonly id: string;
  /** Display name shown in the palette, e.g. "Line". */
  readonly title: string;
  /** Typed aliases. The first is the canonical command name (spec.md §15). */
  readonly aliases: readonly string[];
  /**
   * Transparent commands run inside another command without cancelling it.
   * Pan and zoom are the canonical cases.
   */
  readonly transparent?: boolean;
  /**
   * Why this command cannot run in the given state, or null when it can
   * (`availability.ts`).
   *
   * Optional, and MOST commands have none: LINE always applies, and a predicate
   * that always returned null would be noise. It is for the ones with a real
   * precondition — no sheets to plot, no blocks to insert — where a button that
   * offers the command teaches the wrong thing until it is pressed.
   *
   * A REASON rather than a boolean, so a greyed item can say what to do instead.
   */
  readonly unavailable?: (state: AvailabilityState) => string | null;
  /**
   * This command deliberately leaves SEVERAL undo steps, and must not be
   * grouped into one.
   *
   * ⚠⚠ **The default is ONE COMMAND, ONE UNDO STEP**, because the alternative
   * shipped a defect: a command that erased and then committed left the drawing
   * in a state it had never been in after a single Ctrl-Z — REGION removed both
   * the region and the outline it was made from. `CommandSession.run` groups
   * whatever a command executed, so a new command gets the right behaviour
   * without knowing this field exists.
   *
   * ⚠ **This is for a command whose steps are separately meaningful to a
   * DRAFTER, not for one that merely happens to make several.** `DIMSTYLE`'s
   * loop is the case: each answered GROUP is its own step, because "a drafter
   * who changes the fit and then regrets the arrowheads should not lose both",
   * and its steps carry their own labels — "Dimension style fit", "Dimension
   * style arrows" — rather than one repeated command name. If the steps would
   * all read the same in the history panel, they wanted grouping.
   */
  readonly undoPerStep?: boolean;
  /**
   * True for a command that is not the drafter's to REPEAT — Enter at an empty
   * idle line runs the previous command again, and this one must not become it.
   * §6.11's typed answer at a hot grip runs as a one-shot command
   * (`hotGripInput.ts`); repeating it would answer a grip that is no longer hot,
   * and would cost the drafter the repeat of the command they actually ran.
   */
  readonly notRepeated?: boolean;
  /**
   * Restrict this command (or give it context priority when sharing an alias)
   * to specific document container kinds (e.g. `.amdr` vs `.ambd`).
   */
  readonly docKinds?: readonly CommandDocKind[];
  /**
   * Restrict or prioritise this command for specific workflow modes.
   */
  readonly workspaceModes?: readonly string[];
  /**
   * Optional explicit AI/automation governance effect class (`commandEffect.ts`).
   */
  readonly effect?: CommandEffect;
  run(ctx: CommandContext): Promise<void>;
}
