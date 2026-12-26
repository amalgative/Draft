/**
 * Adaptive performance profiles for low-power hardware (4–8 GB RAM, integrated
 * GPUs, Celeron/N100/Chromebook class devices) while preserving full fidelity
 * on workstations.
 */
export const PERFORMANCE_MODES = ["auto", "balanced", "lowPower", "highQuality"] as const;
export type PerformanceMode = (typeof PERFORMANCE_MODES)[number];
export type ResolvedPerformanceTier = "lowPower" | "balanced" | "highQuality";

export const DEFAULT_PERFORMANCE_MODE: PerformanceMode = "auto";

export interface PerformanceProfile {
  readonly tier: ResolvedPerformanceTier;
  /** Upper bound for backing-store pixel ratio (caps 4× pixel fill on HiDPI). */
  readonly maxDpr: number;
  /** Whether real-time 3D shadow maps are enabled. */
  readonly allowShadows: boolean;
  /** Whether screen-space ambient occlusion post-processing runs. */
  readonly allowAo: boolean;
  /** Freeze static world-space shadow maps during camera motion. */
  readonly staticShadowCache: boolean;
  /** Skip sub-pixel 2D entities strictly smaller than this screen size (0 = off). */
  readonly minEntityPx2d: number;
  /** Batch consecutive uniform 2D lines into shared Canvas2D paths. */
  readonly batch2dLines: boolean;
}

/**
 * Heuristic hardware tier detection used when `performanceMode === "auto"`.
 * Pure & safe in headless/Node environments (defaults to `"balanced"`).
 */
export function detectHardwarePerformanceTier(): ResolvedPerformanceTier {
  if (typeof navigator === "undefined") return "balanced";
  const cores = typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : 8;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  if ((cores > 0 && cores <= 4) || (typeof mem === "number" && mem > 0 && mem <= 4)) {
    return "lowPower";
  }
  return "balanced";
}

/** Resolve an explicit or auto mode + active-interaction flag into concrete render knobs. */
export function resolvePerformanceProfile(
  mode: PerformanceMode,
  interacting = false,
): PerformanceProfile {
  const tier: ResolvedPerformanceTier =
    mode === "auto" ? detectHardwarePerformanceTier() : mode;

  if (tier === "lowPower") {
    return {
      tier,
      maxDpr: 1,
      allowShadows: false,
      allowAo: false,
      staticShadowCache: true,
      minEntityPx2d: interacting ? 2.0 : 1.25,
      batch2dLines: true,
    };
  }

  if (tier === "highQuality") {
    return {
      tier,
      maxDpr: 2,
      allowShadows: true,
      allowAo: true,
      staticShadowCache: true,
      minEntityPx2d: 0,
      batch2dLines: true,
    };
  }

  // "balanced": drop DPR & SSAO temporarily during active camera motion, restore on settle.
  return {
    tier: "balanced",
    maxDpr: interacting ? 1 : 1.5,
    allowShadows: true,
    allowAo: !interacting,
    staticShadowCache: true,
    minEntityPx2d: interacting ? 1.0 : 0,
    batch2dLines: true,
  };
}

/** Compute effective DPR bounded by the active performance profile. */
export function effectiveDevicePixelRatio(mode: PerformanceMode, interacting = false): number {
  const nativeDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const { maxDpr } = resolvePerformanceProfile(mode, interacting);
  return Math.max(1, Math.min(nativeDpr, maxDpr));
}
