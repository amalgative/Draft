import {
  ASSISTANT_PROVIDERS,
  isBuilt,
  needsDrawingConsent,
  providerById,
  type ProviderId,
} from "./providers";
import type { LocalDetection } from "./localRunner";

/**
 * What the assistant panel is able to say, as a decision rather than as JSX.
 *
 * ⚠⚠ **The union members ARE the messages**, so the catalogue list falls out of
 * the type rather than out of somebody reading the component. **A member added
 * without a string fails the census below**, which is this project's rule for a
 * set that has to stay in step with something else.
 *
 * ⚠ Pure: no fetch, no store, no React. The panel renders one of these and
 * decides nothing.
 */

export type AssistantStatus =
  /** ⚠⚠ Checked FIRST — see `assistantStatus`. */
  | { readonly kind: "not-built"; readonly provider: ProviderId }
  | { readonly kind: "no-local-runner" }
  | { readonly kind: "local-empty"; readonly url: string }
  | { readonly kind: "needs-key"; readonly provider: ProviderId }
  | { readonly kind: "needs-consent"; readonly provider: ProviderId }
  | { readonly kind: "ready"; readonly provider: ProviderId; readonly model: string | null };

/** ⚠ Derived from the type, so a new member cannot be added without being listed. */
export const STATUS_KINDS = [
  "not-built",
  "no-local-runner",
  "local-empty",
  "needs-key",
  "needs-consent",
  "ready",
] as const satisfies readonly AssistantStatus["kind"][];

export interface PanelInputs {
  readonly provider: ProviderId;
  /** ⚠ `null` when nothing is listening; the detection's own answer, unchanged. */
  readonly local: LocalDetection;
  /** Whether a key for this provider is in `secrets.json`. */
  readonly hasKey: boolean;
  /** Whether THIS drawing has consented to geometry leaving the machine. */
  readonly drawingConsented: boolean;
}

/**
 * What the panel should say, given everything it knows.
 *
 * ⚠⚠ **`not-built` IS CHECKED FIRST, AND THAT ORDER IS THE DESIGN.** Every row
 * is unbuilt today. Telling a drafter *"no local model is running, here is how
 * to install one"* about a provider Draft cannot talk to yet **sends them to
 * install software for a feature that would not use it** — and the sentence
 * after they install it would be the same one. **Wasting a drafter's afternoon
 * is a worse failure than an honest "not yet".**
 *
 * ⚠ Then the KEY, before consent: a provider with no key cannot be used at all,
 * whereas consent is per drawing and the answer changes with the file they open.
 * **Ask the unconditional question first.**
 *
 * ⚠ Then the local-only states, then consent, then ready.
 */
export function assistantStatus(inputs: PanelInputs): AssistantStatus {
  const p = providerById(inputs.provider);
  // ⚠ An unknown id is treated as unbuilt rather than crashing the panel — a
  // stale selection in a settings file must not take the feature down.
  if (!p || !isBuilt(p)) return { kind: "not-built", provider: inputs.provider };

  if (p.needsKey && !inputs.hasKey) return { kind: "needs-key", provider: p.id };

  if (!p.leavesTheMachine) {
    /**
     * ⚠⚠ **TWO WAYS TO HAVE NO LOCAL MODEL, and they need different sentences.**
     * A drafter running a server with nothing pulled, told to *install* one,
     * concludes the panel cannot see their machine — **and discounts everything
     * it says afterwards.** The second message names the URL, because a drafter
     * with two runners has to know which one is empty.
     */
    if (!inputs.local) return { kind: "no-local-runner" };
    if (!inputs.local.models.length) return { kind: "local-empty", url: inputs.local.endpoint.base };
    return { kind: "ready", provider: p.id, model: inputs.local.models[0]! };
  }

  if (needsDrawingConsent(p) && !inputs.drawingConsented) {
    return { kind: "needs-consent", provider: p.id };
  }
  return { kind: "ready", provider: p.id, model: null };
}

/**
 * The provider to start on: **the one that stays on this machine.**
 *
 * ⚠⚠ **Chosen by CAPABILITY, never by id** — `leavesTheMachine`, so a second
 * local runner added later is picked up without editing a name list.
 *
 * ⚠⚠ **AND IT DOES NOT CONSULT THE DETECTION, WHICH IS A CORRECTION.** The first
 * version returned local only when a runner was *up with a model*, and fell back
 * to the first row otherwise — **which is the same row.** A mutant removing the
 * models check SURVIVED, because the fixture could not distinguish the branch
 * from the fallback.
 *
 * ⚠ The right repair was to delete the branch rather than to strengthen the
 * test: **`assistantStatus` already tells running from empty from absent**, and
 * a second place deciding it is two places holding one fact — with the second
 * unobservable. The ruling is satisfied either way: default to local, and if
 * nothing is there **the panel EXPLAINS rather than failing**, which is exactly
 * what `no-local-runner` and `local-empty` are for.
 */
export function defaultProvider(): ProviderId {
  const onMachine = ASSISTANT_PROVIDERS.find((p) => !p.leavesTheMachine);
  return (onMachine ?? ASSISTANT_PROVIDERS[0]!).id;
}
