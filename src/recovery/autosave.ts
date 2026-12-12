import type { RecoveryStore } from "./recoveryStore";

/**
 * **WHEN a recovery copy is written, and when it is thrown away** (spec.md
 * §13.3) — every rule, with the world injected so each one is testable.
 *
 * ⚠⚠ **Pure on purpose.** The timer, the document store, the settings and the
 * serializer are all handed in (`autosaveRuntime.ts` does the handing), because
 * a rule that can only be reached through a running window is a rule no test
 * here can hold — the lesson `closeDecision.ts` records for the close dialog.
 *
 * ## The rules
 *
 * 1. **Only a drawing with unsaved changes has a copy.** A drawing that is not
 *    `modified` has its copy DELETED — that is how a SAVE removes it, whichever
 *    door the save came through, because every one ends in `markSaved`.
 * 2. **A copy is written once the drawing has been changed-and-not-copied for
 *    the interval** (`SAVETIME`, default 10 minutes), timed from the first
 *    change since the last copy — the conventional rule.
 * 3. **Never twice for the same state.** `editCount` is remembered at each
 *    write; an unchanged drawing is not rewritten however long it sits dirty.
 * 4. **Never while a command is mid-gesture.** A due copy waits for the
 *    session to go IDLE, which is the conventional rule too and the state SAVE itself
 *    snapshots in: `session.run` cancels the running command before SAVE runs,
 *    so a save never sees half a command. A copy must not see what a save
 *    cannot.
 * 5. **A closed drawing's copy is deleted.** Closing asked the drafter first
 *    (`closeGuard`, the close dialog); a discard they chose is not a crash.
 * 6. **Off means off.** With `AUTOSAVE` off nothing is written, and this run's
 *    copies are deleted rather than left to go stale.
 * 7. **Browser only: a hidden tab is copied at once** (`flush`, W2's rule).
 *
 * ⚠ **ONE scheduler for both builds.** W2 built its own `Autosaver` for the
 * browser on a fixed ten-minute constant; the two were merged here on
 * 2026-09-23 and its rules are 1, 3, 5 and 7 above plus the save-time record
 * (`lastSavedAt`). `AUTOSAVE` and `SAVETIME` govern both builds.
 *
 * ⚠ Every store call runs through ONE queue, in order. A write already in
 * flight when the drafter presses Ctrl+S must land BEFORE the delete the save
 * causes, or a stale copy would outlive the save and be offered after the next
 * crash as though it were newer work.
 */

export const AUTOSAVE_DEFAULT_MINUTES = 10;
export const AUTOSAVE_MIN_MINUTES = 1;
export const AUTOSAVE_MAX_MINUTES = 120;

/**
 * How often the scheduler looks. The INTERVAL is the drafter's; this is only
 * how finely it is honoured, and how soon a deferred copy follows the end of
 * the command that deferred it.
 */
export const AUTOSAVE_CHECK_MS = 15_000;

/**
 * The interval in ms, from a number that came out of a file a drafter can edit.
 *
 * ⚠ Clamped rather than refused: this runs on every tick, and there is nobody
 * to refuse to. `SAVETIME` refuses at the door; this keeps a hand-edited `0` or
 * `"ten"` from becoming a copy written on every tick or never.
 */
export function autosaveInterval(minutes: unknown): number {
  const m =
    typeof minutes === "number" && Number.isFinite(minutes) ? minutes : AUTOSAVE_DEFAULT_MINUTES;
  return Math.min(AUTOSAVE_MAX_MINUTES, Math.max(AUTOSAVE_MIN_MINUTES, m)) * 60_000;
}

/** What the scheduler needs to know about one open drawing. */
export interface AutosaveDoc {
  /** Stable for the document's life — the drawing's id. */
  readonly key: string;
  readonly modified: boolean;
  /** `Drawing.editCount`: moves on every change and on nothing else. */
  readonly editCount: number;
  /** No command running and no prompt outstanding (`CommandSession.idle`). */
  readonly idle: boolean;
  /** What its tab is called (`documentLabel`). */
  readonly label: string;
  /** Its save target, or null. */
  readonly filePath: string | null;
  /** The drawing and its log as SAVE would write them, now. */
  snapshot(): { readonly doc: string; readonly versions: string | null };
}

export interface AutosaveDeps {
  readonly store: RecoveryStore;
  readonly docs: () => readonly AutosaveDoc[];
  readonly settings: () => { readonly enabled: boolean; readonly minutes: unknown };
  readonly now: () => number;
  /**
   * A write or delete failed. Called ONCE per run of failures, not on every
   * tick: a full disk would otherwise print the same red line every 15 seconds.
   */
  readonly report?: (error: unknown) => void;
}

interface Track {
  /** `editCount` at the last copy written, or null when there is none of this state. */
  written: number | null;
  /** When a change not yet copied was first seen. */
  dirtySince: number | null;
  /**
   * When the drawing was last saved or opened clean from a file (W2's rule):
   * a clean drawing WITH a path when first seen was just opened or saved; a
   * clean one without is a blank `Drawing1`, never saved at all.
   */
  lastSavedAt: number | null;
  /** Dirty at the last look — so clean after it is a SAVE. */
  wasModified: boolean;
}

/** What a pass may do. */
type Pass =
  | { readonly kind: "tick" }
  | { readonly kind: "sync" }
  | { readonly kind: "flush" }
  | { readonly kind: "one"; readonly key: string };

export class Autosaver {
  private readonly track = new Map<string, Track>();
  /** Keys this run has a copy of in the store. */
  private readonly held = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private failing = false;
  private syncQueued = false;

  constructor(private readonly deps: AutosaveDeps) {}

  /** Keys with a copy in the store — for tests and for `restore.ts`. */
  holds(key: string): boolean {
    return this.held.has(key);
  }

  /**
   * A drawing changed. Cheap and synchronous — it runs on every repaint — so
   * it only starts the clock and notes a save; the next pass decides.
   */
  observe(): void {
    const now = this.deps.now();
    for (const d of this.deps.docs()) this.see(d, now);
  }

  /** The interval clock: write whatever is due. */
  tick(): Promise<void> {
    return this.enqueue(async () => void (await this.pass({ kind: "tick" })), undefined);
  }

  /**
   * Something changed that may make a copy UNNEEDED — a save, a close, the
   * switch turned off. Deletes only; never writes.
   *
   * ⚠ Coalesced: a burst of changes queues one pass, not one per change.
   */
  sync(): Promise<void> {
    if (this.syncQueued) return this.queue.then(() => undefined);
    this.syncQueued = true;
    return this.enqueue(async () => {
      this.syncQueued = false;
      await this.pass({ kind: "sync" });
    }, undefined);
  }

  /**
   * **Copy every changed dirty drawing NOW** — the browser's tab-hidden trigger
   * (W2's rule, kept). Resolves how many copies were written.
   *
   * ⚠⚠ **It skips the interval AND the idle rule, and that is the trade.** A
   * browser may discard a hidden tab to save memory, which fires nothing; being
   * hidden is the last moment the page is sure to run. A drafter switching
   * windows with `LINE` still asking for a point is the commonest way to hide a
   * tab, so a flush that waited for idle would skip the case it exists for.
   * What a copy then holds is what the command has COMMITTED so far — each
   * `history.execute` is whole — which is what SAVE would have written had it
   * been pressed at that moment, minus the half-drawn rubber band.
   */
  flush(): Promise<number> {
    return this.enqueue(() => this.pass({ kind: "flush" }), 0);
  }

  /**
   * Write ONE drawing's copy now, whatever the interval says — `restore.ts`
   * calls this before it discards the copy it restored from, so there is never
   * a moment with no copy at all.
   *
   * Resolves whether the drafter's policy is now met: a copy is held, or
   * `AUTOSAVE` is off and none is wanted. ⚠ The second case matters — with
   * copies switched off the old copy must still be let go once restored, or it
   * would be offered after every later crash long after the work was saved.
   */
  writeNow(key: string): Promise<boolean> {
    return this.enqueue(async () => {
      await this.pass({ kind: "one", key });
      return this.held.has(key) || !this.deps.settings().enabled;
    }, false);
  }

  /**
   * ⛔ **Every public method here RESOLVES — none rejects.** The runtime fires
   * them from a timer and from subscriptions, where there is nobody to hand a
   * rejection to, so a failure is REPORTED (`deps.report`, once per run of
   * failures) and the call resolves with `fallback`. Asserted by
   * `autosave.test.ts`'s "never rejects" case, which is what the runtime's
   * `void-safe` claims name.
   *
   * ⚠ The queue survives a failed job too, or one bad write would stop
   * autosave for the rest of the session with nothing said.
   */
  private enqueue<T>(job: () => Promise<T>, fallback: T): Promise<T> {
    const next = this.queue.then(job).catch((err: unknown) => {
      if (!this.failing) this.deps.report?.(err);
      this.failing = true;
      return fallback;
    });
    this.queue = next;
    return next;
  }

  /** Start following a drawing the first time it is seen, and note its saves. */
  private see(d: AutosaveDoc, now: number): Track {
    let t = this.track.get(d.key);
    if (!t) {
      t = {
        written: null,
        dirtySince: null,
        lastSavedAt: !d.modified && d.filePath ? now : null,
        wasModified: d.modified,
      };
      this.track.set(d.key, t);
    } else if (t.wasModified && !d.modified) {
      t.lastSavedAt = now;
    }
    t.wasModified = d.modified;
    if (d.modified && t.written !== d.editCount && t.dirtySince === null) t.dirtySince = now;
    return t;
  }

  private async attempt(op: () => Promise<void>): Promise<boolean> {
    try {
      await op();
      this.failing = false;
      return true;
    } catch (err) {
      if (!this.failing) this.deps.report?.(err);
      this.failing = true;
      return false;
    }
  }

  private async drop(key: string): Promise<void> {
    if (!this.held.has(key)) return;
    if (await this.attempt(() => this.deps.store.delete(key))) this.held.delete(key);
  }

  /** One pass over every open drawing. Resolves how many copies it wrote. */
  private async pass(mode: Pass): Promise<number> {
    const { enabled, minutes } = this.deps.settings();
    const interval = autosaveInterval(minutes);
    const now = this.deps.now();
    const docs = this.deps.docs();
    const open = new Set(docs.map((d) => d.key));
    let written = 0;

    // Rule 5 — closed drawings.
    for (const key of [...this.held]) if (!open.has(key)) await this.drop(key);
    for (const key of [...this.track.keys()]) if (!open.has(key)) this.track.delete(key);

    for (const d of docs) {
      const t = this.see(d, now);
      // Rules 1 and 6 — nothing unsaved, or switched off.
      if (!enabled || !d.modified) {
        t.written = null;
        t.dirtySince = null;
        await this.drop(d.key);
        continue;
      }
      // Rule 3 — this state is already copied.
      if (t.written === d.editCount) continue;
      if (mode.kind === "sync") continue;
      if (mode.kind === "one" && mode.key !== d.key) continue;
      if (mode.kind === "tick") {
        // Rule 2 — not due yet.
        if (now - (t.dirtySince ?? now) < interval) continue;
        // Rule 4 — mid-gesture: wait for the next tick.
        if (!d.idle) continue;
      }
      const edit = d.editCount;
      // ⚠ The snapshot inside the attempt: it is SAVE's serializer, and a
      // drawing it cannot serialize is a failure to report, not a reason to stop.
      const ok = await this.attempt(() => {
        const snap = d.snapshot();
        return this.deps.store.write(d.key, {
          ...snap,
          meta: {
            label: d.label,
            originalPath: d.filePath,
            autosavedAt: now,
            lastSavedAt: t.lastSavedAt,
            origin: "autosave",
          },
        });
      });
      if (ok) {
        this.held.add(d.key);
        t.written = edit;
        t.dirtySince = null;
        written++;
      }
    }
    return written;
  }
}
