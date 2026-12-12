import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";

/**
 * ⚠⚠ **No gate resolves a path by naming THIS repo's own folder.**
 *
 * A gate that walks up to `~/Dev` and back down by the literal
 * `"Amalgative Draft"` breaks the moment this checkout is renamed — and
 * `siblingRepoNames.test.ts` **cannot catch it**: a sibling guard skips its own
 * repo by construction, so *"the sibling gates are green"* is evidence about
 * siblings and silent about self-reference.
 *
 * That was demonstrated rather than argued on 2026-08-26: pointing the
 * self-path at a folder that does not exist turned `printDrift` red and left
 * `siblingRepoNames` **GREEN**. Four call sites were fixed to anchor on
 * `import.meta.url` instead, which moves with the repo.
 *
 * ⚠⚠ **This file exists because that fix left nothing preventing a fifth.** The
 * Redline session's point, and it is the right one: the invariant was written
 * down as a COMMENT, and a latent invariant that one refactor removes with no
 * test going red is exactly what comments do not protect. The defect is not on
 * the filesystem — it is a syntactically visible property of our own sources,
 * so it is lintable.
 *
 * ## ⚠ What it does NOT catch, said plainly
 *
 * **The LITERAL only.** A folder name assembled from a variable, read from
 * config, or built by template is invisible to it — the same string-versus-shape
 * trap this repo keeps rediscovering. It raises the floor; it does not close the
 * class. Said here because *"we have a guard for that now"* is how a partial
 * guard becomes an assumed-total one.
 */

/** ⚠ Read, never written down — the whole point of the rule being tested. */
const OWN = decodeURIComponent(
  new URL("../", import.meta.url).pathname.replace(/\/$/, "").split("/").pop() ?? "",
);

/**
 * ⚠⚠ **A PATH USE, not every mention — and the difference is the whole guard.**
 *
 * `"Amalgative Draft"` is ALSO the product name: `PRODUCT_NAME`, `version.ts`,
 * the EULA's `product` field, the assertion that the right EULA was vendored,
 * and a catalogue string. Those are correct and must never change on a folder
 * rename. **One spelling, two meanings** — the same trap as
 * `toLowerCase()`-bridging display to identity.
 *
 * The first version of this file matched the bare literal and reported SEVEN
 * offenders, six of them product names. **A guard with false positives is worse
 * than a narrow one**, and this suite already reverted a prompt rule for exactly
 * that. So the name only counts when it is being used to BUILD A PATH: followed
 * by a slash, or sitting as an argument beside one.
 *
 * ⚠ It therefore catches the LITERAL in a path position and nothing else. A
 * folder name assembled from a variable, read from config, or built by template
 * is invisible to it — the string-versus-shape trap this repo keeps
 * rediscovering. **It raises the floor; it does not close the class.** Said
 * plainly because "we have a guard for that now" is how a partial guard becomes
 * an assumed-total one. The point, and the wording, are the Redline session's.
 */
const esc = OWN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * ⚠⚠ **The FIRST version required a quote immediately before the name — and so
 * missed the exact form this guard was built for.** `${workspace}Amalgative
 * Draft/…` has a BRACE there, not a quote, and the teeth check caught it: the
 * mutation landed and the guard said nothing. A path use is the name followed by
 * a SEPARATOR, wherever it sits in the expression.
 *
 * ⚠ **But not the name as the TAIL of a longer one.** The public repository is cloned
 * as `Draft` (2026-10-18), and there a bare `Draft/` matched the end of a regex
 * literal, `/earlier version of Draft/` — prose, not a path. So the name must not
 * follow a letter, digit, space, dot, underscore or hyphen: a brace, a slash, a quote
 * or the start of the line still precede it in every PATH form this guard was written
 * for, including the `${workspace}…` one above.
 */
const PATH_USE = new RegExp(`(?<![A-Za-z0-9 ._-])${esc}/|["'\`]${esc}["'\`]\\s*,\\s*["'\`]`);

/**
 * ⚠ A URL names a REMOTE path, not this folder: the public repository's issue page is
 * `https://github.com/amalgative/Draft/issues/new`, and in a clone named `Draft` that
 * matched. URLs are blanked before the match; a folder path never starts with a scheme.
 */
const withoutUrls = (line: string): string => line.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`]*/gi, " ");

const stripComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? e.name === "node_modules"
          ? []
          : walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx?$/.test(e.name)
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ nothing resolves a path by naming this repo's own folder", () => {
  it("⚠ the folder name was derived, not hardcoded — or this tests nothing", () => {
    expect(OWN, "could not derive this repo's own directory name").not.toBe("");
    expect(OWN.length, "implausibly short directory name").toBeGreaterThan(3);
  });

  it("⚠ the pattern catches every path form, and not the name as the tail of prose", () => {
    for (const form of ["${workspace}" + OWN + "/src", `"../${OWN}/src"`, `\`/x/${OWN}/y\``, `"${OWN}", "src"`]) {
      expect(PATH_USE.test(form), form).toBe(true);
    }
    expect(PATH_USE.test(`/an earlier version of ${OWN}/`), "prose ending in the name").toBe(false);
    expect(PATH_USE.test(withoutUrls(`"https://example.invalid/owner/${OWN}/issues"`)), "a URL").toBe(false);
    expect(PATH_USE.test(withoutUrls(`"file:///x/" + "../${OWN}/src"`)), "a path beside a URL").toBe(true);
    expect(PATH_USE.test(`"Amalgative-${OWN}/x"`), "a longer name ending in it").toBe(false);
  });

  it("⚠ and the scan reaches real files", () => {
    const files = walk(new URL("./", import.meta.url));
    expect(files.length, "the walk found nothing — it has gone blind").toBeGreaterThan(200);
    expect(files.some((f) => f.path.endsWith("ipc/printDrift.test.ts"))).toBe(true);
  });

  it("⚠⚠ no source or test file contains it as a code literal", () => {
    const offenders: string[] = [];
    for (const f of walk(new URL("./", import.meta.url))) {
      // ⚠ Comments are stripped first: PROSE may name the folder — several notes
      // explain this very rule by quoting `~/Dev/Amalgative Draft`. It is a path
      // EXPRESSION that breaks on a rename, never a sentence.
      const code = stripComments(f.text);
      const lines = code.split("\n");
      for (const [i, l] of lines.entries()) {
        if (PATH_USE.test(withoutUrls(l))) offenders.push(`${f.path}:${i + 1}`);
      }
    }
    expect(
      offenders,
      `these name this repo's own folder ("${OWN}") in CODE. Resolve from ` +
        "`import.meta.url` instead — it moves with the repo, and no sibling guard can " +
        "catch this because a sibling guard skips its own repo by construction.",
    ).toEqual([]);
  });
});
