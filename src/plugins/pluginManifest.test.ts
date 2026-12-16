import { describe, expect, test } from "vitest";
import {
  auditPluginSource,
  capabilityAllowsAction,
  parsePluginManifest,
} from "./pluginManifest";

describe("pluginManifest validation & source audit", () => {
  test("parses valid declarative plugin manifest with capabilities and timeout", () => {
    const raw = JSON.stringify({
      id: "bolt-kit",
      name: "Bolt Kit",
      version: "1.2.0",
      entry: "dist/index.js",
      apiVersion: "1",
      capabilities: ["read", "commands"],
      commands: ["insert-bolt"],
      timeoutMs: 1500,
    });
    const res = parsePluginManifest(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.manifest.id).toBe("bolt-kit");
    expect(res.manifest.timeoutMs).toBe(1500);
    expect(capabilityAllowsAction(res.manifest, "read")).toBe(true);
    expect(capabilityAllowsAction(res.manifest, "write")).toBe(false);
  });

  test("rejects path traversal entries, bad slugs, unknown capabilities, and bad semver", () => {
    const bad = JSON.stringify({
      id: "Bad_Plugin!",
      name: "Evil",
      version: "v1",
      entry: "../escape.js",
      capabilities: ["read", "filesystem"],
      timeoutMs: 10,
    });
    const res = parsePluginManifest(bad);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toContain("invalid-id");
    expect(res.errors).toContain("invalid-version");
    expect(res.errors).toContain("invalid-entry");
    expect(res.errors).toContain("unknown-capability:filesystem");
    expect(res.errors).toContain("invalid-timeout");
  });

  test("audits plugin source and flags sandbox escape attempts while allowing clean code", () => {
    const clean = `
      // Comment mentioning fetch( should be ignored
      export function run(ctx) {
        const x = Math.hypot(3, 4);
        return JSON.stringify({ x });
      }
    `;
    expect(auditPluginSource(clean)).toEqual({ safe: true, findings: [] });

    const hostile = `
      const w = new Worker("evil.js");
      eval("1+1");
      BroadcastChannel("leak");
    `;
    const audit = auditPluginSource(hostile);
    expect(audit.safe).toBe(false);
    expect(audit.findings.map((f) => f.rule)).toEqual([
      "nested-worker",
      "dynamic-eval",
      "network-api",
    ]);
  });
});
