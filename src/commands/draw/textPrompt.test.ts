import { describe, expect, it } from "vitest";
import { CATALOG, type StringKey } from "../../i18n/catalog";

/**
 * **An `editText` prompt must name the key that FINISHES**, as a sweep rather
 * than one command at a time.
 *
 * ⚠ **Found by driving a real job, not by any test.** The in-place editor has
 * bound Ctrl/Cmd+Enter since it was written — it has to, because Enter inserts a
 * line break and that is the entire point of the feature — and both prompts said
 * "Enter makes a new line; Esc cancels; click away to finish." A drafter working
 * from the keyboard read the one sentence they are given and learned that
 * finishing needs the mouse. **The affordance existed and the sentence hid it**,
 * which is this project's "built and unreachable" shape one step later: reachable
 * code behind a prompt that does not mention it.
 *
 * ⚠ **A sweep because there are TWO of them and they were written from each
 * other** — TEXT's and TEXTEDIT's, the second copied from the first, so the
 * omission arrived twice from one decision. That is the same story as ARRAYEDIT
 * and HATCHEDIT in `promptKeywordSweep.test.ts`, and the same answer: gate the
 * property over every command, because a per-command assertion only closes the
 * command it is in.
 */
const SOURCES = import.meta.glob("../**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Every `prompt: "..."` that belongs to an `editText` request, with its file. */
function editTextPrompts(): { file: string; prompt: string }[] {
  const out: { file: string; prompt: string }[] = [];
  for (const [path, raw] of Object.entries(SOURCES)) {
    if (path.endsWith(".test.ts")) continue;
    // ⚠ **Comments stripped first, and the sweep's own first run is why.** A
    // block of explanation sits INSIDE one of these call literals, and a window
    // measured in characters skipped past the prompt it was looking for — the
    // sweep reported one call where there are two and its vacuity guard caught
    // it. A gate whose reach depends on how much prose a call carries is a gate
    // with a timer on it, which is `docsAgree`'s hard-wrap lesson in a new hat.
    const src = raw.replace(/^\s*\/\/.*$/gm, "");
    // From each `editText(` call, take the prompt inside its argument — as a
    // literal, OR through the catalogue when it has been migrated to a key.
    for (const m of src.matchAll(/editText\(\{([\s\S]{0,400}?)\}\)/g)) {
      // ⚠⚠ BACKTICKS as well as quotes. Reading `"` only is what hid the
      // table cell editor's prompt for a month: it was a template literal, so
      // this sweep — written precisely to catch a prompt that does not name
      // Ctrl+Enter — could not see the third one.
      const lit = /prompt:\s*(?:"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/.exec(m[1]);
      if (lit) {
        out.push({ file: path.replace(/^.*\//, ""), prompt: lit[1] ?? lit[2] });
        continue;
      }
      /**
       * ⚠⚠ **The i18n migration BLINDED this sweep, and its own vacuity guard
       * is what said so** — the comment below had predicted exactly this: *"a
       * prompt built from a variable makes it match nothing and pass
       * everything."* A `t("…")` call is that variable.
       *
       * ⚠ **This is a whole CLASS, not one test.** Every source sweep that
       * reads a prompt LITERAL goes quietly blind as prompts move to keys —
       * `promptKeywordSweep`'s bracket gate has the same shape. The repair is
       * the same everywhere: follow the key into the catalogue.
       */
      const key = /prompt:\s*t\(\s*"([\w.]+)"/.exec(m[1]);
      if (key && key[1] in CATALOG) {
        out.push({ file: path.replace(/^.*\//, ""), prompt: CATALOG[key[1] as StringKey] });
      }
    }
  }
  return out;
}

describe("a text editor's prompt names the key that finishes it", () => {
  it("finds the prompts at all", () => {
    // The vacuity guard, and it is not decoration: this sweep reads SOURCE, so a
    // rename of `editText` or a prompt built from a variable makes it match
    // nothing and pass everything. `promptKeywordSweep` learned that first.
    const found = editTextPrompts();
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(new Set(found.map((f) => f.file)).size).toBeGreaterThan(0);
  });

  it("every one of them names Ctrl+Enter", () => {
    // Reported per FILE, because "a prompt is missing it" would not say which —
    // the same reason `docsAgree` reports per file.
    const found = editTextPrompts();
    expect(
      found.filter((f) => !/Ctrl\+Enter/i.test(f.prompt)).map((f) => `${f.file}: ${f.prompt}`),
    ).toEqual([]);
  });

  it("and still says what Enter and Esc do, because those differ from every dialog", () => {
    // Enter NOT meaning "done" is the surprising part, so it stays named. A
    // prompt that only advertised the new key would trade one confusion for
    // another.
    for (const { prompt } of editTextPrompts()) {
      expect(prompt).toMatch(/Enter makes a new line/);
      expect(prompt).toMatch(/Esc cancels/i);
    }
  });
});
