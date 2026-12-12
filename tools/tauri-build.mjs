#!/usr/bin/env node
/**
 * `npm run tauri:build` — clean the bundle directory, bundle, then put the licences of the system
 * libraries a Linux AppImage carries into it (see `bundledLicences` below).
 *
 * ⚠ **This is the ONE build route for a shippable AppImage**: the `amdr-build` container runs it,
 * and so does `.github/workflows/linux.yml`. A bare `npx tauri build` / `npm run tauri build`
 * writes an AppImage with no bundled-library licences in it.
 *
 * ⛔⛔ **THIS SCRIPT WAS `NO_STRIP=true tauri build` AND THAT IS UNIX SHELL
 * SYNTAX.** npm runs scripts through `cmd.exe` on Windows, which has no
 * `VAR=value command` form. Measured on a Windows guest by the session
 * preparing it — *not inferred from the syntax*:
 *
 *     cmd /c "NO_STRIP=true echo hello"
 *     'NO_STRIP' is not recognized as an internal or external command
 *
 * So the build died **before Rust was invoked**, on a machine that was
 * otherwise ready.
 *
 * ⚠⚠ **`NO_STRIP` is linuxdeploy's escape hatch and means nothing anywhere
 * else.** It is set only on Linux here, which is both the portable form and the
 * honest one: a variable that exists for the AppImage packer was being exported
 * to every platform because a shell made that the cheapest thing to type.
 *
 * ▶ **The comparison that makes the point.** A sibling app solved the same
 * problem in Node with a `process.platform` guard and crosses an OS boundary
 * intact; Draft solved it in shell syntax and did not. *Only one of those is a
 * language both operating systems speak.*
 *
 * ⚠ The bundle wipe stays FIRST and unconditional — see `clean-bundle.mjs` for
 * why a stale artefact of the same version is the one `publish.mjs` cannot see.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appImagesToProcess } from "./bundledLicences.mjs";
import { RELEASE_GLIBC_FLOOR, aboveRelease, floorPatch, versionNeeds } from "./glibcFloor.mjs";

const step = (cmd, args, env) => {
  const r = spawnSync(cmd, args, {
    stdio: "inherit",
    /** ⚠ `shell` on Windows so npm's `.cmd` shims resolve; harmless elsewhere. */
    shell: process.platform === "win32",
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

/**
 * ⚠ `NO_STRIP` on Linux only. On macOS and Windows the variable is not merely
 * useless — exporting it states a dependency on a packer those platforms never
 * run.
 *
 * ⛔⛔ **EXPORTED AS A FUNCTION BECAUSE THE WINDOWS BRANCH RUNS IN NO HARNESS
 * THIS REPOSITORY HAS.** Every test here executes on Linux, so
 * `process.platform === "win32"` is a path that can only ever be REASONED
 * about — which is exactly how the shell-syntax bug survived: it was obviously
 * correct to everyone who only ran it on Linux.
 *
 * ▶ Taking the platform as an ARGUMENT makes the other two branches executable
 * from here. It does not prove Windows builds — only the VM can do that — but
 * it removes the part that was never checked at all.
 */
export const buildEnv = (platform) => (platform === "linux" ? { NO_STRIP: "true" } : {});

/**
 * ⛔⛔ **IMPORTING THIS FILE MUST NOT BUILD ANYTHING, AND IT USED TO.** A test
 * imported it to reach `buildEnv` and the import RAN the script — wiping
 * `src-tauri/target/release/bundle` and then failing on a missing `cargo`.
 * *The artefacts were a previous version's and unpublishable, so nothing was
 * lost; the mechanism is the problem.*
 *
 * ⚠ `release.checks.test.ts` records the same hazard about its own tool —
 * *"the script is top-level: importing it runs a release"* — and answers it by
 * spawning a subprocess. **A main-guard is the other answer**, and the one that
 * lets a pure function be unit-tested without a fixture repository.
 *
 * ⚠⚠ A destructive side effect at module scope is reachable by anything that
 * so much as *looks* at the module: a test, a bundler, an editor's language
 * server. **`clean-bundle.mjs` deletes a directory. That must never be one
 * import away.**
 */
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

/**
 * The exit code of the whole run: `tauri build`'s own when it failed, else 1 if any AppImage's
 * licences could not be added. ⚠ A signal leaves `status` null — a killed build reports 1, never 0.
 */
export const buildExit = (tauriStatus, licenceFailures) => {
  const code = tauriStatus ?? 1;
  return code !== 0 ? code : licenceFailures ? 1 : 0;
};

/**
 * ⛔⛔ **THE APPIMAGE CARRIES ~165 SYSTEM LIBRARIES, AND THEIR LICENCES GO IN WITH THEM** (ruled
 * 2026-10-13, for 0.6.6). linuxdeploy copies them from the build machine and Tauri gives no hook
 * between the copy and the squashfs, so every AppImage this run wrote goes through
 * `tools/appimage-licences.mjs --appimage`: extract, add each library's distribution licence files,
 * INDEX.tsv, SOURCE-OFFER.txt and notices.json, repack, re-sign. See `tools/bundledLicences.mjs`.
 *
 * ⚠⚠ **IT RUNS WHATEVER `tauri build` EXITED WITH.** Without the updater key `tauri build` exits 1
 * AFTER writing a complete AppImage (it signs last), which is every local build; gating on 0 would
 * leave each of those uncredited. The exit code is still the build's: non-zero stays non-zero, and a
 * licence failure turns a 0 into a 1 — an AppImage whose libraries' licences cannot be shown is not
 * one to ship.
 *
 * ⚠⚠ **A NEW APPIMAGE RUNTIME IS RECORDED HERE, OR FAILS HERE** (ruled 2026-10-20). appimagetool packs
 * whatever type2-runtime's `continuous` is today. When the tool finds a runtime the config does not
 * record, it records it automatically (`tools/runtimeAutoRecord.mjs`) — only when every fact is read
 * from the upstream build, the components are the latest entry's and every licence text is
 * byte-identical — and this build's AppImage carries it at once. It also WRITES the entry into
 * `tools/appimage-licences.config.json` (and any new text under `tools/appimage-texts/`): commit them.
 * Reading the upstream job log needs a GitHub token — GH_TOKEN, GITHUB_TOKEN or `gh auth login` — and
 * without one, or on anything it cannot establish, the step FAILS as before, saying what to record.
 *
 * ⚠ Only AppImages written DURING this run (`appImagesToProcess`); `clean-bundle.mjs` has already
 * emptied the directory, so this is belt and braces against a CARGO_TARGET_DIR outside it.
 *
 * @returns the number of AppImages that FAILED
 */
const bundledLicences = (startedMs, argv, env) => {
  const target = process.env.CARGO_TARGET_DIR ?? fileURLToPath(new URL("../src-tauri/target", import.meta.url));
  const candidates = [];
  const walk = (dir, depth) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory() && depth > 0 && !e.name.endsWith(".AppDir")) walk(p, depth - 1);
      else if (e.isFile() && e.name.endsWith(".AppImage")) candidates.push({ path: p, mtimeMs: statSync(p).mtimeMs });
    }
  };
  walk(target, 4);
  const tool = fileURLToPath(new URL("./appimage-licences.mjs", import.meta.url));
  let failed = 0;
  for (const file of appImagesToProcess({ platform: process.platform, argv, candidates, startedMs })) {
    const r = spawnSync(process.execPath, [tool, "--appimage", file], { stdio: "inherit", env: { ...process.env, ...env } });
    if (r.status !== 0) {
      console.error(`tauri:build: the bundled-library licences could not be added to ${file} — the build FAILS`);
      failed++;
    }
  }
  return failed;
};

/*
 * ## ⛔⛔ ON LINUX, TWO PHASES: build, MEASURE, then bundle (2026-10-19)
 *
 * A `.deb` built on Fedora 44 installed on Ubuntu 22.04 and could not start, because its binary
 * needs glibc 2.39 and neither package said so. What a binary needs is only known once it is
 * LINKED, and `tauri build` bundles straight after linking with the config it read at the start.
 * So Linux builds with `--no-bundle`, reads the floor out of the binary (`glibcFloor.mjs`), and
 * runs `tauri bundle` with that floor patched into `bundle.linux.deb.depends` and
 * `bundle.linux.rpm.depends`. `tauri bundle` compiles nothing — the packages hold the binary
 * that was measured.
 *
 * ⛔ **A release needs 2.35 at most** (`RELEASE_GLIBC_FLOOR`, CI's ubuntu-22.04). On CI a binary
 * that needs more FAILS the build before anything is packaged; anywhere else it is said loudly
 * and the packages are still made, declaring what they need — honest, and not a release.
 */

/** Options of `tauri build` that take a value, by every spelling, and which phase they belong to. */
const VALUED = {
  "-b": "bundle", "--bundles": "bundle",
  "-t": "both", "--target": "both",
  "-f": "both", "--features": "both",
  "-c": "both", "--config": "both",
  "-r": "build", "--runner": "build",
};
/** Flags with no value. Anything not listed goes to BOTH phases. */
const FLAG_PHASE = {
  "--no-sign": "bundle", "--skip-stapling": "bundle",
  "--ignore-version-mismatches": "build", "--no-bundle": "build",
};

/**
 * Split the arguments `npm run tauri:build -- …` received into `tauri build --no-bundle`'s and
 * `tauri bundle`'s. Everything after a bare `--` is cargo's, so it is the build's alone.
 *
 * ⚠ Exported because a mis-split is silent: `--bundles` given to `tauri build --no-bundle` is
 * ignored, and the bundle phase then writes every format instead of the ones asked for.
 */
export function splitPhases(args) {
  const build = [], bundle = [];
  const put = (phase, ...a) => {
    if (phase !== "bundle") build.push(...a);
    if (phase !== "build") bundle.push(...a);
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      build.push(...args.slice(i));
      break;
    }
    const [flag] = a.split("=", 1);
    if (flag in VALUED) {
      if (a.includes("=")) put(VALUED[flag], a);
      else put(VALUED[flag], a, ...(i + 1 < args.length ? [args[++i]] : []));
    } else put(FLAG_PHASE[a] ?? "both", a);
  }
  return { build, bundle };
}

/** The value of a valued option, by either spelling, or undefined. */
const optionValue = (args, short, long) => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--") break;
    if (args[i] === short || args[i] === long) return args[i + 1];
    if (args[i].startsWith(`${long}=`)) return args[i].slice(long.length + 1);
  }
  return undefined;
};

/** Where `tauri build` leaves the binary for these arguments. */
export function binaryPath(args, { targetDir, binName }) {
  const triple = optionValue(args, "-t", "--target");
  const profile = args.includes("-d") || args.includes("--debug") ? "debug" : "release";
  return [targetDir, ...(triple ? [triple] : []), profile, binName].join("/");
}

/**
 * ⛔ **The `.deb` and `.rpm` file names, without the space** — `amalgative-draft_0.6.6_amd64.deb`,
 * `amalgative-draft-0.6.6-1.x86_64.rpm`. Tauri names both after `productName`, which has a space,
 * and every shell command a tester copies then needs quoting (clean-install test, 2026-10-19;
 * rpmlint calls it `non-coherent-filename`). The package NAME inside was already `amalgative-draft`.
 * Their updater `.sig` follows them. ⚠ The AppImage keeps its name: the update feeds are built
 * from it.
 *
 * @returns the new base name, or null when `name` is not one of the two to rename.
 */
export function packageFileName(name, productName, packageName) {
  if (!/\.(deb|rpm)(\.sig)?$/.test(name)) return null;
  for (const sep of ["_", "-"]) {
    if (name.startsWith(`${productName}${sep}`)) return `${packageName}${sep}${name.slice(productName.length + 1)}`;
  }
  return null;
}

const renamePackages = (bundleDir, productName, packageName) => {
  for (const kind of ["deb", "rpm"]) {
    let names;
    try {
      names = readdirSync(`${bundleDir}/${kind}`);
    } catch {
      continue;
    }
    for (const name of names) {
      const to = packageFileName(name, productName, packageName);
      if (to && to !== name) {
        renameSync(`${bundleDir}/${kind}/${name}`, `${bundleDir}/${kind}/${to}`);
        console.log(`tauri:build: ${kind}/${name} -> ${to}`);
      }
    }
  }
};

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * Measure the built binary and return the `--config` patch that declares its glibc floor —
 * or exit, on CI, when it needs more than a release may.
 */
const floorConfig = (buildArgs) => {
  const conf = JSON.parse(readFileSync(`${ROOT}src-tauri/tauri.conf.json`, "utf8"));
  const binName = /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms.exec(readFileSync(`${ROOT}src-tauri/Cargo.toml`, "utf8"))?.[1];
  const targetDir = process.env.CARGO_TARGET_DIR ?? `${ROOT}src-tauri/target`;
  const bin = binaryPath(buildArgs, { targetDir, binName });
  const measured = floorPatch(conf.bundle?.linux, versionNeeds(readFileSync(bin)));
  if (!measured) {
    console.error(`tauri:build: ${bin} names no glibc version — refusing to guess its packages' floor`);
    process.exit(1);
  }
  const { deb, rpm } = measured.patch.bundle.linux;
  console.log(`tauri:build: ${bin} needs glibc ${measured.floor}; the packages declare ${deb.depends.at(-1)} and ${rpm.depends.at(-1)}`);
  if (aboveRelease(measured.floor)) {
    const say = [
      `tauri:build: ⛔ this binary needs glibc ${measured.floor}, and a release may need at most ${RELEASE_GLIBC_FLOOR}`,
      `  (CI's ubuntu-22.04; the README promises Ubuntu 22.04 and Debian 12). Its packages declare`,
      `  ${measured.floor}, so they refuse to install where it cannot run — but they are NOT a release.`,
      `  Signed releases come from .github/workflows/linux.yml.`,
    ].join("\n");
    // ⚠ `CI` is what GitHub Actions sets; a release build that drifted to a newer runner stops here.
    if (process.env.CI === "true") {
      console.error(say);
      process.exit(1);
    }
    console.warn(say);
  }
  return { floor: measured.floor, patch: JSON.stringify(measured.patch) };
};

if (isMain) {
  step("node", ["tools/clean-bundle.mjs"]);
  const started = Date.now();
  const args = process.argv.slice(2);
  const argv = ["build", ...args];
  const env = buildEnv(process.platform);
  const tauri = (a) =>
    spawnSync("npx", ["tauri", ...a], {
      stdio: "inherit",
      shell: process.platform === "win32",
      env: { ...process.env, ...env },
    });
  if (process.platform !== "linux" || args.includes("--no-bundle")) {
    const r = tauri(argv);
    process.exit(buildExit(r.status, bundledLicences(started, argv, env)));
  }
  const { build, bundle } = splitPhases(args);
  const built = tauri(["build", "--no-bundle", ...build]);
  if (built.status !== 0) process.exit(built.status ?? 1);
  const { patch } = floorConfig(build);
  const r = tauri(["bundle", ...bundle, "--config", patch]);
  const conf = JSON.parse(readFileSync(`${ROOT}src-tauri/tauri.conf.json`, "utf8"));
  const targetDir = process.env.CARGO_TARGET_DIR ?? `${ROOT}src-tauri/target`;
  // ⚠ Tauri's package NAME is the kebab-cased productName; the file name takes the same.
  const packageName = conf.productName.toLowerCase().replace(/\s+/g, "-");
  renamePackages(binaryPath(build, { targetDir, binName: "bundle" }), conf.productName, packageName);
  process.exit(buildExit(r.status, bundledLicences(started, argv, env)));
}
