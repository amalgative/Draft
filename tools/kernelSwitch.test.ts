import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  KERNEL,
  PUBLIC_URL,
  dropKernelExemption,
  gitUrlOf,
  inspectTarget,
  kernelFilesDraftReads,
  lockChangesBeyondKernel,
  lockKernelRefusal,
  parseArgs,
  rewritePin,
  targetPackageRefusal,
} from "./kernelSwitch.mjs";

/**
 * `tools/kernelSwitch.mjs` — moves the kernel pin to the public repository (2026-10-18).
 *
 * ⚠ Each refusal is driven both ways: it FIRES on a planted case, and the same shape
 * is ACCEPTED when it is right. A refusal that only ever refuses is a gate that is
 * permanently shut, and it passes every "it refuses" test there is.
 *
 * ⚠ The edits are run over the REAL `package.json`, `package-lock.json` and
 * `tools/notices.config.json`, in memory: the switch is a one-off over exactly those
 * files, and a fixture would prove the edit on a shape they may not have.
 */

const SHA = "a".repeat(40);
const real = (p: string) => readFileSync(p, "utf8");
const changedLines = (a: string, b: string) => {
  const x = a.split("\n");
  const y = b.split("\n");
  // Lines removed and added, as multisets, which is what a reader of the diff sees.
  const count = (l: string[]) => l.reduce((m, s) => m.set(s, (m.get(s) ?? 0) + 1), new Map<string, number>());
  const cx = count(x);
  const cy = count(y);
  const gone = [...cx].flatMap(([s, n]) => Array(Math.max(0, n - (cy.get(s) ?? 0))).fill(s));
  const came = [...cy].flatMap(([s, n]) => Array(Math.max(0, n - (cx.get(s) ?? 0))).fill(s));
  return { gone, came };
};

describe("arguments", () => {
  it("takes a full sha and defaults to the public address", () => {
    const o = parseArgs(["--sha", SHA]);
    expect(o.problems).toEqual([]);
    expect(o.url).toBe(PUBLIC_URL);
    expect(PUBLIC_URL).toBe("git+https://github.com/amalgative/GeoK.git");
  });

  it.each([
    [[], /name the first public commit/],
    [["--sha", "abc1234"], /full 40-character/],
    [["--sha", SHA.toUpperCase()], /full 40-character/],
    [["--sha", SHA, "--url", "https://github.com/x/y.git"], /git\+https/],
    [["--sha", SHA, "--dry-run", "--regenerate"], /contradict/],
    [["--sha", SHA, "--force"], /unknown argument/],
  ])("⛔ refuses %j", (argv, why) => {
    expect(parseArgs(argv).problems.join("; ")).toMatch(why);
  });

  it("strips npm's git+ prefix for git itself", () => {
    expect(gitUrlOf("git+file:///x/y")).toBe("file:///x/y");
    expect(gitUrlOf(PUBLIC_URL)).toBe("https://github.com/amalgative/GeoK.git");
  });
});

describe("⛔ the target's package.json", () => {
  const ok = { name: KERNEL, license: "Apache-2.0", version: "0.0.2" };
  it("ACCEPTS the kernel under Apache-2.0 — the control", () => {
    expect(targetPackageRefusal(ok)).toBeNull();
  });
  it("⛔⛔ REFUSES the kernel under its own terms: the exemption is still owed then", () => {
    expect(targetPackageRefusal({ ...ok, license: "LicenseRef-Amalgative-Proprietary" })).toMatch(/not "Apache-2.0"/);
  });
  it("⛔ REFUSES a kernel that declares no licence, or another public one", () => {
    expect(targetPackageRefusal({ ...ok, license: undefined })).toMatch(/null/);
    expect(targetPackageRefusal({ ...ok, license: "MIT" })).toMatch(/"MIT"/);
  });
  it("⛔ REFUSES another package, and an unreadable one", () => {
    expect(targetPackageRefusal({ ...ok, name: "geometry-kernel" })).toMatch(/names "geometry-kernel"/);
    expect(targetPackageRefusal(null)).toMatch(/no readable package.json/);
  });
});

describe("package.json — the pin line and nothing else", () => {
  it("rewrites the real package.json's kernel line, and only that line", () => {
    const text = real("package.json");
    const { text: next, old } = rewritePin(text, PUBLIC_URL, SHA);
    expect(JSON.parse(next).dependencies[KERNEL]).toBe(`${PUBLIC_URL}#${SHA}`);
    expect(old).toBe(JSON.parse(text).dependencies[KERNEL]);
    const { gone, came } = changedLines(text, next);
    expect(gone).toHaveLength(1);
    expect(came).toEqual([`    "${KERNEL}": "${PUBLIC_URL}#${SHA}",`]);
  });

  it("⛔ refuses a package.json without the kernel", () => {
    expect(() => rewritePin('{"dependencies":{}}', PUBLIC_URL, SHA)).toThrow(/no @amalgative\/geometry-kernel/);
  });
});

describe("⛔ the lock — the kernel's entry and nothing else", () => {
  const before = JSON.parse(real("package-lock.json"));
  const switched = () => {
    const after = JSON.parse(JSON.stringify(before));
    after.packages[""].dependencies[KERNEL] = `${PUBLIC_URL}#${SHA}`;
    after.packages[`node_modules/${KERNEL}`] = {
      version: "0.0.2",
      resolved: `git+ssh://git@github.com/amalgative/GeoK.git#${SHA}`,
      integrity: "sha512-x",
      license: "Apache-2.0",
    };
    return after;
  };

  it("ACCEPTS a lock that changed only the kernel — the control", () => {
    expect(lockChangesBeyondKernel(before, switched())).toEqual([]);
    expect(lockKernelRefusal(switched(), PUBLIC_URL, SHA)).toBeNull();
  });

  it("⛔⛔ names any other package that moved", () => {
    const after = switched();
    const other = Object.keys(after.packages).find((k) => k.startsWith("node_modules/") && !k.includes(KERNEL))!;
    after.packages[other].version = "999.0.0";
    expect(lockChangesBeyondKernel(before, after)).toEqual([`packages › ${other} › version: changed`]);
  });

  it("⛔ names an added package and a changed root field", () => {
    const after = switched();
    after.packages["node_modules/brand-new"] = { version: "1.0.0" };
    after.packages[""].version = "9.9.9";
    expect(lockChangesBeyondKernel(before, after).sort()).toEqual(
      ["packages › node_modules/brand-new: added", "packages ›  › version: changed"].sort(),
    );
  });

  it("⛔ refuses a lock that resolved another sha, or recorded another licence", () => {
    const wrongSha = switched();
    wrongSha.packages[`node_modules/${KERNEL}`].resolved = "git+ssh://x#b";
    expect(lockKernelRefusal(wrongSha, PUBLIC_URL, SHA)).toMatch(/not #a{40}/);
    const wrongLicence = switched();
    wrongLicence.packages[`node_modules/${KERNEL}`].license = "LicenseRef-x";
    expect(lockKernelRefusal(wrongLicence, PUBLIC_URL, SHA)).toMatch(/licence/);
  });
});

describe("tools/notices.config.json — the exemption goes, the formatting stays", () => {
  /**
   * ⚠ These hold on the CURRENT config, before the switch. After it they are about a
   * config with nothing to remove, which the last test here covers.
   */
  const text = real("tools/notices.config.json");
  const cfg = JSON.parse(text);
  const hasExemption = Object.keys(cfg.firstParty ?? {}).some((k) => k.startsWith(`${KERNEL}@`));

  /**
   * ⚠ A branch rather than `it.runIf`: the suite's standing rule is ZERO skipped, and
   * after the switch this file must still run, about the switched state.
   */
  it("removes the kernel's entry and the owner it used, and changes nothing else", () => {
    if (!hasExemption) {
      expect(dropKernelExemption(text).text, "after the switch there is nothing left to remove").toBe(text);
      return;
    }
    const out = dropKernelExemption(text);
    const next = JSON.parse(out.text);
    expect(next.firstParty).toEqual({});
    expect(next.firstPartyOwners).toEqual([]);
    expect(out.removed).toEqual(Object.keys(cfg.firstParty));
    expect(out.droppedOwners).toEqual(cfg.firstPartyOwners);
    expect({ ...next, firstParty: cfg.firstParty, firstPartyOwners: cfg.firstPartyOwners }).toEqual(cfg);
    // ⚠ Textual: the hand formatting of every other line survives.
    const { came } = changedLines(text, out.text);
    expect(came).toEqual(['  "firstPartyOwners": [],', '  "firstParty": {},']);
  });

  it("⚠ keeps another first-party entry, and the owner it uses", () => {
    const two = JSON.stringify(
      {
        firstPartyOwners: ["github.com/kernel-owner", "github.com/other-owner"],
        firstParty: {
          [`${KERNEL}@0.0.2`]: { reason: "r", repository: "github.com/kernel-owner/k", read: "d" },
          "other@1.0.0": { reason: "r", repository: "github.com/other-owner/o", read: "d" },
        },
        supply: { "x@1": { text: "t" } },
      },
      null,
      2,
    );
    const out = dropKernelExemption(two);
    const next = JSON.parse(out.text);
    expect(Object.keys(next.firstParty)).toEqual(["other@1.0.0"]);
    expect(next.firstPartyOwners).toEqual(["github.com/other-owner"]);
    expect(next.supply).toEqual({ "x@1": { text: "t" } });
  });

  it("is a no-op on a config with nothing to remove — the state after the switch", () => {
    const done = '{\n  "firstPartyOwners": [],\n  "firstParty": {},\n  "x": 1\n}\n';
    expect(dropKernelExemption(done)).toEqual({ text: done, removed: [], droppedOwners: [] });
  });
});

describe("the kernel files Draft's tests read by path", () => {
  it("are found by scanning, and include the ones named in the plan for the switch", () => {
    const files = kernelFilesDraftReads(".");
    // ⚠ A floor, not a list: the scan exists so that a new reader is found without
    // anybody adding it here.
    for (const f of ["src/step/import.ts", "src/step/surface.ts", "src/nurbs/curve.ts", "src/area/boolean.ts"]) {
      expect(files).toContain(f);
    }
    expect(files.every((f) => /^(src|i18n)\//.test(f))).toBe(true);
  });
});

describe("⛔ the target commit, against a real repository", () => {
  let dir: string;
  let reachable: string;
  let proprietary: string;
  let dangling: string;
  const git = (...args: string[]) => {
    const r = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-C", dir, ...args],
      { encoding: "utf8" },
    );
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}${r.stdout}`);
    return r.stdout.trim();
  };
  const commit = (license: string, version = "0.0.2") => {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: KERNEL, version, license }));
    git("add", "package.json");
    git("commit", "-q", "-m", license);
    return git("rev-parse", "HEAD");
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "kernelSwitch-target-"));
    git("init", "-q", "-b", "main");
    proprietary = commit("LicenseRef-Amalgative-Proprietary");
    reachable = commit("Apache-2.0");
    dangling = commit("Apache-2.0", "0.0.3");
    git("reset", "-q", "--hard", reachable);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const url = () => `git+file://${dir}`;

  it("ACCEPTS a reachable commit under Apache-2.0 — the control", () => {
    const t = inspectTarget(url(), reachable);
    expect(t.refusal).toBeNull();
    expect(t.refs).toEqual(["refs/heads/main"]);
    expect(t.files.has("package.json")).toBe(true);
  });

  it("⛔⛔ REFUSES a reachable commit still under its own terms", () => {
    expect(inspectTarget(url(), proprietary).refusal).toMatch(/LicenseRef-Amalgative-Proprietary/);
  });

  it("⛔⛔ REFUSES a commit no published ref reaches", () => {
    expect(inspectTarget(url(), dangling).refusal).toMatch(/not a commit|no branch or tag/);
  });

  it("⛔ REFUSES a repository that cannot be fetched", () => {
    expect(inspectTarget(`git+file://${dir}-absent`, reachable).refusal).toMatch(/cannot fetch/);
  });
});
