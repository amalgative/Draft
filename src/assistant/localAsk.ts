import { commandEffect, isAiProposableEffect } from "../commands/commandEffect";
import { registry } from "../commands/registryCore";
import { compactNodeCatalogue } from "../engine/graph/llmReference";
import type { FetchLike, LocalRunner } from "./localRunner";
import type { AskAttachment } from "./providers";
import { parseProposal } from "./proposal";
import type { AskResult } from "./askRefusal";

/**
 * Asking a local model for a proposal.
 *
 * The model sends back JSON; `parseProposal` and `CommandEffect` decide what
 * may run. Nothing leaves the machine (`leavesTheMachine: false`).
 */

export const ASK_TIMEOUT_MS = 120_000;

/**
 * Built live from the registry: all non-restricted commands tagged with their
 * effect class (`[read]`, `[view]`, `[drawing]`, `[confirm]`).
 */
export function commandCatalogue(): string {
  return registry
    .all()
    .filter((c) => isAiProposableEffect(commandEffect(c)))
    .map((c) => {
      const eff = commandEffect(c);
      const shortAliases = c.aliases.slice(0, 2).join(", ");
      return `[${eff}] ${c.id} (${shortAliases})`;
    })
    .sort()
    .join("\n");
}

/** ASCII and terse: read by a model, not a person. */
export function systemPrompt(drawingContext?: string): string {
  const base = [
    "You drive a CAD program by naming its commands.",
    "Answer ONLY with JSON: {\"commands\":[{\"id\":\"...\",\"answers\":[\"...\"]}],\"note\":\"...\",\"continue\":false,\"inspectViewport\":false}",
    "Each answer is one reply to one prompt, in order, as the user would type it.",
    "A point is x,y. An empty string ends a command that repeats.",
    "Effect tags: [read]=inspect only, [view]=camera/panel/selection, [drawing]=undoable edit, [confirm]=disk/settings/history (prompts user first).",
    "Set \"continue\":true with [read] commands to inspect outputs; add \"inspectViewport\":true (with [read]/[view]) to receive a viewport snapshot before acting.",
    "Edit the Node Graph via graph.nodeText (or component graph via graph.componentText: [name, .graph.txt]) using: id = type(param: val, in: other.out) @ x,y [group:Name] [locked]. Preserve [locked] nodes unchanged.",
    "Bake bim* graph nodes into native BIM elements via graph.bakeBim. Edit PBR shader graphs via material.shaderGraph: [materialName, .shader.txt|JSON|templateId].",
    "Use only these commands:",
    commandCatalogue(),
    "",
    "[Node types]",
    compactNodeCatalogue(),
  ].join("\n");
  return drawingContext ? `${base}\n\n[Drawing context]\n${drawingContext}` : base;
}

/** The body for whichever wire this runner speaks. */
export function chatBody(
  runner: LocalRunner,
  model: string,
  question: string,
  drawingContext?: string,
  attachments?: readonly AskAttachment[],
): unknown {
  const hasImages = attachments !== undefined && attachments.length > 0;
  const userMessage =
    !hasImages
      ? { role: "user", content: question }
      : runner.endpoint.dialect === "ollama"
        ? {
            role: "user",
            content: question,
            images: attachments.map((a) => a.base64),
          }
        : {
            role: "user",
            content: [
              { type: "text", text: question },
              ...attachments.map((a) => ({
                type: "image_url",
                image_url: { url: `data:${a.mimeType};base64,${a.base64}` },
              })),
            ],
          };

  const messages = [
    { role: "system", content: systemPrompt(drawingContext) },
    userMessage,
  ];
  return runner.endpoint.dialect === "ollama"
    ? { model, messages, stream: false, format: "json" }
    : { model, messages, stream: false, response_format: { type: "json_object" } };
}

/** Extract assistant text from Ollama or OpenAI-compatible payloads. */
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

export type { AskRefusal, AskResult } from "./askRefusal";

/** Ask a local model, returning a proposal or refusal. Never throws. */
export async function askLocal(
  runner: LocalRunner,
  model: string,
  question: string,
  doFetch: FetchLike,
  timeoutMs = ASK_TIMEOUT_MS,
  drawingContext?: string,
  attachments?: readonly AskAttachment[],
): Promise<AskResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(`${runner.endpoint.base}${runner.endpoint.chat}`, {
      signal: controller.signal,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(chatBody(runner, model, question, drawingContext, attachments)),
    });
    if (!res.ok) return { ok: false, refusal: "unreachable", detail: null };
    const content = contentIn(await res.json());
    if (content === null) return { ok: false, refusal: "no-content", detail: null };
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      return { ok: false, refusal: "not-json", detail: content.slice(0, 200) };
    }
    return parseProposal(parsed);
  } catch {
    return { ok: false, refusal: "unreachable", detail: null };
  } finally {
    clearTimeout(timer);
  }
}
