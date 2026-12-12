import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { NOTICES, LICENSE_TEXTS } from "../src/generated/notices";

/**
 * ⛔⛔ **THE COMMITTED NOTICES, NOT A FIXTURE: every component Draft ships carries
 * its licence text.**
 *
 * `notices.checks.test.ts` drives the generator over a tiny tree and proves the
 * RULE (`requireTexts`). It cannot see the real tree — the cargo half needs the
 * build container — so it cannot say whether the file that ships is complete.
 * This reads the file that ships, and the config that produced it:
 *
 * - every notice has a text, unless `noText` names it with a reason;
 * - every `supply` row is the text the notice carries, read from its files now;
 * - every notice marked `supplied` still has the row that supplied it.
 *
 * ⚠ The last is what makes a DELETED supply fail here. Deleting one leaves the
 * generated file as it was — still carrying the text — so a check of the file
 * alone stays green; `notices --check` would catch it only where the container
 * runs. This catches it in the plain suite.
 *
 * ⚠ 60 of 561 notices had no text before 2026-10-13 and nothing failed.
 */
const REPO = resolve(__dirname, "..");
const config = JSON.parse(readFileSync(join(REPO, "tools/notices.config.json"), "utf8")) as {
  supply?: Record<string, { text?: string; textFile?: string | string[]; source?: string; read?: string }>;
  vendored?: Record<string, { source?: string; read?: string }>;
  noText?: Record<string, { reason?: string; read?: string }>;
};
const keyOf = (n: { name: string; version: string }): string => `${n.name}@${n.version}`;
const textOf = (n: { textIndex: number | null }): string | null => (n.textIndex === null ? null : LICENSE_TEXTS[n.textIndex] ?? null);
const filesOf = (f: string | string[] | undefined): string[] => (f === undefined ? [] : Array.isArray(f) ? f : [f]);

describe("⛔⛔ the shipped notices are complete", () => {
  it("⛔ every notice has a licence text, or a noText allowance with a reason", () => {
    const blank = NOTICES.filter((n) => !textOf(n)?.trim() && !config.noText?.[keyOf(n)]).map(keyOf);
    expect(blank, `${blank.length} shipped component(s) have no licence text`).toEqual([]);
    for (const [k, row] of Object.entries(config.noText ?? {})) {
      expect(row.reason && row.read, `noText "${k}" needs a reason and a read date`).toBeTruthy();
    }
  });

  it("⛔ every supply row is the text its notice carries, read from its files as they are now", () => {
    const byKey = new Map(NOTICES.map((n) => [keyOf(n), n]));
    for (const [k, row] of Object.entries(config.supply ?? {})) {
      const n = byKey.get(k);
      expect(n, `supply "${k}" names no shipped notice`).toBeDefined();
      for (const f of filesOf(row.textFile)) expect(existsSync(join(REPO, f)), `supply "${k}": ${f} is missing`).toBe(true);
      const want = row.textFile
        ? filesOf(row.textFile).map((f) => readFileSync(join(REPO, f), "utf8").trim()).join("\n\n")
        : String(row.text).trim();
      expect(textOf(n!), `supply "${k}": the notice's text is not its supply's — regenerate the notices`).toBe(want);
      expect(n!.supplied, `supply "${k}": provenance not carried`).toBe(`${row.source}, read ${row.read}`);
    }
  });

  it("⛔ every notice marked supplied still has the row that supplied it", () => {
    const orphans = NOTICES.filter((n) => n.supplied && !config.supply?.[keyOf(n)] && !config.vendored?.[keyOf(n)]).map(keyOf);
    expect(orphans, "a supplied text with no supply row is a text nobody can check").toEqual([]);
  });

  it("⚠ every file under tools/notices-texts/ is used by some supply — an orphan is a claim about nothing", () => {
    const used = new Set(Object.values(config.supply ?? {}).flatMap((r) => filesOf(r.textFile)));
    const walk = (dir: string): string[] =>
      readdirSync(join(REPO, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`],
      );
    const orphans = walk("tools/notices-texts").filter((f) => !used.has(f));
    expect(orphans).toEqual([]);
  });

  /**
   * ⚠ A crate that VENDORS another component owes that component's notice too.
   * `webview2-com-sys` carries the WebView2 SDK's loader libraries, and a
   * Windows build links `WebView2LoaderStatic.lib` into the executable — so its
   * notice must carry the SDK's licence, not only the crate's MIT. Pinned by
   * content so a version bump that re-supplies only the crate's own licence
   * fails here rather than shipping the SDK unattributed.
   */
  it("⛔ the crate that vendors the WebView2 SDK carries the SDK's licence and notice", () => {
    const sdkDirs = readdirSync(join(REPO, "tools/notices-texts")).filter((d) => d.startsWith("webview2-sdk@"));
    expect(sdkDirs).toHaveLength(1);
    const sdk = ["LICENSE.txt", "NOTICE.txt"].map((f) => readFileSync(join(REPO, "tools/notices-texts", sdkDirs[0], f), "utf8").trim());
    const crates = NOTICES.filter((n) => n.name === "webview2-com-sys");
    expect(crates.length).toBeGreaterThan(0);
    for (const n of crates) for (const part of sdk) expect(textOf(n), `${keyOf(n)} lacks the SDK text`).toContain(part);
  });
});

/**
 * ⛔⛔ **EVERY NOTICE FILE AN INSTALLED PACKAGE SHIPS IS IN ITS NOTICE.**
 *
 * Apache-2.0 §4(d) requires a redistribution carry a work's `NOTICE` file. The
 * generator once took the first of `LICENSE`, `COPYING` or `NOTICE` and stopped,
 * so a package shipping both lost its NOTICE — and every check above stayed
 * green, because each asks whether a text EXISTS, not whether it is complete.
 *
 * So this reads the installed packages themselves, not the generator's reader:
 * for every shipped notice whose installed directory holds a file named
 * `NOTICE…`, that file's first non-blank line must appear in the notice's text.
 *
 * ⚠⚠ **Its own scan, deliberately broader than the generator's.** It takes any
 * top-level file whose name STARTS with `notice`, where the generator takes
 * `NOTICE`, `NOTICE.txt`, `NOTICE-…` and `NOTICE_…`. A `NOTICES.md` would fail
 * here and make somebody look, rather than agree with a reader that skipped it.
 *
 * ⚠ **On 2026-10-18 no installed package shipped one** — 71 npm and 489 cargo
 * directories, measured — so on that tree this asserts nothing about content.
 * The resolution counts are what keep it from passing by finding no
 * directories, and the CONTROL is what shows the comparison can fail. The first
 * package expected to carry one is the geometry kernel, once it is no longer
 * exempt as first-party.
 *
 * ⚠ The cargo half needs the cargo registry, which the build container fills
 * and a fresh CI runner does not have when the suite runs. With no registry it
 * is SKIPPED, by name; with a registry that holds some of the crates and not
 * others it FAILS, because that answers about a different tree.
 */
describe("⛔⛔ a NOTICE file an installed package ships is carried in its notice", () => {
  type Key = { name: string; version: string };
  const firstLine = (body: string): string | null => body.split("\n").map((l) => l.trim()).find(Boolean) ?? null;

  /** `[file, first non-blank line]` for each top-level NOTICE-ish file in `dir`. */
  const noticesIn = (dir: string): [string, string][] =>
    readdirSync(dir)
      .filter((f) => /^notice/i.test(f) && statSync(join(dir, f)).isFile())
      .map((f): [string, string | null] => [f, firstLine(readFileSync(join(dir, f), "utf8"))])
      .filter((p): p is [string, string] => p[1] !== null);

  /** `key: file` for each NOTICE whose first line the notice's text lacks. */
  const missing = (
    notices: readonly (Key & { textIndex: number | null })[],
    dirOf: (n: Key) => string | undefined,
    text: (n: { textIndex: number | null }) => string | null,
  ): string[] =>
    notices.flatMap((n) => {
      const dir = dirOf(n);
      if (!dir) return [];
      return noticesIn(dir)
        .filter(([, line]) => !(text(n) ?? "").includes(line))
        .map(([f]) => `${keyOf(n)}: ${f}`);
    });

  /* npm: every installed package directory, nested trees included. */
  const npmDirs = new Map<string, string>();
  const walk = (nm: string): void => {
    if (!existsSync(nm)) return;
    for (const e of readdirSync(nm)) {
      if (e.startsWith(".")) continue;
      const dirs = e.startsWith("@") ? readdirSync(join(nm, e)).map((s) => join(nm, e, s)) : [join(nm, e)];
      for (const d of dirs) {
        const pj = join(d, "package.json");
        if (existsSync(pj)) {
          const p = JSON.parse(readFileSync(pj, "utf8")) as { name?: string; version?: string };
          if (p.name && p.version && !npmDirs.has(`${p.name}@${p.version}`)) npmDirs.set(`${p.name}@${p.version}`, d);
        }
        walk(join(d, "node_modules"));
      }
    }
  };
  walk(join(REPO, "node_modules"));
  const npm = NOTICES.filter((n) => n.source === "npm");

  /* cargo: the registry's unpacked sources. */
  const registry = join(process.env.CARGO_HOME ?? join(homedir(), ".cargo"), "registry", "src");
  const indexes = existsSync(registry) ? readdirSync(registry).map((i) => join(registry, i)) : [];
  const cargoDir = (n: Key): string | undefined =>
    indexes.map((i) => join(i, `${n.name}-${n.version}`)).find((d) => existsSync(d));
  const cargo = NOTICES.filter((n) => n.source === "cargo");
  const cargoFound = cargo.filter((n) => cargoDir(n)).length;

  /**
   * ⚠ CONTROL. Without it every assertion below is satisfied by a `missing` that
   * returns `[]` unconditionally — which, on a tree with no NOTICE files, is
   * indistinguishable from a correct one.
   */
  it("⚠ CONTROL — a NOTICE whose first line the text lacks is reported; one it contains is not", () => {
    const dir = mkdtempSync(join(tmpdir(), "notice-guard-"));
    try {
      writeFileSync(join(dir, "LICENSE"), "Apache License\n");
      writeFileSync(join(dir, "NOTICE"), "\n\nCopyright 2026 Fixture Holder LLC\nmore\n");
      const n = { name: "fixture", version: "1.0.0", textIndex: 0 };
      const textIs = (t: string) => () => t;
      expect(missing([n], () => dir, textIs("Apache License"))).toEqual(["fixture@1.0.0: NOTICE"]);
      expect(missing([n], () => dir, textIs("Apache License\n\n── NOTICE ──\n\nCopyright 2026 Fixture Holder LLC\nmore"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("⛔ npm: every shipped npm notice resolves to its installed directory, and carries its NOTICE files", () => {
    const unresolved = npm.filter((n) => !npmDirs.has(keyOf(n))).map(keyOf);
    expect(npm.length, "no npm notices — the generated file is not the one this was written for").toBeGreaterThan(0);
    expect(unresolved, "notices for packages that are not installed — run `npm ci`, or the notices are stale").toEqual([]);
    expect(missing(npm, (n) => npmDirs.get(keyOf(n)), textOf), "a shipped package's NOTICE is not in its notice — regenerate the notices").toEqual([]);
  });

  it.skipIf(cargoFound === 0)(
    `⛔ cargo: every shipped crate resolves in the registry, and carries its NOTICE files${cargoFound === 0 ? " (SKIPPED: no cargo registry holding these crates on this machine)" : ""}`,
    () => {
      const unresolved = cargo.filter((n) => !cargoDir(n)).map(keyOf);
      expect(unresolved, `${unresolved.length} of ${cargo.length} crates are not in ${registry} — a different tree from the one the notices describe`).toEqual([]);
      expect(missing(cargo, cargoDir, textOf), "a shipped crate's NOTICE is not in its notice — regenerate the notices").toEqual([]);
    },
  );
});
