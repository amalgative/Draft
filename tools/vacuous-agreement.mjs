#!/usr/bin/env node
/**
 * Finds AGREEMENT assertions whose two sides bottom out in the same function.
 *
 *     node tools/vacuous-agreement.mjs src/io/convert
 *
 * ⛔ **A census, not a gate rule, and deliberately not wired into `npm run
 * gate`.** See `tools/vacuous-agreement.md` — it currently reports one
 * `SAME-ARGS` flag and that one is LEGITIMATE, so gating it would fail the
 * build on a good test on day one and teach people to silence it.
 *
 * ⚠ A purely syntactic "both sides are identical text" check would NOT have
 * found the defect this was written for: `dwgSectionCrc(b, SEED)` vs
 * `dwgObjectCrc(b)` are different names with different arguments, and are the
 * same call only because both DELEGATE to `dwgCrc16`. So this resolves
 * one-line delegations first, then compares roots.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = process.argv[2] ?? "src/io/convert";
// ⚠ Block comments are replaced by their own NEWLINES, not by nothing: the
// first draft collapsed them and every reported line number was short by the
// length of the docblock above it.
const strip = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
    .replace(/^[ \t]*\/\/.*$/gm, "");

// 1. Delegation map: `function f(...) { return g(...); }` — f resolves to g.
const delegates = new Map();
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
  const src = strip(readFileSync(join(DIR, f), "utf8"));
  const re = /(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*:[^{]*\{\s*return\s+([A-Za-z_$][\w$]*)\s*\([^;]*\);\s*\}/g;
  for (const m of src.matchAll(re)) delegates.set(m[1], m[2]);
}
const root = (n) => {
  const seen = new Set();
  while (delegates.has(n) && !seen.has(n)) { seen.add(n); n = delegates.get(n); }
  return n;
};

// 2. Agreement assertions with a call on both sides.
const findings = [];
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".test.ts"))) {
  const lines = strip(readFileSync(join(DIR, f), "utf8")).split("\n");
  const flat = lines.join("\n");
  const re = /expect\(\s*([A-Za-z_$][\w$.]*)\s*\(([\s\S]{0,300}?)\)\s*(?:,\s*(?:`[^`]*`|[^)]){0,160}?)?\)\s*\.\s*(not\s*\.\s*)?(toBe|toEqual|toStrictEqual)\(\s*([A-Za-z_$][\w$.]*)\s*\(([\s\S]{0,300}?)\)\s*[,)]/g;
  for (const m of flat.matchAll(re)) {
    const [, lhs, largs, neg, , rhs, rargs] = m;
    if (neg) continue;                       // an inequality cannot be vacuous
    if (root(lhs) !== root(rhs)) continue;   // genuinely two implementations
    const norm = (s) => s.replace(/\s+/g, " ").trim();
    findings.push({
      file: f,
      line: flat.slice(0, m.index).split("\n").length,
      root: root(lhs),
      lhs: `${lhs}(${norm(largs)})`,
      rhs: `${rhs}(${norm(rargs)})`,
      sameArgs: norm(largs) === norm(rargs),
    });
  }
}

// ⛔⛔ A SAME-ARGS FLAG IS A QUESTION, NOT A VERDICT. The two sides can still
// differ in an argument that is not WRITTEN: `dwgSectionCrc(b)` takes its seed
// from a default parameter and `dwgObjectCrc(b)` supplies one internally, so
// the call text is identical while the seeds are not — and a mutant proves that
// pair has teeth. Settle every SAME-ARGS flag with a mutant before deleting it.
for (const x of findings) {
  console.log(
    `${x.sameArgs ? "SAME-ARGS " : "SHARED-ROOT"} ${x.file}:${x.line}  both sides -> ${x.root}()\n` +
      `           ${x.lhs}\n        vs ${x.rhs}`,
  );
}
const n = findings.filter((x) => x.sameArgs).length;
console.log(
  `\n${findings.length} agreement assertion(s) whose sides share a root; ` +
    `${n} with identical argument TEXT — mutate each to settle it.`,
);
process.exit(n > 0 ? 1 : 0);
