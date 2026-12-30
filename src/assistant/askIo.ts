import { keyFor } from "./keyStore";
import { providerById, type AskAttachment, type AskIo, type ProviderId } from "./providers";
import type { FetchLike, LocalRunner } from "./localRunner";

/**
 * Building the `AskIo` a provider is asked with — the one place a key is put
 * into one.
 *
 * ⛔⛔ **THIS EXISTS BECAUSE THE ONLY CALLER WAS PASSING `key: null`.** Measured
 * 2026-09-19: `commands/settings/assistantCommand.ts` was the sole site that
 * ever constructed an `AskIo`, and it wrote `key: null` unconditionally. **The
 * store was written, the store was read by `hasKey`, the panel said a key was
 * held — and the value went nowhere.** *A producer is not a consumer*: every
 * half of the key path existed and the two were never joined, and nothing could
 * see it because no row that wanted a key was built.
 *
 * ⚠⚠ **AND IT COULD NOT SIMPLY BE FIXED IN PLACE.** `keyStore.test.ts` gates
 * that `keyFor` is imported nowhere outside `assistant/` — *"a store a drafter
 * can write and nothing can read out loud is the whole design"* — so the caller
 * could not read the key itself. **The fix is that it stops trying**: it names a
 * provider and gets back the io that provider is asked with, and the key is
 * fetched on this side of the gate and handed straight to `ask`.
 *
 * ⚠ Pure but for the store read. No fetch, no session, no React.
 */

/** Everything the caller knows, which is everything EXCEPT the key. */
export interface AskEnvironment {
  /** ⚠ `null` when nothing is listening; the detection's own answer, unchanged. */
  readonly runner: LocalRunner | null;
  readonly model: string | null;
  readonly fetch: FetchLike;
  readonly drawingContext?: string;
  readonly attachments?: readonly AskAttachment[];
  readonly modelOverride?: string | null;
  readonly customBaseUrl?: string | null;
}

/**
 * The io for asking this provider.
 *
 * ⚠⚠ **A ROW THAT TAKES NO KEY IS GIVEN NO KEY, whatever the store holds.** The
 * gate is `needsKey` on the row rather than *"is there one"* — so a
 * hand-edited `secrets.json` naming `local` cannot put a credential on a
 * request to `127.0.0.1`. **`setKey` already refuses that provider**, which
 * makes this the second of two doors rather than the only one; the store is a
 * file a drafter can edit, and a rule enforced only where Draft writes is a rule
 * about Draft's writes.
 *
 * ⚠ An unknown id gets `null` too, and does not throw: a stale selection in a
 * settings file must not take the feature down, which is the same reading
 * `assistantStatus` gives it one floor up.
 */
export function askIoFor(provider: ProviderId, env: AskEnvironment): AskIo {
  const p = providerById(provider);
  return {
    runner: env.runner,
    model: env.model,
    key: p?.needsKey ? keyFor(provider) : null,
    fetch: env.fetch,
    ...(env.drawingContext !== undefined ? { drawingContext: env.drawingContext } : {}),
    ...(env.attachments && env.attachments.length > 0 ? { attachments: env.attachments } : {}),
    ...(env.modelOverride !== undefined ? { modelOverride: env.modelOverride } : {}),
    ...(env.customBaseUrl !== undefined ? { customBaseUrl: env.customBaseUrl } : {}),
  };
}
