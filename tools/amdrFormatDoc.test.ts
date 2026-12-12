import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * ⛔⛔ **`docs/AMDR_FORMAT.md` IS A PUBLIC PROMISE, SO IT IS GATED LIKE ONE.**
 *
 * The document is published under CC0 with an explicit implementation grant:
 * other people's software is meant to read `.amdr` from it. **A specification
 * that drifts from the code is worse than none** — it sends an implementer to
 * write against columns that no longer exist, and they have no way to find out
 * except by their product failing on a customer's file.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE THE COMMAND REGISTER ROTTED THE SAME DAY IT WAS
 * WRITTEN.** That page's gated COUNT stayed correct for days while the sentence
 * explaining it went false — *the arithmetic and the explanation disagreed and
 * only the arithmetic was watched.* A person caught it, not a guard. This file
 * watches the part of the format document that can be mechanically checked, and
 * says plainly at the bottom which part it cannot.
 *
 * ⚠ What is checked: every table, every column name, the two version numbers.
 * Prose is deliberately ungated — a guard that fires on a reword gets switched
 * off, which is the register's rule and it has held.
 */

const at = (p: string): string => readFileSync(resolve(__dirname, "..", p), "utf8");

const DOC = at("docs/AMDR_FORMAT.md");
const RUST = at("src-tauri/src/commands/mod.rs");
const AMDR_TS = at("src/io/amdr.ts");

/**
 * ⚠⚠ **COMMENTS ARE STRIPPED FIRST — AND AS OF 2026-09-09 THAT IS DEFENSIVE
 * RATHER THAN LOAD-BEARING, WHICH A MUTATION IS HOW I FOUND OUT.** Making the
 * block-comment strip inert killed nothing, so I measured: **10 tables with it
 * and 10 without.** The Rust DDL's long comments carry the words `entity`,
 * `branch` and `data`, but none of them carries a `CREATE TABLE … ( … );`, so
 * the scan reads the same either way today.
 *
 * ⛔ **The comment that stood here claimed the strip PREVENTED a defect, and
 * that was a rationale rather than a measurement.** Six instruments in this
 * repository really have been fooled by comments — that is what made the reason
 * sound finished, and it is not evidence about THIS file.
 *
 * ⚠ It stays, because a comment showing an older schema is an ordinary thing to
 * write and would break the scan silently. It is insurance whose premium is one
 * regex, and the control below now watches the block-comment strip SPECIFICALLY
 * so the insurance cannot quietly lapse.
 *
 * ⚠ And this very comment said so with a literal block-comment delimiter in it,
 * which CLOSED THE COMMENT and made the file unparseable. `vitest` reported
 * **"Tests no tests"** rather than a failure — a file that cannot be parsed
 * contributes zero tests, which reads almost exactly like a file that ran.
 */
const stripComments = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");

/** `CREATE TABLE [IF NOT EXISTS] name ( … )` → `{ name: [columns] }`. */
function tablesIn(sql: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const re = /CREATE TABLE(?:\s+IF NOT EXISTS)?\s+(\w+)\s*\(([\s\S]*?)\)\s*;/g;
  for (const m of sql.matchAll(re)) {
    const body = m[2]!;
    const cols: string[] = [];
    let depth = 0;
    let part = "";
    // ⚠ Split on commas at depth 0 only: `CHECK (id = 1)` and
    // `PRIMARY KEY (a, b)` both carry commas that are not column separators.
    for (const ch of body) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        cols.push(part);
        part = "";
      } else part += ch;
    }
    cols.push(part);
    out.set(
      m[1]!,
      cols
        .map((c) => c.trim().split(/\s+/)[0] ?? "")
        .filter((c) => c && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)$/i.test(c)),
    );
  }
  return out;
}

const inCode = tablesIn(stripComments(RUST));
const inDoc = tablesIn(DOC);

describe("⛔⛔ the published .amdr specification describes the schema that exists", () => {
  /**
   * ⚠⚠ **THE CONTROL, and without it every case below passes on an empty map.**
   * A regex that matched nothing would report perfect agreement between two
   * empty sets — the shape that has made four instruments in this repository
   * report green while measuring nothing at all.
   */
  it("⚠⚠ the reader found the schema in BOTH files — or everything below is vacuous", () => {
    expect(inCode.size, "no CREATE TABLE found in the Rust source").toBeGreaterThan(5);
    expect(inDoc.size, "no CREATE TABLE found in the specification").toBeGreaterThan(5);
    expect(
      [...inCode.values()].flat().length,
      "tables were found but no columns — the column splitter is broken",
    ).toBeGreaterThan(20);
  });

  /**
   * ⚠⚠ **EACH ARM OF `stripComments` PROBED SEPARATELY, THROUGH THE FUNCTION.**
   *
   * ⛔ Two earlier versions of this control could not fail. The first asserted
   * only that the function shortened `RUST` — which passed with the block arm
   * deleted, because the line arm still fired: *a control over two mechanisms
   * that watches their SUM cannot see one of them die.* The second computed the
   * block-strip with its own inline copy of the regex and asserted on that —
   * so it tested a DUPLICATE of the subject and the real function could be
   * gutted underneath it.
   *
   * ⚠ The fix is a fixture that only one arm can remove, fed to the real
   * function. A mutation kills it now; neither predecessor noticed.
   */
  it("⚠⚠ the BLOCK-comment arm removes DDL, and the LINE arm does too", () => {
    expect(
      stripComments("A /" + "* CREATE TABLE ghost (id TEXT); *" + "/ B"),
      "the block-comment arm is inert — a commented-out schema would be scanned as real",
    ).not.toContain("ghost");
    expect(
      stripComments("A\n  // CREATE TABLE wraith (id TEXT);\nB"),
      "the line-comment arm is inert",
    ).not.toContain("wraith");
  });

  it("⛔⛔ every table in the code is documented", () => {
    const missing = [...inCode.keys()].filter((t) => !inDoc.has(t));
    expect(missing, "these tables exist and the published spec does not mention them").toEqual([]);
  });

  it("⛔⛔ and the spec invents no table that does not exist", () => {
    const invented = [...inDoc.keys()].filter((t) => !inCode.has(t));
    expect(invented, "the spec documents tables no build writes").toEqual([]);
  });

  it("⛔⛔ every documented table has exactly the columns the code declares", () => {
    const wrong: string[] = [];
    for (const [table, cols] of inCode) {
      const doc = inDoc.get(table);
      if (!doc) continue; // named by the case above
      if (JSON.stringify(doc) !== JSON.stringify(cols)) {
        wrong.push(`${table}: spec ${JSON.stringify(doc)} vs code ${JSON.stringify(cols)}`);
      }
    }
    expect(wrong, "a published column list disagrees with the schema").toEqual([]);
  });

  /**
   * ⛔⛔ **THE TWO VERSION NUMBERS ARE INDEPENDENT AND THE SPEC SAYS SO**, which
   * makes both of them claims. `AMDR_SCHEMA` is the container's; `SCHEMA_VERSION`
   * is the document's, and it moved 2 → 3 four days before this file was written.
   */
  it("⛔⛔ the container version in the spec is the one the writer stamps", () => {
    const code = /const AMDR_SCHEMA: i64 = (\d+);/.exec(RUST)?.[1];
    expect(code, "AMDR_SCHEMA was not found — the guard cannot see its subject").toBeTruthy();
    expect(
      DOC,
      `the spec's container version disagrees with AMDR_SCHEMA = ${code}`,
    ).toContain(`**Version ${code} of the container.`);
  });

  it("⛔⛔ the document format version in the spec is the one this build writes", () => {
    const code = /export const SCHEMA_VERSION = (\d+);/.exec(AMDR_TS)?.[1];
    expect(code, "SCHEMA_VERSION was not found — the guard cannot see its subject").toBeTruthy();
    expect(
      DOC,
      `the spec's document format version disagrees with SCHEMA_VERSION = ${code}`,
    ).toContain(`Document format ${code}.**`);
  });

  /**
   * ⚠⚠ **WHAT THIS GUARD CANNOT SEE, stated rather than implied.**
   *
   * - **Column TYPES and constraints.** Only names are compared. A column
   *   changing `TEXT` to `INTEGER` passes here and breaks every implementer.
   * - **Encodings.** That `version` is a decimal string while `name` is raw
   *   text is the easiest thing in the format to get wrong, and it lives in a
   *   prose table nothing checks.
   * - **The precedence rule** — rows win over the `doc` blob — is prose.
   * - **`entity.data`**, deliberately: the spec declares it unspecified.
   *
   * ⚠ This list is itself a claim and will go stale. See the register's own
   * lesson: a guard's stated limits rot exactly like any other prose.
   */
  it("⚠ the spec still declares the entity payload UNSPECIFIED", () => {
    // ⛔ If this ever fails it is good news and this file needs extending —
    // the payload having been specified is the one change that makes the
    // "what this cannot see" note above dangerously wrong rather than merely
    // incomplete.
    expect(
      DOC,
      "the entity payload appears to have been specified — extend this guard to cover it",
    ).toContain("**Not specified. Unstable.**");
  });
});
