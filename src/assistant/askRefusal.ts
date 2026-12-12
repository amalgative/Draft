import type { ParsedProposal } from "./proposal";

/**
 * Why asking a provider did not produce a proposal — the vocabulary EVERY row
 * answers in, rather than the local row's.
 *
 * ⚠⚠ **THIS MOVED OUT OF `localAsk.ts` BECAUSE A CLOUD ROW NEEDS CODES THAT
 * FILE CANNOT HONESTLY OWN.** `localAsk.ts` says in its first line that it is
 * *"asking a LOCAL model"*; `bad-key` and `rate-limited` are not things a
 * loopback runner produces, and declaring them there would have made the file's
 * own heading wrong. **`localAsk.ts` re-exports both names**, so every existing
 * importer is unchanged and there is one union rather than two.
 *
 * ⚠⚠ **THE CODE REACHES A DRAFTER UNTRANSLATED**, through
 * `assistant.refuse.ask` — *"{provider} could not answer ({reason})."* Nothing
 * keys or counts these, so adding one costs no catalogue entry; **the price is
 * that the word itself is the sentence**, and a code that reads as a diagnosis
 * of the wrong thing is a lie a drafter acts on. That is the whole argument for
 * the split below.
 */

/**
 * The local row's three. ⚠ Kept as a named half so the union's two halves can
 * be told apart by a reader and by a test.
 */
export type LocalAskRefusal =
  /** The server did not answer, or answered with something that is not 200. */
  | "unreachable"
  | "no-content"
  | "not-json";

/**
 * What a request over the public internet can fail as.
 *
 * ⚠⚠ **THE POINT OF THIS SPLIT IS THAT `unreachable` IS A LIE FOR SEVEN OF
 * THEM.** A rejected key, a rate limit and a 500 are all *"the server answered,
 * and here is what it said"* — **and a drafter told their machine could not
 * reach the provider goes and checks their network**, which is the one thing
 * that is working. The local row can collapse them because the only server it
 * talks to is on this machine and a non-200 from it really is "not there".
 *
 * ⚠ `no-content` and `not-json` are deliberately NOT repeated here: a model
 * answering with prose instead of JSON is the same event wherever it runs, and
 * two codes for it would make the panel's sentence depend on the provider.
 */
export type CloudAskRefusal =
  /**
   * ⚠⚠ **NOTHING WAS SENT.** Distinct from every code below it, which all mean
   * a request was made. The panel's `needs-key` state is supposed to catch this
   * first; this is the answer for a caller that did not look.
   */
  | "no-key"
  /** ⚠ 401 and 403 together: the key is refused, or it is refused for this model. */
  | "bad-key"
  /** 404 — the model id or the path is wrong. ⚠ OURS to fix, not the drafter's. */
  | "not-found"
  /** 400 and 413 — the request itself was refused. ⚠ Also ours. */
  | "rejected"
  /** 429 — too many, or out of quota. ⚠ Waiting is the drafter's remedy. */
  | "rate-limited"
  /** 5xx, including 529 overloaded. ⚠ Theirs; waiting is again the remedy. */
  | "provider-down"
  /**
   * ⚠⚠ The request never completed: no network, DNS, TLS, or the timeout fired.
   * **This is what `unreachable` actually means**, and giving it its own word is
   * what stops the other seven from borrowing it.
   */
  | "offline"
  /**
   * ⚠⚠ **HTTP 200 AND NO ANSWER.** A safety decline is not an error anywhere in
   * the transport — the status is 200 and the body is well formed — so without
   * this it reads as `no-content`, which says the provider returned nothing when
   * it returned a decision.
   */
  | "declined"
  /**
   * ⚠⚠ **HTTP 200 AND HALF A PROPOSAL.** An answer cut off at the output cap is
   * JSON that stops mid-string; `JSON.parse` throws and it reads as `not-json`,
   * which blames the model for ignoring the format instruction it obeyed.
   */
  | "truncated";

export type AskRefusal = LocalAskRefusal | CloudAskRefusal;

/**
 * ⚠⚠ **DECLARED, so a member added to either half without being listed fails.**
 * `panelState.ts`'s `STATUS_KINDS` is the same device for the same reason: a set
 * that has to stay in step with something else needs one place that enumerates
 * it, or the two drift with nothing to say so.
 */
export const ASK_REFUSALS = [
  "unreachable",
  "no-content",
  "not-json",
  "no-key",
  "bad-key",
  "not-found",
  "rejected",
  "rate-limited",
  "provider-down",
  "offline",
  "declined",
  "truncated",
] as const satisfies readonly AskRefusal[];

export type AskResult =
  | ParsedProposal
  | { readonly ok: false; readonly refusal: AskRefusal; readonly detail: string | null };
