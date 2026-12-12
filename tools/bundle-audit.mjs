#!/usr/bin/env node
/**
 * Bundle audit - what must NOT be in a release build.
 *
 * WARNING: this exists because it already happened. On 2026-08-18 `Amalgative
 * Editor` was found shipping 158 MB of third-party architectural drawings - a
 * real bid set and a named client's set - embedded in every build. They were
 * gitignored, so git was clean; they sat in `public/`, which Vite copies verbatim
 * into `dist/`, which `tauri.conf.json` embeds in the application. Nothing looked
 * wrong anywhere a person would have looked.
 *
 * Runs on the BUILT bundle, never on source. A source grep would fire on 307
 * explanatory comments in Draft alone and be switched off within a week.
 *
 * Usage:  node tools/bundle-audit.mjs [--dist dist] [--config tools/bundle-audit.config.json]
 * Exit:   0 clean | 1 one or more checks failed
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname, basename, relative } from "node:path";

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const DIST = arg("dist", "dist");
const CONFIG_PATH = arg("config", "tools/bundle-audit.config.json");

const cfg = {
  /** Hard ceiling on the whole bundle. Catches the 2026-08-18 class generically. */
  maxBytes: 25 * 1024 * 1024,
  /** Extensions that have no business in a shipped bundle. */
  forbiddenExt: [".pdf", ".amed", ".amdr", ".dwg", ".dxf", ".rvt", ".skp", ".xlsx", ".zip"],
  /** Filenames allowed despite the rule above, each with a reason. */
  allowFiles: {},
  /** Chunks that are third-party. Excluded from the string scan, still sized. */
  vendorPatterns: ["pdf.worker", "manifold", "three", "vendor"],
  /**
   * Competitor / trademark terms, case-insensitive, matched as SUBSTRINGS.
   *
   * ⚠⚠ **THIS LIST MUST MATCH `site/check.mjs`'s `MARKS` IN `amalgative-support`.**
   * Until 2026-08-19 it did not, and neither list contained the other: the apps
   * watched `microstation`, `foxit` and `nitro pro` that the site did not, and
   * the site watched `Autodesk`, `Acrobat`, `Rhino`, `MS Project` and `Procore`
   * that the apps did not. **`Rhino 3DM` was therefore shipping in Draft's
   * bundle, twice, with no exemption and a clean audit** — not allowed by
   * anybody, just unwatched. The 2026-08-18 session audited the EXEMPTIONS in
   * both directions and never compared the list of marks itself; this is that
   * same hole one level up.
   *
   * ⚠ A mark added here that the site does not carry (or vice versa) re-opens
   * the gap silently, because both guards go on passing.
   */
  trademarks: [
    "autocad", "autodesk", "acrobat", "bluebeam", "revu", "revit", "sketchup",
    "rhino", "primavera", "navisworks", "solidworks", "microstation", "bricscad",
    "foxit", "nitro pro", "procore", "ms project", "microsoft project",
    /*
     * ⚠ WIDENED FROM 18 TO 30 ON 2026-10-13, with the family (decided
     * 2026-10-10: other companies' product names are replaced everywhere, and
     * watched). Sequence led and site/check.mjs's MARKS took the same 30 at
     * amalgative-support b119fda. All twelve measured 0 hits in Draft's bundle
     * before adding them. The bare short forms `p6`, `msp`, `jira` and `asana`
     * are deliberately NOT here: this audit matches substrings in a minified
     * bundle, where they occur by chance (`jira` once, inside base64).
     */
    "excel", "powerpoint", "google sheets", "google docs", "microsoft word",
    "smartsheet", "sharepoint", "figma", "trello", "powerproject", "msp xml",
    "p6 xer",
    /*
     * ⚠⚠ **`adobe` AND `illustrator` ARE RULED IN AND HELD, AND THE
     * REASON IS NOT THE ONE THAT USED TO STAND HERE.** The old note said
     * watching them *would mean exempting a vendored library's format constants
     * string by string, against minified output that changes every build*, and
     * called it a question needing a ruling. The ruling came on 2026-09-19:
     * **add the marks.** Then the measurement was done, and the cost of the work
     * turned out not to be the obstacle. The SHAPE OF THE UNIT is.
     *
     * ▶ Measured on that day's Draft bundle: **7 occurrences in the scanned
     * chunks, all in `index-*.js`, covered by 6 exemptions** — the `.ai`
     * sniffer's two magic-bytes sentinels, fontkit's CFF ROS registry, and three
     * pdf-lib CMap / CIDSystemInfo constants. Not one is prose of ours; every
     * one is a literal somebody else's format fixes, the same test
     * `AutoCAD Binary DXF` and `SketchUp Model` already pass. The six are
     * written out with their reasons in the config's `_heldAllowStringsAdobe`,
     * ready to move. ⚠ `pdf.worker` carries **60** more and is never scanned.
     *
     * ⛔⛔ **THE UNIT SPANS FOUR REPOSITORIES, AND THE NOTE BELOW NAMES TWO.**
     * ⚠ It counts SIDES — marks, exemptions, sibling — so its three and this
     * four are not the same unit of measure; count repositories, which is what
     * has to be edited. The AI marks are held because `markListsAgree.test.ts`
     * pairs this list with the sibling's `MARKS`, and that pair is the only half
     * a Draft session can see.
     * `amalgative-support/site/verify.mjs` compares `MARKS` against **every
     * product's** `tools/bundle-audit.mjs`, and exits 1 on any difference:
     *
     *     Draft 18 · Redline 18 · Sequence 18 · site 18   — measured, in step
     *
     * So moving Draft and the site alone does not close a gap; it opens two,
     * against two repositories a Draft session must not edit. And they are not
     * one-line changes there either — **Redline's built bundle holds 11 of these
     * occurrences and Sequence's 3**, each needing its own exemption and reason,
     * against bundles this session cannot audit.
     *
     * ▶ What lands together: these two marks, those six exemptions, the
     * sibling's `MARKS`, and the same pair plus exemptions in Redline and
     * Sequence. ⚠ Whoever does it should note that `verify.mjs` reads each
     * product's MAIN checkout, so a branch is not enough on any side.
     */
    /*
     * ⚠⚠ **THE SEVEN AI MARKS ARE PREPARED AND NOT YET ADDED**, and the reason is
     * the sentence above: `markListsAgree.test.ts` compares this list against
     * `amalgative-support/site/check.mjs`'s `MARKS` on every run, and adding
     * them here alone is exactly the divergence that let `Rhino 3DM` ship.
     *
     * ⚠ The sibling checkout is on ANOTHER session's branch. Putting a change
     * there silently is the shared-checkout hazard one repository up, so the
     * pair must land together:
     *
     *     anthropic, claude, openai, google, ollama, llama, lm studio
     *
     * ⚠ Written WITHOUT quotes on purpose: `markListsAgree.test.ts` reads this
     * array with `matchAll(/“([^”]+)”/g)` over the raw block and does not strip
     * comments, so a quoted name in a note IS a watched mark to it. Quoting them
     * here made the guard report seven marks that are not in the list.
     *
     * ⛔⛔ **THIS SAID `gemini`, AND THE PROVIDER IS `google`.** `providers.ts`
     * declares `ProviderId` as the union of local, claude, openai and google —
     * spelled out in words here, see below — and the
     * exemption written the same day says `google` too. A held list is not
     * exercised by anything, so the one term that did not match would have been
     * found only by whoever landed the pair — and it would have read as the
     * sibling repository disagreeing rather than as a typo here.
     *
     * ⛔⛔⛔ **AND HOLDING THE MARKS ALONE TURNED THE GATE RED.** The note that
     * stood here said their exemptions were *already written in the config file
     * … so the moment both lists move, the audit stays green*. That is true of
     * the moment the lists move and false of every moment until then: **rule 5d
     * fails an exemption that names no watched mark**, so thirteen of them —
     * every AI entry, the local runners included — reported as silencing
     * something that was never watched. `audit` exited 1 over a change whose
     * whole content was declining to make a change.
     *
     * ▶ So the exemptions are held too, in the config's `_heldAllowStrings`,
     * with the ruling's reasoning verbatim. ⚠⚠ **The unit that lands is three-sided:
     * these seven marks, those thirteen exemptions, and the sibling's `MARKS`.**
     * Moving any one alone breaks a different guard than the last.
     *
     * ⛔ **AND THAT COUNT IS UNDERSTATED — SEE THE PARAGRAPH ABOVE.** Three is
     * what `markListsAgree.test.ts` can see. `site/verify.mjs` also compares
     * `MARKS` against Redline's and Sequence's lists and exits 1 on a
     * difference, so these seven marks are a FIVE-sided unit, and every count of
     * remaining work written from inside Draft has pointed the same way: at less
     * than there is.
     *
     * ⛔⛔⛔ **AND WRITING THIS NOTE BROKE THE PARITY GUARD TWICE OVER.** The
     * paragraph above about quoting is four lines up, and both corrections were
     * drafted with ordinary double quotes anyway: a `ProviderId` union and a
     * quotation of the old note. `markListsAgree.test.ts` read them as four new
     * marks plus one 160-character one, and failed. ⚠ **`[^` `]` matches a
     * newline**, so a quoted span wrapped across two comment lines counts —
     * checking with a single-line pattern showed the union and missed the
     * quotation entirely. Use the guard's own regex to check, not one that
     * looks like it.
     */
  ],
  /**
   * Exact substrings allowed to contain a trademark, each with a REASON.
   * A bare allowlist becomes a place to silence the check; the reason is what
   * makes each entry a decision somebody made and can be asked about.
   */
  allowStrings: {},
  ...(existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, "utf8")) : {}),
};

if (!existsSync(DIST)) {
  console.error(`bundle-audit: no ${DIST}/ - run the build first.`);
  process.exit(1);
}

/**
 * ⚠⚠ A STALE `dist/` is worse than a missing one, because it passes.
 *
 * This tool reads whatever was last built and never builds. On 2026-08-26 that
 * meant it reported "clean" all session while the bundle predated the day's
 * work - and a rebuild immediately failed on four keys that had been shipping
 * since the `io/convert` slice. **A missing dist fails loudly and a stale one
 * lies**, which is the wrong way round.
 *
 * So: if anything under `src/` is newer than the newest file in `dist/`, say so
 * and stop. It cannot know whether the difference matters; it knows the answer
 * it is about to give is about a different program.
 */
const newest = (dir) => {
  // ⚠ Accepts a FILE as well as a directory — `index.html` and `vite.config.ts`
  // are build inputs and are not directories.
  if (!statSync(dir).isDirectory()) return statSync(dir).mtimeMs;
  let best = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "target") continue;
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else best = Math.max(best, statSync(full).mtimeMs);
    }
  };
  walk(dir);
  return best;
};

/**
 * ⚠⚠⚠ **EVERY INPUT THAT REACHES `dist/`, NOT JUST `src/` — and it was just
 * `src/`, which is blind to the directory this whole tool exists because of.**
 *
 * The 2026-08-18 incident put 158 MB of a named client's drawings in
 * **`public/`**, which Vite copies VERBATIM into `dist/`. Nothing in `src/`
 * changed. So a staleness check that watches only `src/` reports "clean" on a
 * bundle predating the exact vector this file was written for, and the header's
 * own sentence applies to the check itself: *nothing looked wrong anywhere a
 * person would have looked.*
 *
 * ⚠ Measured before it was changed: `touch src/version.ts` refuses correctly;
 * `touch public/icon.png` reports **clean - 12 files, 5.1 MB**.
 *
 * `index.html` and `vite.config.ts` are here for the same reason — both change
 * what lands in `dist/` without any file under `src/` moving.
 *
 * ⚠ `package.json` is deliberately NOT here: `version-sync` rewrites it and
 * `src/version.ts` together, so it can never be newer than `src/` and would
 * only add noise.
 */
const BUILD_INPUTS = ["src", "public", "index.html", "vite.config.ts"];
const distNewest = newest(DIST);
const staleAgainst = BUILD_INPUTS.filter((p) => existsSync(p) && newest(p) > distNewest);
if (staleAgainst.length) {
  console.error(
    `bundle-audit: ${DIST}/ is OLDER than ${staleAgainst.join(", ")} - it would report on a stale bundle.\n` +
      "  Run the build first. A missing dist fails loudly; a stale one passes quietly,\n" +
      "  which is how four trademarked keys shipped unnoticed until a rebuild.\n" +
      "  ⚠ public/ is copied VERBATIM into the bundle and is how the 2026-08-18 drawings shipped.",
  );
  process.exit(1);
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  }
})(DIST);

const failures = [];
const note = (check, detail) => failures.push({ check, detail });
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/* -- 1. size ceiling ------------------------------------------------------ */
const total = files.reduce((n, f) => n + statSync(f).size, 0);
if (total > cfg.maxBytes) {
  const biggest = files
    .map((f) => [f, statSync(f).size])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([f, s]) => `      ${mb(s).padStart(9)}  ${relative(DIST, f)}`)
    .join("\n");
  note("size", `${mb(total)} exceeds the ${mb(cfg.maxBytes)} ceiling. Largest:\n${biggest}`);
}

/* -- 2. files that must not ship ------------------------------------------ */
for (const f of files) {
  const ext = extname(f).toLowerCase();
  if (!cfg.forbiddenExt.includes(ext)) continue;
  if (cfg.allowFiles[basename(f)]) continue;
  note(
    "file",
    `${relative(DIST, f)} (${mb(statSync(f).size)}) - ${ext} does not belong in a bundle. ` +
      `If it is a test fixture it belongs outside the repo; see release-hygiene.md section 1.`,
  );
}

/* -- 3. source maps ------------------------------------------------------- *
 *
 * ⚠⚠ **BOTH SHAPES. A `.map` FILE IS THE ONE THAT IS EASY TO SEE.**
 *
 * `build.sourcemap: "inline"` emits no `.map` at all — it appends a
 * `sourceMappingURL=data:application/json;base64,…` comment carrying the entire
 * original source inside the shipped `.js`. A filter on the extension reports a
 * clean bundle over a build that ships every line of source, which is the same
 * failure as scanning zero files: the check passes by looking in the wrong
 * place.
 *
 * ⚠ Draft emits neither today. That is exactly when to add the second half —
 * a gap found while it is empty costs nothing to close. */
for (const f of files.filter((x) => x.endsWith(".map"))) {
  note("sourcemap", `${relative(DIST, f)} - ships your source. Disable sourcemaps for release builds.`);
}
for (const f of files.filter((x) => /\.(js|mjs|cjs|css)$/.test(x))) {
  if (/sourceMappingURL\s*=\s*data:/.test(readFileSync(f, "utf8"))) {
    note(
      "sourcemap",
      `${relative(DIST, f)} carries an INLINE source map (sourceMappingURL=data:).\n` +
        "      -> it ships your source with no .map file to notice. Set build.sourcemap false.",
    );
  }
}

/* -- 4. secrets ----------------------------------------------------------- */
const SECRET = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key PEM"],
  [/\bAMED_[A-Z_]*(SECRET|TOKEN|PRIVATE|PASSWORD)\b/, "an AMED_* secret name"],
  [/untrusted comment: minisign secret key/, "a minisign SECRET key"],
];
for (const f of files.filter((x) => /\.(js|mjs|cjs|json|html|css|txt)$/.test(x))) {
  const src = readFileSync(f, "utf8");
  for (const [re, what] of SECRET) {
    if (re.test(src)) note("secret", `${relative(DIST, f)} contains ${what}.`);
  }
}

/* -- 5. trademarks in OUR code -------------------------------------------- */
const isVendor = (f) => cfg.vendorPatterns.some((p) => basename(f).includes(p));
const tmRe = new RegExp(`(${cfg.trademarks.join("|")})`, "gi");
const allowed = Object.keys(cfg.allowStrings);

/**
 * Every range an exempted string occupies in this file.
 *
 * ⚠⚠ **AN EXEMPTION MUST COVER THE MARK, NOT MERELY SIT NEAR IT.** This check
 * used to build a ±60-character window around each mark and skip the hit if any
 * exempted string appeared ANYWHERE in that window. **So an exemption silenced
 * whatever the MINIFIER happened to park beside it**, and the verdict was a
 * function of bundler layout rather than of the code.
 *
 * Measured on the 2026-08-19 pre-change bundle: 37 mark occurrences really were
 * inside an exempted literal, and **2 were suppressed by adjacency alone** —
 * `revitpreview`, a CFB stream name that had no exemption and that nobody had
 * ever decided about, silenced by `"Revit 20"` from the version table 20
 * characters away; and the `Revit ` prefix of a diagnostic, silenced by
 * `"version not stated in the file"`.
 *
 * ⚠⚠ **That second one is the shape to remember: the exemption that silenced a
 * product name CONTAINS NO PRODUCT NAME.** It passed the stale-exemption check
 * below, because that check only asks whether the string is still present. Hence
 * the third rule, in 5c: an exemption that names no mark cannot excuse one.
 *
 * ⚠⚠⚠ **THE OFFSETS MUST COME FROM THE TEXT THE MARKS WERE FOUND IN, AND FOR A
 * YEAR THEY CAME FROM A LOWERCASED COPY OF IT.**
 *
 * This used to search `text.toLowerCase()` and push those indices, while the
 * mark scan below indexes the ORIGINAL `src`. **`String.prototype.toLowerCase`
 * does not preserve length.** `İ` (U+0130, the Turkish dotted capital I) lowers
 * to two code units — `i` plus a combining dot above — so every offset after one
 * of them is reported one character too high, cumulatively.
 *
 * ⚠ Measured on the 2026-09-19 bundle, which is not a contrived case: the
 * windows-1254 codepage table carries **six** `İ`, at about 2.31 MB into
 * `index-*.js`, and every exempt range past that point was **6 characters to the
 * right of the string it was meant to cover.** A correct exemption for
 * `.of("Adobe")` — one of the pdf-lib font constants — was rejected, because its
 * range began one character AFTER the mark it contained.
 *
 * ⚠⚠ **And the false-fail is the harmless half.** A range shifted right by six
 * is still a range: it lands on whatever the minifier parked six characters
 * along, which can be a DIFFERENT mark, and that one is then silenced by an
 * exemption that has nothing to do with it. That is the ±60-character window
 * defect described above, arriving by a second route after the window was
 * removed — a verdict that is a function of layout rather than of the code.
 *
 * So the search now runs over the ORIGINAL text with a case-insensitive regex,
 * and the indices are native. ⚠ Stepped by `lastIndex = m.index + 1` rather than
 * left to `matchAll`, which would skip a self-overlapping exemption's second
 * occurrence and silently narrow coverage.
 */
const escapeForRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const exemptRanges = (text) => {
  const out = [];
  for (const a of allowed) {
    const re = new RegExp(escapeForRegExp(a), "gi");
    for (let m; (m = re.exec(text)); re.lastIndex = m.index + 1) out.push([m.index, m.index + m[0].length]);
  }
  return out;
};

/**
 * The files the mark scan actually reads — everything else is vendor or not text.
 *
 * ⚠⚠ **Hoisted so it can be COUNTED, and the count is checked below.** Inlined
 * in the `for`, an empty result meant the scan read nothing and the audit still
 * printed `clean` — the same shape as `verify.mjs` in amalgative-support passing
 * because it found no work to do, and as running this before a build.
 */
const textFiles = files.filter((x) => /\.(js|mjs|cjs|html|css)$/.test(x));
const scanned = textFiles.filter((x) => !isVendor(x));

/**
 * ⚠⚠ **WHAT THE VENDOR RULE EXCLUDED, REPORTED — because it is a SUBSTRING
 * match on the basename and it over-reaches silently.**
 *
 * `vendorPatterns` holds `"three"`, and `isVendor` asks
 * `basename(f).includes(p)`. Draft authors modules called `threeDRotateCommand`
 * — so a chunk emitted under that name would be classed as third-party and
 * dropped from the mark scan, with nothing said. The same is true of any file
 * whose name contains `vendor` or `manifold`.
 *
 * Nothing is excluded wrongly today: the only exclusions are the real
 * `manifold` chunks. **This makes the exclusion VISIBLE rather than narrowing
 * the patterns**, because the patterns are right for the job and the risk is
 * that a future chunk name quietly joins them. A number in the success line is
 * what lets somebody notice.
 */
const excludedAsVendor = textFiles.filter(isVendor).map((f) => relative(DIST, f));

const hits = new Map();
for (const f of scanned) {
  const src = readFileSync(f, "utf8");
  const ranges = exemptRanges(src);
  for (const m of src.matchAll(tmRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (ranges.some(([rs, re]) => rs <= start && re >= end)) continue;
    const ctx = src.slice(Math.max(0, start - 60), end + 60).replace(/\s+/g, " ").trim();
    const key = `${relative(DIST, f)} ${ctx}`;
    if (!hits.has(key)) hits.set(key, { file: relative(DIST, f), ctx });
  }
}
for (const h of hits.values()) {
  note(
    "trademark",
    `${h.file}: "...${h.ctx}..."\n      -> if this is a format identifier or a truthful interop ` +
      `statement, add the exact string to allowStrings WITH A REASON.`,
  );
}

/* -- 5b. exemptions that have outlived their use --------------------------- *
 *
 * ⚠⚠ **The other direction, and the half that was missing.** An allowStrings
 * entry whose string is no longer in the bundle is a hole nobody is watching:
 * the next mention lands inside it silently and the audit still reports clean.
 *
 * This is the rule `amalgative-support/site/check.mjs` already applies to its
 * own MARK_EXEMPT, and it is the half that caught four trademark files there.
 * It was absent here, and on 2026-08-18 both of Manage's exemptions were found
 * to be covering nothing — by hand, after the labels they excused had already
 * been removed.
 *
 * ⚠ Scanned over the SAME text the check above scans, vendor chunks excluded.
 * An exemption is for OUR string; one that only matches inside a dependency is
 * not doing the job it was written for. */
{
  const ourText = files
    .filter((x) => /\.(js|mjs|cjs|html|css)$/.test(x) && !isVendor(x))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  for (const [str, reason] of Object.entries(cfg.allowStrings)) {
    if (!reason || !String(reason).trim()) {
      note("trademark", `allowStrings["${str}"] has no reason — every exemption is a decision somebody must be able to defend.`);
    }
    if (!ourText.includes(str)) {
      note(
        "trademark",
        `allowStrings["${str}"] matches nothing in the bundle any more.\n` +
          `      -> the string it excused is gone, so the exemption is now a hole. Remove it.`,
      );
    }
  }
}

/* -- 5c. an exemption that names no mark cannot excuse one ----------------- *
 *
 * ⚠⚠ **The third direction, and the one the other two could not see.** 5b asks
 * whether an exemption still matches SOMETHING; it never asked whether the thing
 * it excuses is a trademark at all. `"version not stated in the file"` contains
 * no product name, matched happily, and was silencing the word `Revit` thirty
 * characters to its left under the old ±60 window.
 *
 * An exemption is a decision to allow a MARK. One that carries no mark is
 * either dead weight or a silencer pointed at something nobody named. */
{
  for (const str of Object.keys(cfg.allowStrings)) {
    if (!cfg.trademarks.some((t) => str.toLowerCase().includes(t))) {
      note(
        "trademark",
        `allowStrings["${str}"] contains no term from the trademarks list.\n` +
          `      -> an exemption excuses a MARK; this one names none, so it can only be silencing ` +
          `something it was never written for. Remove it, or add the term it is really about.`,
      );
    }
  }
}

/* -- 5d. every mark must actually be matchable by the scanner -------------- *
 *
 * ⚠⚠ **The direction 5, 5b and 5c cannot see: whether the SCANNER can match the
 * marks at all.** All three of those reason about exemptions. Nothing asked
 * whether a term on the list does anything, so a mark could sit there looking
 * watched and match nothing — which is exactly the state `Rhino 3DM` shipped in,
 * one level up: not allowed by anybody, just unwatched.
 *
 * ⚠⚠ **"Something matched" is NOT "this term matched".** `check.mjs`'s first
 * version in `amalgative-support` asserted only that the regex FIRED against a
 * probe, and a planted `Revu-` PASSED because a shorter alternative matched
 * elsewhere in the probe. The guard written to stop guards checking nothing was
 * itself checking nothing. Hence the match must BE the term.
 *
 * Two outcomes, because they have different fixes:
 *
 *   unwatched  the scanner does not match the term at all — the term is wrong
 *   shadowed   a different entry matches instead — the LIST is wrong, and the
 *              longer term is dead while the shorter one silently stands in
 *
 * ⚠ The terms are interpolated raw into the RegExp above, so a regex
 * metacharacter makes a mark mean something other than itself — `nitro.` would
 * watch `nitrox` too, and no probe can see that because the term still matches
 * itself. That is checked separately rather than inferred. */
{
  const META = /[\\^$.|?*+()[\]{}]/;
  for (const t of cfg.trademarks) {
    if (META.test(t)) {
      note(
        "trademark",
        `trademarks["${t}"] contains a regex metacharacter.\n` +
          `      -> the list is interpolated straight into the scanner, so this term does not mean ` +
          `itself. Write it literally, or escape it here and in site/check.mjs.`,
      );
      continue;
    }
    // A probe of the bare term: anything else around it could be matched by a
    // DIFFERENT entry, which is the trap the site-side guard fell into.
    // ⚠ Probed against `tmRe` — the SCANNER ITSELF, not a fresh regex built the
    // same way. A rebuilt copy only ever proves the list is consistent with
    // itself, and the `unwatched` branch below could then never fire: every
    // literal term matches itself. Pointed at the real scanner, the guard
    // follows it — add `\b` to `tmRe`, as `site/check.mjs` has, and a term with
    // a trailing hyphen becomes unwatched and is reported.
    // ⚠ `matchAll` does not advance `tmRe.lastIndex`, so reusing it is safe.
    const found = [...t.matchAll(tmRe)].map((m) => m[0].toLowerCase());
    if (!found.length) {
      note(
        "trademark",
        `trademarks["${t}"] is UNWATCHED — the scanner matches nothing in it.\n` +
          `      -> it is on the list and doing nothing, which reads as watched and is not.`,
      );
    } else if (!found.includes(t.toLowerCase())) {
      note(
        "trademark",
        `trademarks["${t}"] is SHADOWED by "${found[0]}" — that matches instead.\n` +
          `      -> the longer term is dead. Remove the shorter entry, or accept that only the ` +
          `shorter one is ever reported.`,
      );
    }
  }
}

/* -- 5e. the mark scan must have read something ---------------------------- *
 *
 * ⚠⚠ **A scan of zero files finds zero marks and is indistinguishable from a
 * clean bundle.** `dist/` exists (checked at the top) but could hold only vendor
 * chunks, or the extension list could stop matching what the bundler emits — and
 * either way every trademark rule above passes by having nothing to look at. */
if (!scanned.length) {
  note(
    "trademark",
    `the mark scan read 0 files, so every trademark rule passed by having nothing to look at.\n` +
      `      -> ${files.length} file(s) in ${DIST}/, all vendor or non-text. Check the build output ` +
      `and the vendorPatterns list.`,
  );
}

/* -- report --------------------------------------------------------------- */
const byCheck = new Map();
for (const f of failures) byCheck.set(f.check, [...(byCheck.get(f.check) ?? []), f.detail]);

if (!failures.length) {
  // ⚠ States what was CHECKED, not that everything is well. The site-side
  // `check.mjs` said "no third-party product names" while watching 18 named
  // competitors — a guard claiming a scope it does not have, in its own success
  // line. This one reports the breadth so a reader can see it, and so a scan
  // that quietly narrowed to nothing is visible instead of reassuring.
  console.log(
    `bundle-audit: clean - ${files.length} files, ${mb(total)} (ceiling ${mb(cfg.maxBytes)}); ` +
      `${scanned.length} scanned for ${cfg.trademarks.length} watched marks` +
      (excludedAsVendor.length ? `; ${excludedAsVendor.length} excluded as vendor: ${excludedAsVendor.join(", ")}` : ""),
  );
  process.exit(0);
}
console.error(`\nbundle-audit FAILED - ${failures.length} finding(s) in ${DIST}/\n`);
for (const [check, details] of byCheck) {
  console.error(`  ${check.toUpperCase()} (${details.length})`);
  for (const d of details) console.error(`    * ${d}`);
  console.error("");
}
console.error("A release must not ship these. See release-hygiene.md.\n");
process.exit(1);
