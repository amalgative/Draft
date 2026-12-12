import { describe, expect, it } from "vitest";
import { evaluateExpression, evaluateFormula, isBareName, isFormula, parseExpression } from "./formula";
import { INCHES_PER_FOOT, parseLength } from "./units";

/**
 * The calculator in a length field (`MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) §11.1).
 *
 * ⚠⚠ **The tests that matter here are not the arithmetic ones.** Any evaluator
 * gets `=1+2` right. What this file is actually for is the three places where
 * being correct looks wrong:
 *
 *   1. `14-1/2` and `=14-1/2` give DIFFERENT answers, and both are right.
 *   2. Every failure is `null` — not a throw, not `Infinity`, not `NaN`.
 *   3. The recursion is bounded, because the input is a text field.
 */

describe("⚠⚠ the leading `=` is the whole safety argument", () => {
  /**
   * ⚠⚠⚠ **THE PAIR THIS FEATURE EXISTS TO NOT BREAK.**
   *
   * `units.ts` reads the hyphen in `14-1/2` as the separator a drafter writes
   * between a whole number and its fraction — fourteen and a half. Arithmetic
   * reads it as a minus — 13.5. Nothing can tell which was meant, so the `=`
   * decides, and this is the one case where the two languages collide on
   * characters a drafter really types.
   */
  it("⛔ `14-1/2` is 14.5 and `=14-1/2` is 13.5 — the same eight characters", () => {
    expect(parseLength("14-1/2")).toBe(14.5);
    expect(evaluateFormula("=14-1/2")).toBe(13.5);
  });

  it("⛔ without an `=` this module answers NOTHING, however arithmetic it looks", () => {
    for (const s of ["1200/3", "1+2", "(1+2)*3", "2*3", "-5", ""]) {
      expect(evaluateFormula(s), `${s} was evaluated without an =`).toBeNull();
    }
  });

  it("⚠ `isFormula` asks the question the call site branches on", () => {
    expect(isFormula("=1+1")).toBe(true);
    expect(isFormula("  =1+1")).toBe(true);
    // ⚠ It reports the ASKING, not the answering. A malformed formula still
    // says true, which is what keeps the call site from falling back.
    expect(isFormula("=")).toBe(true);
    expect(isFormula("=nonsense")).toBe(true);
    expect(isFormula("1+1")).toBe(false);
    expect(isFormula("14-1/2")).toBe(false);
  });
});

describe("arithmetic", () => {
  it("the headline case", () => {
    expect(evaluateFormula("=1200/3")).toBe(400);
  });

  it("precedence and brackets", () => {
    expect(evaluateFormula("=1+2*3")).toBe(7);
    expect(evaluateFormula("=(1+2)*3")).toBe(9);
    expect(evaluateFormula("=2*(3+(4-1))")).toBe(12);
    expect(evaluateFormula("=100/4/5")).toBe(5);
    expect(evaluateFormula("=10-3-2")).toBe(5);
  });

  it("signs, including a chain of them", () => {
    expect(evaluateFormula("=-5")).toBe(-5);
    expect(evaluateFormula("=+5")).toBe(5);
    expect(evaluateFormula("=3*-2")).toBe(-6);
    expect(evaluateFormula("=--5")).toBe(5);
    expect(evaluateFormula("=1- -2")).toBe(3);
  });

  it("whitespace is not syntax", () => {
    expect(evaluateFormula("=  1200 / 3  ")).toBe(400);
    expect(evaluateFormula("=\t2\t*\t3")).toBe(6);
  });

  it("decimals and exponent form, which survey-scale numbers get typed in", () => {
    expect(evaluateFormula("=1.5*2")).toBe(3);
    expect(evaluateFormula("=.5+.5")).toBe(1);
    expect(evaluateFormula("=1.2e3")).toBe(1200);
    expect(evaluateFormula("=2e-2*100")).toBeCloseTo(2, 10);
  });
});

describe("the foot and inch marks", () => {
  it("⚠ postfix on a primary, so `=10'/3` is forty", () => {
    expect(evaluateFormula("=10'/3")).toBe(40);
    expect(evaluateFormula("=(10+2)'")).toBe(144);
    expect(evaluateFormula("=10'+6\"")).toBe(126);
    expect(evaluateFormula('=6"')).toBe(6);
  });

  /**
   * ⚠ The one that stops 12 being restated. If `units.ts` ever stops assuming
   * one drawing unit is one inch, this fails here rather than in a drawing.
   */
  it("⛔ agrees with `parseLength` about what a foot is, by asking BOTH", () => {
    expect(evaluateFormula("=3'")).toBe(parseLength("3'"));
    expect(evaluateFormula("=3'")).toBe(3 * INCHES_PER_FOOT);
  });

  it("⚠ no implicit addition — `=10'6\"` is refused rather than guessed", () => {
    // `10'6"` IS a length; it is just not a formula. Without an `=` it still
    // reads exactly as it always did, which is the point.
    expect(evaluateFormula("=10'6\"")).toBeNull();
    expect(parseLength("10'6\"")).toBe(126);
  });

  it("typographic marks, because a paste from a word processor carries them", () => {
    expect(evaluateFormula("=10′")).toBe(120);
    expect(evaluateFormula("=6″")).toBe(6);
    expect(evaluateFormula("=6''")).toBe(6);
  });
});

describe("⛔ every failure is null — not a throw, not Infinity, not NaN", () => {
  it("division by zero", () => {
    expect(evaluateFormula("=1/0")).toBeNull();
    expect(evaluateFormula("=1/0*0")).toBeNull();
    expect(evaluateFormula("=5/(3-3)")).toBeNull();
    expect(evaluateFormula("=0/0")).toBeNull();
  });

  /**
   * ⚠⚠⚠ **THE ONLY CASE THE EXIT CHECK CANNOT SEE, and this test exists
   * because deleting the guard it defends left every other test GREEN.**
   *
   * `Number.isFinite` at the end catches Infinity and NaN, and those propagate
   * through `+`, `-` and `*`. They do not propagate through DIVISION BY them:
   * `1 / Infinity` is 0. A finite, ordinary-looking zero — a coordinate at the
   * origin — from an expression that has no answer.
   *
   * ⚠ Written as `1/(1/0)` and as an overflow so the guard is pinned by two
   * different routes to the same Infinity, not by one spelling of it.
   */
  it("⛔ DIVIDING BY an overflow answers 0, and an EXIT finite-check cannot tell", () => {
    expect(evaluateFormula("=1/(1/0)")).toBeNull();
    expect(evaluateFormula("=5/(1e308*10)")).toBeNull();
    // ⚠ The control, and the whole reason the check moved from the exit to
    // every step: both of these are finite, so nothing at the end can object.
    expect(1 / (1 / 0)).toBe(0);
    expect(Number.isFinite(1 / (1 / 0))).toBe(true);
    expect(Number.isFinite(5 / (1e308 * 10))).toBe(true);
  });

  /**
   * ⚠⚠ **ONE CASE PER OPERATOR, because a check on three of the four is not a
   * check.** Every one of these was written by deleting `keep` from exactly one
   * operator and finding the suite still green:
   *
   * | operator | how it makes an Infinity | the divisor that hides it |
   * |---|---|---|
   * | `*` | `1e308*10` | `=5/(1e308*10)` |
   * | `+` | `1e308+1e308` | `=1/(1e308+1e308)` |
   * | `-` | `1e308--1e308` | `=1/(1e308--1e308)` |
   * | `'` | `1e308'` | `=1/(1e308')` |
   *
   * ⚠ `-` needs the double sign to reach an overflow at all: subtraction of two
   * positives shrinks. Written that way rather than dropped, because "minus
   * cannot overflow" is the kind of true-sounding claim this file has already
   * been wrong about once.
   */
  it("⛔ EVERY operator that can reach Infinity is checked where it does", () => {
    expect(evaluateFormula("=5/(1e308*10)")).toBeNull();
    expect(evaluateFormula("=1/(1e308+1e308)")).toBeNull();
    expect(evaluateFormula("=1/(1e308--1e308)")).toBeNull();
    expect(evaluateFormula("=1/(1e308')")).toBeNull();
    expect(evaluateFormula("=1e308'")).toBeNull();
    // The controls: each really is an Infinity, and each really does divide
    // back down to a finite number.
    expect(1e308 + 1e308).toBe(Number.POSITIVE_INFINITY);
    expect(1e308 - -1e308).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isFinite(1 / (1e308 + 1e308))).toBe(true);
  });

  it("overflow to Infinity", () => {
    expect(evaluateFormula("=1e308*10")).toBeNull();
    expect(evaluateFormula("=1e308+1e308")).toBeNull();
  });

  it("malformed input", () => {
    for (const s of [
      "=",
      "=  ",
      "=2+",
      "=*2",
      "=()",
      "=(1+2",
      "=(1+2))",
      "=1 2",
      "=2e",
      "=1.2.3",
      "=abc",
      "=$",
      "=1,2",
      "='",
      "=2''''",
    ]) {
      expect(evaluateFormula(s), `${s} was accepted`).toBeNull();
    }
  });

  /**
   * ⚠⚠ **The recursion is the only unbounded thing in here, and the input is a
   * text field.** Both brackets and unary signs recurse; a loop would not.
   */
  it("⛔ deep nesting is refused rather than blowing the stack", () => {
    const deepBrackets = `=${"(".repeat(50_000)}1${")".repeat(50_000)}`;
    const deepSigns = `=${"-".repeat(50_000)}1`;
    expect(() => evaluateFormula(deepBrackets)).not.toThrow();
    expect(() => evaluateFormula(deepSigns)).not.toThrow();
    expect(evaluateFormula(deepBrackets)).toBeNull();
    expect(evaluateFormula(deepSigns)).toBeNull();
    // ⚠ And the cap is above anything a person types, not just above zero.
    expect(evaluateFormula(`=${"(".repeat(12)}7${")".repeat(12)}`)).toBe(7);
    expect(evaluateFormula(`=${"-".repeat(12)}7`)).toBe(7);
  });

  it("⚠ nothing a text field can hold makes it throw", () => {
    // Deterministic rather than random: a fuzz that varies per run reports a
    // different failure each time and cannot be reproduced from the output.
    const alphabet = "=+-*/()'\"0123456789. eE,x\t";
    for (let seed = 1; seed <= 400; seed++) {
      let s = "";
      let n = seed;
      const len = 1 + (seed % 17);
      for (let k = 0; k < len; k++) {
        n = (n * 1103515245 + 12345) & 0x7fffffff;
        s += alphabet[n % alphabet.length];
      }
      expect(() => evaluateFormula(s), `threw on ${JSON.stringify(s)}`).not.toThrow();
      const v = evaluateFormula(s);
      expect(v === null || Number.isFinite(v), `${JSON.stringify(s)} gave ${v}`).toBe(true);
    }
  });
});

/* ── The second door: names (`.amsys` §3.1's parameter formula) ─────────── */

const vars: Record<string, number> = { opening: 40, frame: 3, "n8.value": 40, Épaisseur: 2, "Door width": 36 };
const lookup = (n: string): number | undefined => vars[n];
const named = (body: string): number | null => {
  const p = parseExpression(body);
  return p ? evaluateExpression(p, lookup) : null;
};

describe("⚠⚠ names come ONLY through the door that asks for them", () => {
  it("⛔ `=opening*2` at a PROMPT is still null — the first door never learned names", () => {
    for (const s of ["=opening*2", "=n8.value", "=[Door width]", "=2e"]) {
      expect(evaluateFormula(s), s).toBeNull();
    }
  });

  it("the named door evaluates the same arithmetic the same way", () => {
    // ⚠ The pair the whole module exists for, through the second door too.
    expect(named("14-1/2")).toBe(13.5);
    expect(named("(10+2)'")).toBe(144);
    expect(named("1/(1/0)")).toBeNull();
    expect(named("5/(1e308*10)")).toBeNull();
  });
});

describe("a formula that NAMES things", () => {
  it("reads bare names, ids with a dot, Unicode names and bracketed names with spaces", () => {
    expect(named("opening + 2*frame")).toBe(46);
    expect(named("n8.value - 1")).toBe(39);
    expect(named("Épaisseur * 3")).toBe(6);
    expect(named("[Door width] / 2")).toBe(18);
    expect(named("[ Door width ]")).toBe(36);
  });

  it("lists every name with its SPAN, so a caller can rewrite it in place", () => {
    const p = parseExpression("opening + 2*[Door width]")!;
    expect(p.names.map((n) => [n.text, p.source.slice(n.start, n.end)])).toEqual([
      ["opening", "opening"],
      ["Door width", "[Door width]"],
    ]);
  });

  it("⚠ a name with no value is null — never zero", () => {
    expect(named("opening + trim")).toBeNull();
    expect(parseExpression("opening + trim")!.names.map((n) => n.text)).toEqual(["opening", "trim"]);
  });

  it("⚠ a name whose value is not finite is refused where it is read", () => {
    const p = parseExpression("1/x")!;
    expect(evaluateExpression(p, () => Infinity)).toBeNull();
    expect(evaluateExpression(p, () => NaN)).toBeNull();
  });

  it("⚠ a name takes NO foot mark, and juxtaposition is still not an operator", () => {
    for (const s of ["opening'", "opening frame", "2opening", "2e", "[unclosed", "[]", "opening +"]) {
      expect(parseExpression(s), s).toBeNull();
    }
  });

  it("says whether marks were used — only a length's formula may", () => {
    expect(parseExpression("opening + 1'")!.marks).toBe(true);
    expect(parseExpression('opening + 6"')!.marks).toBe(true);
    expect(parseExpression("opening + 1")!.marks).toBe(false);
    expect(named("opening + 1'")).toBe(52);
  });

  it("⚠ a run of ten thousand terms is a WIDE tree, not a deep one — no stack to blow", () => {
    const body = Array.from({ length: 10_000 }, () => "opening").join("+");
    expect(named(body)).toBe(400_000);
  });

  it("⚠ nesting is still bounded by the same depth cap", () => {
    expect(parseExpression("(".repeat(40) + "opening" + ")".repeat(40))).toBeNull();
    expect(named("(".repeat(10) + "opening" + ")".repeat(10))).toBe(40);
  });

  it("`isBareName` says when a name needs brackets to be typed back", () => {
    expect(isBareName("Opening")).toBe(true);
    expect(isBareName("n8.value")).toBe(true);
    expect(isBareName("Épaisseur")).toBe(true);
    expect(isBareName("Door width")).toBe(false);
    expect(isBareName("2x")).toBe(false);
    expect(isBareName("")).toBe(false);
  });
});
