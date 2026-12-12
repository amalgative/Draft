import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * `tools/bundle-audit.mjs` — the gate between a build and shipping something
 * that must not ship.
 *
 * > *"WARNING: this exists because it already happened. On 2026-08-18
 * > `Amalgative Editor` was found shipping 158 MB of third-party architectural
 * > drawings — a real bid set and a named client's set — embedded in every
 * > build."*
 *
 * It runs in `release.mjs` step 10 AND in CI (`gate.yml`), and it had no test.
 * Third of the six untested release tools; the first two had two defects each.
 *
 * ⚠ Every test drives the REAL script over a fixture `dist/` via `--dist`, for
 * the same reason as `publish.stale.test.ts`: it is a top-level script, and a
 * test that imports an extracted helper aims at something other than what runs.
 */

const SCRIPT = resolve(__dirname, "bundle-audit.mjs");

/** mtimes decide the staleness gate, so they are set explicitly, never raced. */
const stamp = (p: string, t: number): void => utimesSync(p, t, t);

const T_INPUT = 1_700_000_000;
const T_DIST = 1_700_000_100;

interface Fixture {
  /** files written under dist/, relative path → contents */
  dist: Record<string, string>;
  config?: object;
  /** make one build input NEWER than dist, to exercise the staleness gate */
  stale?: "src" | "public" | "index.html";
}

function build(f: Fixture): string {
  const root = mkdtempSync(join(tmpdir(), "bundle-audit-"));

  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "main.ts"), "export const x = 1;\n");
  mkdirSync(join(root, "public"), { recursive: true });
  writeFileSync(join(root, "public", "icon.png"), "not really a png");
  writeFileSync(join(root, "index.html"), "<!doctype html>\n");
  for (const p of [
    join(root, "src", "main.ts"),
    join(root, "src"),
    join(root, "public", "icon.png"),
    join(root, "public"),
    join(root, "index.html"),
  ]) {
    stamp(p, T_INPUT);
  }

  for (const [rel, body] of Object.entries(f.dist)) {
    const p = join(root, "dist", rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, body);
    stamp(p, T_DIST);
  }
  if (f.config) writeFileSync(join(root, "audit.config.json"), JSON.stringify(f.config));
  if (f.stale) {
    const target =
      f.stale === "index.html"
        ? join(root, "index.html")
        : join(root, f.stale, f.stale === "src" ? "main.ts" : "icon.png");
    stamp(target, T_DIST + 100);
  }
  return root;
}

function audit(root: string): { code: number; out: string } {
  const args = [SCRIPT, "--dist", "dist"];
  if (existsSync(join(root, "audit.config.json"))) args.push("--config", "audit.config.json");
  try {
    const out = execFileSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? -1, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
  }
}

/** A minimal clean bundle: one chunk of ours, one vendor chunk. */
const CLEAN: Record<string, string> = {
  "assets/index-abc.js": "export const a=1;\n",
  "assets/manifold-def.js": "export const m=2;\n",
  "index.html": "<!doctype html><div id=root></div>",
};

describe("⚠ the fixture is a bundle the audit accepts", () => {
  it("⚠ a clean bundle passes, and SAYS WHAT IT CHECKED", () => {
    const root = build({ dist: CLEAN });
    try {
      const { code, out } = audit(root);
      expect(out, out).toContain("clean");
      expect(out).toMatch(/\d+ scanned for \d+ watched marks/);
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **THE STALENESS GATE WATCHED ONLY `src/`, AND `public/` IS THE VECTOR
 * THIS WHOLE TOOL EXISTS BECAUSE OF.**
 *
 * The 2026-08-18 drawings sat in `public/`, which Vite copies VERBATIM into
 * `dist/`. Nothing under `src/` changed. So the check reported "clean" on a
 * bundle predating the exact directory it was written for — and the tool
 * header's own sentence applies to the check itself: *nothing looked wrong
 * anywhere a person would have looked.*
 *
 * ⚠ Measured in the real repository before the fix: `touch src/version.ts`
 * refused correctly; `touch public/icon.png` printed `clean - 12 files, 5.1 MB`.
 */
describe("⛔ a stale dist is refused for EVERY build input, not just src/", () => {
  for (const input of ["src", "public", "index.html"] as const) {
    it(`⛔ ${input} newer than dist/`, () => {
      const root = build({ dist: CLEAN, stale: input });
      try {
        const { code, out } = audit(root);
        expect(code, `a dist older than ${input} was accepted`).not.toBe(0);
        expect(out).toContain("is OLDER than");
        expect(out).toContain(input);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  it("⚠ CONTROL — a dist newer than every input is not called stale", () => {
    const root = build({ dist: CLEAN });
    try {
      expect(audit(root).out).not.toContain("is OLDER than");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⛔ what must not ship", () => {
  it("a forbidden extension — the 2026-08-18 class, named", () => {
    const root = build({ dist: { ...CLEAN, "assets/bid-set.dwg": "PKbinary" } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("bid-set.dwg");
      expect(out).toContain("does not belong in a bundle");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a .map file", () => {
    const root = build({ dist: { ...CLEAN, "assets/index-abc.js.map": '{"version":3}' } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("ships your source");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **AN INLINE SOURCE MAP EMITS NO `.map` AT ALL.** `build.sourcemap:
   * "inline"` appends the whole original source as a base64 data URI inside the
   * shipped `.js`. A filter on the extension reports a clean bundle over a build
   * that ships every line of source — the check passing by looking in the wrong
   * place, which is the same failure as scanning zero files.
   *
   * ⚠ Draft emits neither shape today. That is exactly when closing the gap is
   * free.
   */
  it("⛔ an INLINE source map, which a .map filter cannot see", () => {
    const inlineMap = "export const a=1;\n//# sourceMappingURL=data:application/json;base64,eyJ2In0=\n";
    const root = build({ dist: { ...CLEAN, "assets/index-abc.js": inlineMap } });
    try {
      const { code, out } = audit(root);
      expect(code, "an inline source map shipped unnoticed").not.toBe(0);
      expect(out).toContain("INLINE source map");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a private key", () => {
    const pem = 'const k="-----BEGIN RSA PRIVATE KEY-----";\n';
    const root = build({ dist: { ...CLEAN, "assets/index-abc.js": pem } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("a private key PEM");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("the size ceiling, with the largest files named", () => {
    const root = build({ dist: { ...CLEAN, "assets/huge.js": "x".repeat(26 * 1024 * 1024) } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("exceeds the");
      expect(out).toContain("huge.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⛔ the trademark scan", () => {
  it("reports a mark in OUR chunk", () => {
    const root = build({ dist: { ...CLEAN, "assets/index-abc.js": 'const s="Import from AutoCAD";\n' } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("TRADEMARK");
      expect(out).toContain("AutoCAD");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ A mark inside a VENDOR chunk is not ours to answer for — but `isVendor`
   * is a SUBSTRING match on the basename, so it over-reaches silently. Draft
   * authors modules called `threeDRotateCommand`, and `"three"` is a pattern; a
   * chunk emitted under that name would be dropped from the scan with nothing
   * said. The success line now names what was excluded, which is what lets
   * somebody notice a chunk of ours joining the list.
   */
  it("⚠ ignores a mark in a vendor chunk, and SAYS it excluded it", () => {
    const root = build({ dist: { ...CLEAN, "assets/manifold-def.js": 'const s="AutoCAD";\n' } });
    try {
      const { code, out } = audit(root);
      expect(code, out).toBe(0);
      expect(out).toContain("excluded as vendor");
      expect(out).toContain("manifold-def.js");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a scan that read ZERO files is a finding, not a pass", () => {
    const root = build({ dist: { "assets/manifold-def.js": "export const m=1;\n" } });
    try {
      const { code, out } = audit(root);
      expect(code, "an empty scan reported clean").not.toBe(0);
      expect(out).toContain("read 0 files");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ an exemption that no longer matches anything is a hole", () => {
    const root = build({
      dist: CLEAN,
      config: { allowStrings: { "AutoCAD DXF": "we read DXF, a published format" } },
    });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("matches nothing in the bundle any more");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ an exemption naming no mark cannot excuse one", () => {
    const root = build({
      dist: { ...CLEAN, "assets/index-abc.js": 'const s="version not stated in the file";\n' },
      config: { allowStrings: { "version not stated in the file": "a diagnostic" } },
    });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("contains no term from the trademarks list");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a mark shadowed by a shorter entry is reported as dead", () => {
    const root = build({ dist: CLEAN, config: { trademarks: ["revit", "revit lt"] } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("SHADOWED");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠⚠ **AN EXEMPTION'S OFFSETS CAME FROM A LOWERCASED COPY OF THE BUNDLE, AND
   * `toLowerCase()` DOES NOT PRESERVE LENGTH.**
   *
   * `İ` — U+0130, the Turkish dotted capital I — lowers to TWO code units, `i`
   * plus a combining dot above. The scan found marks in the original text and
   * the exemption ranges were computed in the lowered one, so every range past
   * an `İ` sat one character too far right, cumulatively.
   *
   * ⚠ Not contrived. The real bundle carries **six** of them in the
   * windows-1254 codepage table at ~2.31 MB, and on 2026-09-19 a correct
   * exemption for a pdf-lib font constant was rejected six characters off.
   *
   * ⚠⚠ The fixture puts the mark at offset ZERO of the exempted string, because
   * that is what a one-character shift can break: an exemption with the mark
   * eleven characters in survives a shift of one and proves nothing.
   */
  it("⛔ an exemption still covers its mark after a character that LOWERCASES LONGER", () => {
    const root = build({
      dist: { ...CLEAN, "assets/index-abc.js": 'const a="İ";const b="AutoCAD Binary DXF";\n' },
      config: { allowStrings: { "AutoCAD Binary DXF": "magic bytes inside a real binary DXF" } },
    });
    try {
      const { code, out } = audit(root);
      expect(code, `a valid exemption was rejected because of a U+0130 earlier in the chunk:\n${out}`).toBe(0);
      expect(out).not.toContain("TRADEMARK");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — the same chunk without the U+0130 was always accepted", () => {
    const root = build({
      dist: { ...CLEAN, "assets/index-abc.js": 'const a="I";const b="AutoCAD Binary DXF";\n' },
      config: { allowStrings: { "AutoCAD Binary DXF": "magic bytes inside a real binary DXF" } },
    });
    try {
      expect(audit(root).code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The other direction: the fix must not make the scan BLIND past a U+0130.
   * A range that is merely wrong can silence a mark it was never written for —
   * the ±60-character window defect arriving by a second route — so an
   * unexempted mark after one must still be reported.
   */
  it("⛔ CONTROL — an UNEXEMPTED mark after a U+0130 is still reported", () => {
    const root = build({
      dist: { ...CLEAN, "assets/index-abc.js": 'const a="İ";const b="Import from AutoCAD";\n' },
    });
    try {
      const { code, out } = audit(root);
      expect(code, "a mark after a U+0130 went unreported").not.toBe(0);
      expect(out).toContain("AutoCAD");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a mark containing a regex metacharacter does not mean itself", () => {
    const root = build({ dist: CLEAN, config: { trademarks: ["nitro."] } });
    try {
      const { code, out } = audit(root);
      expect(code).not.toBe(0);
      expect(out).toContain("regex metacharacter");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
