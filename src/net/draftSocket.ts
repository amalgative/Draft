import { DRAFT_SCHEMA_VERSION, type DraftClientMsg } from "./draftWire";
import {
  parsePresenceMembers,
  peerColorFor,
  type PeerMember,
  type PeerPresence,
} from "./presenceState";

/**
 * The WebSocket a `DraftTransport` talks through (§18.5).
 *
 * ⚠⚠ **A separate file from the transport, deliberately.** Everything about
 * reconciling two drafters is in `draftTransport.ts` and is tested with an injected
 * `send` — no socket, no timers, no environment. This file is the part that cannot be
 * tested that way, and keeping it thin is what stops the untestable part growing.
 *
 * ⚠ **`PROTOCOL_VERSION` and `ROOM_SCHEMA_VERSION` are the ROOM's, not Draft's.**
 * `schemaCompatible` on the server compares the major of the markup schema, which
 * every product in that server shares — Draft's own `DRAFT_SCHEMA_VERSION` is a
 * different number for a different question (what a delta looks like) and sending it
 * here would be rejected as a schema mismatch.
 */

/** The room protocol's version, mirrored from `packages/protocol/src/messages.ts`. */
export const PROTOCOL_VERSION = 1;
/** The ROOM schema version, mirrored from `packages/protocol/src/markup.ts`. */
export const ROOM_SCHEMA_VERSION = "1.0.0";

/**
 * What the socket has to tell the drafter, as a fact rather than a sentence.
 *
 * ⚠ `message` on `refused` is the SERVER's own text and stays a value: it is
 * data arriving from elsewhere, not prose this codebase owns, so it is
 * substituted into a keyed sentence rather than translated.
 */
export const WS_CLOSE_GOING_AWAY = 1001;
export const WS_REASON_SERVER_SHUTDOWN = "server_shutdown";

export type NetStatus =
  | { kind: "connected"; room: string }
  | { kind: "refused"; code: string; message: string }
  /**
   * A connection that HAD opened has gone, and the next attempt is scheduled.
   * ⚠ `retryInMs` is part of the fact: one line per attempt, with the wait in it,
   * rather than a "disconnected" line and a "retrying" line for every failure.
   */
  | { kind: "disconnected"; retryInMs: number; reason?: "server_shutdown" }
  /**
   * No connection has opened yet, and the next attempt is scheduled. ⚠ Distinct
   * from `disconnected` because "Disconnected" is untrue to a drafter who was
   * never connected — see `everConnected`.
   */
  | { kind: "unreachable"; url: string; retryInMs: number };

export interface DraftSocketOptions {
  url: string;
  room: string;
  clientId: string;
  token?: string;
  identity?: string;
  displayName?: string;
  color?: string;
  onPresence?(members: readonly PeerMember[]): void;
  onMention?(ev: { from: string; text: string; room: string }): void;
  /**
   * WHAT HAPPENED, not what to say about it.
   *
   * ⚠⚠ **This used to read "Shown to the drafter. Already worded." and pass a
   * finished English sentence** — four of them, in a directory that imports no
   * `t` and never has. `src/net/` is deliberately i18n-free, so "already
   * worded" could only ever mean "worded in English", and the consumer
   * (`shareCommands`) handed the text straight to `ctx.echo`.
   *
   * ⚠ No instrument saw it. The census reasoned about `commands/version` and
   * recorded that every drafter-facing string THERE is keyed, which was true —
   * **the producer was in another directory.** A consumer audited clean says
   * nothing about what is put into it.
   *
   * The split is the one `properties.ts` draws: this layer reports identity,
   * the command layer supplies display.
   */
  onStatus(status: NetStatus): void;
  /** Every frame, unparsed. `DraftTransport.receive` takes `unknown` by design. */
  onMessage(raw: unknown): void;
  /** The socket is usable. Hand back a sender for the transport. */
  onOpen(send: (msg: DraftClientMsg) => void): void;
  onClose(): void;
}

/**
 * The first retry delay, and the ceiling it doubles up to.
 *
 * ⚠⚠ **AN AGENT'S CHOICE, NOT YET A RULING.** Harvested 2026-10-03 from `636b01ef`
 * (an August branch that never landed) on the ruling to bring the loop onto main
 * (REVIEW_SWEEP_2026-10-02 Q8). The loop was ruled in; these two numbers were not —
 * 1 s doubling to 30 s, no jitter, never giving up is what that session chose, and it
 * is left as an open question rather than written down here as settled.
 */
export const RECONNECT_FIRST_MS = 1000;
export const RECONNECT_MAX_MS = 30_000;

/**
 * Open a room connection, and keep it open.
 *
 * ⚠⚠ **This said for months that a loop was "a stated gap rather than an
 * oversight"** — a retry policy is a product decision, and the transport is correct
 * across a drop without one. The loop is now built (ruled in Q8, 2026-10-03): **backoff
 * from `RECONNECT_FIRST_MS`, doubling, capped at `RECONNECT_MAX_MS`, for as long as
 * the drawing is shared**, with ONE status per failed attempt that carries the wait.
 *
 * ⚠ **Backoff rather than a fixed interval.** A server that is down is down for
 * minutes, not milliseconds; a fixed short poll spends the whole outage hammering it,
 * and the cap means a drafter back from a tunnel is live again within half a minute.
 *
 * ⚠ **It never gives up while the drawing is shared.** Bounded attempts would turn a
 * long lunch into a drawing that is silently no longer live. `UNSHARE` is how a
 * drafter stops it, and `close()` is how the app does.
 *
 * ⚠ **Nothing here is a queue.** The transport is already correct across a drop —
 * `unshared` is durable and `connect` catches up before publishing — so this only
 * re-opens a socket.
 */
export function openDraftSocket(
  opts: DraftSocketOptions,
): { close(): void; sendPresence?(presence: PeerPresence): void } {
  /** Set by `close()`. Stops the loop and makes a pending retry a no-op. */
  let stopped = false;
  /**
   * ⚠ **Has a socket ever opened?** It decides which fact is reported: a drafter who
   * shares while the server is down was told *"Disconnected…"* in the August run,
   * having never been connected to anything.
   */
  let everConnected = false;
  let delay = RECONNECT_FIRST_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let live: WebSocket | null = null;
  /**
   * ⚠ **One signal per ATTEMPT, its listeners hung off it, one teardown.** Aborting
   * a dead socket's controller takes its handlers off and cannot touch the socket
   * that replaced it — which is what `wiring.test.ts` means by a listener that is
   * removable.
   */
  let bound = new AbortController();

  const connect = () => {
    if (stopped) return;
    const ws = new WebSocket(opts.url);
    live = ws;
    bound = new AbortController();
    /**
     * ⚠ **`mine`, not `bound`, inside the handlers — and that is recorded as
     * UNGATED.** Only the retry timer calls `connect`, after the previous socket's
     * handlers have already aborted, so nothing reassigns `bound` under a live
     * socket and a mutation sharing one controller survives every test. It guards a
     * caller that does not exist yet: anything calling `connect()` outside the
     * timer would otherwise let an old socket's `close` abort the NEW controller.
     */
    const mine = bound;
    const on = <K extends keyof WebSocketEventMap>(
      type: K,
      fn: (ev: WebSocketEventMap[K]) => void,
    ) => ws.addEventListener(type, fn as EventListener, { signal: mine.signal });
    wire(ws, on, mine);
  };

  /**
   * ⚠⚠ **SCHEDULED FROM BOTH `error` AND `close`, and the August version used only
   * `close` — which never retried at all.** Measured then, against a port with
   * nothing listening: a failed handshake fires `error` and NOTHING ELSE. So a
   * drafter who shares while the server is down — the case the loop exists for —
   * retried zero times, while eight fake-socket tests passed.
   *
   * ⚠ Both is safe because each handler aborts its own socket's listeners first, so
   * a `close` after an `error` reaches nothing. ⚠ `timer !== null` below is a second
   * guard and is recorded as UNGATED: with the aborts in place no path reaches it
   * twice, and a mutation removing it survives every test (2026-10-03, as in August).
   */
  const scheduleRetry = (reason?: "server_shutdown") => {
    if (stopped || timer !== null) return;
    const wait = delay;
    opts.onStatus(
      everConnected
        ? { kind: "disconnected", retryInMs: wait, ...(reason ? { reason } : {}) }
        : { kind: "unreachable", url: opts.url, retryInMs: wait },
    );
    timer = setTimeout(() => {
      timer = null;
      // ⚠ Doubled BEFORE the attempt, so a connection that opens and immediately
      // drops still backs off. Reset happens on a successful `open` only.
      delay = Math.min(delay * 2, RECONNECT_MAX_MS);
      connect();
    }, wait);
  };

  const wire = (
    ws: WebSocket,
    on: <K extends keyof WebSocketEventMap>(t: K, fn: (ev: WebSocketEventMap[K]) => void) => void,
    mine: AbortController,
  ) => {
    on("open", () => {
      ws.send(
        JSON.stringify({
          t: "hello",
          protocol: PROTOCOL_VERSION,
          schemaVersion: ROOM_SCHEMA_VERSION,
          product: "draft",
          productSchemaVersion: DRAFT_SCHEMA_VERSION,
          room: opts.room,
          clientId: opts.clientId,
          token: opts.token ?? "",
          presence: {
            name: opts.displayName || opts.clientId,
            color: opts.color || peerColorFor(opts.clientId),
          },
          ...(opts.identity !== undefined ? { identity: opts.identity } : {}),
        }),
      );
      // ⚠ Reset HERE, on a socket that actually opened. Resetting on any activity
      // would let a server that accepts and instantly drops hold the delay at the
      // first step forever — the fixed-interval poll backoff exists to avoid.
      delay = RECONNECT_FIRST_MS;
      everConnected = true;
      opts.onStatus({ kind: "connected", room: opts.room });
      opts.onOpen((msg) => ws.send(JSON.stringify(msg)));
    });

    on("message", (ev) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(ev.data));
      } catch {
        // ⚠ Dropped rather than thrown on. A frame this build cannot parse is the
        // server's problem to fix; taking the drawing down with it is not a help.
        return;
      }
      /**
       * ⚠ **The `error` frame is surfaced, because the one that matters is silent
       * otherwise.** A `bad_message` is what a server sends when a client pushes
       * something it cannot validate — which is exactly how a name-table delta failed
       * against a server too old to carry one. A drafter seeing nothing would believe
       * their work was shared.
       */
      const o = parsed as {
        t?: unknown;
        code?: unknown;
        message?: unknown;
        fatal?: unknown;
        members?: unknown;
        from?: unknown;
        author?: unknown;
        clientId?: unknown;
        text?: unknown;
        mentions?: unknown;
      };
      if (o?.t === "error") {
        opts.onStatus({ kind: "refused", code: String(o.code), message: String(o.message) });
        if (o.fatal === true) {
          stopped = true;
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          mine.abort();
          if (everConnected) opts.onClose();
          ws.close();
        }
        return;
      }
      if (o?.t === "presence") {
        opts.onPresence?.(parsePresenceMembers(o.members));
        return;
      }
      if (o?.t === "mention" || o?.t === "chat") {
        const senderClientId = typeof o.clientId === "string" ? o.clientId : "";
        if (senderClientId !== opts.clientId) {
          const rawText = typeof o.text === "string" ? o.text : typeof o.message === "string" ? o.message : "";
          const mentionList = Array.isArray(o.mentions)
            ? o.mentions.filter((m): m is string => typeof m === "string").map((m) => m.toLowerCase())
            : [];
          const myHandles = [opts.displayName, opts.identity, opts.clientId]
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.trim().toLowerCase());
          const lowerText = rawText.toLowerCase();
          const mentionedSelf =
            o.t === "mention" ||
            myHandles.some((h) => mentionList.includes(h) || lowerText.includes(`@${h}`));
          if (mentionedSelf && rawText.trim()) {
            const from =
              typeof o.from === "string" && o.from.trim()
                ? o.from.trim()
                : typeof o.author === "string" && o.author.trim()
                  ? o.author.trim()
                  : senderClientId || opts.room;
            opts.onMention?.({ from, text: rawText.trim(), room: opts.room });
          }
        }
        return;
      }
      opts.onMessage(parsed);
    });

    on("close", (ev) => {
      const closeEv = ev as { code?: unknown; reason?: unknown } | undefined;
      const isServerShutdown =
        closeEv?.code === WS_CLOSE_GOING_AWAY && closeEv?.reason === WS_REASON_SERVER_SHUTDOWN;
      if (isServerShutdown) {
        delay = RECONNECT_FIRST_MS;
      }
      /**
       * ⚠⚠ **The transport is told FIRST, and the retry is scheduled second.**
       * `disconnect()` nulls `send` and clears the per-connection holds, so nothing
       * is recorded against a socket that has gone, and the next `connect()`
       * re-announces from scratch.
       */
      opts.onClose();
      /**
       * ⚠⚠ **THIS SOCKET'S LISTENERS COME OFF HERE, and the loop is why.** A dropped
       * socket that keeps its `message` handler can still deliver a queued frame into
       * a transport just told it is offline, whose `send` is null — `receive` would
       * record the peer's deltas through `appendShared` with no way to push the
       * drafter's own: §14's prefix-mark loss. `docs/internal/SERVER_INTEGRATION.md` and
       * `liveWireRun.md` called that window unreachable "until somebody builds the
       * reconnection loop". The loop opens it; this line shuts it, at the socket,
       * leaving `receive`'s "deliberately NOT connected" test device alone.
       */
      mine.abort();
      scheduleRetry(isServerShutdown ? WS_REASON_SERVER_SHUTDOWN : undefined);
    });

    /**
     * ⚠⚠ **`error` schedules too, because on a failed handshake it is the ONLY event
     * that fires** — see `scheduleRetry`. `onClose` is deliberately NOT called: a
     * socket that never opened never connected the transport.
     */
    on("error", () => {
      mine.abort();
      scheduleRetry();
    });
  };

  connect();

  return {
    /**
     * Stop for good — `UNSHARE`, or the app tearing the pane down.
     *
     * ⚠⚠ **`stopped` is set BEFORE the socket is closed, or the loop reconnects the
     * thing that was just deliberately closed.** A `close` event from this socket
     * would call `scheduleRetry`, which is a no-op only because of this line.
     */
    sendPresence(presence: PeerPresence): void {
      if (!stopped && live && (live as { readyState?: number }).readyState === 1) {
        live.send(JSON.stringify({ t: "presence", presence }));
      }
    },
    close(): void {
      stopped = true;
      // ⚠ `stopped` already makes a fired retry a no-op; this is so a torn-down pane
      // leaves no timer holding a handle for up to `RECONNECT_MAX_MS`. Gated by the
      // timer count in `draftSocket.test.ts`.
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      live?.close();
      bound.abort();
    },
  };
}
