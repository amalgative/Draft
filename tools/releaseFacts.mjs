/**
 * ## Is this build released, and when was it made?
 *
 * ⚠⚠ **ONE implementation, because a second one is how this went wrong.** On
 * 2026-09-14 Draft, Redline and Sequence each derived `isReleased` separately and
 * Draft's answered two headings wrongly — a heading saying "unreleased" was read
 * as RELEASED, and a display-form heading as UNRELEASED. Both were LATENT: the
 * only heading Draft's own CHANGELOG has ever carried is `## Unreleased`, which
 * the wrong rule handled correctly by accident.
 *
 * ⛔ **A rule is only tested by the inputs it meets.** `version-sync.mjs` and
 * `publish.mjs` both need these facts; giving `publish.mjs` its own copy would
 * have recreated the same divergence inside one repository.
 *
 * Converged with Redline (`tools/releasePlan.mjs` `releaseFacts`).
 */

import { localDate } from "./versionStrings.mjs";

const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Does `changelog` carry a release heading for this version?
 *
 * ⚠ Matches the DISPLAY or the CANONICAL spelling — Sequence writes released
 * headings as `## 0.5.0-beta.2 — 2026-08-27` and a display-only match called that
 * build unreleased.
 * ⛔ Refuses `— unreleased` in any case. A heading that says in words it is not
 * released must not be read as proof that it is, and the old pattern needed only
 * an em-dash and any text after it.
 */
export function isReleasedIn(changelog, { canonical, display }) {
  const re = new RegExp(`^## (?:${esc(canonical)}|${esc(display)})\\s+—\\s+(?!unreleased\\b)\\S`, "mi");
  return re.test(changelog);
}

/**
 * The date this build was MADE, in the LOCAL timezone.
 *
 * ⛔⛔ It was `toISOString().slice(0, 10)` — UTC — and stamped Draft's 0.6.0 B1 as
 * 2026-09-15 when it was built at 17:36 PDT on the 14th. Decided family-wide:
 * the local date where it is made. ⚠ A build dated tomorrow is wrong under every
 * versioning scheme, so this is a defect rather than a preference.
 */
export const builtOnToday = () => localDate();

/**
 * The date a build should show and count its expiry from.
 *
 * ⚠⚠ `releasedOn` is a PLACEHOLDER until `release.mjs` cuts, so an unreleased
 * build must use `builtOn`. Shipping the placeholder dated four weeks of builds
 * to a day they did not exist on, and started their 120-day expiry clock there —
 * testers got 93 days. See `src/betaExpiry.test.ts`.
 */
export const effectiveDate = ({ isReleased, releasedOn, builtOn }) => (isReleased ? releasedOn : builtOn);
