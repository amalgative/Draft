import { askCloud, normalizeOpenAiChatUrl, type CloudSpec } from "./cloudAsk";
import type { AskResult } from "./askRefusal";
import type { FetchLike } from "./localRunner";
import type { AskAttachment } from "./providers";

export const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
export const OPENAI_MAX_TOKENS = 8192;
export const OPENAI_MODEL = "gpt-5.2";

/** Extract the assistant's text content from an OpenAI Chat Completions payload. */
export function openaiTextIn(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (!first || typeof first !== "object") return null;
  const msg = (first as { message?: unknown }).message;
  if (!msg || typeof msg !== "object") return null;
  const content = (msg as { content?: unknown }).content;
  if (typeof content !== "string" || content === "") return null;
  return content;
}

/** Map OpenAI finish_reason to Draft's declined/truncated stop outcomes. */
export function openaiStopIn(body: unknown): "declined" | "truncated" | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (!first || typeof first !== "object") return null;
  const reason = (first as { finish_reason?: unknown }).finish_reason;
  if (reason === "content_filter") return "declined";
  if (reason === "length") return "truncated";
  return null;
}

export const OPENAI_SPEC: CloudSpec = {
  name: "openai",
  url: OPENAI_URL,
  headers: (key) => ({
    "content-type": "application/json",
    authorization: "Bearer " + key,
  }),
  body: (system, question, attachments) => ({
    model: OPENAI_MODEL,
    max_completion_tokens: OPENAI_MAX_TOKENS,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content:
          attachments && attachments.length > 0
            ? [
                { type: "text", text: question },
                ...attachments.map((a) => ({
                  type: "image_url",
                  image_url: { url: `data:${a.mimeType};base64,${a.base64}` },
                })),
              ]
            : question,
      },
    ],
  }),
  textIn: openaiTextIn,
  stopIn: openaiStopIn,
};

/** Send a drafting prompt to the OpenAI Chat Completions API using the common cloud boundary. */
export const askOpenAi = (
  system: string,
  question: string,
  key: string | null,
  doFetch: FetchLike,
  attachments?: readonly AskAttachment[],
  modelOverride?: string | null,
  customBaseUrl?: string | null,
): Promise<AskResult> => {
  const model = modelOverride?.trim();
  const spec: CloudSpec = model
    ? {
        ...OPENAI_SPEC,
        body: (sys, q, att) => ({
          ...(OPENAI_SPEC.body(sys, q, att) as Record<string, unknown>),
          model,
        }),
      }
    : OPENAI_SPEC;
  const urlOverride = customBaseUrl?.trim() ? normalizeOpenAiChatUrl(customBaseUrl) : null;
  return askCloud(spec, key, system, question, doFetch, undefined, attachments, urlOverride);
};
