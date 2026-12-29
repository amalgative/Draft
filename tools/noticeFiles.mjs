/**
 * Reading a package's licence text AND its NOTICE text, for `notices.mjs`.
 *
 * ⛔⛔ **A NOTICE FILE IS NOT AN ALTERNATIVE TO THE LICENCE. It is carried as
 * WELL.** Apache-2.0 §4(d): if the work includes a `NOTICE` text file, a
 * redistribution must include a readable copy of the attribution notices in
 * it. The first reader took the FIRST of `LICENSE`, `COPYING` or `NOTICE` it
 * found and stopped, so a package shipping both carried its licence and lost
 * its NOTICE — and the Acknowledgements screen looked complete. (And where the
 * licence file sorted AFTER the NOTICE — `license` in lower case, `NOTICE` in
 * upper — it carried the NOTICE and lost the LICENCE.)
 *
 * ## ⚠⚠ THE REPRESENTATION: APPENDED TO THE LICENCE TEXT, UNDER A HEADING
 *
 * The generated file has two readers that cannot be changed from here: the
 * vendored licence module's Acknowledgements screen, which shows
 * `LICENSE_TEXTS[textIndex]` and nothing else, and the website's page builder,
 * which parses the same two arrays as JSON. A NOTICE in a NEW field would be
 * dropped by both — silently, which is the failure this exists to prevent. So
 * the NOTICE is appended to the text both already show:
 *
 *     <licence text>
 *
 *     ── NOTICE ──
 *
 *     <NOTICE text>
 *
 * The heading names the file, as `bundledNotices.ts` already does for an
 * AppImage library with several licence files, so a reader can tell which part
 * is the licence and which is the attribution.
 *
 * ⚠ A package that ships ONLY a NOTICE keeps its old text: the NOTICE alone,
 * with no heading. That is what it carried before, and the generated file does
 * not move for it. A supplied licence for such a package goes IN FRONT of the
 * NOTICE — see `applySupplies`.
 *
 * ⚠ Deduplication in `notices.mjs` is by exact text and is unaffected: a
 * licence plus a NOTICE is a different document from the licence alone, which
 * is right — the NOTICE is the part that differs.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * ⚠⚠ **`_` IS A SEPARATOR TOO.** The pattern once accepted only `.` and `-`
 * after the stem, so every Tauri crate and `@tauri-apps/api` — which ship
 * `LICENSE_APACHE-2.0` and `LICENSE_MIT` — landed with `textIndex: null` while
 * carrying both texts.
 *
 * ⚠ Still a STEM match, not a word search: `COPYRIGHT`, `AUTHORS` and the like
 * are left to `supply`, because the names are also used for files that are
 * not licences, and a reader that took them would pick one before a real
 * `LICENSE-*` in the same directory (`C` and `A` sort before `L`).
 */
export const LICENCE_FILE = /^(LICEN[CS]E|COPYING)([._-].*)?$/i;

/** Apache-2.0 §4(d)'s file. Same separators as the licence stem. */
export const NOTICE_FILE = /^NOTICES?([._-].*)?$/i;

/**
 * What a package directory ships.
 *
 * @param dir The installed package directory, or null.
 * @param io `{ exists, list, read }`, injectable for a test.
 * @returns `{ licence: string | null, notices: { file, body }[] }` — `licence`
 *   is the FIRST non-empty licence file in name order (unchanged from the old
 *   reader); `notices` is EVERY non-empty NOTICE file, a body repeated under a
 *   second name kept once.
 */
export function packageTexts(
  dir,
  io = { exists: existsSync, list: (d) => readdirSync(d), read: (f) => readFileSync(f, "utf8") },
) {
  const out = { licence: null, notices: [] };
  if (!dir || !io.exists(dir)) return out;
  /* ⚠ Sorted here rather than trusting the directory order: which licence file
     is "first" decides the text, and a different filesystem must not change it. */
  for (const name of [...io.list(dir)].sort()) {
    const isLicence = LICENCE_FILE.test(name);
    const isNotice = NOTICE_FILE.test(name);
    if (!isLicence && !isNotice) continue;
    let body;
    try {
      body = io.read(join(dir, name)).trim();
    } catch {
      continue; /* unreadable (a directory named LICENSES/, say) — the next candidate */
    }
    if (!body) continue;
    if (isLicence) out.licence ??= body;
    else if (!out.notices.some((n) => n.body === body)) out.notices.push({ file: name, body });
  }
  return out;
}

/**
 * The one text a notice carries: the licence, then each NOTICE under its name.
 *
 * ⚠ With no licence, a single NOTICE is returned bare — the old reader's text
 * for such a package, so it does not move. Several get headings, since nothing
 * else would say where one ends.
 *
 * @returns the text, or null when there is neither.
 */
export function withNotices(licence, notices = []) {
  const parts = notices.map((n) => `── ${n.file} ──\n\n${n.body}`);
  if (licence) return [licence, ...parts].join("\n\n");
  if (notices.length === 1) return notices[0].body;
  return parts.length ? parts.join("\n\n") : null;
}
