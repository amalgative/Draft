import { coverage, isPreview, isSpellingOverlay, languageDef, DEFAULT_LANGUAGE, type LanguageTag } from "./locales";

/**
 * ⚠⚠ **What `tools/i18n.mjs report` prints for one language** — here rather
 * than in the script so a test can hold its claims.
 *
 * ⚠⚠⚠ **A PREVIEW LISTS EVERY MISSING KEY, however many.** The ruling of
 * 2026-10-02 lets a preview lag the catalogue: the
 * suite stays green and the missing keys render in English. That makes this
 * report the ONLY place the gap is visible, and it is what the pass before
 * each release reads to fill them — so it never abbreviates a preview's list
 * to "run export", which is the step somebody skips.
 *
 * ⚠ The three kinds are measured differently (see `isSpellingOverlay`): one
 * percentage for all three is how this instrument lied about en-GB once.
 */
export function coverageReport(tag: LanguageTag, keys: readonly string[]): string[] {
  const def = languageDef(tag);
  const missing = keys.filter((k) => !(k in def.overlay));
  if (tag === DEFAULT_LANGUAGE) {
    return [`  ${tag.padEnd(6)} the CATALOGUE itself — no overlay, nothing to translate`];
  }
  const state = def.offered === false ? "NOT offered" : "offered";
  if (isSpellingOverlay(tag)) {
    return [
      `  ${tag.padEnd(6)} spelling overlay — differs on ${keys.length - missing.length}, ` +
        `complete by construction  (${state})`,
    ];
  }
  const pct = `${(coverage(tag, keys) * 100).toFixed(1).padStart(5)}%`;
  if (isPreview(def)) {
    return [
      `  ${tag.padEnd(6)} ${pct} (PREVIEW: ${missing.length} missing, shown in English)`,
      ...missing.map((k) => `           ${k}`),
    ];
  }
  const out = [`  ${tag.padEnd(6)} ${pct} translated  ${String(missing.length).padStart(4)} missing  (${state})`];
  if (missing.length && missing.length <= 40) out.push(...missing.map((k) => `           ${k}`));
  else if (missing.length) out.push(`           (${missing.length} keys — run \`export ${tag}\` to see them)`);
  return out;
}
