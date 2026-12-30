import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; same directive and reason
// as `net/versionDrift.test.ts`.
import { readFileSync } from "node:fs";

/**
 * The app's updater endpoint and `publish.mjs`'s upload path are the same path.
 *
 * ⚠⚠ **They are written in different files, in different languages, by different
 * jobs — and NOTHING FAILS WHEN THEY DISAGREE.** The app polls a URL and gets a
 * 404, which the updater reports as "no update available"; `publish.mjs` writes a
 * manifest nobody reads. **Both halves look healthy in isolation** and the
 * symptom is silence: builds simply never update, and the first evidence is a
 * user still on an old version months later.
 *
 * `updates.md` §11 phase 2 is "updater plugin wired into one app, pointed at a
 * static manifest", so this pair IS the deliverable. It gets a gate.
 *
 * ⚠ Since 2026-10-27 the pair is on GitHub Releases: each channel's feed is the release
 * `feed-<channel>` of the public repository, and `tools/releaseLayout.mjs` is the one
 * place both addresses come from. Until then it was dl.amalgative.com's.
 *
 * ⚠ Tauri substitutes `{{target}}` and `{{arch}}` client-side, producing exactly
 * `publish.mjs`'s target names (`linux-x86_64`, `darwin-aarch64`). The check
 * expands them the same way rather than comparing templates, because a template
 * that matches is not evidence the EXPANSION does.
 */

const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const version = JSON.parse(readFileSync("version.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const publishSrc = readFileSync("tools/publish.mjs", "utf8");
const layoutSrc = readFileSync("tools/releaseLayout.mjs", "utf8");

const repository = layoutSrc.match(/export const PUBLIC_REPOSITORY = "([^"]+)"/)?.[1];
const feeds = `https://github.com/${repository}/releases/download`;
const endpoint: string = conf.plugins?.updater?.endpoints?.[0] ?? "";

describe("the updater is wired to the path publish.mjs actually writes", () => {
  /**
   * ⚠⚠ **`https` is not a preference here — an `http` endpoint PANICS THE APP ON
   * STARTUP.** Measured 2026-08-20 by building with a local `http://localhost`
   * feed and launching the bundle:
   *
   * ```
   * thread 'main' panicked at src/lib.rs:221:10:
   * PluginInitialization("updater", "The configured updater endpoint must use a
   *   secure protocol like `https`.")
   * ```
   *
   * Not a failed check, not a disabled updater — the window never opens. So the
   * `^https:` assertion below is the difference between a shipped build and a
   * build that cannot start, and it is worth keeping even though the fuller URL
   * comparisons further down would also catch it. ⚠ It fires at INIT, before any
   * check runs, so no amount of "the feed is unreachable" handling saves it.
   */
  it("has an endpoint and a public key at all", () => {
    // Vacuity: every comparison below passes trivially against an absent config.
    expect(endpoint, "no updater endpoint configured").toMatch(/^https:\/\//);
    expect(conf.plugins?.updater?.pubkey ?? "", "no updater public key").not.toHaveLength(0);
    expect(conf.bundle?.createUpdaterArtifacts, "no .tar.gz + .sig would be produced").toBe(true);
  });

  it("points at the public repository's releases, where publish.mjs uploads", () => {
    expect(repository, "releaseLayout.mjs no longer declares PUBLIC_REPOSITORY").toBe("amalgative/Draft");
    expect(endpoint).toContain(`${feeds}/`);
    // publish.mjs writes every feed file into a `feedTag(...)` release, and nowhere else.
    expect(publishSrc, "publish.mjs no longer writes the feeds into feedTag releases").toMatch(/const key = `\$\{feedTag\(feed\)\}\/\$\{feedFile\}\.json`;/);
    expect(publishSrc, "publish.mjs still names the old server").not.toMatch(/dl\.amalgative\.com\//);
  });

  it("carries version.json's channel, not a second copy of it", () => {
    expect(endpoint).toContain(`/updates-${version.channel}/`);
  });

  it("expands to the same target names publish.mjs writes", () => {
    // publish.mjs's UPDATABLE table is the authority on target names: each row is
    // `[/regex/, "<feed>", ["<manifest key>", ...]]`, and the FEED is the file name.
    //
    // ⚠⚠ This read `,"x"],` — a two-field row. When UPDATABLE gained its third field
    // (2026-10-02, the Windows keys) it stopped matching ANY row of it and silently
    // matched LABEL_FOR's `"linux-deb"` / `"linux-rpm"` instead, and still passed. So
    // the set read is pinned below: an instrument that reads the wrong table must fail.
    const targets = [...publishSrc.matchAll(/\[\/.+\/,\s*"([a-z]+-[a-z0-9_]+)",\s*\[/g)].map((m) => m[1]);
    expect([...new Set(targets)].sort(), "could not read publish.mjs's UPDATABLE targets").toEqual([
      "darwin-aarch64",
      "darwin-x86_64",
      "linux-aarch64",
      "linux-x86_64",
      "windows-aarch64",
      "windows-x86_64",
    ]);
    for (const t of new Set(targets)) {
      const [os, arch] = [t.slice(0, t.indexOf("-")), t.slice(t.indexOf("-") + 1)];
      const expanded = endpoint.replace("{{target}}", os).replace("{{arch}}", arch);
      expect(expanded, `${t} does not expand cleanly`).toBe(`${feeds}/updates-${version.channel}/${t}.json`);
    }
  });
});

/**
 * ⛔⛔ **THE BUILD MUST REGENERATE `src/version.ts`, OR IT SHIPS A STALE IDENTITY.**
 *
 * Measured 2026-09-14: nothing on the ordinary build path touched it.
 * `npm run tauri build` runs Tauri's `beforeBuildCommand`, which was
 * `npm run build` = `tsc && vite build` — neither regenerates the file, and
 * `src/version.ts` is TRACKED, so every build shipped the committed values:
 *
 *     commit: "c1c6bfc"     1,139 commits behind HEAD, dated 28 August
 *     dirty:  true          every build claiming a dirty tree
 *     full:   "... (c1c6bfc+, 2026-08-18)"
 *
 * ⚠⚠ `full` is the string the About box labels **"copy this line"** for a bug
 * report. It named the wrong commit, asserted a dirty tree, and carried a
 * `releasedOn` placeholder as though it were the build's date. **Every AppImage
 * driven that week was that path.** Nothing failed: the values are well-formed
 * and only wrong, so no check could tell them from right ones.
 *
 * ⚠ `release.mjs` was never the hole — it runs version-sync at `:357` and stamps
 * `releasedOn` at `:184`. The hole was every build that did not go through it,
 * which is all of them so far.
 *
 * ⛔ **Ruled 2026-09-14: option B — put the sync in
 * `beforeBuildCommand`**, taking the cost knowingly. The cost is that
 * `src/version.ts` shows modified after every build. **That is this working.**
 * With `surface.json`, which is rewritten by every test run, this repository now
 * has TWO always-dirty tracked files, and `git status` is correspondingly a
 * weaker signal — say so to anyone who meets it, because *"my tree is dirty and I
 * did not touch anything"* is exactly the report that gets a guard switched off.
 *
 * ⚠ Not `beforeDevCommand`: a dev build is not distributed and nobody files a bug
 * report against one.
 */
describe("⛔ the build regenerates the version stamp", () => {
  const before: string = conf.build?.beforeBuildCommand ?? "";

  it("⛔ beforeBuildCommand runs version:sync", () => {
    expect(before, "the build no longer refreshes src/version.ts — it will ship whatever is committed")
      .toMatch(/version:sync/);
  });

  it("⛔ and runs it BEFORE the build, not after", () => {
    // Order is the whole point: `tsc && vite build` compiles version.ts, so a
    // sync afterwards would write a file the bundle was not built from.
    const sync = before.indexOf("version:sync");
    const build = before.indexOf("run build");
    expect(sync, "version:sync is missing").toBeGreaterThanOrEqual(0);
    expect(build, "the actual build step is missing").toBeGreaterThanOrEqual(0);
    expect(sync, "the sync must precede the build").toBeLessThan(build);
  });

  it("⚠ the script it names exists in package.json", () => {
    // Vacuity: a hook naming a script nobody defines fails at build time, in the
    // one place nobody is watching, and only for whoever cuts the release.
    expect(pkg.scripts?.["version:sync"], "beforeBuildCommand names a script that does not exist")
      .toBeTruthy();
  });
});
