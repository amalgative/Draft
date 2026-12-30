import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { assetUrl } from "./releaseLayout.mjs";

/**
 * `publish.mjs` against GitHub Releases (since 2026-10-27) — driven through the real script
 * with a STAND-IN `gh` first on PATH.
 *
 * ⚠⚠ The other publish tests drive `--dry-run`, which never calls `gh`. Everything a real run
 * asks GitHub — is the tag there, which assets exist, can the release be created — is
 * reached only here. The stand-in keeps a small state file (tags, releases and their assets)
 * and logs every call, so each refusal is proved by WHAT WAS NOT CALLED after it: no
 * `release upload`, no `release create`.
 */

const SCRIPT = resolve(__dirname, "publish.mjs");
const B = "src-tauri/target/release/bundle";
const P = "Amalgative Draft";
const REPO = "amalgative/Draft";

const LINUX = {
  [`appimage/${P}_0.6.6_amd64.AppImage`]: "appimage",
  [`appimage/${P}_0.6.6_amd64.AppImage.sig`]: "appimage-signature",
  [`deb/${P}_0.6.6_amd64.deb`]: "deb",
  [`rpm/${P}-0.6.6-1.x86_64.rpm`]: "rpm",
};

/** The stand-in: `gh api …/git/ref/tags/<t>`, `release view|create|upload`. Anything else exits 9. */
const FAKE_GH = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const file = process.env.FAKE_GH_STATE;
const st = JSON.parse(fs.readFileSync(file, "utf8"));
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(a) + "\n");
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const repoOk = (i) => a[a.indexOf("--repo", i) + 1] === "amalgative/Draft";
if (a[0] === "api") {
  const tag = a[1].split("/git/ref/tags/")[1];
  if (st.tags.includes(tag)) { process.stdout.write("0123abcd\n"); process.exit(0); }
  process.stderr.write("gh: Not Found (HTTP 404)\n"); process.exit(1);
}
if (a[0] === "release" && !repoOk(0)) { process.stderr.write("wrong --repo\n"); process.exit(8); }
if (a[0] === "release" && a[1] === "view") {
  if (st.viewError) { process.stderr.write(st.viewError + "\n"); process.exit(1); }
  const r = st.releases[a[2]];
  if (!r) { process.stderr.write("release not found\n"); process.exit(1); }
  process.stdout.write(r.assets.map((x) => x + "\n").join("")); process.exit(0);
}
if (a[0] === "release" && a[1] === "create") {
  if (st.raceCreate) { st.releases[a[2]] = { assets: [], flags: ["by another job"] }; save(); process.stderr.write("a release with the same tag name already exists\n"); process.exit(1); }
  st.releases[a[2]] = { assets: [], flags: a.filter((x) => x.startsWith("--")) }; save(); process.exit(0);
}
if (a[0] === "release" && a[1] === "upload") {
  const r = st.releases[a[2]];
  const name = path.basename(a[3]);
  if (!r) { process.stderr.write("release not found\n"); process.exit(1); }
  if (r.assets.includes(name) && !a.includes("--clobber")) { process.stderr.write("asset under the same name already exists\n"); process.exit(1); }
  if (!r.assets.includes(name)) r.assets.push(name);
  st.bodies[a[2] + "/" + name] = fs.readFileSync(a[3], "utf8"); save(); process.exit(0);
}
if (a[0] === "release" && a[1] === "download") {
  const pat = a[a.indexOf("--pattern") + 1];
  const body = st.bodies[a[2] + "/" + pat];
  if (body === undefined) { process.stderr.write("asset not found\n"); process.exit(1); }
  process.stdout.write(body); process.exit(0);
}
process.stderr.write("fake gh: unexpected " + a.join(" ") + "\n"); process.exit(9);
`;

interface State {
  tags: string[];
  releases: Record<string, { assets: string[]; flags?: string[] }>;
  bodies: Record<string, string>;
  viewError?: string;
  raceCreate?: boolean;
}

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(files: Record<string, string>, state: Partial<State> = {}) {
  const root = mkdtempSync(join(tmpdir(), "publish-github-"));
  made.push(root);
  writeFileSync(join(root, "version.json"), JSON.stringify({ version: "0.6.6", channel: "beta", releasedOn: "2026-10-02" }));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "amalgative-draft" }));
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(join(root, "src-tauri", "tauri.conf.json"), JSON.stringify({ version: "0.6.6", productName: P }));
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
  for (const [rel, body] of Object.entries(files)) {
    const p = join(root, B, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
  const bin = join(root, ".fake-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const full: State = { tags: ["v0.6.6-beta"], releases: {}, bodies: {}, ...state };
  writeFileSync(join(root, ".fake-gh.json"), JSON.stringify(full));
  return root;
}

function publish(root: string, args: string[] = [], env: Record<string, string> = {}) {
  const log = join(root, ".fake-gh.log");
  writeFileSync(log, "");
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      // ⚠ The stand-in FIRST, and node's own directory for its shebang — no real gh is reachable.
      PATH: `${join(root, ".fake-bin")}:${dirname(process.execPath)}`,
      FAKE_GH_STATE: join(root, ".fake-gh.json"),
      FAKE_GH_LOG: log,
      GITHUB_REPOSITORY: "",
      GITHUB_REF_TYPE: "",
      GITHUB_REF_NAME: "",
      GITHUB_SHA: "",
      ...env,
    },
  });
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]);
  const state = JSON.parse(readFileSync(join(root, ".fake-gh.json"), "utf8")) as State;
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, calls, state };
}

const writes = (calls: string[][]) => calls.filter((c) => c[0] === "release" && (c[1] === "upload" || c[1] === "create"));

describe("⚠ the instrument", () => {
  it("⚠ the stand-in is what runs: a dry run calls it NEVER, a real run does", () => {
    const root = setup(LINUX);
    const dry = publish(root, ["--dry-run"]);
    expect(dry.code, dry.out).toBe(0);
    expect(dry.calls, "a dry run asked GitHub something").toEqual([]);
    const real = publish(root);
    expect(real.code, real.out).toBe(0);
    expect(real.calls.length, "the real run never reached the stand-in").toBeGreaterThan(5);
  });
});

describe("⛔ a real publish, end to end", () => {
  it("⛔⛔ the version's release on its pushed tag, its assets once each, then the feed — replaced", () => {
    const root = setup(LINUX);
    const { code, out, calls, state } = publish(root);
    expect(code, out).toBe(0);

    // The version's release: on the EXISTING tag, a pre-release, never Latest.
    const create = calls.find((c) => c[1] === "create" && c[2] === "v0.6.6-beta")!;
    expect(create, out).toBeDefined();
    expect(create).toEqual(expect.arrayContaining(["--verify-tag", "--prerelease", "--latest=false", "--repo", REPO]));
    // The feed's release: a standing pre-release, created because it was absent.
    const feedCreate = calls.find((c) => c[1] === "create" && c[2] === "updates-beta")!;
    expect(feedCreate, out).toBeDefined();
    expect(feedCreate).toEqual(expect.arrayContaining(["--prerelease", "--latest=false"]));
    expect(feedCreate).not.toContain("--verify-tag");

    expect(state.releases["v0.6.6-beta"]!.assets.sort()).toEqual([
      "Amalgative-Draft-0.6.6-1.x86_64.rpm",
      "Amalgative-Draft_0.6.6_amd64.deb",
      "Amalgative-Draft_amd64.AppImage",
      "Amalgative-Draft_amd64.AppImage.sig",
    ]);
    expect(state.releases["updates-beta"]!.assets).toEqual(["linux-x86_64.json"]);

    // ⛔ Immutable assets are uploaded WITHOUT --clobber; the feed WITH it, and LAST.
    const uploads = calls.filter((c) => c[1] === "upload");
    const feedAt = uploads.findIndex((c) => c[2] === "updates-beta");
    expect(feedAt, "the feed was written before an artefact it names").toBe(uploads.length - 1);
    for (const c of uploads.slice(0, feedAt)) expect(c, c.join(" ")).not.toContain("--clobber");
    expect(uploads[feedAt]).toContain("--clobber");

    // ⛔ The feed names the asset at its download URL, with its own signature.
    const feed = JSON.parse(state.bodies["updates-beta/linux-x86_64.json"]!);
    expect(feed.version).toBe("0.6.6");
    expect(feed.platforms).toEqual({
      "linux-x86_64": { signature: "appimage-signature", url: assetUrl("v0.6.6-beta", "Amalgative-Draft_amd64.AppImage") },
    });
  });

  /**
   * ⚠ Linux and Windows publish from two jobs into one version's release, at about the same
   * time. The second `create` fails because the first job made it; that is not a failure.
   */
  it("⚠ a release another job created first is used, not refused", () => {
    const root = setup(LINUX, { raceCreate: true });
    const { code, out, state } = publish(root);
    expect(code, out).toBe(0);
    expect(state.releases["v0.6.6-beta"]!.assets).toContain("Amalgative-Draft_amd64.AppImage");
  });

  it("⚠ a second platform's run adds its own feed and leaves the first platform's alone", () => {
    const root = setup(
      {
        [`nsis/${P}_0.6.6_x64-setup.exe`]: "exe",
        [`nsis/${P}_0.6.6_x64-setup.exe.sig`]: "exe-signature",
        [`msi/${P}_0.6.6_x64_en-US.msi`]: "msi",
        [`msi/${P}_0.6.6_x64_en-US.msi.sig`]: "msi-signature",
      },
      {
        releases: {
          "v0.6.6-beta": { assets: ["Amalgative-Draft_amd64.AppImage", "Amalgative-Draft_amd64.AppImage.sig"] },
          "updates-beta": { assets: ["linux-x86_64.json"] },
        },
      },
    );
    const { code, out, calls, state } = publish(root);
    expect(code, out).toBe(0);
    expect(calls.filter((c) => c[1] === "create"), "an existing release was created again").toEqual([]);
    expect(state.releases["updates-beta"]!.assets.sort()).toEqual(["linux-x86_64.json", "windows-x86_64.json"]);
    expect(Object.keys(state.bodies), "the Linux feed was rewritten by the Windows run").not.toContain("updates-beta/linux-x86_64.json");
  });
});

describe("⛔ every GitHub-side refusal comes before any write", () => {
  it("⛔ the tag is not on the public repository — nothing is created or uploaded", () => {
    const root = setup(LINUX, { tags: [] });
    const { code, out, calls } = publish(root);
    expect(code, out).not.toBe(0);
    expect(out).toContain("the tag v0.6.6-beta is not on amalgative/Draft");
    expect(writes(calls)).toEqual([]);
  });

  it("⛔⛔ an asset of this version already exists — immutable, so nothing is uploaded", () => {
    const root = setup(LINUX, { releases: { "v0.6.6-beta": { assets: ["Amalgative-Draft_0.6.6_amd64.deb"] } } });
    const { code, out, calls } = publish(root);
    expect(code, out).not.toBe(0);
    expect(out).toContain("1 asset(s) already exist");
    expect(out).toContain("v0.6.6-beta/Amalgative-Draft_0.6.6_amd64.deb");
    expect(writes(calls)).toEqual([]);
  });

  it("⛔ a signature already there counts too", () => {
    const root = setup(LINUX, { releases: { "v0.6.6-beta": { assets: ["Amalgative-Draft_amd64.AppImage.sig"] } } });
    const { code, out, calls } = publish(root);
    expect(code, out).not.toBe(0);
    expect(out).toContain("v0.6.6-beta/Amalgative-Draft_amd64.AppImage.sig");
    expect(writes(calls)).toEqual([]);
  });

  /** ⛔ "Cannot tell" is not "nothing there": a false "no" overwrites a released file. */
  it("⛔ GitHub cannot be asked which assets exist — refused, not read as none", () => {
    const root = setup(LINUX, { viewError: "HTTP 502: Bad Gateway" });
    const { code, out, calls } = publish(root);
    expect(code, out).not.toBe(0);
    expect(out).toContain("HTTP 502");
    expect(writes(calls)).toEqual([]);
  });

  it("⛔ a CI run of another repository (a fork) refuses before asking GitHub anything", () => {
    const root = setup(LINUX);
    const { code, out, calls } = publish(root, [], { GITHUB_REPOSITORY: "someone/Draft" });
    expect(code, out).not.toBe(0);
    expect(out).toContain("belongs to someone/Draft");
    expect(calls).toEqual([]);
  });

  it("⛔ a tag push whose tag is not this version refuses before asking GitHub anything", () => {
    const root = setup(LINUX);
    const { code, out, calls } = publish(root, [], { GITHUB_REPOSITORY: REPO, GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v0.6.7-beta" });
    expect(code, out).not.toBe(0);
    expect(out).toContain("this run is for the tag v0.6.7-beta");
    expect(calls).toEqual([]);
  });

  it("⚠ CONTROL — the same CI identity, on the right tag, publishes", () => {
    const root = setup(LINUX);
    const { code, out } = publish(root, [], { GITHUB_REPOSITORY: REPO, GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v0.6.6-beta" });
    expect(code, out).toBe(0);
  });

  it("⚠ AMDR_SKIP_IF_ALL_PUBLISHED=1 skips cleanly when EVERY asset of this platform is already published", () => {
    const root = setup(LINUX, {
      releases: {
        "v0.6.6-beta": {
          assets: [
            "Amalgative-Draft-0.6.6-1.x86_64.rpm",
            "Amalgative-Draft_0.6.6_amd64.deb",
            "Amalgative-Draft_amd64.AppImage",
            "Amalgative-Draft_amd64.AppImage.sig",
          ],
        },
      },
    });
    const { code, out, calls } = publish(root, [], { AMDR_SKIP_IF_ALL_PUBLISHED: "1" });
    expect(code, out).toBe(0);
    expect(out).toContain("already published on v0.6.6-beta");
    expect(writes(calls)).toEqual([]);
  });

  it("⛔ AMDR_SKIP_IF_ALL_PUBLISHED=1 still refuses a PARTIAL collision (half-written release)", () => {
    const root = setup(LINUX, {
      releases: { "v0.6.6-beta": { assets: ["Amalgative-Draft_0.6.6_amd64.deb"] } },
    });
    const { code, out, calls } = publish(root, [], { AMDR_SKIP_IF_ALL_PUBLISHED: "1" });
    expect(code, out).not.toBe(0);
    expect(out).toContain("1 asset(s) already exist");
    expect(writes(calls)).toEqual([]);
  });

  it("⛔ feed monotonicity guard refuses to downgrade an update feed from a newer semver", () => {
    const newerJson = JSON.stringify({ version: "0.6.7", platforms: { "linux-x86_64": { url: "https://example/0.6.7" } } });
    const root = setup(LINUX, {
      releases: { "updates-beta": { assets: ["linux-x86_64.json"] } },
      bodies: { "updates-beta/linux-x86_64.json": newerJson },
    });
    const { code, out, state } = publish(root);
    expect(code, out).toBe(0);
    expect(out).toContain("keeping updates-beta/linux-x86_64.json at newer version 0.6.7");
    expect(state.releases["v0.6.6-beta"]!.assets).toContain("Amalgative-Draft_amd64.AppImage");
    expect(state.bodies["updates-beta/linux-x86_64.json"]).toBe(newerJson);
  });
});

describe("⛔ refusals a dry run makes too", () => {
  it("⛔ a name GitHub would change is refused before anything is uploaded", () => {
    const root = setup({ ...LINUX, [`deb/${P}_0.6.6_amd64 (copy).deb`]: "a second deb" });
    const { code, out, calls } = publish(root, ["--dry-run"]);
    expect(code, out).not.toBe(0);
    expect(out).toContain("would be changed by GitHub on upload");
    expect(out).toContain("Amalgative-Draft_0.6.6_amd64-(copy).deb");
    expect(out).not.toContain("would PUT");
    expect(calls).toEqual([]);
  });

  it("⛔ an unknown argument is refused — a misspelt --dry-run must not be a real publish", () => {
    for (const args of [["--dry-rn"], ["--add-platform", "macos"], ["--drop-platform", "macos"]]) {
      const root = setup(LINUX);
      const { code, out, calls } = publish(root, args);
      expect(code, `${args.join(" ")}\n${out}`).not.toBe(0);
      expect(out).toContain("unknown argument");
      expect(calls).toEqual([]);
      expect(existsSync(join(root, B))).toBe(true);
    }
  });
});
