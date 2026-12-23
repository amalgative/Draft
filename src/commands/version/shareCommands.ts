import { t, tPlural } from "../../i18n/t";
import type { CommandDef, CommandContext } from "../types";
import { DraftTransport, DRAFT_TRUNK } from "../../net/draftTransport";
import { applyIncoming } from "../../net/applyIncoming";
import { openDraftSocket } from "../../net/draftSocket";
import {
  peerColorFor,
  PresenceTracker,
  type PeerCursor,
  type PeerMember,
  type PeerPresence,
} from "../../net/presenceState";
import {
  clearStoredServerSession,
  getServerAuthConfig,
  getServerAuthSession,
  getStoredServerSession,
  ServerHttpError,
  wsToHttpBase,
} from "../../net/serverAuth";
import { recordSuiteActivity } from "../../net/suiteActivity";
import { resolveConflicts } from "./resolveConflicts";
import { signInInteractive } from "./serverAuthCommand";
import { parseAuthorTag } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * `SHARE` and `UNSHARE` — §18.5's live session, at the command line.
 *
 * ⚠⚠ **This is the transport's only caller, and building it is what found the
 * ordering defect.** `DraftTransport` was written flush-then-pull; wiring a real
 * session showed that publishes the divergent work before the catch-up can reconcile
 * against it, so an offline drafter's edit was silently overwritten by a peer's.
 *
 * ⚠ **One session per app, not per drawing, and that is a v1 limit worth naming.**
 * ~~The shell hosts one pane (see `fileCommands.ts` on OPEN replacing in place), so
 * a second shared drawing has nowhere to live yet.~~ ⚠⚠ **THE REASON WENT STALE,
 * 2026-08-13: the shell has hosted TABS since 2026-08-12**, and `OPEN` now opens
 * one per file. **The LIMIT is still real** — `session` below is module state, so
 * a second `SHARE` is refused — but the argument for it is gone, and what
 * remains is simply that nobody has asked to share two drawings at once. **A
 * justification rots exactly like a claim**, and a limit that reads as forced by
 * the shell is one nobody re-prices. Three more of these were found the same day
 * (`fileCommands.ts`, `historyFor.ts`, `versionCommands.ts`).
 *
 * ⚠⚠ **AND THE SENTENCE ABOVE ROTTED TOO — 2026-08-20.** "A second `SHARE`
 * replaces the first" is not what the code does: `run` finds the live session
 * and REFUSES, with *"Already sharing in … UNSHARE leaves it."* Replacing would
 * have dropped a room silently; refusing is right. **Corrected, and left visible
 * rather than quietly edited** — this is the THIRD stale sentence in this one
 * file, which is the argument for probes over prose.
 */

export interface DraftSpaceSessionContext {
  readonly baseUrl: string;
  readonly spaceId: string;
  readonly spaceName?: string;
  readonly drawingId: string;
  readonly drawingName?: string;
  readonly token: string;
}

export interface ShareSessionInfo {
  readonly room: string;
  readonly url: string;
  readonly space?: DraftSpaceSessionContext;
  headOf(branch?: string): number;
  peers(): PeerMember[];
  publishPresence(cursor?: PeerCursor, selection?: readonly string[], worksetId?: string): void;
}

export interface StartShareOptions {
  readonly token?: string;
  readonly identity?: string;
  readonly space?: DraftSpaceSessionContext;
}

interface Session {
  readonly transport: DraftTransport;
  readonly socket: { close(): void; sendPresence?: (presence: PeerPresence) => void };
  readonly room: string;
  readonly url: string;
  readonly displayName: string;
  readonly color: string;
  readonly presence: PresenceTracker;
  readonly space?: DraftSpaceSessionContext;
}

let session: Session | null = null;
let localActiveWorksetId: string | undefined;
const shareListeners = new Set<() => void>();
const presenceListeners = new Set<() => void>();

/** Subscribe to live drawing share connect/disconnect changes. */
export function onShareChange(fn: () => void): () => void {
  shareListeners.add(fn);
  return () => {
    shareListeners.delete(fn);
  };
}

/** Subscribe to remote peer presence changes in the active room. */
export function onPresenceChange(fn: () => void): () => void {
  presenceListeners.add(fn);
  return () => {
    presenceListeners.delete(fn);
  };
}

/** Active remote peers in the current room, or `[]` when not sharing. */
export function currentPeers(): PeerMember[] {
  return session ? session.presence.peers() : [];
}

/** Broadcast the local cursor / selection / active workset claim to peers in the active share room. */
export function publishLocalPresence(
  cursor?: PeerCursor,
  selection?: readonly string[],
  worksetId?: string,
): void {
  if (!session?.socket.sendPresence) return;
  const activeWs = worksetId !== undefined ? worksetId : localActiveWorksetId;
  session.socket.sendPresence({
    name: session.displayName,
    color: session.color,
    ...(cursor !== undefined ? { cursor } : {}),
    ...(selection !== undefined ? { selection: [...selection] } : {}),
    ...(activeWs ? { worksetId: activeWs } : {}),
  });
}

/** Remember the locally checked-out BIM workset and re-broadcast room presence immediately. */
export function setLocalActiveWorkset(worksetId: string | undefined): void {
  localActiveWorksetId = worksetId && worksetId.trim() ? worksetId.trim() : undefined;
  publishLocalPresence();
}

function notifyShareListeners(): void {
  for (const fn of shareListeners) fn();
}

function notifyPresenceListeners(): void {
  for (const fn of presenceListeners) fn();
}

/**
 * Walk a peer's conflicts with the drafter, and apply the result (§18.4).
 *
 * ⚠ **Its own function because it is ASYNC and `onIncoming` is not.** A socket
 * message handler cannot wait for somebody to point at a wall, so the resolution
 * runs alongside and the transport is told "not applied" immediately — which leaves
 * `head` where it was, so an abandoned resolution sees the same deltas again on the
 * next pull. ⚠ That was only half of what had to be held: the drafter's OWN side was
 * published and marked shared the moment the conflict was reported, so the second
 * offer computed no merge at all and the peer's version applied over it silently.
 * `DraftTransport` holds the branch now, and this returns whether it may let go.
 *
 * @returns true when the resolution was applied, so the hold can lift.
 */
async function resolveIncoming(
  ctx: CommandContext,
  incoming: Parameters<NonNullable<ConstructorParameters<typeof DraftTransport>[1]["onIncoming"]>>[0],
  release: () => void,
): Promise<boolean> {
  if (!incoming.merge) return false;
  const settled = await resolveConflicts(ctx, incoming.merge);
  if (!settled) {
    // ⚠ And it really will be: nothing of the drafter's has been published, so the
    // next catch-up recomputes the same two sides rather than a one-sided answer.
    ctx.echo(t("share.echo.leftUnresolved"));
    return false;
  }
  /**
   * ⚠⚠ **THE HOLD LIFTS BEFORE THE MERGE IS APPLIED, NOT AFTER, and the order is the
   * whole of it.** `applyIncoming` ends in `appendShared`, which advances the shared
   * mark to the chain's WHOLE LENGTH — so applying first marks the drafter's own side
   * published without ever sending it, which is the prefix-mark defect from the clean
   * path arriving on the resolution path instead. Measured: the drafter settled the
   * conflict, their drawing was right, and the peer never saw the answer.
   *
   * Releasing first flushes the drafter's own work while it is still unshared, and
   * `appendShared` then marks a chain that has genuinely been sent.
   */
  release();
  const r = applyIncoming(ctx.drawing, ctx.history, ctx.versions, { ...incoming, merge: settled });
  ctx.echo(
    r.applied
      ? tPlural("share.echo.resolved", r.written)
      : t("share.echo.stillConflicted"),
  );
  return r.applied;
}

/** For tests and for `UNSHARE`. Exported so nothing has to reach into the module. */
export function currentShare(): ShareSessionInfo | null {
  if (!session) return null;
  const active = session;
  return {
    room: active.room,
    url: active.url,
    ...(active.space !== undefined ? { space: active.space } : {}),
    headOf: (branch = DRAFT_TRUNK) => active.transport.headOf(branch),
    peers: () => active.presence.peers(),
    publishPresence: (cursor, selection) => publishLocalPresence(cursor, selection),
  };
}

export function endShare(): void {
  session?.presence.clear();
  session?.socket.close();
  session?.transport.dispose();
  session = null;
  notifyPresenceListeners();
  notifyShareListeners();
}

/**
 * Wire a transport to a room. Split out so a test can drive everything but the
 * socket, which is the only part that needs an environment.
 */
export function startShare(
  ctx: CommandContext,
  room: string,
  open: (o: Parameters<typeof openDraftSocket>[0]) => { close(): void },
  url: string,
  clientId: string,
  opts?: StartShareOptions,
): void {
  const transport = new DraftTransport(
    ctx.versions,
    {
      onIncoming: (incoming) => {
        const r = applyIncoming(ctx.drawing, ctx.history, ctx.versions, incoming);
        if (r.applied) {
          if (r.written) ctx.echo(tPlural("share.echo.written", r.written));
          return true;
        }
        /**
         * §18.4: a conflicted merge is not committed until a drafter resolves it,
         * and resolving is pointing at geometry.
         *
         * ⚠⚠ **Started rather than awaited, and `false` is returned NOW.** `onIncoming`
         * is called from inside a socket message handler, which cannot wait for a
         * drafter to pick a wall — and returning false is exactly right in the
         * meantime: the transport leaves its `head` where it was, so if the drafter
         * abandons the resolution the same deltas arrive again on the next pull.
         * Nothing is lost by not blocking here.
         */
        ctx.echo(
          tPlural("share.echo.conflicts", r.conflicts),
          "error",
        );
        /**
         * ⚠⚠ **NOT ASKED WHILE THE DRAFTER IS BUSY.** `onIncoming` runs from a socket
         * handler, so it fires whenever a peer happens to reconnect — and `SHARE`
         * returns while its own socket is still opening, so the ordinary case is a
         * drafter who typed SHARE and carried straight on drawing. Prompting into a
         * running command took the prompt out from under it: measured live, a
         * half-drawn LINE lost its question and the drafter's next input answered the
         * conflict instead.
         *
         * ⚠ **A PULL rather than a held merge.** The branch is held by the transport
         * until this is settled, so asking again recomputes the merge against the
         * drawing as it is by then. Replaying this `incoming` later would resolve a
         * conflict against a state the drafter has since changed.
         */
        if (!ctx.idle) {
          ctx.echo(t("share.echo.offerLater"));
          ctx.whenIdle(() => transport.pull(incoming.branch));
          return false;
        }
        void resolveIncoming(ctx, incoming, () => transport.resolved(incoming.branch));
        return false;
      },
      onIdentity: (tag) => {
        // §18.2: the tag is what stops two drafters minting one handle. It does NOT
        // renumber what is already there — an id is a reference held by the dependency
        // graph, by `generatedBy`, by groups and by every undo step.
        ctx.drawing.setAuthorTag(tag);
        ctx.echo(t("share.echo.idsScoped", { tag }));

        /**
         * ⚠⚠ **THE TAG ARRIVES TOO LATE FOR EVERYTHING ALREADY DRAWN, and that is a
         * silent data loss measured against the real server.** Two drafters who each
         * drew before sharing both minted UNSCOPED ids `1`, `2`, `3` — and a merge is
         * keyed on the id, so one drafter's objects overwrite the other's. Run live:
         * six lines drawn between two drawings, four in each drawing afterwards, two
         * of them silently the wrong geometry. No error, no conflict, no message.
         *
         * ⚠⚠ **§18.2 says identity is "the thing to fix FIRST", and the fix lands
         * LAST.** The tag is only granted at SHARE, so every drawing made today is
         * unscoped for exactly the period in which its ids are minted. §18.5 already
         * sanctions the answer — *"the tag stays client-settable for the offline
         * case"* — and nothing sets one. That is a change to how every id in every new
         * drawing is spelled, so it is written down rather than done here.
         *
         * Until then this says so, at the one moment the drafter can still act on it:
         * the objects at risk are countable, and the way out is to share a drawing
         * that was created after somebody chose a tag for it.
         */
        // ⚠ EVERY space. `all()` is the tab on screen: shared from an empty sheet,
        // this counted nothing and said nothing, while every object in the model
        // was exactly as much at risk.
        const unscoped = ctx.drawing.everyEntity().filter((e) => parseAuthorTag(e.id) === null).length;
        if (unscoped) {
          ctx.echo(tPlural("share.echo.untagged", unscoped), "error");
        }
      },
      onRefused: (reason, branch) =>
        ctx.echo(
          t(branch ? "share.refuse.serverRefusedBranch" : "share.refuse.serverRefused", {
            reason,
            branch: branch ?? "",
          }),
          "error",
        ),
      onNotice: (text) => ctx.echo(text),
      onRemotePush: ({ branch, count, room: r }) => {
        recordSuiteActivity({
          kind: "collab.push",
          heading: t("suiteActivity.collab.pushHeading", { branch }),
          detail: tPlural("suiteActivity.collab.pushDetail", count, { branch, room: r }),
          targetRef: branch,
          coalesceKey: `push:${r}:${branch}`,
        });
      },
      onRemoteBranch: ({ branch, from, author }) => {
        recordSuiteActivity({
          kind: "collab.branch",
          heading: t("suiteActivity.collab.branchHeading", { branch }),
          detail: t("suiteActivity.collab.branchDetail", { branch, from, author: author || t("suiteActivity.collab.peerFallback") }),
          targetRef: branch,
          coalesceKey: `branch:${room}:${branch}`,
        });
      },
    },
    // ⚠ The room is part of the shared mark's key, so this drawing remembers what it
    // has told THIS room across a save and a reopen — and knows it has told a
    // different room nothing.
    room,
  );

  const configuredName = useSettingsStore.getState().drafting.collabDisplayName.trim();
  const displayName = configuredName || opts?.identity || ctx.drawing.author || clientId;
  const color = peerColorFor(displayName);
  const presence = new PresenceTracker(clientId);

  const socket = open({
    url,
    room,
    clientId,
    displayName,
    color,
    ...(opts?.token ? { token: opts.token } : {}),
    ...(opts?.identity ? { identity: opts.identity } : {}),
    onPresence: (members) => {
      presence.applyBroadcast(members);
      notifyPresenceListeners();
    },
    onMention: ({ from, text, room: r }) => {
      recordSuiteActivity({
        kind: "collab.mention",
        heading: t("suiteActivity.collab.mentionHeading", { from }),
        detail: text.length > 140 ? `${text.slice(0, 137)}...` : text,
        targetRef: r,
      });
    },
    /**
     * ⚠⚠ **The wording lives HERE, and used to live in `src/net/`.** That
     * directory imports no `t` and never has, so the four sentences it produced
     * could only ever be English — and this line handed them to `ctx.echo`
     * unexamined. The census recorded every drafter-facing string in
     * `commands/version` as keyed, which was true; **the producer was in
     * another directory**, and a consumer audited clean says nothing about what
     * is put into it.
     */
    onStatus: (status) => {
      switch (status.kind) {
        case "connected":
          return ctx.echo(t("net.status.connected", { room: status.room }));
        case "refused":
          // ⚠ `message` is the SERVER's text, substituted as a value rather
          // than translated: it is data from elsewhere, not prose Draft owns.
          return ctx.echo(
            t("net.status.refused", { code: status.code, message: status.message }),
            "error",
          );
        /**
         * ⚠ Both carry the wait, because the socket now retries (Q8, decided
         * 2026-10-03) — "will be sent on reconnect" names an event the product
         * now causes, and the drafter is told when. One line per failed
         * attempt, not one per event.
         */
        case "disconnected":
          return ctx.echo(
            status.reason === "server_shutdown"
              ? t("net.status.serverRestartingRetrying", { seconds: Math.round(status.retryInMs / 1000) })
              : t("net.status.disconnectedRetrying", { seconds: Math.round(status.retryInMs / 1000) }),
          );
        case "unreachable":
          return ctx.echo(
            t("net.status.unreachableRetrying", {
              url: status.url,
              seconds: Math.round(status.retryInMs / 1000),
            }),
            "error",
          );
      }
    },
    onMessage: (raw) => transport.receive(raw),
    onOpen: (send) => {
      transport.connect(clientId, send);
      transport.requestIdentity();
    },
    onClose: () => transport.disconnect(),
  });

  session = {
    transport,
    socket,
    room,
    url,
    displayName,
    color,
    presence,
    ...(opts?.space !== undefined ? { space: opts.space } : {}),
  };
  notifyShareListeners();
}

/**
 * Live sharing (`draft.collab`) graduated from preview to shipped.
 */
export const shareCommand: CommandDef = {
  id: "version.share",
  title: "Share This Drawing",
  aliases: ["share"],

  async run(ctx) {
    if (session) {
      ctx.echo(t("share.refuse.alreadySharing", { room: session.room }), "error");
      return;
    }
    const configuredUrl = useSettingsStore.getState().drafting.collabServerUrl.trim();
    const defaultWs = configuredUrl ? wsToHttpBase(configuredUrl).replace(/^http/, "ws") : "ws://localhost:8080";
    const url = await ctx.getString({
      prompt: t("share.prompt.server"),
      defaultValue: defaultWs,
    });
    if (url.kind !== "string") return;
    const wsUrl = url.value.trim();
    const baseUrl = wsToHttpBase(wsUrl);
    let token: string | undefined;
    const stored = getStoredServerSession(baseUrl);
    if (stored) {
      const storedToken = stored.token;
      try {
        const active = await getServerAuthSession(baseUrl, storedToken);
        token = storedToken;
        ctx.echo(t("share.echo.usingSignedIn", { email: active.identity }));
      } catch (err) {
        if (err instanceof ServerHttpError && err.status === 401) {
          clearStoredServerSession(baseUrl);
        } else {
          token = storedToken;
        }
      }
    }
    if (!token) {
      try {
        const authConfig = await getServerAuthConfig(baseUrl);
        if (authConfig.mode === "required") {
          const obtained = await signInInteractive(ctx, baseUrl, true);
          if (!obtained) return;
          token = obtained;
        }
      } catch {
        // Ignore auth-config failures so legacy/offline WebSocket rooms still connect.
      }
    }

    const room = await ctx.getString({
      prompt: t("share.prompt.room"),
      defaultValue: "doc:project/drawing",
    });
    if (room.kind !== "string") return;

    /**
     * ⚠ **A per-CONNECTION id, not a per-drafter one.** It is how a client
     * recognises its own echo, and two tabs belonging to one person are two clients
     * whose pushes must not be mistaken for each other's. The stable per-person
     * identity is the author TAG, which the server grants and which persists.
     */
    const clientId = `draft-${Math.random().toString(36).slice(2, 10)}`;
    startShare(
      ctx,
      room.value.trim(),
      openDraftSocket,
      wsUrl,
      clientId,
      token ? { token } : undefined,
    );
    ctx.echo(
      t("share.echo.connecting"),
    );
  },
};

/**
 * ⚠⚠ **Deliberately NOT gated, and that is the same ruling `CLOSE` and `QUIT`
 * already carry.** A veto with no way out is the trap this codebase names
 * repeatedly (`commitBlockEdit`: *"holding a tab hostage … is a trap with no way
 * out"*). Gate the door IN; never the door OUT. In a release build `SHARE`
 * refuses, so no session can start and this is simply inert — but if one ever
 * exists, leaving it must always be possible.
 */
export const unshareCommand: CommandDef = {
  id: "version.unshare",
  title: "Stop Sharing",
  aliases: ["unshare"],

  async run(ctx) {
    if (!session) {
      ctx.echo(t("share.refuse.notSharing"), "error");
      return;
    }
    const room = session.room;
    endShare();
    // ⚠ The honest sentence: nothing is lost, because what has not been sent is in
    // the log and the log is in the drawing.
    ctx.echo(t("share.echo.left", { room }));
  },
};
