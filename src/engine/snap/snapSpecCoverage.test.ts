import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { runUnless } from "../../testing/privateFixtures";
import { DEFAULT_SNAPS, PRIORITY, type SnapKind } from "./snap";
import { tIn } from "../../i18n/t";
import { DEFAULT_LANGUAGE } from "../../i18n/locales";
import type { StringKey } from "../../i18n/catalog";

/**
 * ⚠⚠ **Every object snap the engine has is NAMED in `spec.md` §2.5.**
 *
 * This guard exists because it caught its author. Geometric centre shipped on
 * 2026-09-01 through all six of its code doors — `DEFAULT_SNAPS`, `PRIORITY`,
 * `SNAP_TIER_ORDER`, `SNAP_MENU_ORDER`, the settings diagram and both engines —
 * with a catalogue entry, a French translation, a canvas glyph and a register
 * revision, and **nothing anywhere noticed that the document defining what Draft
 * IS had never heard of it.** `tsc` cannot see prose, `unionCoverage` reads
 * TypeScript lists, and the register's gate reads the register.
 *
 * ⚠ **It also refused a second gap I had already convinced myself of.** Reading
 * §2.5's `**Types:**` line, `Insertion` is not in it, and I wrote this file's
 * header saying so — that the section had been missing a type since §14's gap 10
 * and this was the shape of the seam rather than one author's slip. The guard
 * came back naming `gcenter` and nothing else: `Insertion` IS specified, a few
 * paragraphs down from that list, where the section explains what it finds.
 * **A list is not the section**, and skim-reading one line of a long section is
 * how you invent a defect. The measurement was right and I was not, which is the
 * argument for writing the guard before the fix rather than after it.
 *
 * **What it checks is NAMING, not description.** A guard that tried to judge
 * whether the prose is any good would be a parser guessing at intent, which
 * `docsAgree.test.ts` refuses for the same reason. A type that the section never
 * mentions is unambiguous and is the failure that actually happened.
 *
 * ⚠ **Longest label first, consuming as it goes.** `Center` is a substring of
 * `Geometric center`, so a naive search would let the new type satisfy the old
 * one's requirement and report full coverage over a section missing a name. The
 * text has each match cut out of it before the shorter labels are looked for,
 * which is what makes "Center appears somewhere" mean "Center appears on its
 * own".
 */
const SECTION = "2.5 Object snap";

/**
 * The `**Types:**` ENUMERATION, and nothing else in the section.
 *
 * ⚠⚠ **The first version of this guard read the whole of §2.5 and had no teeth.**
 * Deleting `Geometric center` from the list left it passing, because the same
 * commit had added a paragraph BELOW the list describing what a geometric centre
 * is — so the name was still "in §2.5" and the sweep was satisfied by the prose
 * about the type rather than by its presence in the roster. A guard that any
 * mention anywhere can satisfy cannot tell a list from an anecdote. **Caught by
 * mutating, not by reading it.**
 *
 * The cut is at the first `". "`: the enumeration ends `…Extension, Quadrant.` and
 * the sentence after it explains Perpendicular and Tangent — which would
 * otherwise satisfy those two on their own if somebody dropped them from the
 * roster. `§5.7)` carries a period that is NOT followed by a space, so it does
 * not end the cut early.
 */
function typesList(): string {
  const text = sectionText();
  const at = text.indexOf("**Types:**");
  if (at < 0) throw new Error("spec.md §2.5 has no **Types:** list");
  return text.slice(at).split(". ")[0];
}

/** §2.5 alone — a name elsewhere in a 10 000-line spec is not this section. */
function sectionText(): string {
  const spec = readFileSync("spec.md", "utf8");
  const start = spec.indexOf(`## ${SECTION}`);
  if (start < 0) throw new Error(`spec.md has no "## ${SECTION}" heading`);
  const after = spec.indexOf("\n## ", start + 1);
  return spec.slice(start, after < 0 ? spec.length : after);
}

const labelOf = (k: SnapKind) => tIn(DEFAULT_LANGUAGE, `snap.${k}.label` as StringKey);

runUnless(!existsSync("spec.md") && "the design documents (spec.md, plan.md) are internal and not in this copy").describe("⚠⚠ every object snap is named in spec.md §2.5", () => {
  it("⚠ the reader reads — a control, before any absence is believed", () => {
    // An absence sweep over an empty string reports everything missing and looks
    // exactly like a section full of holes. This is what tells the two apart.
    const text = sectionText();
    expect(text.length, "§2.5 did not parse — every absence below would be meaningless").toBeGreaterThan(800);
    expect(text, "the section text is not §2.5").toContain("Aperture");
    // And a name that is NOT a snap type must not be found, or the matcher is
    // matching things that are not there.
    expect(text.toLowerCase()).not.toContain("bisector");
    // And the LIST parses to an enumeration rather than to the whole section —
    // the difference the mutation above turned on.
    const list = typesList();
    expect(list.length, "the Types list did not parse").toBeGreaterThan(60);
    expect(list.length, "the Types cut swallowed the rest of the section").toBeLessThan(400);
    expect(list).toContain("Endpoint");
  });

  it("⛔ names every SnapKind", () => {
    let text = typesList().toLowerCase();
    const kinds = Object.keys(DEFAULT_SNAPS) as SnapKind[];
    // Longest label first, and each match is CUT OUT — see the header.
    const ordered = [...kinds].sort((a, b) => labelOf(b).length - labelOf(a).length);
    const missing: string[] = [];
    for (const k of ordered) {
      const label = labelOf(k).toLowerCase();
      const at = text.indexOf(label);
      if (at < 0) missing.push(`${k} ("${labelOf(k)}")`);
      else text = text.slice(0, at) + text.slice(at + label.length);
    }
    expect(
      missing.sort(),
      "these snap types exist in the engine and §2.5 never names them. Add each to the " +
        "Types list and to the tier table, with a sentence saying what it finds",
    ).toEqual([]);
  });

  /**
   * ⚠⚠ **The TIER TABLE against `PRIORITY`, because §2.5 now promises this.**
   *
   * The section says the guard checks that each type "must sit in the tier the
   * engine's own `PRIORITY` puts it in". A document that describes a check
   * nobody wrote is the same defect as a refusal naming a reason that is not
   * true — and this file exists because of prose that had drifted from the code
   * it described, so making the spec's own sentence false in the commit that
   * adds it would be a poor joke.
   *
   * ⚠ The spec's tiers are 1-BASED and read as ranks a person quotes;
   * `PRIORITY` is 0-based and is what the engine sorts on. The offset is the
   * whole mapping and is asserted rather than assumed.
   */
  it("⛔ puts every type in the tier PRIORITY gives it", () => {
    const rows = [...sectionText().matchAll(/^\s*\|\s*(\d+)[^|]*\|([^|]+)\|\s*$/gm)];
    expect(rows.length, "the tier table did not parse — this check would be blind").toBe(4);

    const byLabel = new Map<string, SnapKind>(
      (Object.keys(DEFAULT_SNAPS) as SnapKind[]).map((k) => [labelOf(k).toLowerCase(), k]),
    );
    const wrong: string[] = [];
    const seen = new Set<SnapKind>();
    for (const [, tierText, names] of rows) {
      const tier = Number(tierText);
      for (const raw of names.split(",")) {
        const name = raw.trim().toLowerCase();
        if (!name) continue;
        const kind = byLabel.get(name);
        if (!kind) {
          wrong.push(`"${raw.trim()}" in tier ${tier} is not a snap type`);
          continue;
        }
        seen.add(kind);
        // 1-based in the table, 0-based in the engine.
        if (PRIORITY[kind] + 1 !== tier) {
          wrong.push(`${kind} is in tier ${tier} but PRIORITY ranks it ${PRIORITY[kind] + 1}`);
        }
      }
    }
    for (const k of Object.keys(DEFAULT_SNAPS) as SnapKind[]) {
      if (!seen.has(k)) wrong.push(`${k} is in no tier row at all`);
    }
    expect(wrong.sort(), "the tier table and PRIORITY disagree").toEqual([]);
  });
});
