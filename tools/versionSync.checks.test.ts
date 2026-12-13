import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

/**
 * `tools/version-sync.mjs` — one source of truth for what build this is.
 *
 * Fifth of the six untested release tools, and the most depended-upon: `npm
 * test` runs it first, CI runs it, `release.mjs` checks it at step 2 and writes
 * with it at step 8, and `update-proof.mjs` re-applies its endpoint afterwards.
 *
 * ⚠ Its `--check` path already ran on every single test invocation, so a GROSS
 * failure would have surfaced. What had no coverage is the derivation, the
 * validation, and the WRITE path — which rewrites `package.json`,
 * `tauri.conf.json`, `Cargo.toml` and `src/version.ts`.
 *
 * ⚠ `spawnSync`, not `execFileSync`: the latter returns only stdout on success,
 * so a warning on a zero-exit run is invisible to it. That cost a wrong
 * conclusion in `notices.checks.test.ts` earlier the same day.
 */

const SCRIPT = resolve(__dirname, "version-sync.mjs");

interface Fixture {
  version?: unknown;
  channel?: unknown;
  counter?: unknown;
  releasedOn?: unknown;
  betaWave?: unknown;
  expiryDays?: unknown;
  /** whole endpoints array, to exercise the updater check */
  endpoints?: string[];
  productName?: string;
  /** CHANGELOG.md contents — what `isReleased` is derived from */
  changelog?: string;
  /** COMMAND_REGISTER.html contents — absent unless given */
  register?: string;
}

const ENDPOINT = "https://github.com/amalgative/Draft/releases/download/updates-beta/{{target}}-{{arch}}.json";

function make(f: Fixture = {}): string {
  const root = mkdtempSync(join(tmpdir(), "version-sync-"));
  const v: Record<string, unknown> = {
    version: "0.5.0",
    channel: "beta",
    counter: 1,
    releasedOn: "2026-08-18",
    betaWave: 1,
    expiryDays: 120,
  };
  for (const k of ["version", "channel", "counter", "releasedOn", "betaWave", "expiryDays"] as const) {
    if (k in f) v[k] = f[k];
  }
  writeFileSync(join(root, "version.json"), JSON.stringify(v, null, 2) + "\n");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "amalgative-draft", version: "0.0.0" }, null, 2) + "\n",
  );
  mkdirSync(join(root, "src-tauri"), { recursive: true });
  writeFileSync(
    join(root, "src-tauri", "tauri.conf.json"),
    JSON.stringify(
      {
        productName: f.productName ?? "Amalgative Draft",
        version: "0.0.0",
        app: { windows: [{ title: "placeholder" }] },
        plugins: { updater: { endpoints: f.endpoints ?? [ENDPOINT] } },
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(join(root, "src-tauri", "Cargo.toml"), '[package]\nname = "draft"\nversion = "0.0.0"\n');
  mkdirSync(join(root, "src"), { recursive: true });
  if (f.changelog !== undefined) writeFileSync(join(root, "CHANGELOG.md"), f.changelog);
  if (f.register !== undefined) writeFileSync(join(root, "COMMAND_REGISTER.html"), f.register);
  return root;
}

function sync(root: string, ...flags: string[]): { code: number; out: string } {
  const r = spawnSync(process.execPath, [SCRIPT, ...flags], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

const read = (root: string, rel: string): string => readFileSync(join(root, rel), "utf8");

describe("⚠ the write path — what it actually rewrites", () => {
  it("⚠ all four targets, from version.json alone", () => {
    const root = make();
    try {
      const { code, out } = sync(root);
      expect(code, out).toBe(0);
      expect(JSON.parse(read(root, "package.json")).version, "package.json takes the CANONICAL form").toBe(
        "0.5.0-beta.1",
      );
      const conf = JSON.parse(read(root, "src-tauri/tauri.conf.json"));
      // ⚠ NUMERIC ONLY. The MSI ProductVersion takes numeric fields, and Tauri's
      // schema does not reject a prerelease string — the BUNDLER is where it
      // would fail, which is the worst moment to find out.
      expect(conf.version).toBe("0.5.0");
      expect(read(root, "src-tauri/Cargo.toml")).toContain('version = "0.5.0"');
      expect(read(root, "src/version.ts")).toContain('canonical: "0.5.0-beta.1"');
      expect(read(root, "src/version.ts")).toContain('display: "0.5.0 B1"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ the window title carries the version on every channel EXCEPT release", () => {
    const beta = make();
    const rel = make({ channel: "release" });
    try {
      sync(beta);
      sync(rel);
      const titleOf = (r: string): string =>
        JSON.parse(read(r, "src-tauri/tauri.conf.json")).app.windows[0].title;
      expect(titleOf(beta), "a tester's screenshot is often the whole bug report").toBe("Amalgative Draft 0.5.0 B1");
      expect(titleOf(rel), "a shipped product with a version in its title bar looks unfinished").toBe(
        "Amalgative Draft",
      );
    } finally {
      rmSync(beta, { recursive: true, force: true });
      rmSync(rel, { recursive: true, force: true });
    }
  });

  it("⚠ the endpoint is DERIVED from the channel — that channel's feed release", () => {
    const root = make({ channel: "rc" });
    try {
      sync(root);
      const eps = JSON.parse(read(root, "src-tauri/tauri.conf.json")).plugins.updater.endpoints;
      // ⚠ Since 2026-10-27 the feeds are GitHub releases (`tools/releaseLayout.mjs`); until
      // then this was dl.amalgative.com/draft/rc/…, the package slug in the path.
      expect(eps[0]).toBe("https://github.com/amalgative/Draft/releases/download/updates-rc/{{target}}-{{arch}}.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **`endpoints[0]` WAS THE ONLY ONE CHECKED, AND TAURI TRIES THEM ALL.**
 *
 * Measured in a fixture: one endpoint reports *"in sync"*; adding a second
 * `http://192.0.2.7:8788/…` beside it **still reports "in sync"**.
 *
 * ⚠ Not hypothetical plumbing. `update-proof.mjs` deliberately rewrites this to
 * `http://localhost:8788/…` to run the W2 proof, and its `restore` step is what
 * puts it back. A restore leaving two entries would leave a build polling an
 * attacker-rewritable path, with every check in the repository still passing.
 */
describe("⛔ the updater endpoint list", () => {
  it("⛔ a SECOND endpoint beside the right one is drift", () => {
    const root = make({ endpoints: [ENDPOINT, "http://192.0.2.7:8788/draft/beta/{{target}}-{{arch}}.json"] });
    try {
      sync(root); // settle everything else so only the endpoint can differ
      writeFileSync(
        join(root, "src-tauri", "tauri.conf.json"),
        JSON.stringify(
          {
            ...JSON.parse(read(root, "src-tauri/tauri.conf.json")),
            plugins: {
              updater: { endpoints: [ENDPOINT, "http://192.0.2.7:8788/draft/beta/{{target}}-{{arch}}.json"] },
            },
          },
          null,
          2,
        ) + "\n",
      );
      const { code, out } = sync(root, "--check");
      expect(code, "a second, insecure endpoint reported as in sync").not.toBe(0);
      expect(out).toContain("tauri.conf.json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — exactly the right single endpoint is in sync", () => {
    const root = make();
    try {
      sync(root);
      const { code, out } = sync(root, "--check");
      expect(code, `a correct config was reported as drifted:\n${out}`).toBe(0);
      expect(out).toContain("in sync");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ and a WRONG single endpoint is still drift", () => {
    const root = make();
    try {
      sync(root);
      const conf = JSON.parse(read(root, "src-tauri/tauri.conf.json"));
      // ⚠ The address every copy up to 0.6.5 polls: right then, drift now.
      conf.plugins.updater.endpoints = ["https://dl.amalgative.com/draft/beta/{{target}}-{{arch}}.json"];
      writeFileSync(join(root, "src-tauri", "tauri.conf.json"), JSON.stringify(conf, null, 2) + "\n");
      expect(sync(root, "--check").code).not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⚠⚠⚠ **EVERY FIELD THAT REACHES GENERATED CODE MUST BE VALIDATED, and three
 * were not.** `betaWave`, `expiryDays` and `counter` are interpolated RAW into
 * `src/version.ts`.
 *
 * Measured: `"expiryDays": "120 days"` produced `expiryDays: 120 days,` — the
 * run reported `wrote 1 file(s)` and exited 0, and the damage surfaced later as
 * a `tsc` parse error inside GENERATED code, which is the worst place to start
 * reading. `npm test` runs this first, so the whole suite dies on a syntax error
 * nobody wrote.
 */
/**
 * ⛔ **THE COMMAND REGISTER'S STAMP** (decided 2026-10-03, REVIEW_SWEEP Q13). It
 * said 0.6.3 B for weeks after 0.6.5 shipped because nothing derived it. Now the
 * sync writes it, `--check` reports it, and a stamp the sync cannot find is
 * refused rather than silently left alone.
 */
describe("⛔ the Command Register's version stamp", () => {
  const REGISTER = (stamp: string): string =>
    `<div class="stamp">\n  AMALGATIVE DRAFT <b>${stamp}</b> + main<br>\n  BRANCH <b>main</b><br>\n</div>\n`;

  it("⛔ the sync rewrites a stale stamp, and keeps everything around it", () => {
    const root = make({ register: REGISTER("0.4.9 B") });
    try {
      const { code, out } = sync(root);
      expect(code, out).toBe(0);
      expect(read(root, "COMMAND_REGISTER.html")).toBe(REGISTER("0.5.0 B1"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ --check names a stale stamp as drift", () => {
    const root = make({ register: REGISTER("0.5.0 B1") });
    try {
      sync(root); // settle everything else so only the stamp can differ
      writeFileSync(join(root, "COMMAND_REGISTER.html"), REGISTER("0.4.9 B"));
      const { code, out } = sync(root, "--check");
      expect(code, "a stale register stamp reported as in sync").not.toBe(0);
      expect(out).toContain("COMMAND_REGISTER.html");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — a current stamp is in sync", () => {
    const root = make({ register: REGISTER("0.4.9 B") });
    try {
      sync(root);
      const { code, out } = sync(root, "--check");
      expect(code, `a current stamp was reported as drifted:\n${out}`).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a register whose stamp cannot be found is REFUSED, not skipped", () => {
    const root = make({ register: '<div class="stamp">Amalgative Draft 0.4.9</div>\n' });
    try {
      const { code, out } = sync(root, "--check");
      expect(code, "an unfindable stamp would read as in sync forever").not.toBe(0);
      expect(out).toMatch(/version stamp, found 0/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ no register at all is skipped — the fixtures and other checkouts", () => {
    const root = make();
    try {
      sync(root);
      expect(sync(root, "--check").code).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⛔ malformed input is refused before it becomes code", () => {
  const bad: [string, Fixture, string][] = [
    ["a version that is not X.Y.Z", { version: "0.5" }, "version must be X.Y.Z"],
    ["an unknown channel", { channel: "canary" }, "channel must be one of"],
    ["a releasedOn that is not a date", { releasedOn: "August" }, "releasedOn must be YYYY-MM-DD"],
    ["a releasedOn in the future", { releasedOn: "2099-01-01" }, "is in the future"],
    ["expiryDays as a string", { expiryDays: "120 days" }, "expiryDays must be a number"],
    // ⛔ The mirror of the never-expiring beta: a build already expired when made.
    // Finite, so the isCount check above accepts all three — and the generator
    // exits 0, tsc passes, the artefacts sign, and the publish completes. The
    // failure lands on a tester AFTER the irreversible step, never on us before it.
    ["expiryDays of zero", { expiryDays: 0 }, "greater than zero"],
    ["a negative expiryDays", { expiryDays: -30 }, "greater than zero"],
    ["a fractional expiryDays", { expiryDays: 0.5 }, "greater than zero"],
    ["betaWave as a string", { betaWave: "wave one" }, "betaWave must be a number"],
    ["counter that is not a number", { counter: "many" }, "counter must be a whole number"],
  ];

  for (const [label, fixture, message] of bad) {
    it(`⛔ ${label}`, () => {
      const root = make(fixture);
      try {
        const { code, out } = sync(root);
        expect(code, `${label} was accepted`).not.toBe(0);
        expect(out).toContain(message);
        expect(
          () => read(root, "src/version.ts"),
          "a malformed version.json still produced a generated file",
        ).toThrow();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  /**
   * ⚠ The control. Every assertion above is satisfied by a tool that refuses
   * everything, and this is a validator — the shape most prone to it.
   */
  it("⚠ CONTROL — null is a legitimate value for both optional fields", () => {
    const root = make({ betaWave: null, expiryDays: null });
    try {
      const { code, out } = sync(root);
      expect(code, out).toBe(0);
      const ts = read(root, "src/version.ts");
      expect(ts).toContain("expiryDays: null");
      expect(ts, "a build with no expiry must never compute one").toContain("EXPIRES_AT_MS");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⛔⛔ **AN OMITTED EXPIRY AND A DECIDED ONE WERE THE SAME BUILD.**
   *
   * `expiryDays: ${v.expiryDays ?? "null"}` renders an ABSENT key and an explicit
   * `null` identically, and `EXPIRES_AT_MS === null` never elapses. Measured
   * before the fix: a beta with no `expiryDays` line exited 0 and generated
   * output byte-identical to the CONTROL above. So a beta that never expires was
   * one forgotten line away, and nothing downstream could tell it from a
   * decision — which is the whole difference, and the only thing restored here.
   * `null` stays legal; somebody now has to write it.
   *
   * ⚠ The trap in testing this, from amalgative-sequence-08 who hit its mirror:
   * a fixture built the obvious way can silently test the case you are
   * contrasting AGAINST. `JSON.stringify` drops an `undefined` value, which is
   * what omits the key here — but if that ever changed, this would quietly
   * become a second copy of the CONTROL and pass. So the fixture's own text is
   * asserted before the run.
   */
  it("⛔⛔ a beta with NO expiryDays key is refused — it would never expire", () => {
    const root = make({ expiryDays: undefined });
    try {
      const written = read(root, "version.json");
      expect(written, "the fixture did not actually omit the key").not.toContain("expiryDays");

      const { code, out } = sync(root);
      expect(code, "a beta with no expiry was accepted").not.toBe(0);
      expect(out).toContain("expiryDays is missing");
      expect(
        () => read(root, "src/version.ts"),
        "a beta with no expiry still produced a generated file",
      ).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /**
   * ⛔⛔ **THIS CASE CANNOT BE BUILT FROM A VALUE — only from raw JSON TEXT.**
   *
   * `JSON.stringify(Infinity)` is `"null"`. So the obvious fixture — passing
   * `{ expiryDays: Infinity }` through `make()` — writes `"expiryDays": null`,
   * which is the LEGAL value, and the test then asserts a refusal that never
   * comes. I wrote exactly that first and it failed, in the same change where I
   * was crediting amalgative-sequence-08 for the warning.
   *
   * `1e999` in the file parses to Infinity, generates the valid literal
   * `expiryDays: Infinity,`, compiles, and makes EXPIRES_AT_MS infinite — a beta
   * that never expires, from a build indistinguishable from a correct one.
   * `Number.isFinite` in `isCount` already refuses it; this pins that it does,
   * because nothing else in this file can reach the case.
   */
  it("⛔⛔ expiryDays of 1e999 is refused — it parses to Infinity, not to null", () => {
    const root = make();
    try {
      const raw = read(root, "version.json").replace(/"expiryDays":\s*120/, '"expiryDays": 1e999');
      expect(raw, "the fixture did not actually carry 1e999").toContain("1e999");
      expect(
        JSON.parse(raw).expiryDays,
        "the fixture text does not parse to Infinity, so this tests nothing",
      ).toBe(Infinity);
      writeFileSync(join(root, "version.json"), raw);

      const { code, out } = sync(root);
      expect(code, "an infinite expiry was accepted").not.toBe(0);
      expect(out).toContain("expiryDays must be a number");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ CONTROL — a release has no expiry to state, so an absent key is fine", () => {
    const root = make({ channel: "release", expiryDays: undefined });
    try {
      const { code, out } = sync(root);
      expect(code, out).toBe(0);
      expect(read(root, "src/version.ts")).toContain("expiryDays: null");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("⚠ --check ignores what moves on every commit", () => {
  /**
   * ⚠ The commit hash and dirty flag change constantly, so `version.ts` is
   * compared on everything EXCEPT those — otherwise `--check` would fail on
   * every clean checkout and get switched off. This pins that the exemption is
   * NARROW: it must not swallow a real change.
   */
  it("⛔ a changed releasedOn is drift even though `full` also contains it", () => {
    const root = make();
    try {
      sync(root);
      expect(sync(root, "--check").code).toBe(0);
      const v = JSON.parse(read(root, "version.json"));
      v.releasedOn = "2026-08-01";
      writeFileSync(join(root, "version.json"), JSON.stringify(v, null, 2) + "\n");
      const { code, out } = sync(root, "--check");
      expect(code, "a changed release date passed — it gates update entitlement").not.toBe(0);
      expect(out).toContain("src/version.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ a hand-edited commit hash is NOT drift — that is the exemption working", () => {
    const root = make();
    try {
      sync(root);
      const ts = read(root, "src/version.ts").replace(/commit: "[^"]*"/, 'commit: "deadbee"');
      writeFileSync(join(root, "src/version.ts"), ts);
      expect(sync(root, "--check").code, "the commit exemption stopped working").toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * ⛔⛔ **NOTHING ASSERTED THAT AN EXCLUSION ACTUALLY EXCLUDES.**
 *
 * `--check` compares the generated `src/version.ts` against the file on disk,
 * minus four fields that move on their own — `commit`, `dirty`, `full`,
 * `builtOn`. Without that, the check would fail on every clean checkout and get
 * switched off. **The exclusions were written as unanchored regexes with no
 * `/g`, so the FIRST match in the file won** — and `src/version.ts` carries a
 * prose header. A comment line reading `// dirty: true and a releasedOn 27 days
 * stale…` consumed the `dirty` exclusion, and the real field two dozen lines
 * below survived into the comparison.
 *
 * ⚠⚠ **The effect was a false DRIFT, and it was invisible here for the worst
 * possible reason**: this repository's main checkout is permanently modified —
 * `surface.json` is rewritten by every test run — so the committed `dirty: true`
 * matched and `--check` passed. It failed only in a CLEAN tree, which is every
 * detached verification worktree, which is exactly the tree a push is gated on.
 * **The one place it had to work was the only place it did not.**
 *
 * ⚠ Only one of the four patterns broke, and only because prose supplied a
 * second occurrence of that one token. The defect was latent in all four.
 *
 * ⛔ And the comment that consumed the exclusion was the comment explaining the
 * very flag the field records — I wrote it. **Prose about a field is a second
 * occurrence of that field's name, and an unanchored pattern cannot tell them
 * apart.**
 *
 * ⚠ These are behavioural: they drive the real CLI over a real fixture and read
 * its exit code. A test asserting *"the regexes are anchored"* would be a
 * weaker thing — it would pass for an anchored pattern that excluded the wrong
 * field, and it would need rewriting the day the mechanism changes.
 */
describe("⛔ an exclusion must exclude the FIELD, not the first mention of it", () => {
  const generate = (root: string): string => {
    const wrote = sync(root);
    expect(wrote.code, wrote.out).toBe(0);
    return join(root, "src", "version.ts");
  };
  const edit = (p: string, f: (s: string) => string): void =>
    writeFileSync(p, f(readFileSync(p, "utf8") as string));

  it("⚠ CONTROL — an untouched generated file reads in sync", () => {
    const root = make();
    try {
      generate(root);
      expect(sync(root, "--check").code, "a freshly written file drifted from itself").toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔⛔ THE REGRESSION — a tree differing ONLY in an exempt field reads in sync", () => {
    const root = make();
    try {
      const p = generate(root);
      const lines = (readFileSync(p, "utf8") as string).split("\n");
      const isField = (l: string) => /^\s*dirty: (true|false),$/.test(l);

      /**
       * ⚠⚠ **The precondition that makes this a REGRESSION test rather than a
       * mild one.** The generated header carries prose naming `dirty:` ABOVE the
       * field, and that second occurrence is what the unanchored exclusion
       * consumed. If the header is ever reworded the collision disappears and
       * this quietly becomes a weaker test — so it says so instead.
       */
      const prose = lines.findIndex((l) => /dirty: true/.test(l) && !isField(l));
      const field = lines.findIndex(isField);
      expect(prose, "the generated header no longer mentions `dirty:` — this has stopped being a regression test").toBeGreaterThanOrEqual(0);
      expect(field, "no `dirty` field in the generated file").toBeGreaterThanOrEqual(0);
      expect(field, "the prose must come BEFORE the field, or the first match is the field anyway").toBeGreaterThan(prose);

      edit(p, (s) =>
        s.replace(/^(\s*dirty: )(true|false)(,)$/m, (_, x, y, z) => `${x}${y === "true" ? "false" : "true"}${z}`),
      );
      const r = sync(root, "--check");
      expect(
        r.code,
        `an exempt field read as drift — the prose above it consumed the exclusion:\n${r.out}`,
      ).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⚠ the other three exemptions hold too", () => {
    // Only `dirty` broke, because only it had a second occurrence in prose. The
    // defect was latent in all four patterns, so all four are asked.
    const root = make();
    try {
      const p = generate(root);
      edit(p, (s) =>
        s
          .replace(/^(\s*commit: )"[^"]*"(,)$/m, '$1"deadbee"$2')
          .replace(/^(\s*full: )"[^"]*"(,)$/m, '$1"Something Else 9.9.9 B9 (deadbee, built 1999-01-01)"$2')
          .replace(/^(\s*builtOn: )"[^"]*"(,)$/m, '$1"1999-01-01"$2'),
      );
      const r = sync(root, "--check");
      expect(r.code, `an exempt field read as drift:\n${r.out}`).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("⛔ a tree differing in a NON-exempt field still drifts", () => {
    // Vacuity for all three above: a check that never reported drift would
    // satisfy every one of them and be worth nothing.
    const root = make();
    try {
      const p = generate(root);
      edit(p, (s) => s.replace(/^(\s*releasedOn: )"[^"]*"(,)$/m, '$1"1999-01-01"$2'));
      expect(sync(root, "--check").code, "a real drift was tolerated").not.toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/**
 * `isReleased` — one fact, and three apps must not answer it differently.
 *
 * ⚠⚠ Converged with Redline and Sequence on 2026-09-14. Draft's rule matched the
 * CANONICAL spelling only and accepted any text after the em-dash, so two
 * headings were read wrongly. Both were LATENT here — Draft's CHANGELOG carries
 * only `## Unreleased` — which is why nothing caught them: a rule can be wrong
 * for weeks while the only input it ever sees happens to be handled correctly.
 *
 * ⛔ It matters because `releasedOn` is a placeholder until a release cuts, and
 * `isReleased` is what tells the About box and the BETA EXPIRY to distrust it.
 * A build wrongly believing itself released dates itself to a placeholder and
 * starts its expiry clock there — see `src/betaExpiry.test.ts`.
 */
describe("⛔ isReleased — derived from CHANGELOG.md, and converged across the family", () => {
  const isReleasedOf = (changelog: string): boolean => {
    const root = make({ changelog });
    try {
      const { code, out } = sync(root);
      expect(code, out).toBe(0);
      return /isReleased: true/.test(read(root, "src/version.ts"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("a canonical heading with a real date IS released", () => {
    expect(isReleasedOf("## 0.5.0-beta.1 — 2026-09-20\n")).toBe(true);
  });

  /** ⛔ Sequence's finding: it writes released headings in the DISPLAY form. */
  it("⚠ a DISPLAY heading with a real date is also released", () => {
    expect(isReleasedOf("## 0.5.0 B1 — 2026-09-20\n")).toBe(true);
  });

  /**
   * ⛔⛔ The one that was wrong: a heading saying IN WORDS that it is not
   * released was read as proof that it is, because the old pattern required only
   * an em-dash and any text after it.
   */
  it("⛔ a heading that says 'unreleased' is NOT released", () => {
    expect(isReleasedOf("## 0.5.0-beta.1 — unreleased\n")).toBe(false);
  });

  it("⚠ and the check is case-insensitive about it", () => {
    expect(isReleasedOf("## 0.5.0 B1 — Unreleased\n")).toBe(false);
  });

  it("a bare '## Unreleased' section is not a release heading", () => {
    expect(isReleasedOf("## Unreleased\n\n- something\n")).toBe(false);
  });

  /** ⚠ The control: ANOTHER version's release says nothing about this one. */
  it("⛔ a different version's release heading does not make THIS build released", () => {
    expect(isReleasedOf("## 0.5.0-beta.2 — 2026-09-20\n")).toBe(false);
  });

  it("no CHANGELOG at all is not released", () => {
    expect(isReleasedOf("")).toBe(false);
  });
});
