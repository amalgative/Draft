import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * ⚠⚠⚠ **PUBLISH WOULD HAVE SHIPPED A 0.1.0 BINARY UNDER THE 0.5.0 URL.**
 *
 * Found on 2026-08-29, by a peer session reading this repo and by measuring it
 * here rather than taking the report: `src-tauri/target/release/bundle` held an
 * AppImage built 2026-08-28 at 0.5.0 beside a `.deb` and `.rpm` built
 * 2026-08-11 at **0.1.0**, while every version file in the repo said 0.5.0.
 * `findArtifacts` walks the whole directory, nothing cleans it, and a
 * `tauri build` only overwrites the formats it produced this time.
 *
 * A dry run with a stand-in signature listed all three as `would PUT` under
 * `draft/0.5.0-beta.1/` and would have written three downloads to the website.
 * **A tester choosing the `.deb` from the 0.5.0 beta page installs 0.1.0** — a
 * build predating the i18n layer, the licence gate work and the updater.
 *
 * ⚠ Version paths are immutable by this tool's founding rule, so that is not a
 * mistake anyone can correct — only supersede.
 *
 * ## Why this test runs the SCRIPT rather than importing a function
 *
 * `publish.mjs` is a top-level script: importing it executes the whole publish
 * flow, `process.exit` included. Extracting the rule into an exported helper
 * would make it importable and would also make the test aim at something other
 * than what ships — this tool is copied into three repositories and the copies
 * have already diverged (three different checksums on 2026-08-29). So the
 * fixture is a real directory tree and the check is a real process.
 *
 * ⚠ `--dry-run` uploads nothing and needs no credentials, so this never touches
 * the network. The refusals under test all happen before the first `put`.
 */

const SCRIPT = resolve(__dirname, "publish.mjs");
let dir = "";

/** A minimal app root: the three files `publish.mjs` reads from the cwd. */
function appRoot(version: string, builtOn = "2026-09-14"): string {
  const root = mkdtempSync(join(tmpdir(), "publish-fixture-"));
  writeFileSync(
    join(root, "version.json"),
    JSON.stringify({ version, channel: "beta", counter: 1, releasedOn: "2026-08-18" }),
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "amalgative-draft" }));
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(
    join(root, "src-tauri", "tauri.conf.json"),
    JSON.stringify({ version, productName: "Amalgative Draft" }),
  );
  // ⚠ `src/version.ts` is GENERATED and always present in a real tree; publish
  // reads `builtOn` from it rather than using today's date, because a build may
  // have been made on an earlier day than the publish. The fixture lacked it,
  // and publish now refuses rather than guessing.
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "${builtOn}",\n} as const;\n`);
  return root;
}

function bundle(root: string, files: Record<string, string>): void {
  for (const [rel, body] of Object.entries(files)) {
    const p = join(root, "src-tauri/target/release/bundle", rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, body);
  }
}

/** Runs the real script in the fixture. Returns its output and exit code. */
function run(root: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [SCRIPT, "--dry-run"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      /**
       * ⚠ A dry run asks nothing of the network or of GitHub (since 2026-10-27 the live
       * download pointer it once read is gone). A CI run's identity is blanked anyway, so
       * nothing here depends on where the suite runs.
       */
      env: { ...process.env, GITHUB_REPOSITORY: "", GITHUB_REF_TYPE: "", GITHUB_REF_NAME: "" },
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? -1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}

beforeAll(() => {
  dir = appRoot("0.5.0");
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("⛔ publish refuses an artifact left over from an older build", () => {
  it("⛔ names the stale files, says what they claim, and exits non-zero", () => {
    bundle(dir, {
      "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "current",
      "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
      "deb/Amalgative Draft_0.1.0_amd64.deb": "STALE — built 17 days earlier",
      "rpm/Amalgative Draft-0.1.0-1.x86_64.rpm": "STALE — built 17 days earlier",
    });
    const { code, out } = run(dir);
    expect(code, "publish accepted a 0.1.0 artifact under 0.5.0").not.toBe(0);
    expect(out).toContain("are not version 0.5.0");
    expect(out).toContain("Amalgative Draft_0.1.0_amd64.deb");
    expect(out).toContain("Amalgative Draft-0.1.0-1.x86_64.rpm");
    expect(out).toContain("(says 0.1.0)");
    // ⚠⚠ It must refuse BEFORE the first upload. A run that puts the AppImage
    // and then dies leaves an object at an immutable path, and the retry is
    // blocked by this tool's own overwrite refusal.
    expect(out, "an upload was announced before the refusal").not.toContain("would PUT");
  });

  /**
   * ⚠⚠⚠ **THE SECOND DEFECT FROM THE SAME READ: the upload came BEFORE the
   * signature check.**
   *
   * A run that put the AppImage and then found no `.sig` beside it exited having
   * already written an object — to a path this tool's founding rule calls
   * immutable and never rewritten. The retry after signing then hit the tool's
   * own overwrite refusal on the object its own failed run had left, and the
   * only way out was a counter bump: a version number burned by an error that
   * shipped nothing.
   *
   * ⚠ Under `--dry-run` nothing is written either way, so the ORDER is the whole
   * observable, and that is what this asserts: the refusal must arrive with no
   * `would PUT` in front of it.
   */
  it("⛔ an unsigned update target is refused BEFORE anything is uploaded", () => {
    const nosig = appRoot("0.5.0");
    try {
      bundle(nosig, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "an update target, unsigned",
        "deb/Amalgative Draft_0.5.0_amd64.deb": "not an update target",
        // ⚠ Added 2026-08-29: the adopted partial-set guard refuses a Linux
        // build missing a format, so an appimage-only fixture never reaches
        // the unsigned check this test is about.
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "not an update target either",
      });
      const { code, out } = run(nosig);
      expect(code, "an unsigned build was accepted").not.toBe(0);
      expect(out).toContain("no .sig beside them");
      expect(out, "an upload was announced before the refusal").not.toContain("would PUT");
    } finally {
      rmSync(nosig, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The control. Without this the test above passes for a script that refuses
   * everything, which is the failure mode a release-blocking guard has.
   */
  it("⚠ CONTROL — a clean bundle at the right version publishes", () => {
    const clean = appRoot("0.5.0");
    try {
      bundle(clean, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "current",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
        "deb/Amalgative Draft_0.5.0_amd64.deb": "current",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "current",
      });
      const { code, out } = run(clean);
      expect(out, `refused a clean bundle:\n${out}`).not.toContain("are not version");
      expect(code).toBe(0);
      expect(out).toContain("would PUT");
    } finally {
      rmSync(clean, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠⚠ **A NEAR MISS, contributed by the Redline session and verified here.**
   *
   * `findArtifacts` walks the ENTIRE bundle tree, and that tree is not only
   * releases. Draft's holds the `.deb`'s own internals — `control.tar.gz` and a
   * multi-megabyte `data.tar.gz` — plus an unpacked `.AppDir` of several
   * hundred shared libraries. Only the extension filter keeps them out.
   *
   * ⚠ `UPDATABLE`'s three `.tar.gz` entries are each SPECIFIC
   * (`.AppImage.tar.gz`, `_x64.app.tar.gz`, `_aarch64.app.tar.gz`). Generalising
   * any of them toward a blanket `/\.tar\.gz$/` — which looks like a tidy-up —
   * would start publishing the deb's guts as if they were a release, and
   * `data.tar.gz` carries no version in its name, so the stale check above
   * would wave it through.
   *
   * ⚠⚠ Note what this does NOT assert: that the filter is written specifically.
   * That is a property of the source, and a test reading source for a shape is
   * the kind that goes stale. It asserts the OUTCOME — these files are not
   * uploaded — which stays true however the filter is spelled.
   */
  it("⛔ the bundle tree's non-release contents are not published", () => {
    const messy = appRoot("0.5.0");
    try {
      bundle(messy, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "the release",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
        // ⚠ A complete Linux set, or the partial-set guard answers first.
        "deb/Amalgative Draft_0.5.0_amd64.deb": "the release",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "the release",
        // The .deb's own internals, exactly as Tauri leaves them.
        "deb/Amalgative Draft_0.5.0_amd64/debian-binary": "2.0",
        "deb/Amalgative Draft_0.5.0_amd64/control.tar.gz": "deb guts",
        "deb/Amalgative Draft_0.5.0_amd64/data.tar.gz": "8 MB of deb guts",
        "deb/Amalgative Draft_0.5.0_amd64/control/md5sums": "sums",
        // The unpacked AppDir.
        "appimage/Amalgative Draft.AppDir/AppRun": "launcher",
        "appimage/Amalgative Draft.AppDir/usr/lib/libFLAC.so.14": "a shared library",
      });
      const { code, out } = run(messy);
      expect(code, `refused a legitimate tree:\n${out}`).toBe(0);
      for (const junk of ["control.tar.gz", "data.tar.gz", "debian-binary", "md5sums", "AppRun", "libFLAC"]) {
        expect(out, `${junk} would have been published`).not.toContain(junk);
      }
      // ⚠ Version-less since 2026-10-02 — the upload KEY drops it (`releaseLayout.mjs`
      // `uploadName`); the local file keeps it, which is what the guards read.
      expect(out).toContain("Amalgative-Draft_amd64.AppImage");
    } finally {
      rmSync(messy, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **THE FALSE POSITIVE THIS RULE WAS SHAPED AROUND.** Tauri's macOS
   * updater bundle is `…_x64.app.tar.gz` — no version anywhere in the name. A
   * blanket "the filename must contain the version" check would refuse a
   * legitimate mac release, so the rule only judges names that CARRY a version.
   */
  it("⚠ a version-less name is not judged — the macOS updater bundle has none", () => {
    const mac = appRoot("0.5.0");
    try {
      bundle(mac, {
        "macos/Amalgative Draft_x64.app.tar.gz": "no version in this name at all",
        "macos/Amalgative Draft_x64.app.tar.gz.sig": "stand-in",
      });
      const { code, out } = run(mac);
      expect(out, `judged a name with no version in it:\n${out}`).not.toContain("are not version");
      expect(code).toBe(0);
    } finally {
      rmSync(mac, { recursive: true, force: true });
    }
  });

  it("⚠ a NEIGHBOURING version is a different version", () => {
    const near = appRoot("0.5.0");
    try {
      bundle(near, { "deb/Amalgative Draft_10.5.0_amd64.deb": "a DIFFERENT version" });
      const { out } = run(near);
      expect(out, "10.5.0 was accepted as 0.5.0").toContain("(says 10.5.0)");
    } finally {
      rmSync(near, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠⚠ **THE FALSE POSITIVE THAT WOULD BLOCK A GOOD RELEASE, and it was found
   * by mutating the rule rather than by using it.**
   *
   * The rule first read the FIRST `X.Y.Z` token in the filename. Tauri builds
   * the name from `productName`, so a product whose name contains digits —
   * `Amalgative Draft 2.1.0` — puts a version-shaped token in front of the real
   * one. First-match reads `2.1.0`, compares it to `version.json`, and refuses a
   * perfectly correct build.
   *
   * ⚠ **A release tool whose failure mode is blocking a good release is worse
   * than the leak it was added to stop**, so the rule now collects every token
   * and asks whether any of them is this version.
   */
  it("⛔ a product name containing digits does not make a correct build look stale", () => {
    const digits = appRoot("0.5.0");
    try {
      bundle(digits, {
        "deb/Amalgative Draft 2.1.0_0.5.0_amd64.deb": "correct — the 2.1.0 is the PRODUCT",
        // ⚠ Added 2026-08-29 with the adopted partial-set guard: a deb-only
        // bundle is now an INCOMPLETE Linux set, and this test is about the
        // VERSION-TOKEN rule, not about which formats were built.
        "appimage/Amalgative Draft 2.1.0_0.5.0_amd64.AppImage": "correct",
        "appimage/Amalgative Draft 2.1.0_0.5.0_amd64.AppImage.sig": "stand-in",
        "rpm/Amalgative Draft 2.1.0-0.5.0-1.x86_64.rpm": "correct",
      });
      const { out } = run(digits);
      expect(out, `refused a correct build:\n${out}`).not.toContain("are not version");
      expect(out).toContain("would PUT");
    } finally {
      rmSync(digits, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ And the other half of that pair: two tokens, neither of them ours, is
   * still stale. Without this the rule above could be "allow anything with more
   * than one version in it" and pass.
   */
  it("⚠ two tokens and neither is this version is still refused", () => {
    const both = appRoot("0.5.0");
    try {
      bundle(both, { "deb/Amalgative Draft 2.1.0_0.1.0_amd64.deb": "STALE" });
      const { out } = run(both);
      expect(out).toContain("are not version 0.5.0");
      expect(out).toContain("(says 2.1.0, 0.1.0)");
    } finally {
      rmSync(both, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **TWO GUARDS ADOPTED FROM THE SEQUENCE SESSION, 2026-08-29 — and tested
 * here because a borrowed guard is still a guard.**
 *
 * They arrived as a patch with the other repo's own driving behind them. That is
 * evidence about THEIR fixtures, not about Draft's `publish.mjs`, so both are
 * mutation-proved against this one. Two things were checkable only here and were
 * checked before applying: Draft's `tauri.conf.json` declares `targets: "all"`,
 * so the partial-set rule's assumption holds; and the only appimage-only build in
 * the repo is `update-proof.mjs`'s, which never publishes.
 *
 * ⚠ The patch originally carried a THIRD guard, `name-mismatch`, and Sequence
 * dropped it themselves: their version was `!name.includes(conf.version)`, which
 * refuses Tauri's macOS updater bundle `<Product>_x64.app.tar.gz` — a filename
 * with no version token at all. Draft's `VERSIONS_IN_NAME` rule never had that
 * problem, and the test above pins exactly that case.
 *
 * ⚠⚠ Their write-up of WHY is the transferable half: the evidence was already in
 * their own file thirty lines above the rule, because `UPDATABLE` DECLARES
 * `_x64.app.tar.gz` as an update target. **One file named a shape as something it
 * publishes and then refused it** — two constants answering the same question
 * differently, inside a guard written to prevent that class.
 */
describe("⛔ a partial platform set is not a release", () => {
  const stamp = (root: string, rel: string, t: number): void => {
    const p = join(root, "src-tauri/target/release/bundle", rel);
    utimesSync(p, t, t);
  };

  it("⛔ a Linux build missing formats is refused, and they are NAMED", () => {
    const root = appRoot("0.5.0");
    try {
      bundle(root, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "only this one",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
      });
      const { code, out } = run(root);
      expect(code, "a build with one of three Linux formats was accepted").not.toBe(0);
      expect(out).toContain("INCOMPLETE");
      expect(out).toContain(".deb");
      expect(out).toContain(".rpm");
      expect(out, "the refusal must arrive before anything is uploaded").not.toContain("would PUT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — a complete Linux set is not called partial", () => {
    const root = appRoot("0.5.0");
    try {
      bundle(root, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "a",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
        "deb/Amalgative Draft_0.5.0_amd64.deb": "b",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "c",
      });
      const { code, out } = run(root);
      expect(out, `a complete set was called incomplete:\n${out}`).not.toContain("INCOMPLETE");
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **A PLATFORM THAT WAS NOT BUILT IS NOT A PARTIAL SET.** The rule opens
   * with `if (!present.length) continue`, so a bundle carrying no Linux format
   * at all must pass — otherwise a macOS-only or Windows-only build is refused
   * for the crime of not being Linux. Without this the rule is satisfied by one
   * that refuses every non-Linux release.
   */
  it("⛔ a bundle with NO Linux format at all is not judged", () => {
    const root = appRoot("0.5.0");
    try {
      bundle(root, {
        "macos/Amalgative Draft_x64.app.tar.gz": "a mac updater bundle",
        "macos/Amalgative Draft_x64.app.tar.gz.sig": "stand-in",
      });
      const { code, out } = run(root);
      expect(out, `a non-Linux build was refused as an incomplete Linux one:\n${out}`).not.toContain(
        "INCOMPLETE",
      );
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **THE ONLY RULE IN THE FAMILY THAT CAN SEE A BETA-COUNTER BUMP.**
 *
 * `tauri.conf.json` carries plain `0.5.0` for both `0.5.0-beta.1` and
 * `0.5.0-beta.2`, so every artefact filename is byte-identical across a beta
 * cut. **No filename rule can tell them apart — Draft's `VERSIONS_IN_NAME`
 * included**, and that limit is stated on it. This compares each artefact's
 * mtime against `version.json`'s, which is written when the version is cut.
 *
 * ⚠ It was a live incident in Sequence on 2026-08-27: a pre-cut build passed the
 * count, name and platform-family checks and only the mtime rule caught it.
 *
 * ⛔ **STATED LIMIT, and it is the cost of the rule.** mtime is not content.
 * Anything that touches `version.json` — a `git checkout`, a rebase, an editor
 * save — makes every existing artefact look older than the cut. It fails SAFE
 * (refuses rather than ships) and the remedy is a rebuild, but it is a new way
 * for a correct release to be stopped. Recorded rather than discovered.
 */
describe("⛔ an artefact built before the version was cut", () => {
  it("⛔ is refused, and named", () => {
    const root = appRoot("0.5.0");
    try {
      bundle(root, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "a",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
        "deb/Amalgative Draft_0.5.0_amd64.deb": "b",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "c",
      });
      // ⚠ The whole point: the FILENAMES are correct. Only the clock disagrees.
      const old = 1_700_000_000;
      for (const rel of [
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage",
        "deb/Amalgative Draft_0.5.0_amd64.deb",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm",
      ]) {
        utimesSync(join(root, "src-tauri/target/release/bundle", rel), old, old);
      }
      const { code, out } = run(root);
      expect(code, "artefacts predating the cut were accepted").not.toBe(0);
      expect(out).toContain("built BEFORE");
      expect(out, "the version check must NOT be what caught this").not.toContain("are not version");
      expect(out).not.toContain("would PUT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — artefacts newer than the cut pass", () => {
    const root = appRoot("0.5.0");
    try {
      bundle(root, {
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage": "a",
        "appimage/Amalgative Draft_0.5.0_amd64.AppImage.sig": "stand-in",
        "deb/Amalgative Draft_0.5.0_amd64.deb": "b",
        "rpm/Amalgative Draft-0.5.0-1.x86_64.rpm": "c",
      });
      const { code, out } = run(root);
      expect(out, `a fresh build was called stale:\n${out}`).not.toContain("built BEFORE");
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
