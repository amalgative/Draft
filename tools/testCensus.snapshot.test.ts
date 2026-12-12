import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * `tools/testCensus.mjs` in the PUBLIC copy (2026-10-27): the public repository's CI runs the
 * gate, so the census runs in a tree that `tools/publicSnapshot.json` has thinned. A baseline
 * file the manifest EXCLUDES and that is ABSENT FROM DISK is excused; anything else missing is
 * still a loss. Driven through the real script with a synthetic run (`--from`), so no suite is
 * run here.
 */

const SCRIPT = resolve(__dirname, "testCensus.mjs");
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A tree whose run declares 400 files of 13 tests (past the census's vacuity floor). */
function tree({ present = [] as string[] } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "census-snapshot-")));
  made.push(root);
  mkdirSync(join(root, "tools"));
  const files = Array.from({ length: 400 }, (_, i) => `src/f${i}.test.ts`);
  const run = {
    testResults: files.map((f) => ({
      name: `${root}/${f}`,
      assertionResults: Array.from({ length: 13 }, () => ({ status: "passed", title: "t" })),
    })),
  };
  writeFileSync(join(root, "run.json"), JSON.stringify(run));
  const base: Record<string, number> = Object.fromEntries(files.map((f) => [f, 13]));
  base["tools/excluded.test.ts"] = 4;
  base["tools/gone.test.ts"] = 3;
  writeFileSync(join(root, "tools/testCensus.json"), JSON.stringify(base));
  writeFileSync(
    join(root, "tools/publicSnapshot.json"),
    JSON.stringify({ published: {}, excluded: [{ path: "tools/excluded.test.ts", reason: "left out of the public copy" }] }),
  );
  for (const p of present) writeFileSync(join(root, p), "// on disk\n");
  return root;
}

const census = (root: string) => {
  const r = spawnSync(process.execPath, [SCRIPT, "--from", join(root, "run.json")], { cwd: root, encoding: "utf8" });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

describe("⛔ the census in a copy the snapshot thinned", () => {
  it("⛔ a file the manifest excludes and the copy lacks is excused — and named", () => {
    const root = tree();
    // Only the excluded file is missing: drop the other from the baseline for this case.
    writeFileSync(
      join(root, "tools/testCensus.json"),
      JSON.stringify({ ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`src/f${i}.test.ts`, 13])), "tools/excluded.test.ts": 4 }),
    );
    const { code, out } = census(root);
    expect(code, out).toBe(0);
    expect(out).toContain("not in this copy because tools/publicSnapshot.json excludes them (tools/excluded.test.ts)");
  });

  it("⛔⛔ a missing file the manifest does NOT exclude is still a loss", () => {
    const { code, out } = census(tree());
    expect(code, out).toBe(1);
    expect(out).toContain("tools/gone.test.ts: FILE GONE (had 3)");
    expect(out, "the excluded file was reported as a loss").not.toContain("tools/excluded.test.ts: FILE GONE");
  });

  it("⛔⛔ an excluded file that IS on disk and declared nothing is a loss — the excuse is for a copy without it", () => {
    const root = tree({ present: ["tools/excluded.test.ts", "tools/gone.test.ts"] });
    const { code, out } = census(root);
    expect(code, out).toBe(1);
    expect(out).toContain("tools/excluded.test.ts: FILE GONE (had 4)");
  });
});
