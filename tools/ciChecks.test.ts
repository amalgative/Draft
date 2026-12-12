import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { KERNEL_KEY, gateVerdictOf, kernelInstalledRefusal, kernelPublicRefusal, repoOf } from "./ciChecks.mjs";
import { PUBLIC_URL } from "./kernelSwitch.mjs";

/**
 * `tools/ciChecks.mjs` — what the public repository's workflows ask before they install,
 * publish or deploy (2026-10-27). Pure halves only; the `gate-passed` loop is `gh` around
 * `gateVerdictOf`.
 */

const SHA = "83a6704a211e1a03976865403846559d0a89b06d";
const lockWith = (resolved?: string) => ({ packages: { [KERNEL_KEY]: resolved === undefined ? {} : { resolved } } });

describe("⛔ kernel-public: the pin must be the kernel's public repository", () => {
  it("⛔ the public address passes in every spelling npm writes", () => {
    expect(repoOf(PUBLIC_URL)).toBe("github.com/amalgative/geok");
    for (const r of [`${PUBLIC_URL}#${SHA}`, `git+ssh://git@github.com/amalgative/GeoK.git#${SHA}`, `git+https://github.com/amalgative/GeoK#${SHA}`]) {
      expect(kernelPublicRefusal(lockWith(r)), r).toBeNull();
    }
  });

  it("⛔ any other repository is refused, and the refusal names kernelSwitch", () => {
    const why = kernelPublicRefusal(lockWith(`git+ssh://git@github.com/someone/Private-kernel.git#${SHA}`));
    expect(why).toMatch(/not its public one/);
    expect(why).toContain("tools/kernelSwitch.mjs");
    // ⚠ A look-alike is not the repository.
    expect(kernelPublicRefusal(lockWith(`git+https://github.com/amalgative/GeoK-fork.git#${SHA}`))).not.toBeNull();
  });

  it("⛔ no pin, and a pin that is not a full commit, are refused — an abstention is not a pass", () => {
    expect(kernelPublicRefusal(lockWith())).toMatch(/pins no commit/);
    expect(kernelPublicRefusal({})).toMatch(/pins no commit/);
    expect(kernelPublicRefusal(lockWith(`${PUBLIC_URL}#main`))).toMatch(/not a full commit/);
  });

  /**
   * ⚠ The repository's own lock: until `kernelSwitch.mjs` moves the pin it is the private
   * kernel, and this says so — which is what makes a public runner fail by NAME. Whichever
   * it is today, the answer is decided, never thrown.
   */
  it("⚠ the repository's own lock gets an answer, whichever repository it pins", () => {
    const lock = JSON.parse(readFileSync(resolve(__dirname, "../package-lock.json"), "utf8"));
    const why = kernelPublicRefusal(lock);
    expect(why === null || /not its public one/.test(why), String(why)).toBe(true);
  });
});

describe("⛔ kernel-installed: what npm installed is the commit pinned", () => {
  it("⛔ equal commits pass; a different one, or either absent, is refused", () => {
    const pinned = lockWith(`${PUBLIC_URL}#${SHA}`);
    expect(kernelInstalledRefusal(pinned, lockWith(`git+ssh://git@github.com/amalgative/GeoK.git#${SHA}`))).toBeNull();
    expect(kernelInstalledRefusal(pinned, lockWith(`${PUBLIC_URL}#${"0".repeat(40)}`))).toMatch(/mismatch/);
    expect(kernelInstalledRefusal(pinned, lockWith())).toMatch(/no resolved commit/);
    expect(kernelInstalledRefusal(lockWith(), pinned)).toMatch(/does not pin/);
  });
});

describe("⛔ gate-passed: the newest counted run of the gate on that commit decides", () => {
  const run = (event: string, status: string, conclusion: string | null, created_at: string) => ({ event, status, conclusion, created_at });

  it("⛔ a finished, successful push run passes; a failed one fails; a running one waits", () => {
    expect(gateVerdictOf([run("push", "completed", "success", "2026-10-27T10:00:00Z")])).toBe("passed");
    expect(gateVerdictOf([run("push", "completed", "failure", "2026-10-27T10:00:00Z")])).toBe("failed");
    expect(gateVerdictOf([run("push", "completed", "cancelled", "2026-10-27T10:00:00Z")])).toBe("failed");
    expect(gateVerdictOf([run("push", "in_progress", null, "2026-10-27T10:00:00Z")])).toBe("pending");
    expect(gateVerdictOf([run("workflow_dispatch", "completed", "success", "2026-10-27T10:00:00Z")])).toBe("passed");
  });

  it("⛔ a pull request's run is not the commit's verdict — it tested a merge", () => {
    expect(gateVerdictOf([run("pull_request", "completed", "success", "2026-10-27T10:00:00Z")])).toBe("none");
    expect(gateVerdictOf([])).toBe("none");
    expect(gateVerdictOf(undefined as never)).toBe("none");
  });

  it("⛔ the NEWEST run decides, in either direction", () => {
    const green = run("push", "completed", "success", "2026-10-27T10:00:00Z");
    const red = run("workflow_dispatch", "completed", "failure", "2026-10-27T11:00:00Z");
    expect(gateVerdictOf([green, red])).toBe("failed");
    expect(gateVerdictOf([red, { ...green, created_at: "2026-10-27T12:00:00Z" }])).toBe("passed");
    expect(gateVerdictOf([green, run("push", "queued", null, "2026-10-27T13:00:00Z")])).toBe("pending");
  });
});
