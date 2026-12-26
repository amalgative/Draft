import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { registry } from "./registry";
import { CATALOG } from "../i18n/catalog";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import type { LanguageTag } from "../i18n/locales";
import { commandTitle, searchTitles, titleKeyFor } from "./commandTitle";
import { ACTIVITY_PANELS } from "./panels";
import { panelLabel } from "../ui/shellText";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE RATCHET, BY PREFIX rather than by id.**
 *
 * There are 508 command titles and they land in slices. A LIST of migrated ids
 * would grow by twenty every slice, and this repository has already written down
 * what happens to a list like that: *"a list that grows once per slice is a list
 * that will be forgotten"* — it was the orphan-key guard's exception list, and
 * it went wrong exactly that way.
 *
 * A PREFIX is self-extending instead. Once `draw.` is listed, a NEW draw command
 * added next month arrives already required to carry a title key, without anyone
 * remembering to add it here. That is the property a per-id list cannot have.
 *
 * ⚠ **Add prefixes as slices land — never remove one.**
 */
const MIGRATED_COMMAND_PREFIXES = [
  "draw.",
  "modify.",
  "view.",
  "layout.",
  "draw3d.",
  "file.",
  "annotate.",
  "settings.",
  "block.",
  "version.",
  "help.",
  "panel.",
  "style.",
  "group.",
  "layer.",
  "inquiry.",
  "edit.",
  "xref.",
] as const;

const migrated = () =>
  registry.all().filter((d) => MIGRATED_COMMAND_PREFIXES.some((p) => d.id.startsWith(p)));

describe("⚠ command TITLES resolve through the catalogue", () => {
  it("the ratchet covers something, so none of this passes vacuously", () => {
    // ⚠ The check every guard in this repo has needed at least once: a filter
    // that matches nothing makes every `it.each` below green and empty.
    expect(migrated().length).toBeGreaterThan(10);
  });

  /**
   * ⚠⚠ **TOTAL now, and it SUPERSEDES the prefix list above.**
   *
   * Every one of the 508 commands is keyed: the migration COMPLETED 2026-08-21
   * and every command added since has carried a key from its first commit. So the
   * honest check is "all of them" rather than "the ones whose prefix is listed".
   *
   * ⚠ The date records when the migration finished; the COUNT is live and moves
   * with the registry. Bumping the number without separating the two would have
   * claimed a measurement of 312 taken on a day there were 311.
   *
   * ⚠ **And the prefix list has a hole this closes.** A command added under a
   * NEW prefix — `sheet.foo`, say — matches nothing in `MIGRATED_COMMAND_PREFIXES`
   * and would have been required to carry no key at all. The list was
   * self-extending *within* a prefix and blind *between* them.
   *
   * ⚠ The list stays because it records how the migration landed and because
   * the per-prefix cases above still read from it; this is the gate.
   */
  it("⚠⚠ EVERY command has a title key — the migration is complete", () => {
    const missing = registry
      .all()
      .filter((d) => !(titleKeyFor(d.id) in CATALOG))
      .map((d) => `${d.id} (${d.title})`);
    expect(missing, "a new command must carry a title key from the day it lands").toEqual([]);
  });

  it("every migrated command has a catalogue key for its title", () => {
    const missing = migrated()
      .filter((d) => !(titleKeyFor(d.id) in CATALOG))
      .map((d) => `${d.id} (${d.title})`);
    expect(missing, "these commands are in a migrated prefix but have no title key").toEqual([]);
  });

  /**
   * ⚠⚠ **The other direction, and it is the half a derived key usually cannot
   * have.** `cmd.<id>.title` is built rather than written, so the orphan-key
   * check in `i18n.test.ts` cannot see these — it looks for the literal string
   * under `src/`. That would normally be a reason to distrust a derived key.
   *
   * It is not, here, because **the registry is enumerable**: this check is
   * exact. A key naming a command that does not exist — a typo, or a command
   * that was renamed or deleted — fails, which is strictly stronger than "the
   * string appears somewhere".
   */
  it("⚠⚠ and every cmd.* key names a command that actually EXISTS", () => {
    const ids = new Set(registry.all().map((d) => d.id));
    const strays = Object.keys(CATALOG)
      .filter((k) => k.startsWith("cmd."))
      .map((k) => k.replace(/^cmd\.|\.title$/g, ""))
      .filter((id) => !ids.has(id));
    expect(strays, "these title keys name no registered command").toEqual([]);
  });

  /**
   * ⚠⚠ **TWO KEY FAMILIES SAY THE SAME WORD, AND NOTHING COMPARED THEM.**
   *
   * A panel carries `panel.<id>.label` for its tab and its rail tooltip, and
   * `panelCommands` generates a `panel.<id>` COMMAND whose title resolves
   * through `cmd.panel.<id>.title`. **All ten pairs are byte-identical in both
   * languages** — they are one word written twice, because the command's own
   * `title:` field is already `panelLabel(p)` and the `cmd.` key exists to
   * satisfy the registry-wide ratchet above rather than to say anything new.
   *
   * ⚠ Neither existing guard could see the pair. `shellText.test.ts` checks
   * labels exist both ways; the two tests above check titles exist both ways.
   * **Existing is not AGREEING**, so a panel could read *Sous-couches* on its
   * tab and something else in the command list — in one language only, which is
   * the half nobody looks at — with the whole suite green.
   *
   * ⚠⚠ **This is the failure that gets found ELEVENTH, not first.** The two
   * families are written by different hands at different times: the label lands
   * with the panel and the title lands with whoever notices the ratchet went
   * red. Found while adding the assistant panel, by being asked for one key and
   * discovering the other was already there.
   */
  it("⚠⚠ a panel's COMMAND title and its LABEL are the same word, in every language", () => {
    const panelIds = new Set(ACTIVITY_PANELS.map((p) => p.id));
    const panelCommandDefs = registry
      .all()
      .filter((d) => d.id.startsWith("panel."))
      .map((d) => ({ def: d, panelId: d.id.slice("panel.".length) }))
      .filter((x) => panelIds.has(x.panelId));

    // ⚠ A positive control on the SUBJECT, not on the assertion: a run where
    // the registry generated no panel commands would pass this test vacuously
    // and report nothing. The count is `VISIBLE_PANELS` minus the node graph.
    expect(panelCommandDefs.length, "no panel commands to compare — the check is vacuous")
      .toBeGreaterThan(5);

    // ⚠ Typed, not inferred: `setLanguageSource` wants a `LanguageTag`, and a
    // bare string array is where `npx vitest run` goes green and `npm test` does
    // not.
    const LANGS: LanguageTag[] = ["en-GB", "fr-FR"];
    for (const lang of LANGS) {
      setLanguageSource(() => lang);
      const disagree = panelCommandDefs
        .filter((x) => commandTitle(x.def) !== panelLabel({ id: x.panelId }))
        .map((x) => `${lang}: ${x.def.id} "${commandTitle(x.def)}" vs "${panelLabel({ id: x.panelId })}"`);
      expect(disagree, "one panel, two names — a drafter would meet both").toEqual([]);
    }
  });

  it("resolves at CALL time, so the language toggle reaches it", () => {
    const line = registry.all().find((d) => d.id === "draw.line")!;
    resetLanguageSource();
    expect(commandTitle(line)).toBe("Line");
    setLanguageSource(() => "fr-FR");
    expect(commandTitle(line)).toBe("Ligne");
  });

  /**
   * ⚠⚠ **A SYNTHETIC def, because there are no unmigrated commands left.**
   *
   * This used to do `registry.all().find(d => !(titleKeyFor(d.id) in CATALOG))`
   * and it went **undefined** the moment the last prefix landed — the test
   * crashed rather than passing vacuously, which is the good version of that
   * failure.
   *
   * ⚠ The fallback still matters, and matters *more* now: it is what a command
   * added NEXT MONTH gets before anyone writes its key. Hunting for a real
   * example only ever worked while the migration was unfinished.
   */
  it("⚠ an UNMIGRATED command falls back to its inline title, in every language", () => {
    const un = { id: "nosuch.command", title: "No Such Command", run: async () => {} };
    expect(titleKeyFor(un.id) in CATALOG).toBe(false);
    setLanguageSource(() => "fr-FR");
    expect(commandTitle(un)).toBe("No Such Command");
  });
});

/**
 * ⚠⚠ **A TITLE IS MATCHED ON, NOT ONLY SHOWN — the trap this seam is built
 * around.**
 *
 * `registryCore.search()` scores the query against the title, and §10.3 submits
 * the HIGHLIGHTED suggestion on Enter. Translating the title without widening
 * the match would show a French drafter *"Cercle"* and then find nothing when
 * they typed it — the `Center`/`Centre` defect, in a surface where the
 * consequence is that Enter runs the wrong command or none.
 */
describe("⚠⚠ translating a title WIDENS what is accepted, never narrows it", () => {
  /**
   * ⚠⚠ **`draw.xline`, not `draw.circle`, and finding out why was the point.**
   *
   * The first version of this searched `"circle"` — which matches the ALIAS
   * `circle` and scores 0 before the title is ever consulted. **It passed with
   * title matching removed entirely**, so it could not fail for the reason it
   * claimed: a positive control that cannot fail is not a control.
   *
   * `draw.xline`'s aliases are `xline` and `xl`. The word *"Construction"*
   * appears in nothing but its TITLE, so these two really do exercise the title
   * and nothing else.
   */
  it("the canonical English title still matches while the app speaks French", () => {
    setLanguageSource(() => "fr-FR");
    const hits = registry.search("construction").map((d) => d.id);
    expect(hits, "typing the English title must keep working").toContain("draw.xline");
  });

  it("⚠ and the TRANSLATED title matches too, which is the half that was missing", () => {
    setLanguageSource(() => "fr-FR");
    // "Droite" is French for a construction line, and shares no substring with
    // `xline` or `xl`, so only the translated title can produce this hit.
    const hits = registry.search("droite").map((d) => d.id);
    expect(hits, "a drafter must be able to type the word they can SEE").toContain("draw.xline");
  });

  it("the typed ALIAS is untouched in every language — it is the API", () => {
    setLanguageSource(() => "fr-FR");
    expect(registry.resolve("circle")?.id).toBe("draw.circle");
    expect(registry.resolve("c")?.id).toBe("draw.circle");
  });

  it("⚠ an unmigrated command is scored ONCE, not twice", () => {
    // Both forms are the same string there, and scoring it twice would weight
    // that command above its neighbours for no reason a drafter could see.
    // ⚠ Synthetic for the same reason as above — every command is keyed now.
    const un = { id: "nosuch.command", title: "No Such Command", run: async () => {} };
    expect(searchTitles(un)).toEqual(["No Such Command"]);
  });

  it("⚠ and a MIGRATED one offers both forms", () => {
    setLanguageSource(() => "fr-FR");
    const line = registry.all().find((d) => d.id === "draw.line")!;
    expect(searchTitles(line)).toEqual(["Line", "Ligne"]);
  });
});

/**
 * ⚠⚠ **THE CALL-SITE GUARD, and it is the one that actually matters.**
 *
 * Keying 417 titles is worthless if a surface still reads `def.title` directly:
 * that surface stays English for ever and nothing reports it, because the key
 * exists and the catalogue is complete. **The gap would be in the READER, which
 * no catalogue check can see.**
 *
 * ⚠ Scoped to `src/ui/`, which is a structural boundary rather than a list of
 * exempted files. The remaining `def.title` reads live in `src/commands/` and
 * are SENTENCES with English word order — *"{title} failed: …"*, *"{title}
 * added to …"* — which need `{name}` placeholder keys and belong to the
 * sentence slice, not this one.
 *
 * ⛔⛔ **THAT SENTENCE WAS WRONG WHEN IT WAS WRITTEN, and it is why a gap
 * survived.** `session.ts`'s `lastCommandTitle` returned a raw `.title` and was
 * not a sentence at all — it fed the right-click menu's **"Repeat X"**, so a
 * French app offered *"Repeat Line"* where every other surface said *"Ligne"*.
 * A structural boundary is only as good as the claim made about the other side
 * of it, and **that claim was never checked**. It is checked below now.
 */
describe("⚠⚠ no display surface reads a command's title directly", () => {
  const stripComments = (src: string): string =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

  const walk = (dir: URL): { name: string; text: string }[] =>
    (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[])
      .flatMap((e) =>
        e.isDirectory()
          ? walk(new URL(`${e.name}/`, dir))
          : /\.tsx?$/.test(e.name) && !e.name.includes(".test.")
            ? [{ name: e.name, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
            : [],
      );

  it("src/ui/ never uses `def.title` or `registry.get(...).title`", () => {
    const offenders: string[] = [];
    for (const f of walk(new URL("../ui/", import.meta.url))) {
      for (const [i, line] of stripComments(f.text).split("\n").entries()) {
        // ⚠ Anchored on the READ, and comments are stripped first — this repo
        // has had three guards match an import line or a doc comment instead of
        // the code they were written for.
        if (/\bdef\.title\b/.test(line) || /registry\.(get|resolve)\([^)]*\)[!?]*\.title\b/.test(line)) {
          offenders.push(`ui/${f.name}:${i + 1} ${line.trim()}`);
        }
      }
    }
    expect(offenders, "these render an untranslated title — use commandTitle()").toEqual([]);
  });

  /**
   * ⚠⚠ **The other side of the boundary, which used to be an ASSERTION IN PROSE.**
   *
   * `src/commands/` is allowed to read a title, but only INTO A SENTENCE —
   * `` `${def.title} failed: …` `` — because those need `{name}` keys and are a
   * different slice. A read that is not being interpolated into a string is a
   * plain title heading for a display surface, which is the defect.
   *
   * The rule: the line must also contain a backtick, or be `commandTitle.ts`
   * itself, which is where the canonical fallback legitimately lives.
   *
   * ⚠ **What it cannot see:** a sentence assembled over two lines, and a title
   * read through a local alias (`const tt = def.title`) on a line that happens
   * to carry a backtick. It catches the shape that actually occurred.
   */
  it("⚠⚠ src/commands/ reads a title only INTO A SENTENCE", () => {
    const offenders: string[] = [];
    for (const f of walk(new URL("./", import.meta.url))) {
      if (f.name === "commandTitle.ts") continue;
      for (const [i, line] of stripComments(f.text).split("\n").entries()) {
        const reads =
          /\bdef\.title\b/.test(line) ||
          /\blastCommand[?]?\.title\b/.test(line) ||
          /registry\.(get|resolve)\([^)]*\)[!?]*\.title\b/.test(line);
        /**
         * ⚠⚠ **A title passed to `History.group` is EXEMPT, and it is the
         * opposite defect rather than a relaxation of this one.**
         *
         * `session.ts` hands `def.title` to `History.group` as the grouped
         * step's `Command.label`, and `historyLabelsStayCanonical.test.ts`
         * REQUIRES that label to be canonical English: it is serialised into the
         * drawing by `versionLog.ts` and carried across the collaboration seam,
         * so `commandTitle()` there would give a French drafter and an English
         * colleague different words for the same shared commit. **The two guards
         * genuinely disagreed about this one line, and both were right about
         * their own half.**
         *
         * ⚠ Keyed to the CALL, not to the file — `session.ts` may yet grow a
         * real display read, and exempting the whole file would hide it. The
         * test below pins the exemption at exactly one use so it cannot spread
         * quietly.
         */
        const toCanonicalLabel = /\.group\(/.test(line);
        if (reads && !line.includes("`") && !toCanonicalLabel)
          offenders.push(`${f.name}:${i + 1} ${line.trim()}`);
      }
    }
    expect(
      offenders,
      "a bare title read outside a sentence renders English — use commandTitle()",
    ).toEqual([]);
  });

  it("⚠ the canonical-label exemption is used ONCE, and stays that way", () => {
    // An exemption nobody counts is an exemption that spreads. This is the
    // whole of it: one call, in the one place a title becomes a persisted
    // `Command.label` rather than something a drafter reads.
    const uses: string[] = [];
    for (const f of walk(new URL("./", import.meta.url))) {
      for (const [i, line] of stripComments(f.text).split("\n").entries()) {
        if (/\bdef\.title\b/.test(line) && /\.group\(/.test(line)) {
          uses.push(`${f.name}:${i + 1}`);
        }
      }
    }
    expect(uses, "the exemption has spread — read commandTitle.test.ts before adding one").toEqual([
      uses[0] ?? "",
    ]);
    expect(uses[0], "the exemption moved out of session.ts").toMatch(/^session\.ts:/);
  });
});
