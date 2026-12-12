import { describe, expect, it } from "vitest";
import { CONTAINER, findCargo, noticesCommand } from "./cargoRoute.mjs";

/**
 * `findCargo`'s routes, with `spawn` INJECTED.
 *
 * ⛔⛔ **These never touch the real `amdr-build`.** Other sessions are inside it;
 * a test that stopped it to prove the restart would break their runs. The fake
 * below is a little podman: it holds a container state and answers `exec`,
 * `container inspect` and `start` the way podman does for that state.
 *
 * ⚠ The end-to-end version — the real `gate.mjs`, with a fake `podman` first on
 * PATH — is `tools/gate.checks.test.ts`. This file pins the decisions; that one
 * pins the wiring.
 */

type State = "running" | "stopped" | "absent" | "startfails" | "noPodman" | "runningNoCargo" | "startedButMute";

interface Call {
  cmd: string;
  args: string[];
}

function fakePodman(initial: State, { cargoOnPath = false } = {}) {
  let state: State = initial;
  const calls: Call[] = [];
  const spawn = (cmd: string, args: string[]) => {
    calls.push({ cmd, args });
    if (cmd === "cargo") return { status: cargoOnPath ? 0 : null, error: cargoOnPath ? undefined : new Error("ENOENT") };
    if (cmd !== "podman") return { status: 1 };
    if (state === "noPodman") return { status: null, error: new Error("ENOENT") };
    const [verb] = args;
    if (verb === "exec") {
      return state === "running" ? { status: 0, stdout: "cargo 1.90.0\n" } : { status: 125, stderr: "Error: can only create exec sessions on running containers" };
    }
    if (verb === "container") {
      if (state === "absent") return { status: 125, stderr: "Error: no such container amdr-build" };
      return { status: 0, stdout: state === "running" || state === "runningNoCargo" ? "true\n" : "false\n" };
    }
    if (verb === "start") {
      if (state === "startfails") return { status: 125, stderr: "Error: unable to start container \"amdr-build\": crun: oops" };
      state = state === "startedButMute" ? "runningNoCargo" : "running";
      return { status: 0, stdout: "amdr-build\n" };
    }
    return { status: 1 };
  };
  return { spawn, calls, state: () => state };
}

const quiet = () => {
  const lines: string[] = [];
  return { log: (m: string) => lines.push(m), lines };
};

const started = (calls: Call[]) => calls.filter((c) => c.cmd === "podman" && c.args[0] === "start");

describe("findCargo", () => {
  it("PATH first — and it does not go near podman when cargo is there", () => {
    const p = fakePodman("stopped", { cargoOnPath: true });
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {} });
    expect(r.route?.how).toBe("PATH");
    expect(p.calls.every((c) => c.cmd === "cargo")).toBe(true);
  });

  it("a RUNNING container is used as it is, and nothing is started", () => {
    const p = fakePodman("running");
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {}, cwd: "/repo" });
    expect(r.route).toEqual({
      how: CONTAINER,
      cmd: "podman",
      pre: ["exec", "-w", "/repo/src-tauri", CONTAINER, "cargo"],
      cwd: undefined,
    });
    expect(r.started).toBe(false);
    expect(started(p.calls)).toHaveLength(0);
  });

  /**
   * ⛔⛔ **THE 2026-10-06 CASE.** After a reboot the container exists and is
   * stopped; the gate used to take that as "no toolchain" and pass INCOMPLETE.
   */
  it("⛔⛔ a STOPPED container is started, the start is SAID, and the route is returned", () => {
    const p = fakePodman("stopped");
    const q = quiet();
    const r = findCargo({ spawn: p.spawn, log: q.log, wait: () => {}, cwd: "/repo" });
    expect(r.route?.how).toBe(CONTAINER);
    expect(r.started).toBe(true);
    expect(started(p.calls)).toEqual([{ cmd: "podman", args: ["start", CONTAINER] }]);
    expect(q.lines.join("")).toContain(`${CONTAINER} is STOPPED`);
    expect(q.lines.join("")).toContain(`podman start ${CONTAINER}`);
    expect(p.state()).toBe("running");
  });

  it("a container that is ABSENT is not started — there is nothing to start", () => {
    const p = fakePodman("absent");
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {} });
    expect(r.route).toBeNull();
    expect(r.why).toContain(`no ${CONTAINER} container`);
    expect(started(p.calls)).toHaveLength(0);
  });

  it("a start that FAILS is reported with podman's own words, not as 'no toolchain'", () => {
    const p = fakePodman("startfails");
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {} });
    expect(r.route).toBeNull();
    expect(r.why).toContain("`podman start` failed");
    expect(r.why).toContain("crun: oops");
  });

  /**
   * ⚠ Running but mute is a different fault, and the remedy for the stopped case
   * would be wrong here: restarting a container other sessions are inside.
   */
  it("⚠ a RUNNING container whose cargo does not answer is NOT restarted", () => {
    const p = fakePodman("runningNoCargo");
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {} });
    expect(r.route).toBeNull();
    expect(r.why).toContain("not restarted");
    expect(started(p.calls)).toHaveLength(0);
  });

  it("a started container whose cargo never answers gives up after the stated tries", () => {
    const p = fakePodman("startedButMute");
    let waits = 0;
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => void waits++, attempts: 3 });
    expect(r.route).toBeNull();
    expect(r.why).toContain("after 3 tries");
    expect(waits).toBe(3);
  });

  it("no podman at all is its own reason", () => {
    const p = fakePodman("noPodman");
    const r = findCargo({ spawn: p.spawn, log: quiet().log, wait: () => {} });
    expect(r.route).toBeNull();
    expect(r.why).toContain("no podman");
  });
});

describe("noticesCommand", () => {
  it("on PATH, the caller's own node runs it directly", () => {
    const [cmd, args] = noticesCommand({ how: "PATH" }, ["tools/notices.mjs", "--check"], { execPath: "/n/bin/node" });
    expect(cmd).toBe("/n/bin/node");
    expect(args).toEqual(["tools/notices.mjs", "--check"]);
  });

  it("⚠⚠ through the container, the WHOLE script runs inside it, with the host node on PATH", () => {
    const [cmd, args] = noticesCommand({ how: CONTAINER }, ["tools/notices.mjs", "--check"], {
      execPath: "/n/bin/node",
      cwd: "/repo",
    });
    expect(cmd).toBe("podman");
    expect(args).toEqual([
      "exec",
      "-w",
      "/repo",
      "-e",
      "PATH=/n/bin:/usr/local/bin:/usr/bin:/bin",
      CONTAINER,
      "/n/bin/node",
      "tools/notices.mjs",
      "--check",
    ]);
  });
});
