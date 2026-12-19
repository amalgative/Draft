import { useEffect, useReducer } from "react";
import { bus } from "../ipc/bus";
import { registry } from "../commands/registry";
import { availabilityOf, unavailableReason } from "../commands/availability";
import type { CommandSession } from "../commands/session";

/**
 * Why each command cannot run right now — for every surface that draws a button
 * (spec.md §11.3–§11.6).
 *
 * Returns a LOOKUP rather than a map, because the answer depends on live state:
 * a map computed at render time for 499 commands would be 499 predicate calls
 * per frame to answer a question about the 19 that have one.
 *
 * ⚠ Those two figures said **134** and **six** from the day this was written
 * until 2026-08-30, by which point they were 264 and 16. The argument survived
 * being wrong — it gets stronger as the registry grows, which is exactly why
 * nobody re-read it. **Counted, not estimated:** `registry.all().length`, and
 * `registry.all().filter((c) => c.unavailable !== undefined).length` — the same
 * field `unavailableReason` reads, so the count answers this sentence's
 * question rather than a neighbouring one.
 *
 * **Re-rendered on `session:repaint`**, which is what every command effect
 * emits. That is the coarse signal on purpose: the things these predicates read
 * — the undo stack, the layouts, the block table, the current space — change
 * only as a result of a command, and there is no finer event that covers all
 * four. `drawing:opened` is the other way they change at once.
 */
export function useAvailability(session: CommandSession): (id: string) => string | null {
  const [, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const offs = [bus.on("session:repaint", bump), bus.on("drawing:opened", bump)];
    return () => offs.forEach((off) => off());
  }, []);

  // Deliberately NOT memoised: it reads live state when called, and a stale
  // closure would grey the wrong things until the next repaint.
  return (id: string) => {
    const def = registry.get(id);
    if (!def) return null;
    return unavailableReason(def, availabilityOf(session.currentDrawing()));
  };
}
