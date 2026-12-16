import { t, tPlural } from "../../i18n/t";
import { DEFAULT_APPEARANCE, type Entity, type UnderlayEntity } from "../../engine/scene/entity";
import type { Drawing } from "../../engine/scene/drawing";
import {
  DEFAULT_UNDERLAY_FADE,
  pageRectOf,
  type UnderlaySource,
} from "../../engine/scene/underlay";
import { DEFAULT_EXTRACT_CAP } from "../../io/pdfExtractCap";
import { isImageUnderlayPath, UNDERLAY_EXTENSIONS } from "../../io/imageUnderlay";
import type { PdfSheetOpen } from "../../io/pdfImport";
import { placePageEntity } from "../../engine/geometry/transform";
import { place } from "../../engine/scene/drawOrder";
import { pickFileToRead } from "../../ipc/commands";
import type { CommandDef } from "../types";
import { angleFromUcs } from "../../engine/scene/ucs";

/**
 * §7.5b's underlay commands.
 *
 * **Beside `xrefCommands.ts` because §7.5b says so**: "an underlay clips,
 * detaches and reloads exactly as an xref does, and for the same reason — it is
 * the same relationship to an external file, and a drafter who has learned one
 * should not have to learn the other."
 *
 * ⚠ EXTRACT is here first, and deliberately: it is the half that makes the
 * no-snap ruling liveable. §7.5b — *"the answer to 'I need to snap to that' is
 * to EXTRACT that part, and it is why the two halves ship together rather than
 * one after the other."*
 */

/**
 * How this build opens a page of an external file.
 *
 * ⚠ **Injected, on `xrefCommands.ts`'s `readDrawing` model**, and for a stronger
 * reason than symmetry: `openPdfSheet` needs a `pdfjs` instance, and nothing in
 * the app supplies one yet — the only loader in the tree is in `pdfImport`'s own
 * test. A command that imported the reader directly would be untestable
 * headlessly AND would pull a 26 MB dependency into every command bundle.
 *
 * Null means "this build cannot read pages", which is a real state and not an
 * error: the underlay still draws its placeholder, still moves, still clips.
 */
/**
 * ⚠⚠ **A REASON, not a null**, and the reason is what makes the refusals usable.
 *
 * The first version answered `PdfSheet | null`, and the app-shell half had built
 * `openSheetOrReason` — which already distinguishes "this build has no pdf.js"
 * from "that file will not read" — **and was adapting it DOWN to fit this type.**
 * The information existed and this seam was throwing it away, so a drafter on a
 * build with no reader was told their file might be broken.
 *
 * ⚠ Widened HERE rather than by importing the host: `underlayHost` imports this
 * module for `setUnderlaySheetReader`, so reaching back would close a cycle.
 * **Widening the type you own is the move that cannot cycle.**
 *
 * ⚠⚠ **`PdfSheetOpen` ITSELF, not a parallel union of my own.** The first version
 * of this widening declared its own two-reason type, and `pdfImport.ts` already
 * held a four-reason one — including `no-such-page` **carrying the page count**,
 * which is the actionable half of the refusal I had shipped as vague. **A
 * vocabulary that differs by layer is the thing `overdrawn` was created to stop,
 * one floor down**, and two near-identical unions is how they drift.
 *
 * ⚠ It also solves the cycle: `underlayHost` imports THIS module for
 * `setUnderlaySheetReader`, so a command cannot import the host back — but
 * `pdfImport` imports nothing of ours and is already on both import lists.
 */
export type ReadSheet = (source: UnderlaySource) => Promise<PdfSheetOpen>;

let readSheet: ReadSheet | null = null;

export function setUnderlaySheetReader(fn: ReadSheet | null): void {
  readSheet = fn;
}

/**
 * The installed reader, or null.
 *
 * ⚠ For the Underlays panel, which has to ask the same question the commands ask
 * — *can this page be read* — and must ask it through the same seam. A panel
 * reaching for `underlayHost` directly would close the cycle this registry
 * exists to avoid, and would answer differently in a headless test.
 */
export function underlaySheetReader(): ReadSheet | null {
  return readSheet;
}

/**
 * Forget what the host remembers about ONE source — §7.5b's RELOAD.
 *
 * ⚠ A second registry beside the reader rather than an option on it, because the
 * two answer different questions and one of them has an effect the other cannot
 * express: forgetting drops the cached RASTER as well as the open page, so the
 * canvas repaints. A `read(source, { fresh })` would have refreshed the answer
 * and left the old paint on screen.
 */
export type ForgetSource = (source: UnderlaySource) => void;

let forgetSource: ForgetSource | null = null;

export function setUnderlayForget(fn: ForgetSource | null): void {
  forgetSource = fn;
}

/** Null in every headless build, where there is nothing cached to forget. */
export function underlayForget(): ForgetSource | null {
  return forgetSource;
}

/**
 * Every underlay in the space the drafter is EDITING.
 *
 * ⚠⚠ **`ordered()`, not `modelSpace()`, and the first version was the second.**
 * `ctx.commit` puts a new entity in the ACTIVE space, so an underlay attached
 * while a layout was current landed on the sheet — where it drew perfectly,
 * because `drawEntities` reads the active space too — and **was invisible to
 * both this list and to EXTRACT**, which said "there is no underlay in this
 * drawing" about one the drafter could see. Measured: model space reported 0
 * while the active space reported 1.
 *
 * ⚠ It is the same question `adoptFrom` warns about in the opposite direction —
 * *"`modelSpace()`, NEVER `all()`"* for SAVING, because a file must hold the
 * model rather than whichever sheet happened to be open. **Saving asks about the
 * drawing; a command asks about the space its drafter is in**, and reading the
 * wrong one is a defect either way round.
 *
 * ⚠ `ordered()` rather than `all()`: paint order, so the list is stable and
 * matches what covers what — `all()` is storage order once anything has been
 * erased and restored.
 */
export function underlaysIn(drawing: Drawing): UnderlayEntity[] {
  return drawing.ordered().filter((e): e is UnderlayEntity => e.type === "underlay");
}

const isUnderlay = (e: Entity | undefined): e is UnderlayEntity => e?.type === "underlay";

/**
 * UNDERLAYEXTRACT — §7.5b's "a drafter picks a rectangle and gets real entities
 * on the current layer".
 *
 * ⚠⚠ **The CAP is not enforced here, and that is on purpose.** `extractIn`
 * refuses past it internally, because — the interop session's words — *"a
 * consumer that forgot to consult `countIn` first would restore the defect the
 * pair exists to prevent"*.
 *
 * ⛔⛔ **AND THIS COMMAND IS THAT CONSUMER. It does not call `countIn`.**
 *
 * This block used to end *"this command consults `countIn` only to tell the
 * drafter the number BEFORE they commit, which is what makes a refusal at 20% of
 * a sheet a decision rather than a wasted gesture."* **That was never built.**
 * `run` goes straight to `extractIn` and the drafter learns the number only by
 * being refused after the whole walk — *the wasted gesture the pair exists to
 * prevent.* `PdfSheet.countIn` has no production caller at all: an interface
 * declaration, an implementation, and tests.
 *
 * ⚠ The internal refusal is what makes that survivable rather than a defect, so
 * **the quoted reasoning above is not merely still true — it is the thing that
 * held.** The design anticipated a consumer forgetting, and one did.
 *
 * ⚠⚠ **The dangerous artefact was not the unused function, it was this
 * paragraph**: an intention written in the present tense reads exactly like a
 * description, and it cited another session's words, which made it convincing
 * for as long as nobody checked `run` against it.
 */
export const underlayExtractCommand: CommandDef = {
  id: "underlay.extract",
  title: "Underlay Extract",
  aliases: ["underlayextract", "ulextract", "ulx"],

  async run(ctx) {
    const present = underlaysIn(ctx.drawing);
    if (present.length === 0) {
      ctx.echo(t("underlay.extract.none"), "error");
      return;
    }

    // ⚠ One underlay is the overwhelmingly common case and prompting for it
    // would be a gesture with one possible answer. Several is the case that
    // needs asking, and it asks by SELECTION rather than by a name list — an
    // underlay is a thing on screen, and pointing at it is how a drafter says
    // which sheet they mean.
    let chosen: UnderlayEntity | undefined = present.length === 1 ? present[0] : undefined;
    if (!chosen) {
      const sel = await ctx.getSelection({ prompt: t("underlay.extract.prompt.select") });
      if (sel.kind === "cancelled") return;
      chosen = sel.ids.map((id) => ctx.drawing.get(id)).find(isUnderlay);
      if (!chosen) {
        ctx.echo(t("underlay.extract.notUnderlay"), "error");
        return;
      }
    }

    if (isImageUnderlayPath(chosen.source.path)) {
      ctx.echo(t("underlay.extract.refuseImage"), "error");
      return;
    }

    // ⚠⚠ THE PAGE IS OPENED BEFORE THE RECTANGLE IS ASKED FOR, and the order is
    // the whole point: asking a drafter to rubber-band an area and only then
    // saying the file cannot be read is a wasted gesture, which is the same
    // standard §7.5b holds the cap message to.
    //
    // ⚠ This used to be a check against a STORED `status` field, which is why it
    // could happen early for free. That field was removed as a world-fact frozen
    // into a document; opening here buys the early refusal back with a LIVE
    // answer, which is better than what it replaced — a stale `loaded` would
    // have let the drafter draw the rectangle anyway.
    const open = readSheet;
    if (!open) {
      ctx.echo(t("underlay.refuse.noReader"), "error");
      return;
    }
    const opened = await open(chosen.source);
    if (!opened.ok) {
      ctx.echo(refusalMessage(opened, chosen.source.path, chosen.source.page), "error");
      return;
    }

    const first = await ctx.getPoint({ prompt: t("underlay.extract.prompt.corner") });
    if (first.kind !== "point") return;
    const second = await ctx.getPoint({
      prompt: t("underlay.extract.prompt.opposite"),
      basePoint: first.point,
      // ⚠ The rubber band. XCLIP's boundary prompt has drawn one since it
      // shipped and this did not, so the two halves of the same gesture — pick
      // an area on a page — felt like different commands, and the one with a
      // CAP was the one with no feedback about how much it was about to ask
      // for. §7.5b's whole point about refusing is that a wasted gesture is the
      // cost; a gesture you cannot see is worse.
      onPreview: (pt, ghost) =>
        ghost.polyline([
          first.point,
          { x: pt.x, y: first.point.y },
          pt,
          { x: first.point.x, y: pt.y },
          first.point,
        ]),
    });
    if (second.kind !== "point") return;

    const rect = pageRectOf(chosen, first.point, second.point);
    const got = await opened.sheet.extractIn(rect, () => ctx.nextId(), ctx.drawing.activeLayer, {
      cap: DEFAULT_EXTRACT_CAP,
    });

    if (got.refused) {
      // ⚠ Names the COUNT and the ACTION, which is the standard §7.6's boundary
      // refusal already meets: a cap message without the number is one a drafter
      // cannot act on.
      ctx.echo(t("underlay.extract.refuse", { count: got.count, cap: got.cap }), "error");
      return;
    }
    if (got.entities.length === 0) {
      ctx.echo(t("underlay.extract.empty"));
      return;
    }

    // ⚠⚠ INTO THE WORLD. `extractIn` answers in the page's own coordinates, so
    // committing its entities directly put a drafter's traced geometry at the
    // raw page numbers rather than under the page they pointed at — right only
    // for an underlay at the origin, unscaled and unturned.
    const placed = got.entities.map((x) => placePageEntity(chosen, x));
    ctx.commit(placed, t("underlay.extract.label"));
    ctx.echo(tPlural("underlay.extract.done", got.entities.length, { count: got.entities.length }));
    if (got.approximated > 0) {
      // §13.2's honesty rule, one level down: a flattened curve is not the curve
      // that was drawn, and the drafter is the one who can decide whether it
      // matters.
      ctx.echo(
        tPlural("underlay.extract.approximated", got.approximated, { count: got.approximated }),
      );
    }
  },
};

/**
 * Why a page could not be opened, in the drafter's words.
 *
 * ⚠⚠ **The `…Message` SUFFIX IS LOAD-BEARING, not a style.** `echoInventory`
 * reads the FIRST TOKEN of a `ctx.echo(...)` call and treats it as unkeyed
 * unless it opens with `t(`, `tPlural(` or a `…Message(` helper — a naming
 * convention, stated as one in that file. This was called `refusalFor` and the
 * inventory failed on this file: I had cited `xclipModeMessage` as the precedent
 * while missing the only part of it the detector can see.
 */
function attachedMessage(image: boolean, file: string, page: number): string {
  return image
    ? t("underlay.attach.echo.attachedImage", { file })
    : t("underlay.attach.echo.attached", { file, page });
}

function refusalMessage(
  opened: Extract<PdfSheetOpen, { ok: false }>,
  file: string,
  page: number,
): string {
  if (opened.reason === "no-reader") return t("underlay.refuse.noReader");
  if (opened.reason === "no-such-page")
    // ⚠ The count is a PLURAL PHRASE composed in, not a bare `{pages}` hole. A
    // one-page PDF asked for page 2 would otherwise read "has 1 pages" — the
    // same shape as the participle that could not agree in `xclip.echo.clipped`,
    // and the same fix: the plural lives in the count phrase where it belongs.
    return t("underlay.refuse.noSuchPage", {
      file,
      page,
      pages: tPlural("underlay.count.pages", opened.pages),
    });
  return t("underlay.refuse.unreadable", { file });
}

/**
 * UNDERLAY — §7.5b's ATTACH.
 *
 * ⚠ **The path is TYPED as well as browsed**, on `xrefCommands.ts`'s argument
 * rather than by imitation: the path is what a drafter re-types when a
 * consultant's PDF moves, and what anything driving Draft has to be able to say.
 * Every other file command here goes straight to the native picker; the two that
 * point at somebody else's file do not.
 *
 * ⚠⚠ **`size` is read from the PAGE and stored**, which is the whole reason this
 * command must open the file rather than just record a path. An underlay whose
 * source later goes missing still has to bound, pick, plot and draw its
 * placeholder in the right place — §7.5's rule that a drawing whose reference
 * server is down does not rearrange itself, applied to extents.
 */
let preselectedAttach: { browse?: boolean; path?: string } | null = null;

/** One-shot preselection for `UNDERLAY` (panel Browse button or dropped file). */
export function preselectUnderlayAttach(opts: { browse?: boolean; path?: string } | null): void {
  preselectedAttach = opts;
}

function takeUnderlayAttach(): { browse?: boolean; path?: string } | null {
  const p = preselectedAttach;
  preselectedAttach = null;
  return p;
}

export const underlayAttachCommand: CommandDef = {
  id: "underlay.attach",
  title: "Underlay",
  aliases: ["underlay", "pdfattach", "ul"],

  async run(ctx) {
    const preset = takeUnderlayAttach();
    const open = readSheet;
    if (!open) {
      ctx.echo(t("underlay.refuse.noReader"), "error");
      return;
    }

    let path: string | null;
    if (preset?.path) {
      path = preset.path;
    } else if (preset?.browse) {
      path = await pickFileToRead(
        t("underlay.attach.pick.title"),
        t("underlay.attach.pick.label"),
        [...UNDERLAY_EXTENSIONS],
      );
      if (!path) {
        ctx.echo(t("underlay.attach.echo.nothingChosen"));
        return;
      }
    } else {
      const typed = await ctx.getString({
        prompt: t("underlay.attach.prompt.pathOrBrowse"),
        keywords: ["Browse"],
        defaultValue: "Browse",
      });
      if (typed.kind === "cancelled") return;
      if (typed.kind === "keyword" || !typed.value.trim()) {
        path = await pickFileToRead(
          t("underlay.attach.pick.title"),
          t("underlay.attach.pick.label"),
          [...UNDERLAY_EXTENSIONS],
        );
        if (!path) {
          ctx.echo(t("underlay.attach.echo.nothingChosen"));
          return;
        }
      } else {
        path = typed.value.trim();
      }
    }

    const image = isImageUnderlayPath(path);
    let page = 1;
    if (!image) {
      // ⚠ ONE-BASED, and asked for even when a file has one page, because nothing
      // here knows how many it has until it is opened — see the refusal below.
      const pageRes = await ctx.getValue({
        prompt: t("underlay.attach.prompt.page"),
        defaultValue: 1,
        validate: (v) =>
          Number.isInteger(v) && v >= 1 ? null : t("underlay.attach.validate.page"),
      });
      if (pageRes.kind === "cancelled") return;
      page = pageRes.kind === "keyword" ? 1 : pageRes.value;
    }

    const source: UnderlaySource = { path, page };
    const opened = await open(source);
    if (!opened.ok) {
      // ⚠ TWO causes told apart, and a THIRD still folded in. "No reader" is now
      // its own message. What remains inside `unreadable` is "that file will not
      // read" together with "that page is not in it", because the reader cannot
      // yet distinguish them — it needs a page COUNT. So this message names
      // neither rather than the wrong one: a drafter who typed page 50 of a
      // 12-page set must not be sent to look at the file.
      // ⚠⚠ THREE CAUSES, EACH WITH ITS OWN SENTENCE, and the middle one is the
      // point: `no-such-page` carries the document's page COUNT, so a drafter
      // who typed 50 is told the file has 12 rather than being sent to look at
      // a file that is perfectly fine. That refusal was one vague message until
      // the reader could tell the causes apart.
      ctx.echo(refusalMessage(opened, path, page), "error");
      return;
    }

    const w = opened.sheet.width;
    const h = opened.sheet.height;
    const at = await ctx.getPoint({
      prompt: t("underlay.attach.prompt.at"),
      onPreview: (pt, ghost) =>
        ghost.polyline([
          pt,
          { x: pt.x + w, y: pt.y },
          { x: pt.x + w, y: pt.y + h },
          { x: pt.x, y: pt.y + h },
          pt,
        ]),
    });
    if (at.kind !== "point") return;

    const scaleRes = await ctx.getValue({
      prompt: t("underlay.attach.prompt.scale"),
      defaultValue: 1,
      validate: (v) => (v > 0 ? null : t("underlay.attach.validate.scale")),
    });
    if (scaleRes.kind === "cancelled") return;
    const scale = scaleRes.kind === "keyword" ? 1 : scaleRes.value;

    // ⚠ The default is 0 IN THE UCS, as a typed 0 is — an in-plane 0 put an
    // underlay along world East on a turned UCS when Enter was pressed, and
    // along the UCS's X when 0 was typed (fix/066-ucs-commands).
    const unturned = angleFromUcs(ctx.drawing.ucs.current, 0);
    const rot = await ctx.getAngle({
      prompt: t("underlay.attach.prompt.rotation"),
      measures: "direction",
      basePoint: at.point,
      defaultValue: unturned,
    });
    if (rot.kind === "cancelled") return;
    const rotation = rot.kind === "angle" ? rot.radians : unturned;

    // ⚠ Measured against everything ALREADY in the space, before the new entity
    // exists — `place` documents that passing the mover in lets a "back" measure
    // itself and creep by one each time.
    const back = place("back", ctx.drawing.ordered());
    const entity: UnderlayEntity = {
      id: ctx.nextId(),
      layerId: ctx.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      type: "underlay",
      source,
      at: { ...at.point },
      rotation,
      scale,
      // ⚠ The PAGE's own extent, in page units, recorded now. Not derived later:
      // deriving it would mean an unresolved underlay has no extent, and an
      // underlay with no extent cannot be found, selected or fixed.
      size: { width: opened.sheet.width, height: opened.sheet.height },
      fade: DEFAULT_UNDERLAY_FADE,
      // ⚠⚠ **BENEATH EVERYTHING, and without this it arrived ON TOP.** Paint
      // order is `order` then ARRIVAL, so a newly attached underlay was the last
      // thing added and therefore the last thing drawn — a half-opaque page laid
      // over the drafter's own linework. §7.5b's fade exists so that "traced
      // linework must be readable ON the thing being traced", and drawing the
      // page above it inverts exactly that. **Measured: `ordered()` returned
      // `["wall", "u"]`.**
      //
      // ⚠ The fade is what would have let this ship. At full contrast a page on
      // top hides the drawing and nobody could miss it; at 50% it looks very
      // nearly right.
      //
      // ⚠ `place("back", …)` rather than a magic negative — the same function
      // DRAWORDER uses, so an underlay sits in the one ordering scheme rather
      // than beside it, and a drafter who genuinely wants one in front can still
      // say so. Recessive by DEFAULT, which is what §7.5b asks for, not locked.
      ...(back.order !== 0 ? { order: back.order } : {}),
    };
    ctx.commit([entity], t("underlay.attach.label"));
    ctx.echo(attachedMessage(image, path, page));
  },
};
