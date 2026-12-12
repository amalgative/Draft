import { afterAll, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * ⛔⛔ **The Redline drift gates judge Redline's PUSHED state, not its checkout** —
 * proved by running the real `plotDrift` and `chooserDrift` against a fixture Redline
 * (through their `AMDR_REDLINE_ROOT` override) whose working tree and `origin/main`
 * DISAGREE.
 *
 * ⚠ A source scan cannot prove this: `tools/siblingFetch.test.ts` checks each reader
 * mentions its ref, and a mutant that put `plotDrift` back on the working tree while
 * keeping `HUB_REF` elsewhere in the file SURVIVED it (2026-10-18). Fetching moves the
 * ref and never the tree, so a gate reading the tree is exactly as stale as before the
 * fetch existed. Only the behaviour can tell the two apart.
 *
 * ⚠ `ipc/printDrift` and `net/versionDrift` have no root override, so they are held by
 * the source scan alone — the weaker guard, stated rather than hidden.
 */

const ROOT = resolve(__dirname, "..");
const COMMON = join(ROOT, "src", "ui", "common");
const VITEST = join(ROOT, "node_modules", ".bin", "vitest");
const base = mkdtempSync(join(tmpdir(), "drift-reads-ref-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=T", ...a], { cwd, encoding: "utf8" }).trim();

/**
 * The files a drift gate has IN FLIGHT — keys of its `export const IN_FLIGHT = { … }`.
 *
 * ⛔ **Found 2026-10-20, by the first landing after this harness was written**
 * (fix/085, `plotHost.ts`). The fixture copied EVERY Draft file into Redline, so a
 * file Draft has in flight arrived there already "ported" — and the record's own test
 * said, correctly, *"Redline has ported plotHost.ts: delete its IN-FLIGHT entry"*,
 * turning the CONTROL red for the whole life of every landing. Redline's real copy of
 * an in-flight file is the OLD bytes, which a fixture cannot reproduce without Redline
 * or the history (CI clones shallow), so the fixture LEAVES IT OUT: the record is then
 * judged as on a bare clone (Draft's side and the clock), and the byte comparison skips
 * it, as it does for an in-flight file anywhere.
 *
 * ⚠ Read from the SOURCE because importing a test file would run its suites here. A
 * key this misses is not silent: the CONTROL below fails naming it.
 */
function inFlightKeys(source: string): string[] {
  const start = source.search(/^export const IN_FLIGHT\b[^\n]*= \{\s*$/m);
  if (start < 0) return [];
  const end = source.indexOf("\n};", start);
  const body = source.slice(start, end < 0 ? undefined : end);
  return [...body.matchAll(/^ {2}"([^"]+)": \{/gm)].map((m) => m[1]!);
}
const IN_FLIGHT_FILES = new Set(
  ["plotDrift.test.ts", "chooserDrift.test.ts"].flatMap((g) => inFlightKeys(readFileSync(join(COMMON, g), "utf8"))),
);

let n = 0;
/**
 * A Redline whose `origin/main` holds Draft's `ui/common/` byte for byte — but for the
 * files Draft has IN FLIGHT, which it leaves out (see `inFlightKeys`).
 */
function fixtureRedline(): string {
  const ws = join(base, `ws${n++}`);
  const bare = join(ws, "redline.git");
  const red = join(ws, "redline");
  mkdirSync(bare, { recursive: true });
  git(bare, "init", "-q", "--bare", "-b", "main");
  mkdirSync(join(red, "src", "ui", "common"), { recursive: true });
  git(red, "init", "-q", "-b", "main");
  for (const f of readdirSync(COMMON)) {
    if (!/\.(ts|tsx)$/.test(f) || f.includes(".test.") || IN_FLIGHT_FILES.has(f)) continue;
    copyFileSync(join(COMMON, f), join(red, "src", "ui", "common", f));
  }
  git(red, "add", "-A");
  git(red, "commit", "-q", "-m", "as Draft has it");
  git(red, "remote", "add", "origin", bare);
  git(red, "push", "-q", "origin", "main");
  return red;
}

const DRIFT = ["src/ui/common/plotDrift.test.ts", "src/ui/common/chooserDrift.test.ts"];
const runDrift = (redline: string) => {
  const r = spawnSync(VITEST, ["run", ...DRIFT], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, AMDR_REDLINE_ROOT: redline },
  });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "") };
};

/** Overwrite one file in Redline's WORKING TREE only. */
const scribble = (red: string, file: string) =>
  writeFileSync(join(red, "src", "ui", "common", file), "// a peer's unpushed edit\n");

describe("⛔⛔ the Redline drift gates read origin/main, not the working tree", () => {
  it(
    "⚠ CONTROL — tree and ref both identical to Draft: green, and NOTHING skipped",
    () => {
      const red = fixtureRedline();
      const g = runDrift(red);
      expect(g.code, g.out).toBe(0);
      // ⚠ A skip would make every case below vacuous: the comparison must have RUN.
      expect(g.out).not.toMatch(/skipped/);
    },
    120_000,
  );

  it(
    "⛔ a DIRTY working tree with an unchanged ref stays green — the tree is a peer's, not what Redline pushed",
    () => {
      const red = fixtureRedline();
      scribble(red, "plotDialogModel.ts");
      scribble(red, "fileDialogAccept.ts");
      const g = runDrift(red);
      expect(g.code, g.out).toBe(0);
      expect(g.out).not.toMatch(/skipped/);
    },
    120_000,
  );

  it(
    "⛔⛔ a PUSHED divergence fails even when the working tree has been put back identical",
    () => {
      const red = fixtureRedline();
      scribble(red, "plotStamp.ts");
      scribble(red, "chooserZoom.ts");
      git(red, "commit", "-q", "-am", "diverge");
      git(red, "push", "-q", "origin", "main");
      git(red, "reset", "-q", "--hard", "HEAD~1");
      const g = runDrift(red);
      expect(g.code, g.out).not.toBe(0);
      expect(g.out).toContain("plotStamp.ts");
      expect(g.out).toContain("chooserZoom.ts");
    },
    120_000,
  );
});

describe("the fixture's reading of the IN-FLIGHT records", () => {
  it("finds every key of a record in the gates' own shape, and nothing in an empty one", () => {
    const two = [
      "export const IN_FLIGHT: Readonly<Record<string, InFlight>> = {",
      '  "plotHost.ts": {',
      '    draft: "d", redline: "r", reason: "x", recorded: "2026-10-20", expires: "2026-11-03",',
      "    draftSha: PENDING_PUSH,",
      "  },",
      '  "plotStamp.ts": {',
      '    draft: "d",',
      "  },",
      "};",
      'const later = { "notAKey.ts": { a: 1 } };',
    ].join("\n");
    expect(inFlightKeys(two)).toEqual(["plotHost.ts", "plotStamp.ts"]);
    expect(inFlightKeys("export const IN_FLIGHT: Readonly<Record<string, InFlight>> = {};\n")).toEqual([]);
  });
});
