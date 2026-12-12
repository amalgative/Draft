/**
 * Whether a §10.4 macro is replaying — a LEAF, importing nothing.
 *
 * ⚠⚠ **It lived in `macroReplay.ts`, and a command that asked could not.**
 * `macroReplay` imports `submitLine`, which reaches the registry, which imports
 * every command — so `plotCommand` asking "am I being replayed?" closed a cycle
 * and the registry ran with half its commands still `undefined`. The failure is
 * `Cannot read properties of undefined (reading 'id')` at import time, which
 * names neither the cycle nor the command that caused it.
 *
 * ⚠ **The same fix as `editingElsewhere.ts`**, and for the same reason: one fact
 * two layers need is not a reason for the lower one to import the higher. A leaf
 * cannot participate in a cycle at all.
 *
 * ⚠ **Why a command asks.** `PLOT` opens a dialog when a window is there and
 * asks at the prompt otherwise — and a replay drives §10.4's command line, so it
 * must take the typed route or hang on a modal nothing types into.
 */

let running: { abort: boolean; name: string } | null = null;

/** The macro being replayed, or null. */
export const replayInFlight = (): string | null => (running ? running.name : null);

/** ⚠ For `macroReplay` alone — the scheduler owns this, everything else reads it. */
export function setReplay(next: { abort: boolean; name: string } | null): void {
  running = next;
}

/** The live record, so the scheduler can flip `abort` on the object it started. */
export function replayRecord(): { abort: boolean; name: string } | null {
  return running;
}
