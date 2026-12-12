import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { EULA } from "./licensing/eula";

/**
 * ⚠⚠ **The vendored EULA had NO gate of any kind until 2026-08-26.**
 *
 * `src/licensing/eula.ts` is generated in `amalgative-support/licence` and vendored in.
 * Nothing in this repo checked it: not that its `sha256` describes its own
 * `markdown`, not that it is the file anyone meant to vendor. `acceptance.ts`
 * writes `sha256: eula.sha256` straight through, so **whatever the file says is
 * what "you agreed to this text" gets recorded against.** That is the load-
 * bearing field in a consent record, on trust.
 *
 * ⚠ Draft has no `tools/sync.mjs` of its own — the header in `eula.ts` refers to
 * the LICENCE repo's tool, run from there and targeting this app. So there is
 * nothing local to run `--check` against either.
 *
 * ## ⚠⚠ Two different failures, and ONE of these tests cannot see the second
 *
 * The point came from the Amalgative Sequence session, and it is right:
 *
 * | failure | caught by |
 * |---|---|
 * | the file is internally inconsistent — hash does not describe the text | `the hash describes the text` |
 * | the file is **stale, or simply the wrong one**, and internally perfect | ⚠⚠ **only `EXPECTED`, below** |
 *
 * A test that recomputes the digest from the vendored markdown **passes whatever
 * you vendor** — it is a checksum of the thing against itself. It cannot tell
 * you that you pulled last month's file, or another product's. Only a hash
 * written down HERE, by a human who meant it, can do that.
 *
 * ## ⚠ `EXPECTED` is a ratchet, and it is SUPPOSED to fail on a sync
 *
 * When this file legitimately changes, this test fails and somebody updates the
 * constant deliberately — the same contract as the census ceiling and the
 * migration inventories. **A sync that nobody noticed is exactly the event this
 * exists to make impossible.**
 */

/**
 * ⚠⚠ **Do NOT bump this to make a red suite green.** It is a ratchet: when the
 * vendored file legitimately changes, this fails, and a human sets it to the
 * hash they were actually given. That is the point, not a nuisance.
 *
 * ## ⚠ The history, because it is the argument for the ratchet existing
 *
 * Held at `ed56dcc7…` from 2026-08-26 while *Manage*→*Sequence* and
 * *Editor*→*Redline* landed upstream. Draft's §1 names both siblings, so each
 * rename moved this hash; batching them into ONE sync meant testers re-accept
 * once instead of twice — a deliberate decision.
 *
 * ⚠⚠ **Two intermediate values were live and are DEAD: `e29891e2…`
 * (post-Sequence) and, in the licence repo, Sequence's own `03bf235d…`.** Both
 * looked final when they were published. Anything pinned to an intermediate is
 * stale, and the only defence is waiting for the sender to say the word FINAL.
 *
 * ✅ Synced 2026-08-26 once approved, after both renames landed.
 * ⚠ Draft's `eulaId` did NOT change — Draft is not a renamed product, only its
 * siblings are — so **nothing about the id can tell you this file is old.**
 * This constant is the only thing that can.
 */
/**
 * ✅ **Synced 2026-09-14 once the republish was approved, from amalgative-support
 * `cd6b07a` (origin/main), together with Redline 0.7.1 B and Sequence.**
 *
 * What moved in the agreement itself is one line: `**Version:** Beta 0.5.0`
 * became `**Version:** Beta`. The agreement no longer carries an app-style
 * version at all — its only version is now its revision date, which is why
 * `effectiveDate` went 2026-08-18 → 2026-09-14. No clause changed.
 *
 * ⚠⚠ **The hash moving means every tester re-accepts once.** That is the cost
 * of this line and it is a deliberate decision, taken so the re-accept lands WITH a
 * beta rather than between two waves.
 *
 * ⚠ The warning above about intermediate values still stands and applies to
 * this one: `cd6b07a` was `origin/main` when this was taken, and the three
 * products agreed it as the batch point.
 */
/**
 * ✅ **Synced 2026-09-15 from `amalgative-support` `8d1951a` — §8 now says what an
 * update check actually sends.**
 *
 * ⛔ The old text claimed the request discloses *"the product and version you are
 * running … how the Software was installed"*. **None of the three products sends
 * any of that**, measured from Draft's own code: the endpoint carries only
 * `{{target}}`/`{{arch}}`, `check()` is called with no arguments, and the only
 * headers are `Accept` and a `User-Agent` naming the updater LIBRARY rather than
 * the app. The ruling: make it correct, and there is no need to collect that data.
 *
 * ⚠ Two things went in beyond the correction, both from measuring rather than
 * reading the privacy page:
 *  - the library's name and version are now NAMED, because "contains only …" was
 *    otherwise overbroad by exactly that header;
 *  - *"With them off, the Software makes no outbound network requests at all"* is
 *    GONE. Turning the toggle off deliberately leaves Help ▸ Check for Updates
 *    working, so the absolute was false in the one section being corrected for
 *    its absolutes.
 *
 * ⚠⚠ **Second re-accept in two betas.** 0.6.1 B moved this hash too. Flagged to
 * the owner rather than left to arrive as a surprise.
 */
/**
 * ✅ **2026-10-13: Draft is OPEN SOURCE, and `eula.ts` is its Apache-2.0 licence, not an agreement.**
 *
 * Draft 0.6.6 is released under the Apache License 2.0 with no licence screen at start-up (ruled
 * 2026-10-10). The switch is Draft's record in amalgative-support's `licence/eula/products.json`
 * gaining `"licence": {"kind": "open", "spdx": "Apache-2.0"}` and
 * `"publicRepo": "https://github.com/amalgative/Draft"`; `eula/build.mjs` then emits the licence's
 * own text in the agreement's shape, and `sync.mjs` vendors it here and writes `LICENSE` beside it.
 *
 * ⚠⚠ **The hash below is the Apache-2.0 TEXT, and Sequence's open licence has the SAME one.** So
 * this pin no longer tells Draft's file from Sequence's — `product`, `id` and `publicRepo` do, and
 * the test below that names them is now the only mis-vendor check. Nothing is accepted against an
 * open licence, so the old "a hash change forces re-consent" cost is gone with it.
 *
 * ⚠ `da3dcec9…` (the beta agreement, 2026-09-15) is DEAD from this commit.
 */
const EXPECTED = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30";

const sha256Hex = async (s: string): Promise<string> => {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

describe("⚠⚠ the vendored licence is the one we meant, and says what it hashes", () => {
  /**
   * ⚠ The vacuity guard. Everything else compares a digest to a digest, and an
   * EMPTY markdown hashed against the hash of empty would satisfy that
   * perfectly. This says the licence is really in there.
   */
  test("⚠ there is a real licence in the file", () => {
    expect(EULA.markdown.length, "the vendored text is implausibly short").toBeGreaterThan(10_000);
    expect(EULA.markdown).toContain("Apache License");
    expect(EULA.markdown).toContain("Version 2.0, January 2004");
  });

  /**
   * ⛔ **Draft is an OPEN product.** `kind: "open"` is the ONE switch (`core/types.ts`): it is what
   * makes the gate render the application at once, About name the licence, and every expiry
   * surface stay silent. A re-sync from a hub whose record lost it would turn the agreement screen
   * back on — this is where that shows.
   */
  test("⛔ it is an OPEN licence — Apache-2.0 — not the beta agreement", () => {
    expect(EULA.kind, "the compiled-in document is not an open licence: the start-up agreement is back").toBe("open");
    expect(EULA.kind === "open" && EULA.spdx).toBe("Apache-2.0");
    expect(EULA.kind === "open" && EULA.name).toBe("Apache License 2.0");
    expect(EULA.markdown).not.toContain("BETA TEST LICENSE AGREEMENT");
  });

  /**
   * ⚠⚠ **The only thing that catches vendoring ANOTHER product's file** — one
   * generator, three outputs, a sync tool keyed by name. With two open products the
   * hash cannot (theirs is the same Apache-2.0 text); the product, the id and the
   * public repository can. ⚠ Point first relayed from the Redline session, which
   * hit a mis-vendor; the lesson stands — confirm via these before touching the pin.
   */
  test("⚠⚠ it is DRAFT's licence, not another product's", () => {
    expect(
      EULA.product,
      "this is another product's file. One generator emits three, and the sync tool is " +
        "keyed by name — check which app was passed to sync.mjs before touching this line.",
    ).toBe("Amalgative Draft");
    expect(EULA.id, "the id is not Draft's").toBe("amalgative-draft-licence");
    expect(EULA.publicRepo, "Help ▸ Open an Issue on GitHub… would open another product's tracker").toBe(
      "https://github.com/amalgative/Draft",
    );
  });

  /**
   * ⚠⚠ **`LICENSE` at the root is the same bytes.** `sync.mjs` writes it from this very file for an
   * open product, with no banner, and its `--check` is the only hub-side guard — so Draft pins the
   * pair here, as Sequence's `eulaVendor.test.ts` does. The text Help ▸ License shows and the text
   * the repository and the packages state cannot differ.
   */
  test("⚠⚠ LICENSE at the root is the compiled-in licence, byte for byte", () => {
    const root = readFileSync(new URL("../LICENSE", import.meta.url), "utf8") as string;
    expect(root.length, "LICENSE read as empty").toBeGreaterThan(10_000);
    expect(root === EULA.markdown, "LICENSE and the compiled-in licence differ — re-sync, never hand-edit").toBe(true);
  });

  /** ⚠ And that the digest function itself works, so a broken call cannot agree with anything. */
  test("⚠ the digest is really SHA-256", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("⚠⚠ the hash describes the text — an internally inconsistent vendor is caught", async () => {
    expect(
      await sha256Hex(EULA.markdown),
      "`sha256` does not describe `markdown`. The vendored file is corrupt or was hand-edited — " +
        "re-sync from amalgative-support/licence.",
    ).toBe(EULA.sha256);
  });

  test("⚠⚠ and it is the file we MEANT to vendor — a stale sync is caught here or nowhere", () => {
    expect(
      EULA.sha256,
      "the vendored licence is not the expected one. If you just synced deliberately, update " +
        "EXPECTED to the hash you were given and say why in the commit. If you did NOT sync, " +
        "something changed this file without anyone deciding to. Read the note above EXPECTED.",
    ).toBe(EXPECTED);
  });
});
