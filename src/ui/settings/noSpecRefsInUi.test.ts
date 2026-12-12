import { describe, expect, it } from "vitest";
import { ALL_SETTING_ACTIONS, ALL_SETTING_ROWS, SETTINGS_TREE } from "./settingsSchema";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { registry } from "../../commands/registry";
import { panelLabel, panelPurpose } from "../shellText";

/**
 * No string a drafter reads cites a section of `spec.md`.
 *
 * ⚠⚠ **Ruled 2026-08-19, after meeting it in the app** — the panel
 * tooltips read *"Layers — §7.1's table"*, and a drafter cannot open §7.1. The
 * docs site uses no section numbers at all, so the reference points at nothing
 * they can follow. It is the same failure `internalDocsStayInternal.test.ts`
 * already guards for FILE names, one level finer: that test caught *"[OPEN] in
 * spec.md §13.2"*, and a bare `§13.2` slipped under it because no file is named.
 *
 * ⚠ **Comments and documentation keep theirs, and should.** The section number
 * is how this codebase argues with itself, and stripping it from the reasoning
 * would cost the thing that makes the reasoning checkable. What changed is only
 * what is rendered.
 *
 * ⚠ Asserted against the LIVE OBJECTS rather than by sweeping source text. A
 * source sweep cannot tell a hint from the comment above it — and the comments
 * here are dense with section numbers, so it would have to strip them first and
 * would then be one regex away from asserting nothing.
 */

/** `§` followed by a section number. The character alone is not the problem. */
const SPEC_REF = /§\s*\d/;

describe("Settings", () => {
  it("no row's label or hint cites a section", () => {
    const offenders = ALL_SETTING_ROWS.filter(
      (r) => SPEC_REF.test(r.label) || SPEC_REF.test(r.hint),
    ).map((r) => `${r.key}: ${r.hint}`);
    expect(offenders, "a drafter cannot open a section of spec.md").toEqual([]);
  });

  it("no action's label or hint cites a section", () => {
    const offenders = ALL_SETTING_ACTIONS.filter(
      (a) => SPEC_REF.test(a.label) || SPEC_REF.test(a.hint),
    ).map((a) => `${a.label}: ${a.hint}`);
    expect(offenders).toEqual([]);
  });

  /**
   * ⚠⚠ **The guard walked ROWS and ACTIONS, and a settings group renders more
   * than those.** `Customise ▸ Input` carried
   * *"§11.1's two tables…"* in its `note`, which renders as `<p class="hint">`
   * above the rows — visible, and invisible to this file for two days.
   *
   * ⚠ Exactly the blind spot the i18n migration ratchet had, in a different
   * guard, found the same way: by asking what the surface RENDERS rather than
   * what the guard reads. **A guard scoped to the fields that happened to be
   * wrong is scoped to the wrong thing.**
   */
  it("⚠⚠ no NOTE, sub tab or group tab cites a section either", () => {
    const offenders: string[] = [];
    for (const g of SETTINGS_TREE) {
      if (SPEC_REF.test(g.group)) offenders.push(`group "${g.group}"`);
      for (const sub of g.subs) {
        if (SPEC_REF.test(sub.sub)) offenders.push(`sub "${sub.sub}"`);
        if (sub.note && SPEC_REF.test(sub.note)) offenders.push(`note under "${sub.sub}": ${sub.note}`);
      }
    }
    expect(offenders, "a drafter cannot open a section of spec.md").toEqual([]);
  });

  it("⚠ every hint still SAYS something — the fix was not deletion", () => {
    // `showViewCube`'s hint was the string "§16.5." and nothing else, so
    // stripping the reference mechanically would have left "." — a tooltip that
    // is worse than the one being replaced. The floor is deliberately low; it
    // catches an empty or punctuation-only hint, not prose style.
    const thin = ALL_SETTING_ROWS.filter((r) => r.hint.replace(/[^A-Za-z]/g, "").length < 12).map(
      (r) => `${r.key}: "${r.hint}"`,
    );
    expect(thin, "these hints were emptied rather than rewritten").toEqual([]);
  });
});

describe("The §11.4 panels", () => {
  it("no panel's label or purpose cites a section", () => {
    // This is the one that was REPORTED: the rail's tooltip is
    // `${label} — ${purpose}`.
    //
    // ⚠ ACTIVITY_PANELS rather than VISIBLE_PANELS — the full inventory,
    // including the ones hidden on this channel. A panel excluded from the beta
    // build still has its strings read the day it is switched on, and a guard
    // that only watches what is currently visible is one that passes until the
    // moment it matters.
    // ⚠ Reads the CATALOGUE, because that is where a panel's words live now.
    // Checking the table would check nothing — it holds no English at all.
    const offenders = ACTIVITY_PANELS.filter(
      (p) => SPEC_REF.test(panelLabel(p)) || SPEC_REF.test(panelPurpose(p)),
    ).map((p) => `${p.id}: ${panelPurpose(p)}`);
    expect(offenders).toEqual([]);
  });
});

describe("Commands", () => {
  it("no command TITLE cites a section", () => {
    // Titles are rendered in the menu bar, the ribbon and the command line's
    // suggestion list — three of the most-read surfaces in the app.
    const offenders = registry
      .all()
      .filter((c) => SPEC_REF.test(c.title))
      .map((c) => `${c.id}: ${c.title}`);
    expect(offenders).toEqual([]);
  });
});

/**
 * ⚠⚠ **THE REFUSALS, and this half was MISSING while the file claimed the rule
 * was enforced.**
 *
 * The assertions above check settings rows, panel purposes and command titles —
 * the surfaces where the problem was first NOTICED, because it was met in the
 * activity rail. **Thirty-six echoed messages across thirteen files still cited
 * sections**, including `planeGuard.ts`, which feeds ATTDEF, BLOCK, HATCH and
 * several more with *"this command works in the construction plane (§16.1)"*.
 *
 * ⚠ *A guard scoped to where the bug was found is scoped to the wrong thing* —
 * `internalDocsStayInternal.test.ts` carries the same lesson from 2026-08-18,
 * when it iterated `NO_CONVERTER` and missed the fallback refusal every
 * unrecognised format actually hits.
 *
 * ⚠ It sweeps SOURCE rather than live objects, unlike the tests above, and has
 * to: a refusal is a string inside a call, not a field on an object a test can
 * import. Comments are stripped first, and the stripping is asserted — the
 * comments in these files quote the very strings being matched.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const stripComments = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Every `echo(...)` argument list, paren-balanced so a nested call cannot end it early. */
function echoCalls(body: string): string[] {
  const out: string[] = [];
  for (const call of ["ctx.echo(", "session.echo("]) {
    let i = body.indexOf(call);
    while (i !== -1) {
      let depth = 0;
      let j = i + call.length - 1;
      for (; j < body.length; j++) {
        if (body[j] === "(") depth++;
        else if (body[j] === ")") {
          depth--;
          if (depth === 0) break;
        }
      }
      out.push(body.slice(i, j + 1));
      i = body.indexOf(call, j);
    }
  }
  return out;
}

describe("What a command SAYS", () => {
  const bodies = Object.entries(SOURCES)
    .filter(([p]) => !p.includes(".test."))
    .map(([p, t]) => [p, stripComments(t)] as const);

  it("no refusal or report cites a section", () => {
    const offenders: string[] = [];
    for (const [path, body] of bodies) {
      for (const call of echoCalls(body)) {
        if (SPEC_REF.test(call)) offenders.push(`${path}: ${call.slice(0, 90)}`);
      }
    }
    expect(offenders, "a drafter cannot open a section of spec.md").toEqual([]);
  });

  it("⚠ the sweep reads a real number of messages, and strips comments", () => {
    // Vacuity: a broken extractor finds nothing and passes silently.
    const all = bodies.flatMap(([, b]) => echoCalls(b));
    expect(all.length, "the echo extractor found almost nothing").toBeGreaterThan(200);
    // And the stripping is real — `refusals.ts` explains the old
    // "[OPEN] in spec.md §13.2" defect in a COMMENT, which is exactly the shape
    // that would make this sweep report a fixed bug forever. (It was
    // `external.ts` until that module was removed with the converter hook.)
    const refusals = bodies.find(([p]) => /convert\/refusals\.ts$/.test(p));
    expect(refusals, "refusals.ts moved").toBeDefined();
    expect(refusals![1], "comments are not being stripped").not.toContain("[OPEN] in spec.md");
  });
});

describe("⚠ the guard can fail", () => {
  it("recognises the exact shape that was reported", () => {
    // POSITIVE CONTROL. Every assertion above is an empty-array check, and an
    // empty array is what a broken matcher also produces. This drives the
    // matcher over the string a drafter actually saw.
    expect(SPEC_REF.test("§7.1's table — colour, linetype, lineweight")).toBe(true);
    expect(SPEC_REF.test("Named views (§16.4), restorable by clicking")).toBe(true);
    // And does not fire on prose that merely contains the character, which is
    // why the pattern requires a digit.
    expect(SPEC_REF.test("The section symbol § is not itself the problem")).toBe(false);
  });
});

/**
 * ⚠⚠ **THE HALF THIS FILE SAID COULD NOT BE DONE — and it was right to be wary,
 * so this is built the way it warned.**
 *
 * Its own header argues: *"Asserted against the LIVE OBJECTS rather than by
 * sweeping source text. A source sweep cannot tell a hint from the comment above
 * it — and the comments here are dense with section numbers, so it would have to
 * strip them first and would then be one regex away from asserting nothing."*
 *
 * Every word of that is true, and it left a gap: **the live objects are only the
 * settings schema, the panels and the registry.** Raw component JSX is none of
 * those, and on 2026-08-21 it held **nine** rendered citations — four in the New
 * Drawing dialog, two on the status bar, one on the properties bar, one in the
 * Blocks panel, and one in a settings `note`. Two years of a drafter reading
 * *"§8.1. Architectural reads feet and inches"* and being unable to open §8.1.
 *
 * ⚠ So the sweep IS worth having, and the objection is answered rather than
 * ignored: comments are stripped, and **a POSITIVE CONTROL proves the stripped
 * text still contains the things being searched for.** Without that control this
 * would be precisely the "one regex away from asserting nothing" it warns of —
 * which this repository has shipped at least three times.
 */
describe("⚠⚠ rendered JSX cites no section either", () => {
  const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  });

  /** Block comments, line comments, and JSX `{/* … *\/}` comments. */
  const stripComments = (src: string): string =>
    src
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^[ \t]*\/\/.*$/gm, "");

  const files = () =>
    Object.entries(SOURCES).filter(([name]) => !name.includes(".test."));

  it("⚠ the sweep reads real files, and stripping leaves real code behind", () => {
    // ⚠⚠ TWO controls, because either alone can pass while the check is inert.
    const all = files();
    expect(all.length, "the glob matched nothing").toBeGreaterThan(30);

    // The comments here are DENSE with section numbers, so a strip that removed
    // everything would look identical to a clean sweep. This proves the
    // stripping is selective: code survives it, and the raw text really did
    // contain citations to remove.
    const raw = all.map(([, t]) => t).join("\n");
    const stripped = stripComments(raw);
    expect(SPEC_REF.test(raw), "no citations anywhere — nothing to strip").toBe(true);
    expect(stripped, "stripping removed the code as well").toContain("export function");
    expect(stripped.length / raw.length, "stripping ate the file").toBeGreaterThan(0.3);
  });

  it("no rendered string in src/ui/ cites a section", () => {
    const offenders: string[] = [];
    for (const [name, text] of files()) {
      for (const [i, line] of stripComments(text).split("\n").entries()) {
        if (SPEC_REF.test(line)) offenders.push(`${name}:${i + 1} ${line.trim().slice(0, 80)}`);
      }
    }
    expect(offenders, "a drafter cannot open a section of spec.md").toEqual([]);
  });
});

/**
 * ⚠⚠ **NO STRING LITERAL ANYWHERE IN `src/` CITES A SECTION — the general form.**
 *
 * Every check above this one is scoped to a SHAPE: settings rows, settings
 * actions, panel titles, the registry, JSX text, and `echo(...)` arguments. On
 * 2026-08-21 **thirteen citations were rendering** and not one was inside an
 * `echo(...)` call, so the sweep that walks all of `src/` looked straight past
 * them:
 *
 * | | reaches the drafter as |
 * |---|---|
 * | `aliases.ts`, `keybindings.ts` | a validation refusal RETURNED as a string |
 * | `dimCommands.ts` ×2 | `chainRefusal()`, assembled then returned |
 * | `alignCommands.ts`, `curveEdit.ts` | a refusal on a result object |
 * | `plotReport.ts` ×2 | a line pushed into the plot report's notes |
 * | `viewportProjection.ts`, `generated.ts`, `profile.ts`, `region.ts` | a note built by a helper |
 *
 * *"a longer arc or a tangent line, and §6.13 does not say which"*, *"visible
 * but not plottable (§7.1)"*, *"goes to the command line (§10.1)"*. A drafter
 * cannot open §6.13. **This is the third time a guard here has been scoped to
 * the fields or the call form that happened to be wrong** — first live objects
 * missing a group's `note`, then JSX, now the call form.
 *
 * > So this one is scoped to nothing but the language: **a string literal**.
 * > There is no shape left for the next one to hide in.
 *
 * ⚠ The fixes are REWRITES. Each says what the section said — *"the command
 * line reads a leading digit, sign, ".", ",", "@" or "<" as a point being
 * typed"* rather than *"which §1.1 needs to stay a coordinate"* — because a
 * citation deleted leaves a drafter with less than they had.
 *
 * ## ⚠ What it cannot see
 *
 * - **Not whether a literal is RENDERED.** It refuses citations in developer
 *   strings too. Deliberate: telling the two apart needs the call-form scoping
 *   that just failed three times, and a `§` in a non-rendered literal costs a
 *   rewrite, not a defect.
 * - **Only `§` followed by a digit** (`SPEC_REF`). A bare *"see section 6.13"*
 *   passes. That spelling has never occurred; `§` is what the spec uses.
 * - **Not `.test.ts` files.** A test naming §8.10 is developer prose, and
 *   `alias15.test.ts` is *about* §15's table.
 */
describe("⚠⚠ no string literal in src/ cites a section — scoped to the language, not to a shape", () => {
  /**
   * ⚠ Comments blanked **in place**, keeping their newlines, so a reported line
   * number points at the offending line. The scan that found these thirteen
   * used the collapsing form and named `aliases.ts:42` for a string on line 90.
   */
  const blankComments = (src: string): string =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .replace(/^([ \t]*)\/\/.*$/gm, "$1");

  const LITERAL = /"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*'/g;

  const literals = (): { path: string; line: number; text: string }[] => {
    const out: { path: string; line: number; text: string }[] = [];
    for (const [path, raw] of Object.entries(SOURCES)) {
      if (path.includes(".test.")) continue;
      blankComments(raw)
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(LITERAL)) {
            out.push({ path: path.replace("../../", "src/"), line: i + 1, text: m[0] });
          }
        });
    }
    return out;
  };

  it("⚠ sweeps a real number of literals, and the matcher matches", () => {
    expect(literals().length, "the literal extractor found almost nothing").toBeGreaterThan(3000);
    expect(SPEC_REF.test('"applies (§13.1b)."')).toBe(true);
    expect(SPEC_REF.test('"the § symbol alone is fine"')).toBe(false);
  });

  /**
   * ⚠⚠ **Comments must still be stripped, and blanking is easy to get wrong in
   * the direction that passes.** These files quote the removed citations in
   * their own comments — this very block contains `§6.13` — so a stripper that
   * did nothing would fail, and one that ate the file would pass silently. Both
   * directions are asserted.
   */
  it("⚠ comments are blanked, code survives, and line numbers do not shift", () => {
    const sample = ['/* §1.1 in a comment */', 'const a = "kept";', '// §2.3 too', 'const b = 1;'].join("\n");
    const blanked = blankComments(sample);
    expect(blanked.split("\n").length, "blanking moved a line").toBe(4);
    expect(blanked).not.toContain("§");
    expect(blanked, "the stripper ate the code — this guard would assert nothing").toContain('"kept"');
  });

  /**
   * ⚠⚠ **AND NO TEST DEMANDS ONE.** Two did.
   *
   * `generated.test.ts` and `generatedGuard.test.ts` each asserted
   * `toContain("§17.4")` on a message a drafter reads. They were not stale —
   * they were **requiring the violation**, and they had been green through the
   * whole two days since the ruling. Rewriting the message turned them red,
   * which is the only reason anyone looked.
   *
   * > A test can hold a rule in place. It can just as easily hold a breach in
   * > place, and it looks identical from the outside: green.
   *
   * ⚠ `.test.ts` is excluded from the literal sweep above on purpose — a test
   * NAMING §8.10 is developer prose. This case is the narrow exception: not the
   * mention, but the ASSERTION that a rendered string contains one.
   *
   * ⚠ `not.toContain("§")` is explicitly allowed — that is a test enforcing the
   * ruling, and the two rewritten above now carry exactly that line.
   */
  const DEMANDS_CITATION = /(?<!not\.)toContain\(\s*["'`][^"'`]*§|toMatch\(\s*\/[^/]*§/;

  it("⚠ no test asserts that a rendered string CONTAINS a citation", () => {
    const offenders: string[] = [];
    for (const [path, raw] of Object.entries(SOURCES)) {
      if (!path.includes(".test.")) continue;
      blankComments(raw)
        .split("\n")
        .forEach((line, i) => {
          if (DEMANDS_CITATION.test(line)) {
            offenders.push(`${path.replace("../../", "src/")}:${i + 1}  ${line.trim().slice(0, 70)}`);
          }
        });
    }
    expect(offenders, "this test REQUIRES a drafter to be shown a spec section").toEqual([]);
  });

  it("⚠ and that pattern really matches — both directions", () => {
    expect(DEMANDS_CITATION.test('    expect(msg).toContain("§17.4");')).toBe(true);
    expect(DEMANDS_CITATION.test("    expect(m).toMatch(/§17\\.4/);")).toBe(true);
    // ⚠ The allowed form — a test ENFORCING the ruling must not be flagged.
    expect(DEMANDS_CITATION.test('    expect(msg).not.toContain("§");')).toBe(false);
    // ⚠ And a test that merely NAMES a section in its title is developer prose.
    expect(DEMANDS_CITATION.test('describe("the seam (§17.4)", () => {')).toBe(false);
  });

  it("no literal cites a section of spec.md", () => {
    const offenders = literals()
      .filter((l) => SPEC_REF.test(l.text))
      .map((l) => `${l.path}:${l.line}  ${l.text.slice(0, 80)}`);
    expect(offenders, "a drafter cannot open a section of spec.md — say what it says").toEqual([]);
  });
});
