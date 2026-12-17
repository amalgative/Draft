import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDraftSocket, RECONNECT_FIRST_MS, RECONNECT_MAX_MS, type NetStatus } from "./draftSocket";
import { DRAFT_SCHEMA_VERSION } from "./draftWire";

/**
 * §18.5's socket and its reconnection loop — harvested 2026-10-03 from `636b01ef`, an
 * August branch that never landed (ruled in REVIEW_SWEEP_2026-10-02 Q8). Backoff from
 * `RECONNECT_FIRST_MS`, doubling, capped at `RECONNECT_MAX_MS`, for as long as the
 * drawing is shared, with ONE status per failed attempt.
 *
 * ⚠ **A fake `WebSocket`, because the loop is about TIMING and teardown**, not about
 * the wire. ⚠⚠ And a fake fires only the events a test chooses, so it proves the
 * logic GIVEN events, never which events a real socket fires — the August version
 * passed eight of these and never retried against a dead port, because a failed
 * handshake fires `error` alone. That case is pinned below; the platform fact behind
 * it was measured live, and is not something this file can re-measure.
 */
class FakeSocket {
  static live: FakeSocket[] = [];
  readonly sent: string[] = [];
  closed = false;
  /**
   * ⚠ A REAL `WebSocket.close()` dispatches `close` LATER, not inside the call. This
   * fake does the same unless `syncClose` is set, so a test can see both orders.
   */
  static syncClose = false;
  private readonly handlers = new Map<string, Set<(ev: unknown) => void>>();
  constructor(readonly url: string) {
    FakeSocket.live.push(this);
  }
  addEventListener(type: string, fn: (ev: unknown) => void, o?: { signal?: AbortSignal }) {
    if (o?.signal?.aborted) return;
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn);
    o?.signal?.addEventListener("abort", () => set!.delete(fn));
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    if (FakeSocket.syncClose) this.fire("close", {});
  }
  fire(type: string, ev: unknown) {
    for (const fn of [...(this.handlers.get(type) ?? [])]) fn(ev);
  }
  /** How many listeners are still attached. */
  count(type: string) {
    return this.handlers.get(type)?.size ?? 0;
  }
}

const last = () => FakeSocket.live[FakeSocket.live.length - 1]!;

const rig = () => {
  const status: NetStatus[] = [];
  const messages: unknown[] = [];
  const order: string[] = [];
  let opens = 0;
  const sock = openDraftSocket({
    url: "ws://x",
    room: "r",
    clientId: "me",
    onStatus: (s) => {
      status.push(s);
      if ("retryInMs" in s) order.push("scheduled");
    },
    onMessage: (m) => messages.push(m),
    onOpen: () => {
      opens += 1;
    },
    onClose: () => order.push("disconnect"),
  });
  const retries = () => status.filter((s) => "retryInMs" in s).map((s) => (s as { retryInMs: number }).retryInMs);
  return { sock, status, messages, order, retries, opens: () => opens };
};

/** Advance in 100 ms steps until a new socket appears; return how long it took. */
const waitForNextSocket = (): number => {
  const before = FakeSocket.live.length;
  let waited = 0;
  while (FakeSocket.live.length === before && waited < RECONNECT_MAX_MS * 2) {
    vi.advanceTimersByTime(100);
    waited += 100;
  }
  return waited;
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.live = [];
  FakeSocket.syncClose = false;
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("⚠⚠ the reconnection loop — the backoff schedule", () => {
  it("a drop reconnects after the first delay, and not before", () => {
    const { sock } = rig();
    FakeSocket.live[0]!.fire("open", {});
    FakeSocket.live[0]!.fire("close", {});
    vi.advanceTimersByTime(RECONNECT_FIRST_MS - 1);
    expect(FakeSocket.live, "reconnected before the delay elapsed").toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.live, "never reconnected").toHaveLength(2);
    sock.close();
  });

  it("⚠⚠ doubles from 1 s, measured on the clock AND in what the drafter is told", () => {
    const { sock, retries } = rig();
    const waits: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      last().fire("error", {});
      waits.push(waitForNextSocket());
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(retries(), "the status named a different wait from the one taken").toEqual(waits);
    sock.close();
  });

  it("⚠⚠ stops doubling at the cap — 32 s and 64 s would both be wrong", () => {
    const { sock, retries } = rig();
    const waits: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      last().fire("error", {});
      waits.push(waitForNextSocket());
    }
    expect(waits.slice(5)).toEqual([RECONNECT_MAX_MS, RECONNECT_MAX_MS, RECONNECT_MAX_MS, RECONNECT_MAX_MS]);
    expect(Math.max(...retries())).toBe(RECONNECT_MAX_MS);
    sock.close();
  });

  it("⚠ the constants are the proposed policy: 1 s, capped at 30 s", () => {
    // ⚠ Pinned so changing the policy is a visible decision, not a drive-by edit.
    expect(RECONNECT_FIRST_MS).toBe(1000);
    expect(RECONNECT_MAX_MS).toBe(30_000);
  });

  it("⚠⚠ a socket that OPENS resets the backoff to the first delay", () => {
    const { sock, retries } = rig();
    last().fire("error", {});
    waitForNextSocket(); // 1 s
    last().fire("error", {});
    waitForNextSocket(); // 2 s
    last().fire("error", {});
    waitForNextSocket(); // 4 s — the next would be 8 s

    last().fire("open", {});
    last().fire("close", {});
    expect(waitForNextSocket(), "the backoff did not reset on a successful open").toBe(RECONNECT_FIRST_MS);
    expect(retries()[retries().length - 1]).toBe(RECONNECT_FIRST_MS);
    sock.close();
  });

  it("⚠ a connection that opens and drops at once still backs off from the first step", () => {
    // Reset is on `open` only; doubling happens before each attempt. So an accept-and-
    // drop server is retried at 1 s each time — the reset is earned by an open.
    const { sock } = rig();
    last().fire("open", {});
    last().fire("close", {});
    expect(waitForNextSocket()).toBe(1000);
    last().fire("error", {});
    expect(waitForNextSocket(), "a failure after a reconnect did not double").toBe(2000);
    sock.close();
  });
});

describe("⚠⚠ the reconnection loop — stopping", () => {
  it("⚠⚠ close() STOPS the loop — a deliberate teardown does not reconnect", () => {
    const { sock, status } = rig();
    last().fire("open", {});
    sock.close();
    // A real socket's `close` event arrives AFTER close() returns.
    FakeSocket.live[0]!.fire("close", {});
    vi.advanceTimersByTime(RECONNECT_MAX_MS * 4);
    expect(FakeSocket.live, "close() reconnected the thing it closed").toHaveLength(1);
    expect(status.filter((s) => "retryInMs" in s), "a retry was announced after UNSHARE").toEqual([]);
  });

  it("⚠⚠ and when the close event fires INSIDE close(), still no reconnect", () => {
    FakeSocket.syncClose = true;
    const { sock, status } = rig();
    last().fire("open", {});
    sock.close();
    vi.advanceTimersByTime(RECONNECT_MAX_MS * 4);
    expect(FakeSocket.live, "the synchronous close event scheduled a retry").toHaveLength(1);
    expect(status.filter((s) => "retryInMs" in s)).toEqual([]);
  });

  it("⚠ close() cancels a retry already scheduled", () => {
    const { sock } = rig();
    last().fire("error", {}); // a retry is now pending
    sock.close();
    // ⚠ The timer itself is gone, not merely made harmless: `stopped` alone would
    // stop the reconnect, and a torn-down pane would still hold a handle for up to
    // RECONNECT_MAX_MS. August recorded this as an unkillable survivor; it is not.
    expect(vi.getTimerCount(), "close() left the retry timer pending").toBe(0);
    vi.advanceTimersByTime(RECONNECT_MAX_MS * 4);
    expect(FakeSocket.live, "a pending retry outlived close()").toHaveLength(1);
  });

  it("⚠ close() closes the CURRENT socket, not the first one", () => {
    const { sock } = rig();
    last().fire("error", {});
    waitForNextSocket();
    const current = last();
    sock.close();
    expect(current.closed, "the live reconnected socket was left open").toBe(true);
  });
});

describe("⚠⚠ the reconnection loop — what crosses to the transport", () => {
  it("⚠⚠ the RECONNECTED socket's listeners are live — one controller per attempt", () => {
    const { sock, messages, opens } = rig();
    last().fire("open", {});
    last().fire("close", {});
    waitForNextSocket();
    const fresh = last();
    fresh.fire("open", {});
    fresh.fire("message", { data: JSON.stringify({ t: "draftLog", branch: "main" }) });
    expect(opens(), "the transport was not reconnected").toBe(2);
    expect(messages, "the reconnected socket delivered nothing").toHaveLength(1);
    expect(fresh.sent.some((d) => JSON.parse(d).t === "hello"), "no hello on reconnect").toBe(true);
    sock.close();
  });

  it("⚠⚠ the transport is told it is offline BEFORE a retry is scheduled", () => {
    const { sock, order } = rig();
    last().fire("open", {});
    last().fire("close", {});
    expect(order).toEqual(["disconnect", "scheduled"]);
    sock.close();
  });

  /**
   * ⚠⚠ **`error` ALONE MUST DRIVE THE LOOP.** Measured against a real dead port in
   * August: a failed handshake fires `error` and nothing else. The version that
   * scheduled only from `close` retried zero times in exactly the case the loop
   * exists for.
   */
  it("⚠⚠ an `error` with no `close` still retries", () => {
    const { sock, retries } = rig();
    last().fire("error", {});
    expect(retries(), "error did not schedule a retry").toEqual([RECONNECT_FIRST_MS]);
    vi.advanceTimersByTime(RECONNECT_FIRST_MS);
    expect(FakeSocket.live, "error never reconnected").toHaveLength(2);
    sock.close();
  });

  it("⚠⚠ after an `error` the socket is deaf, so a `close` cannot double the retry", () => {
    const { sock, retries } = rig();
    const dead = last();
    dead.fire("error", {});
    expect(dead.count("close"), "the failed socket still listens for close").toBe(0);
    expect(dead.count("message"), "the failed socket still listens for messages").toBe(0);
    dead.fire("close", {}); // reaches nothing
    vi.advanceTimersByTime(RECONNECT_FIRST_MS);
    expect(FakeSocket.live, "one failure produced two reconnections").toHaveLength(2);
    expect(retries(), "one failure was announced twice").toHaveLength(1);
    sock.close();
  });

  it("⚠ 'disconnected' only after a real connection — 'unreachable' before one", () => {
    const { sock, status } = rig();
    last().fire("error", {});
    expect(status.map((s) => s.kind)).toEqual(["unreachable"]);
    expect(status[0]).toEqual({ kind: "unreachable", url: "ws://x", retryInMs: RECONNECT_FIRST_MS });

    waitForNextSocket();
    last().fire("open", {});
    status.length = 0;
    last().fire("close", {});
    expect(status).toEqual([{ kind: "disconnected", retryInMs: RECONNECT_FIRST_MS }]);
    sock.close();
  });

  /**
   * ⚠⚠ **THE LOOP MAKES §14's PREFIX-MARK WINDOW REACHABLE, and this pins it shut.**
   * A dropped socket that keeps its `message` listener can deliver a queued frame
   * into a transport that `onClose` has just made offline. The August test written to
   * show the loop had NOT opened that window failed on its first run.
   */
  it("⚠⚠ a closed socket delivers NOTHING while the transport is offline", () => {
    const { sock, messages } = rig();
    const dead = last();
    dead.fire("open", {});
    dead.fire("close", {});
    dead.fire("message", { data: JSON.stringify({ t: "draftLog", branch: "main" }) });
    expect(messages, "a dead socket delivered into an offline transport").toEqual([]);
    expect(dead.count("message"), "its listeners were not removed").toBe(0);
    sock.close();
  });

  it("sends product: draft and productSchemaVersion in hello, and stops retrying on fatal errors", () => {
    const status: NetStatus[] = [];
    let closedCount = 0;
    const sock = openDraftSocket({
      url: "ws://x",
      room: "doc:p/d",
      clientId: "me",
      token: "ams_tok_123",
      identity: "ada@firm.example",
      onStatus: (s) => status.push(s),
      onMessage: () => {},
      onOpen: () => {},
      onClose: () => {
        closedCount += 1;
      },
    });

    const first = last();
    first.fire("open", {});
    const hello = JSON.parse(first.sent[0]!);
    expect(hello).toMatchObject({
      t: "hello",
      product: "draft",
      productSchemaVersion: DRAFT_SCHEMA_VERSION,
      room: "doc:p/d",
      token: "ams_tok_123",
      identity: "ada@firm.example",
    });

    first.fire("message", {
      data: JSON.stringify({ t: "error", code: "unauthorized", message: "bad token", fatal: true }),
    });
    expect(status.some((s) => s.kind === "refused" && s.code === "unauthorized")).toBe(true);
    expect(first.closed).toBe(true);
    expect(closedCount).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(RECONNECT_MAX_MS * 2);
    expect(FakeSocket.live).toHaveLength(1);
    sock.close();
  });

  it("treats close 1001 server_shutdown as a normal restart trigger and resets backoff to RECONNECT_FIRST_MS", () => {
    const { sock, status } = rig();
    last().fire("open", {});
    last().fire("close", { code: 1001, reason: "server_shutdown" });

    expect(status[status.length - 1]).toEqual({
      kind: "disconnected",
      retryInMs: RECONNECT_FIRST_MS,
      reason: "server_shutdown",
    });
    vi.advanceTimersByTime(RECONNECT_FIRST_MS);
    expect(FakeSocket.live).toHaveLength(2);
    sock.close();
  });

  it("sends display presence on hello/sendPresence and delivers incoming peer presence", () => {
    const status: NetStatus[] = [];
    let latestPeers: { clientId: string; name: string }[] = [];
    const sock = openDraftSocket({
      url: "ws://localhost:9999",
      room: "doc:p/d",
      clientId: "c1",
      displayName: "Ada Lovelace",
      color: "#f59e0b",
      onStatus: (s) => status.push(s),
      onPresence: (members) => {
        latestPeers = members.map((m) => ({ clientId: m.clientId, name: m.presence.name }));
      },
      onMessage: () => {},
      onOpen: () => {},
      onClose: () => {},
    });
    const ws = last();
    (ws as unknown as { readyState: number }).readyState = 1;
    ws.fire("open", {});
    expect(JSON.parse(ws.sent[0]!).presence).toEqual({
      name: "Ada Lovelace",
      color: "#f59e0b",
    });

    sock.sendPresence?.({
      name: "Ada Lovelace",
      color: "#f59e0b",
      cursor: { x: 42, y: 18 },
      selection: ["e-9"],
    });
    expect(JSON.parse(ws.sent[1]!)).toEqual({
      t: "presence",
      presence: {
        name: "Ada Lovelace",
        color: "#f59e0b",
        cursor: { x: 42, y: 18 },
        selection: ["e-9"],
      },
    });

    ws.fire("message", {
      data: JSON.stringify({
        t: "presence",
        members: [
          { clientId: "c1", presence: { name: "Ada Lovelace", color: "#f59e0b" } },
          { clientId: "c2", presence: { name: "Grace", color: "#10b981", cursor: { x: 1, y: 2 } } },
        ],
      }),
    });
    expect(latestPeers).toEqual([
      { clientId: "c1", name: "Ada Lovelace" },
      { clientId: "c2", name: "Grace" },
    ]);
    expect(status[0]).toEqual({ kind: "connected", room: "doc:p/d" });
    sock.close();
  });

  it("emits onMention for @mention and mention frames from peers, ignoring self", () => {
    const mentions: Array<{ from: string; text: string; room: string }> = [];
    const sock = openDraftSocket({
      url: "ws://local",
      room: "doc:p/d",
      clientId: "c1",
      displayName: "Ada",
      onStatus: () => {},
      onMessage: () => {},
      onOpen: () => {},
      onClose: () => {},
      onMention: (ev) => mentions.push(ev),
    });
    const ws = last();
    ws.fire("open", {});
    ws.fire("message", {
      data: JSON.stringify({ t: "chat", clientId: "c1", from: "Ada", text: "Hi @Ada" }),
    });
    ws.fire("message", {
      data: JSON.stringify({ t: "chat", clientId: "c2", from: "Grace", text: "Please check @Ada door tags" }),
    });
    ws.fire("message", {
      data: JSON.stringify({ t: "mention", clientId: "c3", from: "Linus", text: "Sheet A-101 updated" }),
    });
    expect(mentions).toEqual([
      { from: "Grace", text: "Please check @Ada door tags", room: "doc:p/d" },
      { from: "Linus", text: "Sheet A-101 updated", room: "doc:p/d" },
    ]);
    sock.close();
  });
});
