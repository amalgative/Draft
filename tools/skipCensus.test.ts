import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { execFileSync } from "node:child_process";
// @ts-expect-error no @types/node in this app tsconfig
import { join, resolve } from "node:path";

/**
 * ⛔ **Every skip in the suite says why — and a gate on a PRIVATE FIXTURE goes through the
 * helpers, never a bare `describe.skipIf`.**
 *
 * Draft 0.6.6 is published as a clean snapshot without the private test root
 * (`src/testing/privateRoot.ts`). The 0.6.6 readiness check ran the snapshot's suite with that
 * root empty and found 236 tests in 43 files skipped with NO reason a reader could see —
 * `describe.skipIf(!existsSync(CORPUS))(…)` reports "skipped" and nothing else — beside 228
 * that said `SKIPPED: private fixtures absent under …` because they went through
 * `describePrivate` / `itPrivate`. fix/088 moved all of them onto the helpers
 * (`withPrivate`, `describePrivate`, `itPrivate`, and `runUnless` for a reason that is not a
 * private fixture), each naming what it needs.
 *
 * This census keeps it that way. It finds every vitest skip FORM in every source that imports
 * vitest — `x.skipIf(…)`, `x.runIf(…)`, `x.skip(…)`, and `x.skip` taken as a value, whatever
 * `x` is called, so an alias (`const d = describe.skip`) is found where it is made — and
 * refuses any that is not on `ALLOWED` below, site by site, each with its reason. A gate on a
 * private fixture cannot be allowed: the allowed sites are checked to name none of the
 * private-root helpers.
 *
 * ⚠ What it reads: CODE only. Comments, string and template text and regex literals are
 * blanked first (a template's `${…}` stays code), so prose that names `describe.skipIf`, a
 * title that quotes it and a detector's regex are not sites — and `src/testing/privateFixtures.ts`,
 * where the helpers themselves call `describe.skip`, is the one file not read.
 *
 * ⚠ What it cannot see, stated: a skip with no vitest form at all — `if (!existsSync(x))
 * return;` inside a test reports a PASS, not a skip — and a skip reached by computed member
 * access (`describe["skip"]`) or by destructuring (`const { skip } = describe`).
 */

const ROOT = resolve(__dirname, "..");
const HELPER = "src/testing/privateFixtures.ts";

/**
 * Each bare skip form left, with why it is not a private-fixture gate. `site` is the form as
 * the census prints it; `count` how often the file has it.
 */
const SIBLING =
  "a SIBLING repository's checkout is absent (read at its origin/main), not a private fixture; the suite's name already " +
  "says `NOT COMPARED` and where it looked, and src/siblingRepoNames.test.ts classifies the gate";
const ALLOWED: readonly { file: string; site: string; count: number; why: string }[] = [
  { file: "src/ipc/printDrift.test.ts", site: "const describeIf = theirs === null ? describe.skip : describe;", count: 1, why: SIBLING },
  { file: "src/licensingVendorDrift.test.ts", site: "const describeIf = licencePresent ? describe : describe.skip;", count: 1, why: SIBLING },
  { file: "src/net/versionDrift.test.ts", site: "const describeIf = server === null ? describe.skip : describe;", count: 1, why: SIBLING },
  { file: "src/updaterVendorDrift.test.ts", site: "const describeIf = modulePresent ? describe : describe.skip;", count: 1, why: SIBLING },
  {
    file: "src/ui/common/chooserDrift.test.ts",
    site: "const describeIf = theirs === null ? describe.skip : describe;",
    count: 1,
    why: `${SIBLING}. And ui/common is PORTABLE — copied into the sibling apps — so it may import nothing outside itself, the helpers included`,
  },
  {
    file: "src/ui/common/plotDrift.test.ts",
    site: "const describeIf = theirs === null ? describe.skip : describe;",
    count: 1,
    why: `${SIBLING}. And ui/common is PORTABLE, so it may import nothing outside itself`,
  },
  {
    file: "src/ui/common/portableDrift.test.ts",
    site: "const describeIf = ABSENT ? describe.skip : describe;",
    count: 1,
    why: `${SIBLING}. And ui/common is PORTABLE, so it may import nothing outside itself`,
  },
  {
    file: "src/ui/livePlotExact.test.ts",
    site: 'describe.skipIf(typeof tools === "string")',
    count: 1,
    why: "poppler or a Node canvas for pdf.js is missing on this machine, not a private fixture; the block's NAME is built with `NOT COMPARED: <what is missing>`",
  },
  {
    file: "tools/noticesShipped.test.ts",
    site: "it.skipIf(cargoFound === 0)",
    count: 1,
    why: "no cargo registry holding the shipped crates on this machine, not a private fixture; the test's title carries `(SKIPPED: …)` exactly when it skips",
  },
];

/* -- reading code ------------------------------------------------------------------ */

const KEYWORDS_BEFORE_REGEX = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", "instanceof"]);

/**
 * `src` with comments, string and template TEXT and regex literal bodies replaced by spaces,
 * newlines kept, so every offset is the same as in `src`. A template's `${…}` is code.
 */
export function codeOnly(src: string): string {
  const out = src.split("");
  const blank = (i: number) => {
    if (out[i] !== "\n") out[i] = " ";
  };
  /** Each open template's brace depth at its `${`, innermost last. */
  const templates: number[] = [];
  let depth = 0;
  let i = 0;
  let lastSig = ""; // the last significant code character, or a keyword
  const n = src.length;
  const inTemplateText = (): void => {
    // at src[i] just after an opening ` or a closing } of `${…}`
    while (i < n) {
      const c = src[i]!;
      if (c === "\\") {
        blank(i);
        if (i + 1 < n) blank(i + 1);
        i += 2;
      } else if (c === "`") {
        i++;
        lastSig = ")"; // a template is a value
        return;
      } else if (c === "$" && src[i + 1] === "{") {
        templates.push(depth);
        depth++;
        i += 2;
        lastSig = "{";
        return;
      } else {
        blank(i);
        i++;
      }
    }
  };
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") blank(i++);
    } else if (c === "/" && d === "*") {
      blank(i++);
      blank(i++);
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) blank(i++);
      if (i < n) {
        blank(i++);
        blank(i++);
      }
    } else if (c === '"' || c === "'") {
      i++;
      while (i < n && src[i] !== c && src[i] !== "\n") {
        if (src[i] === "\\") blank(i++);
        blank(i++);
      }
      i++;
      lastSig = ")";
    } else if (c === "`") {
      i++;
      inTemplateText();
    } else if (c === "}" && templates.length && depth - 1 === templates[templates.length - 1]) {
      templates.pop();
      depth--;
      i++;
      inTemplateText();
    } else if (c === "/" && (lastSig === "" || /[(,=:[!&|?{};+\-*%<>~^]/.test(lastSig) || KEYWORDS_BEFORE_REGEX.has(lastSig))) {
      // a regex literal
      i++;
      let cls = false;
      while (i < n && src[i] !== "\n") {
        const r = src[i]!;
        if (r === "\\") {
          blank(i++);
          blank(i++);
          continue;
        }
        if (r === "[") cls = true;
        else if (r === "]") cls = false;
        else if (r === "/" && !cls) break;
        blank(i++);
      }
      i++;
      while (i < n && /[a-z]/.test(src[i]!)) i++;
      lastSig = ")";
    } else {
      if (c === "{") depth++;
      else if (c === "}") depth--;
      if (/[A-Za-z_$]/.test(c)) {
        let j = i;
        while (j < n && /[\w$]/.test(src[j]!)) j++;
        lastSig = src.slice(i, j);
        i = j;
        continue;
      }
      if (!/\s/.test(c)) lastSig = c;
      i++;
    }
  }
  return out.join("");
}

/** The balanced `( … )` starting at `open` in `src`, without the parentheses, or null. */
function balanced(code: string, src: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Every vitest skip form in `src`: `x.skipIf(cond)` and `x.runIf(cond)` as `x.skipIf(cond)`;
 * anything else — `x.skip(…)` called, or `x.skip` taken as a value — as its whole line.
 */
export function skipSites(src: string): string[] {
  const code = codeOnly(src);
  const sites: string[] = [];
  for (const m of code.matchAll(/([A-Za-z_$][\w$]*)\s*\.\s*(skipIf|runIf|skip)\b/g)) {
    const at = m.index!;
    const after = at + m[0].length;
    const open = code.slice(after).search(/\S/) + after;
    if ((m[2] === "skipIf" || m[2] === "runIf") && code[open] === "(") {
      const cond = balanced(code, src, open);
      sites.push(`${m[1]}.${m[2]}(${squash(cond ?? "?")})`);
    } else {
      const start = src.lastIndexOf("\n", at) + 1;
      const end = src.indexOf("\n", at);
      sites.push(squash(src.slice(start, end < 0 ? undefined : end)));
    }
  }
  return sites;
}

/* -- the files ----------------------------------------------------------------------- */

/** Every source that imports vitest: tracked, or — in a copy without `.git` — on disk. */
function vitestSources(): string[] {
  const ok = (f: string) => /\.(ts|tsx|mts|mjs|js)$/.test(f) && !/(^|\/)node_modules\//.test(f);
  let files: string[] = [];
  try {
    files = (execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) as string)
      .split("\0")
      .filter((f: string) => f && ok(f) && existsSync(join(ROOT, f)));
  } catch {
    /* not a git checkout: walk the disk */
  }
  if (!files.length) {
    const walk = (rel: string) => {
      for (const name of readdirSync(join(ROOT, rel)) as string[]) {
        if (name === "node_modules" || name === ".git" || name === "dist" || name === "target") continue;
        const path = rel ? `${rel}/${name}` : name;
        if (statSync(join(ROOT, path)).isDirectory()) walk(path);
        else if (ok(path)) files.push(path);
      }
    };
    walk("");
  }
  return files.filter((f) => f !== HELPER && /from\s+["']vitest["']/.test(readFileSync(join(ROOT, f), "utf8") as string));
}

/** file → site → count, over the whole repository. */
function census(): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const f of vitestSources()) {
    const sites = skipSites(readFileSync(join(ROOT, f), "utf8") as string);
    if (!sites.length) continue;
    const m = new Map<string, number>();
    for (const s of sites) m.set(s, (m.get(s) ?? 0) + 1);
    out.set(f, m);
  }
  return out;
}

/** What names a private fixture: the private root's helpers, and the corpus variable they build. */
const PRIVATE_NAMES = /\b(corpusPath|privatePath|extractPath|realName|privateRoot|privateAbsence|homePath|privateJson|privateText|CORPUS)\b/;

/* -- the tests ------------------------------------------------------------------------- */

describe("⛔ the skip census", () => {
  it("⛔⛔ every bare skip form in the suite is on ALLOWED, with its reason — none is a private-fixture gate", () => {
    const found = census();
    const allowed = new Map(ALLOWED.map((a) => [`${a.file}\u0000${a.site}`, a]));
    const unlisted: string[] = [];
    const miscounted: string[] = [];
    for (const [file, sites] of found) {
      for (const [site, count] of sites) {
        const a = allowed.get(`${file}\u0000${site}`);
        if (!a) unlisted.push(`${file}: ${site}${count > 1 ? ` (×${count})` : ""}`);
        else if (a.count !== count) miscounted.push(`${file}: ${site} — ${count} here, ${a.count} allowed`);
      }
    }
    expect(
      unlisted,
      "a skip with no reason a reader can see. A private fixture goes through withPrivate([...]).describe/.it, " +
        "describePrivate or itPrivate (src/testing/privateFixtures.ts); any other reason through runUnless(why). " +
        "Only a skip whose reason is already in its title and that cannot use the helpers belongs on ALLOWED",
    ).toEqual([]);
    expect(miscounted).toEqual([]);
  });

  it("⛔ every ALLOWED site still exists — a stale allowance is a hole waiting for a new skip", () => {
    const found = census();
    const stale = ALLOWED.filter((a) => !found.get(a.file)?.has(a.site)).map((a) => `${a.file}: ${a.site}`);
    expect(stale).toEqual([]);
  });

  it("⛔ no ALLOWED site names a private fixture, and every one says why", () => {
    expect(ALLOWED.filter((a) => PRIVATE_NAMES.test(a.site)).map((a) => `${a.file}: ${a.site}`)).toEqual([]);
    expect(ALLOWED.filter((a) => a.why.trim().length < 20).map((a) => a.file)).toEqual([]);
  });

  it("⚠ VACUITY — it reads the suite, and the helpers are what the suite uses", () => {
    const files = vitestSources();
    expect(files.length, "the census read almost nothing").toBeGreaterThan(1000);
    const helperCalls = files
      .map((f) => codeOnly(readFileSync(join(ROOT, f), "utf8") as string).match(/\b(withPrivate|runUnless|describePrivate|itPrivate)\s*\(/g)?.length ?? 0)
      .reduce((a, b) => a + b, 0);
    expect(helperCalls, "the helpers are called almost nowhere, so this census is guarding an empty room").toBeGreaterThan(150);
  });
});

describe("⚠ the census's own instrument", () => {
  it("⛔ finds the bare forms: skipIf, runIf, a called skip, and an alias taken as a value", () => {
    const src = [
      "describe.skipIf(!existsSync(CORPUS))(\"real\", () => {});",
      "it.runIf(process.env.X === \"1\")(\"gen\", () => {});",
      "test.skip(\"later\", () => {});",
      "const describeIf = present ? describe : describe.skip;",
      "(RUN ? it : it.skip)(\"writes\", () => {});",
      "it(\"runtime\", (ctx) => { ctx.skip(); });",
    ].join("\n");
    expect(skipSites(src)).toEqual([
      "describe.skipIf(!existsSync(CORPUS))",
      'it.runIf(process.env.X === "1")',
      'test.skip("later", () => {});',
      "const describeIf = present ? describe : describe.skip;",
      '(RUN ? it : it.skip)("writes", () => {});',
      'it("runtime", (ctx) => { ctx.skip(); });',
    ]);
  });

  it("⚠ CONTROL — prose, titles and regexes that name the forms are not sites; a template's code is", () => {
    const src = [
      "// describe.skipIf(!existsSync(CORPUS)) in a comment",
      "/* it.skip( in a block comment */",
      'it("a title that says describe.skipIf(x)", () => {});',
      "const re = /describeIf|describe\\.skip/;",
      "const s = `text describe.skip ${describe.skip} more`;",
      "const half = a / b; const r = /it\\.skipIf/g;",
    ].join("\n");
    expect(skipSites(src)).toEqual(["const s = `text describe.skip ${describe.skip} more`;"]);
  });

  it("⚠ CONTROL — the helpers are not sites, and blanking keeps every offset", () => {
    const src = 'withPrivate([CORPUS]).describe("x", () => {});\nrunUnless(!RUN && "why").it("y", () => {}); // it.skip(\n';
    expect(skipSites(src)).toEqual([]);
    expect(codeOnly(src)).toHaveLength(src.length);
    expect(codeOnly(src).split("\n").length).toBe(src.split("\n").length);
  });
});
