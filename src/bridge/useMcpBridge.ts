import { useEffect } from "react";
import { historyFor } from "../engine/commands/historyFor";
import { isShellDrawing } from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import type { CommandSession } from "../commands/session";
import type { Drawing } from "../engine/scene/drawing";
import { BridgeDriver } from "./driver";
import { revokeClient } from "./geometry";
import { setLiveDriver } from "./live";
import { noteConnection } from "./connection";
import { startBridge, stopBridge } from "./socket";
import { bridgeAvailable } from "./availability";
import { captureLargestViewportSnapshot } from "../assistant/viewportCapture";

/**
 * Dial the MCP bridge when the drafter has set an endpoint (§Phase 6).
 *
 * ⚠⚠ **THIS DID NOT EXIST AND THE SWITCH REPORTED SUCCESS WITHOUT IT.**
 * `MCPBRIDGE` stored a URL, echoed *"AI bridge on"*, and nothing anywhere called
 * `startBridge` — the transport, the frames, the protocol, the consent store and
 * the server were all real and correct with no wire between the setting and the
 * socket. **A switch that turns nothing on is worse than an absent feature: it
 * is a feature that reports success.**
 *
 * ⚠ A HOOK rather than an effect inside `App.tsx`, so the call site there is one
 * line in the most contended file in the repo and the logic is somewhere a
 * reader can find it.
 */
export function useMcpBridge(active: { readonly drawing: Drawing; readonly session: CommandSession }): void {
  const url = useSettingsStore((s) => s.drafting.mcpBridgeUrl);
  const { drawing, session } = active;

  /**
   * ⚠⚠ **CONSENT DOES NOT OUTLIVE THE ENDPOINT IT WAS GRANTED TO.**
   *
   * Measured 2026-09-06: nothing cleared `approved` when the bridge stopped, so
   * a drafter who turned it off and later back on **silently re-granted every
   * drawing they had ever approved** — believing they had granted it once, for a
   * session that ended. A wrong belief the app created.
   *
   * ⚠⚠ **And consent is keyed on the ENDPOINT, not on a client.** See
   * `connection.ts`: `connectionId` is the address the drafter typed and not an
   * identity anybody verified — **so approvals would transfer to whatever
   * occupies that address next.** A different AI client started later on the
   * same port would inherit them without asking. **This effect is why that
   * cannot happen, and it is the reason to keep it: it is not tidiness.**
   *
   * ⚠⚠ **ITS OWN EFFECT, ON `[url]` ALONE, AND THAT IS THE WHOLE DESIGN.** The
   * effect below depends on the DOCUMENT as well, so revoking in its cleanup
   * would silently revoke every time a drafter switched tabs — a worse defect
   * than the one being fixed, presenting as the feature randomly forgetting,
   * which nobody would connect to tab switching for a long time.
   *
   * ⚠ A ref holding the previous URL was the other option and is worse: React
   * double-invokes effects in strict mode, and a ref comparison would revoke on
   * the first mount.
   */
  useEffect(() => {
    if (!url) return;
    // ⚠ The cleanup captures THIS url, so when the endpoint changes it revokes
    // the one being left rather than the one arriving.
    return () => revokeClient(url);
  }, [url]);

  useEffect(() => {
    /**
     * ⚠ One driver per SESSION, rebuilt when the document changes. A driver
     * holds the runs it is collecting for, and `documents.ts` is explicit that a
     * drawing and its session must not come apart — a driver outliving its
     * session would answer `draft_undo_run` against a history that had moved on.
     */
    const driver = new BridgeDriver(session);
    setLiveDriver(driver);

    // ⚠ `bridgeAvailable()` here as well as in `startBridge`, so a browser does
    // not even build the context for a dial that is refused (`availability.ts`).
    if (url && bridgeAvailable()) {
      startBridge(url, () => ({
        session,
        driver,
        availability: {
          drawing,
          canUndo: historyFor(drawing).canUndo(),
          canRedo: historyFor(drawing).canRedo(),
          /**
           * ⚠ ALWAYS NULL, and that is a limitation rather than a value.
           * §16.13's subobject selection lives in the drawing view's own state
           * and never reaches the store, so this hook cannot read it. A
           * subobject command therefore reports unavailable over the bridge even
           * when the drafter has one selected. **Stated here rather than
           * discovered: it is a wrong ANSWER, not a missing feature.**
           */
          subobject: null,
        },
        isShell: isShellDrawing(drawing),
        /**
         * ⚠⚠ The endpoint the drafter typed, and `connection.ts` is explicit
         * that this is NOT an identity anybody verified. Consent is keyed on it
         * because it is the only thing that distinguishes one client from
         * another here, not because it authenticates one.
         */
        connectionId: url,
        captureViewport: () => captureLargestViewportSnapshot(),
      }));
    }

    return () => {
      setLiveDriver(null);
      /**
       * ⚠ Always, even when `url` was empty: the effect may be tearing down
       * BECAUSE the drafter cleared it, and the socket opened by the previous
       * run is the one that has to close.
       *
       * ⚠⚠ **HANDLED, not voided.** A React cleanup cannot be async, so this is
       * a promise nobody awaits — and `stopBridge` awaits the last frame, which
       * rejects if a frame handler threw. **Voiding it would put an unhandled
       * rejection in a WebView, which is precisely where nobody sees one.**
       * `floatingPromises.test.ts` exists for this and it caught it.
       *
       * ⚠ The catch RECORDS rather than swallows: a teardown that could not
       * drain is a fact about the connection, and `connectionRecord()` is where
       * a drafter's own data about that connection already lives. Silence here
       * would be the guard satisfied and the information lost.
       */
      stopBridge().catch(() => {
        noteConnection({ connectionId: url || "(none)", kind: "closed", reason: "bad-frame" });
      });
    };
  }, [url, drawing, session]);
}
