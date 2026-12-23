import { isDefaultCurrentTextStyle, type CurrentTextStyle } from "../../engine/scene/currentText";
import { fontsAvailable } from "../../ipc/commands";
import { fontStackFor, primaryFamily } from "../../engine/export/fontFamily";
import { t, tPlural } from "../../i18n/t";
import { editText as editTextRuns } from "../../engine/scene/textEditRuns";
import { columnWidth } from "../format";
import { makeText, type TextEntity, type TextHAlign, type TextVAlign } from "../../engine/scene/entity";
import { estimateTextWidth } from "../../engine/scene/textStyle";
import { boxPlacement, withFont, withMarkOn, withOblique, withWidthFactor } from "../../engine/scene/textProps";
import {
  AddTextStyleCommand,
  UpdateTextStyleCommand,
} from "../../engine/commands/textStyleCommands";
import { fmtLen } from "../format";
import { useSettingsStore } from "../../state/settingsStore";
import { bus } from "../../ipc/bus";
import { consumeDialogBypass } from "../dialogBypass";
import { replayInFlight } from "../replayState";
import type { CommandContext, CommandDef } from "../types";
import { noteTiltedPlane } from "../planeGuard";
import { angleFromUcs } from "../../engine/scene/ucs";
import { ucsRectangle } from "../ucsRectangle";

/**
 * TEXT and STYLE (spec.md §8.2).
 *
 * ONE text command, not the conventional TEXT/MTEXT split (§0.1): giving the
 * entity a wrap width is what makes it multi-line, so `DT` and `MT` both land
 * here. The split exists in other CAD programs for historical reasons — two
 * entity types with two editors and two sets of grips — and users routinely
 * pick the wrong one.
 */

/**
 * Justification keywords → (horizontal, vertical) pair.
 *
 * The conventional `Align` and `Fit` (squeeze or stretch the text to span two picked
 * points) are NOT carried over: they mutate height or width factor to fit,
 * which silently breaks the "text height means something" contract that
 * annotation scaling depends on. The conventional separate `Middle` is dropped too —
 * it differs from `MC` only in whether descenders count, a distinction almost
 * nobody makes deliberately (spec.md §0.1 tier 3).
 */
const JUSTIFY: Record<string, { h: TextHAlign; v: TextVAlign }> = {
  Left: { h: "left", v: "baseline" },
  Center: { h: "center", v: "baseline" },
  Right: { h: "right", v: "baseline" },
  TL: { h: "left", v: "top" },
  TC: { h: "center", v: "top" },
  TR: { h: "right", v: "top" },
  ML: { h: "left", v: "middle" },
  MC: { h: "center", v: "middle" },
  MR: { h: "right", v: "middle" },
  BL: { h: "left", v: "bottom" },
  BC: { h: "center", v: "bottom" },
  BR: { h: "right", v: "bottom" },
};

const JUSTIFY_KEYS = Object.keys(JUSTIFY);

/**
 * `\n` and the conventional `\P` both become a hard line break.
 *
 * The command line is one line of input, so a literal newline cannot be typed.
 * Accepting the escape means multi-line text is reachable without a modal editor
 * (the in-place editor is spec.md §8.2's eventual home for this).
 */
function unescapeBreaks(s: string): string {
  return s.replace(/\\P/g, "\n").replace(/\\n/g, "\n");
}

export const textCommand: CommandDef = {
  id: "draw.text",
  title: "Text",
  aliases: ["text", "t", "dt", "mtext", "mt"],

  async run(ctx) {
    noteTiltedPlane(ctx, "plane.thing.text");
    const settings = () => useSettingsStore.getState().drafting;
    /**
     * ⚠⚠ **The DRAWING decides what the next text is made with, and until
     * 2026-09-11 nothing read it.** `currentTextStyle` was stored, adopted and
     * round-tripped with no consumer — the status bar could set bold and the
     * next `TEXT` would not be bold. `currentHatch` has had this shape since it
     * shipped: read at the start, used as the prompt default, written back at
     * the end, and that is the pattern copied here.
     *
     * ⚠⚠⚠ **Two places held this decision and now one does.**
     * `settings().textStyle` and `.textHeight` are the MACHINE's; the drawing's
     * is the drawing's, and the ruling is that the status bar sets it *for
     * the drawing*. Reading the drawing unconditionally would have silently
     * discarded a drafter's configured style, so settings SEED it while the
     * drawing is still at the shipped default, and the write-back at the end
     * resolves the duplication permanently after one `TEXT`.
     *
     * ⚠ That leaves settings as a seed rather than a second source of truth,
     * which is the honest state — but it IS a second place the value can be
     * typed, and a `settings().textStyle` changed after the first `TEXT` in a
     * drawing will not move it. That is deliberate and it is the whole content
     * of "the status bar sets the global FOR THE DRAWING".
     */
    const current = ctx.drawing.currentTextStyle;
    const untouched = isDefaultCurrentTextStyle(current);
    let just = untouched
      ? { h: "left" as TextHAlign, v: "baseline" as TextVAlign }
      : { h: current.hAlign, v: current.vAlign };
    let styleId = untouched ? settings().textStyle : current.styleId;

    /**
     * ⛔⛔ **A BOX BY DEFAULT, a point on request** — decided 2026-09-29: the
     * standard text tool should let a drafter draw a rectangle to create text in,
     * with the option of single-line text. §8.2's ONE entity is unchanged:
     * a box is text WITH a wrap width, single-line text is text without one, so
     * this chooses a GESTURE and never a type (spec.md §8.2's 2026-09-29 ruling).
     *
     * ⚠ `Single` and `Box` are sticky, and write the same setting the
     * properties bar's toggle does — one state, two doors, so the command line
     * and the bar cannot disagree about what the next TEXT will ask for.
     * ⚠ `Single`, not `Line`: the prefix `S` is shared with `Style`, which is
     * fine — `matchKeyword` refuses an ambiguous prefix rather than guessing —
     * and "single" is the word the request used.
     */
    let single = settings().textSingleLine;
    /** A box's height, when the drafter asked for one with `Height`. */
    let boxHeight: number | undefined;

    // Start point, with Justify and Style available before it — the same place
    // other CAD programs offer them, because both change what the picked point
    // MEANS.
    let start;
    for (;;) {
      // ⚠ TWO requests with LITERAL keyword arrays, not one with a ternary:
      //   `promptKeywords.ts` reads literal arrays only, and a computed list
      //   dropped `Justify` from the surface census while it was still typable.
      const res = single
        ? await ctx.getPoint({
            prompt: t("text.prompt.start"),
            keywords: ["Justify", "Style", "Box"],
          })
        : await ctx.getPoint({
            prompt: t("text.prompt.boxCorner"),
            keywords: ["Justify", "Style", "Height", "Single"],
          });
      if (res.kind === "cancelled") return;
      if (res.kind === "keyword") {
        if (res.keyword === "Single" || res.keyword === "Box") {
          single = res.keyword === "Single";
          useSettingsStore.getState().setDrafting({ textSingleLine: single });
          ctx.echo(t(single ? "text.echo.singleLine" : "text.echo.boxMode"));
          continue;
        }
        if (res.keyword === "Height") {
          const style = ctx.drawing.textStyle(styleId);
          // ⚠ A style with a fixed height OWNS it — the single-line path's rule
          //   below — so asking would offer a choice that is then ignored.
          if (style.height > 0) {
            ctx.echo(t("text.echo.styleOwnsHeight", { name: style.name, height: fmtLen(style.height) }));
            continue;
          }
          const fallback =
            boxHeight ?? (current.height > 0 ? current.height : settings().textHeight);
          const h = await ctx.getValue({
            prompt: t("text.prompt.boxHeight", { height: fmtLen(fallback) }),
            defaultValue: fallback,
            validate: (v) => (v > 0 ? null : t("text.validate.height")),
          });
          if (h.kind === "cancelled") return;
          if (h.kind === "value") {
            boxHeight = h.value;
            useSettingsStore.getState().setDrafting({ textHeight: h.value });
          }
          continue;
        }
        if (res.keyword === "Justify") {
          const j = await ctx.getString({
            prompt: t("text.prompt.justify", { keys: JUSTIFY_KEYS.join("/") }),
            validate: (v) =>
              JUSTIFY_KEYS.some((k) => k.toLowerCase() === v.trim().toLowerCase())
                ? null
                : t("text.validate.justify", { keys: JUSTIFY_KEYS.join(", ") }),
          });
          if (j.kind === "string") {
            const key = JUSTIFY_KEYS.find(
              (k) => k.toLowerCase() === j.value.trim().toLowerCase(),
            )!;
            just = JUSTIFY[key];
            // ⚠ `{key}` is the typed justification KEYWORD and stays canonical.
            ctx.echo(t("text.echo.justification", { key }));
          }
          continue;
        }
        const s = await pickStyle(ctx);
        if (s) {
          styleId = s;
          useSettingsStore.getState().setDrafting({ textStyle: s });
        }
        continue;
      }
      start = res.point;
      break;
    }

    if (!single) {
      await placeBox(ctx, start, { current, just, styleId, boxHeight, fallback: settings().textHeight });
      return;
    }

    // Height. A style with a fixed height owns it — that is the entire point of
    // setting one, and asking anyway is how the conventional STYLE height trips
    // people.
    const style = ctx.drawing.textStyle(styleId);
    /**
     * ⚠ Three tiers, and the order is the existing one with the drawing added in
     * the middle: a STYLE with a fixed height owns it outright, then the
     * drawing's own current height, then the machine's. **`0` means "not set"
     * in both the style and `CurrentTextStyle`** — the same sentinel, so the two
     * cannot disagree about what zero is.
     */
    let height =
      style.height > 0 ? style.height : current.height > 0 ? current.height : settings().textHeight;
    let wrapWidth: number | undefined;

    if (style.height <= 0) {
      for (;;) {
        const res = await ctx.getDistance({
          prompt: t("text.prompt.height", { height: fmtLen(height) }),
          keywords: ["Wrap"],
          basePoint: start,
          defaultValue: height,
          validate: (v) => (v > 0 ? null : t("text.validate.height")),
          onPreview: (d, _p, ghost) => {
            // A box the size one line of sample text would occupy: the only
            // preview that answers "is this height right for this drawing?".
            ghost.rect(
              start,
              { x: start.x + estimateTextWidth("Abc123", d), y: start.y + d },
              "window",
            );
          },
        });
        if (res.kind === "cancelled") return;
        if (res.kind === "keyword") {
          const w = await ctx.getDistance({
            prompt: t("text.prompt.wrapWidth"),
            basePoint: start,
            validate: (v) => (v > 0 ? null : t("text.validate.wrapWidth")),
            onPreview: (d, _p, ghost) =>
              ghost.rect(start, { x: start.x + d, y: start.y + height }, "window"),
          });
          if (w.kind === "distance") wrapWidth = w.value;
          continue;
        }
        height = res.value;
        useSettingsStore.getState().setDrafting({ textHeight: height });
        break;
      }
    }

    // Rotation. An ANGLE request, not a point: typing `90` at a point prompt is
    // direct-distance entry and would rotate by the cursor direction instead
    // (plan.md §4).
    const rot = await ctx.getAngle({
      prompt: t("text.prompt.rotation"),
      measures: "direction",
      basePoint: start,
      // ⚠ The prompt's `<0>` is 0 IN THE UCS (§16.3: the UCS is "the rotation
      // reference for text"), as a typed 0 is. An in-plane 0 here set the text
      // along world East on a turned UCS when Enter was pressed and along the
      // UCS's X when 0 was typed (fix/066-ucs-commands).
      defaultValue: angleFromUcs(ctx.drawing.ucs.current, 0),
      onPreview: (radians, _p, ghost) => {
        const len = Math.max(height * 4, 1);
        ghost.line(start, {
          x: start.x + len * Math.cos(radians),
          y: start.y + len * Math.sin(radians),
        });
      },
    });
    // Escape now means abort: an empty Enter resolves to the default above, so a
    // cancellation here is a real one rather than "the user took 0".
    if (rot.kind !== "angle") return;
    const rotation = rot.radians;

    // Then the content, authored IN PLACE (spec.md §14 gap 11).
    //
    // This replaced a loop that asked for one line at a time and committed a
    // SEPARATE ENTITY per line — the conventional DTEXT behaviour, and a workaround for
    // having no editor rather than a decision. §8.2 says a text entity with a
    // wrap width is multi-line, so the lines of one label belong in one entity:
    // they then move, rotate, restyle and export as the one thing they are, and
    // Enter finally means a line break instead of `\P`.
    const draft = makeText(
      ctx.nextId(),
      start,
      "",
      height,
      ctx.drawing.activeLayer,
      { rotation, styleId, hAlign: just.h, vAlign: just.v, wrapWidth },
    );

    /**
     * ⚠ Written back BEFORE the editor opens, deliberately: what the drafter
     * chose in the prompts is the drawing's default from now on whether or not
     * they type anything. `hatchCommand` writes back after its last prompt for
     * the same reason — a command cancelled at a LATER step must not undo a
     * decision already made at an earlier one.
     *
     * ⚠ One object, so `Drawing`'s setter sees a single change and notifies once
     * rather than four times for one decision.
     */
    ctx.drawing.currentTextStyle = {
      ...current,
      styleId,
      height: style.height > 0 ? current.height : height,
      hAlign: just.h,
      vAlign: just.v,
    };

    const res = await ctx.editText({
      entity: draft,
      // ⚠ **Ctrl+Enter is named because it is the ONLY keyboard finish**, and the
      // prompt used to end at "click away". `InPlaceTextEditor` has bound it all
      // along — Enter cannot mean done, since a line break is the whole feature —
      // so a drafter working from the keyboard was told to reach for the mouse by
      // the one sentence they read. §11.1's rule is about actions being reachable
      // by typing; a prompt that hides the key is the same gap one step later.
      prompt: t("text.prompt.type"),
    });
    // An EMPTY commit is not a text. Nothing is drawn, nothing to select, and an
    // invisible entity at the click point is worse than none — the drafter would
    // find it only by picking at empty space.
    if (res.kind !== "text" || !res.value.length) return;

    ctx.commit([withCurrentMarks(ctx, { ...draft, content: unescapeBreaks(res.value) }, current)], "Text");
  },
};

/**
 * The CURRENT bold, italic and underline, applied to a text just made.
 *
 * ⛔⛔ **`currentTextStyle`'s marks were stored and read by NOTHING.** The bar's
 * B / I / U could be pressed with nothing selected — §11.6b's "current" mode —
 * and the next TEXT came out plain. `currentStateHasConsumers.test.ts` names
 * exactly this as the defect it exists for; it could not see it, because the
 * field as a whole HAD a reader (the style id and height).
 *
 * ⚠ **Only ever turns a mark ON.** `false` is the shipped default of all three,
 * so reading it as "force off" would silently un-bold every new text drawn in
 * a bold STYLE. A mark the style already has is left to the style — the
 * re-attach rule in `textProps.ts` — so no run is written for nothing.
 */
function withCurrentMarks(
  ctx: CommandContext,
  e: TextEntity,
  current: Pick<CurrentTextStyle, "bold" | "italic" | "underline" | "font" | "widthFactor" | "oblique">,
): TextEntity {
  const style = ctx.drawing.textStyle(e.styleId);
  let out = e;
  for (const key of ["bold", "italic", "underline"] as const) {
    if (current[key] && !style[key]) out = withMarkOn(out, key, true, style);
  }
  /*
    ⛔⛔ fix/109 (2026-10-31): the FONT, WIDTH FACTOR and OBLIQUE the properties
    bar set with nothing selected — the owner could change the text settings
    there only with a text selected. ⚠ Through the bar's own helpers, so the
    next text carries exactly what selecting it and choosing the same value
    would have stored: a value equal to the style's re-attaches (nothing is
    written), and a font is a whole-entity run. ⚠ Width before oblique:
    `withOblique` measures its shear against the text's width as it stands.
  */
  if (current.font !== undefined) out = withFont(out, current.font, style);
  if (current.widthFactor !== undefined) out = withWidthFactor(out, current.widthFactor, style);
  if (current.oblique !== undefined) out = withOblique(out, current.oblique, style);
  return out;
}

/**
 * TEXT's BOX: the opposite corner, then the editor (spec.md §8.2, 2026-09-29).
 *
 * ⚠⚠ **Width is the wrap width; height is NOT stored.** §8.2's entity has one
 * wrap width and no column height, so the text grows downward as it is typed —
 * which is what a conventional MTEXT does too. `boxPlacement` records why baseline
 * becomes top: MTEXT cannot anchor a baseline, and a boxed text that went out
 * as TEXT would lose the very width the box exists to set.
 *
 * ⚠ No rotation prompt. A box is dragged in the UCS's axes, so its text reads
 * along the UCS's X, as a conventional MTEXT does; a rotated note is the
 * single-line path's job, or the bar's Rotation control afterwards.
 *
 * ⚠⚠ **The UCS's axes, not the plane's** (`ucsRectangle`). The corners arrive in
 * construction-plane coordinates, and this read the box square to the PLANE: on
 * a plan UCS turned 30°, the box a drafter typed as 60 wide was dragged square
 * to the world, wrapped at the diagonal's world-X extent (66.96) and read along
 * world East (fix/066-small-five). RECTANGLE, BOX and WEDGE had the same flaw.
 */
async function placeBox(
  ctx: CommandContext,
  start: { x: number; y: number },
  o: {
    current: CurrentTextStyle;
    just: { h: TextHAlign; v: TextVAlign };
    styleId: string;
    boxHeight: number | undefined;
    fallback: number;
  },
): Promise<void> {
  const style = ctx.drawing.textStyle(o.styleId);
  const height =
    style.height > 0
      ? style.height
      : o.boxHeight ?? (o.current.height > 0 ? o.current.height : o.fallback);

  const u = ctx.drawing.ucs.current;
  let corner;
  for (;;) {
    const res = await ctx.getPoint({
      prompt: t("text.prompt.boxOpposite"),
      basePoint: start,
      onPreview: (p, ghost) =>
        u.angle === 0
          ? ghost.rect(start, p, "window")
          : ghost.polyline(ucsRectangle(u, start, p).corners, true),
    });
    if (res.kind !== "point") return;
    // ⚠ Refused rather than clamped: any clamp would invent a width the drafter
    //   did not pick, and a zero-width box wraps every word onto its own line.
    //   The width is along the UCS's X, which is the box's.
    if (Math.abs(ucsRectangle(u, start, res.point).along) < 1e-9) {
      ctx.echo(t("text.refuse.boxWidth"), "error");
      continue;
    }
    corner = res.point;
    break;
  }

  const place = boxInUcs(u.angle, start, corner, o.just.h, o.just.v);
  const draft = makeText(ctx.nextId(), place.at, "", height, ctx.drawing.activeLayer, {
    rotation: u.angle,
    styleId: o.styleId,
    hAlign: place.hAlign,
    vAlign: place.vAlign,
    wrapWidth: place.width,
  });

  // ⚠ Written back before the editor opens, for the single-line path's reason.
  //   The vertical is the drafter's own choice, NOT the box's mapped `top`: a
  //   baseline chosen for single-line text must still be baseline next time.
  ctx.drawing.currentTextStyle = {
    ...o.current,
    styleId: o.styleId,
    height: style.height > 0 ? o.current.height : height,
    hAlign: o.just.h,
    vAlign: o.just.v,
  };

  const res = await ctx.editText({ entity: draft, prompt: t("text.prompt.type") });
  if (res.kind !== "text" || !res.value.length) return;
  ctx.commit([withCurrentMarks(ctx, { ...draft, content: unescapeBreaks(res.value) }, o.current)], "Text");
}

/**
 * `boxPlacement` worked in a UCS turned `angle` within the plane: the corners
 * read along its axes from `a`, placed there, and the anchor turned back.
 *
 * ⚠ The plane's own arithmetic, untouched, when the UCS is not turned — the
 * same rule `ucsRectangle` keeps, so a drawing that never turns its UCS places
 * every box to the bit as before.
 */
function boxInUcs(
  angle: number,
  a: { x: number; y: number },
  b: { x: number; y: number },
  hAlign: TextHAlign,
  vAlign: TextVAlign,
): ReturnType<typeof boxPlacement> {
  if (angle === 0) return boxPlacement(a, b, hAlign, vAlign);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const local = boxPlacement({ x: 0, y: 0 }, { x: dx * c + dy * s, y: -dx * s + dy * c }, hAlign, vAlign);
  const { x, y } = local.at;
  return { ...local, at: { x: a.x + x * c - y * s, y: a.y + x * s + y * c } };
}

/**
 * TEXTEDIT — re-open an existing text in the editor (spec.md §14 gap 11).
 *
 * The half of the gap that had no answer at all: "editing existing text means
 * re-entering it". Aliased `ED` and `DDEDIT` after other CAD programs (§0.1's
 * vocabulary decision), so the reflex a drafter already has works.
 *
 * Selection-first, like every modify command, which is what makes it reachable
 * without the pointer: `TEXTEDIT` then `L` edits the last thing drawn.
 */
export const textEditCommand: CommandDef = {
  id: "modify.textedit",
  title: "Edit Text",
  aliases: ["textedit", "ddedit", "ed"],

  async run(ctx) {
    const sel = await ctx.getSelection({
      prompt: t("text.prompt.select"),
      useExisting: true,
    });
    if (sel.kind !== "selection") return;

    const texts = sel.ids
      .map((id) => ctx.drawing.get(id))
      .filter((e): e is TextEntity => e?.type === "text");

    if (!texts.length) {
      // Named rather than silent: a drafter who picked a dimension meant to edit
      // its text, and §8.4 makes that a style override rather than a string.
      ctx.echo(t("text.refuse.noneSelected", { command: "TEXTEDIT" }), "error");
      return;
    }

    // One at a time, in the order they were picked, so editing a column of
    // labels is one command rather than one per label.
    for (const e of texts) {
      const res = await ctx.editText({
        entity: e,
        prompt: t("text.prompt.edit"),
      });
      // Escape abandons THIS one and the rest — a drafter who cancels out of an
      // editor means to stop, not to advance to the next label.
      if (res.kind !== "text") return;
      if (res.value === e.content) continue; // nothing to undo
      // An empty result is a legitimate edit here, unlike in TEXT: clearing a
      // label is a thing a drafter does, and ERASE is how it is removed. It is
      // committed as a modify, so one Ctrl+Z brings the words back.
      /**
       * ⚠⚠ **§8.2's RUNS ARE RANGES INTO `content`, so replacing the content
       * without them leaves every offset pointing at text that no longer
       * exists.** Before this, editing an imported title block kept the old
       * ranges over the new words: bold would land on whatever characters
       * happened to sit at those indices, or fall outside the string and be
       * dropped at render time — **silently, and differently on screen and on
       * paper.**
       *
       * ⚠ `editTextRuns` carries them across by common prefix and suffix, which
       * are characters that provably did not move. Nothing is guessed.
       */
      const carried = editTextRuns(e, res.value);
      ctx.modify(
        [e],
        [
          {
            ...e,
            content: carried.content,
            // ⚠ The field is REMOVED when nothing survives rather than left as an
            // empty array: absent is what every consumer reads as "no formatting",
            // and two spellings of one state is how a drawing comes to disagree
            // with itself about whether it has been edited.
            runs: carried.runs.length ? carried.runs : undefined,
          },
        ],
        "Edit text",
      );
      /**
       * ⚠⚠ **Said, because the drafter must not be left to find it on a plot.**
       * Measured at 3.4% of single-character edits on formatted text and 0% of
       * insertions — it fires where the edit crossed a run's edge, which is
       * exactly where formatting was actually lost.
       *
       * ⚠ `info` rather than an error: they edited deliberately, the drawing is
       * correct, and they watched the bold go. The sentence explains WHY rather
       * than alerting to something they cannot see.
       */
      if (carried.dropped) ctx.echo(t("text.echo.runsDropped"), "info");
    }
  },
};

async function pickStyle(ctx: CommandContext): Promise<string | null> {
  const styles = ctx.drawing.textStyles();
  ctx.echo(t("text.echo.styleList", { names: styles.map((s) => s.name).join(", ") }));
  const res = await ctx.getString({
    prompt: t("textstyle.prompt.name", { name: useSettingsStore.getState().drafting.textStyle }),
    defaultValue: useSettingsStore.getState().drafting.textStyle,
    validate: (v) =>
      styles.some((s) => s.name.toLowerCase() === v.trim().toLowerCase())
        ? null
        : t("textstyle.validate.noStyle", { name: v.trim() }),
  });
  if (res.kind !== "string") return null;
  return (
    styles.find((s) => s.name.toLowerCase() === res.value.trim().toLowerCase())?.id ?? null
  );
}

/**
 * STYLE — create or edit a named text style (spec.md §8.2).
 *
 * Editing a style restyles every entity using it, which is why this mutates the
 * drawing's style table rather than the entities: the indirection is the feature.
 */
/**
 * ⚠ Named `…Message` for the echo inventory's one allowance: a call opening
 * with that suffix counts as keyed, because the helper resolves the catalogue
 * itself. An echo whose argument is a bare TERNARY does not — the detector
 * reads the call's first token and cannot see inside one, deliberately.
 */
const styleRowMessage = (
  s: {
    name: string;
    font: string;
    height: number;
    widthFactor: number;
    bold?: boolean;
    italic?: boolean;
  },
  nameWidth: number,
): string =>
  t("text.echo.styleRow", {
    name: s.name.padEnd(nameWidth),
    font: primaryFamily(s.font),
    height: s.height || t("text.height.variable"),
    width: s.widthFactor,
  }) +
  (s.bold ? t("text.echo.styleBold") : "") +
  (s.italic ? t("text.echo.styleItalic") : "");

/**
 * Echo every font family this machine has.
 *
 * ⚠⚠ **An empty list is an ANSWER, not a failure** — this build cannot ask, which
 * is the browser build or a Linux machine without fontconfig (macOS and Windows
 * list their installed fonts since 2026-09-30). `fonts_available` and
 * `font_for` both take that position, and this must not be where they start to
 * disagree: a drafter on such a machine has a working fallback stack and must not
 * be shown an error about it.
 */
async function echoInstalledFonts(ctx: CommandContext): Promise<void> {
  const families = await fontsAvailable();
  if (!families.length) {
    ctx.echo(t("textstyle.list.noFonts"));
    return;
  }
  // ⚠ ONE keyed message carrying the list, not an echo per family. A bare
  // `ctx.echo(name)` is an UNKEYED echo, and `echoInventory.test.ts` is a floor
  // that only shrinks — adding this file to it to allow one raw string would
  // raise a counter that measures remaining work.
  ctx.echo(
    tPlural("textstyle.list.fonts", families.length, {
      count: families.length,
      fonts: families.join(", "),
    }),
  );
}

export const styleCommand: CommandDef = {
  id: "draw.style",
  title: "Text Style",
  aliases: ["style", "st", "ddstyle"],

  async run(ctx) {
    if (!consumeDialogBypass("draw.style") && !replayInFlight() && bus.hasListeners("dialog:textStyle")) {
      bus.emit("dialog:textStyle", undefined);
      return;
    }
    const styles = ctx.drawing.textStyles();
    ctx.echo(t("text.echo.stylesHeading"));
    /**
     * ⚠ The name column is MEASURED, not padded to 14.
     *
     * Style names are user-supplied and unbounded, so a fixed width misaligns
     * every row below the first long one — a matter of when, not if. `LAYER`'s
     * table had the same shape and had been broken since it shipped.
     */
    const nameWidth = columnWidth(styles.map((st) => st.name));
    for (const s of styles) {
      // ⚠ Each optional flag is its OWN key rather than a suffix inside a value
      // — rule 3 — and the two leading spaces before them are punctuation the
      // language owns, so they live in the key too.
      ctx.echo(styleRowMessage(s, nameWidth));
    }

    const nameRes = await ctx.getString({
      prompt: t("textstyle.prompt.createOrEdit", {
        name: useSettingsStore.getState().drafting.textStyle,
      }),
      defaultValue: useSettingsStore.getState().drafting.textStyle,
      validate: (v) => (v.trim().length ? null : t("textstyle.validate.name")),
    });
    if (nameRes.kind !== "string") return;
    const name = nameRes.value.trim();
    const existing = styles.find((s) => s.name.toLowerCase() === name.toLowerCase());

    const base = existing ?? ctx.drawing.textStyle("Standard");
    /*
     * ⚠ `?` LISTS what this machine has, and re-prompts. Without it the only way
     * to name a font is to already know it is installed — which is what
     * `fonts_available` exists to answer, and `plotStyleCommand` set the `?`
     * precedent for.
     *
     * ⚠⚠ The prompt SENTENCE is untouched: `session.ts` renders `[?]` itself and
     * `promptKeywordEquivalence.test.ts` FAILS a prompt that carries the list in
     * its own text, because the line would then show it twice.
     */
    let font: Awaited<ReturnType<typeof ctx.getString>>;
    for (;;) {
      font = await ctx.getString({
        prompt: t("textstyle.prompt.font", { font: primaryFamily(base.font) }),
        keywords: ["?"],
        defaultValue: base.font,
      });
      if (font.kind === "keyword" && font.keyword === "?") {
        await echoInstalledFonts(ctx);
        continue;
      }
      break;
    }
    if (font.kind !== "string") return;

    /*
     * ⚠⚠ **SAY SO when the named family is not installed — and do NOT refuse.**
     * The whole defect this prompt has carried is a SILENT substitution: a font
     * this machine lacks is stored, resolved to something else by the host, and
     * plotted without a word. A drafter may legitimately name a font their client
     * has and this machine does not, so refusing would be wrong — but letting it
     * pass unremarked is how the drawing goes out looking like somebody else's.
     *
     * ⚠ Only when this machine actually LISTS its fonts. An empty list means the
     * build cannot ask (the browser; Linux without fontconfig), not an empty
     * computer, and warning then would fire about every font it has.
     */
    const chosen = primaryFamily(fontStackFor(font.value, base.font));
    const installed = await fontsAvailable();
    if (
      installed.length &&
      !installed.some((f) => f.toLowerCase() === chosen.toLowerCase())
    ) {
      ctx.echo(t("textstyle.warn.fontMissing", { font: chosen }));
    }

    const h = await ctx.getValue({
      prompt: t("textstyle.prompt.height", { height: base.height ? fmtLen(base.height) : 0 }),
      defaultValue: base.height,
      validate: (v) => (v >= 0 ? null : t("textstyle.validate.negative")),
    });
    if (h.kind === "cancelled") return;
    const height = h.kind === "value" ? h.value : base.height;

    const wf = await ctx.getValue({
      prompt: t("textstyle.prompt.widthFactor", { factor: base.widthFactor }),
      defaultValue: base.widthFactor,
      validate: (v) => (v > 0 ? null : t("textstyle.validate.widthFactor")),
    });
    if (wf.kind === "cancelled") return;
    const widthFactor = wf.kind === "value" ? wf.value : base.widthFactor;

    const ob = await ctx.getValue({
      prompt: t("textstyle.prompt.oblique", { angle: base.obliqueAngle }),
      defaultValue: base.obliqueAngle,
      validate: (v) => (Math.abs(v) < 85 ? null : t("textstyle.validate.oblique")),
    });
    if (ob.kind === "cancelled") return;
    const obliqueAngle = ob.kind === "value" ? ob.value : base.obliqueAngle;

    // Through history, like layer edits: a restyle changes every entity using the
    // style, so Ctrl+Z has to reach it.
    if (existing) {
      ctx.history.execute(
        new UpdateTextStyleCommand(ctx.drawing, existing.id, {
          // ⛔ A STACK, never the bare name — see `fontStackFor`. Stored bare, a
          // font this office has renders as whatever the next machine substitutes,
          // with nothing said.
          font: fontStackFor(font.value, base.font),
          height,
          widthFactor,
          obliqueAngle,
        }),
      );
      ctx.echo(t("text.echo.styleUpdated", { name: existing.name }));
    } else {
      ctx.history.execute(
        new AddTextStyleCommand(ctx.drawing, {
          // The name IS the id, matching layers: it is what the entity stores and
          // what a DXF round-trip carries. Renaming is therefore a migration
          // (spec.md §14 gap), not a field edit.
          id: name,
          name,
          font: fontStackFor(font.value, base.font),
          height,
          widthFactor,
          obliqueAngle,
          bold: base.bold,
          italic: base.italic,
          underline: base.underline,
        }),
      );
      ctx.echo(t("text.echo.styleCreated", { name }));
    }
    useSettingsStore.getState().setDrafting({ textStyle: existing?.id ?? name });
    bus.emit("theme:changed", undefined);
  },
};

/**
 * TEXTSIZE — the default text height (spec.md §8.2, §0.1).
 *
 * ⚠ **Found by the Settings panel, and it is the ninth instance of the same
 * shape**: `textHeight` was READ by every TEXT command and WRITTEN by nothing
 * except TEXT itself, as a side effect of answering its height prompt. So the
 * only way to change the default was to draw some text — and a drafter who
 * wanted to set it before drawing had nowhere to go.
 *
 * §0.1 already promised this name: "the classic sysvar names are accepted as
 * command-line aliases, so a power user typing `LTSCALE` still gets there". This
 * is the one that was missing, and building it is what makes the panel's row
 * legal — §11.1's rule is that a settings surface may never be the ONLY way to
 * change something.
 *
 * A style with a fixed height still wins over it, exactly as at TEXT's own
 * prompt: this is the fallback for styles that leave the height at zero, which
 * is what §8.2 makes it.
 */
export const textSizeCommand: CommandDef = {
  id: "settings.textsize",
  title: "Text Height",
  aliases: ["textsize", "textheight"],

  async run(ctx) {
    const current = useSettingsStore.getState().drafting.textHeight;
    const res = await ctx.getValue({
      prompt: t("text.prompt.defaultHeight", { height: fmtLen(current) }),
      defaultValue: current,
      validate: (v) => (v > 0 ? null : t("text.validate.height")),
    });
    if (res.kind !== "value") return;
    useSettingsStore.getState().setDrafting({ textHeight: res.value });
    ctx.echo(
      t("text.echo.defaultHeight", { height: fmtLen(res.value) }),
    );
  },
};
