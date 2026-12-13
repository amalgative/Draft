import { describe, expect, it } from "vitest";
// @ts-expect-error a tools/ script, not app source; see updaterConfig.test.ts
import { localManifest, restoreProblems, feedFileFor } from "../tools/update-proof.mjs";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";

/**
 * ⚠⚠⚠ **THE W2 UPDATE PROOF'S SAFETY CHECKS, TESTED WITHOUT PERFORMING THE
 * UNSAFE ACT.**
 *
 * `tools/update-proof.mjs` scripts `docs/internal/RELEASE.md`'s end-to-end update proof —
 * everything except step 2, which sets
 * `plugins.updater.dangerousInsecureTransportProtocol` and which **an agent
 * session is not allowed to do**. The flag disables the https requirement that
 * stops an update being served over a connection anyone can rewrite.
 *
 * ⚠ **That prohibition is why these are fixtures.** Proving `restore` detects a
 * leftover flag by SETTING one would be doing the prohibited thing in order to
 * test the guard against it. A fixture proves the same branch, needs no build,
 * and cannot leave the repository in the state it is checking for.
 *
 * ⚠⚠ **The failure this exists to prevent is silent.** A restore that quietly
 * did nothing leaves an insecure endpoint in `tauri.conf.json`, and the next
 * build ships it. `npm test` would catch it — `version-sync --check` and
 * `updaterConfig.test.ts` both guard the committed file — but only if somebody
 * runs it, and the script's own `restore` is what people will trust.
 */
describe("⚠⚠ restore refuses to report success on a config it did not clean", () => {
  const PRODUCTION = { endpoints: ["https://github.com/amalgative/Draft/releases/download/updates-beta/{{target}}-{{arch}}.json"] };

  it("✅ passes the real, restored shape", () => {
    expect(restoreProblems(PRODUCTION)).toEqual([]);
  });

  it("⛔ catches a LEFTOVER insecure flag — the one that must never ship", () => {
    const problems = restoreProblems({ ...PRODUCTION, dangerousInsecureTransportProtocol: true });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("STILL SET");
  });

  it("⛔ catches it even when set to FALSE — absence and falsehood differ", () => {
    // ⚠ `false` is not `undefined`: the key being present at all means the
    // restore did not remove it, and a later hand-edit to `true` is one
    // character. The registry's own `settled` flag argues the same distinction.
    expect(restoreProblems({ ...PRODUCTION, dangerousInsecureTransportProtocol: false })).toHaveLength(1);
  });

  it("⛔ catches an http endpoint left behind", () => {
    const problems = restoreProblems({ endpoints: ["http://localhost:8788/draft/beta/x.json"] });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("http://localhost");
  });

  it("⛔ catches BOTH at once, and reports both", () => {
    expect(
      restoreProblems({
        endpoints: ["http://localhost:8788/draft/beta/x.json"],
        dangerousInsecureTransportProtocol: true,
      }),
    ).toHaveLength(2);
  });

  /**
   * ⚠⚠⚠ **A SECOND ENDPOINT BEHIND A CORRECT ONE, and this passed.**
   *
   * Tauri's updater tries EVERY endpoint in order. `restoreProblems` read
   * `endpoints[0]`, so a restore that left the local proof's
   * `http://localhost:8788/…` at index 1 returned NO PROBLEMS — from the
   * function whose entire job is proving the restore took.
   *
   * ⚠⚠ **The same defect as `version-sync.mjs`'s endpoint check, found and
   * fixed an hour earlier on 2026-08-29.** Two halves of one idea, written the
   * same way, and fixing the first did not fix the second. The second is the
   * half that guards the restore that creates the risk in the first place —
   * `update-proof` is the only thing in the repository that deliberately puts
   * an http endpoint in this file.
   *
   * ⚠ Every index is reported, not just the first offender: a message naming
   * one of two leftovers invites removing one and re-running.
   */
  it("⛔ catches an http endpoint at ANY index, not just the first", () => {
    const both = {
      endpoints: [
        "https://github.com/amalgative/Draft/releases/download/updates-beta/{{target}}-{{arch}}.json",
        "http://localhost:8788/draft/beta/{{target}}-{{arch}}.json",
      ],
    };
    const bad = restoreProblems(both);
    expect(bad, "a leftover local endpoint behind a correct one reported no problems").toHaveLength(1);
    expect(bad[0]).toContain("endpoint[1]");
    expect(bad[0]).toContain("localhost:8788");
  });

  it("⛔ reports EVERY offending index, so a partial cleanup is not mistaken for a full one", () => {
    const bad = restoreProblems({
      endpoints: ["http://a.example/x.json", "https://github.com/amalgative/Draft/releases/download/updates-beta/x.json", "http://b.example/x.json"],
    });
    expect(bad).toHaveLength(2);
    expect(bad.join(" ")).toContain("endpoint[0]");
    expect(bad.join(" ")).toContain("endpoint[2]");
  });

  it("⛔ and a config with no endpoint at all is not 'clean'", () => {
    expect(restoreProblems({})).toHaveLength(1);
  });
});

/**
 * ⚠⚠ **The local feed must be the shape `publish.mjs` really writes**, or the
 * proof passes against a manifest no release would ever produce — which would
 * make it worse than no proof, because it would read as one.
 *
 * ⚠ Asserted against `publish.mjs`'s SOURCE rather than a copy of its keys here.
 * A second list of key names is the thing that drifts.
 */
describe("⚠ the local feed matches what publish.mjs writes", () => {
  const PUBLISH = readFileSync(new URL("../tools/publish.mjs", import.meta.url), "utf8") as string;
  const feed = localManifest({
    version: "0.5.1",
    signature: "  SIGNATURE-BYTES\n",
    appImage: "Amalgative Draft_0.5.1_amd64.AppImage",
    releasedOn: "2026-08-18",
  });

  it("⚠ the real publisher's manifest keys are still what we think", () => {
    // If publish.mjs's shape changes, this fails BEFORE the shape check below
    // starts comparing against a stale idea of it.
    //
    // ⚠⚠ Bounded by the object's own CLOSING BRACE, not by a character count. It
    // took the first 260 characters, which is an adjacent quantity standing in
    // for "the manifest literal" — and on 2026-09-14 a one-line COMMENT added
    // inside the object pushed `platforms,` past 260 and failed this. The guard
    // was reporting a shape change that had not happened.
    const from = PUBLISH.indexOf("const manifest = {");
    const shape = PUBLISH.slice(from, PUBLISH.indexOf("\n};", from) + 3);
    expect(shape, "the manifest literal was not found whole — the anchor moved").toMatch(/platforms,?\s*\n\};$/);
    for (const key of ["version:", "notes:", "pub_date:", "platforms,"]) {
      expect(shape, `publish.mjs no longer writes ${key}`).toContain(key);
    }
    expect(PUBLISH, "publish.mjs no longer writes signature/url per platform").toContain(
      "platforms[feed][pk] = { signature:",
    );
  });

  it("⛔ carries exactly those top-level keys", () => {
    expect(Object.keys(feed).sort()).toEqual(["notes", "platforms", "pub_date", "version"]);
  });

  it("⛔ one target, with a signature and a url", () => {
    expect(Object.keys(feed.platforms)).toEqual(["linux-x86_64"]);
    expect(Object.keys(feed.platforms["linux-x86_64"]).sort()).toEqual(["signature", "url"]);
  });

  it("⚠ the signature is TRIMMED — a trailing newline fails verification", () => {
    expect(feed.platforms["linux-x86_64"].signature).toBe("SIGNATURE-BYTES");
  });

  it("⚠⚠ the url is ENCODED — the product name has a space in it", () => {
    // "Amalgative Draft_0.5.1_amd64.AppImage". An unencoded space makes the
    // updater request a path the server never serves, and the failure reads as
    // "no update available" rather than as a broken URL.
    const url = feed.platforms["linux-x86_64"].url;
    expect(url).toContain("Amalgative%20Draft");
    expect(url).not.toMatch(/ /);
  });

  it("⚠ pub_date is an ISO instant, which is what Tauri parses", () => {
    expect(feed.pub_date).toBe("2026-08-18T00:00:00.000Z");
  });
});

/**
 * ⚠⚠⚠ **`startsWith(FEED)` IS NOT CONTAINMENT.**
 *
 * `serve()` decided whether a request escaped the feed with
 * `file.startsWith(FEED)`. `/tmp/amdr-update-proof-feed-evil/secret` starts
 * with `/tmp/amdr-update-proof-feed`, so a PREFIX-SIBLING directory was
 * reachable. The separator is what makes it a boundary rather than a string
 * prefix.
 *
 * ⚠ Real traversal was already blocked and must stay blocked — `join`
 * normalises `../../etc/passwd` to `/etc/passwd`, which fails the test. Both
 * directions are asserted, because a fix that refuses everything passes the
 * escape tests and breaks the server.
 *
 * ⚠⚠ It mattered more than a dev-server bug usually would: `serve()` called
 * `listen(PORT)` with no host and so bound EVERY interface. It binds
 * `127.0.0.1` now.
 */
describe("⛔ the local feed server cannot be walked out of", () => {
  const ROOT = "/tmp/amdr-update-proof-feed";

  it("⚠ CONTROL — the paths the proof actually requests still resolve", () => {
    expect(feedFileFor("draft/beta/linux-x86_64.json", ROOT)).toBe(`${ROOT}/draft/beta/linux-x86_64.json`);
    expect(feedFileFor("artifacts/0.5.1/Draft.AppImage", ROOT)).toBe(`${ROOT}/artifacts/0.5.1/Draft.AppImage`);
  });

  it("⛔ a PREFIX-SIBLING directory is not inside the feed", () => {
    expect(
      feedFileFor("../amdr-update-proof-feed-evil/secret", ROOT),
      "a directory whose name merely STARTS WITH the feed's was served",
    ).toBeNull();
  });

  it("⛔ ordinary traversal stays blocked", () => {
    for (const rel of ["../../etc/passwd", "../../../root/.ssh/id_ed25519", "..", "../"]) {
      expect(feedFileFor(rel, ROOT), `${rel} escaped the feed`).toBeNull();
    }
  });

  it("⚠ the feed root ITSELF is not a file inside the feed", () => {
    expect(feedFileFor("", ROOT)).toBeNull();
  });

  /**
   * ⚠ The bind address, asserted from the source. It is not reachable through
   * `feedFileFor`, and an exposed dev server is the reason the containment bug
   * was worth more than a shrug.
   */
  it("⛔ serve() binds loopback, not every interface", () => {
    const src = readFileSync(new URL("../tools/update-proof.mjs", import.meta.url), "utf8") as string;
    expect(src, "listen() with no host binds 0.0.0.0 and serves the feed to the network").toMatch(
      /\.listen\(PORT,\s*"127\.0\.0\.1"/,
    );
  });
});
