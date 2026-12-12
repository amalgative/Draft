import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see renderedFieldsHaveKeys.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⛔⛔ **A PROMPT BUILT FROM FRAGMENTS IS INVISIBLE TO EVERY OTHER i18n GUARD.**
 *
 * `getBaseRadius` asked *"Specify base radius"* by writing
 * ``prompt: `Specify ${[qualifier, "radius"].filter(Boolean).join(" ")}` `` — so
 * **CYLINDER, CONE and SPHERE prompted in English in every language**, and had
 * done since they were written. Found on 2026-09-08 by drawing a sphere in a
 * French build and reading the command line: *"Indiquez le centre"* followed by
 * *"Specify radius"*.
 *
 * ⚠⚠ **Neither existing instrument could see it, and the reason is recorded.**
 * The drafter-facing census reads string LITERALS, and this sentence exists
 * only at run time; the echo inventory reads the CALL's first token, and this
 * is not an echo at all. `importFormats.ts` was caught in the same shape once
 * before — *"a template literal, `Imported ${n} entity/entities`, absent from
 * `i18n-tail.txt` entirely"*. **A file can be in the agreeing set and still be
 * broken.**
 *
 * So this guard reads the one thing that identifies the defect: a `prompt:`
 * field whose value is not a call. It is at ZERO and must stay there.
 *
 * ⚠ **Composing is also a GRAMMAR assumption, not only an i18n omission.**
 * French puts *"de base"* after the noun, so `Specify ${qualifier} radius`
 * cannot be translated by substituting the qualifier at all. That is why the
 * fix keys each variant rather than keeping the composition and translating its
 * parts.
 */

/** ⚠ Comments stripped first: a scanner that reads them accuses finished files. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

const files = walk(new URL("../commands/", import.meta.url));

describe("⚠⚠ every drafter-facing prompt resolves through the catalogue", () => {
  it("the sweep found real files — the control", () => {
    // Without this a wrong path makes every case below vacuous, which is how a
    // guard reads green while watching nothing.
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.path === "draw3d/prompts.ts")).toBe(true);
  });

  /**
   * ⚠ The catch is deliberately shaped for the DEFECT, not for the syntax: a
   * `prompt:` whose value opens with a quote or a backtick is a sentence that
   * cannot be translated. `t(...)`, `tPlural(...)`, an identifier holding an
   * already-resolved string, and a ternary over two `t()` calls all pass.
   */
  it("⛔ no `prompt:` is a bare string or a template literal", () => {
    const bad: string[] = [];
    for (const f of files) {
      const lines = code(f.text).split("\n");
      lines.forEach((line, i) => {
        if (/\bprompt:\s*(`|"|')/.test(line)) bad.push(`${f.path}:${i + 1} ${line.trim()}`);
      });
    }
    expect(
      bad,
      "these prompt in English in every language, and no other i18n guard can see them:\n  " +
        bad.join("\n  "),
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **The detector's teeth, asserted rather than assumed.** A guard whose
   * pattern silently stopped matching would read green for the same reason the
   * census did. This proves the regex still fires on the exact text that was in
   * the tree before the fix.
   */
  it("⚠ the detector still catches the shape it was built for", () => {
    const shapes = [
      'prompt: `Specify ${what}`,',
      'prompt: "Write a <Selection>, or",',
      "prompt: `${severWarning(solid)} Continue? <No>`,",
    ];
    for (const shape of shapes) {
      expect(/\bprompt:\s*(`|"|')/.test(shape), `missed: ${shape}`).toBe(true);
    }
    // And does not fire on the keyed forms that replaced them.
    for (const ok of [
      'prompt: t("circle.prompt.radius"),',
      'prompt: t(qualifier ? "solid.prompt.baseRadius" : "circle.prompt.radius"),',
      'prompt: tPlural("x.prompt.y", n, { n }),',
    ]) {
      expect(/\bprompt:\s*(`|"|')/.test(ok), `false positive: ${ok}`).toBe(false);
    }
  });
});
