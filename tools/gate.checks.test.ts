import { describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * The REAL `tools/gate.mjs`, run in a throwaway app root with a fake `podman`
 * (and fake `cargo`, `python3`, `xvfb-run`, poppler) first on `PATH`.
 *
 * ⛔⛔ **The fake podman is the point.** The 2026-10-06 defect was a STOPPED
 * build container: the gate read it as "no toolchain", printed
 * `PASS (INCOMPLETE)` and exited 0. Proving the fix against the real
 * `amdr-build` would mean stopping a container other sessions are inside, so
 * this podman holds its own state in a file and answers `container inspect`,
 * `start` and `exec` as the real one does for that state.
 *
 * ⚠ `tools/cargoRoute.test.ts` pins the route DECISIONS with an injected spawn.
 * This file pins the WIRING — that `gate.mjs` asks, starts, says so, uses the
 * route, and turns an incomplete run into a non-zero exit — because a correct
 * helper that the script does not call passes every unit test.
 */

const GATE = resolve(__dirname, "gate.mjs");

type Container = "running" | "stopped" | "absent" | "startfails";

interface Rig {
  root: string;
  bin: string;
  podmanLog: () => string[];
  containerState: () => string;
  /** The `amalgative-support` stub's `origin/main` as its (local) remote now holds it. */
  remoteSha: () => string;
  /** Land a commit on the stub's remote, so the checkout's `origin/main` is STALE until fetched. */
  pushToSupport: () => string;
  cleanup: () => void;
}

/**
 * ⚠ What sits beside the fixture app: nothing, or an `amalgative-support` checkout —
 * a REAL sibling name, because the gate reads the real `siblingNames.json` — whose
 * `origin` is a local bare repository (`ok`) or a path that does not exist (`badremote`).
 * The app is `<base>/app`, so the gate's ancestor walk finds the stub at `<base>/`
 * before it could find anything real further up.
 */
type Siblings = "none" | "ok" | "badremote";

const sh = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
};

function rig(
  container: Container,
  { webkit = true, siblings = "none" }: { webkit?: boolean; siblings?: Siblings } = {},
): Rig {
  const base = mkdtempSync(join(tmpdir(), "gate-fixture-"));
  const root = join(base, "app");
  mkdirSync(root);
  const bin = join(root, ".fakebin");
  mkdirSync(bin);

  const g = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=T", ...a], { cwd, encoding: "utf8" }).trim();
  const bare = join(base, ".remote", "support.git");
  const seed = join(base, ".remote", "support-seed");
  if (siblings !== "none") {
    mkdirSync(bare, { recursive: true });
    mkdirSync(seed, { recursive: true });
    g(bare, "init", "-q", "--bare", "-b", "main");
    g(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "f.txt"), "one\n");
    g(seed, "add", "f.txt");
    g(seed, "commit", "-q", "-m", "one");
    g(seed, "push", "-q", bare, "main");
    g(base, "clone", "-q", bare, "amalgative-support");
    if (siblings === "badremote") {
      g(join(base, "amalgative-support"), "remote", "set-url", "origin", join(base, "no-such-remote.git"));
    }
  }

  // ⚠ No cargo on PATH, whatever the host has: the container route is under test.
  sh(join(bin, "cargo"), "exit 127");
  writeFileSync(join(bin, "state"), container);
  sh(
    join(bin, "podman"),
    `D=$(dirname "$0")
echo "$*" >> "$D/podman.log"
S=$(cat "$D/state")
case "$1" in
  container)
    [ "$S" = absent ] && { echo "Error: no such container amdr-build" >&2; exit 125; }
    [ "$S" = running ] && echo true || echo false
    exit 0;;
  start)
    [ "$S" = startfails ] && { echo "Error: unable to start container amdr-build" >&2; exit 125; }
    [ "$S" = absent ] && exit 125
    echo running > "$D/state"; echo amdr-build; exit 0;;
  exec)
    [ "$S" = running ] || { echo "Error: can only create exec sessions on running containers" >&2; exit 125; }
    case "$*" in
      *"cargo --version"*) echo "cargo 1.90.0"; exit 0;;
      *"cargo test --lib"*) echo "test result: ok. 3 passed; 0 failed; 0 ignored"; exit 0;;
      *notices.mjs*) echo "notices: in sync"; exit 0;;
    esac
    exit 1;;
esac
exit 1`,
  );
  // python3: WebKit present (or not), ezdxf present, the probe passes.
  sh(join(bin, "python3"), webkit ? "exit 0" : 'case "$*" in *WebKit2*) exit 1;; esac; exit 0');
  for (const exe of ["xvfb-run", "pdfinfo", "pdftoppm", "pdffonts"]) sh(join(bin, exe), "exit 0");

  // The app root: the scripts gate.mjs calls, reduced to their contracts.
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "gate-fixture",
      private: true,
      scripts: {
        build: 'node -e "0"',
        test: "node fake-vitest.mjs",
        audit: 'node -e "0"',
        "dxf:oracle": 'node -e "0"',
        "pdf:oracle": 'node -e "0"',
      },
    }),
  );
  // ⚠ Writes what vitest writes: the JSON run, the summary lines, and the
  // oracle samples into the per-run directories the gate hands it.
  writeFileSync(
    join(root, "fake-vitest.mjs"),
    `import { writeFileSync, mkdirSync } from "node:fs";
const out = process.argv.find((a) => a.startsWith("--outputFile="))?.slice("--outputFile=".length);
if (out) writeFileSync(out, JSON.stringify({ numPassedTests: 5, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0 }));
for (const d of [process.env.AMDR_DXF_SAMPLES, process.env.AMDR_PDF_SAMPLES]) {
  if (!d) continue;
  mkdirSync(d, { recursive: true });
  writeFileSync(d + "/sample.txt", "x");
}
console.log(" Test Files  2 passed (2)");
console.log("      Tests  5 passed (5)");
`,
  );
  mkdirSync(join(root, "tools"));
  writeFileSync(join(root, "tools", "testCensus.mjs"), "process.exit(0);\n");
  writeFileSync(join(root, "tools", "notices.mjs"), "process.exit(0);\n");
  mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
  writeFileSync(join(root, "node_modules", ".package-lock.json"), "{}");
  writeFileSync(join(root, "node_modules", ".bin", "vitest"), "");
  writeFileSync(join(root, ".gitignore"), "node_modules/\n.fakebin/\ngate-verdict.json\n");

  const git = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@t");
  git("config", "user.name", "T");
  git("add", "-A");
  git("commit", "-q", "-m", "fixture");

  return {
    root,
    bin,
    podmanLog: () =>
      existsSync(join(bin, "podman.log")) ? readFileSync(join(bin, "podman.log"), "utf8").trim().split("\n") : [],
    containerState: () => readFileSync(join(bin, "state"), "utf8").trim(),
    remoteSha: () => g(bare, "rev-parse", "main"),
    pushToSupport: () => {
      writeFileSync(join(seed, "f.txt"), "moved\n");
      g(seed, "commit", "-q", "-am", "moved");
      g(seed, "push", "-q", bare, "main");
      return g(bare, "rev-parse", "main");
    },
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

function gate(r: Rig, ...flags: string[]) {
  const res = spawnSync(process.execPath, [GATE, ...flags], {
    cwd: r.root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${r.bin}${delimiter}${process.env.PATH}` },
  });
  const verdictPath = join(r.root, "gate-verdict.json");
  return {
    code: res.status,
    out: `${res.stdout ?? ""}${res.stderr ?? ""}`,
    verdict: existsSync(verdictPath) ? JSON.parse(readFileSync(verdictPath, "utf8")) : null,
  };
}

const T = 120_000;

describe("⛔⛔ gate.mjs and a STOPPED build container", () => {
  it(
    "⛔⛔ starts it, SAYS so, runs rust and notices through it, and is COMPLETE",
    () => {
      const r = rig("stopped");
      try {
        const g = gate(r);
        expect(g.out, g.out).toContain("amdr-build is STOPPED");
        expect(g.out).toContain("podman start amdr-build");
        expect(r.podmanLog()).toContain("start amdr-build");
        expect(r.containerState()).toBe("running");
        expect(g.verdict.steps.rust).toBe("ok");
        expect(g.verdict.steps.notices).toBe("ok");
        expect(g.verdict.cargoStarted).toBe(true);
        expect(g.verdict.complete).toBe(true);
        expect(g.out).toContain("=== gate: PASS ===");
        expect(g.code).toBe(0);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⚠ CONTROL — a running container is used and NOT restarted",
    () => {
      const r = rig("running");
      try {
        const g = gate(r);
        expect(r.podmanLog().some((l) => l.startsWith("start"))).toBe(false);
        expect(g.verdict.cargoStarted).toBe(false);
        expect(g.verdict.complete).toBe(true);
        expect(g.code).toBe(0);
      } finally {
        r.cleanup();
      }
    },
    T,
  );
});

describe("⛔⛔ an INCOMPLETE gate does not exit 0", () => {
  it(
    "⛔⛔ no container at all: INCOMPLETE, exit 2, and the reason is printed",
    () => {
      const r = rig("absent");
      try {
        const g = gate(r);
        expect(g.verdict.ok, g.out).toBe(true);
        expect(g.verdict.complete).toBe(false);
        expect(g.out).toContain("INCOMPLETE — NOT A PASS");
        expect(g.out).toContain("src-tauri WAS NOT CHECKED");
        expect(g.out).toContain("no amdr-build container");
        expect(g.code).toBe(2);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⛔ a container that will not start: INCOMPLETE, exit 2, with podman's reason",
    () => {
      const r = rig("startfails");
      try {
        const g = gate(r);
        expect(g.out, g.out).toContain("`podman start` failed");
        expect(g.verdict.complete).toBe(false);
        expect(g.code).toBe(2);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  /** (c) — WebKitGTK has no container dependency, but its absence is the same class. */
  it(
    "⛔ no WebKitGTK harness: INCOMPLETE, exit 2",
    () => {
      const r = rig("running", { webkit: false });
      try {
        const g = gate(r);
        expect(g.verdict.steps.rust, g.out).toBe("ok");
        expect(g.verdict.steps.webkit).toBeUndefined();
        expect(g.verdict.complete).toBe(false);
        expect(g.code).toBe(2);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⚠ --allow-incomplete is the explicit way to accept it: exit 0, and the verdict records the choice",
    () => {
      const r = rig("absent");
      try {
        const g = gate(r, "--allow-incomplete");
        expect(g.verdict.complete, g.out).toBe(false);
        expect(g.verdict.allowIncomplete).toBe(true);
        expect(g.out).toContain("PASS (INCOMPLETE — accepted by --allow-incomplete)");
        expect(g.code).toBe(0);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⛔ an unknown flag is refused, so a misspelt --allow-incomplete cannot silently do nothing",
    () => {
      const r = rig("running");
      try {
        const g = gate(r, "--allow-incomplet");
        expect(g.out).toContain("unknown argument");
        expect(g.code).not.toBe(0);
      } finally {
        r.cleanup();
      }
    },
    T,
  );
});

describe("the verdict records what the release needs to judge it", () => {
  it(
    "⚠ dirtyPaths names the uncommitted paths, so a release can tell its own from a peer's",
    () => {
      const r = rig("running");
      try {
        writeFileSync(join(r.root, "stray.txt"), "a peer's edit");
        const g = gate(r);
        expect(g.verdict.dirty).toBe(true);
        expect(g.verdict.dirtyPaths).toEqual(["stray.txt"]);
      } finally {
        r.cleanup();
      }
    },
    T,
  );
});

/**
 * ⛔⛔ The sibling fetch (2026-10-18) — `tools/siblingFetch.mjs`, wired into the REAL
 * gate. The drift gates read each sibling at its local `origin/main`; until this day
 * nothing fetched it, so a ref days old passed as "in sync".
 */
describe("⛔⛔ gate.mjs fetches the siblings before the suite, and refuses when it cannot", () => {
  it(
    "⛔⛔ a sibling whose fetch fails REFUSES the gate: exit 1, nothing else runs, and it says why",
    () => {
      const r = rig("running", { siblings: "badremote" });
      try {
        const g = gate(r);
        expect(g.code, g.out).toBe(1);
        expect(g.out).toContain("=== fetch ===");
        expect(g.out).toMatch(/support \(\.\.\/amalgative-support\): `git fetch origin` failed/);
        expect(g.out).toContain("THE SIBLING FETCH WAS REFUSED");
        expect(g.verdict.steps).toEqual({ fetch: "exit 1" });
        expect(g.verdict.ok).toBe(false);
        expect(g.verdict.siblings.support).toMatchObject({ present: true, fetched: false });
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⛔⛔ a STALE origin/main is fetched, and the verdict records the SHA the suite compared at",
    () => {
      const r = rig("running", { siblings: "ok" });
      try {
        const stale = r.remoteSha();
        const pushed = r.pushToSupport();
        const g = gate(r);
        expect(g.code, g.out).toBe(0);
        expect(g.verdict.steps.fetch).toBe("ok");
        expect(g.verdict.siblings.support).toEqual({
          present: true,
          path: "../amalgative-support",
          ref: "origin/main",
          before: stale,
          sha: pushed,
          fetched: true,
        });
        expect(g.out).toContain(`siblings compared at origin/main: support ${pushed.slice(0, 8)}`);
      } finally {
        r.cleanup();
      }
    },
    T,
  );

  it(
    "⚠ a sibling that is not checked out is not a refusal — it is named in notChecked",
    () => {
      const r = rig("running");
      try {
        const g = gate(r);
        expect(g.code, g.out).toBe(0);
        expect(g.verdict.steps.fetch).toBe("ok");
        expect(g.verdict.siblings.support).toMatchObject({ present: false, fetched: false });
        expect(g.verdict.notChecked.join("\n")).toMatch(/drift against support — not checked out beside this repo/);
      } finally {
        r.cleanup();
      }
    },
    T,
  );
});
