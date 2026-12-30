import { parseProposal } from "./proposal";
import type { AskResult, CloudAskRefusal } from "./askRefusal";
import type { FetchLike } from "./localRunner";
import type { AskAttachment } from "./providers";

/**
 * Asking a provider that is NOT on this machine.
 *
 * ⚠⚠ **THE VENDOR-SPECIFIC PART IS A TABLE ROW, EXACTLY AS `providers.ts`
 * INTENDED.** That file's header says the table came before the first row *"so
 * a local provider written as a special case and generalised later"* could not
 * shape three cloud rows after itself. **This is the same argument one floor
 * down**: the URL, the headers and the response shape differ per vendor and
 * NOTHING ELSE DOES, so everything else is written once and gated once.
 *
 * ⚠⚠ **THE KEY NEVER LEAVES THIS FUNCTION IN ANY DIRECTION BUT THE HEADER.** It
 * is not logged, not put in the URL, and — the one that would actually happen —
 * **not copied into a refusal's `detail`.** A vendor's error body is discarded
 * unread for that reason: it is the only string on this path that a provider
 * chose, and a provider that echoes the credential it rejected would put it in
 * Draft's command log. `cloudAsk.test.ts` asserts no refusal carries it.
 *
 * ⚠⚠ **NOTHING HERE MAKES A LIVE REQUEST IN THE SUITE, AND THAT IS A LIMIT ON
 * EVERY CASE BELOW IT.** `FetchLike` is injected, the fixtures were written by
 * hand from the vendors' published request and response shapes, and **no key
 * exists anywhere in this repository.** So the suite proves what Draft SENDS and
 * what it MAKES OF what comes back; it cannot prove that a real endpoint accepts
 * the former or produces the latter. See `claudeProvider.ts` for the list of
 * questions that stays open until somebody with a key runs it once.
 */

/**
 * ⚠ The same reasoning as `ASK_TIMEOUT_MS`, at a different number: a hosted
 * model answers in seconds rather than the minutes a laptop takes, and a drafter
 * waiting two minutes on a cloud call is waiting on a request that has already
 * failed in some way the transport did not report.
 */
export const CLOUD_ASK_TIMEOUT_MS = 60_000;

/**
 * What differs between one vendor and the next, and nothing else.
 *
 * ⚠ Every member is REQUIRED except `stopIn`, which is optional because a
 * vendor that does not report a stop reason has none to read — **not** because a
 * row may skip it. `claudeProvider.ts` supplies one.
 */
export interface CloudSpec {
  /** ⚠ For diagnosis only. The provider id lives on the table row, not here. */
  readonly name: string;
  /**
   * ⚠⚠ **A CONSTANT, never assembled from the key.** A credential in a query
   * string is in every proxy log between here and the vendor.
   */
  readonly url: string;
  /** ⚠ The ONE place the key is allowed to appear. */
  headers(key: string): Record<string, string>;
  body(system: string, question: string, attachments?: readonly AskAttachment[]): unknown;
  /**
   * The assistant's text out of this vendor's response shape, or `null`.
   *
   * ⚠ Every element checked, as `contentIn` and `modelsIn` already are — this is
   * a process Draft did not start.
   */
  textIn(body: unknown): string | null;
  /**
   * Why the vendor says it stopped, when it says so.
   *
   * ⚠⚠ **BOTH ANSWERS ARE HTTP 200 WITH A WELL-FORMED BODY**, which is why they
   * cannot be read off the transport. Without this, a safety decline reads as
   * `no-content` and a capped answer reads as `not-json` — **each blaming the
   * wrong party for something that was reported plainly in the response.**
   */
  stopIn?(body: unknown): "declined" | "truncated" | null;
}

/**
 * What an HTTP status means to a drafter.
 *
 * ⚠⚠ **THE WHOLE REASON `FetchLike` GREW A `status`.** `ok: false` collapses a
 * wrong key, a rate limit and an outage into one word, and the remedies are
 * *fix your key*, *wait*, and *wait*, in that order of how annoyed you should
 * be. **A drafter told `unreachable` about a 401 goes and checks their network**,
 * which is the one part that demonstrably works.
 *
 * ⚠ `undefined` is a real case, not a defensive one: `status` is optional on
 * `FetchLike` and a caller that does not supply it gets the honest answer —
 * *something failed and Draft does not know what* — rather than a guess.
 */
export function httpRefusal(status: number | undefined): CloudAskRefusal {
  if (status === undefined) return "offline";
  if (status === 401 || status === 403) return "bad-key";
  if (status === 404) return "not-found";
  if (status === 429) return "rate-limited";
  // ⚠ 529 is inside this range. It is a vendor's own overloaded code and needs
  // no special case, which is the argument for a RANGE rather than a list: a
  // status nobody here has seen still lands somewhere defensible.
  if (status >= 500) return "provider-down";
  // ⚠ 400 and 413 and anything else in the 4xx band: the REQUEST was refused,
  // which is Draft's fault rather than the drafter's, and the word says so.
  if (status >= 400) return "rejected";
  /**
   * ⚠⚠ **A NON-OK STATUS BELOW 400 IS NOT SUPPOSED TO EXIST**, and answering
   * `offline` is deliberate rather than lazy: a redirect that `fetch` did not
   * follow, or a fake that set `ok: false` beside a 200, is a transport that did
   * not deliver. **Naming it `rejected` would blame the request for something
   * the request may not have done.**
   */
  return "offline";
}

/**
 * ⚠⚠ **EVERY CLOUD CODE, PLUS EXACTLY THE TWO THAT ARE NOT ABOUT THE
 * TRANSPORT** — and `unreachable` is deliberately NOT among them. A model
 * answering with prose, or with nothing, is the same event wherever it runs, so
 * the local row's words for those two are reused rather than duplicated. **A
 * plain `AskRefusal` here would have let this file answer `unreachable`**, which
 * is the one word the split above exists to stop it saying.
 */
type CloudProducible = CloudAskRefusal | "no-content" | "not-json";

const no = (refusal: CloudProducible, detail: string | null = null): AskResult => ({
  ok: false,
  refusal,
  detail,
});

/** Normalize an OpenAI-compatible base URL into its `/chat/completions` endpoint. */
export function normalizeOpenAiChatUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) return clean;
  if (clean.endsWith("/v1")) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}

/**
 * Ask a cloud provider, and come back with a proposal or a refusal. **Never
 * throws**, for `askLocal`'s reason: a model failing is an ordinary Tuesday and
 * must not escape into a command's `run`.
 *
 * ⚠⚠ **A MISSING KEY IS ANSWERED WITHOUT TOUCHING THE WIRE**, and the test
 * asserts the fetch was never called. Sending an empty `x-api-key` would get a
 * 401 back and be reported as `bad-key` — *"the key you gave is wrong"* about a
 * key the drafter never gave.
 */
export async function askCloud(
  spec: CloudSpec,
  key: string | null,
  system: string,
  question: string,
  doFetch: FetchLike,
  timeoutMs = CLOUD_ASK_TIMEOUT_MS,
  attachments?: readonly AskAttachment[],
  urlOverride?: string | null,
): Promise<AskResult> {
  if (!key) return no("no-key");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(urlOverride || spec.url, {
      signal: controller.signal,
      method: "POST",
      headers: spec.headers(key),
      body: JSON.stringify(spec.body(system, question, attachments)),
    });
    /**
     * ⚠⚠ **THE ERROR BODY IS NOT READ, AND THAT IS THE SECURITY DECISION ON
     * THIS PATH.** Every vendor returns a diagnostic sentence with its 4xx, and
     * putting it in `detail` is the obvious kindness — **but it is the one
     * string here a provider chooses, and Draft's command log is scrollable.**
     * The status already says which of the eight happened; the sentence would
     * add a provider's English to a panel that translates, and a provider that
     * echoed the credential it rejected would put it on screen.
     */
    if (!res.ok) return no(httpRefusal(res.status));

    const body = await res.json();
    // ⚠ BEFORE `textIn`: a declined or capped answer may carry text, and reading
    // it would turn a reported outcome into a parse failure.
    const stop = spec.stopIn?.(body) ?? null;
    if (stop) return no(stop);

    const content = spec.textIn(body);
    if (content === null) return no("no-content");
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      // ⚠ The model's own words, as `askLocal` does it — a drafter reading "it
      // said this instead" can judge whether the model understood them. ⚠ This
      // is model-authored text and cannot contain the key: the key was never in
      // anything sent to the model.
      return no("not-json", content.slice(0, 200));
    }
    return parseProposal(parsed);
  } catch {
    /**
     * ⚠ `offline` rather than `unreachable`: no network, DNS, TLS, or the
     * timeout above firing. **The request did not complete**, which is a
     * different sentence from any of the seven where it did.
     */
    return no("offline");
  } finally {
    clearTimeout(timer);
  }
}
