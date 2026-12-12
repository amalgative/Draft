import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runUnless } from "../src/testing/privateFixtures";

const TOOLS = resolve(fileURLToPath(new URL(".", import.meta.url)));

/**
 * ⛔⛔ **PROSE INSIDE A SHELL SCRIPT MUST NOT BE ABLE TO RUN ANYTHING.**
 *
 * 2026-09-14, `tools/setup-signing-key.sh`: its closing note said, in English,
 * "⚠ `npm run release` refuses the development key by fingerprint". The heredoc
 * delimiter was UNQUOTED, so the shell treated the backticks as a command
 * substitution and **actually ran `npm run release`** on the development
 * machine while a signing key was being set up.
 *
 * ⚠ It printed usage and exited only because it received no arguments. With
 * arguments that script cuts a release, writes a tag and pushes.
 *
 * ⚠⚠ The fix is not "quote every heredoc" — two of the four legitimately
 * interpolate `$KEY` and `$HOST` and must stay unquoted. It is that an unquoted
 * heredoc may not CONTAIN a command substitution, which is a property this can
 * check.
 */
const heredocBodies = (src: string): Array<{ delim: string; quoted: boolean; body: string }> => {
  const out: Array<{ delim: string; quoted: boolean; body: string }> = [];
  const lines = src.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(lines[i]);
    if (!m) continue;
    const [, quote, delim] = m;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() === delim) break;
      body.push(lines[j]);
    }
    out.push({ delim, quoted: quote !== "", body: body.join("\n") });
  }
  return out;
};

const shellScripts = readdirSync(TOOLS)
  .filter((f) => f.endsWith(".sh"))
  .map((f) => [f, readFileSync(join(TOOLS, f), "utf8")] as const);

/**
 * ⚠ The public copy holds NO shell script (2026-10-27): the one left, `setup-signing-key.sh`,
 * is excluded by `tools/publicSnapshot.json`, and the others went with the move to the public
 * repository's CI. There the vacuity check below has nothing to stand on, and says so; it is
 * excused ONLY when the manifest itself excludes a `tools/*.sh`, so a private checkout that
 * lost every script still fails it. One test scans every script (not one per script), so the
 * suite declares the same tests in both copies and the census can hold the count.
 */
const MANIFEST = join(TOOLS, "publicSnapshot.json");
const excludedScripts: string[] = existsSync(MANIFEST)
  ? (JSON.parse(readFileSync(MANIFEST, "utf8")).excluded ?? []).map((e: { path?: string }) => e.path ?? "").filter((p: string) => /^tools\/[^/]*\.sh$/.test(p))
  : [];
const leftOutHere = shellScripts.length === 0 && excludedScripts.length > 0;

describe("⛔ an unquoted heredoc must not contain a command substitution", () => {
  runUnless(leftOutHere && `this copy holds no tools/*.sh: the public snapshot leaves ${excludedScripts.join(", ")} out`).it(
    "⚠ there are shell scripts to check — a scan of nothing passes trivially",
    () => {
      expect(shellScripts.length).toBeGreaterThan(0);
    },
  );

  it("every tools/*.sh", () => {
    const offenders = shellScripts.flatMap(([name, src]) =>
      heredocBodies(src)
        .filter((h) => !h.quoted)
        .flatMap((h) =>
          h.body
            .split("\n")
            .filter((l) => /(^|[^\\])`/.test(l) || /(^|[^\\])\$\(/.test(l))
            .map((l) => `${name} <<${h.delim}: ${l.trim()}`),
        ),
    );
    expect(offenders, "an unquoted heredoc runs backticks and $( ) — escape them or quote the delimiter").toEqual([]);
  });

  /** ⚠ The control: the check must be able to SEE one, or it proves nothing. */
  it("⛔ detects the real defect when it is put back", () => {
    const bad = ["cat <<NEXT", "  see `npm run release` for details", "NEXT"].join("\n");
    const found = heredocBodies(bad).filter((h) => !h.quoted && /(^|[^\\])`/.test(h.body));
    expect(found).toHaveLength(1);
  });

  it("⚠ and does NOT flag an escaped backtick or a quoted heredoc", () => {
    const ok = ["cat <<'NEXT'", "  see `npm run release`", "NEXT", "cat <<STOP", "  see \\`npm run release\\`", "STOP"].join("\n");
    const found = heredocBodies(ok).filter((h) => !h.quoted && /(^|[^\\])`/.test(h.body));
    expect(found).toEqual([]);
  });
});
