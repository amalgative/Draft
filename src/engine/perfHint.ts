/**
 * Sustained low-FPS detector for recommending Low-Power mode when running in
 * `"auto"` graphics profile (Wave 22). Pure module with no React/DOM imports.
 */

export class SustainedFpsMonitor {
  private readonly thresholdFps: number;
  private readonly sustainMs: number;
  private lowSinceMs: number | null = null;
  private dismissed = false;

  constructor(thresholdFps = 24, sustainMs = 2500) {
    this.thresholdFps = thresholdFps;
    this.sustainMs = sustainMs;
  }

  dismiss(): void {
    this.dismissed = true;
    this.lowSinceMs = null;
  }

  reset(): void {
    this.lowSinceMs = null;
    this.dismissed = false;
  }

  /**
   * Feed a smoothed FPS sample and current timestamp (ms).
   * Returns `true` when FPS has stayed below threshold for `sustainMs`.
   */
  sample(fps: number, nowMs: number, autoModeActive: boolean): boolean {
    if (this.dismissed || !autoModeActive) {
      this.lowSinceMs = null;
      return false;
    }
    if (fps < this.thresholdFps) {
      if (this.lowSinceMs === null) {
        this.lowSinceMs = nowMs;
        return false;
      }
      return nowMs - this.lowSinceMs >= this.sustainMs;
    }
    this.lowSinceMs = null;
    return false;
  }
}
