import { pluginConsentLoad, pluginConsentSave } from "../ipc/commands";
import { loadConsent, onConsentChanged, serializeConsent } from "./pluginConsent";

/**
 * The file behind the plugin approvals — the IO half, kept away from the rule.
 *
 * ⚠⚠ **It was ruled that approvals PERSIST (2026-09-06)**, on the argument that
 * the hash key is what makes persistence safe: an approval cannot outlive the
 * code it was granted to. **The alternative — asking every launch — is the
 * pattern that trains a drafter to click through, and then the one prompt that
 * matters is dismissed the same way.**
 *
 * ⚠ Separate from `pluginConsent.ts` because everything here is behind
 * `hasTauri()`, and this repo has shipped an unclosable app through exactly that
 * gap. **The rule is testable; this is a dozen lines of wiring over it.**
 */

/**
 * ⚠⚠ **A FAILED SAVE IS NOT SYMMETRICAL, which is why it is remembered.**
 *
 * A failed save after an APPROVE loses a grant — the plugin works this session
 * and asks again next launch, which is the harmless direction. **A failed save
 * after a REVOKE leaves the old approval on disk, so the plugin the drafter just
 * cut off comes back at the next launch.** That is a withdrawal that did not
 * happen, and it must not be silent: `AIACCESS` reads this so the drafter can be
 * told their revoke is only good for this session.
 */
let failed = false;

/** Whether the last write to the approvals file failed. ⚠ See above — not symmetric. */
export const consentPersistFailed = (): boolean => failed;

/** ⚠ For tests, and after a later write succeeds. */
export function clearConsentPersistFailure(): void {
  failed = false;
}

/**
 * Read the approvals file and install the sink that keeps it current.
 *
 * ⚠ Awaited before the first render alongside the settings, so no plugin can be
 * running while the table is still arriving. **A late load would be safe rather
 * than dangerous — an empty table refuses everything — but "safe" here would
 * mean a plugin refused for a reason the drafter cannot see.**
 */
export async function startPluginConsent(): Promise<number> {
  let json: string | null = null;
  try {
    json = await pluginConsentLoad();
  } catch {
    // ⚠ A file that cannot be READ grants nothing, exactly as one that cannot be
    // parsed grants nothing. It is not a persist failure: nothing was lost.
    json = null;
  }
  const taken = loadConsent(json);
  onConsentChanged(scheduleWrite);
  return taken;
}

/**
 * Write the current approvals.
 *
 * ⚠⚠ **CHAINED, because two writes in flight at once can land out of order and
 * leave the older state on disk** — the file would then hold an approval the
 * drafter had already revoked. **This was written first as a bare `async`
 * function with a comment claiming it could not happen, and a test showed two
 * overlapping writes carrying different tables within one tick.** A rationale is
 * not a measurement.
 *
 * ⚠ `serializeConsent()` is called inside the queued turn rather than at the
 * call, so a write that waits its turn writes what is true when it runs and not
 * what was true when it was asked for.
 */
let queue: Promise<void> = Promise.resolve();

/**
 * ⚠ Returns nothing, and the queue holds the promise rather than a caller
 * dropping it. The sink fires from a synchronous approval, so a `void write()`
 * there would be a floating promise — and `tools/floatingPromises.test.ts` is
 * explicit that its annotated counter may only go down, so the answer is to not
 * float one rather than to claim it is safe.
 */
function scheduleWrite(): void {
  queue = queue.then(async () => {
    try {
      await pluginConsentSave(serializeConsent());
      failed = false;
    } catch {
      failed = true;
    }
  });
}

/** ⚠ Exposed for the test that proves a rejected save is REMEMBERED, not swallowed. */
export function writeConsentNow(): Promise<void> {
  scheduleWrite();
  return queue;
}
