import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUpdaterStore } from "./updaterStore";
import { CHECK_INTERVAL_MS, ESCALATE_AFTER_MS, prominence } from "../updater/core/policy";
import type { UpdaterHost, UpdateOffer } from "../updater/core/host";

/**
 * The store between `updates.md` §5's pure rules and the platform that performs
 * them.
 *
 * `policy.test.ts` already moves time through the RULES. What is untested until
 * here is the part that can only be wrong in a store: which host calls happen,
 * what `firstSeenMs` does across two checks, and whether "Later" leaves the
 * offer standing. Those are the three things §5 is most explicit about and none
 * of them is visible from a pure function.
 *
 * ⚠ **The host is a fake, and it COUNTS its calls.** Half of what this file
 * asserts is that a call did NOT happen — a check that was skipped, an install
 * that was never reached — and "the state did not change" is much weaker
 * evidence for that than "the host was not asked".
 */

function fakeHost(offer: UpdateOffer | null, opts: { supported?: boolean } = {}) {
  const calls = { check: 0, download: 0, install: 0 };
  const host: UpdaterHost = {
    isSupported: () => opts.supported !== false,
    async check() {
      calls.check++;
      return offer;
    },
    async download(onProgress) {
      calls.download++;
      onProgress(50, 100);
      onProgress(100, 100);
    },
    async installAndRestart() {
      calls.install++;
    },
  };
  return { host, calls };
}

const OFFER: UpdateOffer = { version: "0.6.0", notes: "Fixes things.", bytes: null };

/** A fixed clock. Nothing in the updater may read `Date.now()` for itself. */
const T0 = 1_800_000_000_000;

beforeEach(() => {
  useUpdaterStore.getState().reset();
});

describe("what the silent check is allowed to do", () => {
  it("does not ask the host at all when automatic checks are off", async () => {
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, false);

    expect(calls.check, "a switched-off check still reached the network").toBe(0);
    expect(useUpdaterStore.getState().stage).toBe("idle");
  });

  it("⚠ asks anyway when the drafter asked — `explicit` skips the switch", async () => {
    // §5.1's rule. Answering "you have automatic checks turned off" to somebody
    // who has just clicked Check for Updates answers a different question.
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, false, true);

    expect(calls.check).toBe(1);
    expect(useUpdaterStore.getState().version).toBe("0.6.0");
  });

  it("⚠ skips a silent re-check inside the four-hour interval, and takes it after", async () => {
    const { host, calls } = fakeHost(null);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, true);
    expect(calls.check, "the first check is §5's 'app start'").toBe(1);

    await useUpdaterStore.getState().runCheck(T0 + CHECK_INTERVAL_MS - 1, true);
    expect(calls.check, "checked again inside the interval").toBe(1);

    await useUpdaterStore.getState().runCheck(T0 + CHECK_INTERVAL_MS, true);
    expect(calls.check).toBe(2);
  });

  it("does nothing on a build that cannot update itself", async () => {
    // False in `npm run dev`, which has no Tauri runtime.
    const { host, calls } = fakeHost(OFFER, { supported: false });
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, true, true);

    expect(calls.check).toBe(0);
    expect(useUpdaterStore.getState().stage).toBe("idle");
  });
});

describe("⚠⚠ the seven-day clock, which is the rule a dismissal must not reset", () => {
  it("keeps `firstSeenMs` across a re-check of the SAME offer", async () => {
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, true);
    expect(useUpdaterStore.getState().firstSeenMs).toBe(T0);

    // Six days later, the same version is still what the feed offers.
    const later = T0 + 6 * 86_400_000;
    await useUpdaterStore.getState().runCheck(later, true);

    expect(
      useUpdaterStore.getState().firstSeenMs,
      "the clock restarted, so §5's escalation would never fire for a drafter " +
        "who leaves the app running",
    ).toBe(T0);
  });

  it("⚠ and the escalation actually arrives — the same offer goes prominent on day 7", async () => {
    // ⚠ A POSITIVE CONTROL on the assertion above. "firstSeenMs did not move" is
    // only worth anything if something downstream reads it, so this drives the
    // consequence rather than the field.
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, true);
    const s1 = useUpdaterStore.getState();
    expect(prominence(T0 + ESCALATE_AFTER_MS - 1, s1)).toBe("quiet");

    await useUpdaterStore.getState().runCheck(T0 + 6 * 86_400_000, true);
    const s2 = useUpdaterStore.getState();
    expect(prominence(T0 + ESCALATE_AFTER_MS, s2)).toBe("prominent");
  });

  it("restarts the clock for a NEW version, which is a new offer", async () => {
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);

    const later = T0 + CHECK_INTERVAL_MS;
    const next = fakeHost({ ...OFFER, version: "0.7.0" });
    useUpdaterStore.setState({ host: next.host });
    await useUpdaterStore.getState().runCheck(later, true);

    expect(useUpdaterStore.getState().version).toBe("0.7.0");
    expect(
      useUpdaterStore.getState().firstSeenMs,
      "a build a drafter has never been offered is not one they have been living with",
    ).toBe(later);
  });

  it('⚠ "Later" leaves the offer, the stage and the clock exactly where they were', async () => {
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);

    const before = useUpdaterStore.getState();
    useUpdaterStore.getState().dismiss();
    const after = useUpdaterStore.getState();

    expect(after.stage).toBe("available");
    expect(after.version).toBe(before.version);
    expect(
      after.firstSeenMs,
      "dismissing reset the clock, so clicking Later every day keeps the " +
        "indicator quiet forever — the one outcome §5's escalation exists to prevent",
    ).toBe(T0);
  });
});

describe("what a check settles", () => {
  it("returns to idle and forgets the offer when the feed has nothing", async () => {
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);
    expect(useUpdaterStore.getState().stage).toBe("available");

    // The offer is withdrawn — a build pulled after a bad release (§8).
    useUpdaterStore.setState({ host: fakeHost(null).host });
    await useUpdaterStore.getState().runCheck(T0 + CHECK_INTERVAL_MS, true);

    const s = useUpdaterStore.getState();
    expect(s.stage).toBe("idle");
    expect(s.version, "a withdrawn offer was still on screen").toBeNull();
    expect(s.firstSeenMs).toBeNull();
  });

  it("⚠ moves `lastCheckedMs` even when the check FAILED", async () => {
    // Otherwise an offline machine retries on every tick of the minute ticker
    // for as long as it is offline.
    const host: UpdaterHost = {
      isSupported: () => true,
      check: () => Promise.reject(new Error("offline")),
      download: async () => {},
      installAndRestart: async () => {},
    };
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, true);

    const s = useUpdaterStore.getState();
    expect(s.stage).toBe("error");
    expect(s.lastCheckedMs).toBe(T0);
    expect(s.error).toContain("offline");
  });
});

describe("⚠⚠ an explicit check must not throw away a download — found by USE", () => {
  /**
   * Driving the panel found this. The update had finished downloading, the
   * indicator read "Update ready — restart to install", and Help ▸ Check for
   * Updates… put it back to "Update available" — 60 MB to fetch again, with
   * nothing on screen saying anything had been lost.
   *
   * ⚠ The rule was ALREADY WRITTEN, in `shouldCheck`: *"never re-check while an
   * offer is downloading or ready — the answer would be discarded and the
   * progress lost."* The store's `explicit` flag skipped that function whole, so
   * the rule was correct and unreachable. A guard routed around is not a guard.
   */
  it("leaves a READY update alone, and does not re-download it", async () => {
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);
    await useUpdaterStore.getState().startDownload();
    expect(useUpdaterStore.getState().stage).toBe("ready");

    await useUpdaterStore.getState().runCheck(T0 + 1, true, true);

    expect(calls.check, "the explicit check went back to the feed").toBe(1);
    expect(
      useUpdaterStore.getState().stage,
      "a finished download was discarded by asking whether there was an update",
    ).toBe("ready");
  });

  it("leaves a RUNNING download alone, which is the worse case", async () => {
    // Mid-download the old behaviour orphaned the transfer AND lost its
    // progress, because `startDownload`'s promise was still writing bytes into
    // a state the check had already replaced.
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);
    useUpdaterStore.setState({ stage: "downloading", bytesDone: 40, bytesTotal: 100 });

    await useUpdaterStore.getState().runCheck(T0 + 1, true, true);

    expect(calls.check).toBe(1);
    const s = useUpdaterStore.getState();
    expect(s.stage).toBe("downloading");
    expect(s.bytesDone, "progress was reset under a running download").toBe(40);
  });

  it("⚠ still asks when there is nothing in flight — the guard is not a blanket", async () => {
    // A POSITIVE CONTROL. Refusing every explicit check would pass both tests
    // above and break the one thing §5.1 asks for.
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().runCheck(T0, false, true);

    expect(calls.check).toBe(1);
    expect(useUpdaterStore.getState().stage).toBe("available");
  });
});

describe("the download, which never installs by itself", () => {
  it("runs from `available` to `ready` and reports progress on the way", async () => {
    const { host, calls } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);

    await useUpdaterStore.getState().startDownload();

    expect(calls.download).toBe(1);
    const s = useUpdaterStore.getState();
    expect(s.stage).toBe("ready");
    expect(s.bytesDone).toBe(100);
    expect(s.bytesTotal).toBe(100);
    expect(
      calls.install,
      "⚠⚠ the download installed by itself — §5's first 'never', and the one " +
        "that restarts a drafting application without being asked",
    ).toBe(0);
  });

  it("refuses to download when there is no offer", async () => {
    const { host, calls } = fakeHost(null);
    useUpdaterStore.setState({ host });

    await useUpdaterStore.getState().startDownload();

    expect(calls.download).toBe(0);
    expect(useUpdaterStore.getState().stage).toBe("idle");
  });

  it("⚠ a failed download does not leave a `ready` update that is not there", async () => {
    const { host } = fakeHost(OFFER);
    useUpdaterStore.setState({ host });
    await useUpdaterStore.getState().runCheck(T0, true);

    useUpdaterStore.setState({
      host: { ...host, download: () => Promise.reject(new Error("connection lost")) },
    });
    await useUpdaterStore.getState().startDownload();

    const s = useUpdaterStore.getState();
    expect(s.stage).toBe("error");
    expect(s.error).toContain("connection lost");
  });
});

describe("⚠ the fake host is really being driven", () => {
  it("fails the way a real one would if the store stopped calling it", async () => {
    // A positive control on this whole file: every "did not happen" assertion
    // above is worthless if `check` were never wired to the store at all.
    const spy = vi.fn(async () => OFFER);
    useUpdaterStore.setState({
      host: {
        isSupported: () => true,
        check: spy,
        download: async () => {},
        installAndRestart: async () => {},
      },
    });

    await useUpdaterStore.getState().runCheck(T0, true);

    expect(spy).toHaveBeenCalledTimes(1);
  });
});
