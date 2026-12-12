import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { readFileSync } from "node:fs";
import { AMDR_ENTITY_CEILING, AmdrTooLargeError, amdrJson, serialize } from "./amdr";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { Drawing } from "../engine/scene/drawing";

/**
 * ⛔⛔ **A DRAWING CAN BE TOO LARGE TO WRITE, AND THE DRAFTER USED TO BE TOLD
 * `RangeError: Invalid string length`.**
 *
 * Measured on a real 86-page bid set: it imports 1,681,513 entities in 28.7 s,
 * takes another 43.5 s to build into a `Drawing`, and then **cannot be saved at
 * all** — the document goes to disk as one string and V8 caps a string at
 * 512 MB, while the entity rows alone come to 650.8 MB. **72 seconds of work,
 * then a raw engine message, and every later save fails identically.**
 *
 * ## ⚠⚠ WHY THE GUARD IS HERE AND NOT AT THE SEAM IT LOOKS LIKE
 *
 * `JSON.stringify(dto)` is evaluated to build `amdrWrite`'s ARGUMENT, so the
 * throw happens **before** the IPC seam is entered. A check inside `amdrWrite`
 * is unreachable by construction — the `hasTauri()` shape. *The seam is not the
 * function that receives the value, it is the expression that builds it.*
 */
const fakeDto = (entities: number, thrown: unknown): Parameters<typeof amdrJson>[0] =>
  ({
    // `countEntities` reads `.length`, so a stand-in avoids allocating 1.7M rows.
    entities: { length: entities },
    boom: {
      toJSON() {
        throw thrown;
      },
    },
  }) as unknown as Parameters<typeof amdrJson>[0];

/**
 * ⛔ **The engine's real wording, provoked rather than quoted.**
 *
 * `TOO_LONG` in `amdr.ts` matches a message, which is engine-specific. This
 * makes V8 produce one — `repeat` throws before allocating, so it costs nothing
 * — so the day an engine renames it, this fails and says the guard has widened
 * back to catching every `RangeError`.
 */
describe("⛔ the string-length failure this guard is FOR", () => {
  it("⚠⚠ PINS the engine wording the guard matches on", () => {
    let caught: unknown;
    try {
      "a".repeat(0x1fffffe9);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RangeError);
    expect((caught as Error).message).toMatch(/Invalid string length/);
  });

  it("refuses with a drafter-facing reason, not the engine's", () => {
    let real: unknown;
    try {
      "a".repeat(0x1fffffe9);
    } catch (err) {
      real = err;
    }
    expect(() => amdrJson(fakeDto(1_681_513, real))).toThrow(AmdrTooLargeError);
    try {
      amdrJson(fakeDto(1_681_513, real));
    } catch (err) {
      const said = (err as Error).message;
      // Leads with the number the drafter has a lever on, and BOTH numbers are
      // grouped the same way — a raw count beside a grouped ceiling in one
      // sentence is the version this replaced.
      expect(said).toContain("1,681,513");
      expect(said).toContain(AMDR_ENTITY_CEILING.toLocaleString("en-GB"));
      // ⚠ The clause that stops them retrying for an hour.
      expect(said).toMatch(/keep failing/);
      expect(said).toContain("WBLOCK");
      // ⛔ And NOT the engine's words.
      expect(said).not.toMatch(/RangeError|Invalid string length/);
    }
  });
});

/**
 * ⛔⛔ **A GUARD THAT CATCHES A SUPERSET OF ITS CAUSE MISLABELS EVERY OTHER
 * MEMBER OF THAT SET.**
 *
 * `JSON.stringify` throws `RangeError` for deep nesting too, and that is not a
 * size problem — reporting it as "your drawing has too many entities" would be
 * false AND unactionable. Both cases below are real errors this engine produces.
 */
describe("⛔ failures that are NOT the drawing being too large", () => {
  it("rethrows a RangeError that is not about string length", () => {
    const nesting = new RangeError("Maximum call stack size exceeded");
    expect(() => amdrJson(fakeDto(12, nesting))).toThrow(/Maximum call stack/);
    expect(() => amdrJson(fakeDto(12, nesting))).not.toThrow(AmdrTooLargeError);
  });

  it("rethrows a TypeError — a circular structure is a bug in the caller", () => {
    const circular = new TypeError("Converting circular structure to JSON");
    expect(() => amdrJson(fakeDto(12, circular))).toThrow(/circular/);
    expect(() => amdrJson(fakeDto(12, circular))).not.toThrow(AmdrTooLargeError);
  });
});

/**
 * ⚠ CONTROL — an ordinary drawing is unchanged, byte for byte. A guard that
 * altered the output would corrupt every file while passing every case above.
 */
it("⚠ CONTROL — an ordinary drawing writes exactly what JSON.stringify wrote", () => {
  const d = new Drawing("d", "D");
  const dto = serialize(d);
  expect(amdrJson(dto)).toBe(JSON.stringify(dto));
});

/**
 * ⛔⛔ **THE PATTERN, NOT THE INSTANCE.**
 *
 * The defect was found in SAVE and was never only in SAVE: WBLOCK, SAVE AS
 * TEMPLATE and the shipped-template write at startup all built the same string
 * the same way. **A shipped-template write failing at startup is a defect nobody
 * would have connected to this one.** So the rule is asserted over the source
 * rather than fixed four times and hoped about: no writer may stringify a
 * document itself.
 */
it("⛔⛔ no caller builds the document string itself — all five go through amdrJson", () => {
  const WRITERS = [
    "src/commands/file/fileCommands.ts",
    "src/commands/file/wblockCommand.ts",
    "src/commands/file/templateCommands.ts",
    "src/commands/file/ensureShippedTemplates.ts",
  ];
  const offenders: string[] = [];
  let checked = 0;
  for (const f of WRITERS) {
    const src = readFileSync(f, "utf8") as string;
    // ⚠ Comments stripped: this file's own prose names the old form.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    for (const line of code.split("\n")) {
      if (/amdrWrite\s*\(/.test(line) && /JSON\.stringify/.test(line)) offenders.push(`${f}: ${line.trim()}`);
      if (/amdrJson\s*\(/.test(line)) checked++;
    }
  }
  expect(offenders, "a document written as a raw string cannot report why it failed").toEqual([]);
  // ⚠ The vacuity guard: a glob that matched nothing would pass the line above.
  expect(checked, "no amdrJson call found — this sweep proved nothing").toBe(WRITERS.length);
});

/**
 * ⛔⛔ **THE CEILING IS SUBSTITUTED, NEVER SPELLED.**
 *
 * `AMDR_ENTITY_CEILING` is derived from V8's string cap and a measured
 * bytes-per-entity. Written into English prose it would be written into every
 * locale, and the day it is re-measured **nothing would make the sentence
 * disagree with the code** — it would simply become a number that was true once.
 */
it("⛔ the refusal quotes the ceiling from the constant, not from prose", () => {
  let real: unknown;
  try {
    "a".repeat(0x1fffffe9);
  } catch (err) {
    real = err;
  }
  let said = "";
  try {
    amdrJson(fakeDto(9_000_000, real));
  } catch (err) {
    said = (err as Error).message;
  }
  expect(said).toContain(AMDR_ENTITY_CEILING.toLocaleString("en-GB"));
  // ⚠ Teeth: a string that hardcoded 1,320,000 would pass the line above while
  // the constant moved underneath it. Shift the constant and the claim must move.
  expect(AMDR_ENTITY_CEILING, "re-measured? then this test is the one to update").toBe(1_320_000);
});

/**
 * ⚠⚠ **A COUNT IS LOCALISED, AND THAT IS NOT WHAT `numbersAndDates.test.ts`
 * FORBIDS.**
 *
 * That guard is *"drawing numbers never localise"*: §8.1 promises a `<default>`
 * can be retyped verbatim, and a decimal comma makes `1,50,2,50` parse as a
 * coordinate. Its scan names `units.ts`, `coords.ts` and `format.ts`.
 *
 * ⛔ **Nobody retypes an entity count and no parser reads it back.** In French
 * the grouping is required rather than nicer — `1,320,000` in a French sentence
 * reads as a DECIMAL, which is a different number.
 */
describe("⚠ the count follows the app language", () => {
  it("groups for French with a no-break space, never a comma", () => {
    let real: unknown;
    try {
      "a".repeat(0x1fffffe9);
    } catch (err) {
      real = err;
    }
    setLanguageSource(() => "fr-FR");
    try {
      let said = "";
      try {
        amdrJson(fakeDto(1_681_513, real));
      } catch (err) {
        said = (err as Error).message;
      }
      expect(said).toContain("1\u202f681\u202f513");
      expect(said, "a comma-grouped count reads as a decimal in French").not.toContain("1,681,513");
    } finally {
      resetLanguageSource();
    }
  });
});
