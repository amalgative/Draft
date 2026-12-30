// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  getCustomBaseUrl,
  getModelOverride,
  normalizeBaseUrl,
  normalizeOpenAiChatUrl,
  normalizeOpenAiModelsUrl,
  resetProviderConfigForTests,
  setCustomBaseUrl,
  setModelOverride,
  testProviderConnection,
} from "./providerConfig";
import { askClaude, CLAUDE_MODEL, CLAUDE_URL } from "./claudeProvider";
import { askOpenAi, OPENAI_MODEL, OPENAI_URL } from "./openaiProvider";
import { askGoogle, GOOGLE_URL } from "./googleProvider";
import type { FetchLike } from "./localRunner";

const PLACEHOLDER = "placeholder-key";

beforeEach(() => {
  localStorage.clear();
  resetProviderConfigForTests();
});

describe("providerConfig", () => {
  it("validates and normalizes custom base URLs and OpenAI endpoints", () => {
    expect(normalizeBaseUrl("http://127.0.0.1:11434///")).toBe("http://127.0.0.1:11434");
    expect(normalizeBaseUrl("ftp://invalid")).toBeNull();
    expect(normalizeBaseUrl("not a url")).toBeNull();
    expect(normalizeOpenAiChatUrl("https://api.example.com")).toBe(
      "https://api.example.com/v1/chat/completions",
    );
    expect(normalizeOpenAiChatUrl("https://api.example.com/v1/")).toBe(
      "https://api.example.com/v1/chat/completions",
    );
    expect(normalizeOpenAiModelsUrl("https://api.example.com/v1/chat/completions")).toBe(
      "https://api.example.com/v1/models",
    );
  });

  it("persists model overrides and custom base URLs cleanly", () => {
    expect(getModelOverride("openai")).toBeNull();
    setModelOverride("openai", "gpt-5.2-mini");
    expect(getModelOverride("openai")).toBe("gpt-5.2-mini");
    setModelOverride("openai", "  ");
    expect(getModelOverride("openai")).toBeNull();

    expect(setCustomBaseUrl("openai", "invalid-url")).toBe(false);
    expect(getCustomBaseUrl("openai")).toBeNull();
    expect(setCustomBaseUrl("openai", "https://openrouter.ai/api/v1/")).toBe(true);
    expect(getCustomBaseUrl("openai")).toBe("https://openrouter.ai/api/v1");
  });

  it("keeps default URLs and models unchanged when overrides are omitted", async () => {
    const seen: { url: string; body: string }[] = [];
    const spy: FetchLike = async (url, init) => {
      seen.push({ url, body: init?.body ?? "" });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [{ type: "text", text: '{"commands":[{"id":"draw.line","answers":[]}]}' }],
          choices: [{ message: { content: '{"commands":[{"id":"draw.line","answers":[]}]}' } }],
          candidates: [
            { content: { parts: [{ text: '{"commands":[{"id":"draw.line","answers":[]}]}' }] } },
          ],
        }),
      };
    };
    await askClaude("s", "q", PLACEHOLDER, spy);
    await askOpenAi("s", "q", PLACEHOLDER, spy);
    await askGoogle("s", "q", PLACEHOLDER, spy);
    expect(seen[0]?.url).toBe(CLAUDE_URL);
    expect(JSON.parse(seen[0]!.body).model).toBe(CLAUDE_MODEL);
    expect(seen[1]?.url).toBe(OPENAI_URL);
    expect(JSON.parse(seen[1]!.body).model).toBe(OPENAI_MODEL);
    expect(seen[2]?.url).toBe(GOOGLE_URL);
  });

  it("tests connections for local, openai, claude, and google without leaking keys", async () => {
    const localOk = await testProviderConnection("local", {
      key: null,
      fetch: async () => ({ ok: true, json: async () => ({ models: [{ name: "qwen2.5" }] }) }),
    });
    expect(localOk.ok).toBe(true);

    const noKey = await testProviderConnection("claude", {
      key: null,
      fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    });
    expect(noKey).toEqual({ ok: false, reason: "no-key" });

    const oaiOk = await testProviderConnection("openai", {
      key: PLACEHOLDER,
      customBaseUrl: "https://api.example.com/v1",
      fetch: async (url, init) => {
        expect(url).toBe("https://api.example.com/v1/models");
        expect(init?.headers?.authorization).toBe(`Bearer ${PLACEHOLDER}`);
        return { ok: true, status: 200, json: async () => ({ data: [{ id: "m1" }, { id: "m2" }] }) };
      },
    });
    expect(oaiOk).toMatchObject({ ok: true, detail: "2 models" });

    const badClaude = await testProviderConnection("claude", {
      key: PLACEHOLDER,
      fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: PLACEHOLDER }) }),
    });
    expect(badClaude).toEqual({ ok: false, reason: "bad-key" });
    expect(JSON.stringify(badClaude)).not.toContain(PLACEHOLDER);

    const gOk = await testProviderConnection("google", {
      key: PLACEHOLDER,
      modelOverride: "gemini-2.5-flash",
      fetch: async (url, init) => {
        expect(url).toContain("gemini-2.5-flash");
        expect(init?.headers?.["x-goog-api-key"]).toBe(PLACEHOLDER);
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    expect(gOk).toMatchObject({ ok: true, detail: "gemini-2.5-flash" });
  });
});
