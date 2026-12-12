#!/usr/bin/env node
/**
 * Third-party notices - generate `src/generated/notices.ts` for one app.
 *
 * ⚠⚠ **THIS IS A LICENCE OBLIGATION, NOT A COURTESY.** MIT, BSD-2/3-Clause and
 * Apache-2.0 all require the copyright notice and permission text to be
 * reproduced in a binary distribution. These apps ship pdf-lib, pdfjs-dist,
 * three, manifold-3d, rbush, dockview, React, Tauri, rusqlite, reqwest and their
 * transitive trees. Publishing a build without notices is a licence breach on
 * day one, quietly, for every one of them.
 *
 * ⚠ **It FAILS rather than warns when it cannot determine a licence.** A notices
 * screen that silently omits a dependency is worse than none: it looks like
 * compliance. The same run is therefore also the copyleft audit - anything
 * GPL/AGPL in the shipped bundle surfaces here.
 *
 * ⚠ Written while Draft was a closed beta. Draft is Apache-2.0 from 0.6.6
 * (ruled 2026-10-10), and the audit stands: a copyleft component would put
 * terms on the bundle that Apache-2.0 does not, so it still needs a decision
 * rather than a quiet listing.
 *
 * ⚠ **Runtime dependencies only** (`--omit=dev`). Vite, vitest and typescript do
 * not ship, so listing them would pad the screen with software the user does not
 * have.
 *
 * Usage:  node tools/notices.mjs [--npm-only] [--check] [--require-bundle]
 * Exit:   0 written / in sync | 1 a licence could not be determined, or drifted
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";

const NPM_ONLY = process.argv.includes("--npm-only");
const CHECK = process.argv.includes("--check");
/**
 * ⚠⚠ **THE EXCLUSION AUDIT NEEDS A BUNDLE, AND MOST CALLERS HAVE NONE.**
 *
 * `EXCLUDE` decides what is emitted, so it is applied on every run. Whether each
 * exclusion is still TRUE can only be answered against a built `dist/` — and
 * `release.mjs` checks notices at step 2 and builds at step 10, so the caller
 * that matters most has no bundle at the moment it asks.
 *
 * Making the absence a hard failure everywhere fixed the silence and created a
 * worse problem: a correct release blocked by a check that could not have run.
 * So the strictness is a FLAG, and the release script passes it after the build.
 *
 *   (default)          audit if a fresh bundle is there, say so loudly if not
 *   --require-bundle   the absence is a FAILURE — used once, after the build
 *
 * ⚠ The default is deliberately not silent. A note nobody reads is the state
 * this was in; a note that names what was skipped is at least visible in a log.
 */
const REQUIRE_BUNDLE = process.argv.includes("--require-bundle");
const OUT = "src/generated/notices.ts";

/** Licences that are fine to ship in Draft's Apache-2.0 bundle, given attribution. */
const PERMISSIVE =
  /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|Unlicense|CC0-1\.0|Zlib|BlueOak-1\.0\.0|MPL-2\.0|Python-2\.0|WTFPL|CC-BY-4\.0|OFL-1\.1|Unicode-3\.0|Unicode-DFS-2016|CDLA-Permissive-1\.0|CDLA-Permissive-2\.0|Apache-2\.0 WITH LLVM-exception)$/;

/**
 * ⚠⚠ **Copyleft. `LGPL` must be matched EXPLICITLY.**
 *
 * The first version of this pattern read `(^|[^A-Za-z])(GPL-|AGPL-|…)`, and the
 * guard before `GPL-` is what broke it: in `LGPL-3.0-or-later` the `GPL-` is
 * preceded by an `L`, which is a letter, so neither alternative matched and two
 * LGPL packages fell through to "unrecognised" instead of "COPYLEFT". They were
 * still reported — the audit failed either way — but under the wrong heading,
 * which is how a real finding gets waved through as a formatting quirk.
 */
const COPYLEFT = /\b(LGPL|AGPL|GPL|SSPL|CDDL|EPL)-/i;

/**
 * ⚠ **`MIT/Apache-2.0` is a real and common spelling.** Older Rust crates and
 * some npm packages predate SPDX expressions and separate dual licences with a
 * slash rather than ` OR `. 29 of Draft's dependencies use it. Reading it as one
 * opaque licence name would fail every one of them.
 */
const OR_SEPARATOR = /\s+OR\s+|\s*\/\s*/;

/**
 * ⛔⛔ **The licence AND the NOTICE.** This once took the FIRST `LICENSE`,
 * `COPYING` or `NOTICE` file and stopped, so a package shipping both lost its
 * NOTICE — which Apache-2.0 §4(d) requires a redistribution carry. The reader,
 * the file-name rules and the representation (appended, under a heading, so
 * both readers of the generated file show it unchanged) are in noticeFiles.mjs.
 *
 * ⚠ `shipsLicence` and `notices` ride on the entry for `applySupplies`: a
 * package that ships only a NOTICE may still be given a supplied licence, and
 * its NOTICE is kept after it. The emitter maps its fields explicitly, so
 * neither reaches the generated document.
 */
function readTexts(dir) {
  const { licence, notices } = packageTexts(dir);
  return { text: withNotices(licence, notices), shipsLicence: Boolean(licence), notices };
}

/** Normalise the several shapes a package.json `license` field takes. */
function licenseOf(pkg) {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(" OR ");
  return null;
}

/**
 * ⚠⚠ **THIS TOOL AUDITS THE DECLARED RUNTIME TREE, NOT THE BUNDLE.** For a
 * tree-shaken web app those differ a lot: Draft declares `manifold-3d`, which
 * pulls `@gltf-transform/functions` → `ndarray-pixels` → `sharp` → LGPL-licensed
 * libvips binaries — none of which reach `dist/`, because nothing imports that
 * path. Over-listing is the safe direction, but an LGPL entry nobody can act on
 * teaches people to ignore the report.
 *
 * So a package may be excluded WITH A REASON, and the exclusion is CHECKED: the
 * tool refuses an exclusion whose files are actually present in `dist/`. An
 * allowlist that cannot be wrong is not a control.
 */
import { applySupplies, requireTexts } from "./noticesSupply.mjs";
import { packageTexts, withNotices } from "./noticeFiles.mjs";
import { applyFirstParty } from "./noticesFirstParty.mjs";

const CONFIG_PATH = "tools/notices.config.json";
const config = existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, "utf8")) : { exclude: {} };
const EXCLUDE = config.exclude ?? {};

/**
 * ⛔⛔ **A BARE `includes()` ACCUSED `sharp` OF BEING IN THE BUNDLE, AND IT WAS
 * A MUSIC GLYPH.** The one occurrence of the string in `dist/` was
 * `musicsharpsign` — U+266F, in pdf.js's glyph table. The exclusion was
 * correct; the control was wrong, and it BLOCKED a release cut with a false
 * LGPL alarm on the first run that ever reached this step.
 *
 * ⚠ The needle is the UNSCOPED name, so `sharp` is a five-letter English
 * fragment matched against every byte of every bundle. Word boundaries fix that
 * without weakening anything real: a genuine mention is a path segment
 * (`node_modules/sharp/…`), a specifier (`"sharp"`) or an identifier, and every
 * one of those sits at a boundary. `musicsharpsign` does not.
 *
 * ⚠⚠ **STATED LIMIT, because a control whose weakness is unwritten is one
 * nobody re-examines.** This still asks whether the NAME appears, and a
 * minified bundle can contain a package's CODE with its name nowhere in it. So
 * a `true` here is now trustworthy and a `false` is still only weak evidence —
 * the check refuses a wrong exclusion, it does not certify a right one.
 */
function bundleMentions(name) {
  if (!existsSync("dist")) return false;
  const stack = ["dist"];
  const unscoped = name.replace(/^@[^/]+\//, "");
  const needle = new RegExp(`\\b${unscoped.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else if (/\.(js|mjs|cjs|html|css)$/.test(entry.name) && needle.test(readFileSync(p, "utf8"))) return true;
    }
  }
  return false;
}

const entries = new Map();
const problems = [];

/* -- npm ------------------------------------------------------------------ */
let tree;
try {
  tree = JSON.parse(
    execFileSync("npm", ["ls", "--all", "--json", "--omit=dev", "--long"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
} catch (e) {
  // `npm ls` exits non-zero on peer-dep warnings but still prints usable JSON.
  try {
    tree = JSON.parse(e.stdout);
  } catch {
    console.error("notices: could not read the npm dependency tree");
    process.exit(1);
  }
}

/**
 * Does this package declare itself to be for one platform only?
 *
 * ⚠⚠ **A NOTICE LIST THAT DEPENDS ON THE HOST CANNOT GATE ANYTHING.** npm installs
 * only the `os`/`cpu` variants matching the machine, so one commit produced a
 * different list on macOS and on Linux — Redline measured 669 against 670.
 *
 * ⛔ Excluded only because they DO NOT SHIP. Verified for Draft 2026-09-14 by
 * grepping the built CODE chunks, with `pdfjs` as a control that does appear.
 * ⚠ The first attempt found the canvas binary "present in dist" — that was the
 * NOTICES FILE listing it. The artefact that enumerates dependencies contains
 * their names, so grepping `dist/` finds the ones merely listed.
 * ⚠ The neutral parent `@napi-rs/canvas` stays listed.
 */
const platformOnly = (dep) => {
  const p = dep.path && existsSync(join(dep.path, "package.json"))
    ? JSON.parse(readFileSync(join(dep.path, "package.json"), "utf8"))
    : null;
  return Boolean(p && (p.os || p.cpu));
};

(function walk(node) {
  for (const [name, dep] of Object.entries(node.dependencies ?? {})) {
    if (dep.version && !entries.has(`${name}@${dep.version}`) && !platformOnly(dep)) {
      const lic = licenseOf(dep) ?? licenseOf(dep.path && existsSync(join(dep.path, "package.json")) ? JSON.parse(readFileSync(join(dep.path, "package.json"), "utf8")) : {});
      entries.set(`${name}@${dep.version}`, {
        name,
        version: dep.version,
        license: lic,
        ...readTexts(dep.path),
        source: "npm",
        /* ⚠ For `firstParty`'s guards only. The emitter below maps its output
           fields explicitly, so nothing extra here reaches the generated
           document. `resolved` is the one claim config cannot forge: changing
           it means changing where the dependency is fetched from, which lands
           in a package-lock.json diff a human reads. */
        path: dep.path ?? null,
        resolved: dep.resolved ?? null,
      });
    }
    walk(dep);
  }
})(tree);

/* -- cargo ---------------------------------------------------------------- */
if (!NPM_ONLY) {
  let meta;
  try {
    meta = JSON.parse(
      execFileSync("cargo", ["metadata", "--format-version", "1"], {
        cwd: "src-tauri",
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  } catch {
    console.error(
      "notices: `cargo metadata` failed.\n" +
        "  The Rust dependencies ship in the binary and their notices are required.\n" +
        "  Run this inside the app's build container, or pass --npm-only and\n" +
        "  understand that the result is INCOMPLETE and must not be shipped.",
    );
    process.exit(1);
  }
  const root = meta.workspace_members ?? [];
  for (const p of meta.packages ?? []) {
    if (root.includes(p.id)) continue; // our own crate
    const key = `${p.name}@${p.version}`;
    if (entries.has(key)) continue;
    entries.set(key, {
      name: p.name,
      version: p.version,
      license: p.license ?? null,
      ...readTexts(p.manifest_path ? dirname(p.manifest_path) : null),
      source: "cargo",
    });
  }
}

/* -- supplied and vendored notices ---------------------------------------- */

/**
 * ⚠⚠ **BEFORE the audit, because a supplied text is part of what is audited.**
 *
 * Two obligations fall through the trees entirely — a package that ships no
 * licence file, and an artefact in neither tree — and neither is satisfied by
 * regenerating. `noticesSupply.mjs` carries the rules and the reasons.
 *
 * ⚠ A problem here EXITS. A supplied licence that is wrong looks exactly like
 * one that is right, so there is no useful "warn and continue" for it.
 */
{
  const { problems, supplied, vendored } = applySupplies(
    entries,
    config,
    (f) => existsSync(f),
    (f) => (existsSync(f) ? readFileSync(f, "utf8") : null),
  );
  if (problems.length) {
    console.error("\nnotices: the supplied and vendored entries in tools/notices.config.json are wrong:\n");
    for (const line of problems) console.error(`  - ${line}`);
    console.error("");
    process.exit(1);
  }
  if (supplied || vendored) {
    console.log(`notices: ${supplied} supplied text(s), ${vendored} vendored notice(s)`);
  }
}

/* -- first-party ---------------------------------------------------------- */

/**
 * ⚠ **After the trees** (it needs `entries`), **after supplies** (so a package
 * claimed by both is refused rather than silently taking one), and **before the
 * audit** — which is the thing it exempts a package from.
 *
 * ⚠⚠ A problem here EXITS, on `applySupplies`' reasoning: a wrong exemption
 * looks exactly like a right one, so there is no useful "warn and continue".
 */
{
  const { problems: fp, exempt } = applyFirstParty(entries, config, (dir) => {
    const f = join(dir, "package.json");
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
  });
  if (fp.length) {
    console.error("\nnotices: the firstParty entries in tools/notices.config.json are wrong:\n");
    for (const line of fp) console.error(`  - ${line}`);
    console.error("");
    process.exit(1);
  }
  /* ⚠ Never silent. An exemption nobody is told about is one nobody re-examines. */
  if (exempt.length) console.log(`notices: ${exempt.length} first-party package(s) exempted — ${exempt.join(", ")}`);
}

/* -- audit ---------------------------------------------------------------- */

/**
 * ⚠⚠⚠ **AN EXCLUSION CHECKED AGAINST A `dist/` THAT IS NOT THERE IS NOT
 * CHECKED, and this reported nothing at all.**
 *
 * `bundleMentions` opens with `if (!existsSync("dist")) return false;` — so with
 * no build present every exclusion passed silently, and the sentence above it
 * (*"An allowlist that cannot be wrong is not a control"*) described something
 * that had stopped being one.
 *
 * ⚠⚠ **It is vacuous exactly when it matters.** `release.mjs` runs
 * `notices --check` at STEP 2 and builds at STEP 10, so at release time the
 * bundle is absent or belongs to a previous version. The five entries this
 * guards are `sharp` and its libvips binaries — **LGPL-3.0-or-later in the
 * shipped bundle** — and their exclusions are load-bearing rather than cosmetic, which
 * `notices.config.json` says in as many words.
 *
 * ⚠ Measured: an exclusion knowingly pointed at `manifold-3d` (which IS in the
 * bundle) is refused with `dist/` present, and passes with `dist/` moved aside.
 *
 * ⚠ A STALE bundle is the same failure more quietly — it answers about a
 * different program. `bundle-audit.mjs` refuses one for that reason; this
 * reports it, because notices can still be legitimately regenerated without a
 * build and only the EXCLUSION half depends on the bundle.
 */
const distNewestMs = () => {
  if (!existsSync("dist")) return null;
  let best = 0;
  const stack = ["dist"];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else best = Math.max(best, statSync(p).mtimeMs);
    }
  }
  return best;
};

const excluded = Object.entries(EXCLUDE);
if (excluded.length) {
  const distMs = distNewestMs();
  /** A failure under `--require-bundle`; a visible note otherwise. */
  const unanswerable = (why) => {
    const msg =
      `${excluded.length} exclusion(s) could not be CHECKED — ${why}. ` +
      `⚠ These exclude LGPL-3.0 binaries from the shipped bundle; an allowlist that cannot be ` +
      `wrong is not a control. Run \`npm run build\`, then re-run.`;
    if (REQUIRE_BUNDLE) problems.push(msg);
    else console.error(`notices: ⚠ NOT AUDITED — ${msg}`);
  };
  if (distMs === null) {
    unanswerable("there is no dist/ to check them against, so every one passed by having nothing to look at");
  } else {
    // ⚠ `public/` as well as `src/` — it is copied verbatim into the bundle, and
    // watching only `src/` is the gap this cost `bundle-audit.mjs` on the same day.
    const stale = ["src", "public"].filter((d) => {
      if (!existsSync(d)) return false;
      let newest = 0;
      const stack = [d];
      while (stack.length) {
        const dir = stack.pop();
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const p = join(dir, entry.name);
          if (entry.isDirectory()) stack.push(p);
          else newest = Math.max(newest, statSync(p).mtimeMs);
        }
      }
      return newest > distMs;
    });
    if (stale.length) {
      unanswerable(`the dist/ they were checked against is STALE (older than ${stale.join(", ")}), so the answer is about a different build`);
    }
  }
}

for (const [name, reason] of Object.entries(EXCLUDE)) {
  if (bundleMentions(name)) {
    problems.push(`${name} is EXCLUDED ("${reason}") but appears in dist/ — the exclusion is wrong`);
  }
}

/**
 * ⚠⚠ **OR IS A CHOICE; AND IS A CONJUNCTION.** `r-efi` is
 * `MIT OR Apache-2.0 OR LGPL-2.1-or-later` — you may take the MIT branch, so it
 * is not a copyleft problem at all. A check that flagged any expression merely
 * CONTAINING a copyleft name reported it as one, which is a false positive of
 * the worst kind here: it is indistinguishable from the real finding it exists
 * to surface, and two of them would be enough to train somebody to skim the
 * report.
 *
 * So: split on OR into branches, split each branch on AND into terms. The
 * package is acceptable if ANY branch has ALL terms permissive. Only when no
 * branch qualifies does a copyleft term actually bind.
 */
function classify(expr) {
  const branches = expr.split(OR_SEPARATOR).map((b) => b.trim().replace(/^[()]+|[()]+$/g, ""));
  const ok = branches.some((b) =>
    b
      .split(/\s+AND\s+/i)
      .every((term) => PERMISSIVE.test(term.trim().replace(/[()]/g, ""))),
  );
  if (ok) return "ok";
  return COPYLEFT.test(expr) ? "copyleft" : "unknown";
}

for (const e of [...entries.values()]) {
  if (EXCLUDE[e.name]) {
    entries.delete(`${e.name}@${e.version}`);
    continue;
  }
  if (!e.license) {
    problems.push(`${e.name}@${e.version} (${e.source}): no licence declared`);
    continue;
  }
  const verdict = classify(e.license);
  if (verdict === "copyleft")
    problems.push(`⚠ COPYLEFT with no permissive alternative — ${e.name}@${e.version}: ${e.license}`);
  else if (verdict === "unknown")
    problems.push(`${e.name}@${e.version}: unrecognised licence "${e.license}" — add it to PERMISSIVE or check it`);
}

/**
 * ⛔ **A NOTICE WITH NO TEXT IS A FINDING.** After `exclude` has removed what
 * does not ship, so it asks only about notices that will be written. See
 * `requireTexts` in noticesSupply.mjs for why a blank was never harmless.
 */
problems.push(...requireTexts(entries, config));

if (problems.length) {
  console.error(`\nnotices FAILED — ${problems.length} dependency licence(s) need a decision\n`);
  for (const p of problems.sort()) console.error(`  * ${p}`);
  console.error("\nA build must not ship without notices for everything in it.\n");
  process.exit(1);
}

/* -- emit ----------------------------------------------------------------- */
const list = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

/**
 * ⚠⚠ **Licence texts are DEDUPLICATED, and the ratio is why.** Draft's 456
 * texts are only 134 distinct documents — every MIT-licensed crate ships the
 * same permission text with a different copyright line, and hundreds of Rust
 * crates ship byte-identical Apache-2.0 files. Inlined naively that is 3.2 MB,
 * which would nearly DOUBLE a 3.9 MB bundle to satisfy an attribution
 * requirement. Deduplicated it is ~520 KB.
 *
 * ⚠ Dedup is by EXACT text, so a differing copyright line makes a distinct
 * entry — which is the part MIT actually requires be reproduced. Nothing is
 * summarised, normalised or truncated.
 */
const texts = [];
const indexOfText = new Map();
for (const e of list) {
  if (!e.text) continue;
  let i = indexOfText.get(e.text);
  if (i === undefined) {
    i = texts.length;
    texts.push(e.text);
    indexOfText.set(e.text, i);
  }
  e.textIndex = i;
}

const body = `// GENERATED by tools/notices.mjs — do not edit.
// Third-party notices. Regenerate with: npm run notices
//
// ⚠ Reproducing these is a LICENCE OBLIGATION under MIT, BSD and Apache-2.0,
// not a courtesy. See Help ▸ Acknowledgements.
//
// ⚠ IMPORT THIS LAZILY — \`await import("./generated/notices")\` — so Vite gives
// it its own chunk. It is large by nature and nothing needs it until somebody
// opens the Acknowledgements screen.

export interface Notice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  /** Index into LICENSE_TEXTS, or null where the package ships no licence file. */
  readonly textIndex: number | null;
  readonly source: "npm" | "cargo" | "vendored";
  /**
   * ⚠ Where a SUPPLIED licence text came from, and when it was read.
   *
   * Present only when the text did not come out of the artefact itself — a
   * package that ships no licence file, or something vendored into the
   * repository. **A supplied text with no provenance is worse than a missing
   * one**, because it looks authoritative and nobody can check it; this is what
   * the Acknowledgements screen shows so a reader can.
   */
  readonly supplied?: string;
}

/** The distinct licence documents, referenced by \`Notice.textIndex\`. */
export const LICENSE_TEXTS: readonly string[] = ${JSON.stringify(texts)};

export const NOTICES: readonly Notice[] = ${JSON.stringify(
  list.map((e) => ({
    name: e.name,
    version: e.version,
    license: e.license,
    textIndex: e.textIndex ?? null,
    source: e.source,
    ...(e.supplied ? { supplied: e.supplied } : {}),
  })),
  null,
  1,
)};

export const NOTICE_COUNT = ${list.length};
`;

if (CHECK) {
  if (existsSync(OUT) && readFileSync(OUT, "utf8") === body) {
    console.log(`notices: in sync — ${list.length} dependencies`);
    process.exit(0);
  }
  console.error(`\nnotices: ${OUT} is stale. Run: npm run notices\n`);
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, body);
const withText = list.filter((e) => e.text).length;
/* ⚠ Named, not only counted: a NOTICE carried is the obligation this run discharges for that package. */
const withNotice = list.filter((e) => e.notices?.length).map((e) => `${e.name}@${e.version}`);
console.log(
  `notices: ${list.length} dependencies (${list.filter((e) => e.source === "npm").length} npm, ` +
    `${list.filter((e) => e.source === "cargo").length} cargo), ${withText} with licence text, ` +
    `${withNotice.length} with a NOTICE${withNotice.length ? ` — ${withNotice.join(", ")}` : ""}`,
);
