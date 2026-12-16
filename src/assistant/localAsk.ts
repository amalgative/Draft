import { registry } from "../commands/registryCore";
import type { FetchLike, LocalRunner } from "./localRunner";
import { PROPOSABLE_PREFIXES, parseProposal } from "./proposal";
// ⚠ Imported as well as re-exported below: a `export type { … } from` does not
// put the name in this file's scope, and `askLocal`'s own return type needs it.
import type { AskResult } from "./askRefusal";

/**
 * Asking a local model for a proposal.
 *
 * ⚠⚠ **The only thing here that is Draft's judgement is the REFUSAL.** What a
 * model sends back is whatever it likes; `parseProposal` decides what may run,
 * and this file's job is to get an answer and hand it over unexamined.
 *
 * ⚠ **Nothing leaves the machine.** The endpoint is `127.0.0.1`, gated as such
 * in `localRunner.ts`, so this is the one provider that needs no drawing
 * consent — and `leavesTheMachine: false` is what says so, not this comment.
 */

/**
 * ⚠ Long, because a model on a laptop is slow and a drafter who asked a question
 * expects to wait. **The probe's timeout is short for the opposite reason: it
 * runs before anyone asked for anything.**
 */
export const ASK_TIMEOUT_MS = 120_000;

/**
 * What the model is told it may do.
 *
 * ⚠⚠ **Built from the REGISTRY, not from a list.** A hand-written prompt naming
 * commands would drift the first time one was renamed — and a model told about a
 * command that no longer exists proposes it, which `parseProposal` then refuses
 * with the drafter left wondering why. **The same argument that makes the
 * registry the vocabulary makes it the prompt.**
 *
 * ⚠ Ids and aliases only. Sending 307 titles would be a translation problem and
 * a token bill for no gain: the model must answer with ids.
 */
export function commandCatalogue(): string {
  return registry
    .all()
    .filter((c) => PROPOSABLE_PREFIXES.some((p) => c.id.startsWith(p)))
    .map((c) => `${c.id} (${c.aliases.join(", ")})`)
    .sort()
    .join("\n");
}

/** ⚠ ASCII and terse: it is read by a model, not by a person. */
export function systemPrompt(drawingContext?: string): string {
  const base = [
    "You drive a CAD program by naming its commands.",
    "Answer ONLY with JSON: {\"commands\":[{\"id\":\"...\",\"answers\":[\"...\"]}],\"note\":\"...\"}",
    "Each answer is one reply to one prompt, in order, as the user would type it.",
    "A point is x,y. An empty string ends a command that repeats.",
    "Use only these commands:",
    commandCatalogue(),
  ].join("\n");
  return drawingContext ? `${base}\n\n[Drawing context]\n${drawingContext}` : base;
}

/** The body for whichever wire this runner speaks. */
export function chatBody(
  runner: LocalRunner,
  model: string,
  question: string,
  drawingContext?: string,
): unknown {
  const messages = [
    { role: "system", content: systemPrompt(drawingContext) },
    { role: "user", content: question },
  ];
  return runner.endpoint.dialect === "ollama"
    ? // ⚠ `stream:false` or the body arrives as newline-delimited fragments and
      // the single `json()` below reads only the first.
      { model, messages, stream: false, format: "json" }
    : { model, messages, stream: false, response_format: { type: "json_object" } };
}

/**
 * The assistant's text out of whichever shape came back.
 *
 * ⚠ Two dialects, every element checked — this is a process Draft did not start.
 */
export function contentIn(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as { message?: unknown; choices?: unknown };
  const direct = (b.message as { content?: unknown } | undefined)?.content;
  if (typeof direct === "string") return direct;
  if (Array.isArray(b.choices)) {
    const first = b.choices[0] as { message?: { content?: unknown } } | undefined;
    const c = first?.message?.content;
    if (typeof c === "string") return c;
  }
  return null;
}

/**
 * ⚠⚠ **RE-EXPORTED, NOT DECLARED HERE ANY MORE.** Both names moved to
 * `askRefusal.ts` when the first cloud row landed: a rejected key and a rate
 * limit are not events a loopback runner produces, and declaring them in a file
 * whose own heading says *"asking a LOCAL model"* would have made the heading
 * wrong. **Every existing importer reads them from here unchanged**, which is
 * the whole reason the re-export exists rather than a sweep of the call sites.
 *
 * ⚠ This file still produces only the three in `LocalAskRefusal`, and
 * `localAsk.test.ts` gates that.
 */
export type { AskRefusal, AskResult } from "./askRefusal";

/**
 * Ask, and come back with a proposal or a refusal. **Never throws.**
 *
 * ⚠⚠ **A model that answers with prose is `not-json`, not a crash.** Small local
 * models ignore a format instruction routinely, and *"it did not answer in the
 * shape asked for"* is an ordinary Tuesday that the drafter should be told about
 * plainly — **not an exception escaping into a command's `run`.**
 */
export async function askLocal(
  runner: LocalRunner,
  model: string,
  question: string,
  doFetch: FetchLike,
  timeoutMs = ASK_TIMEOUT_MS,
  drawingContext?: string,
): Promise<AskResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(`${runner.endpoint.base}${runner.endpoint.chat}`, {
      signal: controller.signal,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(chatBody(runner, model, question, drawingContext)),
    });
    if (!res.ok) return { ok: false, refusal: "unreachable", detail: null };
    const content = contentIn(await res.json());
    if (content === null) return { ok: false, refusal: "no-content", detail: null };
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      // ⚠ The model's own words are the detail: a drafter reading "it said this
      // instead" can judge whether the model understood them.
      return { ok: false, refusal: "not-json", detail: content.slice(0, 200) };
    }
    return parseProposal(parsed);
  } catch {
    return { ok: false, refusal: "unreachable", detail: null };
  } finally {
    clearTimeout(timer);
  }
}
