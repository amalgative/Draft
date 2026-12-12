import { describe, expect, it } from "vitest";
import { runUnless } from "./testing/privateFixtures";
import { EXPIRES_AT_MS, VERSION } from "./version";

/**
 * **A beta build gets its FULL window, counted from the day it exists.**
 *
 * ⛔⛔ 2026-09-14: the builds published to dl.amalgative.com counted their 120
 * days from `releasedOn` — a PLACEHOLDER of 2026-08-18 that `release.mjs` had not
 * yet set — so they expired 2026-12-16 and testers got **93 days, not 120**.
 *
 * ⚠⚠ The note beside `isReleased` said the placeholder "must not be SHOWN as a
 * release date", and the About dialog was fixed that morning to honour it. **This
 * consumer never showed it; it did arithmetic on it**, which the note did not
 * cover. A rule written about one consumer does not reach the others, and nothing
 * here was checking.
 */
describe("⛔ the beta expiry clock starts when the build exists", () => {
  const DAY = 86_400_000;
  const basis = VERSION.isReleased ? VERSION.releasedOnMs : Date.parse(VERSION.builtOn + "T00:00:00Z");

  /**
   * ⛔⛔ **THIS ASSERTED `isReleased === false` AND BROKE ON THE FIRST RELEASE.**
   * Its own comment said a cut release changing it "is fine" — and then made it a
   * hard assertion, so the CI gate went red on the release commit for a reason
   * that was not a defect. A test that breaks on the event it anticipates is
   * worse than one that never considered it: it fails at the moment attention is
   * most expensive.
   *
   * ⚠ The rule under test does not depend on WHICH state this build is in — it is
   * that the basis FOLLOWS `isReleased`. Asserted that way now, so it holds
   * before a release and after one.
   */
  it("⛔ the basis follows isReleased, whichever this build is", () => {
    const expected = VERSION.isReleased ? VERSION.releasedOnMs : Date.parse(VERSION.builtOn + "T00:00:00Z");
    expect(basis).toBe(expected);
  });

  /**
   * ⚠ `expiryDays` becomes `null` AT THE 0.6.6 CUT (decided 2026-10-13: Draft is open source and
   * never expires), and `version-sync` then writes `EXPIRES_AT_MS = null`. This asserted
   * `not.toBeNull()` unconditionally, so the cut's own gate would have gone red on the decision it
   * carries out — the shape of the `isReleased` assertion above. Both states are asserted now: a
   * number gives the full window, `null` gives no expiry at all.
   */
  it("⛔⛔ gives the FULL expiryDays, not a window shortened by a stale date — and none for null", () => {
    if (VERSION.expiryDays === null) {
      expect(EXPIRES_AT_MS).toBeNull();
      return;
    }
    expect(EXPIRES_AT_MS).not.toBeNull();
    expect((EXPIRES_AT_MS! - basis) / DAY).toBe(VERSION.expiryDays);
  });

  /**
   * ⚠ The anti-regression assertion. It only says anything while the build is
   * UNRELEASED — once a release is cut, `releasedOn` IS the right basis and the
   * old expression and the new one agree. Skipped rather than inverted, because
   * an assertion that flips meaning is one nobody can read later.
   */
  runUnless(VERSION.isReleased && "this build is released, so releasedOn IS the basis and there is no placeholder to tell apart from it").it("⛔ is NOT measured from releasedOn while unreleased", () => {
    const old = VERSION.releasedOnMs + (VERSION.expiryDays ?? 0) * DAY;
    expect(EXPIRES_AT_MS).not.toBe(old);
  });

  runUnless(VERSION.isReleased && "this build is released, so releasedOn IS the basis and there is no placeholder to tell apart from it").it("⚠ and the two bases really do differ, or the test above proves nothing", () => {
    expect(VERSION.releasedOnMs).not.toBe(Date.parse(VERSION.builtOn + "T00:00:00Z"));
  });
});
