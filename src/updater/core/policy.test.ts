import { describe, expect, it } from "vitest";
import {
  CHECK_INTERVAL_MS,
  ESCALATE_AFTER_MS,
  IDLE,
  explicitResult,
  indicatorLabel,
  prominence,
  shouldCheck,
  type UpdateState,
  type UpdaterText,
} from "./policy";

const at = (over: Partial<UpdateState>): UpdateState => ({ ...IDLE, ...over });

/**
 * ⚠⚠ **A FIXTURE, not Draft's catalogue** — and that is the point of the
 * contract rather than a convenience here.
 *
 * These tests were asserting English sentences (*"Downloading update — 25%"*)
 * when the sentences lived in `policy.ts`. Every one of them is really about
 * the LOGIC: which branch was chosen, and what number reached it. Markers say
 * that directly, so *"never reports more than 100%"* is now a test about 100
 * and not about the word *Downloading*.
 *
 * ⚠ It also keeps `core/`'s own test host-agnostic, which is the module's whole
 * premise — `updaterText.test.ts` covers Draft's binding and its catalogue keys.
 */
const TEXT: UpdaterText = {
  updateAvailable: "AVAILABLE",
  updateAvailableVersion: (version) => `AVAILABLE:${version}`,
  downloading: "DOWNLOADING",
  downloadingPercent: (percent) => `DOWNLOADING:${percent}`,
  readyRestart: "READY",
  anUpdateIsAvailable: "R_AVAILABLE",
  updateAvailableVersionSentence: (version) => `R_AVAILABLE:${version}`,
  anUpdateIsDownloading: "R_DOWNLOADING",
  downloadingVersion: (version) => `R_DOWNLOADING:${version}`,
  anUpdateIsReady: "R_READY",
  versionReadyToInstall: (version) => `R_READY:${version}`,
  couldNotCheck: (reason) => `R_ERROR:${reason}`,
  unknownError: "UNKNOWN",
  checking: "R_CHECKING",
  upToDate: (version) => `R_UPTODATE:${version}`,
  packageManaged: "PKG",
  cannotSelfUpdate: "NOSELF",
};
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("when to check (updates.md §5: app start, then every 4 h)", () => {
  it("checks on a build that has never checked", () => {
    expect(shouldCheck(1_000, at({ lastCheckedMs: null }), true)).toBe(true);
  });

  it("⚠ tells 'never checked' apart from 'checked at the epoch'", () => {
    // The reason `lastCheckedMs` is nullable rather than 0. With a zero
    // sentinel these two are the same state and only one of them should check.
    expect(shouldCheck(0, at({ lastCheckedMs: null }), true)).toBe(true);
    expect(shouldCheck(0, at({ lastCheckedMs: 0 }), true)).toBe(false);
  });

  it("waits the full interval, and goes exactly ON it", () => {
    const s = at({ lastCheckedMs: 0 });
    expect(shouldCheck(CHECK_INTERVAL_MS - 1, s, true)).toBe(false);
    expect(shouldCheck(CHECK_INTERVAL_MS, s, true)).toBe(true);
  });

  it("does nothing when the user turned automatic checks off", () => {
    expect(shouldCheck(9 * DAY, at({ lastCheckedMs: null }), false)).toBe(false);
  });

  /**
   * ⚠⚠ The stages that must NOT re-check, and why they differ.
   *
   * A second check over a running one throws the answer away. One over a
   * download loses the progress. But `available` DOES re-check — a newer build
   * can supersede an offer the user has been sitting on, and refusing would pin
   * them to the first version they were ever shown.
   */
  it("never re-checks over a running check, a download or a ready install", () => {
    for (const stage of ["checking", "downloading", "ready"] as const) {
      expect(shouldCheck(9 * DAY, at({ stage, lastCheckedMs: 0 }), true), stage).toBe(false);
    }
  });

  it("DOES re-check over an offer the user has not acted on", () => {
    expect(shouldCheck(9 * DAY, at({ stage: "available", lastCheckedMs: 0 }), true)).toBe(true);
  });
});

describe("how loudly to say it (§5: quiet, then prominent after 7 days)", () => {
  it("says nothing when there is nothing", () => {
    expect(prominence(0, at({ stage: "idle" }))).toBe("none");
    expect(prominence(0, at({ stage: "checking" }))).toBe("none");
    expect(prominence(0, at({ stage: "error" }))).toBe("none");
  });

  it("is quiet for the first seven days and prominent exactly on the seventh", () => {
    const s = at({ stage: "available", firstSeenMs: 0 });
    expect(prominence(6 * DAY, s)).toBe("quiet");
    expect(prominence(ESCALATE_AFTER_MS - 1, s)).toBe("quiet");
    expect(prominence(ESCALATE_AFTER_MS, s)).toBe("prominent");
  });

  /**
   * ⚠⚠ **THE RULE THIS EXISTS TO PROTECT.** `firstSeenMs` is when the OFFER was
   * first seen, not when the panel was last dismissed. If dismissing reset it,
   * clicking "Later" once a day would keep the indicator quiet forever — which
   * is precisely the outcome §5's escalation is written to prevent.
   */
  it("escalates from when the OFFER appeared, not from the last dismissal", () => {
    const seen = at({ stage: "available", firstSeenMs: 0 });
    // Eight days later, having clicked Later every day, it is still the same offer.
    expect(prominence(8 * DAY, seen)).toBe("prominent");
  });

  it("a downloaded update waiting to install is always prominent", () => {
    expect(prominence(0, at({ stage: "ready", firstSeenMs: 0 }))).toBe("prominent");
  });
});

describe("what the status bar says", () => {
  it("names the version in the offer", () => {
    expect(indicatorLabel(at({ stage: "available", version: "0.6.0" }), TEXT)).toBe(
      "AVAILABLE:0.6.0",
    );
    // ⚠ And the version-less branch is a DIFFERENT field, not the same one with
    // a hole left empty — which is what a `{version}` placeholder would give.
    expect(indicatorLabel(at({ stage: "available", version: null }), TEXT)).toBe("AVAILABLE");
  });

  it("is silent while checking and on error — the bar is not where those go", () => {
    expect(indicatorLabel(at({ stage: "checking" }), TEXT)).toBeNull();
    expect(indicatorLabel(at({ stage: "error", error: "offline" }), TEXT)).toBeNull();
    expect(indicatorLabel(IDLE, TEXT)).toBeNull();
  });

  it("shows a percentage only when the feed gave a length", () => {
    expect(indicatorLabel(at({ stage: "downloading", bytesDone: 50, bytesTotal: 200 }), TEXT)).toBe(
      "DOWNLOADING:25",
    );
    // ⚠ The case that produces "NaN%" if the total is used unguarded. The
    // marker makes that visible as a FIELD choice: no percentage is offered at
    // all, rather than a percentage that happens to read badly.
    expect(indicatorLabel(at({ stage: "downloading", bytesDone: 50, bytesTotal: null }), TEXT)).toBe(
      "DOWNLOADING",
    );
    expect(indicatorLabel(at({ stage: "downloading", bytesDone: 0, bytesTotal: 0 }), TEXT)).toBe(
      "DOWNLOADING",
    );
  });

  it("never reports more than 100% if the feed understated the length", () => {
    expect(indicatorLabel(at({ stage: "downloading", bytesDone: 300, bytesTotal: 200 }), TEXT)).toBe(
      "DOWNLOADING:100",
    );
  });
});

describe("an EXPLICIT check answers either way (§5.1)", () => {
  it("says you are up to date, with the version, when there is nothing", () => {
    expect(explicitResult(IDLE, "0.5.0 B1", TEXT, "appimage")).toBe("R_UPTODATE:0.5.0 B1");
  });

  it("reports the failure rather than staying silent", () => {
    expect(explicitResult(at({ stage: "error", error: "offline" }), "0.5.0 B1", TEXT, "appimage")).toBe(
      "R_ERROR:offline",
    );
    // ⚠ And a failure with NO message of its own takes the host's word for it,
    // rather than the module inventing one — the `renderFailure` lesson.
    expect(explicitResult(at({ stage: "error", error: null }), "0.5.0 B1", TEXT, "appimage")).toBe(
      "R_ERROR:UNKNOWN",
    );
  });

  it("never returns an empty answer for any stage", () => {
    // The whole point of §5.1: silence is not a result. A stage added later
    // without a sentence would fail here rather than show the user nothing.
    for (const stage of ["idle", "checking", "available", "downloading", "ready", "error"] as const) {
      expect(explicitResult(at({ stage, version: "0.6.0" }), "0.5.0 B1", TEXT, "appimage"), stage).not.toHaveLength(0);
    }
  });
});
