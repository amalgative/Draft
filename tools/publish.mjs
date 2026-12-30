#!/usr/bin/env node
/**
 * Publish a built release to GitHub Releases, and write the update feeds.
 *
 *   github.com/amalgative/Draft/releases/download/v<canonical>/<artifact>              immutable
 *   github.com/amalgative/Draft/releases/download/updates-<channel>/<target>-<arch>.json rewritten
 *
 * ⚠⚠ **MOVED TO GITHUB RELEASES, 2026-10-27.** Until then this uploaded to
 * dl.amalgative.com (DreamHost web hosting over SSH, and before that a DreamObjects plan
 * that was never set up). The owner ruled that the public repository is the home of the
 * installers and the update feeds, and that copies already installed reach the new feeds
 * through a redirect on the old address (`releaseLayout.mjs`, `dlRedirectHtaccess`). The
 * layout and why a feed is its own release are in `releaseLayout.mjs`.
 *
 * ⚠⚠ **A VERSION'S ASSETS ARE IMMUTABLE AND THIS REFUSES TO OVERWRITE ONE.** An artifact
 * that changes under an installed app is the worst failure this system can have: the
 * updater verified a signature against bytes that are no longer there, and every diagnosis
 * starts from a false premise. Re-publishing means bumping the version, which is cheap.
 *
 * ⚠ **Each run publishes the platforms it HAS, and only their feeds.** The Linux,
 * macOS (unsigned `aarch64` + `x64` with updater signature) and Windows builds publish from
 * their own CI jobs (`linux.yml`, `macos.yml`, `windows.yml`), each into the same version's
 * release (`publish.mjs` can still be run manually from a Mac if needed). A feed file is
 * per platform (`linux-x86_64.json`), so one platform's run cannot remove another's — the
 * defect the old `latest.json` guard existed for cannot happen here, and that file is gone
 * (see below).
 *
 * ⚠ **CREDENTIALS ARE `gh`'s.** A real run calls the GitHub CLI, which reads `GH_TOKEN` (in
 * CI, the job's own token with `contents: write`) or the owner's own `gh auth login`.
 * Nothing here reads, writes or prints a token, and `--dry-run` needs none: it never calls
 * `gh` at all.
 *
 * Usage:
 *   node tools/publish.mjs --dry-run              show exactly what would happen
 *   node tools/publish.mjs                        upload + write the update feeds
 *   node tools/publish.mjs --pull 0.6.6-beta      how to withdraw a release (prints it)
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { canonicalOf, displayOf, feedsFor } from "./versionStrings.mjs";
import { isReleasedIn, effectiveDate } from "./releaseFacts.mjs";
import {
  PUBLIC_REPOSITORY,
  SAFE_ASSET_NAME,
  assetUrl,
  feedTag,
  releasePage,
  uploadName,
  versionTag,
} from "./releaseLayout.mjs";

/**
 * ⚠ Unknown arguments are REFUSED. A misspelt `--dry-run` would otherwise be a REAL
 * publish, and `--add-platform` / `--drop-platform`, which merged into and pruned the old
 * download pointer, are retired with it — a habit that still types them should be told so.
 */
const KNOWN = new Set(["--dry-run", "--pull"]);
{
  const args = process.argv.slice(2);
  const bad = args.filter((a, i) => a.startsWith("--") ? !KNOWN.has(a) : args[i - 1] !== "--pull");
  if (bad.length) {
    console.error(
      `publish: unknown argument ${bad.join(" ")}\n` +
        "  usage: node tools/publish.mjs [--dry-run] | --pull <version>\n" +
        "  ⚠ --add-platform and --drop-platform are retired: each platform publishes its own feed now.",
    );
    process.exit(1);
  }
}

const DRY = process.argv.includes("--dry-run");
const argOf = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const REPO = PUBLIC_REPOSITORY;

/* -- what are we publishing? --------------------------------------------- */

if (!existsSync("version.json")) {
  console.error("publish: run this from an app root (no version.json here)");
  process.exit(1);
}
const v = JSON.parse(readFileSync("version.json", "utf8"));
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
// ⚠ ONE definition — this file used to carry its own copy.
const display = displayOf(v);
const canonical = canonicalOf(v);

/**
 * Which built files are a release.
 *
 * ⚠ Only the formats that can SELF-UPDATE go in the manifest. `.deb` and `.rpm`
 * are uploaded so the download page can offer them, but they are not update
 * targets — an updater that offered a `.deb` would install one and never be able
 * to replace it (`updates.md` §12/U3).
 */
/*
 * The second field is the FEED the target is written into — `<channel>/<feed>.json`, which
 * is what the app's endpoint `…/{{target}}-{{arch}}.json` expands to. The third is the
 * manifest's PLATFORM KEY(S) inside that feed.
 *
 * ⛔⛔ **THE WINDOWS FEED HAD ONE KEY, AND THE LAST FILE UPLOADED WON IT.** Both the setup
 * `.exe` and the `.msi` mapped to `windows-x86_64`, so whichever the bundle walk met second
 * overwrote the other — an NSIS install could be handed the MSI, and the `-msi`/`-nsis`
 * keys the live feed has carried since 0.6.4 vanished. Found publishing 0.6.5, which went
 * out with Redline's copy instead for exactly this reason.
 *
 * ⚠ tauri-plugin-updater 2.10.1 (`updater.rs` `get_urls`) looks up
 * `{os}-{arch}-{installer}` first and falls back to `{os}-{arch}`. So the setup `.exe`
 * writes `windows-x86_64-nsis` AND the plain `windows-x86_64` (the fallback an older
 * client, or one with no bundle type, reads), and the MSI writes ONLY `windows-x86_64-msi`
 * — it can never take the plain key, whatever order the files arrive in. That is the live
 * feed's shape and Redline's table.
 * ⚠ Linux does have an installer name too (`appimage`, so `linux-x86_64-appimage` is tried
 * first), but its fallback is `linux-x86_64`, which is all the live feed carries and all
 * Redline writes. One key is enough there and matching the sibling tools is worth more
 * than a second spelling of the same URL.
 */
const UPDATABLE = [
  // ⚠⚠ **TAURI 2 SIGNS THE `.AppImage` ITSELF; the `.tar.gz` is a TAURI 1 shape.**
  // Both are listed because this tool is vendored into three repositories that do
  // not upgrade on the same day, and a table that knew only one would silently
  // stop finding update targets on whichever side moved first.
  // ⚠ `aarch64` rules MUST precede the generic `.AppImage` x86_64 fallback so ARM64
  // AppImages write `linux-aarch64.json` instead of colliding with `linux-x86_64.json`.
  [/_aarch64\.AppImage\.tar\.gz$/, "linux-aarch64", ["linux-aarch64"]],
  [/_aarch64\.AppImage$/, "linux-aarch64", ["linux-aarch64"]],
  [/\.AppImage\.tar\.gz$/, "linux-x86_64", ["linux-x86_64"]],
  [/\.AppImage$/, "linux-x86_64", ["linux-x86_64"]],
  [/_(arm64|aarch64)-setup\.nsis\.zip$/, "windows-aarch64", ["windows-aarch64-nsis", "windows-aarch64"]],
  [/_(arm64|aarch64)-setup\.exe$/, "windows-aarch64", ["windows-aarch64-nsis", "windows-aarch64"]],
  [/_x64-setup\.nsis\.zip$/, "windows-x86_64", ["windows-x86_64-nsis", "windows-x86_64"]],
  [/_x64\.msi\.zip$/, "windows-x86_64", ["windows-x86_64-msi"]],
  [/_x64-setup\.exe$/, "windows-x86_64", ["windows-x86_64-nsis", "windows-x86_64"]],
  // ⚠ `en-US` only, deliberately narrower than Redline's `[A-Za-z-]+`: Draft configures no
  // WiX languages, and a second language's MSI would be a second claimant on `-msi`.
  // Unmatched, its `.sig` is an orphan and the run refuses loudly instead.
  [/_x64_en-US\.msi$/, "windows-x86_64", ["windows-x86_64-msi"]],
  [/_x64\.app\.tar\.gz$/, "darwin-x86_64", ["darwin-x86_64"]],
  [/_aarch64\.app\.tar\.gz$/, "darwin-aarch64", ["darwin-aarch64"]],
];
const ALSO_UPLOAD = [
  /\.AppImage$/,
  /\.deb$/,
  /\.rpm$/,
  /\.flatpak$/,
  /\.pkg\.tar\.zst$/,
  /\.msi$/,
  /-setup\.exe$/,
  /\.dmg$/,
];

const BUNDLE_DIR = (process.env.AMED_BUNDLE_DIR ?? "").trim() || "src-tauri/target/release/bundle";

function findArtifacts(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) findArtifacts(p, out);
    else out.push(p);
  }
  return out;
}

const all = findArtifacts(BUNDLE_DIR);
/**
 * Tauri 2 on macOS outputs `<Product>.app.tar.gz` without an architecture suffix
 * (unlike `.dmg` or Linux/Windows bundles). Infer the architecture from the companion
 * `.dmg` when unambiguous, falling back to the host arch on darwin so native macOS
 * builds publish directly to `darwin-aarch64` / `darwin-x86_64` with the arch suffix
 * in the upload name.
 */
const dmgArches = new Set(
  all
    .map((f) => /_(aarch64|x64)\.dmg$/.exec(basename(f))?.[1])
    .filter(Boolean),
);
const inferredMacArch =
  dmgArches.size === 1
    ? [...dmgArches][0]
    : process.platform === "darwin"
      ? process.arch === "arm64"
        ? "aarch64"
        : "x64"
      : null;

function matchUpdatable(file) {
  const direct = UPDATABLE.find(([re]) => re.test(file));
  if (direct) return direct;
  if (
    inferredMacArch &&
    /\.app\.tar\.gz$/i.test(file) &&
    !/\.AppImage\.tar\.gz$/i.test(file) &&
    !/_(x64|aarch64)\.app\.tar\.gz$/i.test(file)
  ) {
    return [
      null,
      `darwin-${inferredMacArch}`,
      [`darwin-${inferredMacArch}`],
      inferredMacArch,
    ];
  }
  return null;
}

const artifacts = all.filter((f) => matchUpdatable(f) || ALSO_UPLOAD.some((re) => re.test(f)));

/**
 * ⚠⚠ **A `.sig` WITH NOTHING TO SIGN FOR IS THE SILENT UN-PUBLISH.**
 *
 * The build only writes a `.sig` when it produced an updater artifact. If one
 * exists and `UPDATABLE` does not classify the file beside it, the manifest goes
 * out **without that platform in it** — and every installed build on it polls a
 * path nobody writes, checks successfully, and finds nothing. Forever.
 *
 * This is not hypothetical: on 2026-08-19 Draft's first signed Tauri 2 build
 * produced `…AppImage` + `…AppImage.sig` while this table matched only
 * `.AppImage.tar.gz`, and publish reported **"no update targets in this build"**
 * followed by advice to enable a setting that was already on and sign a build
 * that was already signed. The table was written against Tauri 1's shapes.
 *
 * So the check is not "did we find targets" — it is "is anything SIGNED that we
 * failed to recognise", which catches the next shape change on any platform.
 */
const orphanSigs = all
  .filter((f) => f.endsWith(".sig"))
  .map((f) => f.slice(0, -4))
  .filter((f) => existsSync(f) && !matchUpdatable(f));
if (orphanSigs.length) {
  console.error(
    "publish: these artifacts are SIGNED but are not update targets:\n" +
      orphanSigs.map((f) => `    ${basename(f)}`).join("\n") +
      "\n  ⚠ The build signed them, so it meant them to be updatable. Publishing now would\n" +
      "    write a manifest WITHOUT them, and every installed build on that platform would\n" +
      "    poll a path nobody writes — checking successfully and finding nothing, forever.\n" +
      "  Add the pattern to UPDATABLE (it changed between Tauri 1 and 2).",
  );
  process.exit(1);
}

if (!artifacts.length) {
  console.error(
    `publish: no artifacts under ${BUNDLE_DIR}.\n` +
      "  Run `npm run tauri build` first. On a release this is CI's job: linux.yml, macos.yml and windows.yml build AND publish from the tag.",
  );
  process.exit(1);
}

/**
 * ⚠⚠⚠ **AN ARTIFACT FROM AN OLDER BUILD, PUBLISHED UNDER THIS VERSION'S URL.**
 *
 * `findArtifacts` walks the whole bundle directory and takes everything that
 * matches. **Nothing cleans that directory**, and a `tauri build` only
 * overwrites the formats it produced this time. So a run that rebuilt the
 * AppImage and not the `.deb` leaves the previous `.deb` sitting there, and
 * publish uploads it beside today's build under today's version prefix.
 *
 * ⚠ **This was not hypothetical when the check was written.** Draft's bundle
 * directory on 2026-08-29 held:
 *
 *     appimage/Amalgative Draft_0.5.0_amd64.AppImage      built 2026-08-28
 *     deb/Amalgative Draft_0.1.0_amd64.deb                built 2026-08-11
 *     rpm/Amalgative Draft-0.1.0-1.x86_64.rpm             built 2026-08-11
 *
 * — while `version.json`, `tauri.conf.json` and `Cargo.toml` all said 0.5.0. A
 * dry run with a stand-in signature listed all three as `would PUT` under
 * `draft/0.5.0-beta.1/`, and would have written **three** downloads into the
 * website's `versions.json`. A tester on Debian or Fedora choosing the `.deb`
 * from the 0.5.0 beta page would have installed **0.1.0** — a build predating
 * the entire i18n layer, the licence gate work and the updater itself.
 *
 * ⚠⚠ **And it is not correctable afterwards.** Version paths are immutable by
 * this tool's founding rule; the fix is a counter bump and a NEW folder, with
 * the wrong bytes still served from the old URL for as long as it exists.
 *
 * ⚠ Today the unsigned-target refusal below happens to stop the run before the
 * `.deb` is reached — which is luck, not a defence. The moment a signing key
 * exists (C1) that refusal passes and these go out.
 *
 * ## How the rule is drawn, and what it deliberately cannot see
 *
 * It compares only names that CARRY a version. Tauri's macOS updater bundle is
 * `…_x64.app.tar.gz` with no version in it at all, so a blanket "the filename
 * must contain the version" rule would refuse a legitimate mac release. Instead:
 * collect every `X.Y.Z` token, allow a name with none, and refuse only when
 * none of the ones present is this version.
 *
 * ⚠⚠ **ALL the tokens, not the first — and the first is what this was written
 * as.** A `productName` containing digits (`Amalgative Draft 2.1.0`) puts a
 * version-shaped token ahead of the real one, so a first-match rule would read
 * the PRODUCT's number, disagree with `version.json`, and refuse a correct
 * build. A release tool whose failure mode is blocking a good release is worse
 * than the leak it was added to stop.
 *
 * ⚠ An earlier draft also wrapped the pattern in lookaround to stop `0.5.0`
 * matching inside `10.5.0`. **It was not load-bearing and is gone**: the
 * comparison is token EQUALITY, so `10.5.0` never equals `0.5.0` with or
 * without it. Removing it was checked by mutation — the test that claimed to
 * pin it passed either way, which is what showed the claim was decorative.
 *
 * ⛔ **Stated limit: it cannot see a STALE artifact of the same version.** A
 * `.deb` rebuilt yesterday under 0.5.0 and an AppImage rebuilt today under
 * 0.5.0 are indistinguishable here, because nothing in a Tauri bundle name
 * records which build produced it. What closes that is cleaning the bundle
 * directory before a release build, which `updates.md` should say and this
 * cannot enforce.
 */
const VERSIONS_IN_NAME = /\d+\.\d+\.\d+/g;
const stale = artifacts
  .map((f) => ({ file: f, found: basename(f).match(VERSIONS_IN_NAME) ?? [] }))
  .filter((a) => a.found.length > 0 && !a.found.includes(v.version));
if (stale.length) {
  console.error(
    `publish: ${stale.length} artifact(s) are not version ${v.version}:\n` +
      stale.map((a) => `    ${basename(a.file)}   (says ${a.found.join(", ")})`).join("\n") +
      `\n  ⚠ These are LEFTOVERS from an older build. Nothing cleans ${BUNDLE_DIR},\n` +
      "    and a build only overwrites the formats it produced this time.\n" +
      "  ⚠⚠ Publishing them would serve an old binary from this version's URL, and version\n" +
      "     paths are IMMUTABLE — the mistake is not editable afterwards, only superseded.\n" +
      `  Delete ${BUNDLE_DIR} and rebuild, then publish again.`,
  );
  process.exit(1);
}

/**
 * ⚠⚠ **A PARTIAL SET PASSES EVERY CHECK ABOVE.** The count check catches an EMPTY
 * bundle directory and the name check catches a STALE one. Neither catches a
 * bundle that is current, correctly named, and simply MISSING one format.
 *
 * That was live from 2026-08-26 to 2026-08-27, and it was not hypothetical: for
 * that whole day `npm run tauri build` exited 1 with the AppImage step failing
 * while `.deb` and `.rpm` were written. `--dry-run` reported two artifacts and
 * passed. The AppImage is the ONLY format of the three that can SELF-UPDATE
 * (see UPDATABLE above), so the silent outcome is a Linux release nobody can be
 * updated from — and the download page offering two formats where it promises
 * three.
 *
 * ⚠ Scoped BY PLATFORM, and it has to be: a macOS or Windows build has no
 * AppImage and demanding one would stop every release that is not Linux. The
 * rule is only "if this build produced ANY member of a family, it produced ALL
 * of them" — which fires on the real defect and cannot fire on a platform that
 * was never being built.
 *
 * ⚠⚠ **ONLY THE LINUX FAMILY IS LISTED, DELIBERATELY.** Tauri's `targets: "all"`
 * really does write all three on Linux — measured here, not assumed. What
 * Windows and macOS emit has never been built on this machine, so a family for
 * either would be a PREDICTION, and a wrong one would stop a release that is
 * fine. Add one when there is a build to measure it against, not before.
 * ⚠ Until then a macOS build losing its `.dmg` still passes — a KNOWN gap,
 * written down rather than half-guarded.
 *
 * ⚠ Strict and loud, like the check above, and with no override flag: the cost
 * of a false stop is a rebuild, the cost of a false pass is a release that
 * cannot be updated.
 */
const PLATFORM_FAMILIES = [{ platform: "Linux", formats: [".AppImage", ".deb", ".rpm"] }];

for (const { platform, formats } of PLATFORM_FAMILIES) {
  const present = formats.filter((ext) => artifacts.some((f) => basename(f).endsWith(ext)));
  if (!present.length) continue; // this platform was not built at all - not our business
  const missing = formats.filter((ext) => !present.includes(ext));
  if (missing.length) {
    console.error(
      `publish: this is a ${platform} build and it is INCOMPLETE - ` +
        `${missing.length} of ${formats.length} formats are missing:\n` +
        missing.map((e) => `    ${e}${e === ".AppImage" ? "   <- the only UPDATABLE format" : ""}`).join("\n") +
        `\n\n  Present: ${present.join(", ")}\n\n` +
        "  A build that writes some formats and not others exits NON-ZERO at the bundle\n" +
        "  step while leaving a directory that looks fine. Read the build's exit code,\n" +
        "  not its output directory. Rebuild, do not publish a partial set:\n\n" +
        "    rm -rf src-tauri/target/release/bundle && npm run tauri build\n",
    );
    process.exit(1);
  }
}

/**
 * ⚠⚠ **THE BETA COUNTER IS IN NEITHER `productName` NOR `version`, SO THE NAME
 * CHECK ABOVE CANNOT SEE A COUNTER BUMP AT ALL.**
 *
 * `tauri.conf.json` carries `0.5.0` for `0.5.0-beta.1` and for `0.5.0-beta.2`
 * alike — Tauri wants a plain semver there — so every artefact filename is
 * byte-identical across a beta cut. On 2026-08-27 that was live: `0.5.0-beta.2`
 * was tagged while `bundle/` still held the pre-cut build, and it passed the
 * count check, the name check AND the platform-family check. What it actually
 * contained was
 *
 *     Amalgative Sequence 0.5.0 B1 (566caf4+, 2026-08-18)
 *
 * — the old build string, and worse the old **release date**, which is what
 * starts the 120-day beta expiry clock. Testers would have been handed a window
 * already nine days spent, by a binary calling itself B1, under a B2 URL.
 *
 * ⚠ The obvious check does not work: the version string is NOT greppable in any
 * of the three artefacts — `.AppImage` is squashfs, `.deb` and `.rpm` carry
 * compressed payloads, and all three return zero hits. Measured, not assumed.
 * Decompressing them here would mean depending on `ar`, `tar` and `rpm2cpio`,
 * and this file is deliberately dependency-free.
 *
 * ⚠ Comparing against the built BINARY does not work either, and for a reason
 * worth writing down: Tauri **re-patches** `target/release/<app>` between
 * bundles ("Patching … with bundle type information: deb / rpm / appimage"), so
 * its mtime lands in the MIDDLE of the artefacts, not before them. An ordering
 * check against it looks reasonable and is simply wrong.
 *
 * What is left is the one file whose mtime means something exact: `version.json`
 * is REWRITTEN by `tools/release.mjs` at the moment of the cut. So an artefact
 * older than it was built for a version that is no longer the one being
 * published. That is the whole failure, stated directly.
 *
 * ⚠ **An mtime is evidence, not proof** — `touch` defeats it, and a filesystem
 * that loses timestamps would too. It is not trying to stop a forgery; it stops
 * the thing that actually happens, which is cutting a release and forgetting to
 * rebuild before publishing.
 */
{
  const cutAt = statSync("version.json").mtimeMs;
  const stale = artifacts.filter((f) => statSync(f).mtimeMs < cutAt);
  if (stale.length) {
    console.error(
      `publish: ${stale.length} artifact(s) were built BEFORE ${display} was cut:\n` +
        stale.map((f) => `    ${basename(f)}`).join("\n") +
        `\n\n  version.json was written at ${new Date(cutAt).toISOString()}; these predate it.\n` +
        "  Their filenames are correct — the beta counter is not in a filename — but the\n" +
        "  binaries inside carry the PREVIOUS build string and the PREVIOUS release date,\n" +
        "  which is what starts the beta expiry clock. Rebuild before publishing:\n\n" +
        "    rm -rf src-tauri/target/release/bundle && npm run tauri build\n",
    );
    process.exit(1);
  }
}

/* -- GitHub Releases, through `gh` ---------------------------------------- */

/**
 * ⚠ The GitHub CLI rather than the REST API by hand: it is on every hosted runner and on the
 * owner's machines, it reads the token itself (so this file never touches one), and upload is
 * one command. `--repo` on every call, so a checkout whose `origin` is the PRIVATE repository
 * still publishes to the public one — and only to it.
 */
const gh = (args) => spawnSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
/** The last lines of what a failed command said — the reason, not the whole transcript. */
const said = (r) =>
  r.error ? String(r.error.message ?? r.error) : `${r.stderr ?? ""}${r.stdout ?? ""}`.trim().split("\n").slice(-3).join(" | ") || `exit ${r.status}`;

/** tag → Set of asset names, or null when the release does not exist. Real runs only. */
const assetCache = new Map();
/**
 * ⚠ THROWS when it cannot tell, rather than returning "no assets" — an unanswerable
 * question is not a "no", and a false "no" here overwrites a released file. Only gh's own
 * "release not found" means there is nothing there.
 */
function assetsOf(tag) {
  if (assetCache.has(tag)) return assetCache.get(tag);
  const r = gh(["release", "view", tag, "--repo", REPO, "--json", "assets", "--jq", ".assets[].name"]);
  let names;
  if (r.status === 0) names = new Set(String(r.stdout).split("\n").filter(Boolean));
  else if (/release not found/i.test(`${r.stderr}${r.stdout}`)) names = null;
  else throw new Error(`cannot read the release ${tag} of ${REPO}: ${said(r)}`);
  assetCache.set(tag, names);
  return names;
}

async function exists(key) {
  const at = key.indexOf("/");
  return assetsOf(key.slice(0, at))?.has(key.slice(at + 1)) ?? false;
}

/**
 * Create the release `tag` unless it exists. ⚠ Two platforms' jobs publish into one
 * version's release at about the same time, so a "create" that fails because the other job
 * created it first is not a failure: the release is asked for again, and only a release that
 * still does not exist refuses.
 */
function ensureRelease(tag, { title, notes, verifyTag, target }) {
  if (DRY) {
    console.log(`  would CREATE release ${tag} unless it exists`);
    return;
  }
  if (assetsOf(tag) !== null) return;
  const args = ["release", "create", tag, "--repo", REPO, "--title", title, "--notes", notes];
  // ⚠ A version's release must sit on a tag that ALREADY EXISTS on the public repository —
  // the commit the gate passed. Without --verify-tag, gh would create the tag itself, on
  // whatever the default branch is now.
  if (verifyTag) args.push("--verify-tag");
  if (target) args.push("--target", target);
  // ⚠⚠ Every 0.6.x build is a beta, and a feed is a pointer, not a version: both are
  // pre-releases and never "Latest". A plain release (channel `release`) becomes Latest.
  if (v.channel !== "release" || !verifyTag) args.push("--prerelease", "--latest=false");
  const r = gh(args);
  assetCache.delete(tag);
  if (r.status !== 0 && assetsOf(tag) === null) {
    console.error(`publish: cannot create the release ${tag} on ${REPO}: ${said(r)}\n  Nothing was uploaded.`);
    process.exit(1);
  }
  console.log(`  created release ${tag}`);
}

/** Where a run stages the files it uploads under their upload names, made at the first upload. */
let STAGE = null;

async function put(key, body, label, { replace = false } = {}) {
  if (DRY) {
    console.log(`  would PUT  ${key.padEnd(60)} ${label}`);
    return;
  }
  const at = key.indexOf("/");
  const tag = key.slice(0, at);
  const name = key.slice(at + 1);
  // ⚠ Staged under its UPLOAD name, in a folder of its own: gh names the asset after the
  // file, and the bundle's own name has a space in it (see `uploadName`).
  STAGE ??= mkdtempSync(join(tmpdir(), "draft-publish-"));
  const dir = join(STAGE, tag);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, body);
  // ⚠ `--clobber` ONLY for a feed. A version's assets are immutable; without it gh refuses
  // an asset that exists, which is the same rule enforced a second time by the store.
  const r = gh(["release", "upload", tag, path, "--repo", REPO, ...(replace ? ["--clobber"] : [])]);
  rmSync(path, { force: true });
  if (r.status !== 0) {
    // ⚠ The REASON, and what is now on the server: assets already uploaded by this run are
    // named by no feed yet, so deleting them is safe, and nothing else is.
    console.error(
      `publish: uploading ${key} failed — ${said(r)}\n` +
        `  ⚠ Earlier assets of this run are in ${releasePage(tag)} and NO FEED names them yet.\n` +
        "    Delete those assets (gh release delete-asset), then publish again.",
    );
    process.exit(1);
  }
  console.log(`  put ${key}  ${label}`);
}

/* -- publish -------------------------------------------------------------- */

const tag = versionTag(canonical);
console.log(`\npublish: ${conf.productName} ${canonical} (${v.channel})`);
console.log(`  target: ${releasePage(tag)}\n`);

if (argOf("pull")) {
  // ⚠ Withdrawing is DELETING the version's release, not just editing the feeds: a public
  // release lists its assets, so one left behind stays findable and installable after you
  // have decided it should not be.
  const pulled = versionTag(argOf("pull"));
  console.log("publish --pull is not implemented yet. To withdraw a release:");
  console.log(`  1. gh release delete ${pulled} --repo ${REPO}     (the tag stays; it is the gated commit)`);
  console.log(`  2. re-run publish from the previous good build, so the feeds point back at it`);
  console.log("⚠ Both steps. The feeds alone leave the artifacts listed and reachable.");
  process.exit(0);
}

/**
 * ⚠⚠ **The upload name is SANITISED; the local filename is not.**
 *
 * Tauri derives bundle filenames from `productName`, which is "Amalgative Draft" — a space —
 * and 2.11 has no `bundle.fileName` override. Renaming `productName` would fix it and break
 * the window title, so the rename happens HERE instead: the built file keeps its name on
 * disk, and the asset is clean. On GitHub it is also NECESSARY: an uploaded name with a
 * space is renamed by GitHub (to a dot), and the feed would name a file that does not exist.
 *
 * ⚠ The `.sig` name is derived from the same sanitised name, so the signature can never end
 * up beside a differently-named artifact. Since 2026-10-01 the upload name also drops the
 * version from an AppImage's — `uploadName` in `releaseLayout.mjs` has the rule and why. The
 * local file keeps its versioned name, so every guard above, which reads LOCAL names, is
 * unaffected.
 */
const cleanName = (n) => uploadName(n, v.version);

/* -- every refusal, BEFORE the first byte is written ----------------------- */

/**
 * ⚠⚠⚠ **EVERY REFUSAL HAPPENS BEFORE THE FIRST UPLOAD — and twice now it did not.**
 *
 * The `.sig` and overwrite checks once lived INSIDE the upload loop, after the
 * `put`. So a run that uploaded the AppImage and then found no `.sig` beside it
 * exited having already written an object — **to a path this tool's founding
 * rule says is immutable and never rewritten.** Re-running after fixing the
 * signature then hit the tool's own overwrite refusal on the object its own
 * failed run had left, and the only way forward was a counter bump: a version
 * number burned by an error that shipped nothing. That was Draft on 2026-08-29.
 *
 * ⛔⛔ **AND THEN AGAIN, FOUND 2026-10-01 PUBLISHING 0.6.5.** That fix moved those
 * two checks up and left three more below the upload loop: a missing `builtOn`,
 * the `--add-platform` refusals, and the platform-loss guard. Each was decidable
 * before a single byte went out, and each, refusing AFTER the artefacts, strands
 * an immutable version folder with no pointer and no feed naming it. 0.6.5 was
 * published with Redline's copy instead.
 *
 * ⚠⚠ **A publish is not a transaction and cannot be made one** — there is no
 * rollback for an uploaded asset, and deleting one would be the rewrite the
 * immutability rule forbids. What CAN be done is to decide everything
 * decidable first, which is all this section is. Below the line marked
 * "upload", nothing may refuse; `publish.ordering.test.ts` reads this file and
 * fails if a refusal appears there.
 *
 * ⚠ **None of these is gated on `--dry-run`** except the ones that ask GitHub (the
 * repository and tag a CI run is for, the tag existing, and the overwrite check), which
 * a dry run, needing no credentials, cannot. A rehearsal that permits what the real run
 * refuses teaches the wrong lesson.
 */
const uploads = artifacts.map((file) => {
  const match = matchUpdatable(file);
  const base = cleanName(basename(file));
  const name = match?.[3] ? base.replace(/\.app\.tar\.gz$/i, `_${match[3]}.app.tar.gz`) : base;
  return { file, name, key: `${tag}/${name}`, feed: match?.[1], platformKeys: match?.[2] ?? [] };
});

/**
 * ⛔ **A NAME GITHUB WOULD CHANGE.** GitHub silently renames an asset whose name holds a
 * character it does not keep (a space becomes a dot), so the asset would exist under one
 * name and the feed would name another — an update every installed build finds and cannot
 * download. `uploadName` removes spaces; this refuses whatever else a future bundle name
 * might carry.
 */
{
  const unsafe = uploads.filter((u) => !SAFE_ASSET_NAME.test(u.name) || !SAFE_ASSET_NAME.test(`${u.name}.sig`));
  if (unsafe.length) {
    console.error(
      `publish: ${unsafe.length} artefact name(s) would be changed by GitHub on upload:\n` +
        unsafe.map((u) => `    ${u.name}`).join("\n") +
        "\n  ⚠ The feed would then name a file that does not exist. Nothing was uploaded.\n" +
        "  Teach uploadName (tools/releaseLayout.mjs) the new character.",
    );
    process.exit(1);
  }
}

/**
 * ⛔ **TWO FILES, ONE NAME ON THE SERVER — THE LAST ONE WINS, SILENTLY.** That is
 * the Windows-feed defect's general form: the setup `.exe` and the `.msi` both
 * wrote `windows-x86_64`, and whichever the walk met second was what installs
 * were offered. Two places it can still happen, both refused here:
 *
 * - two artefacts with one UPLOAD NAME — more likely now an AppImage's name drops
 *   its version (`Amalgative Draft_0.6.6_amd64.AppImage` and a hand-copied
 *   `Amalgative-Draft_amd64.AppImage` would land on one asset);
 * - two artefacts claiming one MANIFEST KEY — a Tauri 1 `.AppImage.tar.gz` beside
 *   a Tauri 2 `.AppImage`, or a `.nsis.zip` beside a setup `.exe`.
 */
{
  const claims = new Map();
  const claim = (what, by) => claims.set(what, [...(claims.get(what) ?? []), by]);
  for (const u of uploads) {
    claim(`asset ${u.key}`, basename(u.file));
    for (const pk of u.platformKeys) claim(`${u.feed}.json key "${pk}"`, basename(u.file));
  }
  const clashes = [...claims].filter(([, by]) => by.length > 1);
  if (clashes.length) {
    console.error(
      `publish: ${clashes.length} name(s) on the server would be written by more than one artefact:\n` +
        clashes.map(([what, by]) => `    ${what}\n      ${by.join("\n      ")}`).join("\n") +
        "\n  ⚠ The last one uploaded would win, silently. Nothing was uploaded.\n" +
        `  Remove the one that is not this release from ${BUNDLE_DIR} and publish again.`,
    );
    process.exit(1);
  }
}

const unsigned = uploads.filter((u) => u.feed && !existsSync(`${u.file}.sig`));
if (unsigned.length) {
  console.error(
    `publish: ${unsigned.length} update target(s) have no .sig beside them:\n` +
      unsigned.map((u) => `    ${u.name}`).join("\n") +
      "\n  ⚠ The updater REFUSES an unsigned artifact, so publishing one would ship a build\n" +
      "    nobody can install. Set TAURI_SIGNING_PRIVATE_KEY and rebuild (updates.md section 1).",
  );
  process.exit(1);
}

/* -- the facts the placeholder must not supply ---------------------------- */

/**
 * ⚠⚠ `releasedOn` is a PLACEHOLDER until `release.mjs` cuts, and on 2026-09-14 it
 * was found feeding THREE consumers that should not have had it: the About box,
 * the beta expiry clock, and — below — the feeds' `pub_date`. Each was fixed
 * separately because each was found separately. The rule lives in
 * `releaseFacts.mjs` now so a fourth consumer cannot quietly get it wrong.
 *
 * ⚠ `builtOn` is read from the GENERATED `src/version.ts`, which is what the
 * artefacts being published actually carry — not today's date, because a build
 * may have been made on an earlier day than the publish.
 *
 * ⛔ Read HERE, before the uploads. It used to be read after them, so a tree with
 * no `src/version.ts` uploaded every artefact and then refused to write the
 * feeds that would have named them.
 */
const generated = existsSync("src/version.ts") ? readFileSync("src/version.ts", "utf8") : "";
const builtOn = /builtOn: "([^"]+)"/.exec(generated)?.[1];
if (!builtOn) {
  console.error(
    "publish: cannot read builtOn from src/version.ts — run `npm run version:sync` first.\n" +
      "  Nothing was uploaded.",
  );
  process.exit(1);
}
const changelog = existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : "";
const isReleased = isReleasedIn(changelog, { canonical, display });
const shownDate = effectiveDate({ isReleased, releasedOn: v.releasedOn, builtOn });

/**
 * ⛔ **`latest.json` IS GONE, and so is the guard that protected it (2026-10-27).** It was
 * the download pointer amalgative.com's buttons read, REPLACED WHOLESALE by each publish, so
 * a run that had not built macOS removed the macOS download (Sequence, 2026-09-17); the
 * guard refused that, and `--add-platform` / `--drop-platform` managed it. Two facts retired
 * it together: a GitHub release asset carries no CORS header (measured 2026-10-27: neither
 * github.com's 302 nor the asset store's 200 sends `Access-Control-Allow-Origin`), so the
 * site could not read it there; and each platform now publishes from its own job into the
 * same release, so a pointer written whole by one run would be exactly the defect. The
 * version's release IS the download list now — its assets are listed by GitHub's API, which
 * does send CORS — and the feeds below are per platform, so no run can remove another's.
 */

/* -- the GitHub side: asked only by a real run ------------------------------ */

if (!DRY) {
  /**
   * ⛔ **A CI run publishes only the repository and the tag it was started for.** A fork's
   * Actions run this same workflow; its token cannot write here, but a run that tried would
   * fail half-way, and a fork has no signing key — so say so first. And a tag push of
   * `v0.6.6-beta` must publish `0.6.6-beta`: a version.json that says otherwise is a tag on
   * the wrong commit.
   */
  const ciRepo = process.env.GITHUB_REPOSITORY;
  if (ciRepo && ciRepo !== REPO) {
    console.error(`publish: REFUSED — this CI run belongs to ${ciRepo}, and releases are published only to ${REPO}.\n  Nothing was uploaded.`);
    process.exit(1);
  }
  if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== tag) {
    console.error(
      `publish: REFUSED — this run is for the tag ${process.env.GITHUB_REF_NAME}, but version.json says ${canonical} (tag ${tag}).\n` +
        "  The tag is on a commit whose version is not the one it names. Nothing was uploaded.",
    );
    process.exit(1);
  }

  /** ⛔ The tag must already be on the public repository: a release is made from a gated, pushed commit. */
  const tagRef = gh(["api", `repos/${REPO}/git/ref/tags/${tag}`, "--jq", ".object.sha"]);
  if (tagRef.status !== 0) {
    console.error(
      `publish: REFUSED — the tag ${tag} is not on ${REPO} (${said(tagRef)}).\n` +
        "  Push the snapshot and the tag to the public repository first (docs/internal/RELEASE.md).\n" +
        "  Nothing was uploaded.",
    );
    process.exit(1);
  }

  /**
   * ⚠⚠ **EVERY asset is checked for existence up front, not one at a time inside the loop**
   * — the artefact AND its `.sig`. Artefact A uploading and artefact B then colliding leaves
   * exactly the half-written version this refusal exists to prevent.
   */
  const expectedKeys = [];
  const taken = [];
  try {
    for (const u of uploads) {
      expectedKeys.push(u.key);
      if (await exists(u.key)) taken.push(u.key);
      if (u.feed) {
        expectedKeys.push(`${u.key}.sig`);
        if (await exists(`${u.key}.sig`)) taken.push(`${u.key}.sig`);
      }
    }
  } catch (e) {
    console.error(`publish: REFUSED — ${e.message}\n  Without it there is no telling what would be overwritten. Nothing was uploaded.`);
    process.exit(1);
  }
  if (taken.length) {
    if (process.env.AMDR_SKIP_IF_ALL_PUBLISHED === "1" && taken.length === expectedKeys.length) {
      console.log(
        `publish: all ${expectedKeys.length} asset(s) for this build are already published on ${tag} — immutable, skipping cleanly.`,
      );
      process.exit(0);
    }
    console.error(
      `publish: ${taken.length} asset(s) already exist:\n` +
        taken.map((k) => `    ${k}`).join("\n") +
        "\n  ⚠ A version's assets are IMMUTABLE. An artifact that changes under an installed app\n" +
        "    means the updater verified a signature against bytes that are no longer there.\n" +
        "  Nothing was uploaded. Bump the counter in version.json and publish again.",
    );
    process.exit(1);
  }
}

/** Compare dotted numeric semver triples (`"0.9.43"` vs `"0.9.42"`). */
function compareSemver(a, b) {
  const pa = String(a ?? "").split("-")[0].split(".").map((n) => Number(n) || 0);
  const pb = String(b ?? "").split("-")[0].split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The releases this run writes into, created first if they do not exist: the version's, and
 * the feed of every channel a build on this channel can read (`feedsFor`, see below). An
 * empty release is harmless and a retry finds it, so creating one is not an upload.
 */
const feeds = feedsFor(v.channel);
const hasFeeds = uploads.some((u) => u.feed);
const newerFeeds = new Set();
if (!DRY && hasFeeds) {
  const feedFiles = [...new Set(uploads.map((u) => u.feed).filter(Boolean))];
  for (const feed of feeds) {
    const fTag = feedTag(feed);
    for (const feedFile of feedFiles) {
      const fKey = `${fTag}/${feedFile}.json`;
      if (!(await exists(fKey))) continue;
      const dl = gh(["release", "download", fTag, "--pattern", `${feedFile}.json`, "--output", "-", "--repo", REPO]);
      if (dl.status === 0 && dl.stdout) {
        try {
          const live = JSON.parse(dl.stdout);
          if (live?.version && compareSemver(live.version, v.version) > 0) {
            newerFeeds.add(fKey);
            console.log(
              `publish: keeping ${fKey} at newer version ${live.version} (skipping downgrade to ${v.version}).`,
            );
          }
        } catch {
          // Non-JSON or unreadable feed will be replaced cleanly below.
        }
      }
    }
  }
}
ensureRelease(tag, {
  title: `Amalgative Draft ${display}`,
  notes: `Amalgative Draft ${display} (${canonical}). What changed: https://github.com/${REPO}/blob/${tag}/CHANGELOG.md`,
  verifyTag: true,
});
if (hasFeeds) {
  for (const feed of feeds) {
    ensureRelease(feedTag(feed), {
      title: `Update feed: ${feed}`,
      notes:
        `Not a release. The files here are what an installed Amalgative Draft on the ${feed} channel reads to find its next update; ` +
        `they are replaced by every publish. Downloads are on each version's own release.`,
      verifyTag: false,
      target: process.env.GITHUB_SHA || undefined,
    });
  }
}

/* -- upload --------------------------------------------------------------- */

/*
 * ⛔ By here every refusal has passed. Nothing below this line may refuse —
 * `publish.ordering.test.ts` fails if a `process.exit(1)` appears after it.
 */
const platforms = {};
for (const { file, feed, platformKeys, key } of uploads) {
  await put(key, readFileSync(file), `${(statSync(file).size / 1048576).toFixed(1)} MB`);
  if (!feed) continue;
  const sigPath = `${file}.sig`;
  await put(`${key}.sig`, readFileSync(sigPath), "signature");
  platforms[feed] ??= {};
  // ⚠ Only the setup .exe claims the plain `windows-x86_64` key (see UPDATABLE), and the
  // clash refusal above guarantees no key is claimed twice — so no order can overwrite one.
  const at = key.indexOf("/");
  for (const pk of platformKeys) {
    platforms[feed][pk] = { signature: readFileSync(sigPath, "utf8").trim(), url: assetUrl(key.slice(0, at), key.slice(at + 1)) };
  }
}

/* -- the manifest --------------------------------------------------------- */

if (!Object.keys(platforms).length) {
  // ⚠ NOT an error. A build with no self-updating artifact (no `createUpdaterArtifacts`, or
  // a platform with no updater) still has downloads a tester needs, and they are uploaded.
  console.log("\npublish: no update targets in this build — artifacts uploaded, feeds unchanged.");
  console.log("  (enable bundle.createUpdaterArtifacts and sign, to publish a self-updating build)");
  process.exit(0);
}

const manifest = {
  version: v.version,
  notes: `See ${releasePage(tag)}`,
  // ⚠ NOT `releasedOn` — see above. An unreleased build dates itself to when it was built.
  pub_date: new Date(`${shownDate}T00:00:00Z`).toISOString(),
  platforms,
};

/**
 * ⚠ One manifest PER FEED FILE, not one shared file. A release published from the Linux job
 * would otherwise overwrite the manifest with only its own platform in it, silently
 * un-publishing the Windows and macOS builds — and nothing would look wrong.
 * ⚠ A feed file carries EVERY key for its os-arch: `windows-x86_64.json` holds
 * `windows-x86_64`, `-nsis` and `-msi`, because the updater reads that one file and
 * then picks its key inside it.
 */
/**
 * ⛔⛔ **INTO EVERY FEED A BUILD ON THIS CHANNEL CAN READ, not just its own.** A
 * build polls ONE feed, so with the manifest written only to its own channel, a beta
 * install never saw an RC and an RC install never saw a release. Combined with
 * every pre-release of `1.0.0` carrying the plain version `1.0.0`, a tester on
 * `1.0.0 B` was offered nothing ever — the check SUCCEEDED and found its own
 * version, which is the silent shape this whole system keeps producing.
 *
 * ⚠ `feedsFor` is cumulative and FORWARD-ONLY, so a release install is never
 * offered a later beta. That is what makes one feed safe for both.
 *
 * ⚠ NOT guarded: publishing an older line into a shared feed — a 1.0 hotfix RC
 * after a 1.1 beta — would offer it to installs below both. Cut in ladder order.
 *
 * ⚠ REPLACED (`--clobber`), unlike a version's assets: a feed is a pointer, not a release.
 * gh deletes the old asset and uploads the new one, so for a few seconds the feed 404s;
 * an updater that checks in that window gets a 404, which it reports as a FAILED check (not
 * "no update"), and finds the update at its next check.
 */
for (const feedFile of Object.keys(platforms)) {
  const body = JSON.stringify({ ...manifest, platforms: platforms[feedFile] }, null, 2);
  for (const feed of feeds) {
    const key = `${feedTag(feed)}/${feedFile}.json`;
    if (newerFeeds.has(key)) continue;
    await put(key, body, `manifest (${feed})`, { replace: true });
    // ⚠ One line per feed file in a dry run, so the KEY SET the updater will read is visible
    // and testable — "2 update target(s)" read the same with one Windows key or three.
    if (DRY) console.log(`  manifest ${key} ${JSON.stringify(platforms[feedFile])}`);
  }
}

if (STAGE) rmSync(STAGE, { recursive: true, force: true });

const keyCount = Object.values(platforms).reduce((n, p) => n + Object.keys(p).length, 0);
console.log(`\npublish: done — ${Object.keys(platforms).length} feed file(s), ${keyCount} update key(s):`);
for (const [feedFile, keys] of Object.entries(platforms)) {
  console.log(`  ${feedFile}.json  ${Object.keys(keys).join(", ")}`);
}
console.log(`  feeds: ${assetUrl(feedTag(v.channel), "<target>-<arch>.json")}`);
