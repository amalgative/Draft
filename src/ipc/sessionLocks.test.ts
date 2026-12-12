import { describe, expect, it } from "vitest";
import { adoptSession, type LocksLike } from "./sessionLocks";

/**
 * `adoptSession` — the browser's half of the recovery contract's rule 4: an
 * ended visit's copies are offered to ONE tab at a time. A fake of the two
 * Web Locks calls it makes; the real API has not been driven here.
 */
function fakeLocks(held: Set<string>): LocksLike & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    request(name: string, a: unknown, b?: unknown): Promise<unknown> {
      asked.push(name);
      const cb = (typeof a === "function" ? a : b) as (lock: unknown) => Promise<unknown>;
      if (held.has(name)) return cb(null);
      held.add(name);
      return cb({ name });
    },
    async query() {
      return { held: [...held].map((name) => ({ name })) };
    },
  } as LocksLike & { asked: string[] };
}

describe("adoptSession", () => {
  it("takes an ENDED visit's lock, and a second tab then cannot", async () => {
    const held = new Set<string>();
    const tab1 = fakeLocks(held);
    const tab2 = fakeLocks(held);
    expect(await adoptSession("gone", tab1)).toBe(true);
    expect(await adoptSession("gone", tab2), "two tabs adopted one visit").toBe(false);
    expect(tab1.asked).toEqual(["amalgative-draft-session:gone"]);
  });

  it("refuses a visit whose page is still open", async () => {
    const held = new Set(["amalgative-draft-session:open"]);
    expect(await adoptSession("open", fakeLocks(held))).toBe(false);
  });

  it("without Web Locks it errs toward OFFERING — a duplicate, never a loss", async () => {
    expect(await adoptSession("any", null)).toBe(true);
  });
});
