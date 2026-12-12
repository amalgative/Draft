/**
 * Notices that the dependency trees cannot see, and the rules that keep them
 * honest.
 *
 * ⚠⚠ **TWO OBLIGATIONS FALL THROUGH `notices.mjs` AND NEITHER IS SATISFIED BY
 * REGENERATING.**
 *
 * 1. **A package in the tree that ships no licence file.** `rhino3dm` is
 *    thirteen files — the JS builds, the `.wasm`, a `.d.ts`, a README — and no
 *    `LICENSE`. `packageTexts()` reads `LICENSE`/`COPYING`/`NOTICE` from the
 *    package directory, finds none, and the entry lands with `textIndex: null`.
 *    **MIT requires its notice travel with copies**, so the obligation is real
 *    and the tool has no way to meet it.
 * 2. **Something in NEITHER tree.** `source` is `"npm" | "cargo"`, so a
 *    VENDORED artefact — Arimo's four `.ttf` files under the SIL Open Font
 *    Licence — has no entry to attach a text to. It is not a dependency; it is
 *    a file in the repository, and it carries terms.
 *
 * ## ⚠⚠ THE RULES, AND WHY EACH ONE IS A REFUSAL RATHER THAN A WARNING
 *
 * **A supplied licence text is the most dangerous thing in this tool.** It looks
 * authoritative, nobody can check it against anything, and it outlives whatever
 * made it true. So:
 *
 * - ⚠⚠ **A supply NEVER overrides a text the package ships.** If a package
 *   starts shipping a `LICENSE`, the supply becomes an ERROR. Silently
 *   preferring the supplied copy is how a stale licence outlives its package —
 *   the same shape as every stale claim found on 2026-09-06.
 *   ⚠ A `NOTICE` is not a licence: a package shipping only a NOTICE may be
 *   supplied one, and keeps its NOTICE after it (Apache-2.0 §4(d)).
 * - ⚠ **A supply for a package that is not in the tree is an ERROR**, on
 *   `exclude`'s precedent: *"an allowlist that cannot be wrong is not a
 *   control"*.
 * - ⚠ **A vendored entry whose FILES ARE GONE is an ERROR.** A notice for
 *   something no longer shipped is exactly the stale claim this refuses.
 * - ⚠ **A vendored entry that IS in the tree is an ERROR** — it is a supply,
 *   and the two must not be interchangeable or the file-existence check above
 *   stops applying to it.
 * - ⚠⚠ **Provenance is REQUIRED**, both where the text came from and when it
 *   was read. **A supplied text with no provenance is worse than a missing
 *   one**, because a missing one is visibly missing.
 * - ⚠ **A supply gives `text` OR `textFile`, never both.** `textFile` names one
 *   repository file, or a list of them joined by a blank line, holding the text
 *   exactly as it was read upstream. It exists because 52 supplies inline would
 *   repeat one 11 KB Apache-2.0 document thirty times in a JSON file nobody
 *   could review; a file is a verbatim copy whose hash anyone can compare with
 *   the upstream one. ⚠ A `textFile` that cannot be read is an ERROR — a supply
 *   that resolves to nothing is the missing text this mechanism exists to fill.
 *
 * ## ⚠⚠ AND A MISSING TEXT IS AN ERROR TOO — `requireTexts`
 *
 * **Sixty of 561 notices once had `textIndex: null`, and nothing failed.** The
 * Acknowledgements screen showed the name and the licence id with no text, which
 * reads as a package that ships none — and for eight of them it was this tool's
 * file-name pattern that was blind (`LICENSE_MIT`). MIT, BSD and Apache-2.0 all
 * require the text itself travel with the binary, so a blank is a breach, not a
 * cosmetic gap. Every notice now needs a text, or an entry under `noText` that
 * says why it has none — refused on the same stale-claim rules as `supply`.
 */

import { withNotices } from "./noticeFiles.mjs";

/** Every field a supplied text must carry before it is allowed to matter. */
const PROVENANCE = ["source", "read"];

/** A vendored notice needs those, plus what it is and what it covers. */
const VENDORED_FIELDS = ["license", "text", "files", ...PROVENANCE];

const keyOf = (name, version) => `${name}@${version}`;

/**
 * Fold `supply` and `vendored` into the entries the trees produced.
 *
 * Pure, and it returns problems rather than exiting: `notices.mjs` owns whether
 * a problem stops a build, and this file is testable because it does not.
 *
 * @param entries Map of `name@version` to a notice entry, mutated in place.
 * @param config The parsed `notices.config.json`.
 * @param exists `(path) => boolean`, so the file check can be driven in a test.
 * @param readText `(path) => string | null` for `textFile`, likewise injectable.
 * @returns `{ problems: string[], supplied: number, vendored: number }`
 */
export function applySupplies(entries, config, exists, readText = () => null) {
  const problems = [];
  let supplied = 0;
  let vendored = 0;

  for (const [key, row] of Object.entries(config.supply ?? {})) {
    const entry = entries.get(key);
    if (!entry) {
      problems.push(
        `supply "${key}" names a package that is not in the dependency tree — remove it, or correct the version`,
      );
      continue;
    }
    /* ⚠⚠ The LICENCE decides, not the text. A package that ships only a NOTICE
       has a text (the NOTICE) and no licence, and refusing its supply on that
       text would leave it with an attribution and no terms. An entry built
       without the field (a caller predating it) is judged by its text, as before. */
    const shipsLicence = "shipsLicence" in entry ? entry.shipsLicence : Boolean(entry.text);
    if (shipsLicence) {
      problems.push(
        `supply "${key}" is no longer needed: the package now ships its own licence file. ` +
          `Remove the supply rather than letting it override what the package says.`,
      );
      continue;
    }
    if (row.text && row.textFile) {
      problems.push(`supply "${key}" gives both text and textFile — give exactly one, so there is one answer`);
      continue;
    }
    const missing = PROVENANCE.filter((f) => !row[f]);
    if ((!row.text && !row.textFile) || missing.length) {
      problems.push(
        `supply "${key}" needs ${[!row.text && !row.textFile ? "text" : null, ...missing].filter(Boolean).join(", ")} — ` +
          `a supplied licence with no provenance cannot be checked by anyone`,
      );
      continue;
    }
    let text = row.text;
    if (row.textFile) {
      const files = Array.isArray(row.textFile) ? row.textFile : [row.textFile];
      const parts = files.map((f) => ({ f, body: readText(f) }));
      const unread = parts.filter((p) => typeof p.body !== "string" || !p.body.trim());
      if (!files.length || unread.length) {
        problems.push(
          `supply "${key}" names textFile(s) that cannot be read or are empty: ${unread.map((p) => p.f).join(", ") || "(none given)"}`,
        );
        continue;
      }
      text = parts.map((p) => p.body.trim()).join("\n\n");
    }
    /* ⛔ The package's own NOTICE stays, AFTER the supplied licence: §4(d) does
       not lapse because the licence had to be supplied. */
    entry.text = withNotices(String(text).trim(), entry.notices ?? []);
    entry.supplied = `${row.source}, read ${row.read}`;
    supplied++;
  }

  for (const [key, row] of Object.entries(config.vendored ?? {})) {
    if (entries.has(key)) {
      problems.push(
        `vendored "${key}" is in the dependency tree — it belongs under "supply", where the ` +
          `no-override rule applies to it`,
      );
      continue;
    }
    const missing = VENDORED_FIELDS.filter((f) => !row[f]);
    if (missing.length) {
      problems.push(`vendored "${key}" needs ${missing.join(", ")}`);
      continue;
    }
    const files = Array.isArray(row.files) ? row.files : [row.files];
    const gone = files.filter((f) => !exists(f));
    if (gone.length) {
      problems.push(
        `vendored "${key}" names files that are not in the repository: ${gone.join(", ")} — ` +
          `a notice for something no longer shipped is a stale claim`,
      );
      continue;
    }
    const at = key.lastIndexOf("@");
    entries.set(key, {
      name: at > 0 ? key.slice(0, at) : key,
      version: at > 0 ? key.slice(at + 1) : "",
      license: row.license,
      text: String(row.text).trim(),
      source: "vendored",
      supplied: `${row.source}, read ${row.read}`,
    });
    vendored++;
  }

  return { problems, supplied, vendored };
}

/** What a `noText` allowance must say before it is allowed to excuse anything. */
const NO_TEXT_FIELDS = ["reason", "read"];

/**
 * ⛔ Every notice that will be EMITTED must carry a licence text, unless
 * `config.noText` names it with a reason.
 *
 * ⚠ Run it on the entries that will actually be written — after supplies (they
 * fill texts), after first-party exemptions and after `exclude` removed what
 * does not ship. A notice that is not emitted owes nothing, and one that is
 * emitted with no text is the blank this exists to refuse.
 *
 * ⚠ `noText` is refused on `supply`'s reasoning: an allowance for a package
 * that is absent, or that HAS a text now, is a stale claim, and it is the kind
 * that outlives what made it true because it offends nobody.
 *
 * @param entries Map of `name@version` to a notice entry, after every other pass.
 * @param config The parsed `notices.config.json`.
 * @returns `string[]` problems; empty when every emitted notice has a text.
 */
export function requireTexts(entries, config) {
  const problems = [];
  const allowed = config.noText ?? {};
  for (const [key, row] of Object.entries(allowed)) {
    const entry = entries.get(key);
    if (!entry) {
      problems.push(`noText "${key}" names a package that is not emitted — remove it, or correct the version`);
      continue;
    }
    if (entry.text) {
      problems.push(`noText "${key}" is no longer needed: the notice has a text now. Remove the allowance.`);
      continue;
    }
    const missing = NO_TEXT_FIELDS.filter((f) => !row?.[f]);
    if (missing.length) problems.push(`noText "${key}" needs ${missing.join(", ")}`);
  }
  for (const [key, entry] of entries) {
    if (entry.text || allowed[key]) continue;
    problems.push(
      `${key} (${entry.source}) has NO licence text — its licence requires the text travel with the binary. ` +
        `Supply it under \`supply\` with its provenance, or, if none can exist, name it under \`noText\` with a reason`,
    );
  }
  return problems;
}

export { keyOf };
