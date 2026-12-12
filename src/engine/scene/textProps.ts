import type { TextEntity } from "./entity";
import { effectiveTextStyle, type TextStyle } from "./textStyle";
import { normaliseRuns, segmentsIn, type RunFormat, type TextRun } from "./textRuns";
import { primaryFamily } from "../export/fontFamily";

/**
 * A text's properties as the properties bar reads and writes them (spec.md
 * §8.2, §11.6b, and the 2026-09-29 ruling there) — the MODEL half, with nothing
 * that draws, so every rule below is a plain assertion rather than a click.
 *
 * ## ⛔⛔ WHERE EACH PROPERTY LIVES, AND THEREFORE WHAT "INHERITED" MEANS
 *
 * ```
 *   font, bold, italic, underline   style  → a WHOLE-ENTITY RUN overrides it
 *   width factor, oblique           style  → the entity's `stretch` / `lean`
 *   height                          entity (the style's, when the style FIXES one)
 *   rotation, justification         entity, always
 * ```
 *
 * ⚠⚠ **Font is a RUN for exactly §11.6b's reason for B / I / U.** The bar has
 * no text cursor, so the only range it can supply is `0..content.length` — the
 * granularity runs already offer. An entity-level `font` would be a second
 * representation of one fact, with a precedence question (entity `font: Arial`
 * against a run saying Century Gothic over half the string) that runs already
 * answer. **It is also what the file carries**: MTEXT's `\f` is a run, and a
 * DWG's title block arrives with exactly these.
 *
 * ⚠⚠ **Setting a property BACK to the style's value RE-ATTACHES it** — the run
 * key or the `stretch`/`lean` is REMOVED, not stored equal. §8.3's `withOverride`
 * rule, one entity type over: *an override equal to its style is not an
 * override, it is a copy that has stopped following*, and it would silently
 * ignore the next STYLE edit.
 */

/** A value that differs across the string (or the selection) — the bar's "Varies". */
export const VARIES: unique symbol = Symbol("varies");
export type Varies = typeof VARIES;

/**
 * Where a property's value comes from.
 *
 * - `style`  — inherited, and a STYLE edit will reach it
 * - `entity` — overridden on this text, and a style edit will not
 * - `own`    — the entity's by nature (a variable-height style's height); there
 *              is no style value to inherit, so "overridden" would be a lie
 */
export type PropSource = "style" | "entity" | "own";

type RunKey = "font" | "bold" | "italic" | "underline";

/**
 * One run key's value across the WHOLE string: the value when every character
 * agrees (`undefined` meaning "no run says anything" — inherited), or `VARIES`.
 *
 * ⚠ **Empty content is inherited, not varied.** `segmentsIn` returns nothing
 * for an empty string, and `[].every()` is true — so without this the empty
 * case would claim whatever the first element of nothing said.
 */
export function wholeRunValue<K extends RunKey>(
  e: TextEntity,
  key: K,
): RunFormat[K] | undefined | Varies {
  const segs = segmentsIn(e.content, e.runs);
  if (!segs.length) return undefined;
  const first = segs[0]!.format[key];
  return segs.every((s) => s.format[key] === first) ? first : VARIES;
}

/**
 * The entity with one run key forced across the whole string, or — `undefined`
 * — REMOVED from every run, which re-attaches the property to the style.
 *
 * ⚠ The field is dropped when nothing is left rather than stored as `[]`:
 * absent is what every consumer reads as "no formatting", and two spellings of
 * one state is how a drawing disagrees with itself (`textCommands.ts`, TEXTEDIT).
 *
 * ⚠ An EMPTY string cannot carry a run, so it is returned unchanged. The bar
 * only ever sees committed text, and TEXT refuses to commit an empty one.
 */
export function withRunValue<K extends RunKey>(
  e: TextEntity,
  key: K,
  value: RunFormat[K] | undefined,
): TextEntity {
  const len = e.content.length;
  if (!len) return e;
  const base: TextRun[] =
    value === undefined
      ? (e.runs ?? []).map((r) => {
          const { [key]: _dropped, ...rest } = r;
          return rest as TextRun;
        })
      : [...(e.runs ?? []), { from: 0, to: len, [key]: value } as TextRun];
  const runs = normaliseRuns(base, len);
  const { runs: _old, ...rest } = e;
  return runs.length ? { ...rest, runs } : (rest as TextEntity);
}

// ─── font ─────────────────────────────────────────────────────────────────

/**
 * The family this text draws in — its own run's, or its style's first family.
 *
 * ⚠ The STYLE's is a CSS stack (`fontStackFor`) and a RUN's is a bare family,
 * because a run's font is what MTEXT's `\f` writes and a comma there would be a
 * malformed code in every other reader. So the comparison is always between
 * FAMILIES: `primaryFamily` on the style's side, the run's as it is.
 */
export function textFont(e: TextEntity, style: TextStyle): string | Varies {
  const own = wholeRunValue(e, "font");
  if (own === VARIES) return VARIES;
  return own ?? primaryFamily(style.font);
}

export function fontSource(e: TextEntity): PropSource | Varies {
  const own = wholeRunValue(e, "font");
  return own === VARIES ? VARIES : own === undefined ? "style" : "entity";
}

/**
 * Set this text's font — or re-attach it to the style's, when `family` is
 * `undefined` or IS the style's own first family.
 *
 * ⚠ Case-insensitive, because a family name is: `arial` and `Arial` are one
 * face to every font resolver Draft hands them to.
 */
export function withFont(e: TextEntity, family: string | undefined, style: TextStyle): TextEntity {
  const clean = family?.replace(/["']/g, "").trim();
  if (!clean || clean.toLowerCase() === primaryFamily(style.font).toLowerCase()) {
    return withRunValue(e, "font", undefined);
  }
  return withRunValue(e, "font", clean);
}

// ─── bold / italic / underline ────────────────────────────────────────────

export type MarkKey = "bold" | "italic" | "underline";

/**
 * Is this mark ON across the whole string — run first, then the style?
 *
 * ⚠⚠ **The style COUNTS.** A text in a bold style with no runs IS bold, on
 * screen and on paper; a B button reading off for it would turn it bold on the
 * first press (a no-op) and plain on the second, the reverse of what it shows.
 *
 * ⛔ Partly marked reads as OFF — `markIsOn`'s rule in `PropertiesBar.tsx`,
 * kept: a label whose first word is bold is not a bold label.
 */
export function markOn(e: TextEntity, key: MarkKey, style: TextStyle): boolean {
  if (!e.content.length) return false;
  const own = wholeRunValue(e, key);
  if (own === VARIES) return false;
  return own ?? style[key] === true;
}

export function markSource(e: TextEntity, key: MarkKey): PropSource | Varies {
  const own = wholeRunValue(e, key);
  return own === VARIES ? VARIES : own === undefined ? "style" : "entity";
}

/** Force a mark on or off; the style's own value re-attaches it. */
export function withMarkOn(e: TextEntity, key: MarkKey, on: boolean, style: TextStyle): TextEntity {
  return withRunValue(e, key, on === (style[key] === true) ? undefined : on);
}

// ─── width factor and oblique ─────────────────────────────────────────────

/** Rounding for comparisons and display — six places is below any drafter's intent. */
const round = (v: number, places = 6): number => {
  const k = 10 ** places;
  return Math.round(v * k) / k;
};

/**
 * The width factor this text draws with: its style's, times its own `stretch`.
 *
 * ⚠ `effectiveTextStyle` is the ONE composition rule four surfaces already
 * draw by, so the bar reads through it rather than multiplying here — a fifth
 * copy of the rule is the one that drifts.
 */
export const textWidthFactor = (e: TextEntity, style: TextStyle): number =>
  round(effectiveTextStyle(style, e).widthFactor);

export const textOblique = (e: TextEntity, style: TextStyle): number =>
  round(effectiveTextStyle(style, e).obliqueAngle, 4);

export const widthFactorSource = (e: TextEntity): PropSource =>
  e.stretch === undefined || e.stretch === 1 ? "style" : "entity";

export const obliqueSource = (e: TextEntity): PropSource =>
  e.lean === undefined || e.lean === 0 ? "style" : "entity";

const tanDeg = (deg: number): number => Math.tan((deg * Math.PI) / 180);

/**
 * Set the OBLIQUE this text draws with, as an absolute angle in degrees.
 *
 * ⚠⚠ `lean` is RELATIVE — the slant BEYOND the style's, in text heights along
 * the baseline — because that is the only form that composes inside a block
 * walk with no style table (`entity.ts`). So the absolute the drafter picked is
 * turned back into the relative one here, from `effectiveTextStyle`'s own
 * identity `w'·tanφ' = s·w·tanφ + k`, which solves to
 * `k = w'·(tan φ' − tan φ)` with `w' = s·w`.
 */
export function withOblique(e: TextEntity, deg: number, style: TextStyle): TextEntity {
  const w = style.widthFactor * (e.stretch ?? 1);
  const k = w * (tanDeg(deg) - tanDeg(style.obliqueAngle));
  const { lean: _old, ...rest } = e;
  return Math.abs(k) < 1e-9 ? (rest as TextEntity) : { ...rest, lean: k };
}

/**
 * Set the WIDTH FACTOR this text draws with, as an absolute.
 *
 * ⚠⚠ **The oblique is HELD, not the lean.** `lean` is divided by the width
 * factor in the composition, so changing `stretch` with `lean` left alone would
 * silently change the slant the drafter can see. The drawn oblique is read
 * first and re-applied afterwards, so a width change changes the width.
 */
export function withWidthFactor(e: TextEntity, factor: number, style: TextStyle): TextEntity {
  if (!(factor > 0)) return e;
  const oblique = effectiveTextStyle(style, e).obliqueAngle;
  const s = style.widthFactor > 0 ? factor / style.widthFactor : factor;
  const { stretch: _old, ...rest } = e;
  const next: TextEntity = Math.abs(s - 1) < 1e-9 ? (rest as TextEntity) : { ...rest, stretch: s };
  return withOblique(next, oblique, style);
}

// ─── height ───────────────────────────────────────────────────────────────

/**
 * Where a text's height comes from.
 *
 * ⚠ A style height of 0 means *"always ask"* (`textStyle.ts`), so there is no
 * style value to inherit and the height is simply the text's own. Reporting it
 * as "overridden" would tell the drafter a style edit could reach it, which is
 * false.
 */
export function heightSource(e: TextEntity, style: TextStyle): PropSource {
  if (!(style.height > 0)) return "own";
  return round(e.height) === round(style.height) ? "style" : "entity";
}

// ─── the whole selection ──────────────────────────────────────────────────

/**
 * One value across a list, or `VARIES` when they disagree — or `undefined` for
 * an empty list, which is not a disagreement and must not read as one.
 */
export function shared<E, T>(list: readonly E[], read: (e: E) => T | Varies): T | Varies | undefined {
  if (!list.length) return undefined;
  const first = read(list[0]!);
  if (first === VARIES) return VARIES;
  return list.every((e) => read(e) === first) ? first : VARIES;
}

// ─── the offered fonts ────────────────────────────────────────────────────

/**
 * Families a drafter reaches for, offered even when this machine cannot list
 * its own.
 *
 * ⚠⚠ **`fontsAvailable()` is EMPTY in the browser build** (and on a Linux
 * machine without fontconfig) — `ipc/commands.ts` — and an empty list there is
 * an answer rather than a failure. A font control offering nothing is the
 * control not existing, so this seeds it. *(Until 2026-09-30 it was empty on
 * macOS and Windows too, which is why this list leans Windows/Mac.)*
 *
 * ⚠ These are not a claim that the face is installed. A missing one resolves
 * the way every text in Draft does — through the stack, to the generic — and
 * STYLE already says so when the machine lists its fonts.
 */
export const COMMON_FONTS: readonly string[] = [
  "Arial",
  "Arial Narrow",
  "Calibri",
  "Century Gothic",
  "Consolas",
  "Courier New",
  "Georgia",
  "Helvetica",
  "Helvetica Neue",
  "Segoe UI",
  "Tahoma",
  "Times New Roman",
  "Verdana",
];

/**
 * The families the font control offers: the common set, every style's first
 * family, what this machine lists, and whatever the selection already uses —
 * de-duplicated case-insensitively and sorted.
 *
 * ⛔ **The selection's own font is ALWAYS folded in** — `heightOptions`' rule on
 * the same bar: a control that could not show the font a text actually has
 * would render the placeholder, and "Varies" over one text is a lie.
 */
export function fontChoices(
  styles: readonly TextStyle[],
  installed: readonly string[],
  inUse: readonly string[],
): string[] {
  const seen = new Map<string, string>();
  const add = (f: string) => {
    const clean = f.replace(/["']/g, "").trim();
    if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
  };
  for (const f of inUse) add(f);
  for (const s of styles) add(primaryFamily(s.font));
  for (const f of COMMON_FONTS) add(f);
  for (const f of installed) add(f);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ─── the TEXT tool's box ──────────────────────────────────────────────────

/**
 * A boxed text's insertion point and alignment, from the rectangle the drafter
 * dragged (spec.md §8.2, ruling of 2026-09-29).
 *
 * ⚠⚠ **The box's WIDTH is the wrap width and its HEIGHT is not stored.** §8.2's
 * model has one wrap width and no column height — the text grows downward as it
 * is typed, as a conventional MTEXT does — so the rectangle's height says only where
 * the text is anchored vertically.
 *
 * ⚠⚠ **`baseline` becomes `top`.** MTEXT attaches by the text BLOCK's top,
 * middle or bottom and cannot express a first-line baseline (`mtextAttachment`),
 * so a boxed text anchored on its baseline would leave both writers on the TEXT
 * path — which drops the wrap width. A box's natural anchor is its top edge
 * anyway, and it is what the conventional MTEXT defaults to.
 *
 * The current justification chooses the edge: left / centre / right of the
 * box horizontally, top / middle / bottom vertically.
 */
export function boxPlacement(
  a: { x: number; y: number },
  b: { x: number; y: number },
  hAlign: TextEntity["hAlign"],
  vAlign: TextEntity["vAlign"],
): { at: { x: number; y: number }; width: number; hAlign: TextEntity["hAlign"]; vAlign: TextEntity["vAlign"] } {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const v = vAlign === "baseline" ? "top" : vAlign;
  const x = hAlign === "center" ? (minX + maxX) / 2 : hAlign === "right" ? maxX : minX;
  const y = v === "middle" ? (minY + maxY) / 2 : v === "bottom" ? minY : maxY;
  return { at: { x, y }, width: maxX - minX, hAlign, vAlign: v };
}
