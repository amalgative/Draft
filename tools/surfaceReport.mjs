/**
 * **The public-surface REPORT — what `release.mjs` step 5 prints, and the one
 * refusal it keeps.** Pure functions, so `release.checks.test.ts` can drive them
 * without cutting anything.
 *
 * ⚠ The SAME four functions live in Redline's `tools/releasePlan.mjs` and
 * Sequence's `tools/surfaceReport.mjs` — written once on 2026-09-21 for the
 * owner's decision below and copied, because the three apps share no package.
 * A change to the rule is a change in all three.
 */

/*
 * ## ⚠⚠⚠ THE SURFACE CHECK IS A REPORT, NOT A GATE — owner, 2026-09-21
 *
 * Whatever the work, fixes or new scope, it is simply released with the next
 * version, i.e. 0.7.2, 0.7.3, 0.7.4 and so on. Every release is a `patch`, so the refusal
 * that used to stop a patch moving the surface would have stopped EVERY release
 * carrying a feature. `release.mjs` now prints this report and carries on.
 *
 * ⚠⚠ **ONE THING STILL STOPS A RELEASE: A REMOVAL THE CHANGELOG DOES NOT MENTION.**
 * The census had two jobs, and only the first went away. An addition is news; a
 * removal is a user's saved setting silently reset, a macro whose action name no
 * longer exists, a panel gone from their rail — and the changelog convention is
 * that `Removed` is the one section never skipped. A printed line in a long
 * release log is not loud: it is loud only if somebody reads it. So a removal
 * refuses **until `## Unreleased` ▸ `### Removed` says something** — which a
 * person writes after reading the list, and which is the fix. It does not ask for
 * a different bump: `patch` is the only one the policy allows, and a gate whose
 * only way out is a bump the owner has ruled out is a gate someone deletes.
 * ⚠ It checks that the section is non-empty, not that it names each id: ids like
 * `markup.setStyle` are not tester language, and the changelog is written for
 * testers. The report prints the ids beside the refusal, so the writer has them.
 * ⚠ A RENAME is a removal plus an addition, and is refused the same way — it is
 * exactly as breaking for the user who had the old name.
 */

/** The ids in one census key — an array's entries, or an object's keys. */
const idsOf = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.keys(x) : []);

/**
 * What moved between two censuses, key by key: `added`, `removed`, and `changed`
 * for an id present in both whose VALUE differs (a panel's stage, a format's
 * version) — which the first `summarise` could not see at all, since it compared
 * keys only and printed "(shape changed)".
 */
export function surfaceDiff(before, after) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const sections = [];
  for (const key of keys) {
    const a = before?.[key];
    const b = after?.[key];
    const was = new Set(idsOf(a));
    const now = new Set(idsOf(b));
    const added = [...now].filter((x) => !was.has(x)).sort();
    const removed = [...was].filter((x) => !now.has(x)).sort();
    const changed = [];
    const valued = (x) => x && typeof x === "object" && !Array.isArray(x);
    if (valued(a) && valued(b)) {
      for (const id of [...now].filter((x) => was.has(x)).sort()) {
        if (JSON.stringify(a[id]) !== JSON.stringify(b[id])) changed.push({ id, from: a[id], to: b[id] });
      }
    }
    if (added.length || removed.length || changed.length) sections.push({ key, added, removed, changed });
  }
  return { sections, removals: sections.reduce((n, s) => n + s.removed.length, 0) };
}

/**
 * The report `release.mjs` prints. Every id is listed — this is what a person
 * writes the changelog from, and `(+40)` is not something anyone can write from.
 * ⚠ Removals FIRST and in capitals: they are the lines a reader must not skim.
 */
export function surfaceReport(diff, since) {
  if (!diff.sections.length) return `  Public surface unchanged since ${since}.`;
  const lines = [`  Public surface changed since ${since}:`];
  for (const s of diff.sections) {
    if (s.removed.length) lines.push(`    − REMOVED ${s.key} (${s.removed.length}): ${s.removed.join(", ")}`);
  }
  for (const s of diff.sections) {
    if (s.added.length) lines.push(`    + ${s.key} (${s.added.length}): ${s.added.join(", ")}`);
    for (const c of s.changed) lines.push(`    ~ ${s.key}.${c.id}: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`);
  }
  return lines.join("\n");
}

/** The notes under `## Unreleased` ▸ `### Removed`, with release.mjs's own filter for what counts as a note. */
export function unreleasedRemovedNotes(changelog) {
  const unreleased = changelog.split(/^## Unreleased\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const removed = unreleased.split(/^### Removed\s*$/m)[1]?.split(/^(?:#{1,4}\s|-{3,}\s*$)/m)[0] ?? "";
  return removed
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && /\w/.test(l))
    .join("\n");
}

/** Why a release is refused over a surface REMOVAL, or `""`. See the section comment above. */
export function surfaceRemovalRefusal(diff, changelog) {
  if (!diff.removals) return "";
  if (unreleasedRemovedNotes(changelog)) return "";
  return (
    `the public surface LOST ${diff.removals} entr${diff.removals === 1 ? "y" : "ies"} (listed above), ` +
    "and CHANGELOG.md's ## Unreleased has nothing under ### Removed"
  );
}
