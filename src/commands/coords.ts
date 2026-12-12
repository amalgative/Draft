import { evaluateFormula, isFormula } from "../engine/units/formula";
import { parseAngle, parseLength } from "../engine/units/units";
import type { Point } from "../engine/viewport/camera";

/**
 * Coordinate and distance parsing for the command line (spec.md §1.1).
 *
 * Every point prompt accepts these interchangeably:
 *   10,20     absolute — from the world origin
 *   @5,5      relative — from the previous point
 *   @10<45    polar    — distance and angle from the previous point
 *   24        direct distance — along the currently locked//pointing vector
 *
 * Angles are degrees, 0° = East, CCW positive (spec.md §1.3).
 */
export type ParsedInput =
  | { kind: "absolute"; point: Point; z?: number }
  | { kind: "relative"; dx: number; dy: number; dz?: number }
  | { kind: "polar"; distance: number; angleRad: number; dz?: number }
  /** §16.2's spherical form: a distance, a bearing, and an angle off the plane. */
  | { kind: "spherical"; distance: number; angleRad: number; elevationRad: number }
  | { kind: "distance"; value: number }
  /**
   * §1.1's ANGLE OVERRIDE: a bare `<45` locks the direction for the next point,
   * and the distance arrives separately — either typed or pointed at.
   *
   * ⚠ It is not a point and `resolvePoint` returns null for it. The session
   * holds it as state across the next input, which is the whole difference
   * between this and `@10<45`: the polar form answers the prompt, this one
   * changes what the prompt will accept.
   */
  | { kind: "anglelock"; angleRad: number }
  | { kind: "none" };

/**
 * Every numeric component goes through the unit parser, so the full input syntax
 * of spec.md §8.1 works at every prompt — `1\'2-3/4",0` is a coordinate and
 * `14 1/2` is a distance. It is deliberately strict about what it accepts:
 * `Number()` would take "", "0x10" and "Infinity", any of which would silently
 * become a coordinate at some absurd place.
 *
 * ## ⚠⚠ ...OR through the CALCULATOR, when and only when it starts with `=`
 *
 * `=1200/3` is four hundred, at every prompt this function feeds — so it works
 * per COMPONENT (`=1200/3,=50*2` is a point) and on the distance side of the
 * polar form (`@=10*2<45`). The angle side is `parseAngle` and is deliberately
 * NOT wired to it; `formula.ts` explains why, and it is about the `\'` mark
 * meaning minutes there and feet here.
 *
 * ⚠⚠⚠ **The two parsers are chosen by the leading `=`, never by falling
 * back from one to the other.** They disagree about the same characters on
 * purpose: `14-1/2` is fourteen and a half to `parseLength` and 13.5 to the
 * calculator, because a hyphen is a fraction separator in one language and a
 * minus sign in the other. A fallback would silently pick the winner. This
 * branch makes the drafter pick, and they pick by typing `=` or not.
 *
 * ⚠⚠ `isFormula` is asked FIRST rather than `evaluateFormula(s) ?? parseLength(s)`,
 * and **that choice is not testable — it was checked.** Rewriting this line as
 * the fallback leaves the whole suite green, because the two cannot differ while
 * `parseLength` refuses a leading `=`: the fallback's second arm only ever sees
 * a string the first arm already declined. The branch is here for what it says
 * to a reader, which is a real reason and not a behavioural one, and
 * `coordsFormula.test.ts` guards the invariant underneath it instead of
 * pretending to guard this.
 */
const num = (s: string): number | null => (isFormula(s) ? evaluateFormula(s) : parseLength(s));

/**
 * Classify a raw command-line string as coordinate input.
 *
 * Returns `none` for anything that is not coordinate-shaped — the caller then
 * treats it as a keyword or a command name. This function never throws and never
 * guesses: an unparseable string is `none`, not a coordinate at the origin.
 */
export function parseInput(raw: string): ParsedInput {
  const s = raw.trim();
  if (!s) return { kind: "none" };

  if (s.startsWith("@")) {
    const body = s.slice(1);
    const lt = body.indexOf("<");
    if (lt >= 0) {
      const d = num(body.slice(0, lt));
      const rest = body.slice(lt + 1);
      if (d === null) return { kind: "none" };

      // SPHERICAL, `@10<45<30` — a second angle, measured OFF the plane rather
      // than in it (§16.2). Checked before the cylindrical form because both
      // have something after the bearing and only the separator tells them
      // apart.
      const lt2 = rest.indexOf("<");
      if (lt2 >= 0) {
        const a = parseAngle(rest.slice(0, lt2));
        const e = parseAngle(rest.slice(lt2 + 1));
        if (a === null || e === null) return { kind: "none" };
        return { kind: "spherical", distance: d, angleRad: a, elevationRad: e };
      }

      // CYLINDRICAL, `@10<45,3` — a polar step in the plane, then a rise.
      const comma = rest.indexOf(",");
      if (comma >= 0) {
        const a = parseAngle(rest.slice(0, comma));
        const dz = num(rest.slice(comma + 1));
        if (a === null || dz === null) return { kind: "none" };
        return { kind: "polar", distance: d, angleRad: a, dz };
      }

      // The angle side takes the full angle syntax too, so `@10<45d30\'` works.
      const a = parseAngle(rest);
      if (a === null) return { kind: "none" };
      return { kind: "polar", distance: d, angleRad: a };
    }
    const parts = body.split(",");
    if (parts.length !== 2 && parts.length !== 3) return { kind: "none" };
    const dx = num(parts[0]);
    const dy = num(parts[1]);
    if (dx === null || dy === null) return { kind: "none" };
    if (parts.length === 2) return { kind: "relative", dx, dy };
    const dz = num(parts[2]);
    return dz === null ? { kind: "none" } : { kind: "relative", dx, dy, dz };
  }

  /**
   * Bare `<45` — the ANGLE OVERRIDE, §1.1.
   *
   * ⚠⚠ **This comment used to say "not handled here" and nothing handled it
   * anywhere.** It read as though the lock lived in the session; grepping the
   * whole of `src/` for a leading `<` found only this line, so typing `<45` at
   * a point prompt fell through to being treated as a command name. Built
   * 2026-08-19 — the sentence was the only part that existed.
   *
   * ⚠ The angle takes the full §8.1 syntax (`<45d30'`, `<1.57r`), so it is the
   * same parser the polar form's angle side uses rather than a bare number.
   */
  if (s.startsWith("<")) {
    const a = parseAngle(s.slice(1));
    return a === null ? { kind: "none" } : { kind: "anglelock", angleRad: a };
  }

  const parts = s.split(",");
  if (parts.length === 2 || parts.length === 3) {
    const x = num(parts[0]);
    const y = num(parts[1]);
    if (x === null || y === null) return { kind: "none" };
    if (parts.length === 2) return { kind: "absolute", point: { x, y } };
    const z = num(parts[2]);
    return z === null ? { kind: "none" } : { kind: "absolute", point: { x, y }, z };
  }

  const v = num(s);
  if (v !== null) return { kind: "distance", value: v };

  return { kind: "none" };
}

/**
 * A resolved point, and how far off the construction plane it is.
 *
 * `z` ABSENT means the input did not say — §16.2's rule is that an omitted Z is
 * the current elevation, and leaving it undefined here is what lets the caller
 * apply that rather than this module guessing at a setting it cannot see.
 */
export interface ResolvedPoint {
  point: Point;
  z?: number;
}

/**
 * Resolve parsed input to a world point.
 *
 * `base` is the previous point (required by relative, polar and direct-distance
 * forms). `direction` is the current cursor direction from `base`, used only by
 * direct distance — the user types a length and the vector comes from where the
 * cursor or the ortho/polar lock is pointing. `baseZ` is the height the relative
 * forms measure their rise FROM.
 *
 * Returns null when the input cannot become a point in this context, e.g. a
 * relative coordinate with no base point yet.
 */
export function resolvePoint(
  parsed: ParsedInput,
  base: Point | null,
  direction: Point | null,
  baseZ = 0,
): ResolvedPoint | null {
  switch (parsed.kind) {
    case "absolute":
      return { point: parsed.point, z: parsed.z };
    case "relative":
      return base
        ? {
            point: { x: base.x + parsed.dx, y: base.y + parsed.dy },
            z: parsed.dz === undefined ? undefined : baseZ + parsed.dz,
          }
        : null;
    case "polar": {
      if (!base) return null;
      const a = parsed.angleRad;
      return {
        point: {
          x: base.x + parsed.distance * Math.cos(a),
          y: base.y + parsed.distance * Math.sin(a),
        },
        z: parsed.dz === undefined ? undefined : baseZ + parsed.dz,
      };
    }
    case "spherical": {
      if (!base) return null;
      // The distance is the SLANT length, so the step in the plane is shortened
      // by the elevation — `@10<45<30` reaches 8.66 across and 5 up, not 10 and
      // 5. Reading it as a plan distance would put the point somewhere the
      // drafter did not ask for and make the form useless for a slope.
      const flat = parsed.distance * Math.cos(parsed.elevationRad);
      return {
        point: {
          x: base.x + flat * Math.cos(parsed.angleRad),
          y: base.y + flat * Math.sin(parsed.angleRad),
        },
        z: baseZ + parsed.distance * Math.sin(parsed.elevationRad),
      };
    }
    case "distance": {
      if (!base || !direction) return null;
      const dx = direction.x - base.x;
      const dy = direction.y - base.y;
      const len = Math.hypot(dx, dy);
      // No direction to project along — a bare number is meaningless here.
      if (len === 0) return null;
      return {
        point: {
          x: base.x + (dx / len) * parsed.value,
          y: base.y + (dy / len) * parsed.value,
        },
      };
    }
    case "anglelock":
    // An override is not an answer to the prompt — it changes the direction the
    // NEXT answer is measured along, and the session holds it.
    case "none":
      return null;
  }
}

/**
 * A RELATIVE factor, `2x` or `0.5X` — ZOOM's classic `nX` (spec.md §2.2) — or
 * null when the text is not one.
 *
 * ⚠ A plain decimal and nothing else before the `X`: a factor has no unit, so
 * `2'x` or `1/2x` are not factors and are left to be refused as the text they
 * are. ⚠ The SIGN is read rather than rejected, so `-2x` reaches the command as
 * a factor it can refuse in words; a pattern that skipped it would leave the
 * drafter with *"Requires a numeric value"* for something that has one.
 * ⚠ `2xp` is NOT matched — `nXP` is a different option (a viewport's plot
 * scale) and must not be read as `nX` with a stray letter.
 */
export function parseTimes(input: string): number | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*x\s*$/i.exec(input);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

/**
 * A factor RELATIVE TO PAPER, `2xp` or `1/48XP` — ZOOM's classic `nXP`
 * (spec.md §2.2, §9) — or null when the text is not one.
 *
 * `nXP` sets an activated viewport's plot scale to `n` paper units per model
 * unit, so `1/48xp` is the quarter-inch scale. ⚠ Its own parser, beside
 * `parseTimes` rather than inside it, because `nX` deliberately refuses `2xp`
 * — the two are different options and neither may read as the other.
 *
 * ⚠⚠ **A FRACTION is read here, where `parseTimes` refuses one** — and that
 * difference is the option's: an architectural scale IS a ratio, and `1/48xp`
 * is how it is typed at this prompt, everywhere it is typed. `nX` has no such
 * habit, and its refusal of `1/2x` is pinned. Only `a/b`: a mixed number or a
 * unit (`1'xp`) is not a scale.
 * ⚠ The SIGN is read rather than rejected, as `parseTimes` reads it, so `-2xp`
 * reaches the command as a factor it refuses in words. A zero DENOMINATOR is
 * not a number at all, and is left to be refused as the text it is.
 */
export function parseTimesPaper(input: string): number | null {
  const m =
    /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:\s*\/\s*(\d+\.?\d*|\.\d+))?\s*xp\s*$/i.exec(
      input,
    );
  if (!m) return null;
  const v = m[2] === undefined ? Number(m[1]) : Number(m[1]) / Number(m[2]);
  return Number.isFinite(v) ? v : null;
}

/**
 * Match typed text against a prompt's keywords, e.g. "u" → "Undo".
 *
 * ⚠ `shortcuts` is checked after an exact keyword and BEFORE the prefix rule, so
 * a prompt can say which keyword an ambiguous letter means (ZOOM: `O` is Object,
 * as in other CAD programs, though Out also starts with O). A shortcut whose
 * target is not one of `keywords` is ignored rather than trusted.
 */
export function matchKeyword(
  input: string,
  keywords: readonly string[],
  shortcuts?: Readonly<Record<string, string>>,
): string | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const exact = keywords.find((k) => k.toLowerCase() === s);
  if (exact) return exact;
  if (shortcuts) {
    const key = Object.keys(shortcuts).find((k) => k.toLowerCase() === s);
    const target = key === undefined ? undefined : shortcuts[key];
    if (target !== undefined && keywords.includes(target)) return target;
  }
  // A keyword's capitalized prefix is its shortcut; the CAD convention is that
  // typing the leading letters is enough as long as it is unambiguous.
  const hits = keywords.filter((k) => k.toLowerCase().startsWith(s));
  return hits.length === 1 ? hits[0] : null;
}
