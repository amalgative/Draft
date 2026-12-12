import { create } from "zustand";
import { failureText } from "../failureText";
import {
  IDLE,
  shouldCheck,
  type UpdateState,
} from "../updater/core/policy";
import type { UpdaterHost } from "../updater/core/host";
import { draftUpdaterHost } from "../updater/draftUpdaterHost";

/**
 * The update flow's live state — `updates.md` §5.
 *
 * ⚠ The DECISIONS live in `updater/core/policy.ts` and are pure; this holds the
 * result and calls the host. Anything here that started deciding for itself
 * would be a rule no test can move time through.
 *
 * ⚠⚠ **`firstSeenMs` is set once per OFFER and never on dismissal.** Re-checking
 * while an offer is already on screen must not reset it, or §5's seven-day
 * escalation never fires for a user who clicks "Later" every day. The guard is
 * the `version` comparison below: a NEW version is a new offer, the same version
 * is the same one the user has been living with.
 */
interface UpdaterStore extends UpdateState {
  readonly host: UpdaterHost;
  /** Run a check. `explicit` is a user-initiated one, which reports either way. */
  runCheck(now: number, autoCheck: boolean, explicit?: boolean): Promise<void>;
  startDownload(): Promise<void>;
  dismiss(): void;
  reset(): void;
}

export const useUpdaterStore = create<UpdaterStore>((set, get) => ({
  ...IDLE,
  host: draftUpdaterHost,

  async runCheck(now, autoCheck, explicit = false) {
    const s = get();
    if (!s.host.isSupported()) return;
    /**
     * ⚠⚠ **The IN-FLIGHT guard binds an explicit check too, and this was a
     * DEFECT found by using the app.** `explicit` used to skip `shouldCheck`
     * whole — and `shouldCheck` is where the rule "never re-check while an offer
     * is downloading or ready" lives. So Help ▸ Check for Updates… on a build
     * that had just finished downloading threw the download away: the indicator
     * fell from "Update ready — restart to install" back to "Update available",
     * and the drafter had to fetch 60 MB again. Mid-download it was worse — the
     * in-flight transfer was orphaned and its progress lost.
     *
     * ⚠ It still ANSWERS: the caller reads the state back and runs it through
     * `explicitResult`, so §5.1's "a result either way" holds. Returning early
     * here suppresses the network call, not the sentence.
     */
    if (s.stage === "checking" || s.stage === "downloading" || s.stage === "ready") return;
    // ⚠ The INTERVAL and the switch govern only the SILENT check. "Check for
    // Updates…" is a question the user asked, and answering "not yet, come back
    // in three hours" would be absurd.
    if (!explicit && !shouldCheck(now, s, autoCheck)) return;

    set({ stage: "checking", error: null });
    try {
      const offer = await s.host.check();
      if (!offer) {
        set({ stage: "idle", version: null, notes: null, firstSeenMs: null, lastCheckedMs: now });
        return;
      }
      const sameOffer = get().version === offer.version && get().firstSeenMs !== null;
      set({
        stage: "available",
        version: offer.version,
        notes: offer.notes,
        bytesTotal: offer.bytes,
        bytesDone: 0,
        error: null,
        firstSeenMs: sameOffer ? get().firstSeenMs : now,
        lastCheckedMs: now,
      });
    } catch (e) {
      // ⚠ A failed check keeps `lastCheckedMs` moving. Otherwise an offline
      // machine retries on every timer tick for as long as it is offline.
      set({ stage: "error", error: failureText(e), lastCheckedMs: now });
    }
  },

  async startDownload() {
    const s = get();
    if (s.stage !== "available") return;
    set({ stage: "downloading", bytesDone: 0 });
    try {
      await s.host.download((done, total) => set({ bytesDone: done, bytesTotal: total }));
      set({ stage: "ready" });
    } catch (e) {
      set({ stage: "error", error: failureText(e) });
    }
  },

  /**
   * "Later" — closes the panel and nothing else.
   *
   * ⚠⚠ It deliberately does NOT touch `firstSeenMs`, `stage` or `version`. The
   * offer is still available and the indicator still shows it; §5 escalates
   * because the user kept choosing Later, so dismissing must leave the clock
   * running. This function existing and doing almost nothing IS the rule.
   */
  dismiss() {
    /* intentionally empty — see above */
  },

  reset() {
    set({ ...IDLE });
  },
}));
