#!/usr/bin/env node
/**
 * Put the licences of the system libraries an AppImage bundles INTO the AppImage, with an index and a
 * statement of where their source is published, with a written offer as the fallback. The rules live
 * in `bundledLicences.mjs` (tested); this is the plumbing.
 *
 *   node tools/appimage-licences.mjs --runtime-commit <c> <AppDir>  add them to an AppDir in place
 *   node tools/appimage-licences.mjs --appimage <X.AppImage>         extract, add, REPACK, RE-SIGN
 *   … --dry-run                                                      collect and report; write nothing
 *   … --config <file>                       read (and auto-record into) this config, not the repository's
 *
 * ⚠⚠ **AND WHAT THE PACKAGING TOOLS PUT IN: the runtime (the file's first bytes) and AppRun.wrapped.**
 * No package manager attributes either (see `packagingComponents`). The runtime is read from the
 * AppImage itself — the commit it reports and its digest — so an AppDir, which has no runtime yet,
 * needs `--runtime-commit` naming the one its packer will embed. ⚠ The REPACK PINS that runtime
 * (`LDAI_RUNTIME_FILE`, the original's own bytes): appimagetool would otherwise download whatever
 * `continuous` is today, and the shipped file would carry a runtime nobody credited.
 *
 * ⚠⚠ **WHY A REPACK.** Tauri's bundler builds the AppDir and hands it to linuxdeploy, whose
 * `--output appimage` packs it in the SAME call — there is no hook between "libraries copied" and
 * "squashfs written", and which libraries get copied is only known once linuxdeploy has run. So
 * `tools/tauri-build.mjs` (`npm run tauri:build`) runs this after `tauri build` writes an AppImage:
 * it extracts the finished AppImage (the shipped bytes, not the AppDir left beside it), adds the
 * licences, and repacks with the SAME tool Tauri used — `linuxdeploy-plugin-appimage` from Tauri's
 * own tool cache — then re-signs, because the updater's `.sig` covers the AppImage's bytes and a
 * repacked file no longer matches the old one.
 *
 * ⚠ It must run INSIDE the environment that built the AppImage: the libraries were copied from that
 * system, and only that system's package manager can name their owners. The `amdr-build` container
 * answers with rpm (Fedora), `.github/workflows/linux.yml` with dpkg (Ubuntu); the two produce
 * different lists, and each is right for its own AppImage.
 *
 * ⛔⛔ **A RUNTIME NOBODY RECORDED IS RECORDED AUTOMATICALLY — OR THE BUILD FAILS** (ruled 2026-10-20).
 * `continuous` moves; when the AppImage's runtime is not in the config, `runtimeAutoRecord.mjs` reads its
 * upstream build (GitHub API, the job's log — which needs a token — and the build script at the commit)
 * and records it ONLY when its components are the latest entry's and every licence text is byte-identical
 * to the recorded copy. The entry (marked `recordedBy: "auto, <date>"`) is used for THIS AppImage at once
 * and written into the config, with any new commit- or version-keyed text under tools/appimage-texts/, for
 * someone to COMMIT; `--dry-run` writes neither. Anything it cannot establish FAILS, as before, saying why.
 *
 * ⚠ Without `TAURI_SIGNING_PRIVATE_KEY` the stale `.sig` is DELETED, never left beside a file it does
 * not match; linux.yml reports an AppImage with no `.sig` as unsigned.
 *
 * Exit: 0 done | 1 a bundled file's package or licence could not be established, or a step failed.
 */
import { existsSync, readFileSync, readdirSync, lstatSync, mkdirSync, copyFileSync, writeFileSync, realpathSync, rmSync, renameSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve, dirname, basename, relative } from "node:path";
import { homedir, arch as osArch } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { LICENCE_DIR, isBundledObject, resolveSystemPath, collect, writeInto, rpmAdapter, dpkgAdapter, distroPretty, packageDir, packagingComponents, parseRuntimeVersion, runtimeDigest, recordedRuntimeKey } from "./bundledLicences.mjs";
import { recordUnrecordedRuntime, githubToken, networkGet, BY_HAND } from "./runtimeAutoRecord.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const appImageAt = args.indexOf("--appimage");
const commitAt = args.indexOf("--runtime-commit");
const RUNTIME_COMMIT = commitAt >= 0 ? args[commitAt + 1] : null;
const configAt = args.indexOf("--config");
const CONFIG = configAt >= 0 && args[configAt + 1] ? resolve(args[configAt + 1]) : join(REPO, "tools/appimage-licences.config.json");
const valueAt = new Set([commitAt, configAt].filter((i) => i >= 0).map((i) => i + 1));
const target = appImageAt >= 0 ? args[appImageAt + 1] : args.find((a, i) => !a.startsWith("--") && !valueAt.has(i));
if (!target || (configAt >= 0 && !args[configAt + 1])) {
  console.error("usage: node tools/appimage-licences.mjs --runtime-commit <c> <AppDir> | --appimage <file.AppImage> [--dry-run] [--config <file>]");
  process.exit(1);
}
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const ARCH = { x64: "x86_64", arm64: "aarch64" }[osArch()] ?? osArch();

const run = (cmd, a) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
const fail = (msg) => {
  console.error(`appimage-licences: ${msg}`);
  process.exit(1);
};

/* -- what this build is, and who offers the source -------------------------- */
function meta() {
  const conf = JSON.parse(readFileSync(join(REPO, "src-tauri/tauri.conf.json"), "utf8"));
  // ⚠ The contact is the licensing module's, read from it — never written here.
  const contact = /SUPPORT_EMAIL = "([^"]+)"/.exec(readFileSync(join(REPO, "src/licensing/core/host.ts"), "utf8"))?.[1];
  /*
   * ⚠ The copyright holder, from the Apache-2.0 `NOTICE` file's "Copyright <year> <holder>" line.
   * ⚠ NOT from `eula.ts`, where the sibling reads it: the vendored agreement's wording changes when
   * the open-source licence replaces the beta agreement, and a regex over it breaks on that day.
   * `NOTICE` is Draft's own and is what the Apache licence itself points a redistributor at.
   */
  const holder = /^Copyright (?:© ?)?\d{4}(?:[-–]\d{4})? (\S.*?)\s*$/m.exec(readFileSync(join(REPO, "NOTICE"), "utf8"))?.[1];
  if (!contact || !holder) fail("could not read the contact address (src/licensing/core/host.ts SUPPORT_EMAIL) or the copyright holder (NOTICE's Copyright line) — the source offer needs both");
  const osr = Object.fromEntries(
    readFileSync("/etc/os-release", "utf8")
      .split("\n")
      .map((l) => /^([A-Z_]+)=(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^"|"$/g, "")]),
  );
  return { product: conf.productName, version: conf.version, holder, contact, distro: { id: osr.ID, like: osr.ID_LIKE ?? "", pretty: distroPretty(osr) } };
}

/* -- the library-name index the loader would use ---------------------------- */
const LIB_DIRS = ["/usr/lib64", "/lib64", "/usr/lib/x86_64-linux-gnu", "/lib/x86_64-linux-gnu", "/usr/lib/aarch64-linux-gnu", "/usr/lib"];
function byNameIndex() {
  const index = new Map();
  const add = (base, path) => {
    if (!index.has(base)) index.set(base, path);
  };
  try {
    for (const line of run("ldconfig", ["-p"]).split("\n")) {
      const m = /^\s*(\S+) \(([^)]*)\) => (\S+)$/.exec(line);
      if (m && (/x86-64|AArch64/.test(m[2]) || !/,/.test(m[2]))) add(m[1], m[3]);
    }
  } catch {
    /* no ldconfig cache: the directory walk below still answers */
  }
  // ⚠ Modules (gtk print backends, gio, pulseaudio's private libpulsecommon) are not in the cache.
  const walk = (dir, depth) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory() && depth > 0) walk(p, depth - 1);
      else if (!e.isDirectory()) add(e.name, p);
    }
  };
  for (const d of LIB_DIRS) walk(d, 4);
  return index;
}

/* -- the AppDir ------------------------------------------------------------- */
function bundledFiles(appDir) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) {
        const rel = relative(appDir, p);
        if (isBundledObject(rel)) out.push(rel);
      }
    }
  };
  walk(appDir);
  return out;
}

/**
 * The AppImageKit AppRun in the AppDir: `AppRun.wrapped` when linuxdeploy wrapped it (a plugin added
 * hooks), else `AppRun` itself when that is an ELF rather than linuxdeploy's script or a symlink.
 */
function appRunOf(appDir) {
  for (const rel of ["AppRun.wrapped", "AppRun"]) {
    const p = join(appDir, rel);
    if (!existsSync(p) || !lstatSync(p).isFile()) continue;
    const bytes = readFileSync(p);
    if (bytes.subarray(0, 4).toString("latin1") === "\x7fELF") return { rel, sha256: sha256(bytes) };
  }
  return null;
}

/**
 * @param runtime `{ commit, digest, offset }` read from the AppImage, or `{ commit }` from `--runtime-commit`
 * @param config the parsed config — with an auto-recorded runtime already in it (`recordIfNew`)
 * @param pending repository path → file holding it, for texts a DRY auto-record did not write into the repository
 */
function addLicences(appDir, runtime, config, pending = new Map()) {
  const m = meta();
  const debianish = m.distro.id === "debian" || m.distro.id === "ubuntu" || /debian/.test(m.distro.like);
  const adapter = debianish ? dpkgAdapter(run, existsSync) : rpmAdapter(run);
  const names = byNameIndex();
  const files = bundledFiles(appDir);
  const result = collect(
    files,
    {
      resolve: (rel) => resolveSystemPath(rel, { exists: existsSync, byName: (b) => names.get(b) ?? null, realpath: realpathSync }),
      owner: (p) => adapter.owner(p),
      licences: (pkg) => adapter.licences(pkg),
    },
    { docFallback: config.docFallback?.[m.distro.id] ?? {} },
  );
  // ⚠ The runtime and AppRun, which no package manager attributes. Their problems FAIL like any other.
  const packaging = packagingComponents({ arch: ARCH, runtime, appRun: appRunOf(appDir) }, config.packaging, {
    exists: (t) => pending.has(t) || existsSync(join(REPO, t)),
    text: (t) => pending.get(t) ?? join(REPO, t),
    taken: new Set([...result.packages.keys()].map(packageDir)),
  });
  result.packaging = packaging;
  result.problems.push(...packaging.problems);
  const fileCount = [...result.packages.values()].reduce((n, p) => n + p.files.length, 0);
  console.log(
    `appimage-licences: ${files.length} bundled files → ${result.rows.length} attributed to ${result.packages.size} ${m.distro.pretty} packages, ` +
      `${fileCount} licence files; runtime ${runtime?.commit ?? "UNKNOWN"} and AppRun → ${packaging.components.length} packaging components` +
      (result.problems.length ? `, ${result.problems.length} PROBLEM(S)` : ""),
  );
  if (result.problems.length) {
    for (const p of result.problems) console.error(`  * ${p}`);
    fail("the AppImage would carry libraries whose licence cannot be shown — not packaging it");
  }
  if (DRY) return result;
  if (existsSync(join(appDir, LICENCE_DIR))) rmSync(join(appDir, LICENCE_DIR), { recursive: true });
  const { copied } = writeInto(appDir, result, m, {
    mkdir: (p) => mkdirSync(p, { recursive: true }),
    copy: (a, b) => copyFileSync(a, b),
    write: (p, t) => writeFileSync(p, t),
    read: (p) => readFileSync(p, "utf8"),
  });
  console.log(`appimage-licences: wrote ${copied} licence files, INDEX.tsv, SOURCE-OFFER.txt and notices.json to ${LICENCE_DIR}/`);
  return result;
}

/* -- the AppImage: extract, add, repack, re-sign ---------------------------- */

/** What runtime an AppImage starts with: the commit it reports, where it ends, and its released digest. */
function runtimeOf(file) {
  const v = spawnSync(file, ["--appimage-version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const commit = parseRuntimeVersion(`${v.stdout ?? ""}${v.stderr ?? ""}`);
  const o = spawnSync(file, ["--appimage-offset"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const offset = Number((o.stdout ?? "").trim());
  if (!commit || !Number.isInteger(offset) || offset <= 0) return { commit: null, digest: null, offset: null, zeroed: null };
  const prefix = Buffer.alloc(offset);
  const fd = openSync(file, "r");
  try {
    readSync(fd, prefix, 0, offset, 0);
  } finally {
    closeSync(fd);
  }
  const d = runtimeDigest(prefix, sha256);
  return { commit, digest: d?.digest ?? null, offset, zeroed: d?.zeroed ?? null };
}

const loadConfig = () => JSON.parse(readFileSync(CONFIG, "utf8"));
const inCI = process.env.GITHUB_ACTIONS === "true";
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * A runtime the config does not record: record it automatically (`runtimeAutoRecord.mjs`), or FAIL with
 * the reasons. On success the entry is put into `config` for this AppImage and, unless --dry-run, written
 * into the config file with any new licence text; a dry run parks new texts under `work` instead.
 * @returns the `pending` map for `addLicences`
 */
async function recordIfNew(runtime, config, work) {
  const pending = new Map();
  if (!runtime?.commit || !runtime.digest || recordedRuntimeKey(config.packaging?.runtime, runtime.commit)) return pending;
  const where = relative(REPO, CONFIG).startsWith("..") ? CONFIG : relative(REPO, CONFIG);
  console.log(`appimage-licences: the runtime is type2-runtime ${runtime.commit}, which ${where} does not record — reading its upstream build to record it automatically`);
  const token = githubToken(process.env, () => {
    const g = spawnSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return g.status === 0 ? (g.stdout ?? "").trim() : "";
  });
  const r = await recordUnrecordedRuntime({
    found: { arch: ARCH, runtime },
    packaging: config.packaging,
    today: today(),
    dry: DRY,
    io: {
      token,
      get: networkGet(token),
      readRepo: (p) => (existsSync(join(REPO, p)) ? readFileSync(join(REPO, p)) : null),
      readConfigText: () => readFileSync(CONFIG, "utf8"),
      writeConfigText: (t) => writeFileSync(CONFIG, t),
      writeRepo: (p, b) => {
        mkdirSync(dirname(join(REPO, p)), { recursive: true });
        writeFileSync(join(REPO, p), b);
      },
    },
  });
  if (!r.ok) {
    if (inCI) console.log(`::error title=AppImage runtime not recorded::type2-runtime ${runtime.commit} could not be recorded automatically; the reasons are in the log`);
    for (const why of r.reasons) console.error(`  * ${why}`);
    fail(`type2-runtime ${runtime.commit} is not recorded in ${where}, and it could NOT be recorded automatically (above). ${BY_HAND}`);
  }
  config.packaging.runtime[r.key] = r.entry;
  const newTexts = r.texts.filter((x) => x.isNew);
  if (DRY) {
    for (const t of newTexts) {
      const f = join(work, "pending-texts", t.path);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, t.bytes);
      pending.set(t.path, f);
    }
  }
  const named = newTexts.map((x) => x.path).join(", ");
  const bar = "=".repeat(100);
  console.log(
    [
      bar,
      `appimage-licences: AUTO-RECORDED type2-runtime ${r.key} (${r.entry.built}).`,
      `  Every fact was read from its upstream build; its components are the latest entry's, and every licence text is byte-identical to the recorded copy.`,
      DRY
        ? `  --dry-run: NOTHING written. Without it the entry would go into ${where}${named ? `, and ${named} into the repository` : ""}.`
        : `  WRITTEN to ${where}${named ? ` and ${named}` : ""}. COMMIT ${named ? "THEM" : "IT"}; this AppImage already carries the record.`,
      JSON.stringify({ [r.key]: r.entry }, null, 2),
      bar,
    ].join("\n"),
  );
  if (inCI) {
    console.log(`::warning title=AppImage runtime recorded automatically::type2-runtime ${r.key} was recorded automatically (licence texts unchanged). The changed record is uploaded as the 'appimage-runtime-record' artifact; commit it.`);
  }
  return pending;
}

async function repack(appImage) {
  const file = resolve(appImage);
  if (!existsSync(file)) fail(`${file} does not exist`);
  const work = join(dirname(file), ".licences-work");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  const ex = spawnSync(file, ["--appimage-extract"], { cwd: work, stdio: ["ignore", "ignore", "inherit"] });
  if (ex.status !== 0) fail(`could not extract ${basename(file)} (exit ${ex.status})`);
  const appDir = join(work, "squashfs-root");
  const runtime = runtimeOf(file);
  if (!runtime.digest) fail(`could not read ${basename(file)}'s runtime (its version, offset or ELF sections) — it cannot be credited, so it is not packaged`);
  // ⚠ The runtime as released (the sections appimagetool writes zeroed), kept to PIN the repack to it.
  const runtimeFile = join(work, "runtime");
  writeFileSync(runtimeFile, runtime.zeroed, { mode: 0o755 });
  const config = loadConfig();
  const pending = await recordIfNew(runtime, config, work);
  addLicences(appDir, runtime, config, pending);
  if (DRY) {
    rmSync(work, { recursive: true, force: true });
    return;
  }

  const cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  const plugin = process.env.LINUXDEPLOY_PLUGIN_APPIMAGE || join(cache, "tauri", "linuxdeploy-plugin-appimage.AppImage");
  if (!existsSync(plugin)) fail(`${plugin} is not there — it is the packer Tauri's own build downloaded; run \`npm run tauri:build\` first`);
  // `--appimage-extract` leaves `squashfs-root/` and its directories at mode 0700 (and `AppRun.wrapped` 0770);
  // appimagetool >= build 370 refuses to pack an AppDir that is not world-readable/traversable.
  const ch = spawnSync("chmod", ["-R", "a+rX", appDir], { stdio: ["ignore", "ignore", "inherit"] });
  if (ch.status !== 0) fail(`could not normalize permissions on ${appDir} (chmod exit ${ch.status})`);
  if (existsSync(join(appDir, "AppRun"))) {
    const chRun = spawnSync("chmod", ["a+rx", join(appDir, "AppRun")], { stdio: ["ignore", "ignore", "inherit"] });
    if (chRun.status !== 0) fail(`could not make AppRun world-executable (chmod exit ${chRun.status})`);
  }
  const out = join(work, "repacked.AppImage");
  const pk = spawnSync(plugin, ["--appimage-extract-and-run", "--appdir", appDir], {
    cwd: work,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, OUTPUT: out, ARCH, APPIMAGE_EXTRACT_AND_RUN: "1", LDAI_RUNTIME_FILE: runtimeFile },
  });
  if (pk.status !== 0 || !existsSync(out)) fail(`repacking failed (linuxdeploy-plugin-appimage exit ${pk.status})`);

  // ⚠ Prove the shipped file carries the runtime that was credited: the same commit, the same bytes.
  const after = runtimeOf(out);
  if (after.commit !== runtime.commit || after.digest !== runtime.digest) {
    fail(`the repacked AppImage's runtime (${after.commit}, ${after.digest}) is not the one credited (${runtime.commit}, ${runtime.digest}) — not replacing the original`);
  }

  // ⚠ Prove the shipped file carries them: pull INDEX.tsv back OUT of the repacked AppImage.
  const check = join(work, "check");
  mkdirSync(check);
  spawnSync(out, ["--appimage-extract", `${LICENCE_DIR}/INDEX.tsv`], { cwd: check, stdio: "ignore" });
  const back = join(check, "squashfs-root", LICENCE_DIR, "INDEX.tsv");
  if (!existsSync(back) || readFileSync(back, "utf8") !== readFileSync(join(appDir, LICENCE_DIR, "INDEX.tsv"), "utf8")) {
    fail("the repacked AppImage does not contain the index that was written — not replacing the original");
  }
  const before = statSync(file).size;
  renameSync(out, file);
  console.log(`appimage-licences: repacked ${basename(file)} (${before} → ${statSync(file).size} bytes)`);

  const sig = `${file}.sig`;
  rmSync(sig, { force: true });
  if (process.env.TAURI_SIGNING_PRIVATE_KEY || process.env.TAURI_SIGNING_PRIVATE_KEY_PATH) {
    const cli = join(REPO, "node_modules/@tauri-apps/cli/tauri.js");
    const s = spawnSync(process.execPath, [cli, "signer", "sign", file], { stdio: ["ignore", "ignore", "inherit"] });
    if (s.status !== 0 || !existsSync(sig)) fail("re-signing the repacked AppImage failed — the updater could not install it");
    console.log(`appimage-licences: re-signed → ${basename(sig)}`);
  } else {
    console.error(`appimage-licences: ⚠ no TAURI_SIGNING_PRIVATE_KEY — the old .sig no longer matches and was REMOVED; this AppImage is unsigned`);
  }
  rmSync(work, { recursive: true, force: true });
}

// ⚠ An AppDir has no runtime bytes, so no digest to check: an unrecorded runtime FAILS there, as before.
if (appImageAt >= 0) await repack(target);
else addLicences(resolve(target), RUNTIME_COMMIT ? { commit: RUNTIME_COMMIT, digest: null, offset: null } : null, loadConfig());
