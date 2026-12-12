import { handleFrame } from "../bridge/frames";
import { takeReadRefusal } from "./pluginConsent";
import type { BridgeContext } from "../bridge/protocol";
import type { PluginChannel } from "./pluginChannel";

/**
 * One running plugin, and the frames between it and Draft.
 *
 * ⚠⚠ **STEP ONE OF 6f: THE TRANSPORT, WITH NO DRAFT SEMANTICS AT ALL.** A plugin
 * that loads, is told it is ready, and answers one frame proves the channel
 * before any command is involved. **If this is wrong, everything above it fails
 * in ways that look like command bugs** — which is the shape that cost three
 * driving runs on the bridge.
 *
 * ⚠ The frames are `frames.ts`'s, deliberately: `{ t, ... }` JSON strings. When
 * `dispatch()` is wired in the next slice it is `handleFrame(ctx, raw)`
 * unchanged — a context and a string — and **if that turns out to need a second
 * driver, the design is wrong rather than the code being hard.**
 */

export type PluginState = "starting" | "ready" | "failed" | "stopped";

export interface PluginSession {
  readonly id: string;
  state(): PluginState;
  /** Sealed bindings that SURVIVED in this plugin's scope. ⚠ Empty is the only good answer. */
  survivors(): readonly string[];
  /** Send a frame and await the plugin's reply, or null if it does not answer. */
  ask(frame: string, timeoutMs?: number): Promise<string | null>;
  stop(): void;
}

/** ⚠ A plugin that does not answer must not hang the caller — see `ask`. */
const DEFAULT_TIMEOUT_MS = 5000;

export function hostPlugin(
  id: string,
  channel: PluginChannel,
  /**
   * What this plugin may ask Draft to do.
   *
   * ⚠⚠ **`handleFrame` UNCHANGED — this is wiring, not a second driver.** It
   * takes a context and a string and answers with a string, so a plugin gets
   * `dispatch()`'s ten verbs by being handed the same function the WebSocket
   * bridge is handed. **If this had needed its own driver the one-verb design
   * would have been wrong**; it did not.
   *
   * ⚠ Absent, a plugin can be spoken to and cannot speak — which is what step
   * one was, and is still the honest state for a plugin nothing has authorised.
   */
  context?: () => BridgeContext,
  /**
   * Ask the drafter whether this plugin may read the drawing.
   *
   * ⚠ Optional, and its absence is the honest state for a host nothing has
   * authorised: the plugin is simply refused. **A host that silently approved
   * because no asker was wired would be the gate never firing**, which is the
   * defect this whole feature exists to avoid.
   */
  askConsent?: () => Promise<boolean>,
): PluginSession {
  // ⚠ The PLUGIN's id, captured before the frame handler shadows `id` with the
  // frame's own. Two different ids one line apart is exactly how this goes
  // wrong, so it is named rather than relied upon.
  const id0 = id;
  let state: PluginState = "starting";
  let survived: string[] = [];
  /**
   * ⚠⚠ **ONE outstanding ask, and a plugin is REFUSED a second.** The bridge
   * learned this as `busy`: a driver that queues is a driver whose caller cannot
   * tell which answer belongs to which question. A plugin is a fourth caller
   * onto the same rule and gets the same answer.
   */
  let waiting: ((frame: string | null) => void) | null = null;

  channel.onMessage((raw) => {
    /**
     * ⚠ The READY frame is the plugin's own, not a reply, so it is consumed here
     * and never handed to a waiting `ask`. A plugin that starts while an ask is
     * outstanding is impossible today and would otherwise resolve that ask with
     * a frame it did not request.
     */
    let msg: { t?: unknown; survived?: unknown } | null = null;
    try {
      const parsed: unknown = JSON.parse(raw);
      // ⚠ `typeof null === "object"` — the null check IS the bug, per `frames.ts`.
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        msg = parsed as { t?: unknown; survived?: unknown };
      }
    } catch {
      // Not JSON. Falls through to the waiting ask, which is where a plugin's
      // own malformed answer belongs — it is that ask's problem, not the host's.
    }
    if (msg?.t === "ready") {
      state = "ready";
      survived = Array.isArray(msg.survived) ? msg.survived.map(String) : [];
      return;
    }
    if (msg?.t === "error" && state === "starting") {
      state = "failed";
      return;
    }
    /**
     * ⚠⚠ **A DISPATCH IS A REQUEST, NOT A REPLY, and telling them apart is the
     * whole of step two.** A plugin asking Draft to run a command and a plugin
     * answering something Draft asked arrive through one `onmessage`; resolving
     * an outstanding `ask` with a dispatch frame would hand the host an answer
     * to a question it never put.
     *
     * ⚠ `handleFrame` already ignores everything that is not a dispatch and
     * answers nothing to it, so the check here is `t === "dispatch"` rather than
     * a second copy of its parsing.
     */
    if (msg?.t === "dispatch") {
      if (!context) return; // Nothing authorised it. Silence, not an error frame.
      const id = typeof (msg as { id?: unknown }).id === "string" ? (msg as { id: string }).id : "";
      /**
       * ⚠⚠ `context()` is called INSIDE the chain, so a factory that throws
       * synchronously becomes a rejection this catch handles rather than an
       * exception escaping `onmessage`. **Outside it, a throwing context would
       * take down the host's message handler and the plugin would never be
       * told** — which is the same failure one level up from the one the catch
       * exists for.
       */
      Promise.resolve()
        .then(() => handleFrame(context(), raw))
        /**
         * ⚠⚠ **THE FIRST-READ PROMPT LIVES HERE, and it is driven by the GATE
         * rather than by a list of which verbs read.** `mayRead` records the
         * plugin it turned away; if that happened while this frame was being
         * answered, the drafter is asked, and a yes re-runs the SAME frame so
         * the plugin's first read succeeds rather than failing once by design.
         *
         * ⚠ Asked AFTER the frame is answered, never before: a frame that was
         * not a read must not prompt, and only the gate knows which it was.
         */
        .then(async (reply) => {
          if (!askConsent || !takeReadRefusal(id0)) return reply;
          const allowed = await askConsent();
          return allowed ? await handleFrame(context(), raw) : reply;
        })
        .then((reply) => {
          if (reply !== null) channel.post(reply);
        })
        /**
         * ⚠⚠ **HANDLED, and it answers the PLUGIN rather than swallowing.**
         * `frames.ts` documents that `handleFrame` never throws, and
         * `floatingPromises` still counts this — rightly, because the cost of
         * being wrong is not a lost log line: **a dispatch that rejects leaves
         * the plugin waiting forever for a reply that will never come.** That is
         * the caller-waiting-forever failure fixed three times this week, and a
         * plugin cannot press Escape.
         *
         * ⚠ So the catch sends a refusal back rather than recording one
         * locally. A plugin that is told no can decide what to do; one that is
         * told nothing cannot.
         */
        .catch((err: unknown) => {
          channel.post(
            JSON.stringify({
              t: "result",
              id,
              ok: false,
              error: { code: "host-failed", detail: String(err) },
            }),
          );
        });
      return;
    }
    const settle = waiting;
    waiting = null;
    settle?.(raw);
  });

  return {
    id,
    state: () => state,
    survivors: () => survived,
    stop: () => {
      state = "stopped";
      // ⚠ An outstanding ask is FAILED, not left hanging. A caller waiting on a
      // plugin that has been stopped would wait forever, and the bridge's own
      // disconnect path carries the same rule for the same reason.
      const settle = waiting;
      waiting = null;
      settle?.(null);
      channel.terminate();
    },
    ask: (frame, timeoutMs = DEFAULT_TIMEOUT_MS) =>
      new Promise<string | null>((resolve) => {
        if (state === "stopped" || state === "failed" || waiting) {
          resolve(null);
          return;
        }
        const timer = setTimeout(() => {
          if (waiting === settle) waiting = null;
          resolve(null);
        }, timeoutMs);
        const settle = (out: string | null): void => {
          clearTimeout(timer);
          resolve(out);
        };
        waiting = settle;
        channel.post(frame);
      }),
  };
}
