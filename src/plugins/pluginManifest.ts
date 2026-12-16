export const PLUGIN_CAPABILITIES = ["read", "write", "commands", "ui"] as const;
export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number];

export interface PluginManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly entry: string;
  readonly apiVersion: string;
  readonly capabilities: readonly PluginCapability[];
  readonly commands?: readonly string[];
  readonly timeoutMs: number;
}

export type ParseManifestResult =
  | { readonly ok: true; readonly manifest: PluginManifest }
  | { readonly ok: false; readonly errors: readonly string[] };

export interface PluginAuditFinding {
  readonly rule: string;
  readonly detail: string;
  readonly line: number;
}

export interface PluginAuditResult {
  readonly safe: boolean;
  readonly findings: readonly PluginAuditFinding[];
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/;
const DEFAULT_TIMEOUT_MS = 2000;
const MIN_TIMEOUT_MS = 50;
const MAX_TIMEOUT_MS = 30000;

function isSafeRelativeEntry(entry: string): boolean {
  const trimmed = entry.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("\\")) return false;
  if (/^[a-zA-Z]+:/.test(trimmed)) return false;
  if (trimmed.includes("\\")) return false;
  const segments = trimmed.split("/");
  if (segments.some((s) => s === ".." || s.length === 0)) return false;
  return /\.[cm]?[jt]s$/i.test(trimmed);
}

/** Parse and strictly validate a declarative `plugin.json` manifest before loading. */
export function parsePluginManifest(raw: string): ParseManifestResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errors: ["invalid-json"] };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, errors: ["expected-object"] };
  }
  const obj = parsed as Record<string, unknown>;
  const errors: string[] = [];

  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  if (!SLUG_RE.test(id)) errors.push("invalid-id");

  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (name.length === 0 || name.length > 80) errors.push("invalid-name");

  const version = typeof obj.version === "string" ? obj.version.trim() : "";
  if (!SEMVER_RE.test(version)) errors.push("invalid-version");

  const entry = typeof obj.entry === "string" ? obj.entry.trim() : "";
  if (!isSafeRelativeEntry(entry)) errors.push("invalid-entry");

  const apiVersion = typeof obj.apiVersion === "string" ? obj.apiVersion.trim() : "1";
  if (!apiVersion) errors.push("invalid-api-version");

  const capSet = new Set<PluginCapability>();
  if (!Array.isArray(obj.capabilities)) {
    errors.push("missing-capabilities");
  } else {
    for (const c of obj.capabilities) {
      if (typeof c === "string" && (PLUGIN_CAPABILITIES as readonly string[]).includes(c)) {
        capSet.add(c as PluginCapability);
      } else {
        errors.push(`unknown-capability:${String(c)}`);
      }
    }
  }

  let commands: string[] | undefined;
  if (obj.commands !== undefined) {
    if (!Array.isArray(obj.commands) || !obj.commands.every((c) => typeof c === "string" && c.trim().length > 0)) {
      errors.push("invalid-commands");
    } else {
      commands = obj.commands.map((c) => c.trim());
    }
  }

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (obj.timeoutMs !== undefined) {
    if (
      typeof obj.timeoutMs !== "number" ||
      !Number.isFinite(obj.timeoutMs) ||
      obj.timeoutMs < MIN_TIMEOUT_MS ||
      obj.timeoutMs > MAX_TIMEOUT_MS
    ) {
      errors.push("invalid-timeout");
    } else {
      timeoutMs = Math.round(obj.timeoutMs);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    manifest: {
      id,
      name,
      version,
      entry,
      apiVersion,
      capabilities: [...capSet],
      ...(commands ? { commands } : {}),
      timeoutMs,
    },
  };
}

/** Check whether a validated manifest grants the requested capability. */
export function capabilityAllowsAction(
  manifest: PluginManifest,
  required: PluginCapability,
): boolean {
  return manifest.capabilities.includes(required);
}

const FORBIDDEN_RULES: ReadonlyArray<{ rule: string; re: RegExp }> = [
  { rule: "dynamic-eval", re: /\b(?:eval|execScript)\s*\(/ },
  { rule: "function-constructor", re: /\bnew\s+Function\b/ },
  { rule: "dynamic-import", re: /\bimport\s*\(/ },
  { rule: "import-scripts", re: /\bimportScripts\b/ },
  { rule: "nested-worker", re: /\b(?:Worker|SharedWorker)\b/ },
  { rule: "network-api", re: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|BroadcastChannel|WebTransport|RTCPeerConnection|RTCDataChannel)\b/ },
  { rule: "prototype-escape", re: /__proto__|constructor\s*\.\s*prototype/ },
];

/** Static source preflight scanning for sandbox-escape patterns before worker load. */
export function auditPluginSource(source: string): PluginAuditResult {
  const findings: PluginAuditFinding[] = [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");

  lines.forEach((line, idx) => {
    const stripped = line.replace(/\/\/.*$/, "");
    if (!stripped.trim()) return;
    for (const { rule, re } of FORBIDDEN_RULES) {
      const m = re.exec(stripped);
      if (m) {
        findings.push({
          rule,
          detail: m[0],
          line: idx + 1,
        });
      }
    }
  });

  return {
    safe: findings.length === 0,
    findings,
  };
}
