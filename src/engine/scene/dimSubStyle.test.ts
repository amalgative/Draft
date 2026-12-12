import { describe, expect, it } from "vitest";
import { defaultDimStyles, resolveDimStyle, type DimStyle } from "./dimStyle";

/**
 * §8.3's SUB-STYLES — per-dimension-type variations within one style.
 *
 * §8.3's own example is the whole feature: "Standard uses arrowheads generally
 * but dots for angular dimensions". This was the section's last `[OPEN]`.
 */
const SHIPPED = defaultDimStyles()[0];

/** Standard, but angular dimensions use dots — §8.3's example, verbatim. */
const withAngularDots = (): DimStyle => ({
  ...SHIPPED,
  subStyles: { angular: { arrow: "dot" } },
});

describe("resolution order — the design", () => {
  it("uses the STYLE where no sub-style applies", () => {
    expect(resolveDimStyle(withAngularDots(), undefined, "linear").arrow).toBe(SHIPPED.arrow);
  });

  it("uses the SUB-STYLE for the type it names", () => {
    expect(resolveDimStyle(withAngularDots(), undefined, "angular").arrow).toBe("dot");
  });

  it("⚠ lets an ENTITY OVERRIDE beat the sub-style", () => {
    // The order that matters: a sub-style says "angular dimensions here use
    // dots", an override says "THIS one uses a tick". If the sub-style won,
    // detaching one dimension would silently fail for exactly the types the
    // style bothered to vary — the cases a drafter is most likely adjusting.
    const out = resolveDimStyle(withAngularDots(), { arrow: "tick" }, "angular");
    expect(out.arrow).toBe("tick");
  });

  it("takes the sub-style's OTHER fields even when an override wins one", () => {
    // ⚠ Two fields, because with one "the override wins" and "the sub-style is
    // discarded entirely" are the same outcome and a mutation could not be told
    // apart. The sub-style's text height must survive an arrow override.
    const style: DimStyle = {
      ...SHIPPED,
      subStyles: { angular: { arrow: "dot", textHeight: 9 } },
    };
    const out = resolveDimStyle(style, { arrow: "tick" }, "angular");
    expect(out.arrow).toBe("tick");
    expect(out.textHeight).toBe(9);
  });

  it("varies ONE type without touching its siblings", () => {
    const style = withAngularDots();
    for (const t of ["linear", "aligned", "radial", "diameter", "ordinate", "leader"] as const) {
      expect(resolveDimStyle(style, undefined, t).arrow).toBe(SHIPPED.arrow);
    }
    expect(resolveDimStyle(style, undefined, "angular").arrow).toBe("dot");
  });
});

describe("what it does NOT change", () => {
  it("is ABSENT by default, so nothing drawn before this exists moves", () => {
    expect(SHIPPED.subStyles).toBeUndefined();
    expect(resolveDimStyle(SHIPPED, undefined, "angular")).toEqual(SHIPPED);
  });

  it("returns the style ITSELF when there is nothing to merge", () => {
    // Identity, not a copy — the cheap path every render takes, and the one a
    // careless rewrite would turn into an allocation per dimension per frame.
    expect(resolveDimStyle(SHIPPED, undefined, "linear")).toBe(SHIPPED);
    expect(resolveDimStyle(SHIPPED)).toBe(SHIPPED);
  });

  it("still applies overrides when no TYPE is given, as it always did", () => {
    // Every caller that does not know the type keeps its old meaning.
    expect(resolveDimStyle(SHIPPED, { arrow: "tick" }).arrow).toBe("tick");
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because the failure is SILENT.** A resolution site that
 * forgets the type resolves the base style and the entity's overrides and skips
 * the sub-style — no error, no wrong type, just a variation that does not appear
 * on that one surface. Four sites exist (the screen, the DXF writer, the plotter
 * and the placement ghost), and "a requirement met on one of its surfaces is a
 * requirement half met" is the trap this project has hit repeatedly.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("every resolution site passes the dimension type", () => {
  it("has no `resolveDimStyle` call that stops at the overrides", () => {
    /**
     * The argument list of one call, by BALANCING PARENS from the opening one.
     *
     * ⚠ A regex stops at the first `)`, which here is the inner
     * `dimStyle(e.styleId)` — so every site read as one argument and every site
     * was an offender. `promptKeywordSweep.test.ts` documents the same lesson
     * for braces, and I met it again rather than reading it first.
     */
    const argsAt = (src: string, from: number): string => {
      let depth = 0;
      for (let i = from; i < src.length; i++) {
        if (src[i] === "(") depth++;
        else if (src[i] === ")") {
          depth--;
          if (depth === 0) return src.slice(from + 1, i);
        }
      }
      return "";
    };

    /** Commas OUTSIDE any nested parens — the real argument separators. */
    const topLevelArgs = (args: string): number => {
      let depth = 0;
      let n = 1;
      for (const c of args) {
        if (c === "(") depth++;
        else if (c === ")") depth--;
        else if (c === "," && depth === 0) n++;
      }
      return args.trim() === "" ? 0 : n;
    };

    const offenders: string[] = [];
    let seen = 0;
    for (const [path, src] of Object.entries(SOURCES)) {
      if (path.includes(".test.")) continue;
      for (const m of src.matchAll(/resolveDimStyle\(/g)) {
        const args = argsAt(src, m.index! + "resolveDimStyle".length);
        // The definition itself is not a call site.
        if (args.includes("style: DimStyle")) continue;
        seen++;
        // Fewer than three arguments means no type reached it. `undefined`
        // counts — the ghost passes it deliberately and still names the type.
        if (topLevelArgs(args) < 3) {
          offenders.push(`${path}: resolveDimStyle(${args.trim().slice(0, 60)})`);
        }
      }
    }
    // Vacuity guard: if this stops matching, it reads as "no offenders" and
    // would pass forever over a file it no longer parses.
    expect(seen, "the sweep matched no call sites — it has stopped working").toBeGreaterThanOrEqual(3);
    expect(offenders).toEqual([]);
  });
});
