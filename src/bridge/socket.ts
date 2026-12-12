import { bridgeAvailable } from "./availability";
import { noteConnection } from "./connection";
import { handleFrame, manifestFrame } from "./frames";
import type { BridgeContext } from "./protocol";

/**
 * The transport, and **deliberately the thinnest file in the bridge.**
 *
 * ⚠⚠ **NEITHER VITEST NOR THE BROWSER PREVIEW CAN REACH A LIVE SOCKET**, and
 * this project has already shipped an unclosable window through code both
 * harnesses verified. The only defence is to make the unreachable part small
 * enough not to matter: **every decision a frame can provoke is in `frames.ts`,
 * where it is swept and mutation-tested.** What is left here is connect,
 * reconnect, send, and stop.
 *
 * ⚠ **The app dials OUT.** A webview cannot host a server but it can dial one —
 * Redline's arrangement, adopted rather than invented, so one `mcp-server`
 * process serves either product. The security consequences of a local listener
 * are stated in full at `connection.ts`'s threat model; **the short version is
 * that `connectionId` is the endpoint the drafter typed and not an identity
 * anybody verified.**
 *
 * ⚠ **Nothing dials until a drafter turns it on.** There is no default endpoint.
 */

let socket: WebSocket | null = null;
let currentUrl: string | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let backoffMs = 1000;
/** ⚠ Capped, so a server that is not running does not become a busy loop. */
const MAX_BACKOFF_MS = 15000;

function scheduleReconnect(url: string, ctx: () => BridgeContext): void {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => connect(url, ctx), backoffMs);
  backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
}

function connect(url: string, ctx: () => BridgeContext): void {
  // ⚠ Stopped or retargeted while the timer was pending.
  if (currentUrl !== url) return;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    // ⚠ A malformed URL throws from the CONSTRUCTOR, before any handler exists.
    noteConnection({ connectionId: url, kind: "refused", reason: "bad-frame" });
    scheduleReconnect(url, ctx);
    return;
  }
  socket = ws;

  ws.onopen = () => {
    backoffMs = 1000;
    noteConnection({ connectionId: url, kind: "opened" });
    ws.send(manifestFrame());
  };

  ws.onmessage = (ev: MessageEvent) => {
    /**
     * ⚠⚠ **The promise is HELD, not voided.** `handleFrame` never rejects, but a
     * bare `void` here would be a floating promise for `floatingPromises.test.ts`
     * to count and, worse, a claim that nothing downstream needs awaiting. The
     * reply is sent from inside the chain.
     */
    lastFrame = handleFrame(ctx(), ev.data).then((reply) => {
      // ⚠ Checked at SEND time, not at receive: the socket can close while a
      // command is still prompting, and sending on a closed socket throws.
      if (reply !== null && socket === ws && ws.readyState === WebSocket.OPEN) {
        ws.send(reply);
      }
    });
  };

  ws.onclose = () => {
    if (socket === ws) socket = null;
    noteConnection({ connectionId: url, kind: "closed" });
    // Still enabled → keep trying.
    if (currentUrl === url) scheduleReconnect(url, ctx);
  };

  ws.onerror = () => ws.close();
}

/** ⚠ Held so `stopBridge` can await what is outstanding — see `onmessage`. */
let lastFrame: Promise<void> = Promise.resolve();

/**
 * Start, or retarget, the bridge.
 *
 * ⚠ `ctx` is a FUNCTION rather than a value: the drawing, the session and the
 * approved connections all change under a long-lived socket, and a context
 * captured at connect time would answer about the drawing that was open when the
 * drafter switched the bridge on.
 */
export function startBridge(url: string, ctx: () => BridgeContext): void {
  // ⛔ The LAST door, so no writer of the setting can dial from a browser —
  // see `availability.ts` for the ruling and the other two writers.
  if (!bridgeAvailable()) return;
  if (currentUrl === url && socket) return;
  stopBridge();
  currentUrl = url;
  backoffMs = 1000;
  connect(url, ctx);
}

/** Stop, and cancel any pending reconnect. Awaitable for a clean shutdown. */
export async function stopBridge(): Promise<void> {
  currentUrl = null;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  if (socket) {
    // ⚠ `onclose` detached first, or stopping would schedule a reconnect.
    socket.onclose = null;
    socket.close();
    socket = null;
  }
  await lastFrame;
}

/** Whether the bridge has an open socket — for the status bar (§10.5, §11.2). */
export function bridgeConnected(): boolean {
  return socket !== null && socket.readyState === WebSocket.OPEN;
}

/**
 * The endpoint currently CONNECTED, or null.
 *
 * ⚠⚠ **Not `mcpBridgeUrl` from the store, and the difference is the point.** The
 * setting is what the drafter ASKED FOR; this is what exists. They agree until
 * the socket drops, and then a status bar reading the setting would say a client
 * is connected while nothing is, and a consent command would grant access to an
 * endpoint that is not there. **They diverge exactly when it matters.**
 */
export function liveConnectionId(): string | null {
  return bridgeConnected() ? currentUrl : null;
}
