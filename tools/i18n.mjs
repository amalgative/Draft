#!/usr/bin/env node
/**
 * i18n - get the catalogue OUT to a translator and back again.
 *
 * It was ruled on 2026-08-21 that fr-FR is SHIPPING, which turns a design probe
 * into a deliverable. The French in `locales.ts` is Claude's, has had no native
 * or professional review, and this exists so a translator can REPLACE it rather
 * than bless it.
 *
 * WHY NOW, at 184 keys: the catalogue is heading for ~1,560. Handing over 1,500
 * strings of unreviewed French and asking someone to find the wrong ones is a
 * far worse first contact than handing over 184.
 *
 * Usage:
 *   node --import tsx tools/i18n.mjs export fr-FR [--out FILE]
 *   node --import tsx tools/i18n.mjs import fr-FR FILE [--out FILE]
 *   node --import tsx tools/i18n.mjs report [fr-FR]
 *
 * Exit: 0 fine | 1 the file came back with problems, or bad arguments
 *
 * WHY `--import tsx` rather than a vitest file: the siblings use tsx because
 * they can, and this only reaches `catalog.ts` and `locales.ts`, which import
 * nothing heavier than each other. `tools/surface.census.test.ts` is a vitest
 * file because `registry.ts` drags in a `.wasm` Node cannot resolve — that is
 * not this.
 *
 * ⚠ IMPORT DOES NOT REWRITE `locales.ts`. It prints an overlay block to paste.
 * `locales.ts` carries the reasoning for this whole seam in its comments — the
 * cognate rule, the plural rule, why `offered` exists — and a generator that
 * regenerated the file would delete all of it. The human paste is the point.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { CATALOG } from "../src/i18n/catalog.ts";
import { LANGUAGES } from "../src/i18n/locales.ts";
import { coverageReport } from "../src/i18n/coverageReport.ts";
import {
  exportRows,
  parseCsv,
  toCsv,
  toOverlayBlock,
  validateImport,
} from "../src/i18n/exchange.ts";

const args = process.argv.slice(2);
const cmd = args[0];

const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));

const die = (msg) => {
  console.error(`i18n: ${msg}`);
  process.exit(1);
};

const knownTag = (tag) => {
  if (!LANGUAGES.some((l) => l.tag === tag)) {
    die(`unknown language "${tag}". Known: ${LANGUAGES.map((l) => l.tag).join(", ")}`);
  }
  return tag;
};

if (cmd === "export") {
  const tag = knownTag(positional[1] ?? die("export needs a language tag"));
  const out = flag("--out") ?? `i18n-${tag}.csv`;
  const rows = exportRows(tag);
  writeFileSync(out, toCsv(rows), "utf8");
  const done = rows.filter((r) => r.translation !== "").length;
  console.log(`i18n: wrote ${out}`);
  console.log(`  ${rows.length} keys, ${done} already translated, ${rows.length - done} empty`);
  if (done > 0) {
    console.log(
      `  ⚠ the existing ${done} are a DRAFT for review, not a baseline to keep — ` +
        `they have had no native review.`,
    );
  }
} else if (cmd === "import") {
  const tag = knownTag(positional[1] ?? die("import needs a language tag"));
  const file = positional[2] ?? die("import needs a file");
  const result = validateImport(parseCsv(readFileSync(file, "utf8")));

  const accepted = Object.keys(result.accepted).length;
  console.log(`i18n: read ${file} for ${tag}`);
  console.log(`  ${accepted} accepted, ${result.untranslated.length} still untranslated`);

  if (result.problems.length) {
    console.error(`\n⚠⚠ ${result.problems.length} PROBLEM(S) — do not paste this:\n`);
    for (const p of result.problems) {
      console.error(`  [${p.kind}] ${p.key}`);
      console.error(`      ${p.detail}`);
    }
    console.error(
      `\n⚠ A placeholder mismatch is the one that matters: a dropped {name} renders\n` +
        `  the braces literally on screen, in a language nobody here reads.\n`,
    );
    process.exit(1);
  }

  const out = flag("--out");
  const block = toOverlayBlock(result.accepted);
  if (out) {
    writeFileSync(out, block + "\n", "utf8");
    console.log(`  overlay block written to ${out} — paste it into locales.ts`);
  } else {
    console.log(`\n// paste into ${tag}'s overlay in src/i18n/locales.ts\n`);
    console.log(block);
  }
  if (result.untranslated.length) {
    console.log(
      `\n⚠ ${result.untranslated.length} keys are still untranslated. ` +
        `\`coverage()\` will be below 1: the language must stay \`offered: false\`, or be a ` +
        `PREVIEW, whose missing keys render in English.`,
    );
  }
} else if (cmd === "report") {
  const keys = Object.keys(CATALOG);
  const tags = positional[1] ? [knownTag(positional[1])] : LANGUAGES.map((l) => l.tag);
  console.log(`i18n: ${keys.length} keys in the catalogue\n`);
  // ⚠ The lines are `coverageReport()`'s, so a test holds what they claim —
  // above all that a PREVIEW lists every key it lacks (decided 2026-10-02:
  // previews may lag, and this report is where the lag is read and filled).
  for (const tag of tags) for (const line of coverageReport(tag, keys)) console.log(line);
} else {
  console.error(
    [
      "Usage:",
      "  node --import tsx tools/i18n.mjs export <tag> [--out FILE]",
      "  node --import tsx tools/i18n.mjs import <tag> <FILE> [--out FILE]",
      "  node --import tsx tools/i18n.mjs report [tag]",
    ].join("\n"),
  );
  process.exit(1);
}
