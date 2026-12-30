import { httpRefusal } from "./cloudAsk";
import { detectLocalRunner, modelsIn, type FetchLike, type LocalDetection } from "./localRunner";
import { providerById, type ProviderId } from "./providers";

export { normalizeOpenAiChatUrl } from "./cloudAsk";

/**
 * Per-provider model overrides, custom base URLs, and live connection testing.
 *
 * Persisted in `localStorage` under `amdr.assistant.config.v1`.
 * When overrides are unset/null, every provider uses its exact default URL/model.
 */

const CONFIG_STORAGE_KEY = "amdr.assistant.config.v1";

export const CLOUD_MODEL_PRESETS: Readonly<
  Record<Exclude<ProviderId, "local">, readonly string[]>
> = {
  claude: ["claude-opus-5", "claude-sonnet-4-6", "claude-haiku-4-5"],
  openai: ["gpt-5.2", "gpt-5.2-mini", "gpt-4.1"],
  google: ["gemini-2.5-pro", "gemini-2.5-flash"],
};

interface StoredConfig {
  models: Partial<Record<ProviderId, string>>;
  baseUrls: Partial<Record<"local" | "openai", string>>;
}

const listeners = new Set<() => void>();
let memConfig: StoredConfig | null = null;

function readStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function loadConfig(): StoredConfig {
  if (memConfig) return memConfig;
  const store = readStorage();
  if (!store) {
    memConfig = { models: {}, baseUrls: {} };
    return memConfig;
  }
  try {
    const raw = store.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      memConfig = { models: {}, baseUrls: {} };
      return memConfig;
    }
    const parsed = JSON.parse(raw) as Partial<StoredConfig>;
    memConfig = {
      models: parsed && typeof parsed.models === "object" && parsed.models ? { ...parsed.models } : {},
      baseUrls:
        parsed && typeof parsed.baseUrls === "object" && parsed.baseUrls ? { ...parsed.baseUrls } : {},
    };
    return memConfig;
  } catch {
    memConfig = { models: {}, baseUrls: {} };
    return memConfig;
  }
}

function saveConfig(next: StoredConfig): void {
  memConfig = next;
  const store = readStorage();
  if (store) {
    try {
      store.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }
  for (const fn of [...listeners]) fn();
}

/** Validate and normalize a custom HTTP(S) base URL (strips trailing slashes). */
export function normalizeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return trimmed;
  } catch {
    return null;
  }
}

/** Normalize an OpenAI-compatible base URL into its `/models` endpoint. */
export function normalizeOpenAiModelsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) {
    return `${clean.slice(0, -"/chat/completions".length)}/models`;
  }
  if (clean.endsWith("/v1")) return `${clean}/models`;
  return `${clean}/v1/models`;
}

export function getModelOverride(id: ProviderId): string | null {
  const val = loadConfig().models[id]?.trim();
  return val ? val : null;
}

export function setModelOverride(id: ProviderId, model: string | null): void {
  const cur = loadConfig();
  const nextModels = { ...cur.models };
  const cleaned = model?.trim() ?? "";
  if (!cleaned) delete nextModels[id];
  else nextModels[id] = cleaned;
  saveConfig({ ...cur, models: nextModels });
}

export function getCustomBaseUrl(id: "local" | "openai"): string | null {
  const val = loadConfig().baseUrls[id];
  return val ? normalizeBaseUrl(val) : null;
}

export function setCustomBaseUrl(id: "local" | "openai", url: string | null): boolean {
  const cur = loadConfig();
  const nextUrls = { ...cur.baseUrls };
  const raw = url?.trim() ?? "";
  if (!raw) {
    delete nextUrls[id];
    saveConfig({ ...cur, baseUrls: nextUrls });
    return true;
  }
  const normalized = normalizeBaseUrl(raw);
  if (!normalized) return false;
  nextUrls[id] = normalized;
  saveConfig({ ...cur, baseUrls: nextUrls });
  return true;
}

export function onProviderConfigChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetProviderConfigForTests(): void {
  memConfig = { models: {}, baseUrls: {} };
  const store = readStorage();
  if (store) {
    try {
      store.removeItem(CONFIG_STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }
  for (const fn of [...listeners]) fn();
}

export type ConnectionTestResult =
  | { readonly ok: true; readonly latencyMs: number; readonly detail: string }
  | { readonly ok: false; readonly reason: string };

const nowMs = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

/**
 * Ping the chosen provider endpoint to verify reachability, credentials, and latency.
 * Credentials go strictly in headers and never appear in returned error strings.
 */
export async function testProviderConnection(
  provider: ProviderId,
  io: {
    readonly key: string | null;
    readonly fetch: FetchLike;
    readonly local?: LocalDetection;
    readonly customBaseUrl?: string | null;
    readonly modelOverride?: string | null;
  },
): Promise<ConnectionTestResult> {
  const start = nowMs();
  const elapsed = () => Math.max(0, Math.round(nowMs() - start));

  const spec = providerById(provider);
  if (spec && !spec.leavesTheMachine) {
    try {
      const detected =
        io.local !== undefined
          ? io.local
          : await detectLocalRunner(io.fetch, io.customBaseUrl ?? undefined);
      if (!detected) return { ok: false, reason: "unreachable" };
      if (detected.models.length === 0) return { ok: false, reason: "no-model" };
      return {
        ok: true,
        latencyMs: elapsed(),
        detail: [detected.endpoint.name, detected.models.slice(0, 4).join(", ")].join(": "),
      };
    } catch {
      return { ok: false, reason: "unreachable" };
    }
  }

  if (!io.key) return { ok: false, reason: "no-key" };

  try {
    if (provider === "openai") {
      const url = io.customBaseUrl
        ? normalizeOpenAiModelsUrl(io.customBaseUrl)
        : "https://api.openai.com/v1/models";
      const res = await io.fetch(url, {
        method: "GET",
        headers: { authorization: `Bearer ${io.key}` },
      });
      if (!res.ok) return { ok: false, reason: httpRefusal(res.status) };
      const body = await res.json().catch(() => ({}));
      const count = modelsIn(body).length;
      return {
        ok: true,
        latencyMs: elapsed(),
        detail: count > 0 ? `${count} models` : "ok",
      };
    }

    if (provider === "claude") {
      const model = io.modelOverride?.trim() || CLOUD_MODEL_PRESETS.claude[0];
      const res = await io.fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": io.key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 8,
          messages: [{ role: "user", content: "ping" }],
        }),
      });
      if (!res.ok) return { ok: false, reason: httpRefusal(res.status) };
      return { ok: true, latencyMs: elapsed(), detail: model };
    }

    // Google Gemini
    const model = io.modelOverride?.trim() || CLOUD_MODEL_PRESETS.google[0];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`;
    const res = await io.fetch(url, {
      method: "GET",
      headers: { "x-goog-api-key": io.key },
    });
    if (!res.ok) return { ok: false, reason: httpRefusal(res.status) };
    return { ok: true, latencyMs: elapsed(), detail: model };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
