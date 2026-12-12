import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * ⛔⛔ **NO REFUSAL AFTER THE FIRST UPLOAD.**
 *
 * A version's assets are immutable (on dl.amalgative.com until 2026-10-27, on its GitHub
 * release since): `publish.mjs` refuses to overwrite one. So a run that uploads artefacts
 * and THEN refuses has stranded them — the assets exist, no feed names them, and the
 * retry hits the tool's own overwrite refusal. The only way on is a version bump: a number
 * burned by an error that shipped nothing.
 *
 * ⚠⚠ **IT HAPPENED TWICE.** 2026-08-29: the `.sig` and overwrite checks sat inside the
 * upload loop; moved up. 2026-10-01, publishing 0.6.5: three more were still below it —
 * a missing `builtOn`, the `--add-platform` refusals, and the platform-loss guard. So a
 * test per guard is not enough; the next guard someone adds is the one with no test. The
 * first half of this file reads the SOURCE for the rule itself, so a new refusal written
 * below the upload loop fails here whatever it is about.
 *
 * ⚠ The driven tests (here, `publish.stale`, `publish.feeds`, `publish.github`) prove
 * each guard refuses with no `would PUT` in front of it. The source scan is what covers
 * every guard, including the ones a dry run cannot reach — those ask GitHub, and a dry
 * run never does (`publish.github` drives them against a stand-in `gh`).
 */

const SCRIPT = resolve(__dirname, "publish.mjs");

/**
 * The source with comments removed. ⚠ `//` only where it STARTS a comment (line start or
 * after whitespace) — a URL in a string (`https://…`) must survive, or a refusal message
 * containing one would vanish from the scan.
 */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("⛔⛔ publish.mjs: every refusal is written before the first upload", () => {
  const src = code(readFileSync(SCRIPT, "utf8"));
  // The first CALL of put — not `async function put(`, whose body is the upload itself.
  const firstPut = src.indexOf("await put(");
  const before = src.slice(0, firstPut);
  const after = src.slice(firstPut);

  /**
   * ⚠⚠ **PROVE THE INSTRUMENT FIRST.** A scan that found no upload, or found it at the
   * top of the file, would pass the assertion below for any source at all.
   */
  it("⚠ the scan finds the upload loop, and the refusals and the overwrite check above it", () => {
    expect(firstPut, "no `await put(` call found — the scan is reading nothing").toBeGreaterThan(0);
    expect(before, "the upload loop is not where the scan thinks").toMatch(/async function put\(/);
    expect(after.trimStart(), "the first upload is not the artefact loop").toMatch(/^await put\(key, readFileSync\(file\)/);
    // Every refusal this file has today, found ABOVE the line. If the scan were blind, these would be 0.
    const refusals = before.match(/process\.exit\(1\)/g) ?? [];
    expect(refusals.length, "too few refusals found above the upload — is the scan reading the file?").toBeGreaterThanOrEqual(15);
    // ⛔ The one guard no dry run reaches: the store is asked BEFORE the first byte.
    expect(before).toMatch(/await exists\(u\.key\)/);
  });

  it("⛔⛔ nothing after the first upload can refuse", () => {
    const late = [...after.matchAll(/process\.exit\(1\)|\brefuse\(|console\.error\(/g)].map((m) => {
      const line = src.slice(0, firstPut + m.index!).split("\n").length;
      return `line ${line} (comment-stripped): ${m[0]}`;
    });
    expect(late, `a refusal after the first upload strands an immutable version folder:\n${late.join("\n")}`).toEqual([]);
  });
});

/* -- the guards no other file drives ---------------------------------------- */

function appRoot(files: Record<string, string>, withVersionTs = true): string {
  const root = mkdtempSync(join(tmpdir(), "publish-ordering-"));
  writeFileSync(join(root, "version.json"), JSON.stringify({ version: "0.6.6", channel: "beta", releasedOn: "2026-10-02" }));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "amalgative-draft" }));
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(join(root, "src-tauri", "tauri.conf.json"), JSON.stringify({ version: "0.6.6", productName: "Amalgative Draft" }));
  if (withVersionTs) {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "version.ts"), `export const VERSION = {\n  builtOn: "2026-10-02",\n} as const;\n`);
  }
  for (const [rel, body] of Object.entries(files)) {
    const p = join(root, "src-tauri/target/release/bundle", rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, body);
  }
  return root;
}

function run(root: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [SCRIPT, "--dry-run"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      // A dry run asks GitHub nothing; a CI run's identity is blanked so it cannot matter.
      env: { ...process.env, GITHUB_REPOSITORY: "", GITHUB_REF_TYPE: "", GITHUB_REF_NAME: "" },
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? -1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}

const LINUX = {
  "appimage/Amalgative Draft_0.6.6_amd64.AppImage": "a",
  "appimage/Amalgative Draft_0.6.6_amd64.AppImage.sig": "stand-in",
  "deb/Amalgative Draft_0.6.6_amd64.deb": "b",
  "rpm/Amalgative Draft-0.6.6-1.x86_64.rpm": "c",
};

describe("⛔ each refusal arrives with no upload in front of it", () => {
  /**
   * ⛔ `builtOn` was read AFTER the upload loop, so a tree with no `src/version.ts`
   * uploaded every artefact and then refused to write the feeds naming them.
   */
  it("⛔ no builtOn (no src/version.ts) refuses before anything is uploaded", () => {
    const root = appRoot(LINUX, false);
    try {
      const { code, out } = run(root);
      expect(code, out).not.toBe(0);
      expect(out).toContain("cannot read builtOn");
      expect(out, "an upload was announced before the refusal").not.toContain("would PUT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a signed artefact that is not an update target refuses before anything is uploaded", () => {
    const root = appRoot({ ...LINUX, "deb/Amalgative Draft_0.6.6_amd64.deb.sig": "signed, but not updatable" });
    try {
      const { code, out } = run(root);
      expect(code, out).not.toBe(0);
      expect(out).toContain("SIGNED but are not update targets");
      expect(out, "an upload was announced before the refusal").not.toContain("would PUT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /** ⚠ The control: the same fixture, complete, uploads — so the two above refuse for their reason. */
  it("⚠ CONTROL — the same tree with src/version.ts and no stray .sig publishes", () => {
    const root = appRoot(LINUX);
    try {
      const { code, out } = run(root);
      expect(code, out).toBe(0);
      expect(out).toContain("would PUT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
