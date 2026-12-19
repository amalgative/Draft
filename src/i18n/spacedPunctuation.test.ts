import { describe, expect, it } from "vitest";
import { CATALOG, type StringKey } from "./catalog";
import { LANGUAGES, languageDef, type LanguageTag } from "./locales";

/**
 * ⚠⚠ **PUNCTUATION BELONGS TO THE LANGUAGE — rule 2 in `t.ts`, held here.**
 *
 * French puts a space before `:` `;` `?` and `!`. This project has met three of
 * those four one at a time, each as a defect:
 *
 * | | |
 * |---|---|
 * | `:` | `session.ts` hardcoded `": "` as the prompt terminator — **all ~516 prompts would have been wrong at once**, and it would have read as a translation-quality complaint rather than a bug |
 * | `;` | arrived with the text editor's instruction sentences, *"Entrée insère une ligne ; Ctrl+Entrée termine"* |
 * | `?` | arrived with MIRROR's *"Effacer les objets source ?"* |
 *
 * Each was caught by a person noticing, which is three times too many. This
 * catches the fourth.
 *
 * ⚠ **It passed on the day it was written** — every French entry already obeyed
 * the rule. That is the point: it is a line held, not a list of work. A guard
 * whose first run is green is only worth having if it would have gone red
 * yesterday, and this one would have, on `session.ts`'s `": "`.
 *
 * ## ⚠ What it cannot see
 *
 * - **Only the CATALOGUE.** A space assembled in code — the very defect
 *   `session.ts` had — is invisible here. `prompt.line` exists so that assembly
 *   happens in one place; this checks the strings that reach it.
 * - **Only languages listed below.** The rule lives on the LANGUAGE, so a third
 *   one that spaces its punctuation needs a line here. ⚠ If a second such
 *   language ever lands, this table should move onto `LanguageDef` beside
 *   `plural` — the same argument that put the plural rule there.
 */

/** Languages that put a space before certain marks, and which marks. */
const SPACES_BEFORE: Partial<Record<LanguageTag, RegExp>> = {
  // ⚠ French. `»` and `«` take one too, and the catalogue already writes them
  // that way in `divide.validate.noBlock`.
  "fr-FR": /[:;?!]/,
};

describe("⚠⚠ a language that spaces its punctuation does so everywhere", () => {
  const tags = Object.keys(SPACES_BEFORE) as LanguageTag[];

  it("covers something, so this cannot pass vacuously", () => {
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(LANGUAGES.some((l) => l.tag === tag)).toBe(true);
      expect(Object.keys(languageDef(tag).overlay).length).toBeGreaterThan(100);
    }
  });

  it.each(tags)("%s never writes a spaced mark tight against a word", (tag) => {
    // ⚠ Built FROM the table, not hardcoded beside it. The first version wrote
    // `/(.)([:;?!])/` inline and left `marks` unused — a per-language table that
    // the check ignores is decoration, and it would have gone on "passing" for a
    // language whose marks are different.
    const marks = SPACES_BEFORE[tag]!;
    const pattern = new RegExp(`(.)(${marks.source})`, "g");
    const overlay = languageDef(tag).overlay as Record<string, string>;
    const offenders: string[] = [];
    for (const [key, value] of Object.entries(overlay)) {
      // ⚠⚠ **A `<…>` DEFAULT is not prose and never takes French spacing.**
      // Throughout this catalogue the angle brackets hold a literal the drafter
      // TYPES — `<Yes>`, `<Done>`, `<Rectangular>` — and `commands/version`
      // added two holding a URL and an address: `<ws://localhost:8080>` and
      // `<doc:project/drawing>`. Their colons are scheme and port separators,
      // and *"Serveur <ws ://localhost :8080>"* would be an unusable prompt.
      // ⚠ Blanked rather than removed, so the surrounding text keeps its shape
      // and a mark sitting immediately after a default is still judged.
      // ⚠⚠ **A BACKTICKED SPAN IS CODE, NOT PROSE, and French spacing does not
      // reach inside it.** `keys.refuse.whenSyntax` names the `when` grammar's
      // operators — *"reliés par `&&`, éventuellement niés avec `!`"* — and the
      // `!` there is the NEGATION OPERATOR a drafter types, not an exclamation
      // mark. *"niés avec ` !`"* would be teaching a syntax the parser rejects,
      // which is the same defect `translation-keeps-canonical-keywords` records
      // about *"Répondez Oui ou Non"*.
      //
      // ⚠ Only the INTERIOR is blanked; the backticks stay. Blanking the whole
      // span would leave a space before any mark that FOLLOWS it, and
      // `m[1] === " "` skips those — so a genuine violation like `` `foo`: ``
      // would go quiet. With the backticks kept, that case still presents a
      // backtick before the colon and is still judged.
      const scanned = value
        .replace(/<[^>]*>/g, (d) => " ".repeat(d.length))
        .replace(/`[^`]*`/g, (d) => "`" + " ".repeat(Math.max(0, d.length - 2)) + "`")
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, (d) => " ".repeat(d.length));
      for (const m of scanned.matchAll(pattern)) {
        // ⚠ A DIGIT before the mark is a time or a ratio — `11:30`, `1:1` — and
        // takes no space in French either. Anything else is a sentence.
        if (m[1] === " " || /[0-9]/.test(m[1])) continue;
        // ⚠⚠ **A RATIO WHOSE LEFT HALF IS SUBSTITUTED.** The rule above wants a
        // DIGIT before the mark, and `{factor}:1` has a `}` — so
        // `plotModel.scaleEnlarged` was refused while the literal `1:1` two keys
        // away passed. A closing brace followed by `:` and then a DIGIT is the
        // same ratio with its first number filled in, and French does not space
        // it either. ⚠ `{section}: {value}` still fails: a space follows, not a
        // digit.
        if (m[1] === "}" && m[2] === ":" && /^[0-9]/.test(value.slice(m.index! + m[0].length)))
          continue;
        // ⚠⚠ A SCHEME SEPARATOR is not punctuation — `https://…`. Same reason
        // the `<…>` defaults above are blanked: *"https ://"* is not a French
        // sentence, it is a broken URL. ⚠ Bare URLs are not always inside angle
        // brackets — `updates.echo.downloadsAt` is a plain sentence ending in
        // one, which is how this gap was found.
        if (m[2] === ":" && value.slice(m.index! + m[0].length, m.index! + m[0].length + 2) === "//")
          continue;
        offenders.push(`${key}: …${m[1]}${m[2]}… in ${JSON.stringify(value.slice(0, 60))}`);
      }
    }
    expect(offenders, `${tag} spaces these marks — put the space in the string`).toEqual([]);
  });

  /**
   * ⚠ The other direction, and it is the one that says the check is real: the
   * CANONICAL must NOT carry the French spacing, or the English would render
   * *"Command :"*. The two languages disagree here by design.
   */
  it("⚠ and the canonical does NOT — English closes its punctuation tight", () => {
    const loose = (Object.keys(CATALOG) as StringKey[]).filter((k) => / [:;?!]/.test(CATALOG[k]));
    expect(loose, "these read as French spacing in the canonical English").toEqual([]);
  });

  /**
   * ⚠ The same direction for every OTHER language, not just the canonical.
   * Five drafts (de, es, it, nl, pt-BR) were written beside French, and a
   * French habit carried into one of them reads exactly like a translation
   * slip — `"Layer : {name}"` in German. Derived from `SPACES_BEFORE`, so a
   * language that joins that table leaves this one by the same edit.
   * ⚠ `<…>` defaults and backticked code are blanked, as above: they are not
   * prose and are judged by neither rule.
   */
  it.each(LANGUAGES.map((l) => l.tag).filter((tag) => !(tag in SPACES_BEFORE)))(
    "⚠ %s does not space them, so it closes them tight",
    (tag) => {
      const overlay = languageDef(tag).overlay as Record<string, string>;
      const loose = Object.entries(overlay)
        .filter(([, v]) => / [:;?!](\s|$)/.test(v.replace(/<[^>]*>/g, "<>").replace(/`[^`]*`/g, "``")))
        .map(([k]) => k);
      expect(loose, `${tag} spaces these marks as French does`).toEqual([]);
    },
  );
});

/**
 * ⚠⚠ **A PROMPT DOES NOT PUNCTUATE ITS OWN END — `session.ts` does.**
 *
 * Six prompts ended with a full stop, so the session's terminator landed
 * straight after it: **`Esc cancels.: `** in English, `annule. : ` in French.
 * Present since those prompts were written, in BOTH languages, and found by
 * driving the table cell editor in French and then checking English to see
 * whether it was mine.
 *
 * ⚠ It is the same seam as the French colon, from the other side: the assembly
 * owns the terminator, so a prompt that supplies one too gets both.
 *
 * ⚠ `?` is EXCLUDED. *"Erase source objects?"* is a question whose mark is part
 * of the sentence, and CAD prompts conventionally keep it — `session.ts` adds
 * its terminator after, which reads correctly.
 */
describe("⚠ a prompt leaves its terminator to the session", () => {
  const promptKeys = (Object.keys(CATALOG) as StringKey[]).filter((k) => k.includes("prompt."));

  it("covers something, so this cannot pass vacuously", () => {
    expect(promptKeys.length).toBeGreaterThan(40);
  });

  it("no prompt ends in a full stop", () => {
    const offenders = promptKeys.filter((k) => /\.$/.test(CATALOG[k]));
    expect(offenders, "the session appends the terminator — this renders `.:`").toEqual([]);
  });
});
