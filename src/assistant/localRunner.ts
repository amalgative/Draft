/**
 * Is a local model running on this machine, and where?
 *
 * ⚠⚠ **The ruled default is LOCAL if one is running** (2026-09-06), *and if none is,
 * the panel EXPLAINS rather than failing*. So this answers a question the panel
 * asks before a drafter has typed anything — **with no key, no account, and
 * nothing leaving the machine.**
 *
 * ⚠ **Detection only. Nothing here asks a model anything**, and the row's `ask`
 * is not built — `providers.ts` declares `built: false` and a gate asserts it.
 *
 * ⚠⚠ **A probe is a network call to THIS machine.** It does not leave it, so it
 * is not gated by the drawing's consent — but it is a connection, and a drafter
 * entitled to ask *"what does Draft talk to"* deserves the answer to be a short
 * list they can read. **Hence a declared table rather than a scan of ports.**
 */

/**
 * Where local runners listen, and WHEN that was true.
 *
 * ⚠⚠ **These are MEASUREMENTS, not constants** — a default port is a third
 * party's decision and they change it. Same rule as the provider prices: the
 * figure carries the date it was read.
 */
export interface LocalEndpoint {
  readonly name: string;
  readonly base: string;
  /** ⚠ A path that answers cheaply and proves the server is THAT server. */
  readonly probe: string;
  /**
   * Which wire this server speaks.
   *
   * ⚠⚠ **DECLARED, not derived from the probe path.** Inferring *"probe is
   * `/api/tags`, therefore Ollama"* couples two facts that are only accidentally
   * related — **a server that changed its model-list path would silently start
   * being talked to in the wrong dialect**, which is the shape a name-based
   * guard takes every time.
   */
  readonly dialect: "ollama" | "openai";
  /** Where a completion is asked for. ⚠ A measurement like the port; see `knownOn`. */
  readonly chat: string;
  /**
   * Where a drafter goes to install it, and the command that pulls a model.
   *
   * ⚠⚠ **THE HOW-TO LIVES HERE, NOT IN THE SENTENCE** (the PM, 2026-09-06).
   * There is more than one runner, so a message naming one product would be
   * wrong for the others — **and it would go stale the way the ports do.** Kept
   * beside the row, it dates with the row.
   *
   * ⚠ Not translated, and deliberately: a URL and a shell command are not
   * English, and a translated `ollama pull` is a command that does not run.
   */
  readonly docs: string;
  /**
   * ⚠⚠ **A COMMAND, or `null` — never a sentence.** The first version read
   * *"Download a model in LM Studio, then start its local server"*, and the
   * drafter-facing census counted it as an untranslated English string. **It was
   * right**: my justification for not keying these was that *a URL and a shell
   * command are not English*, and that sentence was English. **LM Studio has no
   * CLI for it, so the honest value is `null` and the panel shows `docs`.**
   */
  readonly pull: string | null;
  /** ISO date this default was last checked against the project's own docs. */
  readonly knownOn: string;
}

export const LOCAL_ENDPOINTS: readonly LocalEndpoint[] = [
  {
    name: "Ollama",
    base: "http://127.0.0.1:11434",
    probe: "/api/tags",
    dialect: "ollama",
    chat: "/api/chat",
    docs: "https://ollama.com/download",
    pull: "ollama pull llama3.2",
    knownOn: "2026-09-06",
  },
  {
    name: "LM Studio",
    base: "http://127.0.0.1:1234",
    probe: "/v1/models",
    dialect: "openai",
    chat: "/v1/chat/completions",
    docs: "https://lmstudio.ai",
    pull: null,
    knownOn: "2026-09-06",
  },
  {
    name: "llama.cpp",
    base: "http://127.0.0.1:8080",
    probe: "/v1/models",
    dialect: "openai",
    chat: "/v1/chat/completions",
    docs: "https://github.com/ggml-org/llama.cpp",
    pull: "llama-server -hf <model>",
    knownOn: "2026-09-06",
  },
];

/**
 * ⚠ Short, because this runs before the panel can say anything and a drafter
 * waiting on three dead ports is waiting on nothing. A runner that is up answers
 * a model list in milliseconds; one that needs longer than this is one the
 * assistant would be unusable against anyway.
 */
export const PROBE_TIMEOUT_MS = 1500;

export type LocalRunner = { readonly endpoint: LocalEndpoint; readonly models: readonly string[] };

/** ⚠ `null` is "none found", which is an ANSWER — never an error to interpret. */
export type LocalDetection = LocalRunner | null;

/** Injected so the suite can drive every outcome without a server. */
export type FetchLike = (
  url: string,
  init?: {
    signal?: AbortSignal;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<{
  ok: boolean;
  /**
   * ⚠⚠ **OPTIONAL, AND THAT IS A COMPROMISE WORTH NAMING.** Nothing on this
   * file's own path wants it: a probe against loopback only asks *is it there*,
   * and `ok` answers that. **The first cloud row needs it**, because 401, 429
   * and 503 are three different things to tell a drafter and `ok: false` is one.
   *
   * ⚠ Required would have been the stronger shape — *make the defect
   * unrepresentable* — and it was rejected because it would have rewritten eight
   * existing fake fetches across four suites to carry a field none of them is
   * about. **The cost is that a fake which forgets it takes the unknown-status
   * branch silently**, so `cloudAsk.test.ts` asserts that branch BY NAME rather
   * than letting it be reached by accident.
   */
  status?: number;
  json(): Promise<unknown>;
}>;

/**
 * Model names out of whatever shape the runner answers with.
 *
 * ⚠⚠ **Two shapes, because two of the three speak OpenAI's and one speaks its
 * own.** Ollama answers `{ models: [{ name }] }`; the OpenAI-compatible servers
 * answer `{ data: [{ id }] }`. **Every element is checked** — this is a response
 * from a process Draft did not start, so assuming its shape is the same mistake
 * the bridge already paid for.
 */
export function modelsIn(body: unknown): string[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) return [];
  const rows = (body as { models?: unknown; data?: unknown }).models ??
    (body as { data?: unknown }).data;
  if (!Array.isArray(rows)) return [];
  const out: string[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const v = (r as { name?: unknown; id?: unknown }).name ?? (r as { id?: unknown }).id;
    if (typeof v === "string" && v) out.push(v);
  }
  return out;
}

/**
 * Probe one endpoint. ⚠ **Never throws and never rejects** — a refused
 * connection, a timeout and a 500 are all "not there".
 */
export async function probeLocal(
  endpoint: LocalEndpoint,
  doFetch: FetchLike,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<LocalRunner | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(`${endpoint.base}${endpoint.probe}`, { signal: controller.signal });
    if (!res.ok) return null;
    const models = modelsIn(await res.json());
    /**
     * ⚠⚠ **A SERVER WITH NO MODELS IS NOT A RUNNER.** Ollama installed and
     * empty answers `{ models: [] }` with a 200 — **and reporting that as
     * "found" would default the drafter onto a provider that cannot answer,
     * with the panel saying everything is fine.** The explain-what-to-do path
     * is the correct one for an empty install.
     */
    return models.length ? { endpoint, models } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The local runner to use, or null.
 *
 * ⚠⚠ **Probed in PARALLEL, chosen in TABLE ORDER.** Sequential probing costs
 * three timeouts when nothing is running, which is the common case for a drafter
 * who has never set one up. **But `Promise.race` would make the choice depend on
 * which process happened to answer first** — so every probe runs, and the winner
 * is the first row of `LOCAL_ENDPOINTS` that answered. **Fast and determinate,
 * rather than one or the other.**
 */
export async function detectLocalRunner(
  doFetch: FetchLike,
  timeoutMsOrCustomUrl?: number | string | null,
  customBaseUrlArg?: string | null,
): Promise<LocalDetection> {
  const timeoutMs =
    typeof timeoutMsOrCustomUrl === "number" ? timeoutMsOrCustomUrl : PROBE_TIMEOUT_MS;
  const customBaseUrl =
    typeof timeoutMsOrCustomUrl === "string"
      ? timeoutMsOrCustomUrl.trim().replace(/\/+$/, "")
      : customBaseUrlArg
        ? customBaseUrlArg.trim().replace(/\/+$/, "")
        : "";
  const endpoints: LocalEndpoint[] = customBaseUrl
    ? [
        {
          name: "Custom Ollama",
          base: customBaseUrl,
          probe: "/api/tags",
          dialect: "ollama",
          chat: "/api/chat",
          docs: customBaseUrl,
          pull: null,
          knownOn: "2026-12-29",
        },
        {
          name: "Custom OpenAI",
          base: customBaseUrl,
          probe: "/v1/models",
          dialect: "openai",
          chat: "/v1/chat/completions",
          docs: customBaseUrl,
          pull: null,
          knownOn: "2026-12-29",
        },
        ...LOCAL_ENDPOINTS,
      ]
    : [...LOCAL_ENDPOINTS];
  const results = await Promise.all(
    endpoints.map((e) => probeLocal(e, doFetch, timeoutMs)),
  );
  return results.find((r) => r !== null) ?? null;
}
