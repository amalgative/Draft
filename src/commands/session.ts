import type { GeneratedVerb } from "../engine/scene/generated";
import { entityTypeName } from "../i18n/entityTypeName";
import { commandTitle } from "./commandTitle";
import { t, tPlural } from "../i18n/t";
import type { CameraState, Point } from "../engine/viewport/camera";
import type { Drawing } from "../engine/scene/drawing";
import { type Entity, type EntityId } from "../engine/scene/entity";
import { partitionGenerated, refusalMessage } from "../engine/scene/generated";
import type { LassoMode } from "../engine/scene/lasso";
import type { SelectionWindow } from "../engine/scene/selectionWindow";
import { historyFor } from "../engine/commands/historyFor";
import { VersionLog } from "../engine/version/versionLog";
import { describeFilter } from "../engine/scene/selectionFilter";
import { isGrouped } from "../engine/scene/group";
import {
  AddEntitiesCommand,
  DeleteEntitiesCommand,
  ModifyEntitiesCommand,
} from "../engine/commands/entityCommands";
import { GhostBuffer } from "./ghost";
import { matchKeyword, parseInput, parseTimes, parseTimesPaper, resolvePoint } from "./coords";
import { fmtAng } from "./format";
import {
  feedFilter,
  label,
  narrowFilter,
  parseFilter,
  startFilter,
  type FilterState,
} from "./pointFilter";
import { parseAngle } from "../engine/units/units";
import {
  angleFromUcs,
  constructionElevation,
  fromUcs,
  planToPlane,
  toUcs,
  ucsPlane,
  ucsPlaneElevation,
  worldPoint,
  type Ucs,
} from "../engine/scene/ucs";
import { planProjection, type Point3 } from "../engine/geometry/plane";
import { MODEL_SPACE } from "../engine/scene/layout";
import { isShellDrawing } from "../state/documents";
import { runsWithoutADrawing } from "./withoutADrawing";
import { stampForCommit, type CommitAs } from "./stamp";
import { keepViewportsOnSheet } from "./planeGuard";
import type {
  AngleRequest,
  AngleResult,
  CommandContext,
  CommandDef,
  DistanceRequest,
  DistanceResult,
  EditTextRequest,
  EditTextResult,
  PointRequest,
  PointResult,
  SelectionRequest,
  SelectionResult,
  StringRequest,
  StringResult,
  TimesPaperResult,
  TimesResult,
  ValueRequest,
  ValueOrPointResult,
} from "./types";
import { errorText } from "./errorText";

/**
 * The input router: the single place a pending command request is satisfied
 * from either the pointer or the command line.
 *
 * Exactly one request is outstanding at a time. The running command is parked on
 * an `await`; this holds that promise's `resolve` and calls it when input
 * arrives — from a canvas click, a typed coordinate, a keyword, or Escape. The
 * command cannot tell which, and does not care.
 *
 * Pan and zoom are deliberately NOT routed through here. They mutate the camera
 * in the view while the pending request sits untouched, which is precisely how
 * transparency (spec.md §4.3) costs nothing: the awaited promise simply resolves
 * later, against whatever camera is current by then.
 */
const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * An in-plane DIRECTION as an angle request's answer — what a pick, a typed
 * point and a typed `<a` all name (see `AngleRequest.measures`).
 *
 * A direction request takes it as it stands. A turn measures it from its
 * reference, which is the UCS X axis unless the request names another: other CAD
 * programs read a picked rotation angle from the UCS X axis, so a cursor lying along
 * that axis turns nothing — the same zero a typed `0` gives.
 */
const fromDirection = (req: AngleRequest, u: Ucs, planeBearing: number): number =>
  req.measures === "direction" ? planeBearing : planeBearing - (req.referenceAngle ?? angleFromUcs(u, 0));

/**
 * A TYPED number as an angle request's answer. A direction is a bearing typed in
 * the UCS (§16.3), so the frame's own angle is added; a turn is exactly what was
 * typed, in no frame at all (decided 2026-10-06 — as the conventional ROTATE).
 */
const fromTyped = (req: AngleRequest, u: Ucs, typed: number): number =>
  req.measures === "direction" ? angleFromUcs(u, typed) : typed;

/** The answer a point `p` gives an angle request: the direction from its base point. */
const bearing = (req: AngleRequest, u: Ucs, p: Point): number =>
  fromDirection(req, u, Math.atan2(p.y - req.basePoint.y, p.x - req.basePoint.x));

type Pending =
  | { kind: "point"; req: PointRequest; resolve: (r: PointResult) => void }
  | {
      kind: "value";
      req: ValueRequest;
      resolve: (r: ValueOrPointResult | TimesResult | TimesPaperResult) => void;
    }
  | { kind: "distance"; req: DistanceRequest; resolve: (r: DistanceResult) => void }
  | { kind: "angle"; req: AngleRequest; resolve: (r: AngleResult) => void }
  | { kind: "string"; req: StringRequest; resolve: (r: StringResult) => void }
  | { kind: "editText"; req: EditTextRequest; resolve: (r: EditTextResult) => void }
  | { kind: "selection"; req: SelectionRequest; resolve: (r: SelectionResult) => void }
  | null;

/**
 * A point a PANE has already resolved onto the construction plane (spec.md
 * §16.6, §16.1).
 *
 * What the 3D pane hands the session, and the division of labour it records: a
 * pane owns its camera, so rule 1 — "a cursor ray meets the construction plane at
 * exactly one point" — is answered where the ray is known, and what crosses into
 * the session is the point, in the frame a command works in. It is the same shape
 * as a `PointResult`'s answer for exactly that reason.
 */
export interface PlanePick {
  /** In the construction plane's own frame. */
  point: Point;
  /**
   * §16.2's Z — how far off the construction plane, when the pane has one to
   * state. Absent means ON the plane, which is every 2D-pane pick and every 3D
   * pick that was not overridden by an object snap.
   */
  z?: number;
}

/**
 * A pending prompt, described rather than rendered.
 *
 * Everything here is already known to the session; what this adds is that it can
 * be ASKED for. §11.1 makes the command registry data so three surfaces can read
 * one table; this is the same argument one level down, for what a running
 * command wants next.
 */
export interface PendingPrompt {
  kind: "point" | "value" | "distance" | "angle" | "string" | "selection" | "editText";
  /** The id of the command asking, or null if it somehow has none. */
  command: string | null;
  /** The text a person is shown. */
  prompt: string;
  /** The keywords this prompt accepts, exactly as they may be typed. */
  keywords: string[];
  /** What an empty Enter does here. */
  onEnter: "default" | "finish" | "cancel";
  /** The value an empty Enter returns, when `onEnter` is "default". */
  defaultValue?: number | string;
  /** The point a distance or angle is measured from, when there is one. */
  basePoint?: Point;
}

/**
 * What a command did, for a caller that cannot read the command line.
 *
 * Ids rather than entities: an entity is a snapshot that is stale the moment
 * anything else touches it, and the id is what every other surface in this
 * project uses to mean "that object" (`plan.md` §3.11).
 */
export interface CommandEffect {
  created: EntityId[];
  modified: EntityId[];
  erased: EntityId[];
}

export interface SessionCallbacks {
  /** Something visual changed — repaint the interaction layer. */
  onRepaint(): void;
  /** The prompt or running-command state changed — refresh the command line. */
  onPromptChange(): void;
  /** Append to the command line's execution log. */
  onEcho(text: string, kind: "prompt" | "input" | "info" | "error"): void;
}

/**
 * The request kinds a CURSOR can answer — and therefore the kinds §16.3's
 * Dynamic UCS may borrow a plane for.
 *
 * ONE set, read by `pickIsAnswer` (which the panes ask before doing anything
 * with a click) and by `setPending` (which drops a borrowed frame when the
 * prompt stops being one of these). Two lists of one fact is how they come to
 * disagree — and disagreeing here means a plane borrowed for a point survives
 * into an entity pick, which is what `requireSamePlane` then refuses against.
 */
const POINT_KINDS = new Set(["point", "distance", "angle"]);

/**
 * Does a cursor answer THIS request — its kind, or a value prompt that opted in
 * with `acceptsPoint` (ZOOM's first prompt, where a pick is a window corner)?
 *
 * ⚠ The one reader of `POINT_KINDS`, for the reason that set gives: `pickIsAnswer`
 * and `setPending` asking two different questions is how they come to disagree.
 */
/**
 * What a POINT answers at a distance prompt — the plan distance from its base,
 * or, for a HEIGHT (`DistanceRequest.height`), how far above the base the point
 * is when the point says. See that field for why the rule forks on the pick and
 * never on the pane.
 *
 * ⚠ The one copy: the preview, the click and a typed coordinate all come
 * through here, which is what makes "the committed result equals the last
 * preview" true by construction rather than by three copies agreeing.
 */
export function measured(
  req: DistanceRequest,
  at: PlanePick,
  /**
   * The pick in the WORLD — needed only by `along`, whose direction is a world
   * vector. The session passes one built from the drawing's UCS; without it an
   * `along` request falls back to the plan distance.
   */
  toWorld?: (at: PlanePick) => Point3,
): number {
  if (req.measure && toWorld) return req.measure(toWorld(at));
  if (req.height && at.z !== undefined) return at.z - req.height.baseZ;
  if (req.along && toWorld) {
    const { origin: o, dir: n } = req.along;
    const w = toWorld(at);
    if (at.z !== undefined) return (w.x - o.x) * n.x + (w.y - o.y) * n.y + (w.z - o.z) * n.z;
    // A plan pick: the offset along the direction's HORIZONTAL part, when it has
    // one worth measuring along; straight up or down it has none, and the plan
    // distance is the only thing a plan pick can say (`height`'s rule).
    const h = Math.hypot(n.x, n.y);
    if (h > 0.1) return ((w.x - o.x) * n.x + (w.y - o.y) * n.y) / h;
    return Math.hypot(w.x - o.x, w.y - o.y);
  }
  return distance(req.basePoint, at.point);
}

function wantsPoint(p: Pending): boolean {
  if (!p) return false;
  return POINT_KINDS.has(p.kind) || (p.kind === "value" && p.req.acceptsPoint === true);
}

/**
 * Why the session declined to run a command at all.
 *
 * ⚠⚠ **A CODE, because the consumer is a program.** The drafter gets the echoed
 * sentence; a macro, the MCP bridge and §12's plugin host get this. Adding a
 * refusal path here without adding a member is how the last one arrived at an
 * agent as `status: "done"`.
 */
export type SessionRefusal =
  /** §11.9: no drawing is open and this command needs one. */
  | "no-drawing"
  /**
   * The command declined itself through `ctx.refuse` — §11.1's availability
   * predicates, via `blocked()` and `panelCommands`' hoisted guard.
   *
   * ⚠⚠ **A CODE, and the sentence is separate.** The drafter reads the sentence
   * in the command log; a program gets this. Before it existed the two parties
   * were told opposite things about one command.
   */
  | "unavailable";

/**
 * Echo the command as the drafter would have typed it.
 *
 * ⚠⚠ **`aliases[0]` IS OPTIONAL, and assuming otherwise crashed the session.**
 * `CommandDef.aliases` is a plain array with no non-empty guarantee, and every
 * def on the register happens to have one — so `def.aliases[0].toUpperCase()`
 * worked for 290 commands and threw a `TypeError` on the first def built
 * OUTSIDE the register. **A run that is not a drafter typing has nothing to
 * echo, and that is a missing line rather than a failure.**
 *
 * ⚠ Returns the text rather than doing the echo, so the `onEcho` call stays at
 * its call site — `echoInventory` reads a call's first token, and a detector
 * cannot see a form it was not written for.
 */
/**
 * What the transcript shows in place of a secret.
 *
 * ⚠ Not a translated string: it is a row of dots, and a row of dots is the same
 * in every language. ⚠⚠ Fixed length, deliberately — a mask that matched the
 * value's length would publish how long the key is.
 */
const SECRET_MASK = "\u2022".repeat(8);

function typedAs(def: CommandDef): string | null {
  const typed = def.aliases[0];
  return typed ? typed.toUpperCase() : null;
}

/**
 * A request's prompt as the drafter READS it: its sentence, its keyword list,
 * its terminator. The live prompt line (`CommandSession.prompt`) and the
 * transcript's echo of the question (`askedLine`) are both this, so the two
 * cannot disagree.
 *
 * ⚠⚠ **THE TERMINATOR IS NOT `": "` IN EVERY LANGUAGE, and this line was
 * about to make all ~516 prompts wrong at once.**
 *
 * French puts a space BEFORE a colon. This catalogue's own French already
 * does it everywhere else — *"Accrochages : {list}"*, *"Couleur du marqueur
 * : {color}"* — so a hardcoded `": "` here would have contradicted the app's
 * own convention on every prompt a drafter reads, and would have looked like
 * a translation-quality problem rather than one character in one getter.
 *
 * ⚠ The KEYWORDS stay canonical inside the brackets — they are typed input.
 * What the language controls is the punctuation and the order.
 */
function promptLine(req: { prompt: string; keywords?: readonly string[] }): string {
  const keywords = req.keywords?.length ? req.keywords : null;
  return keywords
    ? t("prompt.line.keywords", { prompt: req.prompt, keywords: keywords.join("/") })
    : t("prompt.line", { prompt: req.prompt });
}

/**
 * The transcript's copy of a question, echoed the moment it is asked.
 *
 * ⛔ **It is the live line, not the request's bare sentence** (DRIVE 10-19).
 * The echo used to be `req.prompt` alone, and 96 of the catalogue's prompts
 * end in "or", because the keyword list is what follows: once answered, the
 * history read `Specify first corner of the area <Fit>, or` and then `> Fit`,
 * a sentence that stops before the choices it offered. The live line had the
 * list; the record of it did not.
 *
 * ⚠ Without the trailing space the terminator carries for the caret — this is
 * a line in a transcript, and Copy all would carry the space otherwise.
 * `CommandLine`'s `withoutLiveEcho` compares the live line the same way.
 */
function askedLine(req: { prompt: string; keywords?: readonly string[] }): string {
  return promptLine(req).trimEnd();
}

export class CommandSession {
  readonly ghost = new GhostBuffer();

  /**
   * The drawing's durable record (`spec.md` §18, `plan.md` 7.1b).
   *
   * ⚠ **Recorded HERE rather than in `History`, and the two are not the same
   * list.** The undo stack is a ring buffer that drops its oldest step at a depth
   * cap — right for undo, fatal for a version, because the step it discarded is
   * the one somebody wants back on Thursday. This is the one place where a
   * mutation's BEFORE and AFTER are both in hand as real entities, which is
   * exactly what 7.1's decision requires a version to be made of.
   *
   * ⚠ **Persisted now.** This paragraph used to say durability needed a Rust
   * change and that the log lived for the session only; `version_delta` and its
   * companions landed, SAVE writes them and OPEN reads them, so the sentence had
   * become the misleading one.
   */
  readonly versions = new VersionLog();

  /** Record one mutation. Every commit, modify and erase passes through here. */
  private record(before: readonly Entity[], after: readonly Entity[], label: string): void {
    this.versions.append({
      label,
      time: Date.now(),
      author: this.drawing.author,
      before: before.map((e) => ({ ...e })),
      after: after.map((e) => ({ ...e })),
      /**
       * ⚠ **Which SPACE this happened in** (§9). A command runs in one space, and
       * this is the only place that knows which — `restoreTo` hands entities back
       * to re-add and `addMany` writes to whatever is active, so without this a
       * title block erased from a sheet and restored while the model was on screen
       * came back in the middle of the building.
       *
       * ⚠ Written only when it is NOT the model, so an ordinary drawing records
       * exactly what it always did and no existing file or wire frame changes.
       */
      ...(this.drawing.activeSpace !== MODEL_SPACE ? { space: this.drawing.activeSpace } : {}),
    });
  }

  private pending: Pending = null;
  /**
   * The command whose CONTEXT installed `pending`, or null for one installed from a
   * context outliving its command — §18.5's `resolveIncoming` is the only such caller.
   *
   * ⚠ **`finish` needs it because a finishing command may no longer own the session.**
   * A displaced command unwinds one microtask later, by which time something else has
   * installed a prompt of its own, and an unconditional clear wipes that instead.
   */
  private pendingOwner: CommandDef | null = null;
  /** Callbacks waiting for the drafter to be free — see `CommandContext.whenIdle`. */
  private readonly idleWaiters = new Set<() => void>();
  private running: CommandDef | null = null;
  private lastCommand: CommandDef | null = null;
  /**
   * Latest cursor position, ON THE CONSTRUCTION PLANE and in its own frame,
   * after constraints (spec.md §16.1).
   *
   * A pane's cursor is in whatever the pane draws in — plan for the 2D one,
   * pixels for the 3D one — and it is converted at the door rather than by each
   * reader. That is what it was NOT: the field held a plan point, `pointerMove`
   * converted it for the live preview and the three seeded previews in
   * `getPoint`/`getDistance`/`getAngle` did not, so on a tilted plane a rubber
   * band started in the wrong frame and jumped to the right one on the first
   * mouse move. Invisible on the world plane, where the conversion is the
   * identity, which is why it survived.
   *
   * Null when there is nowhere to put it: the plane edge-on to the 2D pane, or
   * no pointer yet.
   */
  private cursorOnPlane: Point | null = null;
  /**
   * §16.2's Z the cursor last STATED, alongside `cursorOnPlane` — present only
   * when the 3D pane's cursor was snapped or tracked off the plane.
   *
   * ⚠ Kept so a HEIGHT prompt (`DistanceRequest.height`) can seed its preview
   * with the same answer a click at that spot would give. Without it the seeded
   * frame measured a plan distance and the next move measured a height, and the
   * preview jumped between two different numbers for one cursor.
   */
  private cursorZ: number | undefined = undefined;
  /** Ids accumulated during an in-progress selection step. */
  private pickedIds: EntityId[] = [];
  /**
   * A typed WINDOW or CROSSING part-way through its two corners (spec.md §3.4).
   *
   * A selection prompt takes one line of text and a window needs two POINTS,
   * which §3.4 records as "a change to the request itself rather than another
   * option". This is that change, and it is deliberately small: the selection
   * request is unchanged, and the session holds the half-finished box while it
   * asks for the second corner. A command never learns any of it happened.
   */
  private pendingBox: { crossing: boolean; first?: Point } | null = null;
  /** A polygon or fence being typed a point at a time — §3.4's WP/CP/F. */
  private pendingLasso: { mode: LassoMode; points: Point[] } | null = null;
  /**
   * A typed `G` waiting for the group name (spec.md §3.4, §7.7).
   *
   * The same shape `pendingBox` is, for a different reason: a box needs a second
   * POINT and this needs a NAME, and neither fits in the one line of text a
   * selection prompt takes. A command never learns it happened.
   */
  private pendingGroup = false;
  /**
   * EVERY window the selection in progress was swept with (§6.6's STRETCH),
   * whichever pane or typed option swept it — `SelectionWindow` is the
   * authority on the shape, and on why a 3D window is a PREDICATE and not a box.
   *
   * ⚠ **A list, recorded whole; the READER decides.** STRETCH reads only the
   * LAST of them (the owner's ruling, 2026-10-30) and says when objects an
   * earlier window caught were therefore not stretched.
   */
  private pickedWindows: SelectionWindow[] = [];
  /**
   * What the command currently running has done to the drawing so far.
   *
   * `Drawing.lastCreated` already answers "what was made", because §3.4's Last
   * needs it. This is the other two thirds — what was CHANGED and what was
   * REMOVED — and it is per COMMAND rather than per commit, so a command that
   * erases a profile and makes a solid reports both halves of what it did.
   *
   * For a person the command line already says; for anything else there was no
   * answer at all, and "did that work?" is the first question a driver asks.
   */
  private touched: CommandEffect = { created: [], modified: [], erased: [] };
  private lastEffect: CommandEffect = { created: [], modified: [], erased: [] };

  constructor(
    private drawing: Drawing,
    private readonly cb: SessionCallbacks,
  ) {
    /**
     * ⚠⚠ **The route by which §18.3's NAME TABLES reach the version log.**
     * `record` below is called from the entity paths only — commit, modify, erase
     * — so before this line fifteen of the eighteen command classes in
     * `engine/commands` were versioned nowhere: every layer, layout, style and
     * rename. `execute` is the one seam they all already funnel through.
     *
     * ⚠ **THIS DRAWING's stack.** It was the module singleton, so with two
     * documents open every session would have been listening to every other
     * document's edits and writing them into its own §18 log.
     *
     * ⚠ **Commands that record through `record` declare no `versionDelta`**, which
     * is what stops a commit being written to the log twice. The two routes are
     * disjoint by construction rather than by a flag anybody has to remember.
     */
    this.unsubscribe = historyFor(this.drawing).onExecuted((d, label) => {
      this.versions.append({
        label,
        time: Date.now(),
        author: this.drawing.author,
        before: d.before,
        after: d.after,
        ...(d.tables ? { tables: d.tables } : {}),
      });
    });
  }

  /**
   * Detach from `history`.
   *
   * ⚠ **`history` is a module singleton, so this is not optional bookkeeping.** A
   * session that never detaches stays subscribed forever and keeps appending to a
   * log nobody reads — and in a test file that builds a session per case, every
   * earlier session still receives every later command.
   */
  private readonly unsubscribe: () => void;
  dispose(): void {
    this.unsubscribe();
  }

  setDrawing(d: Drawing): void {
    this.drawing = d;
  }

  /**
   * The drawing this session is running against.
   *
   * A reader rather than a public field, because the field is REASSIGNED when a
   * drawing is opened in place — a component that captured it once would grey
   * its buttons against the previous drawing forever.
   */
  currentDrawing(): Drawing {
    return this.drawing;
  }

  // --- state the UI reads -------------------------------------------------

  get activeCommand(): CommandDef | null {
    return this.running;
  }

  /**
   * Nothing is waiting on the drafter: no command running, no prompt outstanding.
   *
   * ⚠ **Both halves matter.** A command can be running with no prompt up, and a
   * prompt can be outstanding with no command running — which is exactly the state
   * §18.5's conflict resolution creates, and why this is not `activeCommand === null`.
   */
  get idle(): boolean {
    return this.running === null && this.pending === null;
  }

  /** Fire and clear the idle waiters, if the session has actually gone idle. */
  private notifyIdle(): void {
    if (!this.idle || this.idleWaiters.size === 0) return;
    const waiting = [...this.idleWaiters];
    // ⚠ Cleared BEFORE they run: a waiter that asks to wait again must queue for the
    // NEXT idle rather than be dropped by this loop's own clear.
    this.idleWaiters.clear();
    for (const fn of waiting) fn();
  }

  get prompt(): string {
    if (!this.pending) return "";
    const req = this.pending.req;
    // ⚠ **A POINT FILTER REPLACES THE PROMPT, and driving is what found this.**
    // The echo said "Take X of:" and "(need YZ)" while the LIVE prompt — the
    // line beside the cursor, the one a drafter actually reads — went on saying
    // "Specify next point or [Close/Undo]" throughout. Mid-composition the
    // command's question is not the one being asked, and the keywords it offers
    // are not on the table either: `Close` at a `(need YZ)` prompt would close a
    // polyline with a half-composed point in hand.
    //
    // Third time on this branch that the surface a drafter READS disagreed with
    // what the app was doing, after §6.10's history label and §8.12's.
    if (this.pointFilter) {
      const f = this.pointFilter;
      const asking = f.got.x === undefined && f.got.y === undefined && f.got.z === undefined;
      return asking
        ? t("prompt.filter.take", { taking: label(f.taking) })
        : t("prompt.filter.need", { need: label(f.need), taking: label(f.taking) });
    }
    return promptLine(req);
  }

  get keywords(): readonly string[] {
    // None while a filter is composing: §10.2 makes keywords CLICKABLE, and a
    // `Close` offered at a `(need YZ)` prompt is a button that would close a
    // polyline with half a point in hand.
    if (this.pointFilter) return [];
    const req = this.pending?.req;
    return req && "keywords" in req ? (req.keywords ?? []) : [];
  }

  get isBusy(): boolean {
    return this.running !== null;
  }

  /**
   * Title of the last root command, for a "Repeat X" affordance. Null before the
   * first command of the session — the same condition under which Enter on an
   * empty prompt does nothing (spec.md §4.4), so the two never disagree.
   */
  get lastCommandTitle(): string | null {
    // ⚠⚠ `commandTitle`, not `.title`. This feeds the right-click menu's
    // "Repeat X", and the call-site guard for `def.title` is scoped to
    // `src/ui/` — so a raw read HERE was invisible to it and the menu said
    // "Repeat Line" in a French app where every other surface said "Ligne".
    // ⚠ Safe because it is DISPLAY only: the menu item submits empty text,
    // which is what repeats a command, so the label is never matched on.
    return this.lastCommand ? commandTitle(this.lastCommand) : null;
  }

  /**
   * What the session is currently waiting for, or null when nothing is pending.
   *
   * The view needs this to disambiguate a click on empty space: mid-`getPoint`
   * it is a coordinate, mid-`getSelection` it starts a marquee, and when idle it
   * starts a marquee too. Without it the view would swallow point picks.
   */
  /**
   * What is being asked, in a form something other than a person can read
   * (spec.md §11.1, `plan.md` Phase 6).
   *
   * `pendingKind` below says a point is wanted; it does not say which keywords
   * are offered, or what an empty Enter will do. A DRIVER — a keybinding
   * resolver, a bridge, the in-app assistant Phase 7.3 records — has to know
   * both, and without them it can only replay a script it was told in advance.
   *
   * The gap is not hypothetical: `getSelection` with an existing selection
   * RESOLVES IMMEDIATELY rather than prompting, so a driver that assumed a
   * selection prompt sends its answer to the next question instead. That caught
   * this project's own tests twice in one session. Asking beats guessing.
   *
   * Null when nothing is pending, which is also the answer a driver needs: it is
   * how you tell "the command wants something" from "the command has finished".
   */
  get pendingPrompt(): PendingPrompt | null {
    const p = this.pending;
    if (!p) return null;
    const req = p.req as {
      prompt: string;
      keywords?: readonly string[];
      defaultValue?: number | string;
      basePoint?: Point;
      useExisting?: boolean;
    };
    return {
      kind: p.kind,
      command: this.running?.id ?? null,
      prompt: req.prompt,
      keywords: [...(req.keywords ?? [])],
      // What an empty Enter DOES, which is the question a driver most often gets
      // wrong and the one the prompt text answers only by convention. A request
      // with a default returns it; a SELECTION step finishes with what has been
      // picked so far (§3.4); everything else cancels.
      onEnter:
        req.defaultValue !== undefined
          ? "default"
          : p.kind === "selection"
            ? "finish"
            : "cancel",
      ...(req.defaultValue !== undefined ? { defaultValue: req.defaultValue } : {}),
      ...(req.basePoint ? { basePoint: { ...req.basePoint } } : {}),
    };
  }

  get pendingKind():
    | "point"
    | "value"
    | "distance"
    | "angle"
    | "string"
    | "selection"
    | "editText"
    | null {
    return this.pending?.kind ?? null;
  }

  /**
   * Does a left click in a pane ANSWER what is pending, or start a gesture?
   *
   * The question every pane has to ask before it does anything with a click, and
   * it belongs HERE because the session is what knows which requests
   * `pointerPick` can resolve. A pane listing the kinds itself is a second
   * answer to the same question, and the second answer was wrong: `DrawingView`
   * routed `point` and `distance` and left ANGLE out, so `pointerPick`'s angle
   * branch — written, tested at this level, and reached by nothing — was the
   * ninth mechanism in this project found built and unreachable.
   *
   * What that cost a drafter: ROTATE previews its rotation on every cursor move,
   * because `pointerMove` never had the same omission, so the geometry followed
   * the mouse and the click that should have committed it started a marquee
   * instead. A preview that cannot be clicked is worse than no preview.
   */
  get pickIsAnswer(): boolean {
    return wantsPoint(this.pending);
  }

  /**
   * The point the pending request measures from, when it has one.
   *
   * The snap engine needs this: Perpendicular and Tangent are defined relative to
   * the command's previous point, and ortho/polar have nothing to lock against
   * without it.
   */
  get pendingBasePoint(): Point | null {
    const p = this.pending;
    if (p?.kind === "point") return p.req.basePoint ?? null;
    if (p?.kind === "distance") return p.req.basePoint;
    if (p?.kind === "angle") return p.req.basePoint;
    return null;
  }

  /**
   * The pending prompt is a HEIGHT (`DistanceRequest.height`): where it is
   * measured from, in the plane, and at what elevation.
   *
   * ⚠ The 3D pane asks this so it can track the cursor up the Z axis through
   * `base` — without it an unsnapped move there lands ON the construction plane
   * and a height prompt previews a plan distance in the one pane where a height
   * is visible. A getter rather than a pane-side list of which commands want
   * heights, for the reason `pickIsAnswer` gives.
   */
  /**
   * Answer the pending point, distance or angle prompt with a KEYWORD, as though
   * it had been typed — for a pane that changes what the prompt MEANS mid-way:
   * the GRIP GIZMO's handle click and frame toggle (§16.13), which the command
   * answers by asking again under the new constraint. False when nothing such is
   * pending.
   */
  answerKeyword(keyword: string): boolean {
    const p = this.pending;
    if (!p || (p.kind !== "point" && p.kind !== "distance" && p.kind !== "angle")) return false;
    this.pending = null;
    this.ghost.clear();
    p.resolve({ kind: "keyword", keyword });
    this.cb.onPromptChange();
    return true;
  }

  /**
   * The pending point prompt wants an EDGE of these solids (`PointRequest.edgePick`).
   *
   * A getter for `pendingAlong`'s reason: the 3D pane asks the prompt what it
   * wants rather than keeping a list of which commands pick edges.
   */
  get pendingEdgePick(): { readonly solids: readonly EntityId[] } | null {
    const p = this.pending;
    return p?.kind === "point" && p.req.edgePick ? p.req.edgePick : null;
  }

  /** Whether empty-space press may begin a drag-release corner sequence (`PointRequest.dragRelease`). */
  get pendingDragRelease(): boolean {
    const p = this.pending;
    return p?.kind === "point" && p.req.dragRelease === true;
  }

  /** The pending prompt measures ALONG a world direction (`DistanceRequest.along`). */
  get pendingAlong(): { origin: Point3; dir: Point3 } | null {
    const p = this.pending;
    return p?.kind === "distance" && p.req.along ? p.req.along : null;
  }

  /** A pick in the WORLD, for `measured`'s `along` — see `DistanceRequest.along`. */
  private readonly worldOf = (at: PlanePick): Point3 => {
    const u = this.drawing.ucs.current;
    return worldPoint(
      u,
      at.point,
      at.z === undefined
        ? constructionElevation(u, this.drawing.currentElevation)
        : ucsPlaneElevation(u) + at.z,
    );
  };

  /**
   * The keyword an empty answer gives at the pending prompt (`emptyKeyword`) —
   * §6.11's hot-grip mode cycle. The app reads it to let SPACE on an empty line
   * answer, which `spaceCommits` otherwise declines.
   *
   * ⚠ A VALUE prompt's `emptyKeyword` (ZOOM's real-time) is deliberately not
   * reported here: it is ENTER's, and Space on an empty line has committed
   * nothing at a value prompt all along. Saying it here would make Space start
   * real-time zoom too — a new meaning for a key, which is not this change's.
   */
  get pendingEmptyKeyword(): string | null {
    const p = this.pending;
    if (p?.kind === "point" || p?.kind === "distance" || p?.kind === "angle") {
      return p.req.emptyKeyword ?? null;
    }
    return null;
  }

  get pendingHeight(): { base: Point; baseZ: number } | null {
    const p = this.pending;
    if (p?.kind !== "distance" || !p.req.height) return null;
    return { base: p.req.basePoint, baseZ: p.req.height.baseZ };
  }

  // --- running commands ---------------------------------------------------

  /**
   * Start a command. If one is already running it is cancelled first — CAD
   * convention is that invoking a new command ends the current one, rather than
   * nesting (transparent commands excepted, and those never come through here).
   *
   * ⚠⚠ **THIS PROMISE NEVER REJECTS, AND THIRTEEN CALL SITES DEPEND ON IT.**
   * Every surface reaches a command through here and every one of them writes
   * `void session.run(def)` — the ribbon, the menu, the canvas gestures, seven
   * panels. None of them can await, because none of them is in an async context,
   * so a rejection from this method is an unhandled one thirteen times over.
   *
   * ⚠ `runAtTheDoor` below already caught a throw from the COMMAND — *"a command
   * that throws must not wedge the session"* — but not from the work around it:
   * its `finally` runs `historyFor(...).group(...)` and `this.finish(def)`
   * OUTSIDE that `try`, its `catch` calls `onEcho`, and `groupMark()`,
   * `cancel()` and `onPromptChange()` all run before the `try` begins. A throw
   * from any of those rejected `run` while every caller dropped it.
   *
   * ⚠⚠ **The guarantee is at THE DOOR rather than at the callers, which is this
   * method's own standing argument** — *"HERE because this is the one door"*,
   * and *"a per-command fix would leave the seventh command to rediscover the
   * defect"*. Thirteen `.catch`es would be exactly what that reasoning forbids,
   * and would not cover the fourteenth caller nobody has written yet.
   *
   * ⚠ **Asserted, not merely claimed.** `sessionRunNeverRejects.test.ts` throws
   * from the command, from `onEcho`, from the history group and from `finish`,
   * and requires this to resolve in every case — so the `void-safe` annotations
   * at those thirteen sites point at something the suite holds rather than
   * something a comment says.
   */
  /**
   * ⚠⚠ **Returns WHY it declined, and that return type is a defect fix.** It was
   * `Promise<void>`, so a command the session refused was indistinguishable from
   * one that ran and did nothing — and `BridgeDriver` reported the refusal to an
   * AI client as `status: "done"`. **An agent was told its command succeeded,
   * drew nothing, and every command it issued afterwards reasoned about a
   * drawing that did not exist.**
   *
   * ⚠ A type that cannot express an outcome reports that outcome as whatever it
   * can express. `null` is success; anything else is the reason.
   */
  async run(def: CommandDef): Promise<SessionRefusal | null> {
    try {
      return await this.runAtTheDoor(def);
    } catch (err) {
      /**
       * ⚠ The last resort, and it is allowed to fail silently — but only here.
       * If `onEcho` is what threw, calling it again is the one thing certain not
       * to work, and there is nowhere left to report to. Swallowing at exactly
       * one place, with the reason written down, is the price of the guarantee
       * above; swallowing anywhere else in this file would not be.
       */
      try {
        this.cb.onEcho(errorText(err), "error");
      } catch {
        // Nothing left to tell.
      }
      // ⚠ A command that THREW is not a session refusal. The session let it run;
      // what happened after is the command's own failure and is reported by the
      // echo above. Returning a refusal code here would tell a caller the door
      // was shut when it was open.
      return null;
    }
  }

  private async runAtTheDoor(def: CommandDef): Promise<SessionRefusal | null> {
    /**
     * §11.9 — nothing is open, so most commands have nothing to act on.
     *
     * ⚠⚠ **HERE because this is the one door.** Every surface reaches a command
     * through `session.run`; a check in the command line alone would leave the
     * ribbon, the menu bar and the canvas's own gestures drawing into the shell
     * document — a drawing nobody can see, save or list. `runsWithoutADrawing`
     * says which commands are exempt and why.
     *
     * ⚠ **Before `this.running` is set**, so a refused command leaves the
     * session exactly as it found it rather than idle-but-marked.
     *
     * ⚠⚠ **It asks about the DRAWING, not about how many documents are open**,
     * and the first version asked the second question. Eight hundred tests build
     * a session on a bare `Drawing` that was never added to the store, and every
     * one of them was refused — as a macro, a headless driver and §12's plugin
     * API all would be. The hazard is authoring into something nobody can see,
     * which is a property of the drawing in hand.
     */
    // ⚠ Cleared per run, or a refusal would be attributed to the next command.
    this.refusedWhy = null;
    if (isShellDrawing(this.drawing) && !runsWithoutADrawing(def.id)) {
      const typed = typedAs(def);
      if (typed) this.cb.onEcho(typed, "input");
      this.cb.onEcho(t("session.refuse.noDrawing", { command: commandTitle(def) }), "error");
      // ⚠ Reported as well as echoed. The echo is for the drafter; the return is
      // for every caller that is not a person — a macro, the bridge, §12's
      // plugin host — and until 2026-09-06 there was no second channel at all.
      return "no-drawing";
    }
    if (this.running) this.cancel();
    // §3.4's Previous: "the selection as it was before the current command".
    //
    // Which is TWO things, and it has to be both. A drafter who has objects
    // highlighted means those; a drafter who has just moved something means what
    // they moved, and that set is no longer highlighted — a completed command
    // leaves nothing selected, so the live set alone would make Previous answer
    // "0 found" in the case it exists for. Driving it in the app is what showed
    // that: the reading the words most obviously support is the useless one.
    //
    // Captured at the door either way, before anything this command does can
    // disturb it.
    this.previousSelection = this.drawing.selected.size
      ? [...this.drawing.selected]
      : [...this.lastResolvedSelection];
    this.running = def;
    if (!def.notRepeated) this.lastCommand = def;
    this.touched = { created: [], modified: [], erased: [] };
    /**
     * ⚠⚠ **ONE COMMAND IS ONE UNDO STEP, and it was not.**
     *
     * A command that calls `ctx.erase` and then `ctx.commit` pushed TWO history
     * entries, so one Ctrl-Z left the drawing in a state it had never been in.
     * Measured on REGION from a single closed polyline: after one undo the
     * drafter had neither their outline nor their region. Six commands pair
     * those calls today — the sweep is
     * `grep -rln "ctx.erase" src/commands --include=*.ts | xargs grep -ln "ctx.commit"` —
     * and a hand list of them would go stale on the next command anybody writes.
     *
     * ⚠ **HERE rather than at those six call sites**, for `run`'s own reason two
     * screens up: this is the one door. A per-command fix would leave the seventh
     * command to rediscover the defect, and every command that pushes more than
     * one entry for one operation has it — not only the erase-then-commit pair.
     *
     * ⚠ The mark is taken AFTER the §11.9 refusal above, so a refused command
     * groups nothing.
     */
    const undoMark = historyFor(this.drawing).groupMark();
    const typed = typedAs(def);
    if (typed) this.cb.onEcho(typed, "input");
    this.cb.onPromptChange();
    try {
      await def.run(this.makeContext(def));
    } catch (err) {
      // A command that throws must not wedge the session.
      // ⚠⚠ `commandTitle`, NOT `.title` — the same rule this file already states
      // at `lastCommandTitle`. The raw field is the English literal; the keyed
      // title is what a drafter reads everywhere else.
      this.cb.onEcho(
        t("session.echo.commandFailed", { command: commandTitle(def), error: errorText(err) }),
        "error",
      );
    } finally {
      // Kept AFTER the command ends, which is when a caller can ask: `run` is a
      // promise, and the answer to "what did that do" is only useful once it has
      // resolved. A transparent command (§4.3) run inside another overwrites it,
      // which is correct — it is the last command that finished.
      this.lastEffect = this.touched;
      /**
       * ⚠ **`def.title`, the canonical English, NOT `commandTitle(def)`.** A
       * `Command.label` is written into the version log and travels across the
       * collaboration seam, so it is canonical in every language by
       * ruling — see the comment on `Command.label`. This is the one place in
       * `run` where the untranslated title is the right one, three lines from
       * two echoes where it is the wrong one.
       *
       * ⚠ Returns false when there was nothing to group, which is the common
       * case and not a failure.
       */
      // ⚠ `undoPerStep` opts out — see `types.ts` for which commands may, and
      // why the default is the other way round.
      if (!def.undoPerStep) historyFor(this.drawing).group(undoMark, def.title);
      this.finish(def);
    }
    /**
     * ⚠⚠ **THE BOUNDARY, AND IT MUST BE READ AS WRITTEN.**
     *
     * A command that could not START reports `refused` — every §11.1
     * availability refusal, because `blocked()` and `panelCommands`' hoisted
     * guard are the only two paths and both call `ctx.refuse`.
     *
     * ⚠ **A command that STARTED and then declined still reports `done`**, with
     * its sentence in `messages`. There are 388 `ctx.echo(…, "error")` sites
     * across 107 files in `commands/` — a viewport refusing a degenerate window
     * mid-run is one — and none of them are covered here.
     *
     * **The first class is closed by construction; the second is open.** ⚠ A
     * partial guarantee that does not state its edge gets believed for the
     * whole surface.
     */
    return this.refusedWhy ? "unavailable" : null;
  }

  /**
   * What the last command that finished did to the drawing.
   *
   * The command line already tells a PERSON; this is the same fact for anything
   * else — a bridge, a macro, the in-app assistant `plan.md` 7.3 records. "Did
   * that work, and on what" is the first question any of them asks, and before
   * this the only answer available was to diff the drawing.
   *
   * `Drawing.lastCreated` overlaps the first third of it and stays, because
   * §3.4's Last is a different question with a different lifetime: it survives
   * until the next thing is CREATED, where this is replaced by the next command
   * that runs at all.
   */
  get lastCommandEffect(): CommandEffect {
    return {
      created: [...this.lastEffect.created],
      modified: [...this.lastEffect.modified],
      erased: [...this.lastEffect.erased],
    };
  }

  /**
   * Write to the command-line log from outside a command.
   *
   * Grip editing happens while IDLE, so it has no CommandContext to echo through,
   * but it still needs to tell the user which mode it is in.
   */
  echo(text: string, kind: "info" | "error" = "info"): void {
    this.cb.onEcho(text, kind);
  }

  /**
   * The text being edited in place, or null (spec.md §14 gap 11).
   *
   * The view reads this to decide whether to mount the editor. It is the whole
   * request rather than a flag, because everything the editor needs to place
   * itself is on the entity inside it.
   */
  get pendingTextEdit(): EditTextRequest | null {
    return this.pending?.kind === "editText" ? this.pending.req : null;
  }

  /**
   * Commit what the editor holds.
   *
   * An EMPTY result is a legitimate answer, not a cancel: a drafter who clears a
   * label and clicks away means to clear it. Cancelling is Escape, which goes
   * through `cancel()` like every other request — so the two outcomes stay
   * distinguishable, which is what lets TEXT abandon a new entity while TEXTEDIT
   * blanks an existing one.
   */
  submitTextEdit(value: string): void {
    const p = this.pending;
    if (p?.kind !== "editText") return;
    this.pending = null;
    p.resolve({ kind: "text", value });
    this.cb.onPromptChange();
    this.cb.onRepaint();
  }

  /** Re-invoke the last command — Enter/Space on an empty prompt (spec.md §4.4). */
  repeatLast(): void {
    if (this.lastCommand && !this.running) void this.run(this.lastCommand);
  }

  /**
   * ⚠⚠ **A finishing command clears only what is still ITS OWN.** `finish` used to
   * null `running` and `pending` unconditionally, which is right when commands take
   * strict turns and wrong the moment one is DISPLACED: the displaced command unwinds
   * a microtask later, after its successor has already installed a prompt, and the
   * unconditional clear wiped the successor's. Measured before the guard: starting
   * MOVE over a half-drawn LINE left `activeCommand` reading `undefined` while MOVE
   * was plainly running — the prompt survived only by the order two microtasks
   * happened to run in. Making the displaced request settle (see `setPending`) turned
   * that latent race into a real one, which is how it was found.
   */
  private finish(def: CommandDef | null = null): void {
    if (def !== null && this.running !== null && this.running !== def) {
      // Displaced: somebody else owns the session now. Only this command's own
      // per-run bookkeeping is safe to reset.
      this.touched = { created: [], modified: [], erased: [] };
      return;
    }
    if (this.pendingOwner !== null && def !== null && this.pendingOwner !== def) {
      // The prompt on screen belongs to something else — a context that outlived its
      // command. Leave it, and leave the rest of the interaction state with it.
      this.running = null;
      this.cb.onPromptChange();
      return;
    }
    this.running = null;
    this.pending = null;
    this.pendingOwner = null;
    this.pickedIds = [];
    this.pendingBox = null;
    this.pendingLasso = null;
    this.pendingGroup = false;
    this.pickedWindows = [];
    // §16.3's Dynamic UCS lasts for ONE command and reverts on completion. This
    // is that revert, and it is here rather than in the pane because the pane
    // does not know when a command ends — every exit runs through `finish`,
    // including a throw, a cancel and a displaced command.
    this.drawing.ucs.setTemporary(null);
    this.ghost.clear();
    this.cb.onPromptChange();
    this.cb.onRepaint();
    this.notifyIdle();
  }

  /**
   * Install a request, SETTLING whatever it displaces.
   *
   * ⚠⚠ **An outstanding request that is overwritten never resolves, and the command
   * awaiting it is orphaned for the rest of the session.** Every request below used
   * to assign `this.pending` directly, which is fine while commands take turns —
   * `run` cancels the running one first, and that is this session's established rule
   * — and is not fine for the one caller that reaches a context from OUTSIDE a
   * command: §18.5's `resolveIncoming`, which prompts from a socket handler whenever
   * a peer's conflicted work arrives.
   *
   * **Measured live**, both halves real: `SHARE` returns while the socket is still
   * opening — its own echo says "Connecting" — so the drafter carries on drawing, and
   * a round trip is long enough to start a line in. The catch-up conflict then took
   * the prompt, and `LINE`'s `getPoint` never resolved: `activeCommand` still read
   * `draw.line`, the drafter's next input answered the conflict, and the line they
   * were drawing was gone with no message.
   *
   * ⚠ **This is a consistency fix, not a policy.** Whether a peer's conflict SHOULD
   * interrupt a command — defer until idle, interrupt loudly, or re-offer later — is
   * a separate and open question. Leaving a promise permanently unresolved is wrong
   * under every one of those answers, which is why it is fixed on its own.
   *
   * ⚠ Resolving rather than rejecting, and `cancelled` rather than a new kind, for
   * `cancel`'s stated reason: a command decides for itself whether a cancel ends it
   * or just ends a step, and `LINE` keeps its committed segments either way.
   */
  private setPending(p: NonNullable<Pending>, owner: CommandDef | null): void {
    const displaced = this.pending;
    this.pending = p;
    this.pendingOwner = owner;
    /**
     * ⚠⚠ **§16.3's Dynamic UCS is dropped the moment the prompt stops wanting a
     * POINT, and this is the bug that found the rule.**
     *
     * The pane only ever SETS a borrowed frame inside its point-prompt branch,
     * so a frame borrowed during one step used to survive into the next. FILLET
     * asks for a radius (a distance prompt, which takes a cursor) and THEN picks
     * entities — and `requireSamePlane` compares those entities against
     * `ucs.current`. A face borrowed at the radius prompt would have made FILLET
     * refuse two lines on the drafter's own plane, naming a plane they never
     * chose. TRIM, DIVIDE and the other `requireSamePlane` caller are the same
     * shape.
     *
     * Clearing on the PROMPT CHANGE rather than on pointer movement is what makes
     * that airtight: a drafter who types the radius instead of picking it never
     * moves the mouse, and a clear that waited for a move would never come.
     */
    if (!wantsPoint(p)) this.drawing.ucs.setTemporary(null);
    if (displaced) displaced.resolve({ kind: "cancelled" } as never);
    /**
     * ⛔⛔ **A new prompt REPAINTS, because the command may have just drawn into
     * the ghost for it** — CHAMFERSOLID's base-surface outline, found by the PM
     * driving the built app (2026-10-03).
     *
     * A command that shows something WHILE it asks — the surface CHAMFERSOLID
     * is asking about, the edges it has chosen — writes `ctx.ghost` and then
     * awaits a prompt. A point prompt repainted only when it could SEED a preview
     * from a known cursor, and a string, value or selection prompt never did. The
     * 2D pane happened to repaint on `session:state` as well; the 3D pane repaints
     * its chrome only on `session:repaint`, and on a pointer move only while a
     * POINT is wanted. So the buffer held the outline and the 3D pane was never
     * told: measured, five world lines in the ghost and zero strokes on the chrome
     * canvas (`ui/chamferOutline3d.test.tsx`).
     *
     * HERE rather than in each request, so a request kind added later cannot
     * forget it. A point prompt that seeds then repaints a second time, which is a
     * stroke, not a rebuild.
     */
    this.cb.onRepaint();
  }

  /** Escape: resolve the outstanding request as cancelled so the command unwinds. */
  cancel(): void {
    const p = this.pending;
    this.pending = null;
    this.pendingOwner = null;
    this.ghost.clear();
    // ⚠ **A half-composed point filter dies with its prompt** (§16.2). Without
    // this, typing `.x` and pressing Escape leaves the filter armed, and the
    // FIRST CLICK of the next command is silently eaten as an ordinate — a
    // command that appears to ignore a pick, with nothing on screen to say why.
    this.pointFilter = null;
    this.angleLock = null;
    if (p) {
      // Resolving (not rejecting) lets a command decide whether a cancel ends it
      // or just ends a step — LINE keeps its committed segments, for instance.
      if (p.kind === "point") p.resolve({ kind: "cancelled" });
      else if (p.kind === "value") p.resolve({ kind: "cancelled" });
      else if (p.kind === "distance") p.resolve({ kind: "cancelled" });
      else if (p.kind === "angle") p.resolve({ kind: "cancelled" });
      else if (p.kind === "string") p.resolve({ kind: "cancelled" });
      else if (p.kind === "editText") p.resolve({ kind: "cancelled" });
      else p.resolve({ kind: "cancelled" });
    } else if (this.running) {
      this.running = null;
    } else {
      this.drawing.clearSelection();
    }
    this.cb.onPromptChange();
    this.cb.onRepaint();
    this.notifyIdle();
  }

  // --- input from the canvas ---------------------------------------------

  /**
   * A point from the 2D pane, on the CONSTRUCTION PLANE (spec.md §16.1, §16.6).
   *
   * **This is the boundary where plan coordinates become entity coordinates.**
   * The pane speaks plan, because that is what it draws in; a command speaks the
   * construction plane's own frame, because that is what the geometry it makes
   * will store. On the world plane the two are the same numbers, which is why
   * nothing above §16 has ever had to know the difference.
   *
   * Null when the plane is EDGE-ON (§16.3) — there is no point to give, and
   * inventing one from a projection that has collapsed to a line would be worse
   * than saying so.
   */
  private onPlane(plan: Point): Point | null {
    return planToPlane(this.drawing.ucs.current, this.drawing.currentElevation, plan);
  }

  /** §16.3's edge-on refusal, said in words rather than with a broken pencil. */
  private refuseEdgeOn(): void {
    this.cb.onEcho(t("session.refuse.edgeOn"), "error");
  }

  /** §16.6's rule 1 refused because the RAY lies in the plane, in a 3D pane. */
  private refuseGrazing(): void {
    this.cb.onEcho(t("session.refuse.grazing"), "error");
  }

  /** Cursor moved in the 2D pane, which speaks PLAN. */
  pointerMove(plan: Point): void {
    // Dropped onto the construction plane HERE rather than at each reader (§16.1).
    // The cursor is kept in the frame a command works in, so the seeded preview
    // in `getPoint` and the direct-distance direction in `submitText` are in the
    // same frame as the preview a move draws — they were not, and on a tilted
    // plane the seeded one was a plan point read as an in-plane one.
    this.cursorOnPlane = this.onPlane(plan);
    // A plan pick states no Z (§16.2), so the 2D pane's cursor never carries one.
    this.cursorZ = undefined;
    if (this.cursorOnPlane) this.preview({ point: this.cursorOnPlane });
  }

  /**
   * Cursor moved in a pane that resolves its own frame — the 3D pane (§16.6).
   *
   * The 3D pane hands over a point already ON the construction plane, because it
   * is the half that owns the camera: rule 1 is a ray against a plane, and only
   * the pane knows where the ray comes from. Null when its ray grazes the plane,
   * which leaves the previous cursor alone rather than inventing one.
   */
  pointerMove3d(at: PlanePick | null): void {
    if (!at) return;
    this.cursorOnPlane = at.point;
    this.cursorZ = at.z;
    this.preview(at);
  }

  /**
   * Re-run the pending request's preview at the cursor the drafter left it at.
   *
   * For a preview that finished computing AFTER the move that asked for it — a
   * kernel-built body (`draw3d/prompts.ts`'s `coalescedPreview`) — which would
   * otherwise sit unseen until the pointer moved again.
   */
  refreshPreview(): void {
    if (!this.cursorOnPlane) return;
    this.preview(
      this.cursorZ === undefined
        ? { point: this.cursorOnPlane }
        : { point: this.cursorOnPlane, z: this.cursorZ },
    );
  }

  /** Refresh the pending request's preview from a construction-plane point. */
  private preview(at: PlanePick): void {
    const onPlane = at.point;
    const p = this.pending;
    if (!p?.req || !("onPreview" in p.req)) return;
    if (p.kind === "point" && p.req.onPreview) {
      this.ghost.clear();
      p.req.onPreview(onPlane, this.ghost, at.z);
      this.cb.onRepaint();
    } else if (p.kind === "distance" && p.req.onPreview) {
      this.ghost.clear();
      // ⚠ The SAME function the click resolves through (`answerPoint`), so the
      // preview a drafter is looking at is the answer the click will give.
      p.req.onPreview(measured(p.req, at, this.worldOf), onPlane, this.ghost, at.z);
      this.cb.onRepaint();
    } else if (p.kind === "angle" && p.req.onPreview) {
      this.ghost.clear();
      p.req.onPreview(bearing(p.req, this.drawing.ucs.current, onPlane), onPlane, this.ghost);
      this.cb.onRepaint();
    }
  }

  /**
   * A click in a pane that resolves its own frame — the 3D pane (§16.6).
   *
   * `at.z` is what the 2D pane can never supply and what rule 2 is about: an
   * object snap there returns a TRUE 3D point, so the answer carries how far off
   * the construction plane it is. A pick that landed on the plane states no Z at
   * all — §16.2's "absent means the input did not say" — which is exactly what a
   * plan pick means and keeps the two panes' answers indistinguishable to a
   * command.
   *
   * Null is the grazing refusal, said once here so neither pane has to.
   */
  pointerPick3d(at: PlanePick | null, hit: EntityId | null, shift = false): void {
    const p = this.pending;
    if (!p) return;
    if (p.kind === "selection") {
      this.pickEntity(hit);
      return;
    }
    if (!at) {
      this.refuseGrazing();
      return;
    }
    this.answerPoint(p, at, shift);
  }

  /** Left click on the canvas. */
  pointerPick(plan: Point, hit: EntityId | null, shift = false): void {
    const p = this.pending;
    if (!p) return;
    // A SELECTION click needs no coordinate at all — it names an entity — so it
    // is answered before the plane is consulted and goes on working edge-on.
    if (p.kind === "selection") {
      this.pickEntity(hit);
      return;
    }
    const world = this.onPlane(plan);
    if (!world) {
      this.refuseEdgeOn();
      return;
    }
    // A plan pick states no Z: it cannot. §16.2's rule is that an absent Z means
    // the current elevation, which is where the construction plane is, which is
    // where this point landed.
    this.answerPoint(p, { point: world }, shift);
  }

  /**
   * One entity named by a click, during a selection step.
   *
   * Shared by both panes rather than restated in each: §3.3's filter refusal and
   * §7.7's group echo are behaviour, not per-pane behaviour, and the 3D pane had
   * no route into a selection step at all until it called this.
   */
  private pickEntity(hit: EntityId | null): void {
    if (!hit) return;
    const e = this.drawing.get(hit);
    if (e && !this.drawing.admits(e)) {
      // §3.3: a click on a filtered-out object SAYS SO. It is the same object it
      // was a moment ago, in the same place, and silence reads as a broken pick —
      // the drafter caused this refusal and may have forgotten they did.
      this.echo(
        t("session.refuse.filterExcludes", {
          what: entityTypeName(e.type),
          admits: describeFilter(this.drawing.selectionFilter),
        }),
        "error",
      );
      return;
    }
    // Selection steps accumulate until the user presses Enter.
    const added = this.addPicked([hit]);
    this.drawing.setSelection(this.pickedIds);
    // §7.7: a selection that EXPANDED says so, with the name. "6 found" after
    // clicking one object is otherwise unexplainable — and the drafter may not
    // have made that group in this session, or at all.
    if (e && isGrouped(e) && added > 1) {
      // ⚠⚠ In `session.ts`, which IS `ctx.echo` — the file a previous echo
      // guard was structurally blind to because it matched the CALL FORM
      // `ctx.echo` and this is the other side of it. Found by a guard that
      // keys on destination instead.
      this.echo(t("select.echo.groupFound", { count: added, group: e.group }));
    }
    this.cb.onRepaint();
  }

  /**
   * Resolve a coordinate request from a point on the construction plane.
   *
   * The one place a pick becomes an answer, for every pane: what differs between
   * the panes is how a click becomes a point, and that is over by the time this
   * runs.
   */
  private answerPoint(p: NonNullable<Pending>, at: PlanePick, shift: boolean): void {
    if (p.kind === "point") {
      // A filter mid-composition takes this pick's ORDINATES, which is the whole
      // feature: `.x` then an Endpoint snap is a point whose X comes from that
      // endpoint. Converted into the UCS, where a filter's axes are named.
      if (this.pointFilter) {
        const u = this.drawing.ucs.current;
        const local = toUcs(u, at.point);
        // ⚠ The pick's OWN z, never one read off the converted plan point:
        // `toUcs` says where the point sits in the frame, and a plan pick states
        // no elevation at all (§16.2). Inventing one here is exactly what would
        // make `.xy` silently answer the Z it is about to ask for.
        this.stepFilter(p, {
          x: local.x,
          y: local.y,
          ...(at.z === undefined ? {} : { z: at.z }),
        });
        return;
      }
      this.pending = null;
      this.ghost.clear();
      // `shift` is carried only for a PICK: typed input has no modifier, and a
      // command reading it is offering a pointer-only inversion (§6.8).
      p.resolve({
        kind: "point",
        point: at.point,
        ...(at.z === undefined ? {} : { z: at.z }),
        ...(shift ? { shift: true } : {}),
      });
      this.cb.onPromptChange();
    } else if (p.kind === "distance") {
      const value = measured(p.req, at, this.worldOf);
      const err = p.req.validate?.(value);
      if (err) {
        this.cb.onEcho(err, "error");
        return; // leave pending so the user can pick again
      }
      this.pending = null;
      this.ghost.clear();
      p.resolve({ kind: "distance", value });
      this.cb.onPromptChange();
    } else if (p.kind === "angle") {
      this.pending = null;
      this.ghost.clear();
      p.resolve({ kind: "angle", radians: bearing(p.req, this.drawing.ucs.current, at.point) });
      this.cb.onPromptChange();
    } else if (p.kind === "value" && p.req.acceptsPoint) {
      // ZOOM's bare corner (§2.2). A pick states no Z, and a value prompt has no
      // use for one.
      this.pending = null;
      this.ghost.clear();
      p.resolve({ kind: "point", point: at.point });
      this.cb.onPromptChange();
    }
  }

  /**
   * A marquee (window or crossing) resolved to a set of entities.
   *
   * Only meaningful while a selection request is pending; when idle the view
   * mutates the drawing's selection directly, since there is no command to hand
   * the result to.
   */
  pointerPickMany(ids: readonly EntityId[], window?: SelectionWindow): void {
    const p = this.pending;
    if (p?.kind !== "selection") return;
    if (window) this.pickedWindows.push(window);
    // A marquee is SILENT about what it skipped, unlike a click: it is a sweep
    // over an area rather than a statement about one object, and reporting every
    // exclusion would be a paragraph for one drag. The count it produces is the
    // feedback, which is why §3.3 asks for the filter to be visible on screen.
    this.addPicked(ids.filter((id) => {
      const e = this.drawing.get(id);
      return !e || this.drawing.admits(e);
    }));
    this.drawing.setSelection(this.pickedIds);
    this.cb.onRepaint();
  }

  /**
   * Add to the selection in progress, expanded to whole GROUPS (spec.md §7.7),
   * and report how many are new — the number every "n found" echo prints.
   *
   * ⚠ **Expanded HERE as well as in the drawing**, and both are needed. A
   * command is handed the ids this session collected rather than the drawing's
   * set, so expanding only in `Drawing.setSelection` would highlight six objects
   * and hand MOVE one of them.
   *
   * ⚠ **The §3.3 filter is applied by the CALLER, before this.** §7.7 puts the
   * criteria on what a pick LANDS on rather than on what the group brings with
   * it, so a filter admitting only lines must not strip a group of its circles.
   */
  private addPicked(ids: Iterable<EntityId>): number {
    let added = 0;
    for (const id of this.drawing.withGroups(ids)) {
      if (!this.pickedIds.includes(id)) {
        this.pickedIds.push(id);
        added++;
      }
    }
    return added;
  }

  /** Remove entities from an in-progress selection step (shift-marquee). */
  pointerUnpickMany(ids: readonly EntityId[]): void {
    const p = this.pending;
    if (p?.kind !== "selection") return;
    // Expanded like every other route (§7.7): shift-clicking one member of a
    // group must not leave the other five selected and about to be moved.
    const drop = new Set(this.drawing.withGroups(ids));
    this.pickedIds = this.pickedIds.filter((id) => !drop.has(id));
    this.drawing.setSelection(this.pickedIds);
    this.cb.onRepaint();
  }

  // --- input from the command line ---------------------------------------

  /**
   * A line of text was submitted. Resolution order matters: keyword first, then
   * coordinate. That way a command offering [Close/Undo] still reads `c` as
   * Close rather than trying to parse it as a number.
   */
  /**
   * §16.2's POINT FILTER, mid-composition.
   *
   * ⚠ **Lives on the SESSION rather than on the pending request**, because it
   * outlives neither and spans both routes into one: a filter armed by typing
   * `.x` is answered by a PICK, and the pick path and the typed path are
   * different methods. Hanging it off `pending` would put it out of reach of
   * exactly the gesture the feature exists for.
   */
  private pointFilter: FilterState | null = null;

  /**
   * §1.1's ANGLE OVERRIDE, in UCS radians, for the next point only.
   *
   * ⚠ Held in the SESSION rather than in the prompt, because it survives the
   * text that set it — `<45` answers nothing, it changes what the next answer
   * means. It dies with the prompt for the same reason a half-composed point
   * filter does: an override left armed would silently bend the first pick of
   * the next command, with nothing on screen to say why.
   */
  private angleLock: number | null = null;

  /** The active angle override in WORLD radians, for the constraint pipeline. */
  get pendingAngleLock(): number | null {
    return this.angleLock === null ? null : angleFromUcs(this.drawing.ucs.current, this.angleLock);
  }

  submitText(raw: string): void {
    const text = raw.trim();
    const p = this.pending;

    if (!p) {
      // Idle: an empty submit repeats the last command (spec.md §4.4).
      if (!text) this.repeatLast();
      return;
    }

    // While an in-place editor is open, the command line is not the surface
    // taking input — the editor is, and it has focus. Swallowing this rather
    // than echoing it keeps a stray keystroke from appearing in the transcript
    // as though the command had received it.
    if (p.kind === "editText") return;

    /**
     * ⚠⚠ **A SECRET ANSWER IS MASKED HERE, not by the command.** By the time a
     * command is resumed the echo has already happened, so the only place this
     * can be honoured is the one line that does it. **The mask is a fixed run of
     * dots rather than the value's own length**, because a length is information
     * about a key.
     */
    const shown = p.kind === "string" && p.req.secret && text ? SECRET_MASK : text;
    this.cb.onEcho(shown, "input");

    if (!text) {
      // A polygon or fence being typed finishes on an empty Enter, and it has to
      // claim that Enter BEFORE the step below completes the whole selection: a
      // polygon has no natural last point the way a box has a second corner, so
      // the only thing that can end it is the same gesture that ends a selection.
      // The drafter presses Enter twice — once to close the shape, once to accept
      // what it caught — which is what other CAD programs do and what the prompt says.
      if (p.kind === "selection" && this.pendingLasso) {
        this.collectLassoPoint("");
        return;
      }
      // ⚠ A typed WINDOW or CROSSING waiting for a corner claims it too, and
      // abandons only the BOX (review list 7.12). Falling through resolved the
      // whole selection with nothing picked, so the command ended silently —
      // a SUBTRACT drive found it. Said, as a short polygon or fence is, and
      // back to the selection prompt.
      if (p.kind === "selection" && this.pendingBox) {
        const { crossing } = this.pendingBox;
        this.pendingBox = null;
        this.cb.onEcho(
          t(crossing ? "select.refuse.crossingNeedsTwoCorners" : "select.refuse.windowNeedsTwoCorners"),
          "error",
        );
        this.cb.onPromptChange();
        return;
      }
      // §6.11's hot-grip cycle: an empty Enter is a KEYWORD at a prompt that
      // asks for one (`emptyKeyword`), before any default or cancel is considered.
      if (
        (p.kind === "point" || p.kind === "distance" || p.kind === "angle" || p.kind === "value") &&
        p.req.emptyKeyword
      ) {
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "keyword", keyword: p.req.emptyKeyword });
        this.cb.onPromptChange();
        return;
      }
      // Enter on an empty prompt completes the current step.
      // A request offering a default takes it. Cancelling here instead would make
      // every `<default>` in a prompt a lie: Enter is how a drafter accepts one.
      if (p.kind === "string" && p.req.defaultValue !== undefined) {
        this.pending = null;
        p.resolve({ kind: "string", value: p.req.defaultValue });
        this.cb.onPromptChange();
        return;
      }
      if (p.kind === "value" && p.req.defaultValue !== undefined) {
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "value", value: p.req.defaultValue });
        this.cb.onPromptChange();
        return;
      }
      if (p.kind === "distance" && p.req.defaultValue !== undefined) {
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "distance", value: p.req.defaultValue });
        this.cb.onPromptChange();
        return;
      }
      if (p.kind === "angle" && p.req.defaultValue !== undefined) {
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "angle", radians: p.req.defaultValue });
        this.cb.onPromptChange();
        return;
      }
      if (p.kind === "selection") {
        this.pending = null;
        // Remembered for §3.4's Previous, which a LATER command asks for. Every
        // route out of a selection request records it, so P means the same thing
        // whether the set was clicked, typed or inherited.
        this.lastResolvedSelection = [...this.pickedIds];
        p.resolve({
          kind: "selection",
          ids: [...this.pickedIds],
          ...(this.pickedWindows.length ? { windows: [...this.pickedWindows] } : {}),
        });
        this.pickedIds = [];
        this.pickedWindows = [];
      } else {
        this.cancel();
      }
      this.cb.onPromptChange();
      return;
    }

    const kws = "keywords" in p.req ? (p.req.keywords ?? []) : [];
    const shortcuts = "keywordShortcuts" in p.req ? p.req.keywordShortcuts : undefined;
    const kw = matchKeyword(text, kws, shortcuts);
    if (kw) {
      this.pending = null;
      this.ghost.clear();
      // EXHAUSTIVE by construction. An earlier version resolved only `point` and
      // `value` here while still clearing `pending`, so a keyword on a distance,
      // angle or string request left the promise dangling forever: the command
      // hung and the session looked idle. The `never` arm makes a new request
      // kind a COMPILE error rather than another silent hang.
      switch (p.kind) {
        case "point":
          p.resolve({ kind: "keyword", keyword: kw });
          break;
        case "value":
          p.resolve({ kind: "keyword", keyword: kw });
          break;
        case "distance":
          p.resolve({ kind: "keyword", keyword: kw });
          break;
        case "angle":
          p.resolve({ kind: "keyword", keyword: kw });
          break;
        case "string":
          p.resolve({ kind: "keyword", keyword: kw });
          break;
        case "selection":
          // Selection requests carry no keywords, so this is unreachable; resolve
          // as cancelled rather than leaving the command stuck if that changes.
          // (An `editText` request never reaches here at all — the command line
          // is not its input surface, and it returns above.)
          p.resolve({ kind: "cancelled" });
          break;
        default: {
          const never: never = p;
          void never;
        }
      }
      this.cb.onPromptChange();
      return;
    }

    // Typed selection options (spec.md §3.4). Handled HERE, in the session,
    // rather than in each command: a selection request is satisfied by the input
    // layer, not by the command asking for one, so every selection-first command
    // — MOVE, ERASE, TRIM, HATCH, EXTRUDE — gets this at once and none of them
    // has to know it exists.
    if (p.kind === "selection") {
      if (this.pendingBox) {
        this.collectBoxCorner(text);
        return;
      }
      if (this.pendingLasso) {
        this.collectLassoPoint(text);
        return;
      }
      if (this.pendingGroup) {
        this.pendingGroup = false;
        const found = this.groupSelection(text.trim());
        const added = this.addPicked(found);
        this.drawing.setSelection(this.pickedIds);
        this.cb.onEcho(tPlural("select.echo.found", added), "info");
        this.cb.onPromptChange();
        return;
      }
      const ids = this.typedSelection(text);
      if (ids === "awaiting") {
        this.cb.onPromptChange();
        return;
      }
      if (!ids) {
        this.cb.onEcho(t("select.refuse.notAnOption", { text }), "error");
        return;
      }
      // ADDS and re-prompts rather than resolving, so it composes with picking:
      // ALL, then Shift-click the two things you did not mean.
      const added = this.addPicked(ids);
      // HIGHLIGHTED, as a clicked or boxed selection is. Typed options were the
      // one route into a selection that never showed: `ALL` reported a count and
      // left the drawing looking untouched, while `W` and `C` — three lines
      // away — highlighted what they caught. A drafter cannot tell a selection
      // they cannot see from one that failed.
      this.drawing.setSelection(this.pickedIds);
      this.cb.onEcho(tPlural("select.echo.found", added), "info");
      this.cb.onPromptChange();
      return;
    }

    const parsed = parseInput(text);

    if (p.kind === "distance") {
      // A bare number IS the answer here — no direction needed, which is the
      // whole reason this request type exists.
      if (parsed.kind === "distance") {
        const err = p.req.validate?.(parsed.value);
        if (err) {
          this.cb.onEcho(err, "error");
          return;
        }
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "distance", value: parsed.value });
        this.cb.onPromptChange();
      } else if (parsed.kind === "absolute") {
        // An explicit coordinate is also fair game: measure to it — by the same
        // rule a pick is measured by, so a typed `x,y,z` at a HEIGHT prompt is
        // that Z, exactly as an object snap to that point would be.
        const value = measured(
          p.req,
          parsed.z === undefined ? { point: parsed.point } : { point: parsed.point, z: parsed.z },
          this.worldOf,
        );
        const err = p.req.validate?.(value);
        if (err) {
          this.cb.onEcho(err, "error");
          return;
        }
        this.pending = null;
        this.ghost.clear();
        p.resolve({ kind: "distance", value });
        this.cb.onPromptChange();
      } else {
        this.cb.onEcho(t("session.validate.needDistance"), "error");
      }
      return;
    }

    if (p.kind === "string") {
      // Raw text, NOT parsed as a coordinate — a layer called "10,20" is a
      // perfectly legal name.
      const err = p.req.validate?.(text);
      if (err) {
        this.cb.onEcho(err, "error");
        return;
      }
      this.pending = null;
      p.resolve({ kind: "string", value: text });
      this.cb.onPromptChange();
      return;
    }

    if (p.kind === "angle") {
      // The full angle syntax of §8.1: a bare number is degrees, and `45d30\'15"`,
      // `1.57r` and `50g` are accepted as typed. A bare number stays DEGREES
      // whatever the display format is set to (see parseAngle).
      const typed = parseAngle(text);
      if (typed !== null) {
        this.pending = null;
        this.ghost.clear();
        // ⚠⚠ What a typed number means depends on what the request MEASURES
        // (`AngleRequest.measures`). A direction is a bearing in the UCS
        // (§16.3), so the frame's angle is added. A turn is exactly what was
        // typed. This used to add the frame's angle to EVERY typed angle —
        // "`ROTATE 90` turns a quarter turn of the FRAME" — so ROTATE 90 on a
        // plan UCS turned 30° turned 120°; it was ruled (2026-10-06) that it
        // turns 90, as the conventional one does. And a turn off a stated reference —
        // ELLIPSE's arc angles — had the reference ADDED to a typed number
        // while a pick had it subtracted, so the two disagreed whenever the
        // ellipse's major axis was not at 0°.
        p.resolve({ kind: "angle", radians: fromTyped(p.req, this.drawing.ucs.current, typed) });
        this.cb.onPromptChange();
      } else if (parsed.kind === "anglelock") {
        // `<a` at an angle prompt names a DIRECTION, a in the UCS (§2.2's angle
        // override, read as every `<` is) — so it answers exactly as a pick
        // along that direction would. For a direction, and for a turn measured
        // from the UCS X axis, that is the same as typing `a`; for a turn off a
        // stated reference it is not, and that difference is what `<` is for.
        this.pending = null;
        this.ghost.clear();
        const u = this.drawing.ucs.current;
        p.resolve({ kind: "angle", radians: fromDirection(p.req, u, angleFromUcs(u, parsed.angleRad)) });
        this.cb.onPromptChange();
      } else if (parsed.kind === "absolute") {
        // A coordinate answers an angle prompt as the direction to that point —
        // and it is a UCS coordinate like every other typed point.
        this.pending = null;
        this.ghost.clear();
        p.resolve({
          kind: "angle",
          radians: bearing(p.req, this.drawing.ucs.current, fromUcs(this.drawing.ucs.current, parsed.point)),
        });
        this.cb.onPromptChange();
      } else {
        this.cb.onEcho(t("session.validate.needAngle"), "error");
      }
      return;
    }

    if (p.kind === "value") {
      /**
       * A RELATIVE factor, where the prompt takes one (`acceptsTimes`) — ZOOM's
       * `2x`. Read before the plain number because `parseInput` refuses the
       * suffix, and handed over unvalidated: `validate` speaks for the plain
       * value, and the command says what a non-positive factor means.
       */
      /**
       * A factor RELATIVE TO PAPER (`acceptsTimesPaper`) — ZOOM's `2xp`. Its
       * own parser, which `parseTimes` refuses, so the order of these two
       * cannot make one read as the other.
       */
      if (p.req.acceptsTimesPaper) {
        const factor = parseTimesPaper(text);
        if (factor !== null) {
          this.pending = null;
          this.ghost.clear();
          p.resolve({ kind: "timesPaper", factor });
          this.cb.onPromptChange();
          return;
        }
      }
      if (p.req.acceptsTimes) {
        const factor = parseTimes(text);
        if (factor !== null) {
          this.pending = null;
          this.ghost.clear();
          p.resolve({ kind: "times", factor });
          this.cb.onPromptChange();
          return;
        }
      }
      if (parsed.kind === "distance") {
        const err = p.req.validate?.(parsed.value);
        if (err) {
          this.cb.onEcho(err, "error");
          return; // re-prompt: leave the request pending
        }
        this.pending = null;
        p.resolve({ kind: "value", value: parsed.value });
        this.cb.onPromptChange();
        return;
      }
      /**
       * A COORDINATE, where the prompt takes one (`acceptsPoint`) — ZOOM's
       * typed first corner. In the UCS like every typed point (§16.3), and with
       * no base, so `@` measures from the origin as it does at any first point.
       */
      if (p.req.acceptsPoint) {
        const u = this.drawing.ucs.current;
        const resolved = resolvePoint(parsed, null, null, this.drawing.currentElevation);
        if (resolved) {
          this.pending = null;
          this.ghost.clear();
          p.resolve({ kind: "point", point: fromUcs(u, resolved.point) });
          this.cb.onPromptChange();
          return;
        }
      }
      this.cb.onEcho(t("session.validate.needValue"), "error");
      return;
    }

    if (p.kind === "point") {
      // §16.2's POINT FILTERS, before the coordinate parser sees the text — and
      // the ORDER matters: `parseFilter` is strict precisely so `.5,3` reaches
      // the parser as the coordinate it has always been.
      const axes = parseFilter(text);
      if (axes) {
        const started = this.pointFilter
          ? narrowFilter(this.pointFilter, axes)
          : startFilter(axes);
        if (typeof started === "string") {
          this.cb.onEcho(started, "error");
          return;
        }
        this.pointFilter = started;
        // ⚠ The key already existed and this file already resolves it, 958
        // lines above — this was a second inline copy of the same sentence.
        this.cb.onEcho(t("prompt.filter.take", { taking: label(axes) }), "prompt");
        this.cb.onPromptChange();
        return;
      }

      // ⚠ **A Z-ONLY filter prompt takes a BARE NUMBER** (spec.md §16.2), and
      // this branch exists because driving found the section claiming a
      // behaviour the code did not have. At an ordinary point prompt a bare
      // number is DIRECT DISTANCE ENTRY — it needs a locked vector, and at
      // `(need Z)` there is none, so `5` answered "Invalid point."
      //
      // An elevation is the one ordinate a drafter routinely knows as a number
      // rather than as a place, so the number is the answer here. Confined to a
      // step taking Z ALONE: at `(need YZ)` a bare number is still ambiguous
      // between an ordinate and a distance, and guessing there would break
      // direct-distance entry for the case where it still means something.
      if (
        this.pointFilter &&
        this.pointFilter.taking.length === 1 &&
        this.pointFilter.taking[0] === "z"
      ) {
        const asZ = parseInput(text);
        if (asZ.kind === "distance") {
          this.stepFilter(p, { x: 0, y: 0, z: asZ.value });
          return;
        }
      }

      /**
       * §1.1's ANGLE OVERRIDE — `<45`.
       *
       * ⚠ It does NOT resolve the prompt. The pending request stays exactly as
       * it was and the next input is measured along the locked bearing, which
       * is the whole difference between this and `@10<45`.
       *
       * ⚠⚠ Typed angles are UCS angles, like every other typed angle in this
       * file (§16.3). Storing a world angle here would make `<0` mean East on a
       * site grid rotated 30°, where the drafter means the frame's X.
       */
      if (parsed.kind === "anglelock") {
        this.angleLock = parsed.angleRad;
        this.cb.onEcho(t("session.echo.angleLocked", { angle: fmtAng(parsed.angleRad) }), "prompt");
        this.cb.onPromptChange();
        return;
      }

      // TYPED COORDINATES ARE IN THE UCS (spec.md §16.3). The whole conversion
      // is here, at the one place a string becomes a point: everything the
      // command sees, and everything stored, stays in the world.
      //
      // The BASE and the cursor go in too, so `@5,5` steps along the frame's
      // axes and a direct distance runs along the frame's idea of the current
      // direction. Converting only the absolute form would make the relative
      // ones silently mean something else.
      const u = this.drawing.ucs.current;
      const base = p.req.basePoint ? toUcs(u, p.req.basePoint) : null;
      // The CURSOR is a plan point and the base is already on the construction
      // plane, so only the first needs dropping onto it (§16.1). An edge-on
      // plane has no answer for the cursor; a typed absolute coordinate does not
      // need one, which is exactly what §16.3 promises keeps working.
      let cursor = this.cursorOnPlane ? toUcs(u, this.cursorOnPlane) : null;
      /**
       * ⚠⚠ **With an override armed, a typed distance runs along IT, not along
       * the cursor.** `resolvePoint`'s direct-distance case projects from the
       * base toward whatever direction it is given, so the lock is expressed as
       * a synthetic direction one unit along the bearing.
       *
       * ⚠ It also makes the override work with no cursor at all — a keyboard-only
       * `LINE`, `<45`, `10` is a complete instruction, and requiring the mouse to
       * have moved first would be a hidden dependency on pointing at something.
       */
      if (this.angleLock !== null && base) {
        cursor = {
          x: base.x + Math.cos(this.angleLock),
          y: base.y + Math.sin(this.angleLock),
        };
      }
      // The relative forms measure their rise from the construction plane, which
      // is §16.2's rule for an omitted Z read the other way round: the plane is
      // where the drafter is working, so it is what "up from here" means.
      const resolved = resolvePoint(parsed, base, cursor, this.drawing.currentElevation);
      if (!resolved) {
        this.cb.onEcho(t("session.refuse.invalidPoint"), "error");
        return; // leave pending so the user can retype
      }
      // A filter mid-composition takes this answer's ORDINATES rather than the
      // whole point. `resolved` is already in the UCS, which is the frame a
      // filter's axes are named in (§16.3), so it goes in unconverted.
      if (this.pointFilter) {
        this.stepFilter(p, { x: resolved.point.x, y: resolved.point.y, z: resolved.z });
        return;
      }
      this.pending = null;
      this.ghost.clear();
      // ⚠ One point, one override (§1.1). LINE's next segment starts unlocked,
      // which is what "for the next point" means — a lock that persisted would
      // be a mode, and the drafter never asked for one.
      this.angleLock = null;
      p.resolve({ kind: "point", point: fromUcs(u, resolved.point), z: resolved.z });
      this.cb.onPromptChange();
    }
  }

  /**
   * One ordinate-bearing answer fed into an active point filter (spec.md §16.2).
   *
   * Both routes end here — a typed coordinate and a pick — which is what keeps
   * "`.x`, then snap to an endpoint" working: the snap resolves to a world
   * point, this converts it into the frame the filter's axes are named in, and
   * the composed answer converts back on the way out.
   */
  private stepFilter(p: NonNullable<Pending>, at: { x: number; y: number; z?: number }): void {
    if (p.kind !== "point" || !this.pointFilter) return;
    const step = feedFilter(this.pointFilter, at);
    if (step.kind === "need") {
      this.pointFilter = step.state;
      this.cb.onEcho(step.prompt, "prompt");
      this.cb.onPromptChange();
      return;
    }
    this.pointFilter = null;
    this.pending = null;
    this.ghost.clear();
    const u = this.drawing.ucs.current;
    p.resolve({
      kind: "point",
      point: fromUcs(u, { x: step.point.x, y: step.point.y }),
      ...(step.point.z === undefined ? {} : { z: step.point.z }),
    });
    this.cb.onPromptChange();
  }

  // --- the context handed to commands ------------------------------------

  /**
   * Why the command running now declined, if it did. Cleared per run.
   *
   * ⚠ On the SESSION rather than passed back, because `ctx.refuse` is called
   * from inside the command and the return path is `run`'s.
   */
  private refusedWhy: string | null = null;

  private makeContext(owner: CommandDef | null = null): CommandContext {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      drawing: this.drawing,
      ghost: this.ghost,
      // ⚠ THIS drawing's stack, resolved once where the context is built — so no
      // command has to know which document it is in.
      history: historyFor(this.drawing),

      get idle() {
        return self.idle;
      },

      refreshPreview: () => this.refreshPreview(),

      whenIdle: (fn) => {
        // ⚠ Deferred even when already idle, so a caller inside a socket handler
        // cannot re-enter the session on the same tick it was called from.
        if (this.idle) queueMicrotask(fn);
        else this.idleWaiters.add(fn);
      },

      getPoint: (req) =>
        new Promise<PointResult>((resolve) => {
          this.setPending({ kind: "point", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
          // Seed the preview so the rubber band appears before the first move.
          if (this.cursorOnPlane && req.onPreview) {
            this.ghost.clear();
            req.onPreview(this.cursorOnPlane, this.ghost);
            this.cb.onRepaint();
          }
        }),

      // ⚠ Cast because the context declares TWO signatures (a point answer is
      // typed only for `acceptsPoint: true`), and one implementation that can
      // return either is assignable to neither alone. The runtime is honest:
      // only an `acceptsPoint` request is ever resolved with a point.
      getValue: ((req: ValueRequest) =>
        new Promise<ValueOrPointResult | TimesResult | TimesPaperResult>((resolve) => {
          this.setPending({ kind: "value", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
        })) as CommandContext["getValue"],

      getDistance: (req) =>
        new Promise<DistanceResult>((resolve) => {
          this.setPending({ kind: "distance", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
          if (this.cursorOnPlane && req.onPreview) {
            this.ghost.clear();
            const at: PlanePick =
              this.cursorZ === undefined
                ? { point: this.cursorOnPlane }
                : { point: this.cursorOnPlane, z: this.cursorZ };
            req.onPreview(measured(req, at, this.worldOf), this.cursorOnPlane, this.ghost, at.z);
            this.cb.onRepaint();
          }
        }),

      getAngle: (req) =>
        new Promise<AngleResult>((resolve) => {
          this.setPending({ kind: "angle", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
          if (this.cursorOnPlane && req.onPreview) {
            this.ghost.clear();
            req.onPreview(bearing(req, this.drawing.ucs.current, this.cursorOnPlane), this.cursorOnPlane, this.ghost);
            this.cb.onRepaint();
          }
        }),

      getString: (req) =>
        new Promise<StringResult>((resolve) => {
          this.setPending({ kind: "string", req, resolve }, owner);
          // The prompt is echoed EXACTLY as the command wrote it. An automatic
          // ` <default>` suffix here was inconsistent with every other request
          // kind, and any command that wrote its own — as it must, to format a
          // length in the drawing's units — showed the default twice.
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
        }),

      getSelection: (req) =>
        new Promise<SelectionResult>((resolve) => {
          // Noun-verb: an existing selection satisfies the request immediately
          // without prompting (spec.md §4.1).
          if (req.useExisting !== false && this.drawing.selected.size > 0) {
            this.lastResolvedSelection = [...this.drawing.selected];
            // ⚠ The WINDOWS go with it, when the selection was swept by one
            // (§6.6): a drafter who dragged a crossing window and then typed `S`
            // has said exactly what to stretch, and STRETCH used to ignore it
            // and ask again with the old selection still lit.
            const windows = this.drawing.selectionWindows;
            resolve({
              kind: "selection",
              ids: [...this.drawing.selected],
              ...(windows.length ? { windows: [...windows] } : {}),
            });
            return;
          }
          this.pickedIds = [];
          this.pickedWindows = [];
          this.setPending({ kind: "selection", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
        }),

      editText: (req: EditTextRequest) =>
        new Promise<EditTextResult>((resolve) => {
          this.setPending({ kind: "editText", req, resolve }, owner);
          this.cb.onEcho(askedLine(req), "prompt");
          this.cb.onPromptChange();
          this.cb.onRepaint();
        }),

      versions: this.versions,

      nextId: () => this.drawing.nextId(),

      commit: (entities: readonly Entity[], label?: string, as?: CommitAs) => {
        if (!entities.length) return;
        // ⚠ The viewport's sheet BEFORE the stamp: a copy arrives moved, and
        // the stamp itself places a new one on the sheet (`keepViewportsOnSheet`).
        const stamped = stampForCommit(this.drawing, keepViewportsOnSheet(entities), as);
        this.touched.created.push(...stamped.map((e) => e.id));
        this.record([], stamped, label ?? "Add");
        historyFor(this.drawing).execute(new AddEntitiesCommand(this.drawing, stamped, label));
      },

      modify: (before, moved, label) => {
        if (!before.length) return true;
        // A viewport moved keeps to its sheet (`keepViewportsOnSheet`).
        const after = keepViewportsOnSheet(moved);
        // §17.4's BACKSTOP. `commands/generatedGuard.ts` explains why there are two
        // layers; this is the one that makes the rule an invariant about the drawing
        // rather than a courtesy from every well-behaved command in the registry.
        // Inert for every drawing that contains no generated geometry, which today
        // is all of them.
        if (this.refuseGenerated(before, "editing")) return false;
        this.touched.modified.push(...before.map((e) => e.id));
        this.record(before, after, label ?? "Modify");
        historyFor(this.drawing).execute(new ModifyEntitiesCommand(this.drawing, before, after, label));
        return true;
      },

      erase: (ids: readonly EntityId[]) => {
        if (!ids.length) return true;
        const entities = ids
          .map((id) => this.drawing.get(id))
          .filter((e): e is Entity => e !== undefined);
        if (this.refuseGenerated(entities, "erasing")) return false;
        this.touched.erased.push(...ids);
        this.record(entities, [], "Erase");
        historyFor(this.drawing).execute(new DeleteEntitiesCommand(this.drawing, ids));
        return true;
      },

      echo: (text, kind = "info") => this.cb.onEcho(text, kind),
      /**
       * ⚠ Echoes AND records. The sentence still reaches the drafter exactly as
       * it did; what is added is that `run` can now say the command declined.
       */
      refuse: (why) => {
        this.refusedWhy = why;
        this.cb.onEcho(why, "error");
      },
    };
  }

  /**
   * Resolve a typed selection option to ids, or null if it is not one
   * (spec.md §3.4).
   *
   * ALL means every entity that a CLICK could have reached: selectable and
   * visible, both. A locked layer is excluded by the first and a frozen one by
   * the second, and a solid's consumed profile by either — so "all" cannot
   * quietly hand a command something the drafter cannot see and would not have
   * picked.
   */
  /**
   * §17.4's backstop: refuse a mutation that would author GENERATED geometry.
   *
   * Returns true when it refused, so the caller reads `if (this.refuseGenerated(...)) return;`.
   *
   * ⚠ **This is the second of two layers, and it is the one that makes §17.4 an
   * INVARIANT rather than a convention.** `commands/generatedGuard.ts` is the first —
   * a command calls it and gets to refuse before prompting for anything. This one
   * catches the call site that forgot, and across a registry this size "every modify
   * command remembers" is not a property anything checks.
   * ⚠⚠ **This said 193 commands, in THREE places across two files, while the
   * registry held 241** — a number `instructionsNameRealCommands.test.ts` pins and
   * would have failed on. One fact in three prose copies and a gate that knew
   * better: the shape this repo keeps paying for. The count only made the argument
   * stronger, so all three now name the gate instead of a number.
   *
   * ⚠ **Inert for every drawing that holds no generated geometry.** The rule was
   * written before anything could produce any, so that whatever generates
   * geometry — a node, or a product forking this engine — could not arrive
   * without it.
   *
   * ⚠⚠ **This said "nothing in Draft sets `generatedBy` yet, because §17's node
   * graph is not built" until 2026-09-02**, and §17 shipped on 2026-09-01. A
   * sentence describing an ABSENCE goes stale the day the thing arrives, and
   * nothing points at it when that happens — the guard it explains kept working
   * perfectly, which is exactly why nobody re-read it. Since 2026-09-02 the
   * value names the node that DREW an entity rather than the one that computed
   * it (§17.3's sink), which changes nothing here: this asks only whether the
   * field is present.
   */
  private refuseGenerated(entities: readonly Entity[], verb: GeneratedVerb): boolean {
    const { generated } = partitionGenerated(entities);
    if (!generated.length) return false;
    this.cb.onEcho(refusalMessage(generated, entities.length, verb), "error");
    return true;
  }

  /** What §3.4's Previous selects — see `run`. */
  private previousSelection: EntityId[] = [];
  /** The set the most recent selection request resolved to. */
  private lastResolvedSelection: EntityId[] = [];

  private typedSelection(text: string): EntityId[] | "awaiting" | null {
    const s = text.trim();
    // Both are filtered through `selectable`, as ALL is: a consumed profile, a
    // locked layer or an object since erased must not arrive by a side door that
    // a click could not.
    const reachable = (ids: readonly EntityId[]) =>
      ids
        .map((id) => this.drawing.get(id))
        .filter(
          (e) =>
            e !== undefined &&
            this.drawing.selectable(e) &&
            this.drawing.visible(e) &&
            // §3.3's criteria. A side door into a selection has to obey the same
            // filter a click does, or ALL becomes the way around it.
            this.drawing.admits(e),
        )
        .map((e) => e!.id);

    if (/^(l|last)$/i.test(s)) return reachable(this.drawing.lastCreated);
    if (/^(p|previous)$/i.test(s)) return reachable(this.previousSelection);
    if (/^all$/i.test(s)) {
      return [...this.drawing.all()]
        .filter(
          (e) =>
            this.drawing.selectable(e) && this.drawing.visible(e) && this.drawing.admits(e),
        )
        .map((e) => e.id);
    }

    // GROUP (spec.md §3.4, §7.7) — the option groups are NAMED for, and the one
    // typed option that reads something the drafter typed rather than something
    // they drew. `G` alone asks for the name; `G Stair` gives it on one line,
    // which is what makes a group scriptable.
    const group = /^(g|group)\b(.*)$/i.exec(s);
    if (group) {
      const name = group[2].trim();
      if (!name) {
        this.pendingGroup = true;
        this.cb.onEcho(t("select.prompt.groupName"), "prompt");
        return "awaiting";
      }
      return this.groupSelection(name);
    }

    // WPOLYGON, CPOLYGON and FENCE (spec.md §3.4) — the shapes a rectangle
    // cannot express. Matched BEFORE the box below, because `w` alone must stay
    // Window and `wp` must not be read as a Window with a stray `p`.
    const lasso = /^(wp|wpolygon|cp|cpolygon|f|fence)$/i.exec(s);
    if (lasso) {
      const mode: LassoMode = /^f/i.test(lasso[1])
        ? "fence"
        : /^c/i.test(lasso[1])
          ? "crossing"
          : "window";
      this.pendingLasso = { mode, points: [] };
      // ⚠ `mode` is a stored TOKEN, and it was being interpolated into the
      // sentence. Three whole sentences instead — no language can translate a
      // token, and French would need the gender of "crossing" to agree.
      this.cb.onEcho(
        t(
          mode === "fence"
            ? "select.prompt.fenceFirst"
            : mode === "crossing"
              ? "select.prompt.polygonFirstCrossing"
              : "select.prompt.polygonFirstWindow",
        ),
        "prompt",
      );
      return "awaiting";
    }

    // WINDOW and CROSSING (spec.md §3.4). The difference is the whole reason
    // both exist: a window takes what is wholly inside it, a crossing takes
    // anything it touches. Getting that backwards is how a drafter erases the
    // wall they were dimensioning.
    const box = /^(w|window|c|crossing)\b(.*)$/i.exec(s);
    if (!box) return null;
    const crossing = /^c/i.test(box[1]);

    // Both corners may be given on the SAME LINE, which is what makes a
    // selection scriptable: `W 0,0 40,30` is one instruction. Given alone, the
    // session asks for them, which is what a drafter typing `W` expects.
    const rest = box[2].trim();
    if (!rest) {
      this.pendingBox = { crossing };
      this.cb.onEcho(
        t(crossing ? "select.prompt.firstCornerCrossing" : "select.prompt.firstCornerWindow"),
        "prompt",
      );
      return "awaiting";
    }
    const corners = rest.split(/\s+/);
    if (corners.length !== 2) return null;
    const a = this.pointFrom(corners[0]);
    const b = this.pointFrom(corners[1]);
    if (!a || !b) return null;
    return this.inBox(a, b, crossing);
  }

  /**
   * §3.4's `Group` — every member of a named group (spec.md §7.7).
   *
   * **An unknown name is answered with the names that EXIST**, rather than with
   * "0 found". This is the only typed option whose argument the drafter has to
   * remember rather than draw, so a typo is the likely reason for an empty
   * answer and the drawing already knows what they meant to type.
   *
   * Members are filtered by §3.3's ABSOLUTE rules — a locked layer, a consumed
   * profile — and deliberately NOT by the filter's criteria, unlike `ALL` and
   * `Last`: §7.7 puts the criteria on what a pick LANDS on, and naming a group
   * is naming one object rather than sweeping over what happens to be there.
   */
  private groupSelection(name: string): EntityId[] {
    if (!name) {
      this.cb.onEcho(t("select.refuse.groupNameNeeded"), "error");
      return [];
    }
    const group = this.drawing.groupMembers(name);
    const members = group.filter((e) => this.drawing.selectable(e) && this.drawing.visible(e));
    if (members.length) return members.map((e) => e.id);

    // A group that EXISTS and is entirely unreachable is a different answer from
    // one that does not exist, and giving it the list of names below would send
    // the drafter looking for a spelling mistake they did not make.
    if (group.length) {
      // ⚠ `name`, not `group[0].group` — the latter is `string | undefined`, and
      // the template literal this replaced would have rendered the WORD
      // "undefined" into the drafter's message. Keying it is what surfaced that:
      // `Params` is `string | number`, so tsc refused it. They are the same value
      // whenever the branch is reachable, since that is what matched.
      this.cb.onEcho(t("select.refuse.groupUnreachable", { name }), "error");
      return [];
    }

    const existing = this.drawing.groupsInUse();
    // ⚠ Branch on the KEY, not on the call.
    this.cb.onEcho(
      t(existing.length ? "select.refuse.noGroupWithList" : "select.refuse.noGroupNone", {
        name,
        groups: existing.join(", "),
      }),
      "error",
    );
    return [];
  }

  /** One corner of a typed window, and the selection it makes once there are two. */
  private collectBoxCorner(text: string): void {
    const pending = this.pendingBox;
    if (!pending) return;
    const point = this.pointFrom(text);
    if (!point) {
      this.cb.onEcho(t("session.refuse.invalidPoint"), "error");
      return;
    }
    if (!pending.first) {
      pending.first = point;
      // ⚠ `prompt.oppositeCorner` already existed; this was a second copy.
      this.cb.onEcho(t("prompt.oppositeCorner"), "prompt");
      this.cb.onPromptChange();
      return;
    }
    const ids = this.inBox(pending.first, point, pending.crossing);
    this.pendingBox = null;
    const added = this.addPicked(ids);
    this.drawing.setSelection(this.pickedIds);
    this.cb.onEcho(tPlural("select.echo.found", added), "info");
    this.cb.onPromptChange();
  }

  /**
   * One point of a typed polygon or fence, and the selection it makes once it is
   * finished.
   *
   * Finished by an EMPTY Enter, which is the same gesture that ends a selection —
   * and it has to be, because a polygon has no natural last point the way a box
   * has a second corner. A fence needs two points and a polygon three; anything
   * less is not a shape, and saying so beats selecting nothing silently.
   */
  private collectLassoPoint(text: string): void {
    const pending = this.pendingLasso;
    if (!pending) return;

    if (!text.trim()) {
      const { mode, points } = pending;
      const need = mode === "fence" ? 2 : 3;
      this.pendingLasso = null;
      if (points.length < need) {
        this.cb.onEcho(
          t(mode === "fence" ? "select.refuse.fenceNeedsTwo" : "select.refuse.polygonNeedsThree"),
          "error",
        );
        this.cb.onPromptChange();
        return;
      }
      const ids = this.drawing.pickLasso(points, mode).map((e) => e.id);
      // ⚠ A polygon is a WINDOW as much as a box is, so it is recorded as one —
      // without this a `CP` selected the right objects and STRETCH then refused
      // them for having no crossing window. A FENCE is a line, not an area, and
      // catches no vertices, so it records nothing.
      if (mode !== "fence") this.pickedWindows.push({ crossing: mode === "crossing", polygon: [...points] });
      const added = this.addPicked(ids);
      this.drawing.setSelection(this.pickedIds);
      this.cb.onEcho(tPlural("select.echo.found", added), "info");
      this.cb.onPromptChange();
      return;
    }

    const point = this.pointFrom(text);
    if (!point) {
      this.cb.onEcho(t("session.refuse.invalidPoint"), "error");
      return;
    }
    pending.points.push(point);
    this.cb.onEcho(
      t(pending.mode === "fence" ? "select.prompt.fenceNext" : "select.prompt.polygonNext"),
      "prompt",
    );
    this.cb.onPromptChange();
  }

  /** A world point from one typed coordinate, with no base to be relative to. */
  private pointFrom(text: string): Point | null {
    return resolvePoint(parseInput(text), null, null, this.drawing.currentElevation)?.point ?? null;
  }

  /** What a box of these two corners selects. */
  private inBox(a: Point, b: Point, crossing: boolean): EntityId[] {
    const box = {
      minX: Math.min(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxX: Math.max(a.x, b.x),
      maxY: Math.max(a.y, b.y),
    };
    // Recorded, not just resolved. STRETCH is the one command that needs the BOX
    // and not merely the ids — which vertices move depends on what the window
    // captured (§6.6) — and it reads it from here, exactly as it does for a
    // dragged marquee. Without this a typed `C 8,-1 12,7` selects the right
    // objects and is then refused for having no window, which is what it did.
    this.pickedWindows.push({ box, crossing });
    const found = crossing ? this.drawing.pickCrossing(box) : this.drawing.pickWindow(box);
    return found.map((e) => e.id);
  }

  /** Paint the current preview. Called by the view's interaction layer. */
  paintGhost(ctx: CanvasRenderingContext2D, cam: CameraState, colors: Parameters<GhostBuffer["paint"]>[2]): void {
    // The ghost holds CONSTRUCTION-PLANE coordinates, because that is what a
    // command works in (§16.1). The projection is supplied here rather than in
    // the pane for the same reason the conversion on the way IN lives here: the
    // session is the boundary, and the pane goes on knowing only plan.
    const u = this.drawing.ucs.current;
    this.ghost.paint(
      ctx,
      cam,
      colors,
      planProjection(ucsPlane(u), constructionElevation(u, this.drawing.currentElevation)),
    );
  }
}
