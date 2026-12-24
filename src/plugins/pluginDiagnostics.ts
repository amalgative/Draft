/**
 * Lightweight structured diagnostics summary for the sandboxed plugin host.
 */

import type { PluginCandidate } from "./pluginFolder";
import { acceptedOf } from "./pluginFolder";

export interface PluginDiagnosticsSummary {
  readonly folder: string;
  readonly totalFound: number;
  readonly acceptedCount: number;
  readonly pendingCount: number;
  readonly rejectedCount: number;
  readonly problem: string | null;
}

/** Summarize a plugin folder scan into UI-ready counts without throwing. */
export function summarizePluginScan(
  folder: string,
  found: readonly PluginCandidate[],
  problem: string | null = null,
): PluginDiagnosticsSummary {
  const accepted = acceptedOf(found);
  const rejectedCount = found.filter((p) => p.refusal !== null).length;
  const pendingCount = Math.max(0, found.length - accepted.length - rejectedCount);
  return {
    folder: folder.trim(),
    totalFound: found.length,
    acceptedCount: accepted.length,
    pendingCount,
    rejectedCount,
    problem,
  };
}
