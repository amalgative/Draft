/**
 * Entitlement metadata and perpetual-fallback update eligibility guard for
 * Draft's updater host (`src/updater/draftUpdaterHost.ts`).
 *
 * Does NOT edit vendored `src/updater/core/*` or `src/licensing/core/*`.
 */

export interface UpdaterEntitlementContext {
  readonly product: string;
  readonly version: string;
  readonly channel: string;
  readonly buildReleaseMs: number;
  readonly isOpenLicence: boolean;
  readonly token?: string | null;
  readonly windowEndMs?: number | null;
}

export interface UpdateEligibilityResult {
  readonly eligible: boolean;
  readonly reason: "open-license" | "within-window" | "no-window-limit" | "out-of-window";
}

export function buildUpdaterHeaders(ctx: UpdaterEntitlementContext): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Amalgative-Product": ctx.product,
    "X-Amalgative-Version": ctx.version,
    "X-Amalgative-Channel": ctx.channel,
    "X-Amalgative-Build-Ms": String(ctx.buildReleaseMs),
  };
  if (ctx.token && ctx.token.trim()) {
    headers["Authorization"] = `Bearer ${ctx.token.trim()}`;
  }
  return headers;
}

export function parseOfferReleaseMs(
  date?: string,
  rawJson?: Record<string, unknown>,
): number | null {
  const rawMs = rawJson?.releaseMs;
  if (typeof rawMs === "number" && Number.isFinite(rawMs) && rawMs > 0) {
    return rawMs;
  }
  if (typeof date === "string" && date.trim()) {
    const parsed = Date.parse(date);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

export function evaluateUpdateEligibility(
  offer: {
    readonly version: string;
    readonly date?: string;
    readonly rawJson?: Record<string, unknown>;
  },
  ctx: Pick<UpdaterEntitlementContext, "isOpenLicence" | "windowEndMs">,
): UpdateEligibilityResult {
  if (ctx.isOpenLicence) {
    return { eligible: true, reason: "open-license" };
  }
  if (ctx.windowEndMs === undefined || ctx.windowEndMs === null) {
    return { eligible: true, reason: "no-window-limit" };
  }
  const offerMs = parseOfferReleaseMs(offer.date, offer.rawJson);
  if (offerMs !== null && offerMs > ctx.windowEndMs) {
    return { eligible: false, reason: "out-of-window" };
  }
  return { eligible: true, reason: "within-window" };
}
