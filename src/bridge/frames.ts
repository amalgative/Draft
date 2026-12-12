import { noteConnection } from "./connection";
import { dispatch, manifest, type BridgeContext } from "./protocol";

/**
 * The wire between Draft and the MCP server process, and **the half of it that
 * can be tested.**
 *
 * The socket wiring in `socket.ts` is a few lines with no decisions in it; every
 * choice a frame can provoke is made here, where vitest can drive it. That split
 * is deliberate: the transport is the one part of Phase 6 that neither vitest
 * nor the browser preview can reach, and the only defence available is to make
 * it small enough not to matter.
 *
 * **Wire protocol** — one JSON object per message, matching Redline's so the
 * same server process serves both:
 *
 *     app → server (on open):  { t: "manifest", tools: ToolSpec[] }
 *     server → app:            { t: "dispatch", id: string, name: string, params?: unknown }
 *     app → server:            { t: "result", id, ...DispatchResult }
 */

/** What the app sends when the socket opens. */
export function manifestFrame(): string {
  return JSON.stringify({ t: "manifest", tools: manifest() });
}

/**
 * Handle one inbound frame. Returns the reply to send, or null to send nothing.
 *
 * ⚠⚠ **NEVER THROWS, and the sibling product paid to learn why.** Redline's
 * bridge records that `JSON.parse("null")` SUCCEEDS — so a `try/catch` around
 * the parse does not fire, and the next property access throws out of an async
 * handler as an **unhandled rejection, on a four-byte frame.** Their note names
 * the moral: a hand-written list of bad frames had not thought of `null`, which
 * is the argument for sweeping the shape space rather than enumerating it.
 * `frames.test.ts` sweeps.
 *
 * ⚠ **A frame that is not a dispatch is IGNORED, not answered.** Replying to
 * something unrecognised tells whatever sent it that Draft is listening and what
 * it will say; and the server is the only thing expected to speak here.
 */
export async function handleFrame(
  ctx: BridgeContext,
  raw: unknown,
): Promise<string | null> {
  let msg: unknown;
  try {
    msg = JSON.parse(typeof raw === "string" ? raw : "");
  } catch {
    noteConnection({ connectionId: ctx.connectionId, kind: "malformed", reason: "bad-frame" });
    return null;
  }
  // ⚠ `typeof null === "object"`, which is precisely how the sibling's crash got
  // through. The null check is not defensive noise; it is the bug.
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    noteConnection({ connectionId: ctx.connectionId, kind: "malformed", reason: "bad-frame" });
    return null;
  }
  const m = msg as { t?: unknown; id?: unknown; name?: unknown; params?: unknown };
  if (m.t !== "dispatch" || typeof m.id !== "string" || typeof m.name !== "string") {
    noteConnection({ connectionId: ctx.connectionId, kind: "malformed", reason: "bad-frame" });
    return null;
  }

  const result = await dispatch(ctx, m.name, m.params);
  // ⚠ An unknown tool is recorded as well as answered: "something asked Draft to
  // do a thing it has never heard of" is exactly what a drafter reading the
  // record wants to see, and it is what a probing client looks like.
  if (!result.ok && result.error.code === "unknown-tool") {
    noteConnection({ connectionId: ctx.connectionId, kind: "refused", reason: "unknown-tool" });
  }
  return JSON.stringify({ t: "result", id: m.id, ...result });
}
