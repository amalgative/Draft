/**
 * The canonical and display forms of a version, defined ONCE.
 *
 * ⛔⛔ **There were three copies and one had drifted.** `version-sync.mjs` and
 * `publish.mjs` both read the counter as `Number(v.counter ?? 1)`;
 * `release.mjs`'s `canonicalOf` read `x.counter` raw. `version.json` validates
 * `counter` only when it is PRESENT, so an absent one is legal — and produced
 * `0.5.0-beta.1` from two tools and `0.5.0-beta.undefined` from the third.
 *
 * ⚠ Harmless on 2026-09-14 because `release.mjs` only printed that value: every
 * bump path assigns `counter` explicitly, so the string that becomes the git tag
 * was safe. **It was one new code path away from not being.** A `first` mode
 * that cuts the current version unchanged would not assign anything, and the tag
 * would carry `undefined` — which is how Redline cut `0.7.0-beta.undefined`.
 *
 * ⚠ Exported as functions rather than fixed in place three times, because a
 * defect repaired in every copy is still three copies.
 */

/** ⚠ The counter is optional in `version.json`; absent means the first build. */
export const counterOf = (v) => Number(v.counter ?? 1);

/**
 * ⚠⚠ **NO COUNTER ON A NEW CUT.** Decided 2026-09-14, family-wide: every beta that
 * must reach installed copies is a PATCH bump, so the counter had nothing left to
 * distinguish — `0.7.0 B1` and `0.7.0 B2` are EQUAL to the updater, which is the
 * whole reason the counter stopped being usable.
 *
 * ⛔ A LEGACY counter is still honoured, because published tags carry it.
 * `0.6.0-beta.1` is on `dl.amalgative.com` under that exact path and its URLs are
 * immutable; rendering it as `0.6.0-beta` would make this tool disagree with what
 * is already downloadable. A version.json WITHOUT a counter gets the new form.
 */
const hasCounter = (v) => v.counter !== undefined && v.counter !== null;

/** Sorts correctly and feeds tooling: `0.7.1-beta`, `0.5.0-dev`, `0.5.0`. */
export const canonicalOf = (v) =>
  v.channel === "release"
    ? v.version
    : v.channel === "dev"
      ? `${v.version}-dev`
      : hasCounter(v)
        ? `${v.version}-${v.channel}.${counterOf(v)}`
        : `${v.version}-${v.channel}`;

/** What a human quotes: `0.7.1 B`, `0.5.0 RC2`, `0.5.0 D`, `0.5.0 R`. */
export const displayOf = (v) => {
  if (v.channel === "release") return `${v.version} R`;
  if (v.channel === "dev") return `${v.version} D`;
  const mark = v.channel === "rc" ? "RC" : "B";
  return hasCounter(v) ? `${v.version} ${mark}${counterOf(v)}` : `${v.version} ${mark}`;
};

/**
 * Today, in the PROJECT's timezone — Pacific, where Amalgative is.
 *
 * ⛔⛔ `toISOString().slice(0, 10)` is UTC and stamped Draft's 0.6.0 B1 as
 * **2026-09-15** when it was cut at 17:36 PDT on the **14th** — a release dated a
 * day in the future, on the live download page, for seven hours of every day.
 *
 * ⚠⚠ **AND MACHINE-LOCAL DID NOT FIX IT, which is why this is PINNED.** The first
 * repair used the builder's own timezone. That is right on a laptop in Portland
 * and WRONG in CI, which runs in UTC — and CI builds everything that ships. The
 * artefacts on dl.amalgative.com were stamped by a runner, not by anyone's
 * laptop, so the version that reached testers still carried tomorrow's date.
 *
 * ⛔ Pinning also makes the date mean something stable: the DATE THE PROJECT CUT
 * IT, not where the machine was. Two people releasing the same commit from
 * different continents get one answer.
 *
 * ⚠ `en-CA` yields ISO `YYYY-MM-DD`, and the parts are read explicitly rather
 * than trusting a locale's format to stay put.
 */
const PROJECT_TZ = "America/Los_Angeles";

const partsIn = (tz, d) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);

/**
 * ⛔ **Refuse rather than degrade.** This assembled a date with `?? ""` for a
 * missing part, so anything unexpected in the parts produced `"--"` SILENTLY —
 * and that string does not stay a display bug. `version-sync` feeds it to
 * `Date.parse(builtOn + "T00:00:00Z")`, which yields `NaN`, so `EXPIRES_AT_MS`
 * is `NaN`, so `Date.now() > EXPIRES_AT_MS` is **false forever**: a beta that
 * never expires, shipped, with nothing said. The fallback direction was the
 * dangerous one, and a throw here is a failed build instead.
 */
const assemble = (parts) => {
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const [year, month, day] = [get("year"), get("month"), get("day")];
  const date = `${year}-${month}-${day}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`versionStrings: cannot form a date from Intl parts (got ${JSON.stringify(date)}).`);
  }
  return date;
};

/**
 * ⚠ **The zone is asserted by BEHAVIOUR, not by assuming Intl throws.** A node
 * built without full ICU is the whole risk here, and "it would raise RangeError"
 * is a claim about a build this project does not control. So: 03:00Z on the 15th
 * is the 14th in Pacific and the 15th in UTC. If this machine answers `2026-09-15`
 * the zone was not honoured, whatever the reason — and an unnoticed fall back to
 * UTC restores the exact bug the pin exists to fix, on whichever machine has the
 * wrong node, which is the machine nobody thinks to check.
 */
let zoneChecked = false;
const assertZoneWorks = () => {
  if (zoneChecked) return;
  const seen = assemble(partsIn(PROJECT_TZ, new Date("2026-09-15T03:00:00Z")));
  if (seen !== "2026-09-14") {
    throw new Error(
      `versionStrings: timezone ${PROJECT_TZ} is not honoured by this node ` +
        `(2026-09-15T03:00:00Z read as ${seen}, expected 2026-09-14). ` +
        `A node built without full ICU will stamp UTC dates into shipped builds.`,
    );
  }
  zoneChecked = true;
};

export const localDate = (d = new Date()) => {
  assertZoneWorks();
  return assemble(partsIn(PROJECT_TZ, d));
};

/**
 * Which update feeds a build on `channel` must be able to READ.
 *
 * ⛔⛔ **A BUILD POLLS ONE FEED, so a beta install never saw an RC manifest and an
 * RC install never saw a release.** Combined with every pre-release of `1.0.0`
 * carrying the plain version `1.0.0`, a tester on `1.0.0 B` was offered nothing,
 * ever — the updater checked successfully and found its own version.
 *
 * ⚠ The list is CUMULATIVE and forward-only: an rc build reads beta and rc, a
 * release build reads all three. So an install always moves forward, and a
 * RELEASE install is never offered a later beta — which is the property that
 * makes shipping betas and releases from one bucket safe.
 *
 * ⚠ `dev` is alone deliberately. A dev build is not on a ladder.
 */
export const feedsFor = (channel) =>
  channel === "dev"
    ? ["dev"]
    : channel === "release"
      ? ["beta", "rc", "release"]
      : channel === "rc"
        ? ["beta", "rc"]
        : ["beta"];

/**
 * ⚠ Draft has NO `endpointForChannel`, deliberately. Redline needs one because it
 * REWRITES an existing endpoint string; `version-sync.mjs` here DERIVES the whole
 * endpoint from `v.channel` every run, so a build already polls its own channel's
 * feed and a rewriter would be a second way to say the same thing — with the two
 * free to disagree. `feedsFor` above decides what a feed CONTAINS; the derivation
 * decides which one a build reads.
 */
