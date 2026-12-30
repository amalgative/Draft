import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { FEED_FILE_PATTERN, assetUrl } from "./releaseLayout.mjs";

/**
 * What the update FEEDS and the download LINKS name — driven through the real script.
 *
 * ⛔⛔ **THE WINDOWS FEED COLLAPSED TO ONE KEY, AND A COUNT COULD NOT SEE IT.** Draft's
 * `UPDATABLE` mapped the setup `.exe` and the `.msi` to the one key `windows-x86_64`, so
 * the second file the bundle walk met overwrote the first, and the `-nsis` / `-msi` keys
 * the live feed had carried since 0.6.4 were never written. Found 2026-10-01 publishing
 * 0.6.5, which went out with Redline's copy instead. The dry run said
 * **"2 update target(s)" either way** — so these assert the exact KEY SET and each key's
 * URL, never a number.
 *
 * ⛔ **And an AppImage downloads under a VERSION-LESS name** (decided 2026-10-01): the
 * updater replaces it in place and keeps the name the tester downloaded, so a version in
 * that name is wrong after the first update. The version is dropped in the UPLOAD KEY
 * only; the bundle's local name keeps it, so the stale-leftover guard still works.
 *
 * ⚠ Since 2026-10-27 the keys are GitHub Releases' (`<tag>/<asset>`): a version's assets
 * under `v0.6.6-beta/`, each channel's feed under `feed-<channel>/`.
 */

const SCRIPT = resolve(__dirname, "publish.mjs");
const B = "src-tauri/target/release/bundle";
const P = "Amalgative Draft";

const LINUX = {
  [`appimage/${P}_0.6.6_amd64.AppImage`]: "appimage",
  [`appimage/${P}_0.6.6_amd64.AppImage.sig`]: "appimage-signature",
  [`deb/${P}_0.6.6_amd64.deb`]: "deb",
  [`rpm/${P}-0.6.6-1.x86_64.rpm`]: "rpm",
};
const windows = (exeDir: string, msiDir: string) => ({
  [`${exeDir}/${P}_0.6.6_x64-setup.exe`]: "exe",
  [`${exeDir}/${P}_0.6.6_x64-setup.exe.sig`]: "exe-signature",
  [`${msiDir}/${P}_0.6.6_x64_en-US.msi`]: "msi",
  [`${msiDir}/${P}_0.6.6_x64_en-US.msi.sig`]: "msi-signature",
});

function appRoot(files: Record<string, string>): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "publish-feeds-"));
  // ⚠ No counter: Draft's real version.json is counter-less, so the folder is `0.6.6-beta`.
  writeFileSync(join(root, "version.json"), JSON.stringify({ version: "0.6.6", channel: "beta", releasedOn: "2026-10-02" }));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "amalgative-draft" }));
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(join(root, "src-tauri", "tauri.conf.json"), JSON.stringify({ version: "0.6.6", productName: P }));
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
  for (const [rel, body] of Object.entries(files)) {
    const p = join(root, B, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, body);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

interface Run {
  code: number;
  out: string;
  /** Every key a `would PUT` line names, in order. */
  puts: string[];
  /** feed key → its platforms object, from the dry run's `manifest <key> <json>` lines. */
  feeds: Record<string, Record<string, { signature: string; url: string }>>;
}

function dryRun(root: string, extraEnv: Record<string, string> = {}): Run {
  let code = 0;
  let out: string;
  try {
    out = execFileSync(process.execPath, [SCRIPT, "--dry-run"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      // ⚠ A CI run's own identity is not this fixture's: a dry run never asks GitHub, but
      // the variables are blanked so nothing here depends on where the suite runs.
      env: { ...process.env, GITHUB_REPOSITORY: "", GITHUB_REF_TYPE: "", GITHUB_REF_NAME: "", ...extraEnv },
    });
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    code = err.status ?? -1;
    out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
  }
  const lines = out.split("\n").map((l) => l.trim());
  const puts = lines.filter((l) => l.startsWith("would PUT")).map((l) => l.split(/\s+/)[2]!);
  const feeds: Run["feeds"] = {};
  for (const l of lines.filter((x) => x.startsWith("manifest "))) {
    const [, key, ...json] = l.split(" ");
    feeds[key!] = JSON.parse(json.join(" "));
  }
  return { code, out, puts, feeds };
}

const BASE = "https://github.com/amalgative/Draft/releases/download/v0.6.6-beta";

describe("⛔⛔ the Windows feed carries all three keys", () => {
  /**
   * ⚠⚠ **BOTH DIRECTORY ORDERS.** The defect was "the last upload wins", and which file is
   * last is decided by `readdirSync` order — `msi/` before `nsis/` alphabetically. A test
   * in one order passes for a table that is right only by luck of the walk.
   */
  for (const [label, exeDir, msiDir, exeFirst] of [
    ["the walk meets the .msi first", "nsis", "msi", false],
    ["the walk meets the setup .exe first", "a-nsis", "z-msi", true],
  ] as const) {
    it(`⛔⛔ exactly windows-x86_64, -nsis and -msi — ${label}`, () => {
      const { root, cleanup } = appRoot({ ...LINUX, ...windows(exeDir, msiDir) });
      try {
        const r = dryRun(root);
        expect(r.code, r.out).toBe(0);
        // ⚠ The PRECONDITION, measured rather than assumed: the walk order is the
        // filesystem's, and a label that lies makes this test half of what it claims.
        const exeAt = r.puts.findIndex((k) => k.endsWith("x64-setup.exe"));
        const msiAt = r.puts.findIndex((k) => k.endsWith("en-US.msi"));
        expect(exeAt < msiAt, `upload order was not "${label}":\n${r.puts.join("\n")}`).toBe(exeFirst);
        const win = r.feeds["updates-beta/windows-x86_64.json"];
        expect(win, `no Windows feed written:\n${r.out}`).toBeDefined();
        // ⛔ The KEY SET, not a count.
        expect(Object.keys(win!).sort()).toEqual(["windows-x86_64", "windows-x86_64-msi", "windows-x86_64-nsis"]);
        const exe = `${BASE}/Amalgative-Draft_0.6.6_x64-setup.exe`;
        const msi = `${BASE}/Amalgative-Draft_0.6.6_x64_en-US.msi`;
        // ⛔ The plain key is the setup .exe's — never the MSI's, whatever order.
        expect(win!["windows-x86_64"]).toEqual({ signature: "exe-signature", url: exe });
        expect(win!["windows-x86_64-nsis"]).toEqual({ signature: "exe-signature", url: exe });
        expect(win!["windows-x86_64-msi"]).toEqual({ signature: "msi-signature", url: msi });
      } finally {
        cleanup();
      }
    });
  }

  it("⚠ the Linux feed is exactly linux-x86_64, and every feed is written to the channel", () => {
    const { root, cleanup } = appRoot({ ...LINUX, ...windows("nsis", "msi") });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).toBe(0);
      expect(Object.keys(r.feeds).sort()).toEqual(["updates-beta/linux-x86_64.json", "updates-beta/windows-x86_64.json"]);
      expect(Object.keys(r.feeds["updates-beta/linux-x86_64.json"]!)).toEqual(["linux-x86_64"]);
      // ⛔ Every feed file name is one the old address's redirect forwards (releaseLayout.mjs).
      for (const key of Object.keys(r.feeds)) {
        expect(new RegExp(FEED_FILE_PATTERN).test(key.split("/").pop()!), key).toBe(true);
      }
    } finally {
      cleanup();
    }
  });
});

describe("⛔ an AppImage is uploaded under a version-less name", () => {
  it("⛔⛔ the AppImage and its .sig share one version-less key, and the feed names it", () => {
    const { root, cleanup } = appRoot({ ...LINUX, ...windows("nsis", "msi") });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).toBe(0);
      const appimage = "v0.6.6-beta/Amalgative-Draft_amd64.AppImage";
      expect(r.puts, r.out).toContain(appimage);
      expect(r.puts, r.out).toContain(`${appimage}.sig`);
      expect(r.puts.filter((k) => /\.AppImage/.test(k)), "a versioned AppImage key is still written").toEqual([appimage, `${appimage}.sig`]);
      // The updater's feed names the SAME asset, at its download URL.
      expect(r.feeds["updates-beta/linux-x86_64.json"]!["linux-x86_64"]!.url).toBe(assetUrl("v0.6.6-beta", "Amalgative-Draft_amd64.AppImage"));
      expect(r.feeds["updates-beta/linux-x86_64.json"]!["linux-x86_64"]!.url).toBe(`${BASE}/Amalgative-Draft_amd64.AppImage`);
    } finally {
      cleanup();
    }
  });

  it("⚠ CONTROL — every other artefact keeps its version in its key", () => {
    const { root, cleanup } = appRoot({ ...LINUX, ...windows("nsis", "msi") });
    try {
      const r = dryRun(root);
      for (const tail of ["_0.6.6_amd64.deb", "-0.6.6-1.x86_64.rpm", "_0.6.6_x64-setup.exe", "_0.6.6_x64-setup.exe.sig", "_0.6.6_x64_en-US.msi", "_0.6.6_x64_en-US.msi.sig"]) {
        expect(r.puts, `${tail} lost or changed its name:\n${r.out}`).toContain(`v0.6.6-beta/Amalgative-Draft${tail}`);
      }
    } finally {
      cleanup();
    }
  });

  /**
   * ⚠⚠ The rename is in the KEY only. If the local name lost its version too, the
   * stale-leftover guard — which judges only names that CARRY a version — could not tell
   * an old AppImage from a new one.
   */
  it("⛔ a leftover AppImage from an earlier version is still refused, before anything uploads", () => {
    const { root, cleanup } = appRoot({ ...LINUX, [`appimage/zz ${P}_0.6.5_amd64.AppImage`]: "stale" });
    try {
      const r = dryRun(root);
      expect(r.code, `a leftover 0.6.5 AppImage was accepted:\n${r.out}`).not.toBe(0);
      expect(r.out).toContain("are not version 0.6.6");
      expect(r.puts, r.out).toEqual([]);
    } finally {
      cleanup();
    }
  });
});

/**
 * ⛔ **TWO FILES, ONE NAME ON THE SERVER.** The Windows defect's general form: whichever
 * the walk met second would win, silently. Refused before anything uploads.
 */
describe("⛔ two artefacts may not write one name", () => {
  it("⛔ a hand-copied version-less AppImage beside the built one — one upload key", () => {
    const { root, cleanup } = appRoot({
      ...LINUX,
      "appimage/Amalgative-Draft_amd64.AppImage": "copied by hand",
      "appimage/Amalgative-Draft_amd64.AppImage.sig": "its signature",
    });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).not.toBe(0);
      expect(r.out).toContain("written by more than one artefact");
      expect(r.out).toContain("v0.6.6-beta/Amalgative-Draft_amd64.AppImage");
      expect(r.puts, r.out).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("⛔ a Tauri 1 .AppImage.tar.gz beside a Tauri 2 .AppImage — one manifest key", () => {
    const { root, cleanup } = appRoot({
      ...LINUX,
      [`appimage/${P}_0.6.6_amd64.AppImage.tar.gz`]: "tauri 1 archive",
      [`appimage/${P}_0.6.6_amd64.AppImage.tar.gz.sig`]: "its signature",
    });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).not.toBe(0);
      expect(r.out).toContain('linux-x86_64.json key "linux-x86_64"');
      expect(r.puts, r.out).toEqual([]);
    } finally {
      cleanup();
    }
  });
});

describe("native Tauri 2 macOS bundle and AMED_BUNDLE_DIR", () => {
  it("normalises bare .app.tar.gz using companion .dmg arch and writes darwin-aarch64 feed", () => {
    const { root, cleanup } = appRoot({
      [`dmg/${P}_0.6.6_aarch64.dmg`]: "dmg",
      [`macos/${P}.app.tar.gz`]: "mac-updater",
      [`macos/${P}.app.tar.gz.sig`]: "mac-sig",
    });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).toBe(0);
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_0.6.6_aarch64.dmg");
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_aarch64.app.tar.gz");
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_aarch64.app.tar.gz.sig");
      const mac = r.feeds["updates-beta/darwin-aarch64.json"];
      expect(mac).toBeDefined();
      expect(mac!["darwin-aarch64"]).toEqual({
        signature: "mac-sig",
        url: `${BASE}/Amalgative-Draft_aarch64.app.tar.gz`,
      });
    } finally {
      cleanup();
    }
  });

  it("honours AMED_BUNDLE_DIR when scanning staged release bundles", () => {
    const { root, cleanup } = appRoot({});
    const customStage = join(root, "staged-mac");
    mkdirSync(join(customStage, "dmg"), { recursive: true });
    mkdirSync(join(customStage, "macos"), { recursive: true });
    writeFileSync(join(customStage, `dmg/${P}_0.6.6_aarch64.dmg`), "dmg");
    writeFileSync(join(customStage, `macos/${P}.app.tar.gz`), "mac-updater");
    writeFileSync(join(customStage, `macos/${P}.app.tar.gz.sig`), "mac-sig");
    try {
      const r = dryRun(root, { AMED_BUNDLE_DIR: customStage });
      expect(r.code, r.out).toBe(0);
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_aarch64.app.tar.gz");
      expect(r.feeds["updates-beta/darwin-aarch64.json"]).toBeDefined();
    } finally {
      cleanup();
    }
  });
});

describe("dual-arch Linux (x64 + ARM64, Flatpak + Arch) and Windows ARM64", () => {
  it("writes separate linux-x86_64 and linux-aarch64 feeds and uploads all 10 Linux packages", () => {
    const { root, cleanup } = appRoot({
      [`appimage/${P}_0.6.6_amd64.AppImage`]: "appimage-x64",
      [`appimage/${P}_0.6.6_amd64.AppImage.sig`]: "sig-x64",
      [`appimage/${P}_0.6.6_aarch64.AppImage`]: "appimage-arm64",
      [`appimage/${P}_0.6.6_aarch64.AppImage.sig`]: "sig-arm64",
      "deb/amalgative-draft_0.6.6_amd64.deb": "deb-x64",
      "deb/amalgative-draft_0.6.6_arm64.deb": "deb-arm64",
      "rpm/amalgative-draft-0.6.6-1.x86_64.rpm": "rpm-x64",
      "rpm/amalgative-draft-0.6.6-1.aarch64.rpm": "rpm-arm64",
      "flatpak/Amalgative-Draft-0.6.6-x86_64.flatpak": "fp-x64",
      "flatpak/Amalgative-Draft-0.6.6-aarch64.flatpak": "fp-arm64",
      "arch/amalgative-draft-0.6.6-1-x86_64.pkg.tar.zst": "arch-x64",
      "arch/amalgative-draft-0.6.6-1-aarch64.pkg.tar.zst": "arch-arm64",
    });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).toBe(0);
      expect(r.feeds["updates-beta/linux-x86_64.json"]).toEqual({
        "linux-x86_64": { signature: "sig-x64", url: `${BASE}/Amalgative-Draft_amd64.AppImage` },
      });
      expect(r.feeds["updates-beta/linux-aarch64.json"]).toEqual({
        "linux-aarch64": { signature: "sig-arm64", url: `${BASE}/Amalgative-Draft_aarch64.AppImage` },
      });
      for (const asset of [
        "Amalgative-Draft_amd64.AppImage",
        "Amalgative-Draft_amd64.AppImage.sig",
        "Amalgative-Draft_aarch64.AppImage",
        "Amalgative-Draft_aarch64.AppImage.sig",
        "amalgative-draft_0.6.6_amd64.deb",
        "amalgative-draft_0.6.6_arm64.deb",
        "amalgative-draft-0.6.6-1.x86_64.rpm",
        "amalgative-draft-0.6.6-1.aarch64.rpm",
        "Amalgative-Draft-0.6.6-x86_64.flatpak",
        "Amalgative-Draft-0.6.6-aarch64.flatpak",
        "amalgative-draft-0.6.6-1-x86_64.pkg.tar.zst",
        "amalgative-draft-0.6.6-1-aarch64.pkg.tar.zst",
      ]) {
        expect(r.puts).toContain(`v0.6.6-beta/${asset}`);
      }
    } finally {
      cleanup();
    }
  });

  it("writes separate windows-x86_64 and windows-aarch64 feeds when both Windows arches are staged", () => {
    const { root, cleanup } = appRoot({
      ...windows("nsis", "msi"),
      [`nsis/${P}_0.6.6_arm64-setup.exe`]: "exe-arm64",
      [`nsis/${P}_0.6.6_arm64-setup.exe.sig`]: "sig-arm64",
    });
    try {
      const r = dryRun(root);
      expect(r.code, r.out).toBe(0);
      expect(Object.keys(r.feeds["updates-beta/windows-x86_64.json"] ?? {}).sort()).toEqual([
        "windows-x86_64",
        "windows-x86_64-msi",
        "windows-x86_64-nsis",
      ]);
      expect(r.feeds["updates-beta/windows-aarch64.json"]).toEqual({
        "windows-aarch64": { signature: "sig-arm64", url: `${BASE}/Amalgative-Draft_0.6.6_arm64-setup.exe` },
        "windows-aarch64-nsis": { signature: "sig-arm64", url: `${BASE}/Amalgative-Draft_0.6.6_arm64-setup.exe` },
      });
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_0.6.6_arm64-setup.exe");
      expect(r.puts).toContain("v0.6.6-beta/Amalgative-Draft_0.6.6_arm64-setup.exe.sig");
    } finally {
      cleanup();
    }
  });
});
