import { describe, expect, it } from "vitest";
import {
  buildUpdaterHeaders,
  evaluateUpdateEligibility,
  parseOfferReleaseMs,
} from "./entitlementFeed";

describe("entitlementFeed updater guard", () => {
  it("builds product/version/channel headers and includes Bearer token when supplied", () => {
    const anon = buildUpdaterHeaders({
      product: "draft",
      version: "0.9.12",
      channel: "beta",
      buildReleaseMs: 1700000000000,
      isOpenLicence: true,
    });
    expect(anon["X-Amalgative-Product"]).toBe("draft");
    expect(anon["X-Amalgative-Version"]).toBe("0.9.12");
    expect(anon["X-Amalgative-Channel"]).toBe("beta");
    expect(anon["X-Amalgative-Build-Ms"]).toBe("1700000000000");
    expect(anon["Authorization"]).toBeUndefined();

    const authed = buildUpdaterHeaders({
      product: "draft",
      version: "0.9.12",
      channel: "stable",
      buildReleaseMs: 1700000000000,
      isOpenLicence: false,
      token: "  lic_abc123  ",
    });
    expect(authed["Authorization"]).toBe("Bearer lic_abc123");
  });

  it("parses release timestamps from rawJson.releaseMs or ISO date string", () => {
    expect(parseOfferReleaseMs("2026-01-01T00:00:00Z", { releaseMs: 12345 })).toBe(12345);
    expect(parseOfferReleaseMs("2026-06-15T12:00:00Z")).toBe(Date.parse("2026-06-15T12:00:00Z"));
    expect(parseOfferReleaseMs("not-a-date", {})).toBeNull();
    expect(parseOfferReleaseMs(undefined, undefined)).toBeNull();
  });

  it("protects perpetual-fallback licenses from out-of-window upgrades", () => {
    const windowEnd = Date.parse("2026-12-31T23:59:59Z");
    const inside = { version: "1.0.1", date: "2026-12-01T00:00:00Z" };
    const outside = { version: "1.2.0", date: "2027-02-01T00:00:00Z" };

    expect(evaluateUpdateEligibility(outside, { isOpenLicence: true, windowEndMs: windowEnd })).toEqual({
      eligible: true,
      reason: "open-license",
    });
    expect(evaluateUpdateEligibility(outside, { isOpenLicence: false, windowEndMs: null })).toEqual({
      eligible: true,
      reason: "no-window-limit",
    });
    expect(evaluateUpdateEligibility(inside, { isOpenLicence: false, windowEndMs: windowEnd })).toEqual({
      eligible: true,
      reason: "within-window",
    });
    expect(evaluateUpdateEligibility(outside, { isOpenLicence: false, windowEndMs: windowEnd })).toEqual({
      eligible: false,
      reason: "out-of-window",
    });
  });
});
