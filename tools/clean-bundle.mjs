#!/usr/bin/env node
/**
 * Empty `src-tauri/target/release/bundle` before a release build.
 *
 * ⛔⛔ **THE HALF OF `publish.mjs`'s STALE CHECK THAT WAS NEVER BUILT.** That
 * file refuses any artefact whose filename carries a version other than the one
 * being released, and states its own limit exactly:
 *
 * > *"It cannot see a STALE artifact of the same version … What closes that is
 * > cleaning the bundle directory before a release build, which `updates.md`
 * > should say and this cannot enforce."*
 *
 * ⚠⚠ **`updates.md` did not say it.** Checked 2026-09-20 in
 * `../amalgative-support/licence/updates.md`: its only occurrence of "stale" is
 * about the beta expiry screen. **The remedy that guard delegates had never
 * been written down anywhere**, so the sole defence against republishing
 * yesterday's binary under today's version was a cross-reference to a document
 * that did not carry it.
 *
 * ⚠ **A build only overwrites the formats it produced THIS time.** A run that
 * dies after the `.deb` leaves a previous run's `.AppImage` in place, correctly
 * named, current-versioned, and older than the code — which is the one case the
 * name check provably cannot see, because nothing in a Tauri bundle filename
 * records which build wrote it.
 *
 * ⛔ **Version paths are IMMUTABLE.** A stale same-version artefact cannot be
 * corrected after upload, only superseded. That asymmetry is why this deletes
 * rather than warns: the cost of a false clean is one rebuild, and the cost of
 * a false pass is a wrong binary at a permanent URL.
 *
 * ⚠ It is wired into `tauri:build` rather than into `release.mjs`, because
 * `release.mjs` does not bundle — it cuts the tag and prints `npm run tauri
 * build` as the operator's next step. Cleaning in the release script would have
 * emptied a directory that the actual build then repopulated anyway, and left
 * the real path unguarded. *The enforcement has to sit where the artefacts are
 * written.*
 */
import { rmSync, existsSync, readdirSync } from "node:fs";

const BUNDLE_DIR = "src-tauri/target/release/bundle";

if (!existsSync(BUNDLE_DIR)) {
  console.log(`clean-bundle: ${BUNDLE_DIR} does not exist — nothing to clean.`);
  process.exit(0);
}

/**
 * ⚠ Counted and NAMED before removal, not silently emptied. A build that has
 * been quietly deleting somebody's artefacts every time is the kind of thing
 * that is only noticed when it removes one that mattered, and an operator who
 * sees "removing 4 artifacts from a previous build" can stop and ask why there
 * were four.
 */
const before = readdirSync(BUNDLE_DIR, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => e.name)
  .filter((n) => /\.(AppImage|deb|rpm|exe|msi|dmg|sig|tar\.gz)$/.test(n));

rmSync(BUNDLE_DIR, { recursive: true, force: true });

console.log(
  `clean-bundle: emptied ${BUNDLE_DIR}` +
    (before.length
      ? `\n  removed ${before.length} artifact(s) from a previous build:\n` +
        before.map((n) => `    ${n}`).join("\n") +
        "\n  ⚠ A build only overwrites the formats it produces, so these would have\n" +
        "    survived into the next publish — correctly named and older than the code."
      : "\n  it held no artifacts."),
);
