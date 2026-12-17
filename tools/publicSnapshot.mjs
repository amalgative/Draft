#!/usr/bin/env node
/**
 * **Builds and checks the public snapshot of a GATED commit. It never pushes.**
 *
 * Draft 0.6.6 is published as open source (Apache-2.0) as a clean snapshot WITHOUT
 * history at github.com/amalgative/Draft (decided 2026-10-10 and 2026-10-13). On
 * 2026-10-18 the owner ruled what that snapshot holds — code and user docs only; the
 * internal working documents stay out — and that this tool, Draft's own, builds and
 * checks it. The first push happens at the 0.6.6 cut, with the owner's approval, by
 * hand; this tool only PRINTS those commands.
 *
 *     node tools/publicSnapshot.mjs <sha> [--out DIR] [--checks-only] [--skip-vitest]
 *                                         [--allow-ungated] [--allow-pending]
 *                                         [--allow-private-address] [--allow-dirty PATH]...
 *                                         [--author-name NAME] [--author-email EMAIL]
 *
 * ## What it does, in order — every refusal is FATAL
 *
 * 1. **The commit must be gated.** `gate-verdict.json` must be ok, complete and for
 *    exactly this commit, judged by the same `verdictRefusal` that `release.mjs` uses.
 *    A verdict from a dirty tree is refused unless each dirty path is named with
 *    `--allow-dirty`. `--allow-ungated` skips this for a rehearsal.
 * 2. **Exactly that commit's tree** (`git archive <sha>`), never the working tree.
 * 3. **Every top-level entry classified.** `tools/publicSnapshot.json` — read from the
 *    commit itself — names each one as published or excluded, with a reason; an entry
 *    in neither list or in both is refused, so a new internal document cannot leave
 *    unseen. Excluded files are deleted and listed in `dropped.json` with the reason.
 * 4. **The published tree scanned**, refusing on: a forbidden personal word (hashed,
 *    `src/testing/publicGuards.ts`, binaries included — a file still on
 *    `BINARY_PENDING` is refused unless `--allow-pending`); a home path whose login is
 *    not an invented placeholder; a watched product name outside the files and strings
 *    allowed to carry it; a real-drawing extract's name, and — where the private root
 *    is present — any string its record forbids; the private repository's address
 *    (`--allow-private-address` for a rehearsal: the kernel's public address is not
 *    ready, and `package.json` pins the private one); anything that looks like a secret.
 * 5. **The published tree must build and test**, in a COPY (`Draft/`) so the tree to
 *    publish (`tree/`) is never touched: `npm ci`, `npx tsc --noEmit -p .`,
 *    `npx vitest run` and `npm run build`, with the private root pointed at an empty
 *    folder so the suite sees what a public clone sees. `--checks-only` stops before.
 * 6. **Output** in `--out` (default `$HOME/.cache/amdr-tmp/snapshot/out`): `tree/`,
 *    `dropped.json`, `summary.json`, `summary.txt`, and the cut-day commands, printed.
 *
 * ## Exit
 *
 *   0  every check and step passed, nothing overridden — the snapshot may be published
 *   1  refused, or a build or test step failed
 *   2  passed ONLY because something was overridden — a REHEARSAL, never a cut
 *
 * ⚠ Exit 2 is deliberate, for the reason `gate.mjs` exits 2 when incomplete: anything
 * reading the exit code (`&& rsync …`) must not read a rehearsal as a pass.
 *
 * ⛔ The output folder is REBUILT on every run, so the tool refuses to touch one that
 * holds a `.git` or that it did not create, and the cut-day commands clone the public
 * repository into a folder of its own. Never `git init` inside `--out`.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BINARY_PENDING,
  FORBIDDEN,
  PRIVATE_ACCOUNTS,
  VENDORED_CEILING,
  binaryWordHits,
  forbiddenNeedles,
  homeSpellings,
  isRealExtractName,
  needlesIn,
  wordHits,
} from "../src/testing/publicGuards.ts";
import { verdictRefusal } from "./gateVerdict.mjs";
import { globToRegExp, patternMatches } from "./snapshotPatterns.mjs";

// ⚠ Re-exported: they live in `snapshotPatterns.mjs` so `testCensus.mjs` can read the
// manifest too (it cannot import this file, which imports TypeScript).
export { globToRegExp, patternMatches };

export const MANIFEST_PATH = "tools/publicSnapshot.json";
/** The marker the tool leaves in a folder it built, and requires before it deletes one. */
export const OUT_MARKER = ".publicSnapshot-out";
export const EXIT = { PASS: 0, FAIL: 1, REHEARSAL: 2 };

/* -- arguments --------------------------------------------------------------- */

export function parseArgs(argv, env = process.env) {
  const o = {
    sha: null,
    repo: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
    out: `${(env.HOME ?? "").replace(/\/+$/, "")}/.cache/amdr-tmp/snapshot/out`,
    verdict: null,
    checksOnly: false,
    skipVitest: false,
    allowUngated: false,
    allowPending: false,
    allowPrivateAddress: false,
    allowDirty: [],
    privateRoot: null,
    authorName: (env.PUBLIC_AUTHOR_NAME ?? "").trim() || "Amalgative",
    authorEmail: (env.PUBLIC_AUTHOR_EMAIL ?? "").trim() || "support@amalgative.com",
    problems: [],
  };
  const value = (i, flag) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) o.problems.push(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") o.out = value(i++, a);
    else if (a === "--repo") o.repo = value(i++, a);
    else if (a === "--verdict") o.verdict = value(i++, a);
    else if (a === "--private-root") o.privateRoot = value(i++, a);
    else if (a === "--allow-dirty") o.allowDirty.push(value(i++, a));
    else if (a === "--author-name") o.authorName = value(i++, a) ?? "";
    else if (a === "--author-email") o.authorEmail = value(i++, a) ?? "";
    else if (a === "--checks-only") o.checksOnly = true;
    else if (a === "--skip-vitest") o.skipVitest = true;
    else if (a === "--allow-ungated") o.allowUngated = true;
    else if (a === "--allow-pending") o.allowPending = true;
    else if (a === "--allow-private-address") o.allowPrivateAddress = true;
    else if (a.startsWith("--")) o.problems.push(`unknown option ${a}`);
    else if (o.sha === null) o.sha = a;
    else o.problems.push(`unexpected argument ${a}`);
  }
  if (!o.sha) o.problems.push("name the commit to publish: node tools/publicSnapshot.mjs <sha>");
  for (const [flag, val] of [
    ["--author-name", o.authorName],
    ["--author-email", o.authorEmail],
  ]) {
    const trimmed = typeof val === "string" ? val.trim() : "";
    if (!trimmed) o.problems.push(`${flag} must not be empty`);
    else if (/["`$\\\n\r]/.test(trimmed)) o.problems.push(`${flag} contains unsupported shell characters`);
  }
  o.authorName = typeof o.authorName === "string" ? o.authorName.trim() : "";
  o.authorEmail = typeof o.authorEmail === "string" ? o.authorEmail.trim() : "";
  if (o.out && !isAbsolute(o.out)) o.out = resolve(o.out);
  if (o.repo) o.repo = resolve(o.repo);
  o.verdict = o.verdict ? resolve(o.verdict) : join(o.repo, "gate-verdict.json");
  return o;
}

/** The overrides in force, by name — empty for a run that may be published. */
export const overridesOf = (o) =>
  [
    o.allowUngated && "--allow-ungated",
    o.allowPending && "--allow-pending",
    o.allowPrivateAddress && "--allow-private-address",
  ].filter(Boolean);

/* -- the gate ---------------------------------------------------------------- */

/**
 * Why `sha` may NOT be published on `verdict`, or null. The release's own rule
 * (`verdictRefusal`), without its time window: a snapshot may be cut from any
 * gated commit, but only from a verdict that describes exactly that tree.
 */
export function gateRefusal(verdict, sha, { allowDirty = [] } = {}) {
  return verdictRefusal(verdict, { head: sha, notBefore: 0, allowDirty });
}

/* -- the manifest ------------------------------------------------------------ */

/** The manifest's problems as a list of sentences; empty when it is usable. */
export function manifestProblems(m) {
  const out = [];
  if (!m || typeof m !== "object") return ["the manifest is not a JSON object"];
  if (!m.published || typeof m.published !== "object" || Array.isArray(m.published)) out.push("`published` must map each top-level name to a reason");
  if (!Array.isArray(m.excluded)) out.push("`excluded` must be a list of { path, reason }");
  for (const e of m.excluded ?? []) {
    if (!e || typeof e.path !== "string" || !e.path) out.push(`an excluded entry has no path: ${JSON.stringify(e)}`);
    else if (typeof e.reason !== "string" || e.reason.trim().length < 8) out.push(`excluded "${e.path}" has no reason — every exclusion is a decision somebody must be able to defend`);
  }
  for (const [k, v] of Object.entries(m.published ?? {})) {
    if (k.includes("/")) out.push(`published "${k}" is not a top-level name`);
    if (typeof v !== "string" || !v.trim()) out.push(`published "${k}" has no reason`);
  }
  return out;
}

/**
 * Classify the commit's top-level entries. ⛔ An entry in NEITHER list is how a new
 * internal document would leave unseen, and one in BOTH is a decision not made.
 * A published name that is not in the tree is stale, and refused too: the list is
 * the inventory, and an inventory with ghosts in it is not checked by anybody.
 */
export function classifyTopLevel(entries, manifest) {
  const topExcluded = manifest.excluded.filter((e) => !e.path.replace(/\/+$/, "").includes("/"));
  const unclassified = [];
  const both = [];
  const table = [];
  for (const name of entries) {
    const pub = Object.hasOwn(manifest.published, name);
    const ex = topExcluded.find((e) => patternMatches(e.path, name));
    if (pub && ex) both.push(`${name} (published, and excluded by "${ex.path}")`);
    else if (!pub && !ex) unclassified.push(name);
    table.push({ name, published: pub && !ex, reason: pub ? manifest.published[name] : ex?.reason ?? null, pattern: ex?.path ?? null });
  }
  const stale = Object.keys(manifest.published).filter((n) => !entries.includes(n));
  return { unclassified, both, stale, table };
}

/** path → { pattern, reason } for every file an exclusion drops. */
export function droppedFiles(files, manifest) {
  const out = new Map();
  for (const f of files) {
    const e = manifest.excluded.find((x) => patternMatches(x.path, f));
    if (e) out.set(f, { pattern: e.path, reason: e.reason });
  }
  return out;
}

/* -- the detectors ------------------------------------------------------------- */

/** Git's own rule: a NUL in the first 8000 bytes makes a file binary. */
export const isBinary = (bytes) => bytes.subarray(0, 8000).includes(0);

/**
 * The watched product names, read from `tools/bundle-audit.mjs` the way
 * `markListsAgree.test.ts` reads them — but with comments STRIPPED first, because the
 * held marks are written in comments and are not watched yet.
 */
export function readMarks(auditSource) {
  const block = /trademarks:\s*\[([\s\S]*?)\n  \],/.exec(auditSource);
  if (!block) return null;
  const body = block[1].replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
}

const isLetter = (c) => c !== undefined && /[A-Za-z]/.test(c);
const isUpper = (c) => c !== undefined && /[A-Z]/.test(c);
const isLower = (c) => c !== undefined && /[a-z]/.test(c);

/**
 * The watched marks in `line`, matched as WORDS: a letter on either side ends the
 * match, unless the boundary is a camelCase hump (`AcmePreview`, `myAcme` for a mark
 * `acme`).
 * ⚠ The audit matches SUBSTRINGS because it reads a minified bundle; over prose that
 * calls `brevity` a product name, which is a guard nobody would keep.
 * `exempt` substrings (case-insensitive) are blanked first.
 */
export function marksIn(line, marks, exempt = []) {
  let l = line;
  for (const s of exempt) {
    const re = new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    l = l.replace(re, (m) => " ".repeat(m.length));
  }
  const low = l.toLowerCase();
  const found = [];
  for (const mark of marks) {
    let at = low.indexOf(mark);
    while (at >= 0) {
      const end = at + mark.length;
      const before = l[at - 1];
      const after = l[end];
      const okBefore = !isLetter(before) || (isLower(before) && isUpper(l[at]));
      const okAfter = !isLetter(after) || (isUpper(after) && isLower(l[end - 1]));
      if (okBefore && okAfter) found.push(l.slice(at, end));
      at = low.indexOf(mark, at + 1);
    }
  }
  return found;
}

const LOGIN = "[A-Za-z0-9._-]+";
const HOME_RES = [
  new RegExp(`(?:/var)?/home/(${LOGIN})/`, "g"),
  new RegExp(`/Users/(${LOGIN})/`, "g"),
  new RegExp(`[A-Za-z]:\\\\{1,2}Users\\\\{1,2}(${LOGIN})\\\\`, "g"),
];

/**
 * Every home path in `text` whose login is not a placeholder, plus the running user's
 * home in any spelling — each with its login MASKED (first letter and length), because
 * this output lands in logs and the login may be exactly what must not be published.
 */
export function homePathsIn(text, placeholders, ownHomes = []) {
  const out = [];
  const mask = (path, login) => path.replace(login, `${login[0]}…(${login.length})`);
  for (const re of HOME_RES) {
    for (const m of text.matchAll(re)) if (!placeholders.has(m[1])) out.push(mask(m[0], m[1]));
  }
  for (const h of ownHomes) if (text.includes(h)) out.push(mask(h, h.split("/").filter(Boolean).pop()));
  return [...new Set(out)];
}

/** A binary read as text for the path and address scans: 8-bit, and UTF-16LE with the NULs taken out. */
const binaryAsText = (bytes) => {
  const latin = new TextDecoder("latin1").decode(bytes);
  return `${latin}\n${latin.replace(/([\x20-\x7e])\x00/g, "$1")}`;
};

/**
 * Secret-looking CONTENT. ⚠ Each pattern needs the body of a real secret, not its
 * label: the suite carries `-----BEGIN RSA PRIVATE KEY-----` with no key under it and
 * an `sk-ant-not-a-real-key` placeholder, both to test detectors, and a pattern that
 * fired on those would be switched off within a week.
 */
export const SECRET_PATTERNS = [
  ["a private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----\s*[\r\n]+(?:[A-Za-z0-9-]+: [^\r\n]*[\r\n]+)*\s*[A-Za-z0-9+/=]{40,}/],
  ["a signing secret key", /untrusted comment: (?:rsign|minisign) encrypted secret key/],
  // ⚠ Built at load time: written out as a literal, the base64 is itself what it detects.
  ["a signing secret key, base64", new RegExp(["rsign", "minisign"].map((k) => btoa(`untrusted comment: ${k} encrypted secret key`)).join("|"))],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ["an Anthropic API key", /\bsk-ant-[a-z]+\d*-[A-Za-z0-9_-]{60,}/],
  ["an OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}\b|_authToken\s*=\s*[^\s$]{20,}/],
];

/** Secret-looking FILE NAMES: environment files, keys and keystores. */
export function secretFileName(path) {
  const leaf = path.slice(path.lastIndexOf("/") + 1);
  if (/^\.env(\..+)?$/.test(leaf) && !/^\.env\.(example|sample|template)$/.test(leaf)) return "an environment file";
  if (/\.(pem|key|p12|pfx|jks|keystore|ppk)$/i.test(leaf)) return "a key or keystore file";
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(leaf)) return "an SSH private key";
  return null;
}

/**
 * Scan the published files under `root`. Returns `{ refusals, overridden, notes }`;
 * each refusal is `{ rule, path, detail }`. `ctx`:
 *
 *   forbidden, pending, vendored   the hashed words and their two lists (publicGuards.ts)
 *   privateAccounts                the hashed account of the private repositories
 *   marks, exemptStrings           watched names, and the audit's exempt strings
 *   tmAllowFiles                   Set of paths allowed to carry watched names
 *   tmScoped                       [{ string, files }] — a string allowed in those files only
 *   placeholders                   Set of invented logins a home path may use
 *   ownHomes                       the running user's home, every spelling
 *   needles                        the private record's strings, or null when it is absent
 *   allowPending, allowPrivateAddress
 */
export function scanTree(root, files, ctx) {
  const refusals = [];
  const overridden = [];
  const notes = [];
  const cache = new Map();
  const refuse = (rule, path, detail) => refusals.push({ rule, path, detail });
  const scopedFor = (path) => ctx.tmScoped.filter((s) => s.files.some((f) => patternMatches(f, path))).map((s) => s.string);
  /** A finding the pending override covers: it is in a binary still waiting for its re-save. */
  const pendingOr = (rule, path, detail) => {
    const r = { rule, path, detail };
    if (ctx.pending[path] === undefined) refusals.push(r);
    else if (ctx.allowPending) overridden.push(r);
    else refusals.push(r);
  };
  const pendingSeen = new Set();
  for (const path of files) {
    const bytes = readFileSync(join(root, path));
    const binary = isBinary(bytes);

    // ⛔ personal words — in the path, the text, and every binary at every bit offset
    if (wordHits(path, ctx.forbidden, cache).length) refuse("personal-word", path, "its NAME holds a forbidden word");
    if (binary) {
      const hits = binaryWordHits(bytes, ctx.forbidden, cache);
      const ceiling = ctx.pending[path];
      if (ceiling !== undefined) {
        pendingSeen.add(path);
        if (hits > ceiling) refuse("personal-word", path, `${hits} hits, more than the pending ceiling of ${ceiling}`);
        else if (hits > 0) {
          const r = { rule: "pending-binary", path, detail: `${hits} hits — on BINARY_PENDING, waiting for a re-save` };
          if (ctx.allowPending) overridden.push(r);
          else refusals.push(r);
        } else notes.push(`${path} is on BINARY_PENDING and has no hit any more — take it off the list`);
      } else if (hits) refuse("personal-word", path, `${hits} hit${hits === 1 ? "" : "s"} in the binary`);
    } else {
      const lines = wordHits(bytes.toString("utf8"), ctx.forbidden, cache);
      if (lines.length) {
        const why = ctx.vendored[path] !== undefined ? " (a vendored file: still the name, published)" : "";
        refuse("personal-word", path, `line ${lines.slice(0, 8).join(", ")}${why}`);
      }
    }

    const text = binary ? binaryAsText(bytes) : bytes.toString("utf8");

    // ⛔ home paths
    const homes = homePathsIn(text, ctx.placeholders, ctx.ownHomes);
    if (homes.length) pendingOr("home-path", path, homes.slice(0, 5).join(", "));

    // ⛔ watched product names — text files only; a binary's are the format's own data
    if (!binary && !ctx.tmAllowFiles.has(path)) {
      const exempt = [...ctx.exemptStrings, ...scopedFor(path)];
      const lines = [];
      text.split("\n").forEach((line, i) => {
        const m = marksIn(line, ctx.marks, exempt);
        if (m.length) lines.push(`${i + 1} (${[...new Set(m)].join(", ")})`);
      });
      if (lines.length) refuse("trademark", path, `line ${lines.slice(0, 6).join("; ")}${lines.length > 6 ? ` … ${lines.length} lines` : ""}`);
    }

    // ⛔ real drawings
    if (isRealExtractName(path)) refuse("real-extract", path, "named like a real drawing's extract");
    if (ctx.needles) {
      // ⚠ The needle is NOT printed: this output lands in logs that may be shared.
      const n = needlesIn(bytes, ctx.needles).length;
      if (n) refuse("private-name", path, `${n} string(s) the private record forbids`);
    }

    // ⛔ the private repositories' account — by hash, as a word, like the personal words
    const accountLines = binary ? [] : wordHits(text, ctx.privateAccounts);
    const accountInBinary = binary && binaryWordHits(bytes, ctx.privateAccounts) > 0;
    if (accountLines.length || accountInBinary || wordHits(path, ctx.privateAccounts).length) {
      const r = { rule: "private-address", path, detail: accountLines.length ? `line ${accountLines.slice(0, 8).join(", ")}` : "in the binary or its name" };
      if (ctx.allowPrivateAddress) overridden.push(r);
      else refusals.push(r);
    }

    // ⛔ secrets
    const named = secretFileName(path);
    if (named) refuse("secret", path, named);
    if (!binary) for (const [what, re] of SECRET_PATTERNS) if (re.test(text)) refuse("secret", path, `holds ${what}`);
  }
  for (const p of Object.keys(ctx.pending)) {
    if (!pendingSeen.has(p) && files.includes(p) === false) notes.push(`${p} is on BINARY_PENDING and is not in the published tree`);
  }
  for (const s of ctx.tmScoped) {
    for (const f of s.files) {
      if (!files.some((p) => patternMatches(f, p))) notes.push(`trademark allowance "${s.string}" names ${f}, which matches nothing published`);
    }
  }
  return { refusals, overridden, notes };
}

/** The scan context for a tree: everything it needs, read from the tree itself. */
export function contextFor(tree, manifest, o, env = process.env) {
  const problems = [];
  const auditPath = join(tree, "tools/bundle-audit.mjs");
  const marks = existsSync(auditPath) ? readMarks(readFileSync(auditPath, "utf8")) : null;
  if (!marks || marks.length === 0) problems.push("cannot read the watched product names from tools/bundle-audit.mjs");
  const cfgPath = join(tree, "tools/bundle-audit.config.json");
  const exemptStrings = existsSync(cfgPath) ? Object.keys(JSON.parse(readFileSync(cfgPath, "utf8")).allowStrings ?? {}) : [];
  const tm = manifest.trademarks ?? {};
  const placeholders = new Set(manifest.homePaths?.placeholders ?? []);
  for (const s of tm.allowStrings ?? []) {
    if (typeof s.string !== "string" || !Array.isArray(s.files) || typeof s.reason !== "string" || !s.reason.trim()) {
      problems.push(`a trademark allowance is malformed: ${JSON.stringify(s)}`);
    }
  }
  const root = o.privateRoot ?? (env.AMDR_PRIVATE_FIXTURES?.trim() ? env.AMDR_PRIVATE_FIXTURES : `${(env.HOME ?? "").replace(/\/+$/, "")}/Dev/Test files`);
  const record = join(root, "draft-fixtures/private-names.json");
  const needles = existsSync(record) ? forbiddenNeedles(JSON.parse(readFileSync(record, "utf8"))) : null;
  return {
    problems,
    ctx: {
      forbidden: FORBIDDEN,
      privateAccounts: PRIVATE_ACCOUNTS,
      pending: BINARY_PENDING,
      vendored: VENDORED_CEILING,
      marks: marks ?? [],
      exemptStrings,
      tmAllowFiles: new Set(Object.keys(tm.allowFiles ?? {})),
      tmScoped: (tm.allowStrings ?? []).filter((s) => Array.isArray(s.files)),
      placeholders,
      ownHomes: homeSpellings(env.HOME),
      needles,
      allowPending: o.allowPending,
      allowPrivateAddress: o.allowPrivateAddress,
    },
  };
}

/* -- the output folder --------------------------------------------------------- */

/** `p` with its nearest existing ancestor resolved through symlinks — `/home` may be `/var/home`. */
function real(p) {
  const abs = resolve(p);
  let head = abs;
  const tail = [];
  while (!existsSync(head) && dirname(head) !== head) {
    tail.unshift(head.slice(dirname(head).length + 1));
    head = dirname(head);
  }
  return join(realpathSync(head), ...tail);
}

/** Why `out` must not be (re)built, or null. */
export function outRefusal(out, repo, env = process.env) {
  if (!isAbsolute(out)) return `--out must be absolute: ${out}`;
  const home = real((env.HOME ?? "").replace(/\/+$/, "") || "/");
  const o = real(out);
  const r = real(repo);
  if (o === "/" || o === home || o === r) return `--out ${o} is not a folder this tool may rebuild`;
  const rel = relative(r, o);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return `--out ${o} is inside the repository; the snapshot must be built outside it`;
  if (!existsSync(o)) return null;
  if (!statSync(o).isDirectory()) return `--out ${o} is not a directory`;
  for (const g of [".git", "tree/.git"]) {
    if (existsSync(join(o, g))) return `--out ${o} holds ${g} — a repository lives there. Clone the public repository into a folder of its own; this one is rebuilt on every run`;
  }
  const entries = readdirSync(o);
  if (entries.length && !entries.includes(OUT_MARKER)) return `--out ${o} is not empty and was not built by this tool (no ${OUT_MARKER}); refusing to delete it`;
  return null;
}

/* -- running things ------------------------------------------------------------ */

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 30, ...opts });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, stdout: r.stdout ?? "", error: r.error };
};
const git = (repo, ...args) => run("git", ["-C", repo, ...args]);

function removeEmptyDirs(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) removeEmptyDirs(join(dir, e.name));
  }
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}

function listFiles(dir, base = "") {
  const out = [];
  for (const e of readdirSync(join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(dir, rel));
    else out.push(rel);
  }
  return out;
}

/** The vitest counts: the JSON reporter's contract, and the file line from the prose. */
export function testCounts(json, prose) {
  const plain = prose.replace(/\x1b\[[0-9;]*m/g, "");
  const line = (title) => plain.split("\n").findLast((l) => new RegExp(`^\\s*${title}\\s+\\d`).test(l)) ?? "";
  const count = (l, word) => Number(new RegExp(`(\\d+) ${word}`).exec(l)?.[1] ?? 0);
  const files = line("Test Files");
  return {
    passed: json?.numPassedTests ?? null,
    failed: json?.numFailedTests ?? null,
    skipped: json?.numPendingTests ?? null,
    todo: json?.numTodoTests ?? null,
    files: count(files, "passed"),
    filesFailed: count(files, "failed"),
    filesSkipped: count(files, "skipped"),
  };
}

/** The commands for the cut, printed and never run. */
export function cutDayCommands(
  sha,
  out,
  env = process.env,
  { name = "Amalgative", email = "support@amalgative.com" } = {},
) {
  const home = (env.HOME ?? "~").replace(/\/+$/, "");
  const clone = `${home}/.cache/amdr-tmp/snapshot/public-Draft`;
  return [
    `# Cut day only, with the owner's approval. The snapshot is ${out}/tree, built from ${sha}.`,
    `# 1. Clone the public repository into a folder of ITS OWN — never inside ${out}, which this tool rebuilds.`,
    `git clone https://github.com/amalgative/Draft.git "${clone}"`,
    `cd "${clone}"`,
    `git symbolic-ref HEAD refs/heads/main   # the repository is empty; name the branch`,
    `# 2. Bring the snapshot in. --delete makes the clone EXACTLY the snapshot; .git is the clone's own.`,
    `rsync -a --delete --exclude .git "${out}/tree/" ./`,
    `# 3. The public author, set IN THIS REPOSITORY ONLY — never --global.`,
    `git config user.name "${name}"`,
    `git config user.email "${email}"`,
    `# 4. One commit.`,
    `git add -A   # in the public clone only: the whole snapshot is the commit`,
    `git status --short | wc -l   # expect the snapshot's file count`,
    `git commit -m "Amalgative Draft 0.6.6"`,
    `git log -1 --format='%an <%ae> %H'   # expect: ${name} <${email}>`,
    `# 5. Push — ONLY with the owner's approval of this exact commit.`,
    `git push -u origin main`,
  ];
}

/* -- main ------------------------------------------------------------------------ */

export function main(argv, env = process.env) {
  const say = (s = "") => process.stdout.write(`${s}\n`);
  const o = parseArgs(argv, env);
  const fail = (why) => {
    process.stderr.write(`\npublicSnapshot: REFUSED — ${why}\n`);
    return EXIT.FAIL;
  };
  if (o.problems.length) return fail(o.problems.join("; "));
  const overrides = overridesOf(o);
  if (overrides.length) say(`⚠ REHEARSAL — overridden: ${overrides.join(" ")}. This snapshot may NOT be published.`);

  // 1. the commit, and its gate
  const rev = git(o.repo, "rev-parse", "--verify", "--quiet", `${o.sha}^{commit}`);
  if (rev.code !== 0) return fail(`${o.sha} is not a commit in ${o.repo}`);
  const sha = rev.stdout.trim();
  let gate = "gated";
  if (o.allowUngated) gate = "UNGATED (--allow-ungated)";
  else {
    const verdict = existsSync(o.verdict) ? JSON.parse(readFileSync(o.verdict, "utf8")) : null;
    const why = gateRefusal(verdict, sha, { allowDirty: o.allowDirty });
    if (why) return fail(`${sha.slice(0, 8)} is not gated: ${why} (${o.verdict})`);
  }
  say(`commit ${sha} — ${gate}`);

  // 2. the output folder, rebuilt
  const outWhy = outRefusal(o.out, o.repo, env);
  if (outWhy) return fail(outWhy);
  rmSync(o.out, { recursive: true, force: true });
  mkdirSync(o.out, { recursive: true });
  // ⚠ The REAL path: on a host where /home is a symlink to /var/home, a test that compares
  // its own root with a child's `cwd` sees two spellings of one folder and fails for it.
  o.out = realpathSync(o.out);
  writeFileSync(join(o.out, OUT_MARKER), "Built by tools/publicSnapshot.mjs, and rebuilt on every run. Never clone or git init here.\n");
  const tree = join(o.out, "tree");
  mkdirSync(tree);

  // 3. exactly that commit's tree
  const archive = run("bash", ["-c", 'set -o pipefail; git -C "$1" archive --format=tar "$2" | tar -x -C "$3"', "_", o.repo, sha, tree]);
  if (archive.code !== 0) return fail(`git archive failed:\n${archive.out}`);
  const lsTop = git(o.repo, "ls-tree", "--name-only", "-z", sha);
  const lsAll = git(o.repo, "ls-tree", "-r", "--name-only", "-z", sha);
  if (lsTop.code !== 0 || lsAll.code !== 0) return fail("git ls-tree failed");
  const top = lsTop.stdout.split("\0").filter(Boolean);
  const all = lsAll.stdout.split("\0").filter(Boolean);
  // ⚠ Vacuity: the archive and the listing must agree, or the scan reads another tree.
  const extracted = listFiles(tree).sort();
  const listed = [...all].sort();
  if (extracted.length !== listed.length || extracted.some((f, i) => f !== listed[i])) {
    return fail(`the archive holds ${extracted.length} files and the commit lists ${listed.length} — they are not the same tree`);
  }

  // 4. the manifest, from the commit itself
  const manifestFile = join(tree, MANIFEST_PATH);
  if (!existsSync(manifestFile)) return fail(`${MANIFEST_PATH} is not in ${sha.slice(0, 8)}`);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  } catch (e) {
    return fail(`${MANIFEST_PATH} is not JSON: ${e.message}`);
  }
  const mp = manifestProblems(manifest);
  if (mp.length) return fail(`${MANIFEST_PATH}:\n  ${mp.join("\n  ")}`);
  const cls = classifyTopLevel(top, manifest);
  const classProblems = [
    ...cls.unclassified.map((n) => `UNCLASSIFIED top-level entry: ${n} — add it to ${MANIFEST_PATH}, published or excluded, with a reason`),
    ...cls.both.map((n) => `CLASSIFIED TWICE: ${n}`),
    ...cls.stale.map((n) => `published "${n}" is not in the commit — a stale entry`),
  ];
  if (classProblems.length) return fail(`the top level is not fully classified:\n  ${classProblems.join("\n  ")}`);

  // the scan context is read BEFORE anything is deleted, from the whole tree
  const { problems: ctxProblems, ctx } = contextFor(tree, manifest, o, env);
  if (ctxProblems.length) return fail(ctxProblems.join("; "));

  // 5. drop what is excluded
  const dropped = droppedFiles(all, manifest);
  for (const f of dropped.keys()) rmSync(join(tree, f), { force: true });
  removeEmptyDirs(tree);
  mkdirSync(tree, { recursive: true });
  const published = all.filter((f) => !dropped.has(f));
  const onDisk = listFiles(tree).sort();
  if (onDisk.length !== published.length) return fail(`after exclusion ${onDisk.length} files are on disk and ${published.length} are published — the drop went wrong`);

  // 6. scan what is left
  const scan = scanTree(tree, published, ctx);
  const droppedList = [...dropped].map(([path, d]) => ({ path, ...d }));
  writeFileSync(join(o.out, "dropped.json"), `${JSON.stringify({ commit: sha, dropped: droppedList }, null, 2)}\n`);

  const summary = {
    commit: sha,
    gate,
    overrides,
    rehearsal: overrides.length > 0,
    out: o.out,
    filesInCommit: all.length,
    filesPublished: published.length,
    filesDropped: dropped.size,
    topLevel: cls.table,
    unusedExclusions: manifest.excluded.filter((e) => !all.some((f) => patternMatches(e.path, f))).map((e) => e.path),
    privateRecordScanned: ctx.needles !== null,
    refusals: scan.refusals,
    overridden: scan.overridden,
    notes: scan.notes,
    steps: {},
    tests: null,
  };
  const writeSummary = () => {
    writeFileSync(join(o.out, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    writeFileSync(join(o.out, "summary.txt"), `${summaryText(summary).join("\n")}\n`);
  };
  writeSummary();

  say(`${published.length} of ${all.length} files published, ${dropped.size} dropped (${o.out}/dropped.json)`);
  if (!summary.privateRecordScanned) say("⚠ the private record is absent here: the real-name half of the scan did NOT run");
  for (const r of scan.overridden) say(`  overridden  ${r.rule}  ${r.path}: ${r.detail}`);
  for (const n of scan.notes) say(`  note  ${n}`);
  if (scan.refusals.length) {
    const lines = scan.refusals.map((r) => `${r.rule}  ${r.path}: ${r.detail}`);
    return fail(`${scan.refusals.length} finding(s) in the published tree:\n  ${lines.join("\n  ")}`);
  }

  // 7. it must build and test, in a copy
  if (!o.checksOnly) {
    // ⚠ Named as a public clone is named, so a guard that reads its own folder's name
    // (`ownFolderName.test.ts`) runs here as it will for a contributor.
    const work = join(o.out, "Draft");
    const tmp = join(o.out, "tmp");
    const emptyPrivate = join(o.out, "no-private-root");
    cpSync(tree, work, { recursive: true });
    mkdirSync(tmp);
    mkdirSync(emptyPrivate);
    const stepEnv = { ...env, TMPDIR: tmp, AMDR_PRIVATE_FIXTURES: emptyPrivate, CI: "1" };
    const runJson = join(o.out, "vitest.json");
    const steps = [
      ["npm ci", "npm", ["ci"]],
      ["tsc", "npx", ["tsc", "--noEmit", "-p", "."]],
      ...(o.skipVitest
        ? []
        : [["vitest", "npx", ["vitest", "run", "--reporter=default", "--reporter=json", `--outputFile.json=${runJson}`]]]),
      ["build", "npm", ["run", "build"]],
    ];
    if (o.skipVitest) summary.steps.vitest = "skipped";
    for (const [name, cmd, args] of steps) {
      say(`▶ ${name}`);
      const r = run(cmd, args, { cwd: work, env: stepEnv });
      writeFileSync(join(o.out, `${name.replace(/\s+/g, "-")}.log`), r.out);
      summary.steps[name] = r.code === 0 ? "ok" : `exit ${r.code}`;
      if (name === "vitest") {
        const json = existsSync(runJson) ? JSON.parse(readFileSync(runJson, "utf8")) : null;
        summary.tests = testCounts(json, r.out);
        if (json) {
          summary.tests.failedFiles = json.testResults.filter((t) => t.status === "failed").map((t) => relative(work, t.name));
        }
      }
      say(`  ${summary.steps[name]}`);
    }
    writeSummary();
  }

  say();
  for (const l of summaryText(summary)) say(l);
  const failedSteps = Object.entries(summary.steps).filter(([, v]) => v !== "ok" && v !== "skipped");
  if (failedSteps.length) return fail(`step(s) failed: ${failedSteps.map(([k, v]) => `${k} (${v})`).join(", ")} — logs in ${o.out}`);
  say();
  if (overrides.length) say("⛔ REHEARSAL: the commands below are for reference; this snapshot may NOT be pushed.");
  for (const l of cutDayCommands(sha, o.out, env, { name: o.authorName, email: o.authorEmail })) say(l);
  return overrides.length ? EXIT.REHEARSAL : EXIT.PASS;
}

/** The human summary. */
export function summaryText(s) {
  const out = [];
  out.push(`public snapshot of ${s.commit} — ${s.gate}${s.rehearsal ? ` — REHEARSAL (${s.overrides.join(" ")})` : ""}`);
  out.push(`  ${s.filesPublished} files published, ${s.filesDropped} dropped, of ${s.filesInCommit}`);
  out.push("  top level:");
  for (const t of s.topLevel) out.push(`    ${t.published ? "published" : "EXCLUDED "}  ${t.name}${t.published ? "" : `  — ${t.reason}`}`);
  if (s.unusedExclusions.length) out.push(`  exclusions matching nothing in the commit (stale?): ${s.unusedExclusions.join(", ")}`);
  out.push(`  private record scanned: ${s.privateRecordScanned ? "yes" : "NO — absent on this machine"}`);
  if (s.refusals.length) out.push(`  REFUSED on ${s.refusals.length}: ${[...new Set(s.refusals.map((r) => r.rule))].join(", ")}`);
  if (s.overridden.length) out.push(`  overridden: ${s.overridden.map((r) => `${r.rule} ${r.path}`).join("; ")}`);
  for (const [k, v] of Object.entries(s.steps)) out.push(`  ${k}: ${v}`);
  if (s.tests) {
    const t = s.tests;
    out.push(`  tests: ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped, ${t.todo} todo — ${t.files} files passed, ${t.filesFailed} failed, ${t.filesSkipped} skipped entirely`);
    if (t.failedFiles?.length) out.push(`  failed files: ${t.failedFiles.join(", ")}`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

