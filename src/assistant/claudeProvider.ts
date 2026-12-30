import { hasTauri } from "../ipc/commands";
import { askCloud, type CloudSpec } from "./cloudAsk";
import type { AskResult } from "./askRefusal";
import type { FetchLike } from "./localRunner";
import type { AskAttachment, Pricing } from "./providers";

/**
 * The `claude` row: the first provider that is not on this machine.
 *
 * ⚠⚠ **NOT ONE LINE OF THIS WAS EXERCISED AGAINST THE REAL ENDPOINT, AND THAT
 * IS THE CEILING ON EVERY TEST BESIDE IT.** No key exists in this repository or
 * in the session that wrote the file; the fixtures in `claudeProvider.test.ts`
 * were typed by hand from the vendor's published request and response shapes.
 * **So the suite settles what Draft sends and what Draft makes of what comes
 * back. It settles nothing about what the endpoint does with either.**
 *
 * ⚠⚠ **What stays open until somebody with a key runs it once**, written down
 * because an unlisted unknown is one nobody goes and closes:
 *   1. Whether the endpoint ACCEPTS this body — a rejected field is a 400, and
 *      `rejected` is the code, but only a live call produces it.
 *   2. Whether a model told *answer only with JSON* in a system prompt actually
 *      does, or wraps it in a fence. **`not-json` is the honest refusal either
 *      way**; whether it fires on the first real question is unmeasured.
 *   3. Whether `stop_reason` carries the two values read below in practice.
 *   4. Whether the prices are current. They are a MEASUREMENT and the date says
 *      when — see `CLAUDE_PRICING`.
 * **None of the four can be closed by writing more tests**, which is why they
 * are a list rather than a backlog.
 *
 * ⚠ **This talks to the wire through `FetchLike` rather than a vendor SDK**, and
 * that is a departure from the vendor's own advice worth stating. Three reasons,
 * all of them this repository's: `AskIo.fetch` is the seam the local row already
 * uses and a second HTTP path would be a second thing to gate; the suite drives
 * every outcome through it with no server; and an SDK would put a bundled
 * dependency between Draft and the only egress it has, which is the connection a
 * drafter asking *"what does Draft talk to"* is owed a short answer about.
 */

/**
 * ⚠ A CONSTANT, never built from the key — see `CloudSpec.url`. The path is the
 * vendor's and is versioned by the header below rather than by itself.
 */
export const CLAUDE_URL = "https://api.anthropic.com/v1/messages";

/**
 * ⚠⚠ **A MEASUREMENT LIKE THE PORTS AND THE PRICES.** It is the vendor's API
 * version, pinned; they change it, and an unpinned request is one whose shape
 * can move under a build that has already shipped.
 */
export const CLAUDE_API_VERSION = "2023-06-01";

/**
 * ⚠⚠ **NOT LOWBALLED, AND THE REASON IS A REFUSAL RATHER THAN A COST.** A
 * proposal is at most twenty commands of JSON and would fit in a fraction of
 * this — **but an answer cut off at the cap is JSON that stops mid-string**, and
 * the drafter gets `truncated` for a question the model answered fine. The cap
 * exists to bound a runaway, not to size the expected answer.
 */
export const CLAUDE_MAX_TOKENS = 16000;

/**
 * ⚠⚠ **A MEASUREMENT, and `providers.ts` says why it lives beside the prices:**
 * a model name is a third party's decision and it dates the way a port does.
 */
export const CLAUDE_MODEL = "claude-opus-5";

/**
 * The published prices, and when they were read.
 *
 * ⛔⛔ **THE PROVENANCE IS WEAKER THAN THE FIELD'S CONTRACT ASKS FOR, AND SAYING
 * SO IS THE POINT.** `Pricing.pricedOn` is documented as *"ISO date the figures
 * above were read from the vendor's own page"*. **These were not read from the
 * page.** They were read from a cached model table carried by the `claude-api`
 * tooling, whose own header states `cached: 2026-06-24` — so the date below is
 * the CACHE's date, which is the earliest date these numbers can honestly claim.
 *
 * ⚠ The figures are $5.00 per million input tokens and $25.00 per million
 * output. **Nothing renders them yet** — there is no cost display — so the
 * exposure today is a stale number sitting in a table rather than a stale number
 * on a drafter's screen. `providers.ts` requires a built row to carry dated
 * prices, and this satisfies that requirement with a worse date than it deserves.
 * **Re-read them from the vendor's page before the cost display lands.**
 */
export const CLAUDE_PRICING: Pricing = {
  model: CLAUDE_MODEL,
  inputPerMillionTokens: 5,
  outputPerMillionTokens: 25,
  currency: "USD",
  pricedOn: "2026-06-24",
};

/**
 * The assistant's text out of the response.
 *
 * ⚠⚠ **EVERY `text` BLOCK, JOINED — not `content[0]`.** The response's `content`
 * is an array of typed blocks and a text block is not guaranteed to be first:
 * with thinking on, which is this model's default, a `thinking` block precedes
 * it. **Reading index 0 would answer `no-content` for a perfectly good
 * proposal**, and would do it only on the requests that thought hardest.
 *
 * ⚠ Every element checked, as `contentIn` and `modelsIn` are: this is a process
 * Draft did not start.
 */
export function claudeTextIn(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const blocks = (body as { content?: unknown }).content;
  if (!Array.isArray(blocks)) return null;
  const parts: string[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== "object") continue;
    const block = b as { type?: unknown; text?: unknown };
    if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  // ⚠ No text BLOCKS and text blocks that are all empty are the same answer:
  // there is nothing to parse. An empty string would reach `JSON.parse` and be
  // reported as `not-json`, which blames the model for saying nothing.
  const joined = parts.join("");
  return joined === "" ? null : joined;
}

/**
 * What the vendor says about why it stopped.
 *
 * ⚠⚠ **BOTH OF THESE ARRIVE AS HTTP 200 WITH A WELL-FORMED BODY**, so neither
 * is visible to the transport. `refusal` is a safety decline — a decision, not a
 * failure — and `max_tokens` is an answer that hit the cap. Read here, they
 * become `declined` and `truncated`; unread, they become `no-content` and
 * `not-json`, which name the wrong party in both cases.
 *
 * ⚠ Every other value — `end_turn`, `tool_use`, `stop_sequence`, `pause_turn`,
 * and anything added after this was written — is `null`: the answer is there and
 * should be parsed. **An unknown stop reason must not become a refusal**, or a
 * value the vendor adds next year takes the feature down.
 */
export function claudeStopIn(body: unknown): "declined" | "truncated" | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const reason = (body as { stop_reason?: unknown }).stop_reason;
  if (reason === "refusal") return "declined";
  if (reason === "max_tokens") return "truncated";
  return null;
}

/**
 * ⚠ The id, lowercase — the same string `providers.ts` already ships as the row
 * key and the same one `AIKEY` takes as a keyword. **Not a display name**: it is
 * read in a diagnosis, and a second spelling of a provider is a second thing
 * that can disagree with the first.
 */
export const CLAUDE_SPEC: CloudSpec = {
  name: "claude",
  url: CLAUDE_URL,
  /**
   * ⚠⚠ **THE KEY GOES IN A HEADER AND NOWHERE ELSE.** `cloudAsk.test.ts`
   * asserts it is absent from the URL and from every refusal.
   */
  headers: (key) => ({
    "content-type": "application/json",
    "x-api-key": key,
    "anthropic-version": CLAUDE_API_VERSION,
    ...(hasTauri() ? {} : { "anthropic-dangerous-direct-browser-access": "true" }),
  }),
  /**
   * ⚠⚠ **THE SMALLEST BODY THE DOCUMENTED SHAPE ALLOWS, DELIBERATELY.** The
   * vendor offers a structured-output setting that would make the JSON a
   * guarantee rather than an instruction, and it is NOT used: **a field shaped
   * wrongly is a 400, and there is no key here to discover that with.** An
   * unverifiable parameter buys a guarantee that might instead be an outage.
   * `not-json` is the honest refusal in the meantime, and it is already built.
   *
   * ⚠ No `thinking` and no `temperature`. The model thinks by default on this
   * family, and the sampling parameters were removed from it — sending one is a
   * 400. **Omitting is what the current shape asks for**, not an oversight.
   */
  body: (system, question, attachments) => ({
    model: CLAUDE_MODEL,
    max_tokens: CLAUDE_MAX_TOKENS,
    system,
    messages: [
      {
        role: "user",
        content:
          attachments && attachments.length > 0
            ? [
                ...attachments.map((a) => ({
                  type: "image",
                  source: { type: "base64", media_type: a.mimeType, data: a.base64 },
                })),
                { type: "text", text: question },
              ]
            : question,
      },
    ],
  }),
  textIn: claudeTextIn,
  stopIn: claudeStopIn,
};

/**
 * ⚠ The row's whole implementation. `providers.ts` supplies the key and the
 * fetch from `AskIo`; the system prompt is `localAsk`'s, built from the
 * registry, **because the vocabulary is the registry and there is not a second
 * one** — a cloud model told about a different set of commands would propose
 * from it and be refused by `parseProposal` for reasons a drafter cannot see.
 */
export const askClaude = (
  system: string,
  question: string,
  key: string | null,
  doFetch: FetchLike,
  attachments?: readonly AskAttachment[],
  modelOverride?: string | null,
): Promise<AskResult> => {
  const model = modelOverride?.trim();
  const spec: CloudSpec = model
    ? {
        ...CLAUDE_SPEC,
        body: (sys, q, att) => ({
          ...(CLAUDE_SPEC.body(sys, q, att) as Record<string, unknown>),
          model,
        }),
      }
    : CLAUDE_SPEC;
  return askCloud(spec, key, system, question, doFetch, undefined, attachments);
};
