import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// The REAL recorder, not a copy: tools/ is outside tsconfig, so the untyped import needs no annotation.
import { autoRecordRuntime, recordUnrecordedRuntime, insertRuntimeEntry, apkVersionsInLog, linkLineInLog } from "./runtimeAutoRecord.mjs";
import { packagingComponents } from "./bundledLicences.mjs";

/**
 * ⛔⛔ A NEW APPIMAGE RUNTIME IS RECORDED AUTOMATICALLY ONLY WHEN NOTHING ABOUT ITS LICENCES CHANGED (ruled
 * 2026-10-20). `tools/runtimeAutoRecord.mjs` reads the facts the 2026-10-19 hand session read; these
 * drive it OFFLINE through an injected fetcher serving what the real upstream served for fedfad5
 * (`fixtures/type2-runtime/fedfad5/`, captured 2026-10-20) and, for the licence texts, the repository's
 * own copies — which that session found byte-identical to upstream.
 *
 * ⚠ STATED LIMIT: the real network (the token, the log redirect, raw.githubusercontent.com) cannot run
 * in `npm test`. It was proved by a `--dry-run` of the licence step on a real AppImage in `amdr-build`
 * on 2026-10-20 — see the branch's report — and has to be re-proved by running it, not by this file.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIX = join(REPO, "fixtures/type2-runtime/fedfad5");
const SHA = "fedfad51acc2860b2916a1eef32ba4a500ff31ef";
const A = "https://api.github.com/repos/AppImage/type2-runtime";
const RAW = "https://raw.githubusercontent.com";
const LOG_URL = `${A}/actions/jobs/118293253809/logs`;
const DIGEST = "617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46";
const TODAY = "2026-10-20";

const CONFIG_TEXT = readFileSync(join(REPO, "tools/appimage-licences.config.json"), "utf8");
const CONFIG = JSON.parse(CONFIG_TEXT);
const HAND = CONFIG.packaging.runtime.fedfad5;
/** The config as it stood before fedfad5 was recorded: 8f39b89 is the latest entry. */
const before = () => {
  const c = structuredClone(CONFIG);
  delete c.packaging.runtime.fedfad5;
  return c;
};

/**
 * Where each licence text is upstream, written out HERE rather than read from the recipes — a recipe
 * with a wrong URL must fail this file, not agree with it.
 */
const UPSTREAM_TEXTS: Record<string, string> = {
  [`${RAW}/AppImage/type2-runtime/${SHA}/LICENSE`]: "tools/appimage-texts/AppImage/type2-runtime@fedfad5/LICENSE",
  [`${RAW}/libfuse/libfuse/fuse-3.15.0/LICENSE`]: "tools/appimage-texts/libfuse/libfuse@fuse-3.15.0/LICENSE",
  [`${RAW}/libfuse/libfuse/fuse-3.15.0/LGPL2.txt`]: "tools/appimage-texts/libfuse/libfuse@fuse-3.15.0/LGPL2.txt",
  [`${RAW}/vasi/squashfuse/0.5.2/LICENSE`]: "tools/appimage-texts/vasi/squashfuse@0.5.2/LICENSE",
  [`${RAW}/facebook/zstd/v1.5.6/LICENSE`]: "tools/appimage-texts/facebook/zstd@v1.5.6/LICENSE",
  [`${RAW}/madler/zlib/v1.3.2/LICENSE`]: "tools/appimage-texts/madler/zlib@v1.3.2/LICENSE",
  ["https://git.musl-libc.org/cgit/musl/plain/COPYRIGHT?h=v1.2.5"]: "tools/appimage-texts/musl@v1.2.5/COPYRIGHT",
  [`${RAW}/microsoft/mimalloc/v2.1.7/LICENSE`]: "tools/appimage-texts/microsoft/mimalloc@v2.1.7/LICENSE",
};

type Reply = { status: number; body: Buffer };
type Over = { get?: Record<string, Reply>; log?: string; script?: string; token?: string | null; repoMissing?: string[] };
const ok = (s: string | Buffer): Reply => ({ status: 200, body: Buffer.isBuffer(s) ? s : Buffer.from(s) });
const LOG = readFileSync(join(FIX, "job-log.txt"), "utf8");
const SCRIPT = readFileSync(join(FIX, "install-dependencies.sh"), "utf8");
const API_JSON = JSON.parse(readFileSync(join(FIX, "api.json"), "utf8"));

/** The upstream as it was for fedfad5, with `over` changing what one URL answers. */
function upstream(over: Over = {}) {
  const requested: string[] = [];
  const token = over.token === undefined ? "a-test-token" : over.token;
  const io = {
    token,
    async get(url: string, opts: { auth?: boolean } = {}): Promise<Reply> {
      requested.push(url);
      if (over.get?.[url]) return over.get[url];
      if (url === LOG_URL) return token ? ok(over.log ?? LOG) : { status: 403, body: Buffer.from('{"message":"Must have admin rights to Repository."}') };
      if (url === `${RAW}/AppImage/type2-runtime/${SHA}/scripts/common/install-dependencies.sh`) return ok(over.script ?? SCRIPT);
      if (API_JSON[url]) return ok(JSON.stringify(API_JSON[url]));
      if (UPSTREAM_TEXTS[url]) return ok(readFileSync(join(REPO, UPSTREAM_TEXTS[url])));
      void opts;
      return { status: 404, body: Buffer.from("not found") };
    },
    readRepo(path: string) {
      if (over.repoMissing?.includes(path)) return null;
      const p = join(REPO, path);
      return existsSync(p) ? readFileSync(p) : null;
    },
  };
  return { io, requested };
}
const FOUND = { arch: "x86_64", runtime: { commit: "fedfad5", digest: DIGEST } };
const record = (over: Over = {}, found: object = FOUND, packaging = before().packaging) => autoRecordRuntime(found, packaging, TODAY, upstream(over).io);
const reasons = async (over: Over = {}, found: object = FOUND) => {
  const r = await record(over, found);
  assert.equal(r.ok, false, "it RECORDED where it must refuse");
  return r.reasons.join("\n");
};

test("⛔⛔ fedfad5, from what upstream served: recorded automatically, and equal to the entry made by hand on 2026-10-19", async () => {
  const r = await record();
  assert.equal(r.ok, true, r.reasons?.join("\n"));
  assert.equal(r.key, "fedfad5");
  // What the hand entry says in PROSE (`from`, and its zlib aports link to a commit) is not a fact the
  // recorder can reproduce; everything else must be identical.
  const facts = (e: typeof HAND) => ({
    ...e,
    // This fixture exercises the x86_64 auto-record path only; HAND also carries the aarch64 digest.
    digest: { x86_64: e.digest.x86_64 },
    read: undefined,
    recordedBy: undefined,
    components: e.components.map((c: { name: string; sourceCode: string[] }) => ({ ...c, from: undefined, sourceCode: c.name === "zlib" ? c.sourceCode.slice(0, 1) : c.sourceCode })),
  });
  assert.deepEqual(facts(r.entry), facts(HAND));
  assert.equal(r.entry.recordedBy, "auto, 2026-10-20");
  assert.equal(r.entry.read, TODAY);
  // ⚠ The one sourceCode line that differs, pinned: the hand entry links aports at a commit, the
  // recorder at the stable branch (as 8f39b89 did) — and both name the package version the LOG showed.
  const zlib = (e: typeof HAND) => e.components.find((c: { name: string }) => c.name === "zlib").sourceCode[1];
  assert.equal(zlib(r.entry), "Alpine 3.21 zlib 1.3.2-r1: https://gitlab.alpinelinux.org/alpine/aports/-/tree/3.21-stable/main/zlib");
  assert.match(zlib(HAND), /^Alpine 3\.21 zlib 1\.3\.2-r1, /);
  // Every text is one the repository already holds, byte for byte, and the entry credits cleanly.
  assert.deepEqual(r.texts.map((t: { path: string; isNew: boolean }) => [t.path, t.isNew]), HAND.components.flatMap((c: { texts: string[] }) => c.texts).map((t: string) => [t, false]));
  const io = { exists: (t: string) => existsSync(join(REPO, t)), text: (t: string) => join(REPO, t), taken: new Set<string>() };
  const got = packagingComponents({ arch: "x86_64", runtime: { ...FOUND.runtime, offset: 944632 }, appRun: null }, { runtime: { fedfad5: r.entry }, appRun: {} }, io);
  assert.deepEqual(got.problems, []);
  assert.equal(got.components.length, 7);
});

test("⛔⛔ a licence text that differs from the recorded copy REFUSES — even by one byte", async () => {
  const zlib = readFileSync(join(REPO, "tools/appimage-texts/madler/zlib@v1.3.2/LICENSE"));
  const text = await reasons({ get: { [`${RAW}/madler/zlib/v1.3.2/LICENSE`]: ok(Buffer.concat([zlib, Buffer.from("\n")])) } });
  assert.match(text, /zlib's licence text CHANGED: https:\/\/raw\.githubusercontent\.com\/madler\/zlib\/v1\.3\.2\/LICENSE differs from tools\/appimage-texts\/madler\/zlib@v1\.3\.2\/LICENSE/);
});

test("⛔⛔ an ADDED component refuses: a new -l flag on the link line, or a new download in the build script", async () => {
  assert.match(await reasons({ log: LOG.replace(" -lmimalloc -o runtime", " -lmimalloc -llz4 -o runtime") }), /links -llz4, which no recorded component accounts for — a component was ADDED/);
  const script = SCRIPT.replace('wget "https://github.com/vasi/squashfuse', 'wget https://github.com/lz4/lz4/archive/v1.10.0.tar.gz\nwget "https://github.com/vasi/squashfuse');
  assert.match(await reasons({ script }), /downloads https:\/\/github\.com\/lz4\/lz4\/archive\/v1\.10\.0\.tar\.gz, which no recorded component accounts for — a component was ADDED/);
  // …and a REMOVED one: mimalloc no longer linked.
  assert.match(await reasons({ log: LOG.replace(" -lmimalloc -o runtime", " -o runtime") }), /8f39b89 recorded mimalloc, which this runtime no longer links — a component was REMOVED/);
});

test("⛔⛔ no log, no record: an expired log, and a request without a token, both refuse and say why", async () => {
  assert.match(await reasons({ get: { [LOG_URL]: { status: 410, body: Buffer.from("Gone") } } }), /the build log of job 'build \(x86_64, ubuntu-24\.04\)' \(118293253809\) could not be read from .*: HTTP 410/);
  assert.match(await reasons({ token: null }), /HTTP 403 — GitHub serves Actions job logs only to an authenticated request, and no token was found/);
  assert.match(await reasons({ get: { [LOG_URL]: { status: 403, body: Buffer.from("") } } }), /HTTP 403 — the token given cannot read it/);
  // ⚠ The network down entirely: the very first request fails, and that is a refusal too.
  const down = upstream().io;
  down.get = async () => {
    throw new Error("getaddrinfo ENOTFOUND api.github.com");
  };
  const r = await autoRecordRuntime(FOUND, before().packaging, TODAY, down);
  assert.equal(r.ok, false);
  assert.match(r.reasons.join("\n"), /no response \(getaddrinfo ENOTFOUND api\.github\.com\)/);
});

test("⛔⛔ a digest that is not the release asset's refuses — and so does a continuous release that has moved on", async () => {
  assert.match(await reasons({}, { ...FOUND, runtime: { commit: "fedfad5", digest: "0".repeat(64) } }), /digest 0{64} does not match the continuous release's runtime-x86_64 for fedfad5 \(617aa773/);
  const moved = { ...API_JSON[`${A}/releases/tags/continuous`], target_commitish: "1234567890123456789012345678901234567890" };
  assert.match(await reasons({ get: { [`${A}/releases/tags/continuous`]: ok(JSON.stringify(moved)) } }), /continuous release is now 1234567890123456789012345678901234567890, not fedfad51/);
});

test("⛔ a version that cannot be read is NOT carried over from the previous entry: it refuses", async () => {
  const noZlib = LOG.split("\n").filter((l) => !/Installing zlib-static/.test(l)).join("\n");
  assert.match(await reasons({ log: noZlib }), /the build log shows no zlib-static installed — zlib's version is not established/);
  const twoZstd = LOG.replace("Installing zstd-static (1.5.6-r2)", "Installing zstd-static (1.5.6-r2)\n#7 (139/138) Installing zstd-static (1.5.7-r0)");
  assert.match(await reasons({ log: twoZstd }), /zstd-static at 1\.5\.6-r2 and 1\.5\.7-r0/);
  const noCheck = LOG.replace("fuse-3.15.0.tar.xz: OK", "fuse-3.15.0.tar.xz: FAILED");
  assert.match(await reasons({ log: noCheck }), /does not show fuse-3\.15\.0\.tar\.xz's sha256 check passing/);
});

test("the log readers: an upgrade's NEW version, and the link line's flags and commit", () => {
  assert.deepEqual(apkVersionsInLog(LOG, "zlib"), ["1.3.2-r1"]);
  assert.deepEqual(apkVersionsInLog(LOG, "zlib-static"), ["1.3.2-r1"]);
  assert.deepEqual(apkVersionsInLog(LOG, "mimalloc2-dev"), ["2.1.7-r0"]);
  assert.deepEqual(linkLineInLog(LOG), { found: 1, commit: "fedfad5", flags: ["squashfuse", "squashfuse_ll", "zstd", "z", "fuse3", "mimalloc"] });
});

test("⛔ the entry goes into the hand-formatted config as an INSERTION: every other byte unchanged, and it parses back", () => {
  const entry = { commit: "a".repeat(40), recordedBy: "auto, 2026-10-20", digest: { x86_64: "b".repeat(64) }, components: [{ name: "x", texts: ["t/1", "t/2"], sourceCode: ["s"] }] };
  const out = insertRuntimeEntry(CONFIG_TEXT, "aaaaaaa", entry);
  assert.deepEqual(JSON.parse(out).packaging.runtime.aaaaaaa, entry);
  assert.deepEqual(Object.keys(JSON.parse(out).packaging.runtime), [...Object.keys(CONFIG.packaging.runtime), "aaaaaaa"]);
  // Only lines ADDED: old lines 0..i unchanged but for one comma, the rest of the old file intact after the block.
  const oldLines = CONFIG_TEXT.split("\n");
  const newLines = out.split("\n");
  let i = 0;
  while (oldLines[i] === newLines[i]) i++;
  assert.equal(newLines[i], oldLines[i] + ",", "the previous entry's closing brace gains a comma and nothing else");
  const rest = oldLines.slice(i + 1);
  assert.deepEqual(newLines.slice(newLines.length - rest.length), rest, "the old file after the insertion point is intact");
  assert.throws(() => insertRuntimeEntry(CONFIG_TEXT, "fedfad5", entry), /already recorded/);
});

test("⛔ written where it belongs: the new texts and the config — and NOTHING in a dry run", async () => {
  // As on 10-19 before the hand record: the commit-keyed runtime LICENSE is not yet in the repository.
  const missing = "tools/appimage-texts/AppImage/type2-runtime@fedfad5/LICENSE";
  const configText = JSON.stringify(before(), null, 2) + "\n";
  const run = async (dry: boolean) => {
    const writes: [string, number][] = [];
    const { io } = upstream({ repoMissing: [missing] });
    const r = await recordUnrecordedRuntime({
      found: FOUND,
      packaging: before().packaging,
      today: TODAY,
      dry,
      io: { ...io, readConfigText: () => configText, writeConfigText: (t: string) => writes.push(["config", t.length]), writeRepo: (p: string, b: Buffer) => writes.push([p, b.length]) },
    });
    return { r, writes };
  };
  const wet = await run(false);
  assert.equal(wet.r.ok, true, wet.r.reasons?.join("\n"));
  assert.deepEqual(wet.writes.map(([p]) => p), [missing, "config"], "the new text first, then the config — and no text the repository already has");
  assert.deepEqual(JSON.parse(wet.r.configText).packaging.runtime.fedfad5, wet.r.entry);
  const dry = await run(true);
  assert.equal(dry.r.ok, true);
  assert.deepEqual(dry.writes, [], "a dry run wrote");
  assert.deepEqual(dry.r.texts.filter((t: { isNew: boolean }) => t.isNew).map((t: { path: string }) => t.path), [missing]);
});
