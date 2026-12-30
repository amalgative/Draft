import { askLocal, systemPrompt, type AskResult } from "./localAsk";
import { askClaude, CLAUDE_PRICING } from "./claudeProvider";
import { askOpenAi } from "./openaiProvider";
import { askGoogle } from "./googleProvider";
import type { FetchLike, LocalRunner } from "./localRunner";
/**
 * §7.3's providers, as DATA — the table before the row.
 *
 * ⚠⚠ **Four were named on 2026-09-06: Claude, a LOCAL option, OpenAI, Google.**
 * That is a provider abstraction rather than a vendor choice, and the shape is
 * `commands/file/importFormats.ts`'s — *"every format IMPORT can read, as
 * DATA"*, a row each with one implementation.
 *
 * ⚠ **The table comes before the first row deliberately.** A local provider
 * written as a special case and generalised later is how three cloud rows end up
 * shaped like the local one.
 *
 * ⚠⚠ **NOTHING HERE ASKS ANYTHING YET, and every row says so rather than being
 * absent.** *Unbuilt is not the same as refused*: a row whose `ask` is missing
 * would read as a provider Draft forgot, and one that returned nothing would
 * read as a model with no opinion.
 *
 * ⚠⚠ **ONE ROW OF FOUR CAN BE EXERCISED HERE, AND THAT IS A LIMIT ON EVERY TEST
 * BELOW IT.** `local` needs no key, no account and no egress; **`claude`,
 * `openai` and `google` cannot be driven in this sandbox at all.** So a green
 * suite is *one witness*, and a behaviour that holds because the local row
 * happens to work that way is indistinguishable here from one that holds
 * because the design is right.
 *
 * ⚠ **The practical rule that follows:** every invariant is stated against
 * `AssistantProvider`'s FIELDS rather than against a row — `leavesTheMachine`,
 * `needsKey`, `pricing` — **so a cloud row landing later is checked by the same
 * assertions rather than by new ones written to fit it.** *A case that cannot
 * distinguish two hypotheses does not weakly support either.*
 */

export type ProviderId = "local" | "claude" | "openai" | "google";

/**
 * A vendor's published prices, and WHEN they were read.
 *
 * ⚠⚠ **A hardcoded constant that tracks something a third party changes is a
 * MEASUREMENT, not a value** (the PM, 2026-09-06) — and this repo's rule for a
 * measurement is that it carries its date. **Prices, model names, context
 * limits and rate caps are all in that class**, which is why `model` lives here
 * beside the numbers rather than in the row above.
 *
 * ⚠ It was ruled that the panel shows a running cost per drawing. **A cost display
 * silently using last year's prices is worse than none**, so the wording says
 * *estimate* and the date is shown with it.
 */
export interface Pricing {
  readonly model: string;
  readonly inputPerMillionTokens: number;
  readonly outputPerMillionTokens: number;
  readonly currency: "USD";
  /** ⚠ ISO date the figures above were read from the vendor's own page. */
  readonly pricedOn: string;
}

export interface AssistantProvider {
  readonly id: ProviderId;
  /** ⚠ Local is the only false. A key lives in `secrets.json` (a plain file, accepted by decision). */
  readonly needsKey: boolean;
  /**
   * Whether asking this provider sends the drawing off the machine.
   *
   * ⚠⚠ **A PROPERTY, NEVER `id === "local"`.** The consent gate reads this, and
   * an id list is a thing to forget to update — **forgetting it in the granting
   * direction sends a drawing somewhere nobody agreed to.** The ruled default is
   * *local if one is running*, so the choice is made by CAPABILITY at runtime
   * and an id list would be wrong the first time somebody adds a second local
   * runner.
   *
   * ⚠ Required by the type, never defaulted: **a field that defaults to `false`
   * when unset is a provider that silently claims to send nothing.**
   */
  readonly leavesTheMachine: boolean;
  /**
   * ⚠⚠ **`null` means the prices have not been READ, not that it is free.**
   * Local is free and says so with `FREE`. A cloud row with `null` cannot have
   * its cost displayed, and the panel must say *unknown* rather than guess —
   * inventing a plausible figure is how an illustrative number becomes a fact.
   */
  readonly pricing: Pricing | typeof FREE | null;
  /**
   * How this provider is asked, or `null` when it cannot be.
   *
   * ⚠⚠ **`built` USED TO BE A SEPARATE BOOLEAN, and it could lie.** A row could
   * declare itself built while nothing connected it to an implementation — so
   * the flag was a claim rather than a fact. **It is derived now (`isBuilt`),
   * which makes the vacuity guard measure the thing it is about.**
   */
  readonly ask: ProviderAsk | null;
}

/**
 * ⚠ ONE signature for four providers, and some fields are unused by some rows:
 * a local row wants `runner` and `model`, a cloud row wants `key`. **A shape per
 * provider would put the branch in the caller**, which is the thing the table
 * exists to avoid.
 */
/** An image/sketch/viewport snapshot attached to an assistant question. */
export interface AskAttachment {
  readonly id: string;
  readonly name: string;
  readonly mimeType: "image/png" | "image/jpeg" | "image/webp";
  /** Raw base64 payload without the `data:...;base64,` prefix. */
  readonly base64: string;
}

export interface AskIo {
  readonly runner: LocalRunner | null;
  readonly model: string | null;
  readonly key: string | null;
  readonly fetch: FetchLike;
  readonly drawingContext?: string;
  readonly attachments?: readonly AskAttachment[];
  readonly modelOverride?: string | null;
  readonly customBaseUrl?: string | null;
}

export type ProviderAsk = (question: string, io: AskIo) => Promise<AskResult>;

/** Whether this provider can actually be asked. ⚠ Derived, so it cannot drift. */
export const isBuilt = (p: AssistantProvider): boolean => p.ask !== null;

/** ⚠ Distinct from `null`: this provider costs nothing, rather than costing an unknown amount. */
export const FREE = "free" as const;

/**
 * ⚠⚠ **Every price is `null` on purpose.** Filling them in from memory would
 * put four invented figures into a display requested to show real money — and
 * this project has already watched an illustrative number become a fact two
 * hops later. **A row's prices are entered from the vendor's page WITH the date
 * they were read, at the same time as its `ask`.**
 */
export const ASSISTANT_PROVIDERS: readonly AssistantProvider[] = [
  {
    id: "local",
    needsKey: false,
    leavesTheMachine: false,
    pricing: FREE,
    /**
     * ⚠⚠ **The first row that can be asked.** It needs a running server and a
     * model name; **absent either, it refuses rather than pretending** — the
     * panel's `no-local-runner` and `local-empty` states are what a drafter is
     * shown, and this is the same answer for a caller that did not check.
     */
    ask: async (question, io) =>
      io.runner && (io.modelOverride || io.model)
        ? await askLocal(
            io.runner,
            io.modelOverride || io.model!,
            question,
            io.fetch,
            undefined,
            io.drawingContext,
            io.attachments,
          )
        : { ok: false, refusal: "unreachable", detail: null },
  },
  {
    id: "claude",
    needsKey: true,
    leavesTheMachine: true,
    /**
     * ⚠⚠ **DATED, AND THE DATE IS WEAKER THAN IT LOOKS.** See `CLAUDE_PRICING`:
     * the figures came from a cached table rather than from the vendor's page,
     * so `pricedOn` is the cache's date. **Nothing renders a price yet**, which
     * is what makes that survivable rather than a number on a screen.
     */
    pricing: CLAUDE_PRICING,
    /**
     * ⚠⚠ **THE SECOND ROW THAT CAN BE ASKED, AND THE FIRST THAT LEAVES THE
     * MACHINE.** It needs a key and nothing else: no server to install, no model
     * to pull. **`askCloud` answers `no-key` without touching the wire** when
     * there is none, which is the same shape as the local row's `unreachable`
     * for a missing runner — a refusal rather than a pretence.
     *
     * ⛔⛔ **BUILT IS NOT THE SAME AS REACHABLE.** A drafter cannot get here
     * today: `defaultProvider()` returns the row that stays on the machine,
     * nothing offers a way to choose another, and `assistantReport` passes
     * `drawingConsented: false` unconditionally because the consent field does
     * not exist in the `.amdr` yet. **So this row's status is `needs-consent`
     * for a consent nothing can grant.** That is three separate missing pieces,
     * and none of them is this function.
     */
    ask: async (question, io) =>
      await askClaude(
        systemPrompt(io.drawingContext),
        question,
        io.key,
        io.fetch,
        io.attachments,
        io.modelOverride,
      ),
  },
  // ⚠ `ask: null` is the honest state: not refused, not forgotten — UNBUILT, and
  // `isBuilt` reads it rather than a flag somebody has to remember to change.
  //
  // ⚠⚠ **LEFT UNBUILT ON PURPOSE RATHER THAN FOR LACK OF TIME.** The seam under
  // `claude` is `cloudAsk.ts` and a row here is a `CloudSpec` — a URL, a header
  // map, a body and a reader. **What is missing is not the code, it is the
  // SHAPE**: writing one from memory is how an invented figure becomes a fact
  // two hops later, and there is no key here to find out with. Each needs its
  // request and response shapes read from the vendor's own published docs, and
  // its prices read from the vendor's own page with the date.
  {
    id: "openai",
    needsKey: true,
    leavesTheMachine: true,
    pricing: null,
    ask: async (question, io) =>
      await askOpenAi(
        systemPrompt(io.drawingContext),
        question,
        io.key,
        io.fetch,
        io.attachments,
        io.modelOverride,
        io.customBaseUrl,
      ),
  },
  {
    id: "google",
    needsKey: true,
    leavesTheMachine: true,
    pricing: null,
    ask: async (question, io) =>
      await askGoogle(
        systemPrompt(io.drawingContext),
        question,
        io.key,
        io.fetch,
        io.attachments,
        io.modelOverride,
      ),
  },
];

export const providerById = (id: string): AssistantProvider | null =>
  ASSISTANT_PROVIDERS.find((p) => p.id === id) ?? null;

/**
 * Whether asking this provider needs the drawing's consent.
 *
 * ⚠⚠ **The PROVIDER is asked first and the drawing second**, and a provider
 * that stays on the machine is not "consent granted" — **there is nothing to
 * consent to.** Modelling it as a granted consent would write a yes into a store
 * that means something else, **and a later switch to a cloud provider would
 * inherit it.**
 */
export const needsDrawingConsent = (p: AssistantProvider): boolean => p.leavesTheMachine;
