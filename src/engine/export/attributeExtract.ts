import { attributeDefsOf } from "../scene/block";
import type { BlockDefinition } from "../scene/block";
import type { BlockRefEntity, Entity } from "../scene/entity";

/**
 * ATTEXT — §7.4's ATTRIBUTE EXTRACTION.
 *
 * "Attributes: text fields whose value is per-instance — the geometry is shared
 * but a room-tag block's number differs at every insertion." Extraction is what
 * makes that worth doing at scale: two hundred door tags become a schedule.
 *
 * ⚠ **§7.4 said this was "§17's territory rather than this section's", and that
 * was written before anyone was building §17.** §17 is a parametric NODE GRAPH,
 * and §17.9's own list of what it deliberately does not do says nothing about
 * extraction — because reading every reference's stored values and writing them
 * out is not a graph problem. It needs no node, no wire and no evaluation pass.
 * The claim is corrected in §7.4 rather than worked around.
 *
 * ✅ **"To a table" is built too**, and this module needed nothing for it. The
 * note here used to say Draft had no table entity and that making one was "a
 * second feature — a grid of cells with a style, its own editing surface and its
 * own DXF question — hiding inside this one". That entity is §8.12, and it
 * turned out to want exactly what was already coming out of here: `columns` and
 * `rows`. The command chooses the destination; this function does not know which
 * one it got, and that is why it did not change.
 */

/** One reference's row: what it is, and what it says. */
export interface ExtractRow {
  /** The definition's name, so a mixed schedule can be sorted by symbol. */
  block: string;
  /** The reference's handle, which is the only thing that identifies it. */
  handle: string;
  /** Value by TAG. Absent tags are blank in the output, not omitted. */
  values: Record<string, string>;
}

export interface ExtractResult {
  /**
   * RFC 4180 CSV, header row first, **BOM-prefixed UTF-8**. Empty when there is
   * nothing to extract — and empty means EMPTY, with no mark, because a
   * zero-row file is not a document with an encoding.
   */
  text: string;
  /** Column order: `Block`, `Handle`, then the tags. */
  columns: string[];
  rows: ExtractRow[];
  /** References whose definition declares no attributes — counted, not listed. */
  skipped: number;
}

/**
 * Extract the attribute values of every reference in `entities`.
 *
 * ⚠ **TOP-LEVEL references only, and that is §7.4's own rule rather than a
 * shortcut.** "What travels into nesting: nothing — a nested reference carries
 * its own values, stored on the reference INSIDE the definition, so every
 * instance of the outer block shares them." Walking into nesting would therefore
 * report the same values once per outer instance, as though they varied, which
 * is precisely the wrong thing for a schedule.
 *
 * ⚠ **CONSTANT and INVISIBLE tags are extracted**, and both fall out of §7.4's
 * modes rather than needing a case: a constant tag's value is the definition's
 * (which is what makes it constant) and an invisible one's is on the reference
 * like any other. Neither mode changes what an attribute IS — it is data, and a
 * schedule is about the data rather than about the ink.
 */
/**
 * The record separator, and it is CRLF because this file says RFC 4180 (§2.1).
 *
 * ⚠ **It was a bare LF while the type above claimed the standard**, which is the
 * shape this project keeps finding: two statements of one fact, each written by
 * someone who was right about their half. Every reader accepts CRLF — it is what
 * the specification asks for — so making the claim true costs nothing, and the DXF
 * writer next door already argued exactly this about its own line endings.
 *
 * ⚠ **A value containing CRLF is a different thing** and is quoted, so the two
 * cannot be confused: a schedule whose note field held `a\r\nb` was verified to
 * come back as one field through a real RFC 4180 parser.
 */
const RECORD_SEP = "\r\n";

/**
 * The UTF-8 byte-order mark, and it is here because of who OPENS a schedule.
 *
 * ⚠ **The file was correct UTF-8 and still arrived wrong.** A drafter's values
 * carry Ø, °, é and — as a matter of course, and a spreadsheet on Windows that
 * meets a BOM-less file assumes a single-byte code page: `Ø 12 — café` becomes
 * `Ã˜ 12 â€” cafÃ©`. Nothing in the writer is wrong in that story, which is what
 * makes it the class of defect a test cannot hold — the code is reached, the
 * assertions pass, and the ARTEFACT is mojibake on someone's desk.
 *
 * ⚠ **The cost is real and is accepted rather than unnoticed**: a script that
 * reads the file without stripping the mark sees its first column as `﻿Block`.
 * Every CSV library has a way to handle it (`utf-8-sig`, `encoding: 'utf8'` with
 * a strip, a spreadsheet program needs no help at all) and a schedule's usual destination is a
 * spreadsheet, so the mark goes in. **If that trade is ever revisited, the
 * question is which consumer this file is FOR, not whether a BOM is tidy.**
 */
const BOM = "﻿";

export function extractAttributes(
  entities: Iterable<Entity>,
  lookup: (id: string) => BlockDefinition | undefined,
): ExtractResult {
  const rows: ExtractRow[] = [];
  const tags: string[] = [];
  const seenTag = new Set<string>();
  let skipped = 0;

  for (const e of entities) {
    if (e.type !== "blockref") continue;
    const ref = e as BlockRefEntity;
    const def = lookup(ref.definitionId);
    if (!def) continue;
    const asked = attributeDefsOf(def);
    if (!asked.length) {
      skipped++;
      continue;
    }

    const values: Record<string, string> = {};
    for (const a of asked) {
      // The reference's own value, or the definition's default — the same
      // resolution the ONE walk makes when it draws the placeholder, and a
      // constant tag's is the definition's whatever the reference says.
      values[a.tag] = a.mode === "constant" ? a.value : (ref.attributes?.[a.tag] ?? a.value);
      // ⚠ Column order is FIRST APPEARANCE, not alphabetical: a drafter reading
      // a door schedule expects the tags in the order the symbol asks for them,
      // which is the order the definition declares them in.
      if (!seenTag.has(a.tag)) {
        seenTag.add(a.tag);
        tags.push(a.tag);
      }
    }
    rows.push({ block: def.name, handle: ref.id, values });
  }

  const columns = rows.length ? ["Block", "Handle", ...tags] : [];
  const text = rows.length
    ? BOM +
      [
        columns.map(csvField).join(","),
        ...rows.map((r) =>
          [r.block, r.handle, ...tags.map((t) => r.values[t] ?? "")].map(csvField).join(","),
        ),
      ].join(RECORD_SEP) + RECORD_SEP
    : "";

  return { text, columns, rows, skipped };
}

/**
 * One CSV field, quoted when it has to be (RFC 4180).
 *
 * ⚠ **A drafter's attribute value is arbitrary text**, and the three characters
 * that break a CSV are exactly the ones that turn up in it: a comma in "Smith,
 * J.", a quote in a 6" dimension, a newline in a pasted note. Unquoted, each one
 * silently shifts every later column of that row — a schedule that is wrong in a
 * way a spreadsheet opens without complaining.
 */
export function csvField(raw: string): string {
  return /[",\n\r]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}
