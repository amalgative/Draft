/**
 * The Command Register's version STAMP, as a version-sync target.
 *
 * ⛔ `COMMAND_REGISTER.html`'s title block names the build it was measured
 * against — `AMALGATIVE DRAFT <b>0.6.5 B</b> + main` — and it said 0.6.3 B for
 * weeks after 0.6.4 and 0.6.5 shipped. Nothing derived it, so nothing moved it.
 * Decided 2026-10-03 (REVIEW_SWEEP_2026-10-02 Q13, option a): version-sync writes
 * it from `version.json`, and the register is on `release.mjs`'s RELEASE_WRITES,
 * so a release commit carries the new stamp.
 *
 * ⚠ PURE, and in its own module, because `version-sync.mjs` is a script whose
 * top level reads the working directory and calls `process.exit`. A test can
 * import this and ask "what would version-sync write?" without running the
 * script or touching the real file.
 *
 * ⚠ Only the text inside the `<b>` is the version. The ` + main` after it says
 * the register was measured on main past that build, and is the register's to
 * keep.
 */
import { displayOf } from "./versionStrings.mjs";

/** The stamp's whole shape. Global so a SECOND stamp is counted, not ignored. */
const STAMP = /(AMALGATIVE DRAFT <b>)([^<]*)(<\/b>)/g;

/**
 * Rewrite the register's stamp to `displayOf(v)`.
 *
 * ⛔ Throws unless exactly ONE stamp is found. A stamp that stops matching —
 * the title block reworded, the product name recased — would otherwise leave
 * the file untouched and `--check` reporting "in sync" about a stamp it can no
 * longer see. That is how the stamp went stale the first time.
 *
 * @param {string} html  the register's contents
 * @param {{version: string, channel: string, counter?: unknown}} v  version.json
 * @returns {string} the contents with the stamp written
 */
export function stampRegister(html, v) {
  const found = html.match(STAMP)?.length ?? 0;
  if (found !== 1) {
    throw new Error(
      `COMMAND_REGISTER.html: expected exactly one "AMALGATIVE DRAFT <b>...</b>" version stamp, found ${found} - version-sync cannot keep a stamp it cannot find`,
    );
  }
  return html.replace(STAMP, (_m, open, _old, close) => `${open}${displayOf(v)}${close}`);
}

/** The version the register's stamp currently names, or null if it has none. */
export function registerStampOf(html) {
  const all = [...html.matchAll(STAMP)];
  return all.length === 1 ? all[0][2] : null;
}
