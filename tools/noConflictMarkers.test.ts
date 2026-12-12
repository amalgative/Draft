import { describe, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runUnless } from "../src/testing/privateFixtures";

/**
 * ⛔ No tracked text file holds a merge conflict's markers.
 *
 * 2026-10-30: a merge of fix/100 into main was committed with `<<<<<<<`, `=======`
 * and `>>>>>>>` still in COMMAND_REGISTER.html — the hand-merge helper had been
 * deleted from a shared scratch folder, its call failed, and the following
 * `git add` staged the unresolved file. Only the register's own figure test
 * noticed, and only because that file happened to be one with a test. This asks
 * of every tracked file. In a copy without `.git` (the public snapshot's own run)
 * there is nothing to list, so it says so rather than pass on an empty list.
 */
const ROOT = resolve(__dirname, "..");
const MARKER = /^(<{7}|>{7})( |$)|^={7}$/m;

function tracked(): string[] | null {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const files = out.split("\0").filter(Boolean);
    return files.length ? files : null;
  } catch {
    return null;
  }
}

describe("⛔ no tracked file holds merge conflict markers", () => {
  const files = tracked();
  runUnless(files === null && "no git checkout here (the public copy), so there is no tracked-file list").it("every tracked text file is free of <<<<<<< / ======= / >>>>>>> lines", () => {
    const hits: string[] = [];
    for (const f of files!) {
      let text: string;
      try {
        const buf = readFileSync(join(ROOT, f));
        if (buf.subarray(0, 8000).includes(0)) continue; // binary
        text = buf.toString("utf8");
      } catch {
        continue; // listed but absent (a deletion not yet committed)
      }
      if (MARKER.test(text)) hits.push(f);
    }
    expect(files!.length).toBeGreaterThan(1000);
    expect(hits).toEqual([]);
  });
});
