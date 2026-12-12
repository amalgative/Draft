import type { BridgeDriver } from "./driver";

/**
 * The driver the running app is currently driving through, if any.
 *
 * ⚠⚠ **A module-level holder, because two seams need the SAME instance and they
 * are far apart.** `useMcpBridge` builds the driver and hands it to the socket;
 * the shell's `onEcho` has to notify that same object, and `onEcho` lives inside
 * a document factory with no route to the hook's closure. Passing it through
 * would mean threading a bridge object through the document factory, which is
 * the UI depending on the bridge to open a drawing.
 *
 * ⚠ **Null is the ordinary state.** Most sessions never turn the bridge on, and
 * every function here is a no-op when it is null — a tap that threw or logged
 * when nothing was listening would make the common case the noisy one.
 */
let live: BridgeDriver | null = null;

/** Install (or clear) the driver every bridge call runs through. */
export function setLiveDriver(driver: BridgeDriver | null): void {
  live = driver;
}

export function liveDriver(): BridgeDriver | null {
  return live;
}

/**
 * What a command SAID, on its way to the command log.
 *
 * ⚠⚠ **This is the second seam, and leaving it out is worse than leaving out
 * the socket.** `BridgeDriver.note` carries the comment *"the app calls this
 * from its own `onEcho`"* — a call nobody made until now. **A bridge that
 * connects without this attributes nothing: every command's output goes to the
 * log and the run that caused it reports empty**, which is harder to diagnose
 * than a bridge that does not connect at all, because it looks like it works.
 *
 * ⚠ `prompt` and `input` are dropped by the driver rather than here — a prompt
 * is already reported structurally as `pendingPrompt`, and an input is the
 * drafter's own keystrokes. That decision stays in one place.
 */
export function noteBridgeEcho(text: string, kind: "prompt" | "input" | "info" | "error"): void {
  live?.note(text, kind);
}
