import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * `tools/notices.mjs` — the third-party notices generator and copyleft audit.
 *
 * > *"THIS IS A LICENCE OBLIGATION, NOT A COURTESY. … Publishing a build
 * > without notices is a licence breach on day one, quietly, for every one of
 * > them."*
 *
 * Fourth of the six untested release tools. It gates `release.mjs` step 2.
 *
 * ⚠ The fixture is a real (tiny) `node_modules` that `npm ls` reads, so these
 * drive the actual script rather than an extracted helper — same reason as
 * `publish.stale.test.ts` and `bundleAudit.checks.test.ts`.
 *
 * ⚠ Every run passes `--npm-only`: the cargo half needs `cargo metadata`, which
 * lives in the `amdr-build` container. That is a STATED LIMIT of this file, not
 * an oversight — the npm walk, the licence classifier, the exclusion audit and
 * the emitter are all exercised; the cargo walk is not.
 */

const SCRIPT = resolve(__dirname, "notices.mjs");
const stamp = (p: string, t: number): void => utimesSync(p, t, t);
const T_SRC = 1_700_000_000;
const T_DIST = 1_700_000_100;
const DEFAULT_TEXT = "MIT License\n\nCopyright (c) 2026 Fixture Authors\n";

interface Dep {
  license?: string | null;
  /**
   * Contents of its licence file. ⚠ Defaults to a generic MIT text, because a
   * notice with NO text is itself a failure now (`requireTexts`), and every
   * classifier case below would otherwise fail for that reason instead of its
   * own. `null` ships no licence file at all.
   */
  text?: string | null;
  /** the licence file's NAME; defaults to `LICENSE` */
  file?: string;
  /** further files in the package directory, by name — a `NOTICE`, say */
  extra?: Record<string, string>;
}

interface Fixture {
  deps: Record<string, Dep>;
  exclude?: Record<string, string>;
  /** further keys for notices.config.json (`supply`, `noText`, …) */
  config?: Record<string, unknown>;
  /** further files, relative to the fixture root — keep them out of src/, which would stale dist/ */
  files?: Record<string, string>;
  /** files under dist/; omit the key entirely for "no build present" */
  dist?: Record<string, string> | null;
  /** make src/ newer than dist/ */
  staleDist?: boolean;
}

function make(f: Fixture): string {
  const root = mkdtempSync(join(tmpdir(), "notices-"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "fx",
      version: "1.0.0",
      dependencies: Object.fromEntries(Object.keys(f.deps).map((n) => [n, "1.0.0"])),
    }),
  );
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "main.ts"), "export const x = 1;\n");
  stamp(join(root, "src", "main.ts"), T_SRC);
  stamp(join(root, "src"), T_SRC);

  for (const [name, d] of Object.entries(f.deps)) {
    const dir = join(root, "node_modules", name);
    mkdirSync(dir, { recursive: true });
    const pkg: Record<string, unknown> = { name, version: "1.0.0" };
    if (d.license !== undefined && d.license !== null) pkg.license = d.license;
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
    const text = d.text === undefined ? DEFAULT_TEXT : d.text;
    if (text) writeFileSync(join(dir, d.file ?? "LICENSE"), text);
    for (const [file, body] of Object.entries(d.extra ?? {})) writeFileSync(join(dir, file), body);
  }

  mkdirSync(join(root, "tools"), { recursive: true });
  writeFileSync(
    join(root, "tools", "notices.config.json"),
    JSON.stringify({ exclude: f.exclude ?? {}, ...(f.config ?? {}) }),
  );
  for (const [rel, body] of Object.entries(f.files ?? {})) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), body);
  }

  if (f.dist !== null) {
    mkdirSync(join(root, "dist"), { recursive: true });
    for (const [rel, body] of Object.entries(f.dist ?? { "index.js": "export const a=1;\n" })) {
      const p = join(root, "dist", rel);
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, body);
      stamp(p, f.staleDist ? T_SRC - 100 : T_DIST);
    }
  }
  return root;
}

/**
 * ⚠⚠ **`spawnSync`, NOT `execFileSync` — and the first version used the latter.**
 *
 * `execFileSync` returns only STDOUT on success; stderr is reachable solely
 * through the thrown error, so a warning printed on a run that EXITS ZERO is
 * invisible to it. That is exactly the shape under test here — the default mode
 * prints "NOT AUDITED" to stderr and exits 0 — and the assertion failed while
 * the tool was behaving correctly.
 *
 * ⚠ A harness that cannot see the output it is asserting on reports the tool as
 * broken. Same family as `elementFromPoint` answering a different question:
 * the instrument was wrong, not the subject.
 */
function notices(root: string, ...flags: string[]): { code: number; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, "--npm-only", ...flags], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

const MIT_TEXT = "MIT License\n\nCopyright (c) 2026 Somebody\n";

describe("⚠ the fixture is a dependency tree the tool reads", () => {
  it("⚠ a permissive dependency is written out with its licence text", () => {
    const root = make({ deps: { alpha: { license: "MIT", text: MIT_TEXT } } });
    try {
      const { code, out } = notices(root);
      expect(out, out).toContain("1 dependencies");
      expect(code).toBe(0);
      const gen = readFileSync(join(root, "src/generated/notices.ts"), "utf8");
      expect(gen).toContain('"name": "alpha"');
      expect(gen, "the licence TEXT is the part MIT requires be reproduced").toContain("Copyright (c) 2026 Somebody");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⛔⛔ **A NOTICE WITH NO TEXT IS A FAILURE, AND IT ONCE WAS NOT.**
 *
 * 60 of Draft's 561 notices had `textIndex: null` and the tool exited 0. Eight
 * were this reader's own blindness — the Tauri crates ship `LICENSE_MIT`, and
 * the pattern took only `.` and `-` after the stem — and 52 were packages that
 * ship no licence file at all. MIT, BSD and Apache-2.0 all require the TEXT
 * travel with the binary, so each blank was a breach that looked like a
 * formatting gap.
 */
describe("⛔⛔ every emitted notice carries a licence text", () => {
  const run = (f: Fixture): { code: number; out: string; gen: string | null } => {
    const root = make(f);
    try {
      const r = notices(root);
      const p = join(root, "src/generated/notices.ts");
      return { ...r, gen: existsSync(p) ? readFileSync(p, "utf8") : null };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("⛔ an underscore-separated licence file (LICENSE_MIT) IS read", () => {
    const { code, out, gen } = run({ deps: { alpha: { license: "MIT", text: MIT_TEXT, file: "LICENSE_MIT" } } });
    expect(code, out).toBe(0);
    expect(gen, "LICENSE_MIT was not read").toContain("Copyright (c) 2026 Somebody");
  });

  it("⛔ a package that ships no licence file FAILS the run, and is named", () => {
    const { code, out } = run({ deps: { alpha: { license: "MIT", text: null } } });
    expect(code).toBe(1);
    expect(out).toContain("alpha@1.0.0 (npm) has NO licence text");
  });

  it("⚠ CONTROL — the same package with a supplied textFile passes, carrying that file and its provenance", () => {
    const { code, out, gen } = run({
      deps: { alpha: { license: "MIT", text: null } },
      config: {
        supply: {
          "alpha@1.0.0": { textFile: "tools/notices-texts/alpha/LICENSE", source: "alpha's repository LICENSE at abc1234", read: "2026-10-13" },
        },
      },
      files: { "tools/notices-texts/alpha/LICENSE": "MIT License\n\nCopyright (c) 2026 Supplied Holder\n" },
    });
    expect(code, out).toBe(0);
    expect(gen).toContain("Copyright (c) 2026 Supplied Holder");
    expect(gen).toContain("alpha's repository LICENSE at abc1234, read 2026-10-13");
  });

  it("⛔ a textFile that is not in the repository is refused, not emitted blank", () => {
    const { code, out } = run({
      deps: { alpha: { license: "MIT", text: null } },
      config: { supply: { "alpha@1.0.0": { textFile: "tools/notices-texts/gone", source: "x", read: "2026-10-13" } } },
    });
    expect(code).toBe(1);
    expect(out).toContain("cannot be read or are empty: tools/notices-texts/gone");
  });

  it("⚠ noText with a reason lets one through — emitted with textIndex null, so the allowance is visible", () => {
    const { code, out, gen } = run({
      deps: { alpha: { license: "MIT", text: null } },
      config: { noText: { "alpha@1.0.0": { reason: "a fixture", read: "2026-10-13" } } },
    });
    expect(code, out).toBe(0);
    expect(gen).toContain('"textIndex": null');
  });

  it("⛔ a noText for a package that HAS a text is a stale claim, and refused", () => {
    const { code, out } = run({
      deps: { alpha: { license: "MIT" } },
      config: { noText: { "alpha@1.0.0": { reason: "it used to ship none", read: "2026-10-13" } } },
    });
    expect(code).toBe(1);
    expect(out).toContain('noText "alpha@1.0.0" is no longer needed');
  });

  it("⚠ an EXCLUDED package owes no text — the guard asks only about what is emitted", () => {
    const { code, out } = run({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later", text: null } },
      exclude: { beta: "not bundled — a path nothing imports" },
    });
    expect(out).not.toContain("has NO licence text");
    expect(code, out).toBe(0);
  });
});

/**
 * ⛔⛔ **A NOTICE FILE IS CARRIED AS WELL AS THE LICENCE, NOT INSTEAD OF IT.**
 *
 * Apache-2.0 §4(d): a redistribution of a work that includes a `NOTICE` text
 * file must carry the attribution notices in it. The reader took the FIRST of
 * `LICENSE`, `COPYING` or `NOTICE` and stopped, so a package shipping both lost
 * its NOTICE and the Acknowledgements screen looked complete.
 *
 * ⚠ The NOTICE is APPENDED to the licence text, under a heading: the screen
 * (the vendored licence module) and the website both show
 * `LICENSE_TEXTS[textIndex]` and nothing else, so a separate field would be
 * dropped by both without a word.
 */
describe("⛔⛔ a package's NOTICE file travels with its licence", () => {
  const APACHE = "Apache License\nVersion 2.0, January 2004\n\n(terms)";
  const NOTICE = "Fixture Kernel\nCopyright 2026 Fixture Holder LLC\n";
  const textsOf = (gen: string): string[] => JSON.parse(/LICENSE_TEXTS: readonly string\[\] = (\[.*?\]);/s.exec(gen)![1]);
  const run = (f: Fixture): { code: number; out: string; texts: string[] } => {
    const root = make(f);
    try {
      const r = notices(root);
      const p = join(root, "src/generated/notices.ts");
      return { ...r, texts: existsSync(p) ? textsOf(readFileSync(p, "utf8")) : [] };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("⛔ LICENSE and NOTICE: both texts, the licence first and the NOTICE under its own name", () => {
    const { code, out, texts } = run({ deps: { kern: { license: "Apache-2.0", text: APACHE, extra: { NOTICE } } } });
    expect(code, out).toBe(0);
    expect(texts, "the NOTICE was dropped, or the licence was").toEqual([`${APACHE.trim()}\n\n── NOTICE ──\n\n${NOTICE.trim()}`]);
    expect(out, "the run does not name the package whose NOTICE it carried").toContain("1 with a NOTICE — kern@1.0.0");
  });

  /**
   * ⚠ The other half of the old defect: `readdirSync` sorts upper case first, so
   * `NOTICE` came before a lower-case `license` and the LICENCE was the part lost.
   */
  it("⛔ a lower-case licence file beside an upper-case NOTICE: the licence is not lost either", () => {
    const { code, out, texts } = run({ deps: { kern: { license: "Apache-2.0", text: APACHE, file: "license", extra: { NOTICE } } } });
    expect(code, out).toBe(0);
    expect(texts[0]).toContain("Apache License");
    expect(texts[0]).toContain("Copyright 2026 Fixture Holder LLC");
  });

  it("⚠ only a NOTICE: handled as before — the NOTICE is the text, bare, and the run passes", () => {
    const { code, out, texts } = run({ deps: { kern: { license: "Apache-2.0", text: null, extra: { "NOTICE.txt": NOTICE } } } });
    expect(code, out).toBe(0);
    expect(texts).toEqual([NOTICE.trim()]);
  });

  it("⚠ CONTROL — no NOTICE: the licence text is exactly what it was", () => {
    const { code, out, texts } = run({ deps: { kern: { license: "Apache-2.0", text: APACHE } } });
    expect(code, out).toBe(0);
    expect(texts).toEqual([APACHE.trim()]);
    expect(out).toContain("0 with a NOTICE");
  });

  /**
   * ⚠⚠ The supply rule refuses a supply for a package that "ships its own
   * licence". A NOTICE is not a licence: judged by the TEXT, a NOTICE-only
   * package could never be given one, and would ship an attribution with no terms.
   */
  it("⛔ only a NOTICE, plus a supplied licence: the supply is accepted and the NOTICE kept after it", () => {
    const { code, out, texts } = run({
      deps: { kern: { license: "Apache-2.0", text: null, extra: { NOTICE } } },
      config: { supply: { "kern@1.0.0": { text: APACHE, source: "kern's repository LICENSE at abc1234", read: "2026-10-18" } } },
    });
    expect(code, out).toBe(0);
    expect(texts).toEqual([`${APACHE.trim()}\n\n── NOTICE ──\n\n${NOTICE.trim()}`]);
  });

  it("⚠ but a supply for a package with a LICENSE and a NOTICE is still refused — it ships its licence", () => {
    const { code, out } = run({
      deps: { kern: { license: "Apache-2.0", text: APACHE, extra: { NOTICE } } },
      config: { supply: { "kern@1.0.0": { text: "mine", source: "x", read: "2026-10-18" } } },
    });
    expect(code).toBe(1);
    expect(out).toContain('supply "kern@1.0.0" is no longer needed');
  });
});

/**
 * ⚠⚠ **THE CLASSIFIER IS THE COPYLEFT AUDIT.** Its own header records the bug
 * that made it: an earlier pattern guarded `GPL-` with `(^|[^A-Za-z])`, so in
 * `LGPL-3.0-or-later` the `L` before `GPL-` defeated it and two LGPL packages
 * were reported as *unrecognised* rather than *COPYLEFT* — a real finding under
 * the wrong heading, which is how one gets waved through as a formatting quirk.
 */
describe("⛔ the licence classifier", () => {
  const cases: [string, string | null, "ok" | "copyleft" | "unknown"][] = [
    ["plain MIT", "MIT", "ok"],
    ["Apache with an exception", "Apache-2.0 WITH LLVM-exception", "ok"],
    // ⚠ The `r-efi` shape: OR is a CHOICE, so a permissive branch settles it.
    ["a permissive branch beside a copyleft one", "MIT OR Apache-2.0 OR LGPL-2.1-or-later", "ok"],
    // ⚠ 29 of Draft's dependencies spell a dual licence with a slash.
    ["the slash spelling of a dual licence", "MIT/Apache-2.0", "ok"],
    // ⚠ AND is a CONJUNCTION — every term must be permissive.
    ["AND binds, so a copyleft term is not escapable", "MIT AND LGPL-3.0-or-later", "copyleft"],
    ["LGPL alone, the spelling that once fell through", "LGPL-3.0-or-later", "copyleft"],
    ["GPL", "GPL-3.0", "copyleft"],
    ["AGPL", "AGPL-3.0-only", "copyleft"],
    ["something nobody has classified", "Weird-License-9.9", "unknown"],
  ];

  for (const [label, license, verdict] of cases) {
    it(`${verdict.padEnd(8)} ${label}`, () => {
      const root = make({ deps: { alpha: { license } } });
      try {
        const { code, out } = notices(root);
        if (verdict === "ok") {
          expect(code, out).toBe(0);
          return;
        }
        expect(code, `"${license}" was accepted`).not.toBe(0);
        if (verdict === "copyleft") {
          expect(out, `"${license}" was not reported as copyleft`).toContain("COPYLEFT");
        } else {
          expect(out).toContain("unrecognised licence");
          expect(out, "an unrecognised licence must not be reported as copyleft").not.toContain("COPYLEFT");
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  it("⛔ a dependency declaring NO licence is a finding, not a blank line", () => {
    const root = make({ deps: { alpha: { license: null } } });
    try {
      const { code, out } = notices(root);
      expect(code).not.toBe(0);
      expect(out).toContain("no licence declared");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **AN EXCLUSION CHECKED AGAINST A `dist/` THAT IS NOT THERE IS NOT
 * CHECKED — and the tool reported nothing at all.**
 *
 * `bundleMentions` opened with `if (!existsSync("dist")) return false;`, so with
 * no build every exclusion passed silently while the file's own comment claimed
 * *"An allowlist that cannot be wrong is not a control."*
 *
 * ⚠⚠ Vacuous exactly when it matters: `release.mjs` runs `notices --check` at
 * STEP 2 and builds at STEP 10. The five real entries exclude `sharp` and its
 * **LGPL-3.0-or-later** libvips binaries from the shipped bundle (Draft was a closed beta when this was written; Apache-2.0 from 0.6.6).
 *
 * ⚠ Measured in the real repository before the fix: an exclusion knowingly
 * pointed at `manifold-3d` (which IS in the bundle) was refused with `dist/`
 * present and passed with `dist/` moved aside.
 */
describe("⛔ the exclusion audit cannot pass by having nothing to look at", () => {
  const EXCLUDED = { beta: "not bundled — a path nothing imports" };

  /**
   * ⛔⛔ **AND IT MUST NOT FAIL BY LOOKING AT THE WRONG THING EITHER.**
   *
   * The first run that ever reached this step in the real repository refused
   * `sharp`'s exclusion — *"appears in dist/ — the exclusion is wrong"* — on the
   * strength of ONE occurrence of the string, inside **`musicsharpsign`**:
   * U+266F, in pdf.js's glyph table. The needle is the UNSCOPED package name, so
   * `sharp` was a five-letter English fragment matched against every byte of
   * every bundle.
   *
   * ⚠⚠ **The consequence was not a wrong report, it was a BLOCKED RELEASE**, on
   * a false LGPL alarm, in the one control whose whole purpose is that an
   * allowlist can be wrong. *A control that cries wolf is disarmed by the next
   * person who reads it.*
   *
   * ⚠ Both directions, because a check narrowed until it stops firing is the
   * failure this one was built to avoid.
   */
  it("⛔⛔ a package name inside a LONGER WORD is not a mention", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      // The real shape: a glyph table naming `musicbetasign`, nothing to do
      // with the package `beta`.
      dist: { "index.js": "const t={};t.musicbetasign=0x266f;t.alphanumeric=1;\n" },
    });
    try {
      const { code, out } = notices(root, "--require-bundle");
      expect(out).not.toContain("the exclusion is wrong");
      expect(code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ but a real path segment IS — the control still has teeth", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      dist: { "index.js": 'import x from "./node_modules/beta/lib.js";\n' },
    });
    try {
      const { code, out } = notices(root, "--require-bundle");
      expect(out).toContain("the exclusion is wrong");
      expect(code).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **STRICT ONLY UNDER `--require-bundle`, and that flag exists because the
   * first fix created a worse bug than the one it closed.**
   *
   * Making the absence a hard failure everywhere meant `release.mjs` step 2 —
   * which runs before step 10's build — refused every release until somebody
   * built first. A release tool whose failure mode is BLOCKING A GOOD RELEASE is
   * worse than the leak it stops. So the release script now runs the exclusion
   * audit AFTER the build, with this flag, and ordinary callers get a loud note
   * instead of a wall.
   */
  it("⛔ --require-bundle: no dist/ at all is a FAILURE", () => {
    const root = make({ deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } }, exclude: EXCLUDED, dist: null });
    try {
      const { code, out } = notices(root, "--require-bundle");
      expect(code, "every exclusion passed against a bundle that does not exist").not.toBe(0);
      expect(out).toContain("could not be CHECKED");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ --require-bundle: a STALE dist/ answers about a different build", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      staleDist: true,
    });
    try {
      const { code, out } = notices(root, "--require-bundle");
      expect(code).not.toBe(0);
      expect(out).toContain("STALE");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠⚠ **THE DEFAULT MUST NOT BE SILENT, AND MUST NOT BE A WALL.** Both halves
   * are asserted: it does not fail, and it says what it did not do. A note
   * nobody reads is the state this was in before; the difference is that the
   * skipped audit is now named in the output.
   */
  it("⛔ default: no dist/ is NOT a failure, but IS said out loud", () => {
    const root = make({ deps: { alpha: { license: "MIT" } }, exclude: { beta: "not bundled" }, dist: null });
    try {
      const { code, out } = notices(root);
      expect(code, `the default mode blocked a run it could not answer:\n${out}`).toBe(0);
      expect(out, "the skipped audit was silent").toContain("NOT AUDITED");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ A wrong exclusion is refused in BOTH modes — the flag governs the
   * unanswerable case, never a question that CAN be answered. Without this the
   * default mode could stop auditing altogether and every test above would pass.
   */
  it("⛔ a contradicted exclusion is refused even WITHOUT --require-bundle", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      dist: { "index.js": 'import "beta";\n' },
    });
    try {
      const { code, out } = notices(root);
      expect(code, "the default mode stopped auditing what it could see").not.toBe(0);
      expect(out).toContain("the exclusion is wrong");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ an exclusion contradicted by the bundle is refused", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      dist: { "index.js": 'import "beta";\n' },
    });
    try {
      const { code, out } = notices(root);
      expect(code).not.toBe(0);
      expect(out).toContain("the exclusion is wrong");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⚠ The control, and it carries the whole weight: without it every assertion
   * above is satisfied by a tool that refuses unconditionally. A correct
   * exclusion, against a fresh bundle that does not mention the package, must
   * let an LGPL dependency through — because that is what an exclusion IS.
   */
  it("⚠ CONTROL — a correct exclusion against a fresh bundle passes", () => {
    const root = make({
      deps: { alpha: { license: "MIT" }, beta: { license: "LGPL-3.0-or-later" } },
      exclude: EXCLUDED,
      dist: { "index.js": "export const a=1;\n" },
    });
    try {
      const { code, out } = notices(root);
      expect(code, `a correct exclusion was refused:\n${out}`).toBe(0);
      const gen = readFileSync(join(root, "src/generated/notices.ts"), "utf8");
      expect(gen, "the excluded package must not appear in the notices").not.toContain('"name": "beta"');
      expect(gen).toContain('"name": "alpha"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⚠ the emitted file", () => {
  /**
   * ⚠ Dedup by EXACT text. Draft's 456 texts are 134 distinct documents; inlined
   * naively that is 3.2 MB against a 3.9 MB bundle. A differing copyright line
   * must still make a distinct entry — that line is the part MIT requires.
   */
  it("⛔ identical licence texts are stored once; differing ones are not merged", () => {
    const same = make({ deps: { alpha: { license: "MIT", text: MIT_TEXT }, gamma: { license: "MIT", text: MIT_TEXT } } });
    const diff = make({
      deps: {
        alpha: { license: "MIT", text: MIT_TEXT },
        gamma: { license: "MIT", text: MIT_TEXT.replace("Somebody", "Somebody Else") },
      },
    });
    try {
      const texts = (root: string): string[] => {
        notices(root);
        const gen = readFileSync(join(root, "src/generated/notices.ts"), "utf8");
        return JSON.parse(/LICENSE_TEXTS: readonly string\[\] = (\[.*?\]);/s.exec(gen)![1]);
      };
      expect(texts(same), "two identical texts were stored twice").toHaveLength(1);
      expect(texts(diff), "two DIFFERENT copyright lines were merged into one").toHaveLength(2);
    } finally {
      rmSync(same, { recursive: true, force: true });
      rmSync(diff, { recursive: true, force: true });
    }
  });

  it("⚠ --check reports drift rather than rewriting", () => {
    const root = make({ deps: { alpha: { license: "MIT", text: MIT_TEXT } } });
    try {
      expect(notices(root).code).toBe(0);
      expect(notices(root, "--check").out).toContain("in sync");
      writeFileSync(join(root, "src/generated/notices.ts"), "// tampered\n");
      const after = notices(root, "--check");
      expect(after.code).not.toBe(0);
      expect(after.out).toContain("is stale");
      expect(readFileSync(join(root, "src/generated/notices.ts"), "utf8"), "--check rewrote the file").toContain(
        "tampered",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000); // ⚠ runs the notices tool over every dependency; measured 2862ms, so the 5s DEFAULT left 1.75x and the suite went red when ONE unrelated test file was added. See arrangementLongSegment.test.ts's commit.
});

describe("⚠ what this file does NOT cover", () => {
  /**
   * ⚠⚠ **A STATED LIMIT, asserted so it cannot quietly become false.** Every run
   * above passes `--npm-only`, so the cargo walk — which is where the Rust
   * dependencies that ship in the binary come from — is untested here. It needs
   * `cargo metadata`, which lives in the `amdr-build` container.
   *
   * This pins that the flag still exists and still means what the limit assumes.
   * If `--npm-only` is removed or renamed, every test above silently starts
   * exercising something different, or failing for a reason unrelated to its
   * subject.
   */
  it("⛔ --npm-only is still the flag that skips cargo, so the limit above is real", () => {
    const src = readFileSync(SCRIPT, "utf8");
    expect(src).toContain('const NPM_ONLY = process.argv.includes("--npm-only")');
    expect(src, "the cargo walk is no longer guarded by NPM_ONLY").toMatch(/if \(!NPM_ONLY\) \{/);
    expect(existsSync(SCRIPT)).toBe(true);
  });
});
