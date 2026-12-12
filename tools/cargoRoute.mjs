/**
 * Where `cargo` is, for the two tools that need it: `tools/gate.mjs` (the rust
 * and notices steps) and `tools/release.mjs` (step 2's notices check, and the
 * exclusion audit after the build).
 *
 * ⚠⚠ **ONE DEFINITION, because there used to be two answers.** The gate reached
 * cargo through the `amdr-build` container while the release demanded to be run
 * INSIDE that container — and inside it there is no WebKitGTK, no poppler and no
 * working ezdxf (measured 2026-10-06), so a release that runs the full gate has
 * to run on the HOST and reach cargo the way the gate does.
 *
 * ⛔⛔ **A STOPPED CONTAINER READ AS "NO TOOLCHAIN".** After a reboot `amdr-build`
 * is stopped, `podman exec` fails, and on 2026-10-06 the gate printed
 * `PASS (INCOMPLETE)` — "src-tauri WAS NOT CHECKED" — and exited 0. Nothing was
 * wrong with the machine: `distrobox enter amdr-build -- cargo --version` started
 * the container and the next gate was complete. **A route that exists but is
 * switched off is not an absent route**, so this starts it, says so, and asks
 * again.
 *
 * ⚠ `podman start` rather than `distrobox enter … -- true`: it is the tool this
 * file already depends on, it exits non-zero when it fails, and it does not
 * need a terminal. ⚠ It only ever starts a container that EXISTS and is
 * STOPPED. A running container whose `cargo` does not answer is a different
 * fault and is reported, not restarted — other sessions are using it.
 *
 * Everything that touches the outside world is injectable (`spawn`, `log`,
 * `wait`), so the stopped-container path is tested without stopping the shared
 * container: see `tools/cargoRoute.test.ts` and `tools/gate.checks.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";

/** ⚠ The build container for THIS project. `podman ps -a` lists one per repo here. */
export const CONTAINER = "amdr-build";

/** A synchronous pause, so the retry below needs no event loop. */
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * How to invoke cargo, or why there is no way to.
 *
 * Returns `{ route, why, started }`:
 *   - `route` — `{ how, cmd, pre, cwd }` (`how` is `"PATH"` or the container
 *     name), or `null` when no route could be made to work;
 *   - `why` — when `route` is null, the reason in words a person can act on;
 *   - `started` — true when this call STARTED the container to get the route.
 *
 * ⚠⚠ PATH FIRST, THEN THE CONTAINER — and the second route is the one that
 * actually runs on this machine. `toolbox run -c amdr-build` does NOT work: it
 * refuses the container as *"too old and no longer supported"*; `podman exec`
 * enters it fine.
 */
export function findCargo({
  spawn = spawnSync,
  log = (m) => process.stdout.write(m),
  wait = sleepMs,
  cwd = process.cwd(),
  container = CONTAINER,
  attempts = 10,
  intervalMs = 1000,
} = {}) {
  if (spawn("cargo", ["--version"], { encoding: "utf8" }).status === 0) {
    return { route: { how: "PATH", cmd: "cargo", pre: [], cwd: "src-tauri" }, why: null, started: false };
  }
  // ⚠ `-w` sets the directory INSIDE the container; the checkout is bind-mounted
  // at the same absolute path, so the host's cwd is correct on both sides.
  const viaContainer = {
    how: container,
    cmd: "podman",
    pre: ["exec", "-w", `${cwd}/src-tauri`, container, "cargo"],
    cwd: undefined,
  };
  const answers = () =>
    spawn("podman", ["exec", container, "cargo", "--version"], { encoding: "utf8" }).status === 0;
  if (answers()) return { route: viaContainer, why: null, started: false };

  const state = spawn("podman", ["container", "inspect", "--format", "{{.State.Running}}", container], {
    encoding: "utf8",
  });
  if (state.error || state.status === null) {
    return { route: null, why: `no cargo on PATH and no podman to reach ${container}`, started: false };
  }
  if (state.status !== 0) {
    return { route: null, why: `no cargo on PATH and no ${container} container on this machine`, started: false };
  }
  const running = String(state.stdout ?? "").trim();
  if (running === "true") {
    // ⚠ Running and not answering is NOT the reboot case. Restarting a container
    // other sessions are inside would be a remedy for somebody else's fault.
    return {
      route: null,
      why: `${container} is running but \`cargo --version\` fails inside it — not restarted, other sessions use it`,
      started: false,
    };
  }
  if (running !== "false") {
    return { route: null, why: `cannot tell whether ${container} is running (podman said "${running}")`, started: false };
  }

  log(`⚠ ${container} is STOPPED (normal after a reboot) — starting it: podman start ${container}\n`);
  const start = spawn("podman", ["start", container], { encoding: "utf8" });
  if (start.status !== 0) {
    const said = `${start.stderr ?? ""}${start.stdout ?? ""}`.trim().split("\n").slice(-2).join(" ");
    return { route: null, why: `${container} is stopped and \`podman start\` failed: ${said || `exit ${start.status}`}`, started: false };
  }
  // ⚠ A started container can take a moment to accept an exec, so ask more than once.
  for (let i = 0; i < attempts; i++) {
    if (answers()) {
      log(`  ${container} started; cargo answers inside it\n`);
      return { route: viaContainer, why: null, started: true };
    }
    wait(intervalMs);
  }
  return {
    route: null,
    why: `${container} was started but \`cargo --version\` did not answer inside it after ${attempts} tries`,
    started: true,
  };
}

/**
 * The command that runs `tools/notices.mjs` where cargo runs.
 *
 * ⚠⚠ **It must run ENTIRELY on the cargo side, not split across it.**
 * `notices.mjs` reads each crate's licence TEXT from the `manifest_path` that
 * `cargo metadata` reports. Run cargo in the container and node on the host and
 * those paths point into the container's registry — every Rust licence text
 * would silently come back empty while the step still passed. So the whole
 * script runs where cargo runs.
 *
 * ⚠ The container has cargo and no node. The caller's own node lives under the
 * shared home, so it is visible inside and is the same binary the rest of the
 * run used.
 *
 * Returns `[cmd, args]` for `spawnSync` / `execFileSync`.
 */
export function noticesCommand(route, args, { execPath = process.execPath, cwd = process.cwd() } = {}) {
  if (route.how === "PATH") return [execPath, args];
  return [
    "podman",
    ["exec", "-w", cwd, "-e", `PATH=${dirname(execPath)}:/usr/local/bin:/usr/bin:/bin`, route.how, execPath, ...args],
  ];
}
