import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { PRIVATE_ACCOUNTS, wordHits } from "../src/testing/publicGuards.ts";

/**
 * The rules the public repository's workflows must keep (ruled 2026-10-27: the public
 * repository is CI's home, and `.github` is published with the snapshot).
 *
 * ⛔⛔ The one that matters most: **a workflow a pull request runs reads no secret.** A pull
 * request from a fork gets none, so a check that needed one would be red on every outside
 * contribution — and one that READ one on `pull_request_target` would hand it to the fork's
 * code. The signing key is read only by the build workflows, which a tag or a person starts.
 *
 * ⚠ No YAML library is a dependency, so `parse` below reads the subset these files use
 * (mappings, block and flow sequences, `|` and `>-` scalars, full-line comments). The
 * instrument is proved first: it must find every workflow's triggers and jobs, or every rule
 * below would pass over nothing.
 */

const DIR = resolve(__dirname, "../.github/workflows");
const FILES = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).sort();
const text = (f: string) => readFileSync(join(DIR, f), "utf8");

/* -- a reader for the YAML these files are written in ---------------------------- */

type Y = string | number | boolean | null | Y[] | { [k: string]: Y };
interface Line {
  indent: number;
  text: string;
}

function scalar(s: string): Y {
  const t = s.trim();
  if (t.startsWith("[") && t.endsWith("]")) {
    const inner = t.slice(1, -1).trim();
    return inner ? inner.split(",").map((x) => scalar(x)) : [];
  }
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  if (t === "true" || t === "false") return t === "true";
  if (t === "" || t === "~" || t === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function parse(src: string): Y {
  const ls: Line[] = src
    .split("\n")
    .map((raw) => ({ indent: raw.length - raw.trimStart().length, text: raw.trim() }))
    .filter((l) => l.text && !l.text.startsWith("#"));
  let i = 0;
  const block = (indent: number): Y => (ls[i]!.text.startsWith("-") ? seq(indent) : map(indent));
  const value = (rest: string | undefined, indent: number): Y => {
    if (rest === undefined || rest === "") return i < ls.length && ls[i]!.indent > indent ? block(ls[i]!.indent) : null;
    if (/^[|>][-+]?$/.test(rest)) {
      const body: string[] = [];
      while (i < ls.length && ls[i]!.indent > indent) body.push(ls[i++]!.text);
      return body.join(rest.startsWith(">") ? " " : "\n");
    }
    return scalar(rest);
  };
  function map(indent: number): Y {
    const o: { [k: string]: Y } = {};
    while (i < ls.length && ls[i]!.indent === indent && !ls[i]!.text.startsWith("- ") && ls[i]!.text !== "-") {
      const m = /^([^:]+?):(?:\s+(.*))?$/.exec(ls[i]!.text);
      if (!m) throw new Error(`cannot read line: ${ls[i]!.text}`);
      i++;
      o[m[1]!.replace(/^["']|["']$/g, "")] = value(m[2], indent);
    }
    return o;
  }
  function seq(indent: number): Y {
    const a: Y[] = [];
    while (i < ls.length && ls[i]!.indent === indent && (ls[i]!.text.startsWith("- ") || ls[i]!.text === "-")) {
      const rest = ls[i]!.text.slice(1).trim();
      if (rest === "") {
        i++;
        a.push(block(ls[i]!.indent));
      } else if (/^[A-Za-z_][\w-]*:(\s|$)/.test(rest)) {
        ls[i] = { indent: indent + 2, text: rest };
        a.push(map(indent + 2));
      } else {
        i++;
        a.push(scalar(rest));
      }
    }
    return a;
  }
  return block(0);
}

/* -- the parsed workflows --------------------------------------------------------- */

type Step = { uses?: string; run?: string; name?: string; with?: Record<string, Y>; env?: Record<string, Y>; if?: string };
type Job = { if?: string; needs?: string | string[]; permissions?: Record<string, string>; steps?: Step[]; [k: string]: Y | undefined };
type Workflow = { name: string; on: Record<string, Y>; permissions?: Record<string, string>; jobs: Record<string, Job> };

const WF: Record<string, Workflow> = Object.fromEntries(FILES.map((f) => [f, parse(text(f)) as unknown as Workflow]));
const jobsOf = (f: string) => Object.entries(WF[f]!.jobs);
const stepsOf = (f: string) => jobsOf(f).flatMap(([, j]) => j.steps ?? []);
/** The text a job's expressions and scripts can see — comments are not code. */
const code = (f: string) =>
  text(f)
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

/** The workflows a pull request runs. */
const PR_TRIGGERS = ["pull_request", "pull_request_target"];
const runsOnPullRequest = (f: string) => PR_TRIGGERS.some((t) => t in (WF[f]!.on ?? {}));

describe("⚠ the instrument reads every workflow whole", () => {
  it("⚠ the five workflows, each with its triggers and jobs", () => {
    expect(FILES).toEqual(["gate.yml", "linux.yml", "macos.yml", "web-deploy.yml", "windows.yml"]);
    for (const f of FILES) {
      expect(Object.keys(WF[f]!.on ?? {}).length, `${f}: no triggers read`).toBeGreaterThan(0);
      expect(jobsOf(f).length, `${f}: no jobs read`).toBeGreaterThan(0);
      for (const [name, job] of jobsOf(f)) expect((job.steps ?? []).length, `${f} ${name}: no steps read`).toBeGreaterThan(0);
    }
  });

  it("⚠ CONTROL — the reader reads what a planted file says", () => {
    const y = parse(
      [
        "on:",
        "  push:",
        '    tags: ["v*"]',
        "  pull_request:",
        "jobs:",
        "  a:",
        "    if: >-",
        "      x &&",
        "      y",
        "    steps:",
        "      - uses: actions/checkout@v5",
        "        with:",
        "          ref: main",
        "      - run: |",
        "          echo ${{ secrets.X }}",
      ].join("\n"),
    ) as unknown as Workflow;
    expect(Object.keys(y.on)).toEqual(["push", "pull_request"]);
    expect((y.on.push as Record<string, Y>).tags).toEqual(["v*"]);
    expect(y.jobs.a!.if).toBe("x && y");
    expect(y.jobs.a!.steps).toEqual([{ uses: "actions/checkout@v5", with: { ref: "main" } }, { run: "echo ${{ secrets.X }}" }]);
  });
});

describe("⛔ triggers — the 2026-10-27 ruling", () => {
  it("⛔ the gate runs on every push to main, every pull request, and by hand", () => {
    expect(WF["gate.yml"]!.on).toEqual({ push: { branches: ["main"] }, pull_request: null, workflow_dispatch: null });
  });

  it("⛔ the signed builds run by hand and on a release tag — never on a pull request or a branch push", () => {
    for (const f of ["linux.yml", "macos.yml", "windows.yml"]) {
      const on = WF[f]!.on;
      expect(Object.keys(on).sort(), f).toEqual(["push", "workflow_dispatch"]);
      expect(on.push, f).toEqual({ tags: ["v*"] });
    }
  });

  it("⛔ the web deploy follows a completed gate on main, or a person", () => {
    expect(WF["web-deploy.yml"]!.on).toEqual({
      workflow_run: { workflows: ["gate"], types: ["completed"], branches: ["main"] },
      workflow_dispatch: null,
    });
  });
});

describe("⛔⛔ secrets", () => {
  it("⛔⛔ no workflow a pull request runs reads a secret — a fork's pull request gets none", () => {
    const pr = FILES.filter(runsOnPullRequest);
    expect(pr, "the gate is the workflow pull requests run").toEqual(["gate.yml"]);
    for (const f of pr) expect(code(f).match(/secrets\.[A-Za-z_]+/g) ?? [], f).toEqual([]);
  });

  it("⛔ no workflow uses pull_request_target, which runs a fork's code WITH the secrets", () => {
    for (const f of FILES) expect(Object.keys(WF[f]!.on), f).not.toContain("pull_request_target");
  });

  it("⛔ the only secrets read are the signing key, its password and the optional log token", () => {
    const read = new Set(FILES.flatMap((f) => [...code(f).matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]!)));
    expect([...read].sort()).toEqual(["RUNTIME_LOG_TOKEN", "TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"]);
  });
});

describe("⛔ nothing private-only is published", () => {
  /**
   * ⚠ The old workflows read the private kernel with a deploy key and uploaded the site to a
   * shared host over SSH. Neither may come back: the kernel is public when this is, and the
   * site is on GitHub Pages. Comments included — a published file names no private service.
   */
  it("⛔ no deploy key, no old host, no SSH upload, no private download server", () => {
    for (const f of FILES) {
      const t = text(f);
      for (const word of [/KERNEL_DEPLOY_KEY/, /dreamhost/i, /dream\.io/i, /dl\.amalgative\.com/, /ssh-keyscan/, /insteadOf/, /rsync/, /\.ssh\//]) {
        expect(t, `${f} holds ${word}`).not.toMatch(word);
      }
    }
  });

  it("⛔ the private repositories' account is named nowhere (compared by hash)", () => {
    for (const f of FILES) expect(wordHits(text(f), PRIVATE_ACCOUNTS), f).toEqual([]);
  });

  it("⚠ VACUITY — there is an account to look for (it is hashed, so it cannot be planted here)", () => {
    const planted = [...PRIVATE_ACCOUNTS].length;
    expect(planted, "no private account is listed, so the check above guards nothing").toBeGreaterThan(0);
  });
});

describe("⛔ least privilege, and only where it is meant to run", () => {
  it("⛔ every workflow's default token reads the repository and nothing more", () => {
    for (const f of FILES) expect(WF[f]!.permissions, f).toEqual({ contents: "read" });
  });

  it("⛔ a write token only in the jobs that publish: the release publish jobs and the Pages deploy", () => {
    const writers: string[] = [];
    for (const f of FILES) {
      for (const [name, job] of jobsOf(f)) {
        const p = job.permissions ?? {};
        if (Object.values(p).includes("write")) writers.push(`${f}:${name} ${JSON.stringify(p)}`);
      }
    }
    expect(writers.sort()).toEqual([
      'linux.yml:publish {"contents":"write","actions":"read"}',
      'macos.yml:publish {"contents":"write","actions":"read"}',
      'web-deploy.yml:deploy {"pages":"write","id-token":"write"}',
      'windows.yml:publish {"contents":"write","actions":"read"}',
    ]);
  });

  it("⛔ no checkout leaves its token on disk for `npm ci` to find", () => {
    const checkouts = FILES.flatMap((f) => stepsOf(f).filter((s) => String(s.uses ?? "").startsWith("actions/checkout@")).map((s) => [f, s] as const));
    expect(checkouts.length).toBeGreaterThanOrEqual(6);
    for (const [f, s] of checkouts) expect(s.with?.["persist-credentials"], f).toBe(false);
  });

  /**
   * ⛔ The private repository keeps these files, and there a push, a tag (release.mjs pushes
   * its tags there) or a gate completion must start NOTHING that costs paid minutes or
   * publishes. Every job is guarded on the repository, or needs a job that is.
   */
  it("⛔ every job runs unasked only in amalgative/Draft", () => {
    for (const f of FILES) {
      const jobs = WF[f]!.jobs;
      const guarded = (name: string): boolean => {
        const j = jobs[name]!;
        if (String(j.if ?? "").includes("github.repository == 'amalgative/Draft'")) return true;
        const needs = j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs];
        return needs.length > 0 && needs.every((n) => guarded(String(n)));
      };
      for (const name of Object.keys(jobs)) expect(guarded(name), `${f}: ${name}`).toBe(true);
    }
  });

  it("⚠ actions are pinned to a major version, never to a branch", () => {
    const uses = FILES.flatMap((f) => stepsOf(f).map((s) => s.uses).filter(Boolean) as string[]);
    expect(uses.length).toBeGreaterThan(10);
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@v\d+$/);
  });
});

describe("⛔ what each workflow runs", () => {
  it("⛔ the gate runs `npm run gate` complete — no --allow-incomplete", () => {
    const runs = stepsOf("gate.yml").map((s) => String(s.run ?? ""));
    expect(runs).toContain("npm run gate");
    expect(code("gate.yml")).not.toMatch(/allow-incomplete/);
  });

  it("⛔ the kernel pin is checked BEFORE npm ci in every job that installs", () => {
    for (const f of FILES) {
      for (const [name, job] of jobsOf(f)) {
        const runs = (job.steps ?? []).map((s) => String(s.run ?? ""));
        const install = runs.findIndex((r) => /\bnpm ci\b/.test(r));
        if (install < 0) continue;
        const pin = runs.findIndex((r) => r.includes("tools/ciChecks.mjs kernel-public"));
        expect(pin, `${f}:${name} installs without checking the pin first`).toBeGreaterThanOrEqual(0);
        expect(pin, `${f}:${name}`).toBeLessThan(install);
      }
    }
  });

  it("⛔⛔ a release publishes only on its tag, never for a build of another ref, and only after the gate passed", () => {
    for (const f of ["linux.yml", "macos.yml", "windows.yml"]) {
      const pub = WF[f]!.jobs.publish!;
      expect(pub.needs, f).toBe("build");
      expect(pub.if, f).toBe("github.repository == 'amalgative/Draft' && github.ref_type == 'tag' && !inputs.ref");
      const runs = (pub.steps ?? []).map((s) => String(s.run ?? ""));
      const gate = runs.findIndex((r) => r.includes('tools/ciChecks.mjs gate-passed "$GITHUB_SHA"'));
      const publish = runs.findIndex((r) => r === "node tools/publish.mjs");
      expect(gate, f).toBeGreaterThanOrEqual(0);
      expect(publish, f).toBeGreaterThan(gate);
      // It installs nothing: the write token never meets a dependency's install script.
      expect(runs.filter((r) => /\bnpm (ci|install)\b/.test(r)), f).toEqual([]);
    }
  });

  it("⛔ the build jobs never publish — only their publish job does", () => {
    for (const f of ["linux.yml", "macos.yml", "windows.yml"]) {
      const runs = (WF[f]!.jobs.build!.steps ?? []).map((s) => String(s.run ?? ""));
      expect(runs.filter((r) => r.includes("tools/publish.mjs")), f).toEqual([]);
    }
  });

  it("⛔ the web deploy builds the gated commit and uploads to Pages, and a hand run asks the gate", () => {
    const build = WF["web-deploy.yml"]!.jobs.build!;
    const checkout = (build.steps ?? []).find((s) => String(s.uses ?? "").startsWith("actions/checkout@"))!;
    expect(checkout.with?.ref).toBe("${{ github.event.workflow_run.head_sha || github.sha }}");
    expect(String(build.if)).toContain("github.event.workflow_run.conclusion == 'success'");
    const gate = (build.steps ?? []).find((s) => String(s.run ?? "").includes("ciChecks.mjs gate-passed"))!;
    expect(gate.if).toBe("github.event_name == 'workflow_dispatch'");
    expect((build.steps ?? []).map((s) => s.uses)).toContain("actions/upload-pages-artifact@v3");
    expect((WF["web-deploy.yml"]!.jobs.deploy!.steps ?? []).map((s) => s.uses)).toEqual(["actions/deploy-pages@v4"]);
  });
});
