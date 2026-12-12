import { describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { codeWithoutComments } from "./sourceScan";

/**
 * ⛔⛔ **A MESSAGE'S `{placeholders}` AND THE PARAMETERS ITS CALLER PASSES.**
 *
 * 878 catalogue keys carry a placeholder and 1028 call sites pass parameters,
 * and until 2026-09-03 **nothing compared them.** Draft's other i18n guards ask
 * different questions: that every key resolves, that every translation exists,
 * that no prose is hardcoded. None of them can see that a message asks for
 * `{count}` where the call passes `n` — which renders **literal braces** to a
 * drafter, in every language, and reads as a rendering glitch rather than a
 * missing translation. No proofread catches it, because the catalogue and the
 * call site are correct on their own and wrong only together.
 *
 * ⚠ The idea is the geometry-kernel session's, which checks its own refusals by
 * triggering each one for real. Draft's version is static — it reads the source
 * — because Draft's messages come from a thousand call sites rather than
 * forty-four, and most cannot be triggered from a test.
 *
 * **What it found on the first run**, both confirmed by rendering:
 * - `plotModel.rangeOutside` rendered *"outside the {total} sheet there is"* on
 *   the plot dialog. `tPlural` injects only `count`, and the sentence named
 *   `{total}`.
 * - `layer.refuse.noSuchLayer` said only *"No such layer."* while FOUR callers
 *   passed a `name` it never used — and a fifth passed nothing at all, so the
 *   obvious repair would itself have shipped braces from that site.
 */

const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** `{name}` — the parameters a message asks for. */
const wants = (text: string): Set<string> =>
  new Set([...text.matchAll(/\{([A-Za-z][\w]*)\}/g)].map((m) => m[1]));

/** The `{...}` starting at `i`, brace-matched and string-aware. */
function objectAt(src: string, i: number): string | null {
  if (src[i] !== "{") return null;
  let depth = 0;
  let quote: string | null = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === "\\") j++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(i, j + 1);
  }
  return null;
}

/**
 * Top-level property names of an object literal, or `null` when the shape
 * cannot be read — a spread, or a computed key.
 *
 * ⚠⚠ `null` means **UNKNOWN, not empty**, and conflating the two is how the
 * first draft of this guard produced a false positive: `t("inquiry.echo.dist",
 * values)` passes a VARIABLE, and reading that as "passes nothing" accused a
 * correct call site of dropping four parameters. A guard that cannot see
 * something must say so rather than assume the worst.
 */
function propertyNames(objectText: string): string[] | null {
  const inner = objectText.slice(1, -1);
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let buf = "";
  for (const c of inner) {
    if (quote) {
      buf += c;
      if (c === "\\") continue;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; buf += c; continue; }
    if ("{[(".includes(c)) depth++;
    else if ("}])".includes(c)) depth--;
    if (c === "," && depth === 0) { parts.push(buf); buf = ""; continue; }
    buf += c;
  }
  parts.push(buf);

  const names: string[] = [];
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    if (p.startsWith("...")) return null;
    const m =
      /^([A-Za-z_$][\w$]*)\s*:/.exec(p) ??
      /^"([^"]+)"\s*:/.exec(p) ??
      /^([A-Za-z_$][\w$]*)\s*$/.exec(p);
    if (!m) return null;
    names.push(m[1]);
  }
  return names;
}

interface Site {
  path: string;
  line: number;
  keys: string[];
  params: Set<string> | null;
}

function sites(): Site[] {
  const out: Site[] = [];
  const call = /\b(tPlural|t)\(\s*"([A-Za-z0-9._]+)"\s*,?/g;
  for (const [rawPath, raw] of Object.entries(SOURCES)) {
    if (/\.test\.tsx?$/.test(rawPath)) continue;
    const path = rawPath.replace(/^\.\.\//, "src/");
    const src = codeWithoutComments(raw);
    for (const m of [...src.matchAll(call)]) {
      const [, fn, key] = m;
      let j = m.index! + m[0].length;
      const params = new Set<string>();
      if (fn === "tPlural") {
        // Step over the count argument to reach the params object.
        let depth = 0;
        let quote: string | null = null;
        while (j < src.length) {
          const c = src[j];
          if (quote) {
            if (c === "\\") j += 2;
            else { if (c === quote) quote = null; j++; }
            continue;
          }
          if (c === '"' || c === "'" || c === "`") { quote = c; j++; continue; }
          if ("{[(".includes(c)) depth++;
          else if ("}])".includes(c)) { if (depth === 0) break; depth--; }
          else if (c === "," && depth === 0) { j++; break; }
          j++;
        }
        // ⚠ `tPlural` injects `count` and NOTHING else — see `t.ts`. A sentence
        // naming the number anything but `{count}` must be passed it as well.
        params.add("count");
      }
      while (j < src.length && /\s/.test(src[j])) j++;
      let known = true;
      if (src[j] === "{") {
        const obj = objectAt(src, j);
        const names = obj && propertyNames(obj);
        if (names === null) known = false;
        else for (const n of names) params.add(n);
      } else if (src[j] && src[j] !== ")") {
        // A variable, a call, a conditional — real parameters this cannot read.
        known = false;
      }
      out.push({
        path,
        line: src.slice(0, m.index!).split("\n").length,
        keys: fn === "t" ? [key] : [`${key}.one`, `${key}.other`],
        params: known ? params : null,
      });
    }
  }
  return out;
}

/**
 * ⚠ Call sites whose parameters this guard cannot read, listed rather than
 * silently skipped. **A guard's blind spot is part of its result**, and a
 * number that can only go up is the kind that rots quietly.
 */
const UNREADABLE_CEILING = 8;

/**
 * A message that ignores a parameter its caller passes. Not a rendering fault,
 * so these are listed with reasons rather than failed — but each one is a
 * caller believing something the message does not do.
 */
const UNUSED_BY_DESIGN = new Map([
  // The singular says "1 day" in words, so it has no `{days}` to fill. The
  // caller passes it for the `.other` form, which does.
  ["license.expiresInDays.one:days", "the singular writes the number out"],
  ["license.expiresInLabel.one:days", "the singular writes the number out"],
  ["plotModel.rangeOutside.one:total", "passed for `.other`; the singular still needs it"],
]);

describe("⛔ every message gets the parameters it asks for", () => {
  const all = sites();

  it("⚠⚠ the scan really finds call sites — otherwise this passes on nothing", () => {
    expect(all.length).toBeGreaterThan(800);
    expect(all.some((s) => s.keys[0].includes("."))).toBe(true);
    // And it reads BOTH call shapes.
    expect(all.some((s) => s.keys.length === 2)).toBe(true);
  });

  it("⚠ the shapes it cannot read are counted, not ignored", () => {
    const blind = all.filter((s) => s.params === null);
    expect(
      blind.length,
      `sites whose parameters cannot be read statically: ${JSON.stringify(blind.slice(0, 12).map((s) => `${s.path}:${s.line}`))}`,
    ).toBeLessThanOrEqual(UNREADABLE_CEILING);
  });

  it("⛔ no message renders a placeholder nobody fills", () => {
    const bad: string[] = [];
    for (const s of all) {
      if (!s.params) continue;
      for (const key of s.keys) {
        const text = (CATALOG as Record<string, string>)[key];
        if (text === undefined) continue;
        for (const w of wants(text)) {
          if (!s.params.has(w)) bad.push(`${s.path}:${s.line}  ${key} needs {${w}}`);
        }
      }
    }
    expect(
      [...new Set(bad)].sort(),
      "these render literal braces to a drafter — pass the parameter, or rename it in the catalogue",
    ).toEqual([]);
  });

  it("⚠ no caller passes a parameter the message ignores", () => {
    const bad: string[] = [];
    for (const s of all) {
      if (!s.params) continue;
      for (const key of s.keys) {
        const text = (CATALOG as Record<string, string>)[key];
        if (text === undefined) continue;
        const want = wants(text);
        for (const p of s.params) {
          if (p === "count" || want.has(p)) continue;
          if (UNUSED_BY_DESIGN.has(`${key}:${p}`)) continue;
          bad.push(`${s.path}:${s.line}  ${key} ignores ${p}`);
        }
      }
    }
    expect(
      [...new Set(bad)].sort(),
      "the caller believes this message says something it does not — use the parameter or stop passing it",
    ).toEqual([]);
  });
});
