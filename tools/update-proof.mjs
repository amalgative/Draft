#!/usr/bin/env node
/**
 * The W2 end-to-end update proof, as a harness rather than a procedure.
 *
 * `docs/internal/RELEASE.md` records five steps that prove **download → verify → install →
 * restart** — the one link in the updater chain that has never run. Signing was
 * proven on 2026-08-20 with a throwaway key; everything downstream of the real
 * keypair works. What is left is the install itself.
 *
 * ## ⛔ STEP 2 IS NOT HERE, AND CANNOT BE
 *
 * The proof needs `plugins.updater.dangerousInsecureTransportProtocol`, because
 * the feed is `http://localhost`. **An agent session is not allowed to set that
 * flag** — `docs/internal/RELEASE.md` says so and this script does not work around it. Run
 * `preflight`; it will tell you exactly what to set and refuse until you have.
 *
 * ⚠⚠ **NEVER SHIP A BUILD MADE THIS WAY.** The flag disables the https
 * requirement that exists to stop an update being served over a connection
 * anyone can rewrite. `restore` puts everything back and checks that it did.
 *
 * ## What this adds over running the five steps by hand
 *
 * Two traps that a careful person still meets:
 *
 * 1. **`version:sync` REWRITES the endpoint.** It derives the URL from
 *    `version.json`'s channel, so bumping the version silently points the build
 *    back at production — and a build pointed at the GitHub feed (dl.amalgative.com until 2026-10-27)
 *    proves nothing locally. `build` re-applies the local endpoint AFTER the
 *    sync, every time, and verifies it stuck.
 * 2. **A rebuild over a leftover `AppDir` fails, and looks like it worked.**
 *    linuxdeploy's gtk plugin is not idempotent; the run dies with nothing but
 *    `failed to run linuxdeploy` and leaves the PREVIOUS `.AppImage` in place
 *    with a plausible size and a fresh mtime. `build` deletes the AppDir and the
 *    stale artifact first, and refuses if the output it ends up with is older
 *    than the run that was supposed to make it.
 *
 * ## Usage
 *
 *     node tools/update-proof.mjs preflight    # what is set, what is missing
 *     node tools/update-proof.mjs keygen       # a THROWAWAY keypair, step 1
 *     node tools/update-proof.mjs build 0.5.0  # step 3, first build
 *     node tools/update-proof.mjs build 0.5.1  # step 3, second build
 *     node tools/update-proof.mjs manifest 0.5.1
 *     node tools/update-proof.mjs serve        # step 4's feed on :8788
 *     node tools/update-proof.mjs restore      # step 5, and it VERIFIES
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ⚠ `fileURLToPath`, not `.pathname`. This repository lives at
 * `~/Dev/Amalgative Draft` — the space percent-encodes to `%20` in a URL
 * pathname, and every path built from it then misses by one character.
 * `chooserDrift.test.ts` reaches for `decodeURIComponent` for the same reason.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CONF = join(ROOT, "src-tauri/tauri.conf.json");
const VERSION = join(ROOT, "version.json");
const BUNDLE = join(ROOT, "src-tauri/target/release/bundle/appimage");
const KEY = "/tmp/amdr-update-proof.key";
const FEED = "/tmp/amdr-update-proof-feed";
const PORT = 8788;
const TARGET = "linux-x86_64";
/** ⚠ The literal Tauri expands, kept in the shape `publish.mjs` writes. */
const LOCAL_ENDPOINT = `http://localhost:${PORT}/draft/beta/{{target}}-{{arch}}.json`;

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const say = (...a) => console.log(...a);
const die = (msg) => {
  console.error(`\n⛔ ${msg}\n`);
  process.exit(1);
};

/** Run inside the build container. ⚠ `amdr-build` is SHARED — never recreate it. */
function inContainer(script) {
  const r = spawnSync("distrobox", ["enter", "amdr-build", "--", "bash", "-lc", script], {
    stdio: "inherit",
    cwd: ROOT,
  });
  if (r.status !== 0) die(`the container step failed (exit ${r.status})`);
}

/* ── preflight ─────────────────────────────────────────────────────────── */

function preflight() {
  const conf = read(CONF);
  const up = conf.plugins?.updater ?? {};
  const v = read(VERSION);
  const problems = [];
  const notes = [];

  if (!existsSync(KEY)) notes.push(`no throwaway key yet — run: node tools/update-proof.mjs keygen`);
  else notes.push(`throwaway key present at ${KEY}`);

  const endpoint = up.endpoints?.[0] ?? "";
  if (endpoint !== LOCAL_ENDPOINT) {
    problems.push(
      `plugins.updater.endpoints[0] is\n      ${endpoint || "(unset)"}\n` +
        `    it must be\n      ${LOCAL_ENDPOINT}`,
    );
  }
  if (up.dangerousInsecureTransportProtocol !== true) {
    problems.push(
      "plugins.updater.dangerousInsecureTransportProtocol is not true.\n" +
        "    ⛔ THIS ONE IS YOURS TO SET — an agent session is not allowed to.\n" +
        "    ⚠ Without it the app PANICS AT STARTUP on an http endpoint: the window\n" +
        '      never opens, with PluginInitialization("updater", "…must use a secure\n' +
        '      protocol like `https`").  It is not a failed check, it is no app.',
    );
  }
  if (existsSync(KEY) && up.pubkey !== readFileSync(`${KEY}.pub`, "utf8").trim()) {
    problems.push(
      `plugins.updater.pubkey is not the throwaway key's public half.\n` +
        `    paste the contents of ${KEY}.pub`,
    );
  }

  say(`\nversion.json: ${v.version} (${v.channel}), releasedOn ${v.releasedOn}`);
  for (const n of notes) say(`  · ${n}`);
  if (!problems.length) {
    say("\n✅ ready — every step below this is scriptable.\n");
    return true;
  }
  say(`\n⚠ ${problems.length} thing(s) to set in src-tauri/tauri.conf.json:\n`);
  for (const p of problems) say(`  ⛔ ${p}\n`);
  say("Then re-run preflight. ⚠ RESTORE when you are done: node tools/update-proof.mjs restore\n");
  return false;
}

/* ── keygen ────────────────────────────────────────────────────────────── */

function keygen() {
  if (existsSync(KEY)) die(`${KEY} already exists — delete it first if you mean to replace it`);
  inContainer(`cd "${ROOT}" && npx tauri signer generate --ci -p "" -f -w ${KEY}`);
  say(`\n✅ throwaway keypair written.`);
  say(`   ⚠ THIS IS NOT C1. It is meant to be discarded, and it proves only what is`);
  say(`     downstream of the key. Delete it when the proof is done.\n`);
  say(`   public half — paste into plugins.updater.pubkey:\n`);
  say(readFileSync(`${KEY}.pub`, "utf8").trim());
  say("");
}

/* ── build ─────────────────────────────────────────────────────────────── */

/** Put the local endpoint back after `version:sync` derives the production one. */
function reapplyLocalEndpoint() {
  const conf = read(CONF);
  conf.plugins.updater.endpoints = [LOCAL_ENDPOINT];
  writeFileSync(CONF, `${JSON.stringify(conf, null, 2)}\n`);
  if (read(CONF).plugins.updater.endpoints[0] !== LOCAL_ENDPOINT) {
    die("re-applying the local endpoint did not take — stop and look at tauri.conf.json");
  }
}

function build(version) {
  if (!version) die("build needs a version: node tools/update-proof.mjs build 0.5.1");
  if (!preflight()) die("preflight is not satisfied — nothing was built");
  if (!existsSync(KEY)) die(`no throwaway key at ${KEY} — run keygen first`);

  const v = read(VERSION);
  if (v.version !== version) {
    writeFileSync(VERSION, `${JSON.stringify({ ...v, version }, null, 2)}\n`);
    say(`version.json → ${version}`);
  }
  execFileSync("npm", ["run", "version:sync"], { cwd: ROOT, stdio: "inherit" });
  // ⚠ AFTER the sync, always. version-sync derives the production endpoint from
  // the channel and would otherwise point this build at the production feed.
  reapplyLocalEndpoint();
  say(`endpoint re-applied → ${LOCAL_ENDPOINT}`);

  /**
   * ⚠⚠ A rebuild over a leftover AppDir fails with only `failed to run
   * linuxdeploy`, and leaves the PREVIOUS .AppImage in place — plausible size,
   * fresh mtime, and it reads as a successful build.
   */
  if (existsSync(BUNDLE)) {
    for (const name of readdirSync(BUNDLE)) {
      if (name.endsWith(".AppDir") || name.endsWith(".AppImage") || name.endsWith(".sig")) {
        rmSync(join(BUNDLE, name), { recursive: true, force: true });
        say(`removed stale ${name}`);
      }
    }
  }
  const startedAt = Date.now();

  // ⚠ The key's CONTENTS. TAURI_SIGNING_PRIVATE_KEY_PATH is advertised by
  // `signer generate` and the build still refuses with "no private key".
  // ⚠ NO_STRIP must be the literal `true`.
  //
  // ⚠⚠ This comment used to add "`1` does not work", and THAT WAS NEVER
  // MEASURED HERE. Traced 2026-08-31: the original note (`c0ebd09`, 2026-08-11)
  // says only "must be the literal string `true`" — an instruction — and the
  // stronger claim first appears in THIS comment on 2026-08-28, seventeen days
  // later, with no experiment recorded anywhere in the repo. An instruction
  // hardened into a measurement while nobody was looking.
  //
  // Redline 68 and Sequence have both since PROVED `1` works, on 2026-08-31 and
  // 2026-08-27. Their binary is not ours: `~/.cache/tauri/linuxdeploy` changed
  // between 08-12 and 08-13, so the 08-11 instruction was written against the
  // OLD one and every proof of `1` is against the current one. `true` is kept
  // because it is correct under every reading, not because `1` is known bad.
  inContainer(
    `cd "${ROOT}" && export TAURI_SIGNING_PRIVATE_KEY="$(cat ${KEY})" ` +
      `&& export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" ` +
      `&& NO_STRIP=true npm run tauri build -- --bundles appimage`,
  );

  const made = artifacts();
  if (!made.appImage) die("no .AppImage was produced");
  if (!made.sig) die("no .sig was produced — the key did not reach the bundler");
  if (statSync(made.appImage).mtimeMs < startedAt) {
    die(`${made.appImage} is OLDER than this run — linuxdeploy failed and left the previous one`);
  }
  const out = join(FEED, version);
  mkdirSync(out, { recursive: true });
  for (const p of [made.appImage, made.sig]) {
    writeFileSync(join(out, p.split("/").pop()), readFileSync(p));
  }
  say(`\n✅ ${version} built and signed; artifacts copied to ${out}\n`);
}

function artifacts() {
  if (!existsSync(BUNDLE)) return {};
  const names = readdirSync(BUNDLE);
  const appImage = names.find((n) => n.endsWith(".AppImage"));
  const sig = names.find((n) => n.endsWith(".AppImage.sig"));
  return {
    appImage: appImage && join(BUNDLE, appImage),
    sig: sig && join(BUNDLE, sig),
  };
}

/* ── manifest ──────────────────────────────────────────────────────────── */

/**
 * The feed, in `publish.mjs`'s own shape.
 *
 * ⚠ `updateProof.test.ts` asserts this matches `publish.mjs`'s keys and its
 * one-manifest-per-target rule, so the local proof cannot pass against a shape
 * the real publisher does not write.
 */
function manifest(version) {
  if (!version) die("manifest needs a version: node tools/update-proof.mjs manifest 0.5.1");
  const dir = join(FEED, version);
  if (!existsSync(dir)) die(`no artifacts for ${version} — run build ${version} first`);
  const names = readdirSync(dir);
  const appImage = names.find((n) => n.endsWith(".AppImage"));
  const sig = names.find((n) => n.endsWith(".AppImage.sig"));
  if (!appImage || !sig) die(`${dir} has no .AppImage/.sig pair`);

  const body = localManifest({
    version,
    signature: readFileSync(join(dir, sig), "utf8"),
    appImage,
    releasedOn: read(VERSION).releasedOn,
  });
  const to = join(FEED, "draft/beta");
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, `${TARGET}.json`), `${JSON.stringify(body, null, 2)}\n`);
  say(`\n✅ feed written: ${join(to, `${TARGET}.json`)} advertising ${version}\n`);
}

/* ── serve ─────────────────────────────────────────────────────────────── */

function serve() {
  const TYPES = { ".json": "application/json", ".AppImage": "application/octet-stream" };
  createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
    const file = feedFileFor(rel);
    if (!file || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404).end("not here");
      say(`404 ${rel}`);
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
    say(`200 ${rel}`);
    // ⚠ 127.0.0.1, not every interface. `listen(PORT)` with no host binds
    // 0.0.0.0, so this served the feed directory to the whole network. The
    // AppImage under test runs on this machine and `LOCAL_ENDPOINT` says
    // `localhost`, so nothing needed the wider bind.
  }).listen(PORT, "127.0.0.1", () => {
    say(`\nserving ${FEED} on http://localhost:${PORT}`);
    say(`  feed: http://localhost:${PORT}/draft/beta/${TARGET}.json`);
    say(`\nNow run the OLD AppImage and use Help ▸ Check for Updates.`);
    say(`⚠ Every request prints here — a silent run means the app never asked.\n`);
  });
}

/* ── restore ───────────────────────────────────────────────────────────── */

function restore() {
  execFileSync("git", ["checkout", "--", "src-tauri/tauri.conf.json", "version.json"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  execFileSync("npm", ["run", "version:sync"], { cwd: ROOT, stdio: "inherit" });

  // ⚠ Verified, not assumed. A restore that quietly did nothing is how an
  // insecure endpoint ships.
  const bad = restoreProblems(read(CONF).plugins?.updater ?? {});
  const dirty = execFileSync("git", ["status", "--porcelain", "src-tauri/tauri.conf.json", "version.json"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  if (dirty) bad.push(`still dirty:\n${dirty}`);
  if (bad.length) die(`RESTORE DID NOT TAKE:\n  ${bad.join("\n  ")}`);

  say("\n✅ restored — https endpoint, no insecure flag, both files clean.");
  say("   ⚠ Run `npm test` too: version-sync --check and updaterConfig.test.ts guard this.");
  say(`   ⚠ And delete the throwaway key: rm -f ${KEY} ${KEY}.pub\n`);
}

/* ── the checks, as pure functions so a test can reach them ────────────── */

/**
 * What is still wrong after a restore, or `[]`.
 *
 * ⚠⚠ **Exported so `updateProof.test.ts` can prove it CATCHES**, which is the
 * one thing that cannot be proven by running the script: demonstrating that it
 * detects `dangerousInsecureTransportProtocol` would mean setting that flag,
 * and an agent session is not allowed to. A fixture is the honest substitute —
 * and it is a better test anyway, because it exercises the branch without
 * needing a build to exist.
 */
export function restoreProblems(up) {
  const bad = [];
  if (up.dangerousInsecureTransportProtocol !== undefined) {
    bad.push("dangerousInsecureTransportProtocol is STILL SET");
  }
  /**
   * ⚠⚠⚠ **EVERY ENDPOINT, NOT `endpoints[0]` — and it was `endpoints[0]`.**
   *
   * Tauri's updater tries them all in order, so a restore that left the local
   * `http://localhost:8788/…` at index 1 behind a correct https one produced
   * NO PROBLEMS from the function whose entire job is proving the restore took.
   * Measured: `["https://dl…", "http://localhost:8788/…"]` returned `[]`.
   *
   * ⚠⚠ This is the SAME defect as `version-sync.mjs`'s endpoint check, found
   * and fixed an hour earlier the same day. Two halves of one idea, written the
   * same way, and fixing the first did not fix the second — the second is the
   * one that guards the restore that creates the risk in the first place.
   */
  const endpoints = up.endpoints ?? [];
  if (!endpoints.length) {
    bad.push("there are no endpoints at all");
  }
  for (const [i, e] of endpoints.entries()) {
    if (!/^https:/.test(e ?? "")) bad.push(`endpoint[${i}] is ${JSON.stringify(e)} — not https`);
  }
  return bad;
}

/**
 * The path a feed request resolves to, or `null` if it escapes the feed.
 *
 * ⚠⚠⚠ **`startsWith(FEED)` IS NOT CONTAINMENT, and that is what this was.**
 * `/tmp/amdr-update-proof-feed-evil/secret` starts with
 * `/tmp/amdr-update-proof-feed`, so a PREFIX-SIBLING directory was reachable.
 * The separator is what makes it a boundary rather than a string prefix.
 *
 * ⚠ Real traversal was already blocked and still is — `join` normalises
 * `../../etc/passwd` to `/etc/passwd`, which fails the test. The sibling shape
 * is the one that got through, and it is the classic one.
 *
 * ⚠⚠ It mattered more than a dev-server bug usually would, because `serve()`
 * called `listen(PORT)` with no host and therefore bound EVERY interface. It
 * binds `127.0.0.1` now: the AppImage under test runs on this machine and
 * `LOCAL_ENDPOINT` says `localhost`, so nothing ever needed the wider bind.
 *
 * ⚠ Exported for the same reason as the two below — this file's own rule is
 * that its checks are pure functions a test can reach, because the steps
 * themselves need a build, a container and a flag an agent may not set.
 */
export function feedFileFor(rel, root = FEED) {
  const file = join(root, rel);
  return file.startsWith(root + sep) ? file : null;
}

/**
 * The feed body, in `publish.mjs`'s shape. Exported for the same reason:
 * the local proof must not pass against a manifest the real publisher would
 * never write.
 */
export function localManifest({ version, signature, appImage, releasedOn, port = PORT }) {
  return {
    version,
    notes: "Local update proof — not a release.",
    pub_date: new Date(`${releasedOn}T00:00:00Z`).toISOString(),
    platforms: {
      [TARGET]: {
        signature: signature.trim(),
        url: `http://localhost:${port}/artifacts/${version}/${encodeURIComponent(appImage)}`,
      },
    },
  };
}

/* ── dispatch ──────────────────────────────────────────────────────────── */

// ⚠ Guarded, so importing this for a test does not run a step.
const [step, arg] = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const steps = { preflight, keygen, build, manifest, serve, restore };
  if (!steps[step]) {
    say(`usage: node tools/update-proof.mjs <${Object.keys(steps).join("|")}> [version]`);
    say(`\nRead the header of this file first — step 2 of docs/internal/RELEASE.md's procedure is`);
    say(`yours to do and this script refuses to proceed without it.`);
    process.exit(step ? 1 : 0);
  }
  steps[step](arg);
}
