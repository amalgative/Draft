/**
 * Sweep `src/ui/common/` for English a human wrote, and print the candidates.
 *
 * ⚠⚠ **A TOOL, NOT A GUARD, and that is deliberate.** It reports ~150
 * candidates of which the real ones have been in single figures; an exemption
 * list long enough to make it green would BE the guard, and this repository's
 * standing rule is that every entry on such a list is a hole.
 * `jsxTextChildren.test.ts` records the same decision for `ui/` at large.
 *
 * ⚠ It exists because on 2026-08-28 a handoff heading said *"`ui/common` holds
 * no English"* and running this found one more: `renderFailure` in the gated
 * `plotHost.ts` ended `|| "The preview could not be drawn."`. **Neither
 * `jsxTextChildren` nor `literalRenderedAttrs` could ever have seen it** — both
 * read `.tsx` and both exclude the gated files.
 *
 * ⚠ Read the output, do not count it. The known noise is CSS class strings,
 * relative import paths, key names (`Escape`, `ArrowDown`), and template
 * fragments that a quote-scanner cannot tell from prose.
 *
 *     node tools/ui-common-english.mjs
 */
import { readdirSync, readFileSync } from "node:fs";

const DIR = "src/ui/common";
/** Canonical in every language: typed command names, key names, unit suffixes. */
const CANONICAL = /^(Escape|Enter|Tab|Home|End|Arrow(Up|Down|Left|Right)|MB|GB|KB)$/;

const candidates = [];
for (const file of readdirSync(DIR).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))) {
  const lines = readFileSync(`${DIR}/${file}`, "utf8").split("\n");
  // ⚠ Block comments AND JSX `{/* … */}` — the second is what made the first
  // run of this report two false positives longer than it needed to be.
  let inComment = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (inComment) {
      if (line.includes("*/")) inComment = false;
      return;
    }
    if (line.startsWith("//")) return;
    if (line.startsWith("/*") || line.startsWith("{/*")) {
      if (!line.includes("*/")) inComment = true;
      return;
    }
    if (line.startsWith("*")) return;
    const at = `${file}:${i + 1}`;
    for (const [, text] of raw.matchAll(/"([^"]{2,})"/g)) {
      if (/^\.{1,2}\//.test(text)) continue;                    // an import path
      if (/^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)*$/.test(text)) continue; // css classes
      if (/^[a-z][A-Za-z0-9]*$/.test(text)) continue;           // camelCase identifier
      if (CANONICAL.test(text)) continue;
      if (!/[A-Za-z]{2}/.test(text)) continue;                  // punctuation, numbers
      if (!/[A-Z]/.test(text) && !/ /.test(text)) continue;
      candidates.push(`${at}  literal "${text}"`);
    }
    for (const [, text] of raw.matchAll(/>([A-Z][A-Za-z ,.…’'!?&()-]{1,60})</g)) {
      candidates.push(`${at}  text child >${text}<`);
    }
  });
}

console.log(candidates.join("\n"));
console.log(`\n${candidates.length} candidates — READ them; most are CSS, imports and template fragments.`);
