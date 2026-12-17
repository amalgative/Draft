import { CATALOG, type StringKey } from "./catalog";
import { DEFAULT_LANGUAGE, languageMeta, loadedOverlay, type LanguageTag } from "./localeMeta";

/**
 * Look up a user-facing string in the active language.
 *
 * ⚠⚠ **Read at CALL time, never captured.** A module-level
 * `const LABEL = t("…")` would freeze the string at import and the toggle would
 * appear to do nothing until a reload — which is how a settings control comes to
 * be reported as broken when the lookup is fine. Everything here is a function
 * for that reason.
 *
 * ⚠ **Falls back to canonical rather than to the key.** A missing overlay entry
 * means "this language does not differ here", which is the common case and not
 * an error; rendering `snap.center.label` to a drafter would turn a spelling gap
 * into a visible fault.
 */

/**
 * How the active language is obtained.
 *
 * ⚠ Injected rather than imported from the settings store, because this module
 * is reached from `engine/` — which `portable.test.ts` forbids from importing
 * `commands/` or app state. The app wires it once at startup; anything not wired
 * gets the canonical language, which is exactly right for a unit test.
 */
let read: () => LanguageTag = () => DEFAULT_LANGUAGE;

export function setLanguageSource(fn: () => LanguageTag): void {
  read = fn;
}

/** ⚠ For tests, so one case cannot leak its language into the next. */
/**
 * Run `fn` with the active language PINNED to `tag`, then restore the source.
 *
 * ⚠ For a surface that must speak a different language from the app — the
 * licence texts, which never speak a preview (`reviewedLanguage`). Synchronous
 * only: a pin that survived an `await` would leak into whatever ran next.
 * ⚠ Restored in `finally`, so a throw inside cannot leave the app pinned.
 */
export function inLanguage<T>(tag: LanguageTag, fn: () => T): T {
  const outer = read;
  read = () => tag;
  try {
    return fn();
  } finally {
    read = outer;
  }
}

export function resetLanguageSource(): void {
  read = () => DEFAULT_LANGUAGE;
}

export function currentLanguage(): LanguageTag {
  return read();
}

/**
 * Values substituted into a string, by `{name}`.
 *
 * ⚠⚠ **Placeholders, not template literals, and that is the whole point.** A
 * translated sentence puts its parts in a different ORDER — French says *"Ouverture
 * d'accrochage : 12 pixels"* where English says *"Pick aperture: 12 pixels"*, and
 * a language that fronted the number would need it first. A template literal
 * bakes English word order into the code; a placeholder lets each language decide.
 */
export type Params = Readonly<Record<string, string | number>>;

/*
 * ⚠⚠ FOUR RULES ABOUT PLACEHOLDERS AND PUNCTUATION, every one of them learned
 * by getting it wrong first. They are here rather than in a handoff because
 * this is the file somebody opens when they migrate a string.
 *
 * ── 1. A PLACEHOLDER MUST NEVER BE THE GRAMMATICAL SUBJECT ─────────────────
 *
 * `Enter ${label}s to admit, separated by commas` reads fine in English and
 * cannot be translated at all: French agrees the article AND the participle
 * with whatever the hole holds — *"les calques … séparés"* against *"les
 * couleurs … séparées"*. One sentence cannot cover both, and a sentence per
 * noun per language is the cost that compounds.
 *
 * ✅ Make the placeholder the object of a PREPOSITION and give the sentence its
 * own head noun: *"Enter values to admit for {label}"*. Agreement is then fixed
 * by the sentence, in every gendered language rather than in the one that
 * happened to be checked. Ruled 2026-08-21: reword the ENGLISH.
 *
 * ⚠ The same fault, solved the other way, is `qselect.prompt.colorValue` and
 * `.linetypeValue`: TWO sentences where English had one with a hole. That is
 * right when the two readings genuinely differ, and wrong as a way of avoiding
 * a reword — it is the option that scales with the number of nouns.
 *
 * ── 2. PUNCTUATION BELONGS TO THE LANGUAGE ────────────────────────────────
 *
 * French puts a space before `:` `;` `?` and `!`. Three of those four have
 * already been met one at a time — the colon nearly broke every prompt in the
 * product, the semicolon arrived with the text editor's instructions, the
 * question mark with MIRROR's *"Erase source objects ?"*.
 *
 * So a mark that ends or joins a sentence goes INSIDE the catalogue string,
 * never in the code that assembles it. `spacedPunctuation.test.ts` holds it.
 *
 * ── 3. AN OPTIONAL PART NEEDS TWO KEYS, NOT ONE WITH PUNCTUATION IN A VALUE ─
 *
 * `` `…commas${current.length ? ` <${current.join(",")}>` : ""}` `` bakes the
 * angle brackets AND the space before them into a substituted VALUE, which is
 * rule 2 broken from the other side: a language that punctuates differently
 * cannot reach them. Write both forms as keys — `filter.prompt.values` and
 * `filter.prompt.valuesWithDefault` — and choose between them in the code.
 *
 * ── 4. A TRANSLATION HAS A LENGTH, AND THE SURFACE DECIDES WHAT FITS ───────
 *
 * Three French ribbon labels were CLIPPED — *"Mise à l'échell…"* tells a
 * drafter nothing. It was invisible until the same tab was opened in English,
 * which wraps every label onto two lines and truncates none.
 *
 * ⚠ *"French < 1.6× English, no row overflows"* was measured on the SETTINGS
 * PANEL, which wraps differently and has far more room. **A string that fits
 * there can still clip on a ribbon button.** A label is an affordance, not a
 * sentence: make the translation as terse as the English, and check it on the
 * surface that actually renders it.
 */

/**
 * A browser's file token — `mem:<id>/<name>` (an upload) or `fsa:<id>/<name>`
 * (a handle) — shown as the NAME it stands for.
 *
 * ⚠⚠ **Here, where every value becomes text, rather than at the 61 call sites
 * that pass a path** (WEB_SCOPE W3; counted 2026-09-23). In a browser the path
 * of a chosen file IS a token, so every echo naming one printed
 * `Saved to mem:mfx3k1/Plan.amdr` — an identity the drafter cannot use, beside
 * the name they would recognise. A fix at each site is a fix the 62nd forgets;
 * a token is never something a drafter should read, so no sentence wants it.
 *
 * ⚠ The WHOLE value must be a token — `^…$`, one id segment with no `/`, then
 * the name — so a desktop path or a drafter's own text is never touched. The
 * token itself stays the identity everywhere else; this is display only.
 */
const BROWSER_TOKEN = /^(?:mem|fsa|fsadir):[^/\\]+\/(.+)$/;
function shown(v: string | number): string {
  const s = String(v);
  return BROWSER_TOKEN.exec(s)?.[1] ?? s;
}

/** ⚠ Left in place, visibly, when a param is missing — see `fill`. */
function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = params[name];
    // ⚠ A missing value renders `{name}` rather than "undefined" or "". Both of
    // those read as a rendering bug in a language nobody on the team speaks;
    // the brace form says exactly which key is unfilled.
    return v === undefined ? whole : shown(v);
  });
}

export function t(key: StringKey, params?: Params): string {
  // ⚠⚠ The `?? key` is a LAST RESORT and is not reachable through the type —
  // `StringKey` guarantees a canonical entry. It exists because `tPlural`
  // BUILDS its key with `as StringKey`, which the type cannot check, and the
  // cost of getting that wrong used to be `TypeError: Cannot read properties of
  // undefined` in front of a drafter. Rendering the key is a visible fault; a
  // crash in the command line is a broken program.
  return fill(loadedOverlay(read())[key] ?? CATALOG[key] ?? key, params);
}

/**
 * A count and its noun, in the language's own plural rule.
 *
 * ⚠⚠ **English and French disagree at ZERO, and that is not a detail.** English
 * says *"0 pixels"* — plural. French says *"0 pixel"* — singular. A seam that
 * hardcoded `n === 1` would be right in English and wrong in French for every
 * zero it ever rendered, which is exactly the class of bug that survives to
 * release because the team reads the English.
 *
 * ## ⚠⚠ Two categories only, and the old note here was WRONG about the cost
 *
 * It said adding CLDR categories for Polish, Arabic or Russian was *"a change
 * to `locales.ts` and nothing else"*. **Measured 2026-08-26, by adding a
 * Polish-like language with one/few/many: it is not.** The catalogue holds only
 * `.one` and `.other` keys, so `${base}.few` resolves to nothing —
 * and before the fallback below that was **`TypeError: Cannot read properties
 * of undefined`, thrown at the moment a drafter reads a count.**
 *
 * ⚠⚠ **`tsc` was clean and all 5,786 tests passed while that was true**, because
 * nothing exercises a category no current language returns. `pluralCoverage.
 * test.ts` is what closes that, and it is the thing to read before adding a
 * language: it lists exactly which keys a new plural rule would need.
 *
 * ⚠ So the real cost of a Slavic language is: widen the category union in
 * `locales.ts`, add the rule, and add a `.few`/`.many` variant for **every**
 * `tPlural` base the guard names. The rule living on the LANGUAGE is still what
 * keeps callers untouched — that part of the old note was right.
 */
export function tPlural(base: string, count: number, params?: Params): string {
  const tag = read();
  const def = languageMeta(tag);
  const category = def.plural ? def.plural(count) : count === 1 ? "one" : "other";
  const overlay = loadedOverlay(tag) as Partial<Record<string, string>>;
  const catSlot = `${base}.${category}`;
  if (overlay[catSlot] !== undefined) {
    return fill(overlay[catSlot]!, { ...params, count });
  }
  // ⚠ A category the catalogue has no slot for degrades to `other`, then `one`.
  // Wrong grammar is a translation bug somebody can read and report; a throw is
  // a dead command line. `pluralCoverage.test.ts` stops it silently persisting.
  const key = ([catSlot, `${base}.other`, `${base}.one`] as StringKey[]).find(
    (k) => CATALOG[k] !== undefined,
  ) as StringKey;
  return t(key ?? (`${base}.other` as StringKey), { ...params, count });
}

/**
 * The same lookup for a language named explicitly, for the one case that needs
 * it: showing a language's own name while a drafter is choosing between them.
 */
export function tIn(tag: LanguageTag, key: StringKey, params?: Params): string {
  return fill(loadedOverlay(tag)[key] ?? CATALOG[key], params);
}

/* ── Dates and numbers ──────────────────────────────────────────────────── */

/**
 * A date or time in the app's language.
 *
 * ⚠ Pass `currentLanguage()` rather than `undefined`. `undefined` means the
 * SYSTEM locale, which is a different thing from the language the drafter chose
 * here — an app set to French on an American machine would render French text
 * around American dates, and nothing would look broken enough to report.
 */
export function formatDateTime(ms: number, opts: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleString(currentLanguage(), opts);
}

export function formatDateOnly(ms: number, opts: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleDateString(currentLanguage(), opts);
}

/**
 * ⚠⚠ **THERE IS NO `formatNumber` HERE, AND THAT IS THE POINT.**
 *
 * A CAD command line uses the COMMA AS THE COORDINATE SEPARATOR — `coords.ts`
 * does `body.split(",")`, so `2,3` is the point x=2, y=3. Locale number
 * formatting writes one-and-a-half as `1,5` in French, German, Spanish and most
 * of Europe.
 *
 * > **So a localised length would be a point.** The app would echo `1,5` for a
 * > length and then read its own output back as a coordinate pair. Every
 * > `<default>` a prompt offers is meant to be retypeable verbatim (§8.1); that
 * > promise breaks the moment a decimal comma appears.
 *
 * ⚠ `formatLength` in `engine/units/units.ts` uses `toFixed`, which is always
 * `.` regardless of locale. **That is correct and must stay** — it is not an
 * oversight waiting to be modernised into `toLocaleString`.
 *
 * ⚠ Drawing numbers are in the same category as command names and prompt
 * keywords: **typed vocabulary, canonical in every language.** Counts inside a
 * sentence are prose and go through `tPlural`; a LENGTH is not prose.
 */
