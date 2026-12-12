import { describe, expect, it, vi } from "vitest";
import { createDrawing, Drawing } from "./drawing";
import {
  displayHandle,
  isAuthorTag,
  makeLine,
  mintAuthorTag,
  parseAuthorTag,
  parseHandle,
  parseScopedHandle,
} from "./entity";
import { pt } from "../geometry/vec";

/**
 * Author-scoped ids (`spec.md` §18.2, `plan.md` 7.1a).
 *
 * ⚠⚠ **The first slice of versioning, and the only one that is not optional.**
 * Ids are per-drawing monotonic handles, so two drafters working at once mint
 * the SAME id for different entities — and every merge rule in §18.3 is
 * meaningless if a handle does not identify one thing. A version system does not
 * break this; it is what exposes it.
 *
 * ⚠ **Unscoped is the default and stays legal**, which is the whole
 * compatibility story: every existing file, every existing test and every
 * single-author session mints exactly the ids it always did.
 */
describe("an id can say who minted it", () => {
  it("mints exactly what it always did when there is no tag", () => {
    // 55 tests in this repo assert literal handles, and every saved drawing
    // carries them. A format change that was not opt-in would be a migration
    // wearing a fix's clothes.
    const d = new Drawing("d", "test");
    expect(d.author).toBe("");
    expect(d.nextId()).toBe("1");
    expect(d.nextId()).toBe("2");
  });

  it("scopes the NEXT id once a tag is set, and leaves the sequence alone", () => {
    const d = new Drawing("d", "test");
    expect(d.nextId()).toBe("1");
    d.setAuthorTag("k7");
    // The hex half continues rather than restarting: it is the same drawing.
    expect(d.nextId()).toBe("k7-2");
    expect(parseAuthorTag("k7-2")).toBe("k7");
    expect(parseScopedHandle("k7-2")).toBe(2);
  });

  it("does NOT renumber what is already there", () => {
    // ⚠ An id is a reference — §3.10's graph, §17's `generatedBy`, groups,
    // viewport overrides and every step on the undo stack hold them. Renumbering
    // would be a migration, and §18.2 says handles minted before the fix stay
    // ambiguous rather than being repaired.
    const d = new Drawing("d", "test");
    const first = d.nextId();
    d.add(makeLine(first, pt(0, 0), pt(1, 0), d.activeLayer));
    d.setAuthorTag("k7");
    expect([...d.modelSpace().all()].map((e) => e.id)).toEqual([first]);
  });

  it("two authors on one drawing cannot mint the same id", () => {
    // The property the whole slice exists for, stated as the thing that used to
    // be false: two clients, same sequence number, different entities.
    const mine = new Drawing("d", "test");
    const theirs = new Drawing("d", "test");
    mine.setAuthorTag("k7");
    theirs.setAuthorTag("m2");
    const a = [mine.nextId(), mine.nextId()];
    const b = [theirs.nextId(), theirs.nextId()];
    expect(new Set([...a, ...b]).size).toBe(4);
    // And the sequences ARE the same underneath, which is why the tag is load-bearing.
    expect(a.map(parseScopedHandle)).toEqual(b.map(parseScopedHandle));
  });

  it("the high-water mark clears another author's handles too", () => {
    // ⚠ Their handle and no handle are the same number. A mark that skipped
    // foreign ids would mint an unscoped id on top of one that arrived in a
    // merge — a collision created by the very feature meant to prevent them.
    const d = new Drawing("d", "test");
    d.add(makeLine("m2-1F", pt(0, 0), pt(1, 0), d.activeLayer));
    d.restoreHandles(0);
    expect(parseScopedHandle(d.nextId())).toBe(0x20);
  });

  it("rejects a tag that would make an id ambiguous", () => {
    // A tag containing the separator splits in the wrong place, and the halves
    // still parse — a collision that looks like a valid id.
    const d = new Drawing("d", "test");
    expect(() => d.setAuthorTag("k-7")).toThrow();
    expect(() => d.setAuthorTag("")).not.toThrow();
    expect(isAuthorTag("k7")).toBe(true);
    expect(isAuthorTag("K7")).toBe(false);
    expect(isAuthorTag("k")).toBe(false);
    expect(isAuthorTag("k7-")).toBe(false);
  });

  it("an unscoped id still parses as a plain handle", () => {
    // `parseHandle` is what serialization and `wblock` read; it must keep
    // meaning "the bare sequence" or a scoped drawing breaks the watermark.
    expect(parseHandle("1F")).toBe(31);
    expect(parseHandle("k7-1F")).toBeNull();
    expect(parseScopedHandle("k7-1F")).toBe(31);
    expect(parseAuthorTag("1F")).toBeNull();
  });
});

/**
 * ⚠⚠ **A NEW DOCUMENT IS SCOPED BEFORE ITS FIRST ID EXISTS** — §18.2's *"identity is
 * the thing to fix FIRST"*, at the one moment that sentence can be obeyed literally.
 *
 * The tag used to arrive at SHARE and `setAuthorTag` does not renumber, for good
 * reasons — so in the ordinary flow, where both drafters draw before they share,
 * everything is already there when it lands. Measured against the real server: two
 * drafters, three lines each drawn offline, **three lines in each drawing
 * afterwards** and no error. §18.5 sanctions the fix in its own sentence: *"the tag
 * stays client-settable for the offline case."*
 */
describe("a new document scopes itself", () => {
  it("⚠⚠ mints scoped ids from the very first one", () => {
    const d = createDrawing();
    expect(isAuthorTag(d.author), `not a usable tag: "${d.author}"`).toBe(true);
    expect(parseAuthorTag(d.nextId())).toBe(d.author);
  });

  it("⚠⚠ two new documents cannot mint the same id", () => {
    // THE DEFECT, as a gate. Both drawings' first ids were `1` and a merge is keyed
    // on the id, so one drafter's objects became the other's with no conflict shown.
    const a = createDrawing();
    const b = createDrawing();
    expect(a.author).not.toBe(b.author);
    expect(a.nextId()).not.toBe(b.nextId());
  });

  it("⚠ the raw constructor is untouched, which is what keeps every fixture honest", () => {
    // `new Drawing` builds the STRUCTURE — the file loader's seam and every test's.
    // A loaded drawing's tag is the one in its file; only a NEW DOCUMENT invents one.
    expect(new Drawing("d", "test").author).toBe("");
  });

  it("⚠⚠ an id is SHOWN without this drawing's own tag, and with anybody else's", () => {
    /**
     * Found by driving, and it is a cost the minted tag introduced. `VDIFF`'s list
     * read `line 2tvt97pj-1`, `line 2tvt97pj-2`, `line 2tvt97pj-3` where it used to
     * read `line 1` — the same eight characters on every row, carrying nothing,
     * because the tag is the drawing's own. No test could see it: the ids are right
     * and the strings are built exactly as written.
     *
     * ⚠ A PEER's tag is kept, because that is §18.2's question — which of these
     * handles did somebody else mint — and the only case where a prefix means
     * anything to the person reading it.
     */
    expect(displayHandle("k7-1F", "k7"), "the drawing's own tag is noise").toBe("1F");
    expect(displayHandle("m2-1F", "k7"), "a peer's tag is the whole point").toBe("m2-1F");
    // An unscoped drawing, and a legacy id in a scoped one: nothing to strip.
    expect(displayHandle("1F", "")).toBe("1F");
    expect(displayHandle("1F", "k7")).toBe("1F");
    // ⚠ Only the tag goes. A hyphen inside the SEQUENCE cannot happen — `isAuthorTag`
    // forbids one in the tag and a handle is hex — but the slice must not guess.
    expect(displayHandle("k7-2A", "k7")).toBe("2A");
  });

  it("⚠ a minted tag is 8 characters, because every one of them is entropy", () => {
    // The server's tags are a dense counter from `00`, so a short minted one could
    // collide with a tag a room hands out. At 8 the room would need 36^8 of them.
    const tags = new Set(Array.from({ length: 200 }, () => mintAuthorTag()));
    expect([...tags].every((t) => t.length === 8 && isAuthorTag(t))).toBe(true);
    expect(tags.size, "200 mints, and two agreed").toBe(200);
  });

  it("⚠ a byte outside the alphabet's whole multiple is REJECTED, not folded", () => {
    /**
     * ⚠ **Deterministic, because sampling cannot see this.** 256 is not a multiple
     * of 36, so `% 36` would make the first four letters slightly likelier than the
     * rest — a bias no realistic number of draws distinguishes from chance, which is
     * exactly why the mutation that removes the rejection survived every statistical
     * gate here. Feeding the generator a known byte kills it in one assertion.
     */
    const spy = vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint8Array) => {
      a.fill(0);
      a[0] = 255; // ≥ 252, so it must be discarded rather than folded to `d`
      return a;
    }) as typeof crypto.getRandomValues);
    try {
      expect(mintAuthorTag()).toBe("aaaaaaaa");
    } finally {
      spy.mockRestore();
    }
  });

  it("⚠ every character of the alphabet can appear, so none of it is dead", () => {
    // A generator that can only reach half its alphabet has half the entropy its
    // length claims, and nothing else here would notice.
    const seen = new Set(Array.from({ length: 400 }, () => mintAuthorTag()).join(""));
    expect(seen.size, `only ${seen.size} distinct characters`).toBe(36);
  });
});
