import type { Delta } from "../engine/version/versionLog";
import type { VersionLog } from "../engine/version/versionLog";
import { mergeChains, mergeTableChains, type Merge, type TableMerge } from "../engine/version/merge";
import {
  asDraftServerMsg,
  branchFromWire,
  DRAFT_TAG_PATTERN,
  DRAFT_TRUNK,
  type DraftClientMsg,
  type DraftLogEntry,
} from "./draftWire";

/**
 * §18.5's TRANSPORT, client side (`plan.md` 7.2c).
 *
 * ⚠⚠ **A transport, not a second document model.** §18.5's decision is that live
 * editing is a transport over the one model — two models first disagree at save
 * time, and by then nobody can say which was right. So nothing here holds state a
 * `VersionLog` does not: it decides what to send, notices what came back, and hands
 * a MERGE to a caller that owns a drawing.
 *
 * ⚠⚠ **THE MERGE RUNS HERE, ON THE CLIENT** (§18.5). The server appends and orders;
 * a push cannot conflict, and divergence is discovered when work comes BACK. That is
 * not an optimisation — a drafter resolves a conflict by looking at two versions of a
 * wall and pointing at one, which happens in a drawing, in front of somebody, and
 * must work with no connection.
 *
 * ⚠⚠ **OFFLINE IS THE ORDINARY PATH, NOT A RECOVERY MODE.** There is no queue class
 * here and no replay branch: `VersionLog.unshared` already answers "what has this
 * drawing not told anyone", so a drafter who was on a train for two hours and one who
 * blinked take the same line of code. A second code path for reconnection is exactly
 * how the offline case gets lost — it is the case that proves the design, so it is
 * the case with no special handling at all.
 *
 * ⚠ **`send` is injected and no socket is opened here.** The whole reconciliation is
 * then testable with a fake, which is what let the offline case be tested first
 * rather than last.
 */

/** What came back from a peer, once this client has decided it diverged. */
export interface Incoming {
  readonly branch: string;
  /** The room it came from — what the applier marks the deltas shared WITH. */
  readonly room: string;
  /** Peers' work — never this client's own echo. */
  readonly theirs: readonly Delta[];
  /**
   * The reconciliation, if this client had unshared work of its own.
   *
   * ⚠ **`null` means "no divergence", and is NOT an empty merge.** A drafter who had
   * pushed everything has nothing to reconcile: their peers' deltas apply directly,
   * in order, exactly as if they had drawn them. Running a merge there would compute
   * a three-way answer to a question with two sides.
   */
  readonly merge: { entities: Merge; tables: TableMerge } | null;
}

export interface DraftTransportOptions {
  /**
   * Called when peers' work arrives. The caller owns the drawing and applies it.
   *
   * ⚠ **Return `false` when it was NOT applied** — a conflicted merge, which §18.4
   * says is not committed until a drafter resolves it. The transport then leaves
   * `head` where it was, so the next pull delivers the same deltas again and the
   * resolution is merged against the same two sides. Returning nothing means applied,
   * so a caller that does not care about the conflicted path needs no ceremony.
   */
  onIncoming(incoming: Incoming): boolean | void;
  /**
   * The server granted this client its identity (§18.2, §18.5).
   *
   * ⚠ **The TAG, and nothing else.** This took `(tag, range)` and every caller
   * dropped the range — a producer with no reader, kept alive by a signature. Its
   * stated justification was *"the backstop for an UNSCOPED drawing, which has no
   * tag to be unique with"*, and since `createDrawing` mints one there is no such
   * drawing; a legacy file's already-minted ids are past repairing, which a range
   * cannot change either. The server half is removed separately — see `draftWire.ts`
   * on why the reader had to stop requiring it first.
   */
  onIdentity?(tag: string): void;
  /** A request the server would not serve. `reason` is a discriminator, not prose. */
  onRefused?(reason: string, branch?: string): void;
  /** Anything worth telling the drafter, already worded. */
  onNotice?(text: string): void;
  /** Fired on live (post-catch-up) remote deltas applied from another client. */
  onRemotePush?(info: { branch: string; count: number; room: string }): void;
  /** Fired when a peer announces a new branch after initial room catch-up. */
  onRemoteBranch?(info: { branch: string; from: string; author: string }): void;
}

export class DraftTransport {
  private send: ((msg: DraftClientMsg) => void) | null = null;
  /** The last `seq` this client holds, per branch. */
  private readonly head = new Map<string, number>();
  /** This connection's id, so its own echo is recognised. Set on connect. */
  private clientId = "";
  /** Branches whose catch-up answer has not arrived. Nothing is pushed for these. */
  private readonly catchingUp = new Set<string>();
  /**
   * Branches holding a conflict the drafter has not settled (§18.4).
   *
   * ⚠⚠ **Nothing is pushed for these, and that is the difference between a promise
   * this transport made and one it kept.** The comment on `head` says an abandoned
   * resolution "simply sees the same deltas again on the next pull, and the drafter's
   * eventual resolution is merged against the same two sides". Measured: it did not.
   * The drafter's own side was published and marked shared the moment the conflict
   * was reported, so the next pull computed `merge: null`, the peer's version applied
   * straight over the unresolved edit, and **the peer had already silently taken it.**
   * `head` was the wrong thing to hold: it says what this client has SEEN, and what
   * had to be held is what it has SAID.
   *
   * ⚠ **A branch name, not a copy of the log** — the deltas stay in `unshared`, which
   * is the drawing's own durable record, so this survives nothing and needs to
   * survive nothing. On a reconnection the catch-up recomputes the conflict from the
   * same two sides, which is exactly the behaviour that was being claimed.
   */
  private readonly unresolved = new Set<string>();
  /**
   * Branches whose NAME the room holds for a different branch (§18.5's stated gap).
   *
   * ⚠⚠ **Nothing is pushed for these, and the alternative is one drafter's branch work
   * landing on somebody else's branch.** `connect` announces every local branch; the
   * server answers `branch-exists`; that refusal RELEASES the hold and flushes — which
   * is right for a re-announcement of this drawing's own branch and catastrophic when
   * the name belongs to somebody else's, because the deltas go to the room's `wip` and
   * `flush` marks them shared on send.
   *
   * ⚠ **Detected from the branch LIST, not the refusal.** The refusal carries a reason
   * and a name; `draftBranches` carries every branch's `from`, `forkSeq`, `createdAt`
   * and `author`, and arrives on join before the announcement is answered. §13 recorded
   * that the client "cannot tell its own re-announcement from somebody else having cut
   * the name first" — true of the refusal alone, and not of the client.
   */
  private readonly collided = new Set<string>();
  /**
   * Branches this connection has not yet told the room about (§18.5).
   *
   * ⚠⚠ **A BRANCH CANNOT BE ANNOUNCED UNTIL THE TRUNK ITS FORK POINT NAMES HAS
   * ARRIVED**, and announcing them all at connect is a silent loss. `connect` used to
   * send a `draftBranch` for every local branch before pushing anything, so a branch
   * cut OFFLINE named a `forkSeq` in a trunk the server was still at 0 on:
   *
   * ```
   * A -> draftBranch wip
   * A <- draftRefused wip bad-fork        <- forkSeq 2 into a trunk the server has at 0
   * A -> draftPush wip                    <- the refusal RELEASED the hold, so it pushed
   * A -> draftPush main                   <- the trunk arrives AFTER
   * A <- draftRefused wip unknown-branch  <- and the branch work is refused
   * ```
   *
   * **`flush` marks on send, so that branch's work was recorded as published and never
   * landed** — the drafter's branch is silently empty in the room. Measured live.
   *
   * ⚠ **The ordering is a genuine tension rather than an oversight.** Announcing has
   * to come before the PULL, because a pull for a branch the room has never heard of
   * comes back `unknown-branch`; and it has to come after the parent's deltas, because
   * a fork point cannot be validated against a trunk that has not arrived. **Announcing
   * each branch once its PARENT is flushed satisfies both**, which is what this set
   * and `advanceAnnouncements` are: announce is part of the flush cascade now, not a
   * connect-time batch.
   *
   * ⚠ **§13 closed this defect once and the fix was necessary but not sufficient.** It
   * gave `announceBranch` a caller, which it had never had. The announce happens now
   * and was refused for a different reason, and nothing noticed because §13's verifying
   * run cut its branch while ALREADY CONNECTED — the one case where the trunk is
   * already up. *A fix verified in the only case that avoids the remaining bug reads
   * exactly like a fix.*
   */
  private readonly unannounced = new Set<string>();
  /**
   * Branches the server has REFUSED. Nothing is pushed for these.
   *
   * ⚠⚠ **A refusal used to RELEASE the branch and flush, and that is the mechanism the
   * loss above travelled through.** The reasoning was *"releasing means the next append
   * pushes, which is the better failure: a push cannot conflict, and the alternative is
   * silence"* — and it is wrong about which alternative is which. Every refusal this
   * server sends means the request was NOT served: `unknown-branch` and `bad-fork` say
   * the branch is not there, and `role` says this connection may not write. Pushing
   * into any of them marks the work shared ON SEND, so the drafter's deltas leave the
   * `unshared` list and never arrive anywhere. **Holding is not silence** — the deltas
   * stay in the log, which is the drawing's durable record, the drafter is told once
   * through `onRefused`, and the next connection retries from scratch.
   *
   * ⚠ **`branch-exists` is NOT in here**, and it is the one refusal that means the
   * request succeeded in the only sense the client cares about: the room holds a branch
   * of that name. Whether it is *this* branch is `draftBranches`' question, not this
   * one's — see `collided`.
   *
   * ⚠ **What this does NOT recover: the batch that was in flight.** `flush` marks on
   * send, so the push that EARNED the refusal is already marked shared by the time the
   * answer arrives. That is inherent to marking on send and is unchanged here; this
   * stops the second batch and every one after it. Measured and stated rather than
   * implied — a `role` refusal still loses one batch.
   */
  private readonly refused = new Set<string>();
  private readonly off: () => void;
  private readonly offBranch: () => void;

  /**
   * @param room The room this drawing is shared into. **Part of the shared mark's
   * key**: a drawing in one room has told a second room nothing, and a transport
   * that ignored the room would think otherwise and push nothing to the second.
   */
  constructor(
    private readonly versions: VersionLog,
    private readonly opts: DraftTransportOptions,
    private readonly room = "",
  ) {
    /**
     * ⚠ **Subscribed at construction and NOT only while connected.** A drafter who
     * opens a drawing offline still records work, and a transport that started
     * listening on connect would miss everything drawn before it — which is the
     * whole offline case, silently halved. Nothing is sent while `send` is null;
     * `flush` finds it all later through `unshared`.
     */
    this.off = versions.onAppend(() => this.flush());
    /**
     * ⚠⚠ **A branch cut here has to reach the ROOM before any delta on it does**,
     * and until this line nothing announced one. `announceBranch` existed with no
     * caller anywhere in the app, so a drafter who cut a branch while shared had
     * every push answered `unknown-branch` — and `flush` marks work shared ON SEND,
     * so those deltas were never sent again. Measured against the real server before
     * it was believed.
     *
     * ⚠ **Ordering is what makes this enough, with no acknowledgement.** A WebSocket
     * delivers in order, so a `draftBranch` sent the moment the branch is cut is
     * always ahead of the first `draftPush` naming it. A handshake here would be a
     * second piece of state to get wrong.
     */
    this.offBranch = versions.onBranch((rec) => this.announceBranch(rec.name));
  }

  /**
   * Is this branch held back from the room entirely?
   *
   * ⚠⚠ **ONE COPY, because there are TWO push sites and the second ignored all of
   * this.** `flush` consulted every hold; `receive`'s publish — the §14 fix that gets
   * a drafter's own work onto the wire before `appendShared` re-marks the chain —
   * consulted none, so a held branch was published from the catch-up frame anyway.
   * Measured live, on the first run that could reach a branch-name collision: the
   * drafter was told *"Yours stays in this drawing and is not being shared"* and both
   * halves of that sentence were false — their branch work went onto the stranger's
   * branch and was marked shared doing it. **When a rule gets a second surface, the
   * first surface is where to look for what it is missing.**
   *
   * ⚠ **`catchingUp` and `unresolved` are deliberately NOT here.** They are holds on
   * the FLUSH path only. `receive` must publish while still catching up — that is the
   * whole point of the §14 fix, and the catch-up frame is exactly when it matters — and
   * an unsettled conflict is answered there by `conflicted`, recomputed from the two
   * sides in hand rather than from a flag set by an earlier frame. These three are
   * different: they say the room has nowhere to put this branch's work at all.
   */
  private heldBack(branch: string): boolean {
    return (
      this.collided.has(branch) || this.refused.has(branch) || this.unannounced.has(branch)
    );
  }

  /** Stop watching the log. */
  dispose(): void {
    this.off();
    this.offBranch();
  }

  /**
   * A connection is up.
   *
   * ⚠⚠ **PULLS FIRST, AND HOLDS EVERY PUSH UNTIL THE ANSWER LANDS.** This was
   * written the other way round — flush, then pull — on the reasoning that a peer's
   * answer would then already account for this client's work. It does, and that is
   * the bug: `unshared` is what tells this client which of its deltas the peer had
   * NOT seen, so flushing first marks the divergent work shared, `mine` comes back
   * empty, and the merge that reconciles two people who edited the same wall never
   * runs. Their version applies straight over the offline drafter's, silently.
   *
   * Reproduced before it was believed: a drafter moves `w1` offline, a peer moves
   * `w1`, and the reconnection produced `merge: null` instead of a conflict.
   *
   * ⚠ **Every branch is pulled, not just the current one.** Divergence on a branch
   * the drafter is not standing on is still divergence, and it would be published
   * unreconciled the moment anything called `flush`.
   */
  connect(clientId: string, send: (msg: DraftClientMsg) => void): void {
    this.clientId = clientId;
    this.send = send;
    for (const b of this.versions.branches()) this.catchingUp.add(b.name);
    /**
     * ⚠⚠ **EVERY BRANCH BUT THE TRUNK STARTS UNANNOUNCED, and this replaced a batch
     * of `draftBranch` frames sent here.** The trunk is the one branch the room is
     * guaranteed to hold — every drawing has one and the server constructs it — so it
     * is the only one that can be pulled before anything has been said. The rest wait
     * for their parent, cascading out of `flush`; see `unannounced` for the wire trace
     * that made this necessary.
     *
     * ⚠ **A branch is still re-announced on every reconnection, and still idempotent
     * by way of the server's refusal.** The client cannot know what the room already
     * holds, and asking is cheaper than a second registry of what has been told; a
     * branch the room has comes back `branch-exists`, which `receive` swallows. What
     * changed is WHEN it asks, not whether.
     */
    for (const b of this.versions.branches()) {
      if (b.from === null) this.pull(b.name);
      else this.unannounced.add(b.name);
    }
    // ⚠ Nothing is ready yet — every branch is `catchingUp`, so no parent qualifies.
    // Called anyway rather than relying on that: the readiness rule lives in one
    // place, and a `connect` that assumed the answer would be a second copy of it.
    this.advanceAnnouncements();
  }

  /**
   * Announce every branch whose PARENT the room now has in full.
   *
   * ⚠⚠ **The readiness test is the parent's, not this branch's**, and it is three
   * conditions rather than one. The parent must be REGISTERED with the room (not
   * itself waiting), it must not be HELD by anything, and it must have nothing
   * outstanding in `unshared` — because `forkSeq` is a position in the parent's chain
   * and the server refuses `bad-fork` for a fork point beyond the parent's head.
   *
   * ⚠ **The whole parent chain, not merely up to `forkAt`.** Strictly only the deltas
   * before the fork point have to be up; `flush` pushes a branch's chain whole, so the
   * two are the same thing every time it is reached this way, and "the parent is
   * flushed" is one condition where "the parent is flushed as far as this fork point"
   * is a second index to keep correct. The looser rule would also announce across a
   * HELD parent, which is exactly where the drafter's unpublished work is.
   *
   * ⚠ **The loop is NOT a gate, and saying so is the honest version.** It was written
   * as "a branch can be cut from a branch, so announcing a parent makes its children
   * eligible in the same pass" — and a mutation to a single pass survives every test,
   * because nothing reaches a second iteration: each level is gated by `catchingUp`
   * until its own `draftLog` arrives, and that arrival is another `flush`. What it
   * actually buys is independence from the ORDER `unannounced` is iterated in, which
   * is `branchRecords`' insertion order — a guarantee belonging to another class. Kept
   * for that, recorded as ungated rather than left looking measured.
   */
  private advanceAnnouncements(): void {
    if (!this.send) return;
    for (let moved = true; moved; ) {
      moved = false;
      for (const name of [...this.unannounced]) {
        const rec = this.versions.branches().find((b) => b.name === name);
        if (!rec || rec.from === null) {
          // Not a branch this client can announce: the trunk needs no announcement,
          // and a name with no record is not a branch at all.
          this.unannounced.delete(name);
          continue;
        }
        /**
         * ⚠⚠ **A COLLIDED branch is never announced, and never pulled.** The room's
         * branch of this name is somebody else's; announcing gets `branch-exists` for
         * nothing, and the PULL that follows is the real damage — a stranger's branch
         * deltas arrive under this drawing's branch name and `applyIncoming` puts them
         * in the drafter's own chain. Measured live: a drafter who drew one step on
         * `wip` ended holding four, having been told their branch was not being shared.
         */
        if (this.collided.has(name)) continue;
        const parent = rec.from;
        if (this.unannounced.has(parent)) continue;
        if (this.catchingUp.has(parent) || this.unresolved.has(parent)) continue;
        if (this.collided.has(parent) || this.refused.has(parent)) continue;
        if (this.versions.unshared(parent, this.room).length) continue;

        this.unannounced.delete(name);
        moved = true;
        this.send({ t: "draftBranch", name, from: parent, forkSeq: rec.forkAt });
        /**
         * ⚠ **Pulled straight after the announcement, and only while catching up.** A
         * pull is what releases `catchingUp` and lets the branch's own work flush, and
         * it could not be sent from `connect` because the room had never heard of the
         * branch. A branch cut while ALREADY connected is not in `catchingUp` and gets
         * no pull: nobody can have work on a branch that came into being a moment ago,
         * and asking would answer an empty frame to a question with no asker.
         */
        if (this.catchingUp.has(name)) this.pull(name);
      }
    }
  }

  /**
   * The connection is gone.
   *
   * ⚠ **Nothing is discarded and nothing is remembered.** The unshared marks live in
   * the log, which is the drawing's own durable record — so a drafter who closes the
   * app on a train and reopens it still has exactly the work nobody has been told
   * about. A queue held here would not survive that, and a transport that lost work
   * across a restart would lose it in the case it exists for.
   */
  disconnect(): void {
    this.send = null;
    // ⚠ Cleared, so a reconnection re-establishes the hold rather than inheriting a
    // stale one — a branch left marked "catching up" would never push again.
    this.catchingUp.clear();
    // ⚠ Cleared with it. The conflict is not forgotten — `unshared` still holds the
    // drafter's side — and the next catch-up recomputes it from the same two sides.
    this.unresolved.clear();
    // ⚠ And this, for the same reason: the next `draftBranches` recomputes it from the
    // room's own list, which is the only thing that can say whether it is still true.
    this.collided.clear();
    // ⚠ Both cleared, and both are per-CONNECTION rather than per-drawing. What the
    // room has been told dies with the socket that told it, and a refusal is an answer
    // this connection got — a reconnection re-announces from scratch and asks again,
    // which is the only thing that can find out whether the answer has changed.
    this.unannounced.clear();
    this.refused.clear();
    /**
     * ⚠⚠ **`clientId` is deliberately NOT cleared, and clearing it was a real bug.**
     * It identifies this CLIENT, not the connection — and a socket goes on
     * delivering after a transport considers itself offline, so a push made a
     * moment before a drop comes back as an echo with nothing left to recognise it
     * by. Every entry then read as a peer's, and the drawing merged against itself:
     * the exact failure the `clientId` filter exists to prevent, reached through a
     * different door. Found by running this transport against the real server, not
     * by any test that used a fake `send`.
     */
  }

  get online(): boolean {
    return this.send !== null;
  }

  /**
   * Push everything this drawing has not told anyone about.
   *
   * ⚠ **A branch still catching up is skipped**, which is what makes `connect`'s
   * pull-first ordering hold. Without it the very next local edit would flush the
   * divergent work through `onAppend`, before the pull answer had a chance to
   * reconcile against it — the same silent loss, arriving a moment later.
   */
  flush(): void {
    if (!this.send) return;
    for (const branch of this.versions.branches().map((b) => b.name)) {
      if (this.catchingUp.has(branch)) continue;
      // ⚠ An unsettled conflict holds the branch: publishing the drafter's side of a
      // disagreement they have not resolved is what made it unresolvable.
      if (this.unresolved.has(branch)) continue;
      /**
       * ⚠ The room has nowhere to put this branch's work: its name belongs to
       * somebody else's branch, the server refused it, or it is still waiting for its
       * parent and has never been announced. Sending marks the work shared ON SEND, so
       * each of those is a drafter's deltas leaving `unshared` and arriving nowhere.
       * ⚠ Announced-but-not-acknowledged is NOT one of them — a socket delivers in
       * order, which is why no handshake is needed.
       */
      if (this.heldBack(branch)) continue;
      const deltas = this.versions.unshared(branch, this.room);
      if (!deltas.length) continue;
      this.send({ t: "draftPush", branch, deltas });
      /**
       * ⚠⚠ **Marked shared on SEND, not on acknowledgement, and that is deliberate.**
       * A push cannot conflict and cannot be rejected for its content — the only
       * refusals are `role` and `unknown-branch`, which are conditions rather than
       * races — so waiting for an echo would only add a window in which a second
       * `flush` sends the same deltas twice. If the socket dies mid-frame the server
       * saw nothing and this client believes it did; that is the one hole, and it
       * closes on the next `pull`, which is what `connect` does immediately after.
       */
      this.versions.markShared(branch, this.room);
    }
    /**
     * ⚠⚠ **The cascade's engine, and the reason announce lives here rather than in
     * `connect`.** A branch may be announced the moment its parent has nothing
     * outstanding, and this is the one place that becomes true. Called after the loop
     * so it reads the marks this flush has just advanced.
     */
    this.advanceAnnouncements();
  }

  /** Ask for everything on a branch this client has not seen. */
  pull(branch = this.versions.branch()): void {
    this.send?.({ t: "draftPull", branch, since: this.head.get(branch) ?? 0 });
  }

  /**
   * Tell the server about a branch cut locally — **when its parent is up.**
   *
   * ⚠⚠ **This used to send the frame itself, and that is the whole defect.** A branch
   * cut while CONNECTED is announced immediately by this, because every append has
   * already flushed and the parent has nothing outstanding — which is why §13's fix
   * looked complete. A branch cut OFFLINE reaches this through `connect`, where the
   * parent's deltas are still in `unshared`, and the frame it used to send named a
   * fork point in a trunk the server was at 0 on. **Queued rather than sent**, and
   * `advanceAnnouncements` decides when; for a connected drafter that decision is
   * taken in the same call and nothing about §13's case has changed.
   */
  announceBranch(name: string): void {
    const rec = this.versions.branches().find((b) => b.name === name);
    if (!rec || rec.from === null) return;
    this.unannounced.add(name);
    this.advanceAnnouncements();
  }

  /**
   * The drafter settled a conflict on `branch`, so the hold lifts (§18.4).
   *
   * ⚠ **Told rather than inferred, because the resolution does not come through this
   * transport.** `resolveIncoming` applies the settled merge by calling
   * `applyIncoming` directly — it has to, since a resolution is a drafter pointing at
   * geometry minutes after the frame arrived. Without this the branch stays held and
   * the resolution is never published: the fix for one silent loss, arranged into
   * another.
   */
  resolved(branch: string): void {
    if (this.unresolved.delete(branch)) this.flush();
  }

  /**
   * Ask for this client's author tag (§18.2).
   *
   * ⚠ **No `count`.** It sized an id lease nothing spends; the frame's own `count`
   * is optional on the server, so asking for no size is what a client that does not
   * want a range says.
   */
  requestIdentity(): void {
    this.send?.({ t: "draftIdReq" });
  }

  /** Current highest known server sequence number for `branch`. */
  headOf(branch: string): number {
    return this.head.get(branch) ?? 0;
  }

  /** Advance the known server sequence cursor for `branch` (e.g. from a checkpoint). */
  setHead(branch: string, seq: number): void {
    if (!Number.isFinite(seq) || seq < 0) return;
    this.head.set(branch, Math.max(this.head.get(branch) ?? 0, Math.floor(seq)));
  }

  /**
   * A frame arrived.
   *
   * ⚠ **Takes `unknown`.** Every editor and Manage frame reaches this socket too, and
   * so does anything a newer server has learned to say; `asDraftServerMsg` returns
   * null for all of them and this does nothing, rather than throwing inside somebody
   * else's message loop.
   */
  receive(raw: unknown): void {
    const msg = asDraftServerMsg(raw);
    if (!msg) return;

    if (msg.t === "draftRefused") {
      /**
       * ⚠ **`branch-exists` is the expected answer to a re-announcement**, not a
       * problem — `connect` announces every local branch precisely because it cannot
       * know which ones the room already has. Forwarding it would put an error in
       * front of the drafter on every reconnection of every shared drawing.
       *
       * ⚠⚠ **And it is the one refusal that RELEASES**, because it is the one that
       * means the room has a branch of this name: the announcement got what it was
       * sent for. Whether it is *this* drawing's branch or a stranger's wearing the
       * same name is decided from `draftBranches` — see `collided` — which carries
       * every branch's fork point where this frame carries only a name.
       */
      if (msg.reason === "branch-exists") {
        if (msg.branch !== undefined && this.catchingUp.delete(msg.branch)) this.flush();
        return;
      }
      /**
       * ⚠⚠ **EVERY OTHER REFUSAL HOLDS THE BRANCH, and this line used to release it.**
       * The old reasoning — *"releasing means the next append pushes, which is the
       * better failure; the alternative is silence"* — had the two alternatives the
       * wrong way round, and it is how a branch cut offline lost its work. `flush`
       * marks shared ON SEND, so pushing into a branch the server just said it does
       * not have (`unknown-branch`, `bad-fork`) or may not write (`role`) takes those
       * deltas out of `unshared` and puts them nowhere. **Holding is not silence**:
       * the work stays in the log, which is the drawing's durable record, `onRefused`
       * tells the drafter once, and the next connection re-announces and retries.
       *
       * ⚠ `catchingUp` is deliberately left ALONE rather than also set — the two say
       * different things, and a branch that is refused is not one that is waiting for
       * an answer. `refused` is what `flush` reads.
       */
      if (msg.branch !== undefined) this.refused.add(msg.branch);
      this.opts.onRefused?.(msg.reason, msg.branch);
      return;
    }

    if (msg.t === "draftIds") {
      // ⚠ CHECKED, not trusted. A tag with a `-` in it would make Draft parse half
      // of itself as the sequence — an id that looks valid and collides. A server is
      // a peer, not an authority on this client's id grammar.
      if (!DRAFT_TAG_PATTERN.test(msg.tag)) {
        this.opts.onNotice?.(`Ignored an author tag the drawing cannot use: "${msg.tag}".`);
        return;
      }
      this.opts.onIdentity?.(msg.tag);
      return;
    }

    if (msg.t === "draftBranches") {
      const suppressCatchup = this.catchingUp.has(DRAFT_TRUNK);
      for (const b of msg.branches) {
        const rec = branchFromWire(b);
        // ⚠ The trunk is not adopted — every drawing already has one, and a record
        // claiming to be a second one would be a second root.
        if (rec.from === null) continue;
        // ⚠ **The duplicate check is `adoptBranch`'s, not restated here.** It returns
        // false for a name this drawing already holds, because a branch record is
        // written once and never edited — the same rule the `.amdr` enforces with OR
        // IGNORE. A copy of that test here passed while the real one was removed,
        // which is how the rule ends up living in the caller instead of the data.
        /**
         * ⚠⚠ **A name this drawing already holds is either its OWN branch coming back
         * or somebody else's branch wearing the same name**, and until now both were
         * swallowed identically. `adoptBranch` refuses a known name — correctly, a
         * branch record is written once — and its answer was thrown away.
         */
        /**
         * ⚠⚠ **AND IT IS PULLED, which nothing did — the record arrived without the
         * work.** `connect` pulls the branches it knew about when the socket opened,
         * and a branch adopted from this frame is by definition not one of them, so a
         * peer's branch was taken on as an empty chain and never filled: `VCHECKOUT`
         * onto it showed a drafter nothing, and `VMERGE` merged nothing. Measured live
         * — the branch record arrived, `chains.get("wip")` stayed at 0, and the room
         * held its delta the whole time.
         *
         * ⚠ **`adoptBranch`'s answer is what makes this safe to send.** It is true only
         * for a name this drawing did NOT already hold, so this can never pull a
         * stranger's branch over the drafter's own — that case falls through to the
         * collision check below and is held.
         */
        if (this.versions.adoptBranch(rec)) {
          this.pull(rec.name);
          if (!suppressCatchup) {
            this.opts.onRemoteBranch?.({ branch: rec.name, from: rec.from, author: rec.author });
          }
          continue;
        }
        const own = this.versions.branches().find((b) => b.name === rec.name);
        // ⚠ The FORK POINT is the test, not the name and not the author. Two drafters
        // can cut the same name from the same point and mean the same branch; the same
        // name from different points is two branches, and merging either into a trunk
        // replays work the other never had.
        if (!own || (own.from === rec.from && own.forkAt === rec.forkAt)) continue;
        if (this.collided.has(rec.name)) continue;
        this.collided.add(rec.name);
        /**
         * ⚠⚠ **THIS SAID "rename it with VBRANCH to publish it" AND THAT COULD NOT
         * WORK — twice over.** `VBRANCH` is *New Branch*: it forks from where the
         * drafter is standing, so the new branch's own chain is EMPTY and the work
         * stays on the collided branch. **There is no branch rename anywhere in this
         * app** — a sweep for one found only name-table renames. And even the new
         * branch could never be announced, because its PARENT is the collided branch,
         * which `advanceAnnouncements` holds forever. Measured: following the advice
         * exactly published nothing and announced nothing.
         *
         * ⚠ **The remedy below was RUN before it was written here.** `VCHECKOUT` to the
         * parent and `VMERGE` the branch puts its steps on the trunk, which is not
         * held, and they publish — the branch NAME is lost and the WORK is not, which
         * is the trade worth offering. Verified through the real commands: one delta
         * pushed to the trunk, all three entities in the drawing, nothing outstanding.
         *
         * ⚠ **Never write an instruction you have not run.** The old one named a
         * capability this app has never had, and no test could see it: a notice is a
         * string, and every assertion about it passed.
         */
        const parent = own.from ?? DRAFT_TRUNK;
        this.opts.onNotice?.(
          `Branch "${rec.name}" already exists in this room, cut from a different ` +
            `point${rec.author ? ` by ${rec.author}` : ""}. Yours stays in this drawing ` +
            `and is not being shared. To publish its work, VCHECKOUT "${parent}" then ` +
            `VMERGE "${rec.name}" — the steps land on "${parent}" and go out from there.`,
        );
      }
      return;
    }

    // ── draftLog ───────────────────────────────────────────────────────────
    /**
     * ⚠⚠ **A COLLIDED branch's log is DROPPED, not applied.** These deltas are a
     * stranger's branch that happens to share a name with this drawing's; applying
     * them puts somebody else's work into the drafter's own chain, under a branch the
     * drafter has just been told is not being shared. The drafter has already had the
     * notice and the answer is `VBRANCH` — a rename — not a merge nobody asked for.
     *
     * ⚠ **A second line of defence rather than the first.** `advanceAnnouncements`
     * never pulls a collided branch, so ordinarily nothing arrives; this covers the
     * frame already in flight when `draftBranches` landed, which is a race the client
     * does not get to order.
     */
    if (this.collided.has(msg.branch)) return;
    /**
     * ⚠⚠ **This client's own entries are dropped, by `clientId`.** A push is echoed
     * back to its author — that is how a client learns the `seq` its work landed at —
     * and treating the echo as a peer's work would merge a drawing against itself.
     * The symptom would be an "everyone changed this" conflict on every edit made
     * while anybody else was connected.
     */
    const theirs = msg.entries
      .filter((e: DraftLogEntry) => e.clientId !== this.clientId)
      .map((e: DraftLogEntry) => e.delta);

    const mine = this.versions.unshared(msg.branch, this.room);

    /**
     * ⚠⚠ **PUBLISH THE DRAFTER'S OWN WORK BEFORE THEIRS IS RECORDED, and this is a
     * silent loss that was measured live.** The shared mark is a PREFIX COUNT, and
     * `appendShared` advances it to the chain's whole length — so the moment
     * `applyIncoming` records one peer delta, every unsent delta already in the
     * chain is marked shared too. Measured against the real server: two drafters who
     * each drew three lines offline, the merge succeeds with no conflict, and the
     * one who connects second ends with all six lines while `unshared` drops to 0
     * without a single one of its own having been sent. **Six lines drawn, three on
     * the server, and the drawing believes it published.**
     *
     * ⚠ **`mine` is READ FIRST and the push is second**, which keeps §9's ordering
     * intact rather than reverting it. That rule is *catch up before publishing* —
     * flushing before the PULL makes `unshared` come back empty and the merge never
     * runs. Here the answer has already arrived and `mine` is already in hand; what
     * is left is to get it onto the wire before the chain it lives in is re-marked.
     *
     * ⚠ **Not `flush()`**, which skips a branch that is still catching up — and the
     * catch-up frame is exactly when this matters most.
     *
     * ⚠ **Only when they sent something.** An empty frame records nothing, so
     * nothing can be swallowed, and pushing on every idle answer would put a frame
     * on the wire for no reason.
     *
     * ⚠ The MERGED step `applyIncoming` appends afterwards is swallowed by the same
     * mark, and that one is correct: it is this client's local reconciliation of two
     * sides the room already has, and a peer computes its own from the same two.
     */
    /**
     * ⚠⚠ **Computed HERE, before anything is published, because whether this client
     * may publish depends on the answer.** A clean merge means the drafter's work can
     * go out — it must, or `appendShared` marks it published without sending it. A
     * CONFLICTED one means it must not: an edit nobody has agreed to yet, pushed to
     * the room, is taken silently by every peer and can never be offered as a
     * conflict again.
     */
    const merge = mine.length
      ? { entities: mergeChains(mine, theirs), tables: mergeTableChains(mine, theirs) }
      : null;
    const conflicted =
      merge !== null && (merge.entities.conflicts.length > 0 || merge.tables.conflicts.length > 0);

    // ⚠ The same holds `flush` respects, from the second place that publishes. See
    // `heldBack`: this line consulted none of them and the collision hold leaked here.
    if (theirs.length && mine.length && this.send && !conflicted && !this.heldBack(msg.branch)) {
      this.send({ t: "draftPush", branch: msg.branch, deltas: mine });
      this.versions.markShared(msg.branch, this.room);
    }
    if (conflicted) this.unresolved.add(msg.branch);

    /**
     * ⚠⚠ **`head` advances only for work the caller APPLIED**, and that is what
     * saves §18.4 from needing a holding pen. A conflicted merge is not committed,
     * so those peer deltas are still outstanding — leaving `head` where it was means
     * the next pull delivers them again, and the drafter's eventual resolution is
     * merged against the same two sides. Holding them in a field here would be a
     * second copy of the log that does not survive a reload, and the server already
     * has the only copy that matters.
     */
    const applied =
      theirs.length === 0
        ? true
        : (this.opts.onIncoming({
            branch: msg.branch,
            room: this.room,
            theirs,
            merge,
          }) ?? true);
    // A caller that applied it has settled whatever there was to settle.
    if (applied) this.unresolved.delete(msg.branch);

    if (applied && msg.entries.length) {
      this.head.set(msg.branch, Math.max(this.head.get(msg.branch) ?? 0, msg.head));
    }
    // ⚠ The hold lifts whether or not there was anything to catch up ON. A branch
    // nobody else has touched answers with an empty frame, and a client that waited
    // for entries before publishing would never publish at all.
    const wasCatchingUp = this.catchingUp.delete(msg.branch);
    if (applied && theirs.length > 0 && !wasCatchingUp) {
      this.opts.onRemotePush?.({ branch: msg.branch, count: theirs.length, room: this.room });
    }
    if (wasCatchingUp) this.flush();
  }

}

/** The trunk, re-exported so a caller needs one import for the wire's vocabulary. */
export { DRAFT_TRUNK };
