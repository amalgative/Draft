/**
 * **FIRST-PARTY packages in the npm tree — the exemption `notices.mjs` already
 * grants on the cargo side.**
 *
 * `notices.mjs` emits *third-party* notices: it exists to discharge attribution
 * obligations we owe to other people. **We owe none to ourselves**, and the
 * cargo half already says so in one line — `if (root.includes(p.id)) continue;
 * // our own crate`. The npm half had no equivalent, because until the geometry
 * kernel there was no first-party npm package to skip. This is that line, made
 * explicit enough to be checked.
 *
 * ⚠⚠ **THIS IS NOT `exclude`.** `exclude` means *"in the declared tree but does
 * NOT reach `dist/`"*, and `notices.mjs` refuses an exclusion whose files are
 * present in the bundle. A first-party package **does** reach the bundle — the
 * kernel is imported from seven runtime sites — so `exclude` would be a false
 * claim. ⚠ And it would be a false claim that goes *unrefused*: the
 * contradiction check greps `dist/` for the UNSCOPED name (`geometry-kernel`),
 * which a minified bundle is unlikely to contain, so the wrong answer would
 * look like the right one. An exemption that cannot be wrong is not a control.
 *
 * ⚠⚠ **THE DANGEROUS PROPERTY, STATED PLAINLY.** This mechanism deletes an
 * entry *before* the licence audit, so it silences the COPYLEFT verdict as well
 * as the missing-licence one. A list of names anybody may append to is
 * therefore a one-line route to shipping a GPL dependency unnoticed. Everything
 * below exists to make that impossible rather than merely discouraged, and the
 * load-bearing guard is the first one:
 *
 * 1. ⚠⚠ **The package must DECLARE a `LicenseRef-` licence.** Not "must declare
 *    nothing" — that was the first shape proposed, and it is weaker in the way
 *    that matters: it exempts a package precisely when we know least about it,
 *    and it would have applied to the kernel on the day it declared nothing at
 *    all. Requiring a `LicenseRef-` string means the exemption can only ever
 *    reach a package whose author has said *"these are my own terms"*.
 *    **Copyleft becomes unreachable through this mechanism by construction**:
 *    `GPL-3.0-or-later` is not a `LicenseRef-` string and never can be, so no
 *    config edit can launder one. That is a proof, not a policy.
 * 2. **The resolved URL's owner must be one we claim**, matched against
 *    `firstPartyOwners`, and its repository path must equal the entry's own
 *    `repository`. This is not config-controlled: faking it means editing where
 *    the dependency is fetched FROM, which shows up in a `package-lock.json`
 *    diff that a human reads. ⚠ A package installed from the registry resolves
 *    to `registry.npmjs.org` and can never match.
 * 3. **`private: true` in the INSTALLED package.json.** npm refuses to publish
 *    a private package, so nothing on the registry can satisfy this. Read from
 *    disk rather than from the entry, because the entry is built from `npm ls`
 *    and `private` is not one of the fields it reports.
 *
 * ⚠ `reason` and `read` are required and are PROSE — no guard can check them,
 * exactly as with `supply`. They are here so that the next person can tell an
 * examined decision from an inherited one, which is the whole of their value.
 *
 * ⚠ Keyed `name@version`, on `supply`'s reasoning: **a licence is
 * version-specific and an exemption must not follow a package across an
 * upgrade.** If the kernel is ever spun out or relicensed, the version moves
 * and the exemption stops applying rather than silently outliving its reason.
 *
 * ⚠⚠ **It DELETES rather than emitting with a note.** The generated document is
 * headed *Third-party notices*; our own code is not third-party, and the cargo
 * half already omits our own crate rather than listing it. Emitting instead
 * would also mean `src/generated/notices.ts` had to be regenerated inside the
 * build container before `--check` could pass, which would make a one-field fix
 * depend on a machine most sessions do not have.
 */

/** `git+ssh://git@github.com/o/r.git#sha` and `git+https://…` → `github.com/o/r`. */
function repoPathOf(resolved) {
  if (typeof resolved !== "string" || !resolved) return null;
  let s = resolved.split("#")[0];
  s = s.replace(/^git\+/, "");
  /**
   * ⚠ Both spellings occur for ONE dependency: `package.json` declares
   * `git+https://github.com/…` while `package-lock.json` resolves it to
   * `git+ssh://git@github.com/…`. Comparing the raw strings would refuse a
   * correct entry, which is the failure mode that teaches people to loosen the
   * guard until it stops working.
   */
  s = s.replace(/^[a-z0-9+.-]+:\/\//i, "").replace(/^[^@/]*@/, "");
  s = s.replace(/^([^/:]+):/, "$1/"); // scp-like host:owner/repo
  s = s.replace(/\.git$/, "");
  const parts = s.split("/").filter(Boolean);
  return parts.length >= 3 ? parts.slice(0, 3).join("/") : null;
}

const LICENSE_REF = /^LicenseRef-[A-Za-z0-9.\-]+$/;

/**
 * Remove first-party packages from `entries`, or explain why an entry is wrong.
 *
 * @param entries  Map keyed `name@version`, mutated on success.
 * @param config   the parsed `tools/notices.config.json`.
 * @param readPkg  `(dir) => parsed package.json | null`. Injected so the rules
 *                 are testable without a `node_modules` on disk.
 * @returns `{ problems, exempt }` — `problems` is fatal, `exempt` is for the log.
 */
export function applyFirstParty(entries, config, readPkg) {
  const declared = config.firstParty ?? {};
  const owners = (config.firstPartyOwners ?? []).map((o) => o.toLowerCase());
  const problems = [];
  const exempt = [];

  for (const [key, row] of Object.entries(declared)) {
    const e = entries.get(key);

    /* Mirrors noticesSupply's first refusal: an entry for something absent is a
       claim about nothing, and it is the kind that survives longest. */
    if (!e) {
      problems.push(`firstParty "${key}" is not in the dependency tree`);
      continue;
    }
    if (e.source !== "npm") {
      problems.push(
        `firstParty "${key}" is a ${e.source} package — the cargo walk already skips our own crate ` +
          `(see the workspace_members check in notices.mjs); this list is for the npm tree only`,
      );
      continue;
    }
    /* One package, one mechanism. Two answers for one dependency is how they
       come to disagree, and the disagreement is invisible until it matters. */
    for (const [other, holder] of [
      ["supply", config.supply],
      ["vendored", config.vendored],
    ]) {
      if (holder?.[key]) problems.push(`firstParty "${key}" is also under \`${other}\` — it must be in exactly one`);
    }
    if (config.exclude?.[e.name])
      problems.push(`firstParty "${key}" is also under \`exclude\` — a first-party package DOES reach the bundle`);

    for (const field of ["reason", "repository", "read"]) {
      if (!row?.[field]) problems.push(`firstParty "${key}" needs \`${field}\``);
    }
    if (!row?.repository) continue;

    /* ── guard 1: it must have said these are its own terms ── */
    if (!e.license) {
      problems.push(
        `firstParty "${key}" declares NO licence. This list does not cover a package that says nothing — ` +
          `add \`"license": "LicenseRef-<name>"\` to that package first. An exemption granted where we know ` +
          `least is the one worth least`,
      );
      continue;
    }
    if (!LICENSE_REF.test(e.license)) {
      problems.push(
        `firstParty "${key}" declares "${e.license}", which is not a LicenseRef- licence. ` +
          `A package under public terms goes through the normal audit, not this list`,
      );
      continue;
    }

    /* ── guard 2: fetched from somewhere we own ── */
    const path = repoPathOf(e.resolved);
    if (!path) {
      problems.push(`firstParty "${key}" has no resolvable repository URL (resolved: ${e.resolved ?? "absent"})`);
      continue;
    }
    const owner = path.split("/").slice(0, 2).join("/");
    if (!owners.includes(owner)) {
      problems.push(
        `firstParty "${key}" resolves to ${path}, whose owner ${owner} is not in \`firstPartyOwners\``,
      );
      continue;
    }
    if (path.toLowerCase() !== String(row.repository).toLowerCase()) {
      problems.push(`firstParty "${key}" claims ${row.repository} but resolves to ${path}`);
      continue;
    }

    /* ── guard 3: npm will not publish it, so the registry cannot hold it ── */
    const pkg = e.path ? readPkg(e.path) : null;
    if (!pkg) {
      problems.push(`firstParty "${key}": could not read its installed package.json to confirm \`private\``);
      continue;
    }
    if (pkg.private !== true) {
      problems.push(
        `firstParty "${key}" is not \`"private": true\`. A publishable package is not first-party by this rule`,
      );
      continue;
    }

    entries.delete(key);
    exempt.push(key);
  }

  return { problems, exempt };
}
