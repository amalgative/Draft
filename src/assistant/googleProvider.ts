import { askCloud, type CloudSpec } from "./cloudAsk";
import type { AskResult } from "./askRefusal";
import type { FetchLike } from "./localRunner";
import type { AskAttachment } from "./providers";

export const GOOGLE_MODEL = "gemini-2.5-pro";
export const GOOGLE_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent";
export const GOOGLE_MAX_TOKENS = 8192;

/** Extract joined text parts from a Gemini generateContent response body. */
export function googleTextIn(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const candidates = (body as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const first = candidates[0];
  if (!first || typeof first !== "object") return null;
  const content = (first as { content?: unknown }).content;
  if (!content || typeof content !== "object") return null;
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return null;
  const texts: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const text = (part as { text?: unknown }).text;
    if (typeof text === "string") texts.push(text);
  }
  const joined = texts.join("");
  return joined === "" ? null : joined;
}

/** Map Gemini finishReason values to declined/truncated outcomes. */
export function googleStopIn(body: unknown): "declined" | "truncated" | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const candidates = (body as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const first = candidates[0];
  if (!first || typeof first !== "object") return null;
  const reason = (first as { finishReason?: unknown }).finishReason;
  if (reason === "SAFETY" || reason === "RECITATION" || reason === "PROHIBITED_CONTENT") {
    return "declined";
  }
  if (reason === "MAX_TOKENS") return "truncated";
  return null;
}

export const GOOGLE_SPEC: CloudSpec = {
  name: "google",
  url: GOOGLE_URL,
  headers: (key) => ({
    "content-type": "application/json",
    "x-goog-api-key": key,
  }),
  body: (system, question, attachments) => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [
      {
        role: "user",
        parts:
          attachments && attachments.length > 0
            ? [
                { text: question },
                ...attachments.map((a) => ({
                  inline_data: { mime_type: a.mimeType, data: a.base64 },
                })),
              ]
            : [{ text: question }],
      },
    ],
    generationConfig: {
      maxOutputTokens: GOOGLE_MAX_TOKENS,
      responseMimeType: "application/json",
    },
  }),
  textIn: googleTextIn,
  stopIn: googleStopIn,
};

/** Send a drafting prompt to Google Gemini using the common cloud boundary. */
export const askGoogle = (
  system: string,
  question: string,
  key: string | null,
  doFetch: FetchLike,
  attachments?: readonly AskAttachment[],
  modelOverride?: string | null,
): Promise<AskResult> => {
  const model = modelOverride?.trim();
  const urlOverride = model
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    : null;
  return askCloud(GOOGLE_SPEC, key, system, question, doFetch, undefined, attachments, urlOverride);
};
